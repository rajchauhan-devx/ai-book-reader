package com.aireader.library

import android.content.Context
import java.io.DataInputStream
import java.io.DataOutputStream
import java.io.File
import java.util.zip.ZipFile
import org.jsoup.Jsoup
import org.jsoup.nodes.Element
import org.jsoup.parser.Parser

internal data class RecordedClip(
  val chapter: String, val first: Int, val last: Int, val track: String, val begin: Int, val end: Int,
)

internal object RecordedNarration {
  private const val MAX_CLIPS = 100_000
  private const val MAX_TRACK = 250L * 1024 * 1024
  private val audioTypes = setOf("audio/mpeg", "audio/mp4", "audio/aac", "audio/ogg", "audio/wav", "audio/x-wav")
  private val clockPattern = Regex("""(\d+(?:\.\d+)?)(ms|min|h|s)?""")
  private const val MAX_MEMORY_CACHE = 64
  private val memoryCache = object : LinkedHashMap<String, List<RecordedClip>>(16, 0.75f, true) {
    override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, List<RecordedClip>>): Boolean =
      size > MAX_MEMORY_CACHE
  }

  fun preferences(context: Context) = context.getSharedPreferences("recorded-narration", Context.MODE_PRIVATE)

  @Synchronized
  fun clips(context: Context, book: BookEntity?, dao: LibraryDao): List<RecordedClip> {
    if (book == null || book.format != "epub" || book.importState != "ready") return emptyList()
    val source = File(context.filesDir, book.storedFilePath)
    val key = source.absolutePath + book.parserVersion
    memoryCache[key]?.let { return it }
    val index = File(source.parentFile, "read-along-v1-" + textHash(book.parserVersion.orEmpty()).take(8))
    val clips = runCatching {
      DataInputStream(index.inputStream().buffered()).use { input ->
        val count = input.readInt()
        require(count in 0..MAX_CLIPS)
        List(count) { RecordedClip(input.readUTF(), input.readInt(), input.readInt(), input.readUTF(), input.readInt(), input.readInt()) }
      }
    }.getOrElse {
      val parsed = runCatching {
        ZipFile(source).use { zip -> read(zip, { dao.listChapters(book.id) }, { dao.chapterSentences(it).map { s -> s.text } }) }
      }.getOrElse { return emptyList() }
      val temp = File(index.parentFile, index.name + ".tmp")
      runCatching {
        DataOutputStream(temp.outputStream().buffered()).use { out ->
          out.writeInt(parsed.size)
          parsed.forEach { c ->
            out.writeUTF(c.chapter); out.writeInt(c.first); out.writeInt(c.last)
            out.writeUTF(c.track); out.writeInt(c.begin); out.writeInt(c.end)
          }
        }
        temp.renameTo(index)
      }
      parsed
    }
    memoryCache[key] = clips
    return clips
  }

  internal fun clock(value: String): Int? {
    val parts = value.trim().split(':')
    val seconds = if (parts.size in 2..3) {
      if (!parts.dropLast(1).all { it.matches(Regex("""\d+""")) } ||
        !parts.last().matches(Regex("""\d+(?:\.\d+)?"""))) return null
      parts.fold(0.0) { sum, part -> sum * 60 + part.toDouble() }
    } else {
      val match = clockPattern.matchEntire(value.trim()) ?: return null
      val factor = when (match.groupValues[2]) { "ms" -> 0.001; "min" -> 60.0; "h" -> 3600.0; else -> 1.0 }
      match.groupValues[1].toDouble() * factor
    }
    return (seconds * 1000).takeIf { it in 0.0..Int.MAX_VALUE.toDouble() }?.let { Math.round(it).toInt() }
  }

  private fun compact(text: String) = text.filterNot { it.isWhitespace() || it in "\u00AD\u200B\uFEFF" }

  internal fun read(zip: ZipFile, chapters: () -> List<ChapterEntity>, sentences: (String) -> List<String>): List<RecordedClip> {
    fun doc(path: String, html: Boolean = false): Element? {
      val entry = zip.getEntry(path)?.takeIf { it.size in 1..16L * 1024 * 1024 } ?: return null
      return zip.getInputStream(entry).use { Jsoup.parse(it, null, "", if (html) Parser.htmlParser() else Parser.xmlParser()) }
    }
    fun resolve(base: String, href: String) = runCatching { EpubBookParser.resolve(base, href) }.getOrNull()
    val root = doc("META-INF/container.xml")?.selectFirst("rootfile")?.attr("full-path") ?: return emptyList()
    val opf = doc(resolve("", root) ?: return emptyList()) ?: return emptyList()
    val items = opf.select("manifest > item").associateBy { it.id() }
    if (items.values.none { it.hasAttr("media-overlay") }) return emptyList()
    val audio = items.values.filter { it.attr("media-type") in audioTypes }.mapNotNull { resolve(root, it.attr("href")) }.toSet()
    val groups = chapters().groupBy { it.sourceAnchor?.removePrefix("epub:")?.substringBefore('#') }
    val result = mutableListOf<RecordedClip>()
    for (item in items.values.filter { it.hasAttr("media-overlay") }) {
      val path = resolve(root, item.attr("href")) ?: continue
      val group = groups[path] ?: continue
      val overlay = items[item.attr("media-overlay")] ?: continue
      val smilPath = resolve(root, overlay.attr("href")) ?: continue
      val timing = doc(smilPath) ?: continue
      val body = doc(path, true)?.selectFirst("body") ?: continue
      body.select("script,style,iframe,object,embed,template,noscript,audio,video,svg,math,[hidden],[aria-hidden=true]").remove()
      val passage = StringBuilder()
      val ends = ArrayList<Int>()
      val locations = ArrayList<Pair<String, Int>>()
      for (chapter in group) sentences(chapter.id).forEachIndexed { index, text ->
        passage.append(compact(text))
        ends.add(passage.length)
        locations.add(chapter.id to index)
      }
      if (ends.isEmpty()) continue
      val targets = body.getAllElements().filter { it.hasAttr("id") }.associateBy { it.id() }
      // When extracted text matches the DOM, use exact offsets even for repeated dialogue.
      val domText = StringBuilder()
      val offsets = HashMap<String, Int>()
      org.jsoup.select.NodeTraversor.traverse(object : org.jsoup.select.NodeVisitor {
        override fun head(node: org.jsoup.nodes.Node, depth: Int) {
          if (node is Element && node.hasAttr("id")) offsets[node.id()] = domText.length
          if (node is org.jsoup.nodes.TextNode) domText.append(compact(node.wholeText))
        }
        override fun tail(node: org.jsoup.nodes.Node, depth: Int) {}
      }, body)
      val aligned = domText.toString().contentEquals(passage)
      var cursor = 0
      for (par in timing.select("par")) {
        val text = par.selectFirst("text[src]")?.attr("src") ?: continue
        val sound = par.selectFirst("audio[src]") ?: continue
        if (resolve(smilPath, text) != path) continue
        val track = resolve(smilPath, sound.attr("src")) ?: continue
        if (track !in audio || zip.getEntry(track)?.size !in 1L..MAX_TRACK) continue
        val begin = if (sound.hasAttr("clipBegin")) clock(sound.attr("clipBegin")) ?: continue else 0
        val end = if (sound.hasAttr("clipEnd")) clock(sound.attr("clipEnd")) ?: continue else -1
        if (end != -1 && end <= begin) continue
        val id = runCatching { java.net.URI(text.replace(" ", "%20")).fragment }.getOrNull()
        val target = if (id.isNullOrEmpty()) body else targets[id] ?: continue
        val words = compact(target.wholeText())
        if (words.isEmpty()) continue
        val start = if (aligned) offsets[id] ?: 0 else passage.indexOf(words, cursor)
        if (start < 0 || start + words.length > passage.length) continue
        cursor = start + words.length
        fun at(offset: Int): Pair<String, Int> {
          val idx = ends.binarySearch(offset + 1)
          return locations[if (idx < 0) -idx - 1 else idx]
        }
        val first = at(start)
        val last = at(cursor - 1)
        result.add(RecordedClip(first.first, first.second, if (last.first == first.first) last.second else first.second, track, begin, end))
        require(result.size <= MAX_CLIPS)
      }
    }
    return result
  }

  /** Track names from the archive are never filesystem paths in private storage. */
  @Synchronized
  fun trackFile(context: Context, bookId: String, track: String): File {
    val root = File(context.filesDir, "books/$bookId")
    val output = File(root, "recording-" + textHash(track))
    if (output.isFile && output.length() > 0) return output
    ZipFile(File(root, "source.epub")).use { zip ->
      val entry = requireNotNull(zip.getEntry(track))
      require(entry.size in 1..MAX_TRACK)
      val temp = File.createTempFile("recording-", ".part", root)
      try {
        require(root.usableSpace > entry.size + 8 * 1024 * 1024)
        zip.getInputStream(entry).use { input -> temp.outputStream().use { out ->
          val buffer = ByteArray(65536)
          var size = 0L
          while (true) {
            val n = input.read(buffer)
            if (n < 0) break
            size += n
            require(size <= entry.size)
            out.write(buffer, 0, n)
          }
          require(size == entry.size)
        } }
        check(temp.renameTo(output))
      } finally { temp.delete() }
    }
    return output
  }
}
