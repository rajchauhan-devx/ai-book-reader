package com.aireader.library

import java.io.ByteArrayInputStream
import java.io.ByteArrayOutputStream
import java.io.File
import java.net.URI
import java.util.zip.ZipFile
import org.jsoup.Jsoup
import org.jsoup.nodes.Document
import org.jsoup.nodes.Element
import org.jsoup.nodes.Node
import org.jsoup.nodes.TextNode
import org.jsoup.parser.Parser
import org.jsoup.select.NodeTraversor
import org.jsoup.select.NodeVisitor

internal object EpubBookParser {
  const val VERSION = "epub-1"
  private const val MAX_ENTRY = 16 * 1024 * 1024
  private const val MAX_COVER_ENTRY = 12 * 1024 * 1024
  private const val MAX_EXPANDED = 1024L * 1024 * 1024
  private val blockTags = setOf("p", "div", "section", "article", "h1", "h2", "h3", "h4", "h5", "h6", "li", "blockquote", "pre", "tr", "dt", "dd", "figcaption")
  private val space = Regex("[\\s\\p{Z}]+")
  private val imageTypes = setOf("image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif")
  private val imageExts = setOf("jpg", "jpeg", "png", "webp", "gif")
  private val htmlTypes = setOf("application/xhtml+xml", "text/html", "image/svg+xml")
  private val htmlExts = setOf("xhtml", "html", "htm", "svg")

