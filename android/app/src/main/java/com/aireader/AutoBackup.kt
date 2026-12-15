package com.aireader

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.work.*
import com.aireader.library.LibraryDatabase
import java.io.File
import java.io.InputStream
import java.security.MessageDigest
import java.util.concurrent.TimeUnit

internal object AutoBackup {
  const val flags = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
  private const val periodic = "library-auto-backup"
  private const val pending = "library-backup-soon"
  fun prefs(c: Context) = c.getSharedPreferences("archive-target", Context.MODE_PRIVATE)
  fun enabled(c: Context) = prefs(c).contains("uri")
  private fun recovery(c: Context) = File(c.noBackupFilesDir, "previous-library.zip")

  private fun digest(stream: InputStream): String {
    val hash = MessageDigest.getInstance("SHA-256")
    stream.use {
      val buffer = ByteArray(65536)
      while (true) {
        val n = it.read(buffer)
        if (n < 0) break
        hash.update(buffer, 0, n)
      }
    }
    return android.util.Base64.encodeToString(hash.digest(), android.util.Base64.NO_WRAP)
  }

  private fun documentHash(c: Context, uri: Uri) =
    digest(c.contentResolver.openInputStream(uri) ?: error("Cannot read the backup."))

  @Synchronized fun connect(c: Context, uri: Uri, file: File) {
    val resolver = c.contentResolver
    val old = prefs(c).getString("uri", null)
    resolver.takePersistableUriPermission(uri, flags)
    try {
      check(resolver.persistedUriPermissions.any { it.uri == uri && it.isReadPermission && it.isWritePermission })
      val hash = digest(file.inputStream())
      check(hash == documentHash(c, uri))
      val authority = uri.authority.orEmpty()
      val label = if (authority.startsWith("com.google.android.apps.docs")) "Google Drive"
        else resolver.query(uri, arrayOf("_display_name"), null, null, null)?.use {
          if (it.moveToFirst()) it.getString(0) else null
        } ?: "Selected file"
      val job = PeriodicWorkRequestBuilder<LibraryBackupWorker>(15, TimeUnit.MINUTES)
        .setConstraints(Constraints.Builder().setRequiresStorageNotLow(true).build()).build()
      WorkManager.getInstance(c).enqueueUniquePeriodicWork(periodic, ExistingPeriodicWorkPolicy.UPDATE, job)
      check(prefs(c).edit().putString("uri", uri.toString()).putString("hash", hash)
        .putString("location", label).remove("fingerprint").remove("error")
        .putLong("lastSaved", System.currentTimeMillis()).commit())
      if (old != null && old != uri.toString()) runCatching { resolver.releasePersistableUriPermission(Uri.parse(old), flags) }
    } catch (e: Exception) {
      runCatching { resolver.releasePersistableUriPermission(uri, flags) }
      throw e
    }
  }

  @Synchronized fun disconnect(c: Context) {
    val uri = prefs(c).getString("uri", null)
    WorkManager.getInstance(c).apply { cancelUniqueWork(periodic); cancelUniqueWork(pending) }
    prefs(c).edit().remove("uri").remove("hash").remove("location").remove("error")
      .remove("annotations").remove("preferences").remove("fingerprint").remove("lastSaved").commit()
    if (uri != null) runCatching { c.contentResolver.releasePersistableUriPermission(Uri.parse(uri), flags) }
    recovery(c).delete()
  }

  fun metadata(c: Context, annotations: String, preferences: String) {
    check(prefs(c).edit().putString("annotations", annotations).putString("preferences", preferences).commit())
  }

  fun enqueue(c: Context) {
    if (!enabled(c)) return
    val work = OneTimeWorkRequestBuilder<LibraryBackupWorker>().setInitialDelay(20, TimeUnit.SECONDS).build()
    WorkManager.getInstance(c).enqueueUniqueWork(pending, ExistingWorkPolicy.KEEP, work)
  }

  @Synchronized fun runBackup(c: Context, force: Boolean = false) {
    val p = prefs(c)
    val uri = Uri.parse(p.getString("uri", null) ?: return)
    val notes = p.getString("annotations", null) ?: return
    val settings = p.getString("preferences", null) ?: return
    val dao = LibraryDatabase.get(c).libraryDao()
    val books = dao.listBooks()
    if (books.isEmpty()) {
      p.edit().putString("error", "Library empty. Your previous backup was kept.").apply()
      if (force) error("Add a book before updating this backup.")
      return
    }
    val stamp = books.sortedBy { it.id }.joinToString("|") {
      val pos = dao.getReadingPosition(it.id)
      listOf(it.id, it.updatedAt, it.progressPercent, it.previewBlockOffset, pos?.chapterId,
        pos?.sentenceIndex, pos?.audioOffsetMs).joinToString(":")
    }
    val revision = digest((stamp + notes + settings).byteInputStream())
    if (!force && revision == p.getString("fingerprint", null) && !p.contains("error")) return
    try {
      val archive = LibraryArchive(c).createArchive(false, notes, settings)
      val previous = recovery(c)
      fun save(file: File) {
        val stream = c.contentResolver.openOutputStream(uri, "wt") ?: error("Backup location unavailable")
        stream.use { out -> file.inputStream().use { it.copyTo(out) } }
      }
      try {
        check(archive.bookCount > 0)
        val expected = p.getString("hash", null)
        // Never replace a document another device has changed.
        if (!previous.isFile || digest(previous.inputStream()) != expected) {
          c.contentResolver.openInputStream(uri)!!.use { input -> previous.outputStream().use { input.copyTo(it) } }
          check(digest(previous.inputStream()) == expected) { "Backup changed elsewhere. Choose a new backup file." }
        } else {
          check(documentHash(c, uri) == expected) { "Backup changed elsewhere. Choose a new backup file." }
        }
        val nextHash = digest(archive.file.inputStream())
        try {
          save(archive.file)
          check(nextHash == documentHash(c, uri)) { "The updated backup could not be verified." }
        } catch (e: Exception) {
          runCatching { save(previous); check(documentHash(c, uri) == expected); previous.delete() }
          throw e
        }
        p.edit().putLong("lastSaved", System.currentTimeMillis()).putString("hash", nextHash)
          .putString("fingerprint", revision).remove("error").commit()
        previous.delete()
      } finally { archive.file.delete() }
    } catch (e: Exception) {
      p.edit().putString("error", "Could not verify the update. Check the file or choose a new location.").commit()
      throw e
    }
  }
}

class LibraryBackupWorker(c: Context, params: WorkerParameters) : Worker(c, params) {
  override fun doWork(): Result = try {
    AutoBackup.runBackup(applicationContext)
    Result.success()
  } catch (_: Exception) {
    if (runAttemptCount < 3) Result.retry() else Result.failure()
  }
}
