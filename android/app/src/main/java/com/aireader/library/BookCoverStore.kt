package com.aireader.library

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Canvas
import android.graphics.Color
import java.io.File
import java.io.FileOutputStream
import java.util.UUID

internal object BookCoverStore {
  fun ensureCoverIfMissing(context: Context, book: BookEntity, dao: LibraryDao): BookEntity {
    if (book.importState != "ready" || book.coverChoice != -1 || book.format !in setOf("pdf", "epub")) {
      return book
    }
    val booksRoot = File(context.filesDir, "books").canonicalFile
    val ownRoot = File(booksRoot, book.id).canonicalFile
    if (ownRoot.parentFile != booksRoot) return book

    val existingFile = book.coverImagePath?.let { File(context.filesDir, it).canonicalFile }
    if (existingFile != null && existingFile.parentFile == ownRoot && existingFile.isFile) {
      return book
    }

    val marker = File(ownRoot, ".cover-checked-v1")
    if (marker.isFile) return book

    val source = runCatching { File(context.filesDir, book.storedFilePath).canonicalFile }.getOrNull()
    if (source == null || source.parentFile != ownRoot || !source.isFile) return book

    val bytes = when (book.format) {
      "pdf" -> PdfBookParser.extractCover(source)
      "epub" -> EpubBookParser.extractCoverFromFile(source)
      else -> null
    }
    val saved = bytes?.let { runCatching { save(it, ownRoot, UUID.randomUUID().toString()) }.getOrNull() }
    if (saved != null) {
      val relative = "books/${book.id}/${saved.name}"
      dao.updateCoverImagePath(book.id, relative)
      runCatching { marker.writeText("ok") }
      return dao.getBook(book.id) ?: book.apply { coverImagePath = relative }
    }
    runCatching { marker.writeText("none") }
    return book
  }

  fun save(bytes: ByteArray, root: File, token: String): File? {
    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
    if (bounds.outWidth <= 0 || bounds.outHeight <= 0 || bounds.outWidth.toLong() * bounds.outHeight > 64_000_000) return null
    val options = BitmapFactory.Options().apply {
      var sample = 1
      while (bounds.outWidth / sample > 900 || bounds.outHeight / sample > 1400) sample *= 2
      inSampleSize = sample
    }
    val decoded = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, options) ?: return null
    val image = if (decoded.hasAlpha()) {
      val opaque = Bitmap.createBitmap(decoded.width, decoded.height, Bitmap.Config.ARGB_8888)
      Canvas(opaque).apply {
        drawColor(Color.WHITE)
        drawBitmap(decoded, 0f, 0f, null)
      }
      decoded.recycle()
      opaque
    } else {
      decoded
    }
    val target = File(root, "cover-$token.jpg")
    var saved = false
    try {
      FileOutputStream(target).use { stream ->
        if (!image.compress(Bitmap.CompressFormat.JPEG, 88, stream)) return null
        stream.fd.sync()
      }
      saved = true
      return target
    } finally { image.recycle(); if (!saved) target.delete() }
  }
}