  fun parse(file: File, identity: String, check: () -> Unit = {}, progress: (Int, String) -> Unit = { _, _ -> }): ParsedDocument {
    try {
      ZipFile(file).use { zip ->
        val entries = zip.entries().asSequence().toList()
        if (entries.size > 10_000) unsafe("This EPUB contains too many files.")
        val names = HashSet<String>()
        var expanded = 0L
        val buffer = ByteArray(64 * 1024)
        entries.forEachIndexed { index, entry ->
          check()
          val name = entry.name
          if (name.startsWith('/') || name.contains('\\') || name.contains('\u0000') || name.split('/').any { it == ".." || it == "." } || Regex("^[A-Za-z]:").containsMatchIn(name) || !names.add(name)) unsafe("This EPUB has unsafe or duplicate internal paths.")
          if (!entry.isDirectory) zip.getInputStream(entry).use { input ->
            while (true) {
              check()
              val read = input.read(buffer)
              if (read < 0) break
              expanded += read
              if (expanded > MAX_EXPANDED) unsafe("This EPUB expands beyond the 1 GiB safety limit.")
            }
          }
          if (index % 20 == 0) progress((index * 15 / entries.size.coerceAtLeast(1)).coerceAtMost(15), "Checking EPUB contents")
        }

        fun bytes(path: String, limit: Int = MAX_ENTRY): ByteArray {
          val entry = zip.getEntry(path) ?: throw PreparationFailure("BOOK_INVALID_EPUB", "The EPUB is missing an internal document.")
          if (entry.size > limit) unsafe("An EPUB document exceeds its safe size limit.")
          val output = ByteArrayOutputStream()
          zip.getInputStream(entry).use { input ->
            while (true) {
              check()
              val read = input.read(buffer)
              if (read < 0) break
              if (output.size() + read > limit) unsafe("An EPUB document exceeds its safe size limit.")
              output.write(buffer, 0, read)
            }
          }
          return output.toByteArray()
        }
        if (String(bytes("mimetype", 64), Charsets.US_ASCII) != "application/epub+zip") unsafe("This file is not an EPUB.")
        val container = xml(bytes("META-INF/container.xml", 1024 * 1024))
        val root = elements(container, "rootfile").firstOrNull()?.attr("full-path") ?: unsafe("This EPUB has no package document.")
        val packagePath = resolve("", root)
        val opf = xml(bytes(packagePath, 4 * 1024 * 1024))
        val manifest = elements(opf, "item").associateBy { it.attr("id") }
        if (manifest.size != elements(opf, "item").size || manifest.containsKey("")) unsafe("The EPUB manifest has duplicate or missing IDs.")
        if (zip.getEntry("META-INF/rights.xml") != null) protectedBook()
        zip.getEntry("META-INF/encryption.xml")?.let {
          val encryption = xml(bytes(it.name, 1024 * 1024))
          elements(encryption, "EncryptionMethod").forEach { method ->
            if (method.attr("Algorithm") !in setOf("http://www.idpf.org/2008/embedding", "http://ns.adobe.com/pdf/enc#RC")) protectedBook()
          }
          if (elements(encryption, "EncryptedData").size != elements(encryption, "EncryptionMethod").size) protectedBook()
          elements(encryption, "CipherReference").forEach { reference ->
            val target = resolve("", reference.attr("URI"))
            val item = manifest.values.find { resolve(packagePath, it.attr("href")) == target }
            if (item == null || !item.attr("media-type").let { type -> type.startsWith("font/") || type in setOf("application/vnd.ms-opentype", "application/font-sfnt", "application/font-woff") }) protectedBook()
          }
        }

        val labels = linkedMapOf<String, String>()
        val semanticLabels = linkedMapOf<String, String>()
        fun normalizeSemanticType(type: String): String? = when (type.trim().lowercase()) {
          "cover" -> "Cover"
          "title-page", "titlepage" -> "Title Page"
          "copyright-page" -> "Copyright"
          "toc" -> "Table of Contents"
          "dedication" -> "Dedication"
          "acknowledgements", "acknowledgments" -> "Acknowledgments"
          "foreword" -> "Foreword"
          "preface" -> "Preface"
          "introduction" -> "Introduction"
          "prologue" -> "Prologue"
          else -> null
        }
        elements(opf, "reference").forEach { ref ->
          val href = ref.attr("href").trim()
          val typeLabel = normalizeSemanticType(ref.attr("type")) ?: ref.attr("title").trim().takeIf { it.isNotBlank() }
          if (href.isNotBlank() && typeLabel != null) {
            runCatching { location(packagePath, href).substringBefore('#') }.getOrNull()?.let { key ->
              semanticLabels.putIfAbsent(key, typeLabel.take(180))
            }
          }
        }
        val nav = manifest.values.firstOrNull { "nav" in it.attr("properties").split(' ') }
        if (nav != null) {
          val path = resolve(packagePath, nav.attr("href"))
          val document = html(bytes(path))
          val landmarks = document.select("nav").firstOrNull { it.attr("epub:type").split(' ').contains("landmarks") || it.attr("role") == "doc-landmarks" }
          landmarks?.select("a[href]")?.forEach { a ->
            val typeLabel = a.attr("epub:type").split(' ').firstNotNullOfOrNull(::normalizeSemanticType) ?: a.text().trim().takeIf { it.isNotBlank() }
            if (typeLabel != null) {
              runCatching { location(path, a.attr("href")).substringBefore('#') }.getOrNull()?.let { key ->
                semanticLabels.putIfAbsent(key, typeLabel.take(180))
              }
            }
          }
          val toc = document.select("nav").firstOrNull { it.attr("epub:type").split(' ').contains("toc") || it.attr("role") == "doc-toc" }
          (toc ?: document).select("a[href]").forEach { a ->
            runCatching { location(path, a.attr("href")) }.getOrNull()?.let { key -> labels.putIfAbsent(key, a.text().take(180)) }
          }
        } else {
          val ncx = manifest.values.firstOrNull { it.attr("media-type") == "application/x-dtbncx+xml" }
          if (ncx != null) {
            val path = resolve(packagePath, ncx.attr("href"))
            elements(xml(bytes(path)), "navPoint").forEach { point ->
              val content = elements(point, "content").firstOrNull()
              val text = elements(point, "text").firstOrNull()?.text()
              if (content != null && !text.isNullOrBlank()) labels.putIfAbsent(location(path, content.attr("src")), text.take(180))
            }
          }
        }
        val warnings = mutableListOf<String>()
        val builder = DocumentBuilder(identity, check)
        val spine = elements(opf, "itemref")
        if (spine.isEmpty() || spine.size > 1_000) unsafe("This EPUB has no usable reading order or too many chapters.")
        val seenSpine = HashSet<String>()
        spine.forEachIndexed { ordinal, ref ->
          check()
          val item = manifest[ref.attr("idref")] ?: unsafe("The EPUB reading order refers to a missing document.")
          val path = resolve(packagePath, item.attr("href"))
          if (!seenSpine.add(path)) unsafe("The EPUB repeats a reading-order document.")
          if (item.attr("media-type") !in setOf("application/xhtml+xml", "text/html")) {
            throw PreparationFailure("BOOK_EPUB_LAYOUT", "This EPUB contains image-only or unsupported reading-order content. Try a reflowable text edition.")
          }
          val doc = html(bytes(path))
          if (doc.select("script, iframe, object, embed, audio, video").isNotEmpty()) warnings.add("Active or multimedia content was ignored; only book text is shown.")
          doc.select("script,style,iframe,object,embed,template,noscript,audio,video,svg,math,[hidden],[aria-hidden=true],[role=doc-pagebreak]").remove()
          doc.getElementsByAttribute("epub:type")
            .filter { it.attr("epub:type").split(Regex("\\s+")).contains("pagebreak") }
            .forEach { it.remove() }
          doc.select("[style]").filter { Regex("(?i)(display\\s*:\\s*none|visibility\\s*:\\s*hidden)").containsMatchIn(it.attr("style")) }.forEach { it.remove() }
          val headingTitle = doc.selectFirst("h1,h2")?.text()?.trim()?.takeIf { it.isNotEmpty() }
          val title = labels[path] ?: labels.entries.firstOrNull { it.key.substringBefore('#') == path }?.value
            ?: headingTitle ?: semanticLabels[path] ?: doc.title().trim().ifBlank { "Chapter ${ordinal + 1}" }
          builder.chapter(title, "epub:$path")
          val content = StringBuilder()
          var blockNumber = 1
          var segment = 0
          var kind = "paragraph"
          var anchor = "epub:$path:block:0"
          fun flush() {
            if (content.isNotBlank()) {
              val raw = if (kind == "pre") content.toString() else content.toString().replace(space, " ")
              val cleaned = if (kind == "pre") raw else com.aireader.narration.TextNormalizer.fixLigatureSplits(
                raw.replace(Regex("[\\u00AD\\u200B\\uFEFF]"), "")
              )
              if (cleaned.isNotBlank()) {
                builder.block(cleaned, "$anchor:segment:${segment++}", if (kind == "pre") "paragraph" else kind)
              }
            }
            content.setLength(0)
          }
          NodeTraversor.traverse(object : NodeVisitor {
            override fun head(node: Node, depth: Int) {
              check()
              if (depth > 128) unsafe("The EPUB markup is too deeply nested.")
              when (node) {
                is TextNode -> {
                  content.append(node.wholeText)
                  if (content.length > 16_384) throw PreparationFailure("BOOK_PARSER_LIMIT", "An EPUB paragraph is too long for safe preparation.")
                }
                is Element -> {
                  val label = node.id().takeIf { it.isNotEmpty() }?.let { labels["$path#$it"] }
                  if (!label.isNullOrBlank()) { flush(); builder.chapter(label, "epub:$path#${node.id()}") }
                  val tag = node.normalName()
                  if (tag in blockTags) {
                    flush(); kind = if (tag.startsWith('h') && tag.length == 2) "heading" else if (tag == "pre") "pre" else "paragraph"
                    anchor = "epub:$path:block:${blockNumber++}" + node.id().takeIf { it.isNotEmpty() }?.let { "#$it" }.orEmpty()
                  }
                  if (tag == "br") content.append('\n')
                  if (tag == "td" || tag == "th") content.append(' ')
                }
              }
            }
            override fun tail(node: Node, depth: Int) { if (node is Element && node.normalName() in blockTags) flush() }
          }, doc.body())
          flush()
          progress(15 + ((ordinal + 1) * 65 / spine.size), "Extracting EPUB chapter ${ordinal + 1} of ${spine.size}")
        }
        val cover = extractCoverBytes(
          opf = opf,
          manifest = manifest,
          packagePath = packagePath,
          readEntry = { path, limit -> if (zip.getEntry(path) != null) bytes(path, limit) else null },
          onCoverWarning = { msg -> warnings.add(msg) },
        )
        val opfTitle = elements(opf, "title").firstOrNull { it.text().isNotBlank() }?.text()
        val opfAuthor = elements(opf, "creator").firstOrNull { it.text().isNotBlank() }?.text()
          ?: elements(opf, "contributor").firstOrNull { it.text().isNotBlank() }?.text()
        return builder.finish(VERSION, opfTitle, opfAuthor, warnings, cover)
      }
    } catch (error: PreparationFailure) { throw error }
    catch (error: Exception) {
      throw PreparationFailure(
        "BOOK_INVALID_EPUB",
        "This EPUB is damaged or has unsupported markup. Try another edition.",
      ).apply { initCause(error) }
    }
  }

