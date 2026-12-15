package com.aireader

import android.content.Context
import com.aireader.library.LibraryDatabase
import java.io.*
import java.text.SimpleDateFormat
import java.util.*
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream
import org.json.JSONArray
import org.json.JSONObject

internal data class BackupArchive(val file: File, val bookCount: Int)

internal class LibraryArchive(private val reactApplicationContext: Context) {
  private val database = LibraryDatabase.get(reactApplicationContext)
  fun createArchive(includeAudio: Boolean, annotationsJson: String, preferencesJson: String): BackupArchive {
    val filesDir = reactApplicationContext.filesDir
    val backupDir = File(reactApplicationContext.cacheDir, "backups").apply { mkdirs() }
    val timestamp = SimpleDateFormat("yyyyMMdd_HHmmss_SSS", Locale.US).format(Date())
    val backupFile = File(backupDir, "aireader_backup_${timestamp}_${UUID.randomUUID().toString().take(6)}.aireader.zip")
    val dao = database.libraryDao()
    val (books, positions) = database.runInTransaction(java.util.concurrent.Callable {
      val snapshot = dao.listBooks()
      snapshot to snapshot.mapNotNull { dao.getReadingPosition(it.id) }
    })

    val dbDump = JSONObject().apply {
      val booksArray = JSONArray()
      for (b in books) {
        val bookObj = JSONObject().apply {
          put("id", b.id)
          put("sourceSha256", b.sourceSha256)
          put("storedFilePath", b.storedFilePath)
          put("sourceFileName", b.sourceFileName)
          put("sourceSizeBytes", b.sourceSizeBytes)
          put("mimeType", b.mimeType)
          put("format", b.format)
          put("title", b.title)
          put("author", b.author)
          put("genre", b.genre)
          put("coverChoice", b.coverChoice)
          put("coverImagePath", b.coverImagePath)
          put("progressPercent", b.progressPercent)
          put("lastOpenedAt", b.lastOpenedAt)
          put("previewChapterId", b.previewChapterId)
          put("previewBlockOffset", b.previewBlockOffset)
          put("metadataEdited", b.metadataEdited)
          put("createdAt", b.createdAt)
          put("updatedAt", b.updatedAt)
        }
        booksArray.put(bookObj)
      }
      put("books", booksArray)

      val posArray = JSONArray()
      for (p in positions) {
        val posObj = JSONObject().apply {
          put("bookId", p.bookId)
          put("chapterId", p.chapterId)
          put("sentenceIndex", p.sentenceIndex)
          put("audioOffsetMs", p.audioOffsetMs)
          put("updatedAt", p.updatedAt)
        }
        posArray.put(posObj)
      }
      put("readingPositions", posArray)
    }

    // 2. Build Manifest
    val isoFormat = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
      timeZone = TimeZone.getTimeZone("UTC")
    }
    val manifest = JSONObject().apply {
      put("version", 1)
      put("appVersion", "0.0.1")
      put("createdAt", isoFormat.format(Date()))
      put("bookCount", books.size)
      put("hasAudio", includeAudio)
    }

    var completed = false
    try {
      ZipOutputStream(BufferedOutputStream(FileOutputStream(backupFile))).use { zos ->
        addZipEntry(zos, "manifest.json", manifest.toString(2).toByteArray(Charsets.UTF_8))
        addZipEntry(zos, "database_export.json", dbDump.toString(2).toByteArray(Charsets.UTF_8))
        addZipEntry(zos, "annotations.json", annotationsJson.toByteArray(Charsets.UTF_8))
        addZipEntry(zos, "preferences.json", preferencesJson.toByteArray(Charsets.UTF_8))

        for (book in books) {
          val source = File(filesDir, book.storedFilePath)
          check(source.isFile) { "A book file is missing: ${book.title}. Reimport it before saving a full backup." }
          addFileToZip(zos, source, book.storedFilePath)
          book.coverImagePath?.let { path ->
            val cover = File(filesDir, path)
            if (cover.isFile) addFileToZip(zos, cover, path)
          }
        }
        if (includeAudio) {
          books.forEach { addFolderToZip(zos, File(filesDir, "audio/${it.id}"), "audio/${it.id}") }
        }
      }
      completed = true
      return BackupArchive(backupFile, books.size)
    } finally {
      if (!completed) backupFile.delete()
    }
  }

  private fun addZipEntry(zos: ZipOutputStream, name: String, bytes: ByteArray) {
    val entry = ZipEntry(name).apply {
      time = System.currentTimeMillis()
      size = bytes.size.toLong()
    }
    zos.putNextEntry(entry)
    zos.write(bytes)
    zos.closeEntry()
  }

  private fun addFolderToZip(zos: ZipOutputStream, folder: File, baseName: String) {
    val files = folder.listFiles() ?: return
    for (file in files) {
      val entryName = "$baseName/${file.name}"
      if (file.isDirectory) {
        addFolderToZip(zos, file, entryName)
      } else {
        addFileToZip(zos, file, entryName)
      }
    }
  }

  private fun addFileToZip(zos: ZipOutputStream, file: File, name: String) {
    zos.putNextEntry(ZipEntry(name).apply {
      time = file.lastModified()
      size = file.length()
    })
    file.inputStream().use { it.copyTo(zos) }
    zos.closeEntry()
  }
}
