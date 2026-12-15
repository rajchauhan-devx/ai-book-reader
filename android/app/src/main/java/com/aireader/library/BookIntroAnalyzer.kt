package com.aireader.library

import com.aireader.narration.TextNormalizer
import java.util.Locale
import kotlin.math.sqrt

internal data class IntroSectionInfo(
  val chapterId: String,
  val chapterOrdinal: Int,
  val title: String,
  val kind: String, // "front_matter" | "written_intro"
  val wordCount: Int,
)

internal data class BookIntroPlan(
  val bookId: String,
  val hasIntro: Boolean,
  val storyStartChapterIndex: Int,
  val storyStartChapterId: String,
  val storyStartChapterTitle: String,
  val storyStartSentenceIndex: Int,
  val introSections: List<IntroSectionInfo>,
  val skippedFrontMatterTitles: List<String>,
  val writtenIntroTitles: List<String>,
  val hasWrittenIntro: Boolean,
  val shortIntroSentences: List<String>,
  val shortIntroText: String,
  val estimatedDurationSec: Int,
  val sourceWordCount: Int,
  val shortWordCount: Int,
)

internal object BookIntroAnalyzer {
  const val SHORT_INTRO_CHAPTER_ID = "__short_intro__"
  private const val MAX_SCAN_CHAPTERS = 14
  private const val MIN_WRITTEN_INTRO_WORDS = 30
  private const val TARGET_SHORT_INTRO_WORDS = 135
  private const val MAX_SHORT_INTRO_WORDS = 165
  private const val MAX_SHORT_INTRO_SENTENCES = 7