  internal fun extractCoverFromFile(file: File): ByteArray? {
    if (!file.isFile) return null
    return try {
      ZipFile(file).use { zip ->
        val buffer = ByteArray(64 * 1024)
        fun readZipBytes(path: String, limit: Int): ByteArray? {
          val entry = zip.getEntry(path) ?: return null
          if (entry.size > limit) return null
          val output = ByteArrayOutputStream()
          zip.getInputStream(entry).use { input ->
            while (true) {
              val read = input.read(buffer)
              if (read < 0) break
              if (output.size() + read > limit) return null
              output.write(buffer, 0, read)
            }
          }
          return output.toByteArray()
        }
        val mimeBytes = readZipBytes("mimetype", 64) ?: return null
        if (String(mimeBytes, Charsets.US_ASCII) != "application/epub+zip") return null
        if (zip.getEntry("META-INF/rights.xml") != null) return null
        val container = xml(readZipBytes("META-INF/container.xml", 1024 * 1024) ?: return null)
        val root = elements(container, "rootfile").firstOrNull()?.attr("full-path") ?: return null
        val packagePath = resolve("", root)
        val opf = xml(readZipBytes(packagePath, 4 * 1024 * 1024) ?: return null)
        val manifest = elements(opf, "item").associateBy { it.attr("id") }
        extractCoverBytes(opf, manifest, packagePath, ::readZipBytes)
      }
    } catch (_: Throwable) {
      null
    }
  }

