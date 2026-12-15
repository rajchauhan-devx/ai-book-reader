package com.aireader

import android.app.Activity
import android.app.ActivityManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Environment
import android.os.StatFs
import android.provider.DocumentsContract
import androidx.core.content.FileProvider
import androidx.work.WorkManager
import com.aireader.library.BookEntity
import com.aireader.library.BookPreparation
import com.aireader.library.LibraryDatabase
import com.aireader.library.ReadingPositionEntity
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.BaseActivityEventListener
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableArray
import com.facebook.react.bridge.WritableMap
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedInputStream
import java.io.BufferedOutputStream
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.InputStream
import java.security.MessageDigest
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID
import java.util.concurrent.Executors
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream

class StorageBackupModule(reactContext: ReactApplicationContext) :
  ReactContextBaseJavaModule(reactContext) {

  private companion object {
    const val OPEN_BACKUP_REQUEST = 4_174
    const val AUTO_BACKUP_REQUEST = 4_176
    const val SAVE_BACKUP_REQUEST = 4_175
    const val ZIP_TYPE = "application/zip"
    const val BACKUP_EXTENSION = ".aireader.zip"
    const val STORAGE_RESERVE = 32L * 1024 * 1024
    const val MAX_JSON_BYTES = 24 * 1024 * 1024
    const val MAX_SOURCE_BYTES = 250L * 1024 * 1024
    val supportedFormats = setOf("epub", "pdf", "txt")
    val sourceHash = Regex("[a-f0-9]{64}")
  }

  private val executor = Executors.newSingleThreadExecutor()
  private val database by lazy { LibraryDatabase.get(reactApplicationContext) }
  private data class PickerRequest(val code: Int, val promise: Promise, val archive: BackupArchive?)
  private var pickerRequest: PickerRequest? = null
  private val pickerListener = object : BaseActivityEventListener() {
    override fun onActivityResult(activity: Activity, requestCode: Int, resultCode: Int, data: Intent?) {
      val request = synchronized(this@StorageBackupModule) {
        pickerRequest?.takeIf { it.code == requestCode }?.also { pickerRequest = null }
      } ?: return
      val uri = data?.data
      val archive = request.archive
      if (resultCode != Activity.RESULT_OK || uri == null) {
        archive?.file?.delete()
        request.promise.resolve(null)
        return
      }
      if (archive == null) {
        request.promise.resolve(uri.toString())
        return
      }
      executor.execute {
        try {
          val output = reactApplicationContext.contentResolver.openOutputStream(uri, "wt")
            ?: error("The selected location could not be opened for writing.")
          output.use { destination -> archive.file.inputStream().use { it.copyTo(destination) } }
          if (requestCode == AUTO_BACKUP_REQUEST) {
            AutoBackup.connect(reactApplicationContext, uri, archive.file)
          } else {
            AutoBackup.prefs(reactApplicationContext).edit().putLong("manual", System.currentTimeMillis()).apply()
          }
          request.promise.resolve(backupResult(archive, uri))
        } catch (error: Exception) {
          // CREATE_DOCUMENT always returns a new file, so a partial write can be removed safely.
          runCatching { DocumentsContract.deleteDocument(reactApplicationContext.contentResolver, uri) }
          request.promise.reject("BACKUP_SAVE_FAILED", if (requestCode == AUTO_BACKUP_REQUEST)
            "This location could not keep access to a verified backup. Try another location or use Save backup file." else
            "Could not save the entire backup to the selected location.", error)
        } finally {
          archive.file.delete()
        }
      }
    }
  }

  init {
    reactApplicationContext.addActivityEventListener(pickerListener)
  }

  override fun invalidate() {
    reactApplicationContext.removeActivityEventListener(pickerListener)
    super.invalidate()
  }

  override fun getName(): String = "StorageBackup"

  @ReactMethod
  fun chooseBackupFile(promise: Promise) {
    launchBackupPicker(Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
      addCategory(Intent.CATEGORY_OPENABLE)
      type = "*/*"
      addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
    }, OPEN_BACKUP_REQUEST, promise)
  }

  @ReactMethod
  fun saveBackupToFile(includeAudio: Boolean, annotationsJson: String, preferencesJson: String, promise: Promise) {
    executor.execute {
      try {
        val archive = createArchive(includeAudio, annotationsJson, preferencesJson)
        launchBackupPicker(Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
          addCategory(Intent.CATEGORY_OPENABLE)
          type = ZIP_TYPE
          putExtra(Intent.EXTRA_TITLE, archive.file.name)
          addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION)
        }, SAVE_BACKUP_REQUEST, promise, archive)
      } catch (error: Exception) {
        promise.reject("BACKUP_EXPORT_FAILED", error.message ?: "Could not create the backup.", error)
      }
    }
  }

  @ReactMethod
  fun configureAutoBackup(annotations: String, preferences: String, promise: Promise) {
    executor.execute {
      try {
        AutoBackup.metadata(reactApplicationContext, annotations, preferences)
        val archive = createArchive(false, annotations, preferences)
        launchBackupPicker(Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
          type = ZIP_TYPE
          addCategory(Intent.CATEGORY_OPENABLE)
          putExtra(Intent.EXTRA_TITLE, "Reading library.aireader.zip")
          addFlags(AutoBackup.flags or Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION)
        }, AUTO_BACKUP_REQUEST, promise, archive)
      } catch (e: Exception) { promise.reject("BACKUP_SETUP", e.message, e) }
    }
  }

  @ReactMethod
  fun updateBackupMetadata(annotations: String, preferences: String, soon: Boolean, promise: Promise) {
    executor.execute {
      try {
        if (AutoBackup.enabled(reactApplicationContext)) {
          AutoBackup.metadata(reactApplicationContext, annotations, preferences)
          if (soon) AutoBackup.enqueue(reactApplicationContext)
        }
        promise.resolve(true)
      } catch (e: Exception) { promise.reject("BACKUP_METADATA", e.message, e) }
    }
  }

  @ReactMethod
  fun addReadingTime(ms: Double) {
    ReadingTime.add(reactApplicationContext, false, ms.toLong())
  }

  @ReactMethod
  fun readingTime(promise: Promise) {
    val prefs = ReadingTime.prefs(reactApplicationContext)
    promise.resolve(Arguments.createMap().apply {
      putDouble("today", ReadingTime.today(reactApplicationContext).toDouble())
      putDouble("read", prefs.getLong("read", 0).toDouble())
      putDouble("listen", prefs.getLong("listen", 0).toDouble())
    })
  }

  @ReactMethod
  fun backupStatus(promise: Promise) {
    val prefs = AutoBackup.prefs(reactApplicationContext)
    promise.resolve(Arguments.createMap().apply {
      putBoolean("enabled", AutoBackup.enabled(reactApplicationContext))
      putString("location", prefs.getString("location", ""))
      putDouble("lastSaved", prefs.getLong("lastSaved", 0L).toDouble())
      putDouble("manual", prefs.getLong("manual", 0L).toDouble())
      putString("error", prefs.getString("error", null))
    })
  }

  @ReactMethod
  fun stopAutoBackup(promise: Promise) {
    executor.execute { AutoBackup.disconnect(reactApplicationContext); promise.resolve(true) }
  }

  @ReactMethod
  fun updateAutoBackup(annotations: String, preferences: String, promise: Promise) {
    executor.execute {
      try {
        AutoBackup.metadata(reactApplicationContext, annotations, preferences)
        AutoBackup.runBackup(reactApplicationContext, force = true)
        promise.resolve(true)
      } catch (e: Exception) { promise.reject("BACKUP_UPDATE", e.message, e) }
    }
  }

  private fun launchBackupPicker(intent: Intent, code: Int, promise: Promise, archive: BackupArchive? = null) {
    val request = PickerRequest(code, promise, archive)
    synchronized(this) {
      if (pickerRequest != null) {
        archive?.file?.delete()
        promise.reject("BACKUP_PICK_BUSY", "The backup file picker is already open.")
        return
      }
      pickerRequest = request
    }
    reactApplicationContext.runOnUiQueueThread {
      try {
        val activity = reactApplicationContext.currentActivity ?: error("No active screen.")
        activity.startActivityForResult(intent, code)
      } catch (error: Exception) {
        synchronized(this) { if (pickerRequest === request) pickerRequest = null }
        archive?.file?.delete()
        promise.reject("BACKUP_PICK_FAILED", "The Android file picker could not open.", error)
      }
    }
  }

  private fun getFolderSize(dir: File): Long {
    if (!dir.exists()) return 0L
    var size = 0L
    val files = dir.listFiles() ?: return 0L
    for (file in files) {
      size += if (file.isDirectory) getFolderSize(file) else file.length()
    }
    return size
  }

  @ReactMethod
  fun getStorageBreakdown(promise: Promise) {
    executor.execute {
      try {
        val filesDir = reactApplicationContext.filesDir
        val modelsDir = File(filesDir, "model-packs")
        val audioDir = File(filesDir, "audio")
        val booksDir = File(filesDir, "books")
        val dbFile = reactApplicationContext.getDatabasePath("ai-reader-library.db")
        val dbWal = reactApplicationContext.getDatabasePath("ai-reader-library.db-wal")
        val dbShm = reactApplicationContext.getDatabasePath("ai-reader-library.db-shm")

        val modelsBytes = getFolderSize(modelsDir)
        val audioBytes = getFolderSize(audioDir)
        val booksBytes = getFolderSize(booksDir)
        val databaseBytes = (if (dbFile.exists()) dbFile.length() else 0L) +
          (if (dbWal.exists()) dbWal.length() else 0L) +
          (if (dbShm.exists()) dbShm.length() else 0L)

        val freeBytes = filesDir.usableSpace
        val totalBytes = filesDir.totalSpace

        val dao = database.libraryDao()
        val books = dao.listBooks()
        val bookBreakdown = Arguments.createArray()

        for (b in books) {
          val bookSourceFile = File(filesDir, b.storedFilePath)
          val bookSourceSize = if (bookSourceFile.exists()) bookSourceFile.length() else b.sourceSizeBytes
          val bookAudioDir = File(audioDir, b.id)
          val bookAudioSize = getFolderSize(bookAudioDir)

          val bookMap = Arguments.createMap().apply {
            putString("id", b.id)
            putString("title", b.title)
            putString("author", b.author)
            putString("format", b.format)
            putDouble("sourceSizeBytes", bookSourceSize.toDouble())
            putDouble("audioSizeBytes", bookAudioSize.toDouble())
            putInt("progressPercent", b.progressPercent)
          }
          bookBreakdown.pushMap(bookMap)
        }

        val result = Arguments.createMap().apply {
          putDouble("modelsBytes", modelsBytes.toDouble())
          putDouble("audioBytes", audioBytes.toDouble())
          putDouble("booksBytes", booksBytes.toDouble())
          putDouble("databaseBytes", databaseBytes.toDouble())
          putDouble("freeBytes", freeBytes.toDouble())
          putDouble("totalBytes", totalBytes.toDouble())
          putArray("books", bookBreakdown)
        }

        promise.resolve(result)
      } catch (e: Exception) {
        promise.reject("STORAGE_INFO_FAILED", "Failed to retrieve storage breakdown.", e)
      }
    }
  }

  @ReactMethod
  fun deleteBookAudio(bookId: String, promise: Promise) {
    executor.execute {
      try {
        val audioDir = File(reactApplicationContext.filesDir, "audio/$bookId")
        val deleted = if (audioDir.exists()) audioDir.deleteRecursively() else true
        promise.resolve(deleted)
      } catch (e: Exception) {
        promise.reject("AUDIO_DELETE_FAILED", "Failed to delete audio for book $bookId.", e)
      }
    }
  }

  @ReactMethod
  fun exportBackup(includeAudio: Boolean, annotationsJson: String, preferencesJson: String, promise: Promise) {
    executor.execute {
      try {
        val archive = createArchive(includeAudio, annotationsJson, preferencesJson)
        val uri = FileProvider.getUriForFile(
          reactApplicationContext,
          "${reactApplicationContext.packageName}.fileprovider",
          archive.file
        )
        val sendIntent = Intent(Intent.ACTION_SEND).apply {
          type = ZIP_TYPE
          putExtra(Intent.EXTRA_STREAM, uri)
          putExtra(Intent.EXTRA_SUBJECT, "AI Book Reader backup")
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        val chooser = Intent.createChooser(sendIntent, "Share backup").apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactApplicationContext.startActivity(chooser)
        promise.resolve(backupResult(archive, uri))
      } catch (error: Exception) {
        promise.reject("BACKUP_EXPORT_FAILED", error.message ?: "Could not create the backup.", error)
      }
    }
  }

  private fun backupResult(archive: BackupArchive, uri: Uri) = Arguments.createMap().apply {
    putString("filePath", archive.file.absolutePath)
    putString("uri", uri.toString())
    putDouble("sizeBytes", archive.file.length().toDouble())
    putInt("bookCount", archive.bookCount)
  }

  private fun createArchive(includeAudio: Boolean, annotationsJson: String, preferencesJson: String) =
    LibraryArchive(reactApplicationContext).createArchive(includeAudio, annotationsJson, preferencesJson)

  @ReactMethod
  fun previewBackup(fileUriString: String, promise: Promise) {
    executor.execute {
      try {
        val input = openInputStreamFromUri(fileUriString) ?: error("Could not open the selected backup.")
        val (manifest, dump) = ZipInputStream(BufferedInputStream(input)).use { zip ->
          require(zip.nextEntry?.name == "manifest.json") { "Choose an AI Book Reader Android backup." }
          val manifest = validateManifest(readArchiveJson(zip))
          require(zip.nextEntry?.name == "database_export.json") { "The backup is missing its library index." }
          manifest to readArchiveJson(zip)
        }
        val books = backedUpBooks(manifest, dump)
        val existing = database.libraryDao().listBooks()
        val existingIds = existing.mapTo(hashSetOf()) { it.id }
        val existingHashes = existing.mapTo(hashSetOf()) { it.sourceSha256 }
        val conflicts = Arguments.createArray()
        books.filter { it.id in existingIds || it.sourceSha256 in existingHashes }
          .forEach { conflicts.pushString(it.title) }
        val totalSize = books.sumOf { it.sourceSizeBytes }

        promise.resolve(Arguments.createMap().apply {
          putInt("version", manifest.getInt("version"))
          putString("appVersion", manifest.optString("appVersion"))
          putString("createdAt", manifest.optString("createdAt"))
          putInt("bookCount", books.size)
          putBoolean("hasAudio", manifest.optBoolean("hasAudio"))
          putDouble("totalSizeBytes", totalSize.toDouble())
          putArray("conflicts", conflicts)
        })
      } catch (error: Exception) {
        promise.reject("BACKUP_PREVIEW_FAILED", error.message ?: "Could not read the backup.", error)
      }
    }
  }

  @ReactMethod
  fun restoreBackup(fileUriString: String, conflictStrategy: String, promise: Promise) {
    executor.execute {
      var staging: File? = null
      try {
        require(conflictStrategy == "merge" || conflictStrategy == "replace")
        val directory = File(reactApplicationContext.cacheDir, "restore-${UUID.randomUUID()}")
        check(directory.mkdir()) { "Could not prepare temporary storage." }
        staging = directory
        val input = openInputStreamFromUri(fileUriString) ?: error("Could not open the selected backup.")
        val (manifest, dump) = ZipInputStream(BufferedInputStream(input)).use { zip ->
          require(zip.nextEntry?.name == "manifest.json") { "Choose an AI Book Reader Android backup." }
          val manifest = validateManifest(readArchiveJson(zip))
          require(zip.nextEntry?.name == "database_export.json") { "The backup is missing its library index." }
          val dump = readArchiveJson(zip)
          unpackBackup(zip, directory)
          manifest to dump
        }
        val books = backedUpBooks(manifest, dump)
        for (book in books) {
          val source = File(directory, book.storedFilePath)
          require(source.isFile && source.length() == book.sourceSizeBytes && sha256(source) == book.sourceSha256) {
            "The backup has a missing or damaged book file: ${book.title}."
          }
        }
        val positions = readingPositions(dump)
        val annotations = File(directory, "annotations.json").takeIf { it.isFile }?.readText().orEmpty()
        val preferences = File(directory, "preferences.json").takeIf { it.isFile }?.readText().orEmpty()
        val imported = restoreLibrary(directory, books, positions, conflictStrategy == "replace")
        for (bookId in imported.toPrepare) {
          // The original is already saved if preparation cannot be scheduled. The user can retry from the book.
          runCatching { BookPreparation.prepare(reactApplicationContext, bookId) }
        }
        promise.resolve(Arguments.createMap().apply {
          putInt("restoredBooks", imported.restoredBooks)
          putString("annotationsJson", annotations)
          putString("preferencesJson", preferences)
          putMap("bookIdMap", Arguments.createMap().apply {
            imported.bookIds.forEach { (old, new) -> putString(old, new) }
          })
        })
      } catch (error: Exception) {
        promise.reject("BACKUP_RESTORE_FAILED", error.message ?: "Could not restore the backup.", error)
      } finally {
        staging?.deleteRecursively()
      }
    }
  }

  private data class ImportResult(
    val restoredBooks: Int,
    val bookIds: Map<String, String>,
    val toPrepare: List<String>
  )

  private fun restoreLibrary(
    staging: File,
    books: List<BookEntity>,
    positions: Map<String, ReadingPositionEntity>,
    replace: Boolean
  ): ImportResult {
    val files = reactApplicationContext.filesDir
    val root = File(files, "books").apply { mkdirs() }
    val dao = database.libraryDao()
    val idMap = linkedMapOf<String, String>()
    val createdRoots = mutableListOf<File>()
    val toPrepare = mutableListOf<String>()
    var count = 0
    try {
      database.runInTransaction {
        for (book in books) {
          val sameId = dao.getBook(book.id)
          require(sameId == null || sameId.sourceSha256 == book.sourceSha256) { "A saved book ID conflicts with this library." }
          val existing = sameId ?: dao.findBookBySha256(book.sourceSha256)
          check(existing?.importState != "deleting") { "A matching book is being removed. Try again shortly." }
          val targetId = existing?.id ?: book.id
          idMap[book.id] = targetId
          val targetRoot = File(root, targetId)
          val archivedRoot = File(staging, "books/${book.id}")
          if (existing == null) {
            // Install only the original and the selected cover from the verified archive.
            val stagedRoot = File(staging, "verified-${book.id}")
            check(stagedRoot.mkdir()) { "Could not prepare the book folder." }
            moveFile(File(archivedRoot, "source.${book.format}"), File(stagedRoot, "source.${book.format}"))
            val cover = book.coverImagePath?.let { File(staging, it) }
            if (cover?.isFile == true) moveFile(cover, File(stagedRoot, cover.name))
            else book.coverImagePath = null
            // A folder left by an interrupted restore cannot carry an active library record.
            // Keep it until this directory is fully staged and replace only the app's matching UUID.
            val previous = File(staging, "previous-${book.id}")
            if (targetRoot.exists()) moveFile(targetRoot, previous)
            try {
              moveFile(stagedRoot, targetRoot)
            } catch (error: Exception) {
              if (previous.exists()) previous.renameTo(targetRoot)
              throw error
            }
            createdRoots.add(targetRoot)
            dao.insertBook(book)
            toPrepare.add(book.id)
            count++
          } else {
            val newerReading = (book.lastOpenedAt ?: 0L) > (existing.lastOpenedAt ?: 0L)
            if (replace) {
              val cover = book.coverImagePath?.let { File(staging, it) }?.takeIf { it.isFile }
              if (cover != null) {
                val newCover = File(targetRoot, "cover-${UUID.randomUUID()}.jpg")
                cover.copyTo(newCover)
                existing.coverImagePath = "books/$targetId/${newCover.name}"
              } else if (book.coverChoice >= 0) {
                existing.coverImagePath = null
              }
              existing.title = book.title
              existing.author = book.author
              existing.genre = book.genre
              existing.metadataEdited = book.metadataEdited
              existing.coverChoice = book.coverChoice
              count++
            }
            if (replace || newerReading) {
              val chapter = book.previewChapterId
              val usableLocation = chapter == null || existing.parserVersion == null ||
                (dao.getChapter(targetId, chapter) != null && book.previewBlockOffset < dao.countBlocks(chapter))
              if (usableLocation) {
                existing.previewChapterId = chapter
                existing.previewBlockOffset = book.previewBlockOffset
                existing.lastOpenedAt = book.lastOpenedAt
                existing.progressPercent = book.progressPercent
              }
              dao.updateBookFromBackup(existing)
            }
          }

          val position = positions[book.id]
          val currentPosition = dao.getReadingPosition(targetId)
          val usablePosition = position != null && (existing?.parserVersion == null ||
            (dao.getChapter(targetId, position.chapterId) != null && position.sentenceIndex < dao.countChapterSentences(position.chapterId)))
          if (position != null && usablePosition && (replace || currentPosition == null || currentPosition.updatedAt < position.updatedAt)) {
            position.bookId = targetId
            dao.saveReadingPosition(position)
          } else if (position == null && replace) {
            dao.clearReadingPosition(targetId)
          }
        }
      }
    } catch (error: Exception) {
      for (installed in createdRoots) {
        installed.deleteRecursively()
        val previous = File(staging, "previous-${installed.name}")
        if (previous.exists()) previous.renameTo(installed)
      }
      throw error
    }

    for ((old, new) in idMap) {
      val filesInBackup = File(staging, "audio/$old")
      val destination = File(files, "audio/$new")
      if (old == new && filesInBackup.isDirectory && !destination.exists()) {
        // Generated audio is optional. Originals and reading state are already committed.
        destination.parentFile?.mkdirs()
        filesInBackup.renameTo(destination)
      }
    }
    return ImportResult(count, idMap, toPrepare)
  }

  private fun moveFile(from: File, to: File) {
    check(!to.exists() && from.renameTo(to)) { "Could not install a restored book file." }
  }

  private fun validateManifest(manifest: JSONObject): JSONObject {
    require(manifest.optInt("version") == 1 && manifest.optInt("bookCount", -1) >= 0) {
      "This backup format is not supported."
    }
    return manifest
  }

  private fun backedUpBooks(manifest: JSONObject, dump: JSONObject): List<BookEntity> {
    val records = dump.getJSONArray("books")
    require(records.length() == manifest.getInt("bookCount")) { "The backup library index is incomplete." }
    val ids = hashSetOf<String>()
    val hashes = hashSetOf<String>()
    return List(records.length()) { index ->
      val record = records.getJSONObject(index)
      BookEntity().apply {
        id = record.getString("id")
        require(runCatching { UUID.fromString(id).toString() == id }.getOrDefault(false) && ids.add(id)) {
          "The backup contains a duplicate or invalid book ID."
        }
        sourceSha256 = record.getString("sourceSha256")
        require(sourceHash.matches(sourceSha256) && hashes.add(sourceSha256)) { "Invalid or duplicate book checksum." }
        format = record.getString("format")
        require(format in supportedFormats) { "The backup contains an unsupported book format." }
        storedFilePath = "books/$id/source.$format"
        require(record.getString("storedFilePath") == storedFilePath) { "The backup contains an invalid book path." }
        sourceFileName = record.optString("sourceFileName", "book.$format")
        sourceSizeBytes = record.getLong("sourceSizeBytes")
        require(sourceSizeBytes in 1L..MAX_SOURCE_BYTES) { "The backup contains an invalid book size." }
        mimeType = record.optString("mimeType", "application/octet-stream")
        title = record.optString("title", "Untitled")
        author = record.optString("author", "Unknown author")
        genre = record.optString("genre", "Uncategorized")
        coverChoice = record.optInt("coverChoice", -1)
        coverImagePath = record.optString("coverImagePath").takeIf { path ->
          path.startsWith("books/$id/cover-") && path.substringAfterLast('/').matches(Regex("cover-[a-zA-Z0-9-]+[.]jpg")) && path.count { it == '/' } == 2
        }
        importState = "pending_parse"
        progressPercent = record.optInt("progressPercent").coerceIn(0, 100)
        previewChapterId = record.optString("previewChapterId").takeIf { it.isNotEmpty() }
        previewBlockOffset = record.optInt("previewBlockOffset").coerceAtLeast(0)
        lastOpenedAt = record.optLong("lastOpenedAt").takeIf { it > 0 }
        metadataEdited = record.optBoolean("metadataEdited", true)
        createdAt = record.optLong("createdAt", System.currentTimeMillis())
        updatedAt = record.optLong("updatedAt", createdAt)
      }
    }
  }

  private fun readingPositions(dump: JSONObject): Map<String, ReadingPositionEntity> {
    val records = dump.optJSONArray("readingPositions") ?: return emptyMap()
    return (0 until records.length()).map { index ->
      val record = records.getJSONObject(index)
      ReadingPositionEntity().apply {
        bookId = record.getString("bookId")
        chapterId = record.getString("chapterId")
        sentenceIndex = record.getInt("sentenceIndex").coerceAtLeast(0)
        audioOffsetMs = record.optLong("audioOffsetMs").coerceAtLeast(0)
        updatedAt = record.optLong("updatedAt")
      }
    }.associateBy { it.bookId }
  }

  private fun readArchiveJson(zip: ZipInputStream): JSONObject {
    val bytes = java.io.ByteArrayOutputStream()
    copyArchiveEntry(zip, bytes, MAX_JSON_BYTES.toLong())
    return JSONObject(bytes.toString("UTF-8"))
  }

  private fun unpackBackup(zip: ZipInputStream, staging: File) {
    val available = (staging.usableSpace - STORAGE_RESERVE).coerceAtLeast(0L)
    var written = 0L
    val seen = hashSetOf<String>()
    while (true) {
      val entry = zip.nextEntry ?: break
      val name = entry.name
      val parts = name.trimEnd('/').split('/')
      require(parts.none { it.isEmpty() || it == "." || it == ".." || '\\' in it || '\u0000' in it } &&
        (name == "annotations.json" || name == "preferences.json" || parts.first() in setOf("books", "audio"))) {
        "The backup contains an invalid file path."
      }
      require(seen.add(name) && seen.size <= 100_000) { "The backup contains duplicate or too many files." }
      if (entry.isDirectory) continue
      val target = File(staging, name)
      target.parentFile?.mkdirs()
      val limit = if (parts.size == 1) MAX_JSON_BYTES.toLong() else available - written
      written += target.outputStream().use { copyArchiveEntry(zip, it, minOf(limit, available - written)) }
    }
  }

  private fun copyArchiveEntry(input: InputStream, output: java.io.OutputStream, limit: Long): Long {
    var total = 0L
    val buffer = ByteArray(32 * 1024)
    while (true) {
      val count = input.read(buffer)
      if (count == -1) return total
      total += count
      require(total <= limit) { "The backup is too large or this device is low on storage." }
      output.write(buffer, 0, count)
    }
  }

  private fun sha256(file: File): String {
    val digest = MessageDigest.getInstance("SHA-256")
    file.inputStream().use { input ->
      val buffer = ByteArray(32 * 1024)
      while (true) {
        val count = input.read(buffer)
        if (count == -1) break
        digest.update(buffer, 0, count)
      }
    }
    return digest.digest().joinToString("") { "%02x".format(it.toInt() and 0xff) }
  }

  @ReactMethod
  fun exportDiagnostics(sanitizedDataJson: String, promise: Promise) {
    executor.execute {
      try {
        val filesDir = reactApplicationContext.filesDir
        val cacheDir = reactApplicationContext.cacheDir
        val diagFile = File(cacheDir, "aireader_diagnostics.txt")

        val actManager = reactApplicationContext.getSystemService(Context.ACTIVITY_SERVICE) as ActivityManager
        val memInfo = ActivityManager.MemoryInfo()
        actManager.getMemoryInfo(memInfo)

        val totalRamMb = memInfo.totalMem / (1024 * 1024)
        val availRamMb = memInfo.availMem / (1024 * 1024)

        val modelsDir = File(filesDir, "model-packs")
        val audioDir = File(filesDir, "audio")
        val booksDir = File(filesDir, "books")

        val timestamp = SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(Date())

        val report = buildString {
          appendLine("=== AI BOOK READER DIAGNOSTICS REPORT ===")
          appendLine("Generated: $timestamp")
          appendLine("Privacy notice: This report strictly excludes book titles, book content, notes, and voice audio.")
          appendLine()
          appendLine("--- DEVICE SPECIFICATIONS ---")
          appendLine("Manufacturer: ${Build.MANUFACTURER}")
          appendLine("Brand / Model: ${Build.BRAND} ${Build.MODEL}")
          appendLine("Android OS: ${Build.VERSION.RELEASE} (API ${Build.VERSION.SDK_INT})")
          appendLine("Device Codename: ${Build.DEVICE}")
          appendLine("Total RAM: ${totalRamMb} MB")
          appendLine("Available RAM: ${availRamMb} MB")
          appendLine("Low Memory Warning: ${memInfo.lowMemory}")
          appendLine()
          appendLine("--- STORAGE METRICS ---")
          appendLine("Internal Storage Total: ${filesDir.totalSpace / (1024 * 1024)} MB")
          appendLine("Internal Storage Free: ${filesDir.usableSpace / (1024 * 1024)} MB")
          appendLine("Voice Models Installed: ${getFolderSize(modelsDir) / (1024 * 1024)} MB")
          appendLine("Generated Audio Cache: ${getFolderSize(audioDir) / (1024 * 1024)} MB")
          appendLine("Books & Covers Storage: ${getFolderSize(booksDir) / (1024 * 1024)} MB")
          appendLine()
          appendLine("--- APP RUNTIME METRICS (SANITIZED) ---")
          try {
            val json = JSONObject(sanitizedDataJson)
            val keys = json.keys()
            while (keys.hasNext()) {
              val key = keys.next()
              appendLine("$key: ${json.opt(key)}")
            }
          } catch (_: Exception) {
            appendLine("App Data: $sanitizedDataJson")
          }
          appendLine()
          appendLine("=== END OF REPORT ===")
        }

        diagFile.writeText(report, Charsets.UTF_8)

        val uri = FileProvider.getUriForFile(
          reactApplicationContext,
          "${reactApplicationContext.packageName}.fileprovider",
          diagFile
        )

        val sendIntent = Intent(Intent.ACTION_SEND).apply {
          type = "text/plain"
          putExtra(Intent.EXTRA_STREAM, uri)
          putExtra(Intent.EXTRA_SUBJECT, "AI Book Reader Diagnostics")
          addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }

        val chooser = Intent.createChooser(sendIntent, "Share Diagnostics Report").apply {
          addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }
        reactApplicationContext.startActivity(chooser)

        promise.resolve(uri.toString())
      } catch (e: Exception) {
        promise.reject("DIAGNOSTICS_EXPORT_FAILED", "Failed to export diagnostics report.", e)
      }
    }
  }

  @ReactMethod
  fun deleteAllAppData(promise: Promise) {
    executor.execute {
      try {
        AutoBackup.disconnect(reactApplicationContext)
        AutoBackup.prefs(reactApplicationContext).edit().clear().commit()
        SpeechOptions.clear(reactApplicationContext)
        ReadingTime.prefs(reactApplicationContext).edit().clear().commit()
        // 1. Cancel all background WorkManager jobs
        WorkManager.getInstance(reactApplicationContext).cancelAllWork()

        // 2. Clear database
        database.clearAllTables()

        // 3. Delete files
        val filesDir = reactApplicationContext.filesDir
        File(filesDir, "books").deleteRecursively()
        File(filesDir, "audio").deleteRecursively()
        File(filesDir, "model-packs").deleteRecursively()

        // 4. Delete cache
        reactApplicationContext.cacheDir.deleteRecursively()

        promise.resolve(true)
      } catch (e: Exception) {
        promise.reject("DELETE_ALL_FAILED", "Failed to completely delete application data.", e)
      }
    }
  }

  private fun openInputStreamFromUri(uriString: String): InputStream? {
    return try {
      if (uriString.startsWith("content://") || uriString.startsWith("file://")) {
        reactApplicationContext.contentResolver.openInputStream(Uri.parse(uriString))
      } else {
        FileInputStream(File(uriString))
      }
    } catch (_: Exception) {
      null
    }
  }

}