  private val planCacheLock = Any()
  private val planCache = object : LinkedHashMap<String, BookIntroPlan>(32, 0.75f, true) {
    override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, BookIntroPlan>?): Boolean = size > 32
  }

  private val wordRegex = Regex("[A-Za-z0-9'’]+")
  private val romanNumeralPattern = "[ivxlcdm]+"
  private val writtenWordNumberPattern =
    "one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|first"

  private val explicitStoryStartTitleRegex = Regex(
    "^(?:prologue|chapter\\s+(?:\\d+|$romanNumeralPattern|$writtenWordNumberPattern)\\b.*|ch\\.?\\s*(?:\\d+|$romanNumeralPattern)\\b.*|(?:part|book|act|volume)\\s+(?:1|i|one)\\b.*|\\d{1,3}(?:[.:)\\-]\\s+\\S.*|\\s*))$",
    RegexOption.IGNORE_CASE,
  )

  private val numberedChapterFallbackRegex = Regex("^chapter\\s+(\\d+)$", RegexOption.IGNORE_CASE)
  private val genericPageOrSectionRegex = Regex("^(?:page\\s+\\d+|section\\s+\\d+|untitled(?:\\s+chapter)?|opening)$", RegexOption.IGNORE_CASE)

  private val explicitStoryStartBlockRegex = Regex(
    "^(?:prologue|chapter\\s+(?:1|i|one)\\b(?:\\s*[:.\\-—].*)?|part\\s+(?:1|i|one)\\b(?:\\s*[:.\\-—].*)?|book\\s+(?:1|i|one)\\b(?:\\s*[:.\\-—].*)?)$",
    RegexOption.IGNORE_CASE,
  )

  private val boilerplateTitles = setOf(
    "cover", "cover page", "front cover", "title", "title page", "half title", "halftitle",
    "copyright", "copyright page", "colophon", "imprint", "legal", "legal notice",
    "table of contents", "contents", "brief contents", "detailed contents",
    "dedication", "epigraph", "acknowledgments", "acknowledgements",
    "praise", "advance praise", "acclaim", "reviews",
    "other books", "also by", "books by", "by the same author",
    "about the publisher", "publisher's note", "publishers note",
    "newsletter", "front matter", "frontmatter", "advertisement", "ads",
    "illustrations", "list of illustrations", "list of figures", "list of tables",
    "maps", "chronology", "characters", "cast of characters", "dramatis personae",
  )

  private val writtenIntroTitleKeywords = listOf(
    "introduction",
    "preface",
    "foreword",
    "author's note",
    "authors note",
    "note from the author",
    "a note from the author",
    "note to the reader",
    "to the reader",
    "translator's note",
    "translators note",
    "translator's preface",
    "translators preface",
    "editor's note",
    "editors note",
    "introductory",
    "about this book",
    "how to use this book",
    "before you begin",
  )

  private val boilerplateBodySignalRegex = Regex(
    "(?i)(?:\\bcopyright\\b|©|\\bisbn\\b|\\ball rights reserved\\b|\\blibrary of congress\\b|\\bfirst published\\b|\\bprinted in\\b|\\bcataloging-in-publication\\b|\\be-book\\b|\\bisbn-1[03]\\b|\\ball characters and events\\b|\\bfirst edition\\b)"
  )

  private val tocDotLeaderRegex = Regex("\\.{3,}\\s*\\d+\\s*$")

  private val stopWords = setOf(
    "the", "a", "an", "and", "or", "but", "if", "then", "else", "when", "where", "while",
    "for", "from", "to", "of", "in", "on", "at", "by", "with", "about", "into", "through",
    "during", "before", "after", "above", "below", "between", "out", "off", "over", "under",
    "again", "further", "once", "here", "there", "all", "any", "both", "each", "few",
    "more", "most", "other", "some", "such", "no", "nor", "not", "only", "own", "same",
    "so", "than", "too", "very", "can", "will", "just", "should", "now", "this", "that",
    "these", "those", "is", "are", "was", "were", "be", "been", "being", "have", "has",
    "had", "having", "do", "does", "did", "doing", "would", "could", "might", "must",
    "i", "me", "my", "myself", "we", "our", "ours", "you", "your", "he", "him", "his",
    "she", "her", "it", "its", "they", "them", "their", "what", "which", "who", "whom",
    "as", "also", "because", "how", "why", "many", "much", "one", "two", "first",
  )

  private val thesisCues = listOf(
    "this book", "in this book", "in these pages", "i wrote", "we wrote", "my goal",
    "our goal", "purpose of this", "you will learn", "will discover", "this story",
    "central question", "why ", "how we", "welcome to", "began with", "at its heart",
  )

  fun analyzeBook(dao: LibraryDao, bookId: String): BookIntroPlan? {
    val book = dao.getBook(bookId) ?: return null
    val cacheKey = "${book.id}:${book.parserVersion.orEmpty()}:${book.updatedAt}"
    synchronized(planCacheLock) {
      planCache[cacheKey]?.let { return it }
    }
    val chapters = dao.listChapters(bookId)
    if (chapters.isEmpty()) return null
    val plan = analyzeChapters(book, chapters) { chapterId ->
      dao.chapterBlocks(chapterId) to dao.chapterSentences(chapterId)
    }
    synchronized(planCacheLock) {
      planCache[cacheKey] = plan
    }
    return plan
  }

  internal fun analyzeChapters(
    book: BookEntity,
    chapters: List<ChapterEntity>,
    readContent: (String) -> Pair<List<ContentBlockEntity>, List<SentenceEntity>>,
  ): BookIntroPlan {
    if (chapters.isEmpty()) {
      return BookIntroPlan(
        bookId = book.id,
        hasIntro = false,
        storyStartChapterIndex = 0,
        storyStartChapterId = "",
        storyStartChapterTitle = "",
        storyStartSentenceIndex = 0,
        introSections = emptyList(),
        skippedFrontMatterTitles = emptyList(),
        writtenIntroTitles = emptyList(),
        hasWrittenIntro = false,
        shortIntroSentences = emptyList(),
        shortIntroText = "",
        estimatedDurationSec = 0,
        sourceWordCount = 0,
        shortWordCount = 0,
      )
    }

    data class SectionCandidate(
      val sectionTextSentences: List<SentenceEntity>,
      val info: IntroSectionInfo,
    )

    val introSections = mutableListOf<IntroSectionInfo>()
    val writtenIntroSections = mutableListOf<SectionCandidate>()
    var storyStartIdx = 0
    var storyStartSentenceIndex = 0
    var seenWrittenIntro = false
    var genericIntroContinuationCount = 0

    val scanLimit = minOf(chapters.size, MAX_SCAN_CHAPTERS)

    for (idx in 0 until scanLimit) {
      val ch = chapters[idx]
      val titleNorm = normalizeTitle(ch.title)
      val fallbackNumMatch = numberedChapterFallbackRegex.find(ch.title.trim())
      val isFallbackChapterName = fallbackNumMatch != null
      val isGenericTitle = genericPageOrSectionRegex.matches(titleNorm) || isFallbackChapterName

      // Check explicit boilerplate or story-start titles before inspecting body text
      // (prevents Table of Contents entries like "Chapter 1 ..... 1" from matching story-start).
      val canSkipFullChapter = idx < chapters.lastIndex
      if (!isGenericTitle && isBoilerplateTitle(titleNorm) && canSkipFullChapter) {
        val (bpBlocks, _) = readContent(ch.id)
        val totalWords = countWords(bpBlocks.joinToString("\n") { it.text })
        introSections.add(IntroSectionInfo(ch.id, ch.ordinal, ch.title, "front_matter", totalWords))
        storyStartIdx = idx + 1
        continue
      }

      // If this chapter clearly declares Chapter 2+ or Prologue / named story chapter and we haven't
      // found reason to suspect fallback naming, check quickly before hitting SQLite.
      if (!isGenericTitle && isExplicitStoryStartTitle(titleNorm)) {
        storyStartIdx = idx
        storyStartSentenceIndex = 0
        break
      }

      val (blocks, sentences) = readContent(ch.id)

      // 1. Check if a story boundary occurs *mid-chapter* (e.g., TXT "Opening" or PDF "Page 3" starts with Intro then "Chapter 1")
      val splitBlockIdx = findMidChapterStoryStartBlock(blocks, sentences)
      if (splitBlockIdx > 0) {
        val preBlocks = blocks.take(splitBlockIdx)
        val preSentenceCount = countSentencesInBlocks(preBlocks, sentences)
        val preSentences = sentences.take(preSentenceCount)
        val preText = preBlocks.joinToString("\n") { it.text }
        val preWords = maxOf(countWords(preText), countNonBoilerplateWords(preSentences))

        if (preSentences.isNotEmpty() && preWords >= 8) {
          val kind = classifyBodyAsKind(titleNorm, preBlocks, preSentences, preText, preWords, seenWrittenIntro || titleNorm == "opening")
          val label = if (kind == "written_intro" && (isGenericTitle || titleNorm == "opening")) {
            "Opening Introduction"
          } else {
            ch.title
          }
          introSections.add(IntroSectionInfo(ch.id, ch.ordinal, label, kind, preWords))
          if (kind == "written_intro") {
            writtenIntroSections.add(SectionCandidate(preSentences, introSections.last()))
          }
        }
        storyStartIdx = idx
        storyStartSentenceIndex = preSentenceCount
        break
      } else if (splitBlockIdx == 0 && blocks.size > 1 && !looksLikeCopyrightOnly(blocks.joinToString("\n") { it.text }, countWords(blocks.joinToString("\n") { it.text }))) {
        storyStartIdx = idx
        storyStartSentenceIndex = 0
        break
      }

      // 2. If not the final chapter, classify full chapter as front_matter, written_intro, or story_start
      if (!canSkipFullChapter) {
        storyStartIdx = idx
        storyStartSentenceIndex = 0
        break
      }

      val fullText = blocks.joinToString("\n") { it.text }
      val totalWords = maxOf(countWords(fullText), countNonBoilerplateWords(sentences))

      if (!isGenericTitle && isWrittenIntroTitle(titleNorm)) {
        val kind = if (totalWords >= MIN_WRITTEN_INTRO_WORDS && !looksLikeCopyrightOnly(fullText, totalWords)) {
          seenWrittenIntro = true
          "written_intro"
        } else {
          "front_matter"
        }
        introSections.add(IntroSectionInfo(ch.id, ch.ordinal, ch.title, kind, totalWords))
        if (kind == "written_intro") {
          writtenIntroSections.add(SectionCandidate(sentences, introSections.last()))
        }
        storyStartIdx = idx + 1
        continue
      }

      // 3. Generic titles ("Page 1", "Opening", or fallback "Chapter 1" without real chapter heading): inspect blocks
      if (isGenericTitle || blocks.isEmpty() || totalWords <= 18) {
        if (looksLikeBoilerplate(blocks, sentences, ch.title, book.title)) {
          val niceLabel = guessFrontMatterLabel(fullText, ch.title, idx)
          introSections.add(IntroSectionInfo(ch.id, ch.ordinal, niceLabel, "front_matter", totalWords))
          storyStartIdx = idx + 1
          continue
        }

        val firstBlockText = blocks.firstOrNull()?.text?.trim().orEmpty()
        val firstBlockNorm = normalizeTitle(firstBlockText)
        val startsWithWrittenIntroHeading = writtenIntroTitleKeywords.any {
          firstBlockNorm.startsWith(it)
        }
        val startsWithNewStoryHeading = !startsWithWrittenIntroHeading &&
          blocks.size > 1 &&
          firstBlockText.length in 2..65 &&
          countWords(firstBlockText) <= 8 &&
          !firstBlockText.endsWith(".") &&
          !firstBlockText.endsWith("?") &&
          !firstBlockText.endsWith("!")
        val isBoundedPdfContinuation =
          seenWrittenIntro &&
            ch.title.startsWith("Page ", ignoreCase = true) &&
            !startsWithNewStoryHeading &&
            genericIntroContinuationCount < 3

        if (startsWithWrittenIntroHeading || titleNorm == "opening" || isBoundedPdfContinuation) {
          val nonBoilerplateWords = countNonBoilerplateWords(sentences)
          if (nonBoilerplateWords >= MIN_WRITTEN_INTRO_WORDS) {
            seenWrittenIntro = true
            if (isBoundedPdfContinuation && !startsWithWrittenIntroHeading) {
              genericIntroContinuationCount++
            }
            val label = if (isGenericTitle) inferIntroHeadingOrFallback(blocks, ch.title) else ch.title
            val info = IntroSectionInfo(ch.id, ch.ordinal, label, "written_intro", nonBoilerplateWords)
            introSections.add(info)
            writtenIntroSections.add(SectionCandidate(sentences, info))
            storyStartIdx = idx + 1
            continue
          }
        }
      }

      // Reached real story content!
      storyStartIdx = idx
      storyStartSentenceIndex = 0
      break
    }

    // Safety check: don't classify the whole book as intro if nothing matched after scanLimit
    if (storyStartIdx >= chapters.size) {
      return BookIntroPlan(
        bookId = book.id,
        hasIntro = false,
        storyStartChapterIndex = 0,
        storyStartChapterId = chapters.first().id,
        storyStartChapterTitle = chapters.first().title,
        storyStartSentenceIndex = 0,
        introSections = emptyList(),
        skippedFrontMatterTitles = emptyList(),
        writtenIntroTitles = emptyList(),
        hasWrittenIntro = false,
        shortIntroSentences = emptyList(),
        shortIntroText = "",
        estimatedDurationSec = 0,
        sourceWordCount = 0,
        shortWordCount = 0,
      )
    }

    val hasIntro = storyStartIdx > 0 || storyStartSentenceIndex > 0 || introSections.isNotEmpty()
    val storyChapter = chapters[storyStartIdx]

    val skippedFrontMatter = introSections.filter { it.kind == "front_matter" }.map { it.title }.distinct()
    val writtenIntroTitles = introSections.filter { it.kind == "written_intro" }.map { it.title }.distinct()
    val sourceWordCount = writtenIntroSections.sumOf { it.info.wordCount }

    val (selectedSentences, cleanSummaryText) = if (writtenIntroSections.isNotEmpty() && sourceWordCount >= MIN_WRITTEN_INTRO_WORDS) {
      condenseWrittenIntro(writtenIntroSections.map { it.sectionTextSentences })
    } else {
      emptyList<String>() to ""
    }

    val hasWrittenIntro = selectedSentences.isNotEmpty()
    val spokenSentences = if (hasWrittenIntro) {
      val lead = "Short introduction to ${book.title}."
      listOf(lead) + selectedSentences
    } else {
      emptyList()
    }

    val estimatedDurationSec = if (spokenSentences.isEmpty()) {
      0
    } else {
      val totalMs = spokenSentences.sumOf { s ->
        val norm = TextNormalizer.normalizeForKokoro(s)
        if (norm.isBlank()) 0L else (norm.length * 62L + 260L).coerceIn(1_200L, 12_000L)
      }
      ((totalMs + 500L) / 1000L).toInt().coerceAtLeast(1)
    }

    return BookIntroPlan(
      bookId = book.id,
      hasIntro = hasIntro,
      storyStartChapterIndex = storyStartIdx,
      storyStartChapterId = storyChapter.id,
      storyStartChapterTitle = storyChapter.title,
      storyStartSentenceIndex = storyStartSentenceIndex,
      introSections = introSections,
      skippedFrontMatterTitles = skippedFrontMatter,
      writtenIntroTitles = writtenIntroTitles,
      hasWrittenIntro = hasWrittenIntro,
      shortIntroSentences = spokenSentences,
      shortIntroText = cleanSummaryText,
      estimatedDurationSec = estimatedDurationSec,
      sourceWordCount = sourceWordCount,
      shortWordCount = countWords(cleanSummaryText),
    )
  }

  internal fun condenseWrittenIntro(sectionSentenceLists: List<List<SentenceEntity>>): Pair<List<String>, String> {
    data class Candidate(
      val globalOrder: Int,
      val text: String,
      val wordCount: Int,
      val isSectionStart: Boolean,
      val isSectionSecond: Boolean,
      val isSectionEnd: Boolean,
      val tokens: List<String>,
    )

    val candidates = mutableListOf<Candidate>()
    var orderCounter = 0

    for (secSentences in sectionSentenceLists) {
      val cleanInSection = secSentences.mapNotNull { entity ->
        val raw = entity.normalizedText.ifBlank { entity.text }
          .replace(Regex("[\\u00AD\\u200B\\uFEFF]"), "")
          .replace(Regex("\\s+"), " ")
          .trim()
        val wc = countWords(raw)
        if (raw.isBlank() || wc < 5 || isNoiseOrBoilerplateSentence(raw)) {
          null
        } else {
          val tokens = tokenizeContentWords(raw)
          Triple(raw, wc, tokens)
        }
      }

      cleanInSection.forEachIndexed { localIdx, (text, wc, tokens) ->
        candidates.add(
          Candidate(
            globalOrder = orderCounter++,
            text = text,
            wordCount = wc,
            isSectionStart = localIdx == 0,
            isSectionSecond = localIdx == 1,
            isSectionEnd = localIdx == cleanInSection.lastIndex && cleanInSection.size > 2,
            tokens = tokens,
          )
        )
      }
    }

    if (candidates.isEmpty()) return emptyList<String>() to ""

    // Build TF map across written intro to reward topically central sentences
    val freq = HashMap<String, Int>()
    for (c in candidates) {
      for (t in c.tokens) {
        freq[t] = (freq[t] ?: 0) + 1
      }
    }

    data class ScoredCandidate(val candidate: Candidate, val score: Double)

    val scored = candidates.map { c ->
      var score = 0.0
      if (c.isSectionStart) score += 2.4
      if (c.isSectionSecond) score += 1.25
      if (c.isSectionEnd) score += 0.95

      score += when {
        c.wordCount in 10..28 -> 1.4
        c.wordCount in 7..36 -> 0.7
        c.wordCount > 52 -> -0.9
        else -> 0.0
      }

      val tfSum = c.tokens.distinct().sumOf { token ->
        val count = freq[token] ?: 1
        minOf(count, 6).toDouble()
      }
      if (c.tokens.isNotEmpty()) {
        score += (tfSum / sqrt(c.tokens.size.toDouble())) * 0.45
      }

      val lower = c.text.lowercase(Locale.ROOT)
      if (thesisCues.any { lower.contains(it) }) {
        score += 1.35
      }
      if (lower.contains("http") || lower.contains("[") || lower.contains("isbn")) {
        score -= 2.5
      }
      ScoredCandidate(c, score)
    }.sortedByDescending { it.score }

    val picked = mutableListOf<Candidate>()
    var wordBudget = 0

    for (entry in scored) {
      if (picked.size >= MAX_SHORT_INTRO_SENTENCES) break
      val c = entry.candidate
      if (picked.isNotEmpty() && wordBudget + c.wordCount > MAX_SHORT_INTRO_WORDS) {
        continue
      }
      picked.add(c)
      wordBudget += c.wordCount
      if (wordBudget >= TARGET_SHORT_INTRO_WORDS && picked.size >= 3) {
        break
      }
    }

    if (picked.isEmpty()) {
      picked.add(candidates.first())
    }

    val orderedTexts = picked.sortedBy { it.globalOrder }.map { ensureSentencePunctuation(it.text) }
    val preview = orderedTexts.joinToString(" ")
    return orderedTexts to preview
  }

  private fun normalizeTitle(raw: String): String {
    return raw.trim()
      .lowercase(Locale.ROOT)
      .replace(Regex("[\"'’“”:.,()\\[\\]]"), "")
      .replace(Regex("\\s+"), " ")
      .trim()
  }

  private fun isExplicitStoryStartTitle(titleNorm: String): Boolean {
    if (titleNorm.isBlank()) return false
    return explicitStoryStartTitleRegex.matches(titleNorm)
  }

  private fun isBoilerplateTitle(titleNorm: String): Boolean {
    if (titleNorm in boilerplateTitles) return true
    return boilerplateTitles.any { titleNorm.startsWith("$it ") || titleNorm.startsWith("$it:") }
  }

  private fun isWrittenIntroTitle(titleNorm: String): Boolean {
    if (titleNorm == "intro" || titleNorm == "opening") return true
    return writtenIntroTitleKeywords.any { kw ->
      titleNorm == kw || titleNorm.startsWith("$kw ") || titleNorm.startsWith("$kw:") || titleNorm.endsWith(" $kw")
    }
  }

  private fun findMidChapterStoryStartBlock(
    blocks: List<ContentBlockEntity>,
    sentences: List<SentenceEntity>,
  ): Int {
    if (blocks.isEmpty()) return -1
    val scanCount = minOf(blocks.size, 32)
    for (bIdx in 0 until scanCount) {
      val block = blocks[bIdx]
      val trimmed = block.text.trim().replace(Regex("\\s+"), " ")
      if (trimmed.length > 90 || tocDotLeaderRegex.containsMatchIn(trimmed)) continue
      if (explicitStoryStartBlockRegex.matches(trimmed)) {
        // Confirm at least one block remains afterward if it's a heading
        if (bIdx < blocks.lastIndex) {
          return bIdx
        }
      }
    }
    return -1
  }

  private fun countSentencesInBlocks(blocks: List<ContentBlockEntity>, sentences: List<SentenceEntity>): Int {
    if (blocks.isEmpty() || sentences.isEmpty()) return 0
    val blockIds = blocks.mapTo(HashSet(blocks.size)) { it.id }
    return sentences.count { it.blockId in blockIds }
  }

  private fun classifyBodyAsKind(
    titleNorm: String,
    blocks: List<ContentBlockEntity>,
    sentences: List<SentenceEntity>,
    fullText: String,
    wordCount: Int,
    defaultIntro: Boolean,
  ): String {
    if (looksLikeBoilerplate(blocks, sentences, titleNorm, "") || looksLikeCopyrightOnly(fullText, wordCount)) {
      return "front_matter"
    }
    return if (wordCount >= MIN_WRITTEN_INTRO_WORDS || defaultIntro) "written_intro" else "front_matter"
  }

  private fun looksLikeCopyrightOnly(text: String, wordCount: Int): Boolean {
    if (wordCount == 0) return true
    val matches = boilerplateBodySignalRegex.findAll(text).count()
    return matches >= 2 || (matches >= 1 && wordCount < 220)
  }

  private fun looksLikeBoilerplate(
    blocks: List<ContentBlockEntity>,
    sentences: List<SentenceEntity>,
    chapterTitle: String,
    bookTitle: String,
  ): Boolean {
    if (blocks.isEmpty()) return true
    val fullText = blocks.joinToString("\n") { it.text }.trim()
    val wc = maxOf(countWords(fullText), countNonBoilerplateWords(sentences))
    if (wc <= 4) return true
    if (looksLikeCopyrightOnly(fullText, wc)) return true

    // Table of contents detection: several short lines or dot-leaders
    val firstLineNorm = normalizeTitle(blocks.firstOrNull()?.text.orEmpty())
    if (firstLineNorm in setOf("contents", "table of contents", "brief contents", "copyright", "dedication", "acknowledgments", "acknowledgements")) {
      return true
    }

    val lines = blocks.map { it.text.trim() }.filter { it.isNotEmpty() }
    val tocLines = lines.count { line ->
      tocDotLeaderRegex.containsMatchIn(line) ||
        line.matches(Regex("^(?:chapter|part)\\s+\\d+.*\\d+$", RegexOption.IGNORE_CASE))
    }
    if (tocLines >= 3 && tocLines * 2 >= lines.size) return true

    val hasProseSentence = sentences.any { s ->
      val t = s.text.trim()
      countWords(t) >= 6 && t.isNotEmpty() && t.last() in charArrayOf('.', '!', '?') && !isNoiseOrBoilerplateSentence(t)
    }
    if (hasProseSentence) return false

    if (wc <= 18) return true

    // Dedication / half-title page (e.g. just Book Title + Author + "For ...")
    if (wc <= 55 && bookTitle.isNotBlank() && fullText.contains(bookTitle.trim(), ignoreCase = true) && lines.size <= 5) {
      return true
    }
    if (chapterTitle.startsWith("Chapter ", ignoreCase = true) && wc <= 25) {
      return true
    }
    return false
  }

  private fun guessFrontMatterLabel(fullText: String, fallback: String, idx: Int): String {
    val lower = fullText.lowercase(Locale.ROOT)
    return when {
      lower.contains("table of contents") || lower.contains("contents\n") -> "Table of Contents"
      lower.contains("copyright") || lower.contains("isbn") || lower.contains("all rights reserved") -> "Copyright"
      lower.contains("dedication") || (countWords(fullText) <= 25 && lower.startsWith("for ")) -> "Dedication"
      lower.contains("acknowledg") -> "Acknowledgments"
      idx == 0 && countWords(fullText) <= 25 -> "Cover / Title Page"
      else -> fallback
    }
  }

  private fun inferIntroHeadingOrFallback(blocks: List<ContentBlockEntity>, fallback: String): String {
    val first = blocks.firstOrNull()?.text?.trim()?.replace(Regex("\\s+"), " ").orEmpty()
    val norm = normalizeTitle(first)
    for (kw in writtenIntroTitleKeywords) {
      if (norm.startsWith(kw)) {
        return first.take(48)
      }
    }
    return if (fallback.equals("Opening", ignoreCase = true)) "Opening Introduction" else fallback
  }

  private fun isNoiseOrBoilerplateSentence(raw: String): Boolean {
    if (boilerplateBodySignalRegex.containsMatchIn(raw)) return true
    if (tocDotLeaderRegex.containsMatchIn(raw)) return true
    if (raw.contains("http://", ignoreCase = true) || raw.contains("https://", ignoreCase = true) || raw.contains("www.", ignoreCase = true)) return true
    val letters = raw.count { it.isLetter() }
    if (letters < 14) return true
    // Skip ALL CAPS metadata headings
    val upper = raw.count { it.isUpperCase() }
    if (upper > 0 && upper.toDouble() / letters > 0.85 && countWords(raw) <= 10) return true
    return false
  }

  private fun countNonBoilerplateWords(sentences: List<SentenceEntity>): Int {
    return sentences.sumOf { entity ->
      val raw = entity.normalizedText.ifBlank { entity.text }.trim()
      if (isNoiseOrBoilerplateSentence(raw)) 0 else countWords(raw)
    }
  }

  private fun tokenizeContentWords(text: String): List<String> {
    return wordRegex.findAll(text.lowercase(Locale.ROOT))
      .map { it.value }
      .filter { it.length > 2 && it !in stopWords && !it.all { ch -> ch.isDigit() } }
      .toList()
  }

  private fun countWords(text: String): Int {
    if (text.isBlank()) return 0
    return wordRegex.findAll(text).count()
  }

  private fun ensureSentencePunctuation(text: String): String {
    val t = text.trim()
    if (t.isEmpty()) return t
    return if (t.last() in charArrayOf('.', '!', '?', '”', '"', '’')) t else "$t."
  }
}