  private fun isImageMediaType(mediaType: String, href: String): Boolean {
    val cleanType = mediaType.trim().lowercase().substringBefore(';')
    if (cleanType in imageTypes) return true
    if (cleanType.isBlank()) {
      val ext = href.substringAfterLast('.', "").trim().lowercase()
      return ext in imageExts
    }
    return false
  }

  private fun isHtmlMediaType(mediaType: String, href: String): Boolean {
    val cleanType = mediaType.trim().lowercase().substringBefore(';')
    if (cleanType in htmlTypes) return true
    val ext = href.substringAfterLast('.', "").trim().lowercase()
    return ext in htmlExts
  }

  private fun isCoverNamedItem(item: Element): Boolean {
    val id = item.attr("id").trim().lowercase()
    if (id == "cover" || id == "cover-image" || id == "cover_image" || id == "bookcover") return true
    val stem = item.attr("href").trim().substringAfterLast('/').substringBeforeLast('.').lowercase()
    return stem == "cover" || stem == "cover-image"
  }

  private fun findEmbeddedImageInMarkup(pagePath: String, markupBytes: ByteArray): String? {
    val doc = runCatching { html(markupBytes) }.getOrNull() ?: return null
    val candidates = buildList {
      for (tag in listOf("img", "image")) {
        for (el in doc.getElementsByTag(tag)) {
          el.attr("src").takeIf { it.isNotBlank() }?.let { add(it) }
          el.attr("xlink:href").takeIf { it.isNotBlank() }?.let { add(it) }
          el.attr("href").takeIf { it.isNotBlank() }?.let { add(it) }
        }
      }
    }
    for (ref in candidates) {
      val resolved = runCatching { resolve(pagePath, ref) }.getOrNull() ?: continue
      val ext = resolved.substringAfterLast('.', "").trim().lowercase()
      if (ext.isEmpty() || ext in imageExts) return resolved
    }
    return null
  }

  private fun extractCoverBytes(
    opf: Element,
    manifest: Map<String, Element>,
    packagePath: String,
    readEntry: (path: String, limit: Int) -> ByteArray?,
    onCoverWarning: (String) -> Unit = {},
  ): ByteArray? {
    fun loadImageAt(path: String): ByteArray? = try {
      readEntry(path, MAX_COVER_ENTRY)
    } catch (error: PreparationFailure) {
      if (error.code == "BOOK_PREPARATION_CANCELLED") throw error
      onCoverWarning("The embedded cover could not be loaded.")
      null
    }

    fun resolveCandidatePath(rawHref: String): ByteArray? {
      val path = runCatching { resolve(packagePath, rawHref) }.getOrNull() ?: return null
      val ext = path.substringAfterLast('.', "").trim().lowercase()
      if (ext in htmlExts) {
        val pageBytes = runCatching { readEntry(path, MAX_ENTRY) }.getOrNull() ?: return null
        val embeddedPath = findEmbeddedImageInMarkup(path, pageBytes) ?: return null
        return loadImageAt(embeddedPath)
      }
      return loadImageAt(path)
    }

    fun tryManifestItem(item: Element): ByteArray? {
      val type = item.attr("media-type")
      val href = item.attr("href")
      if (href.isBlank()) return null
      if (isImageMediaType(type, href)) {
        val path = runCatching { resolve(packagePath, href) }.getOrNull() ?: return null
        return loadImageAt(path)
      }
      if (isHtmlMediaType(type, href)) {
        val pagePath = runCatching { resolve(packagePath, href) }.getOrNull() ?: return null
        val pageBytes = runCatching { readEntry(pagePath, MAX_ENTRY) }.getOrNull() ?: return null
        val embeddedPath = findEmbeddedImageInMarkup(pagePath, pageBytes) ?: return null
        return loadImageAt(embeddedPath)
      }
      return null
    }

    // 1. EPUB 3 properties="cover-image"
    manifest.values.firstOrNull {
      it.attr("properties").trim().split(Regex("\\s+")).contains("cover-image")
    }?.let { item ->
      tryManifestItem(item)?.let { return it }
    }

    // 2. EPUB 2 <meta name="cover" content="...">
    elements(opf, "meta").firstOrNull { it.attr("name").trim().equals("cover", ignoreCase = true) }
      ?.attr("content")?.trim()?.takeIf { it.isNotEmpty() }?.let { coverRef ->
        val item = manifest[coverRef]
          ?: manifest.values.firstOrNull { it.attr("href").trim() == coverRef }
        if (item != null) {
          tryManifestItem(item)?.let { return it }
        } else {
          resolveCandidatePath(coverRef)?.let { return it }
        }
      }

    // 3. OPF <guide><reference type="cover" href="...">
    elements(opf, "reference").firstOrNull { it.attr("type").trim().equals("cover", ignoreCase = true) }
      ?.attr("href")?.trim()?.takeIf { it.isNotEmpty() }?.let { guideHref ->
        resolveCandidatePath(guideHref)?.let { return it }
      }

    // 4. Named cover image in manifest (id="cover" or filename cover.*)
    manifest.values.firstOrNull {
      isImageMediaType(it.attr("media-type"), it.attr("href")) && isCoverNamedItem(it)
    }?.let { item ->
      tryManifestItem(item)?.let { return it }
    }

    // 5. Short cover-wrapper first spine document (e.g. Calibre / Standard Ebooks titlepage.xhtml)
    elements(opf, "itemref").firstOrNull()?.attr("idref")?.let { manifest[it] }?.let { firstItem ->
      val pageHref = firstItem.attr("href")
      if (isHtmlMediaType(firstItem.attr("media-type"), pageHref)) {
        val pagePath = runCatching { resolve(packagePath, pageHref) }.getOrNull()
        val pageBytes = pagePath?.let { runCatching { readEntry(it, MAX_ENTRY) }.getOrNull() }
        if (pagePath != null && pageBytes != null) {
          val doc = runCatching { html(pageBytes) }.getOrNull()
          val bodyLen = doc?.body()?.text()?.trim()?.length ?: 0
          if (bodyLen <= 120) {
            val embeddedPath = findEmbeddedImageInMarkup(pagePath, pageBytes)
            if (embeddedPath != null) {
              loadImageAt(embeddedPath)?.let { return it }
            }
          }
        }
      }
    }

    return null
  }

  private fun elements(root: Element, name: String) = root.getAllElements().filter { it.tagName().substringAfter(':').equals(name, true) }
  private fun xml(bytes: ByteArray): Document {
    val doc = parse(bytes, Parser.xmlParser())
    if (doc.childNodes().any { it.nodeName() == "#doctype" } || doc.outerHtml().contains("<!ENTITY", true)) unsafe("DTD and entity declarations are not allowed in EPUB package metadata.")
    return doc
  }
  private fun html(bytes: ByteArray) = parse(bytes, Parser.htmlParser())
  private fun parse(bytes: ByteArray, parser: Parser): Document {
    if (bytes.count { it == '<'.code.toByte() } > 100_000) unsafe("This EPUB document has too many markup nodes.")
    val doc = Jsoup.parse(ByteArrayInputStream(bytes), null, "", parser.setMaxDepth(128).setTrackErrors(16))
    if (parser.errors.any { it.errorMessage.contains("depth", true) }) unsafe("This EPUB document is too deeply nested.")
    return doc
  }
  internal fun resolve(base: String, reference: String): String {
    val uri = try { URI(reference.replace(" ", "%20")) } catch (_: Exception) { unsafe("This EPUB has an invalid internal reference.") }
    if (uri.isAbsolute || uri.rawAuthority != null || uri.rawQuery != null || uri.path.orEmpty().startsWith('/') || uri.path.orEmpty().contains('\\') || uri.path.orEmpty().contains('\u0000')) unsafe("Remote or unsafe EPUB references are not supported.")
    if (uri.path.isNullOrEmpty()) return base.ifEmpty { unsafe("This EPUB has an empty internal reference.") }
    val parts = mutableListOf<String>()
    val combined = base.substringBeforeLast('/', "").let { if (it.isEmpty()) uri.path else "$it/${uri.path}" }
    combined.split('/').forEach { part -> when (part) { "", "." -> Unit; ".." -> if (parts.isEmpty()) unsafe("An EPUB reference escapes the book.") else parts.removeAt(parts.lastIndex); else -> parts.add(part) } }
    return parts.joinToString("/").ifEmpty { unsafe("This EPUB has an empty internal reference.") }
  }
  private fun location(base: String, reference: String): String = resolve(base, reference) + URI(reference.replace(" ", "%20")).fragment?.let { "#$it" }.orEmpty()
  private fun unsafe(message: String): Nothing = throw PreparationFailure("BOOK_EPUB_UNSAFE", message)
  private fun protectedBook(): Nothing = throw PreparationFailure("BOOK_PROTECTED", "This EPUB is encrypted or protected. Import a DRM-free copy that you are allowed to read.")
}
