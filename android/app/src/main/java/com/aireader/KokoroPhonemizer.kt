package com.aireader

import android.content.Context
import android.util.Log
import java.io.BufferedReader
import java.io.InputStreamReader
import java.util.Locale
import java.util.concurrent.ConcurrentHashMap
import java.util.zip.GZIPInputStream

/**
 * High-performance English Grapheme-to-Phoneme (G2P) engine calibrated for Kokoro-82M.
 *
 * Translates English text, dialogue, and prose into Kokoro-82M IPA phonemes.
 * Combines:
 * - 90,000+ word lexicon (us_gold) compressed in assets
 * - Natural English weak forms ("the" -> thuh/thee, "a" -> uh, unstressed function words)
 * - Context-aware heteronym disambiguation (read, live, wind, tear, bow, close, lead, etc.)
 * - Morphological & possessive inflections preserving proper-noun casing
 * - Initialism/acronym pronunciation and an enhanced phonics fallback for fantasy/OOV words
 */
internal object KokoroPhonemizer {
  private const val TAG = "KokoroPhonemizer"
  private val lexicon = ConcurrentHashMap<String, String>(95000)
  @Volatile private var isLoaded = false
  @Volatile private var isLoading = false

  private val VOWEL_PHONEMES = setOf(
    'a', 'e', 'i', 'o', 'u', 'æ', 'ɑ', 'ɐ', 'ɒ', 'ɔ', 'ə', 'ɚ', 'ɛ', 'ɜ',
    'ɨ', 'ɪ', 'ʊ', 'ʌ', 'A', 'I', 'O', 'Q', 'W', 'Y', 'ᵻ'
  )

  private val LETTER_PHONEMES = mapOf(
    'A' to "ˈA", 'B' to "bˈi", 'C' to "sˈi", 'D' to "dˈi", 'E' to "ˈi",
    'F' to "ˈɛf", 'G' to "ʤˈi", 'H' to "ˈAʧ", 'I' to "ˈI", 'J' to "ʤˈA",
    'K' to "kˈA", 'L' to "ˈɛl", 'M' to "ˈɛm", 'N' to "ˈɛn", 'O' to "ˈO",
    'P' to "pˈi", 'Q' to "kjˈu", 'R' to "ˈɑɹ", 'S' to "ˈɛs", 'T' to "tˈi",
    'U' to "jˈu", 'V' to "vˈi", 'W' to "dˈʌbᵊljˌu", 'X' to "ˈɛks",
    'Y' to "wˈI", 'Z' to "zˈi"
  )

  private val SPELLED_ACRONYMS = setOf(
    "FBI", "CIA", "USA", "UK", "TV", "CEO", "CFO", "CTO", "VIP", "DNA", "RNA",
    "NY", "LA", "AM", "PM", "DJ", "ID", "OK", "DIY", "IQ", "AI", "UI", "UX",
    "API", "GPS", "USB", "PHD", "ETA", "SUV", "ATM", "ICU", "ER", "HQ", "PR", "HR",
    "UN", "EU", "DC", "PC", "DVD", "CD", "SFX", "RPG", "FAQ", "DIY", "PS"
  )

  private val CLAUSE_BOUNDARY_PUNCT = setOf(",", ".", "!", "?", ";", ":", "—", "…", "(", ")")

  fun initialize(context: Context) {
    if (isLoaded || isLoading) return
    synchronized(this) {
      if (isLoaded || isLoading) return
      isLoading = true
    }

    try {
      val assetCandidates = listOf("kokoro_lexicon.json", "kokoro_lexicon.json.gz")
      val am = context.assets
      var openedStream: java.io.InputStream? = null
      var resolvedAsset = ""

      for (candidate in assetCandidates) {
        try {
          openedStream = am.open(candidate)
          resolvedAsset = candidate
          break
        } catch (_: Exception) {}
      }

      if (openedStream != null) {
        openedStream.use { rawIn ->
          val bufferedIn = java.io.BufferedInputStream(rawIn, 64 * 1024)
          bufferedIn.mark(4)
          val b1 = bufferedIn.read()
          val b2 = bufferedIn.read()
          bufferedIn.reset()

          val isGzip = (b1 == 0x1f && b2 == 0x8b)
          val streamToRead = if (isGzip) GZIPInputStream(bufferedIn) else bufferedIn

          val reader = BufferedReader(InputStreamReader(streamToRead, Charsets.UTF_8), 64 * 1024)
          val jsonReader = android.util.JsonReader(reader)
          jsonReader.beginObject()
          while (jsonReader.hasNext()) {
            val key = jsonReader.nextName()
            val value = jsonReader.nextString()
            lexicon[key] = value
          }
          jsonReader.endObject()
          jsonReader.close()
        }
        Log.i(TAG, "Loaded ${lexicon.size} English pronunciations from $resolvedAsset")
      } else {
        Log.w(TAG, "Lexicon asset not found in assets, using rule-based phonics")
      }
    } catch (e: Exception) {
      Log.e(TAG, "Error loading Kokoro lexicon: ${e.message}", e)
    } finally {
      isLoaded = true
      isLoading = false
    }
  }

  private val CONTRACTIONS = mapOf(
    "i" to "ˈI",
    "i'm" to "ˈIm",
    "i'll" to "ˈIəl",
    "i'd" to "ˈId",
    "i've" to "ˈIv",
    "you're" to "jˈɔɹ",
    "you'll" to "jˈul",
    "you'd" to "jˈud",
    "you've" to "jˈuv",
    "he's" to "hˈiz",
    "he'd" to "hˈid",
    "he'll" to "hˈil",
    "she's" to "ʃˈiz",
    "she'd" to "ʃˈid",
    "she'll" to "ʃˈil",
    "it's" to "ˈɪts",
    "it'd" to "ˈɪtəd",
    "it'll" to "ˈɪtəl",
    "we're" to "wˈiɹ",
    "we've" to "wˈiv",
    "we'd" to "wˈid",
    "we'll" to "wˈil",
    "they're" to "ðˈɛɹ",
    "they've" to "ðˈAv",
    "they'd" to "ðˈAd",
    "they'll" to "ðˈAl",
    "that's" to "ðˈæts",
    "that'd" to "ðˈæɾəd",
    "that'll" to "ðˈæɾəl",
    "there's" to "ðˈɛɹz",
    "there'd" to "ðˈɛɹd",
    "there'll" to "ðˈɛɹəl",
    "what's" to "wˈʌts",
    "what'll" to "wˈʌɾəl",
    "what're" to "wˈʌɾəɹ",
    "who's" to "hˈuz",
    "who'd" to "hˈud",
    "who'll" to "hˈul",
    "who've" to "hˈuv",
    "here's" to "hˈiɹz",
    "where's" to "wˈɛɹz",
    "don't" to "dˈOnt",
    "doesn't" to "dˈʌzənt",
    "didn't" to "dˈɪdᵊnt",
    "can't" to "kˈænt",
    "cannot" to "kˈænɑt",
    "won't" to "wˈOnt",
    "wouldn't" to "wˈʊdənt",
    "shouldn't" to "ʃˈʊdənt",
    "couldn't" to "kˈʊdənt",
    "isn't" to "ˈɪzənt",
    "aren't" to "ˈɑɹnt",
    "wasn't" to "wˈɑzənt",
    "weren't" to "wˈɜɹnt",
    "haven't" to "hˈævənt",
    "hasn't" to "hˈæzənt",
    "hadn't" to "hˈædənt",
    "mustn't" to "mˈʌsənt",
    "needn't" to "nˈidənt",
    "shan't" to "ʃˈænt",
    "ain't" to "ˈAnt",
    "let's" to "lˈɛts",
    "could've" to "kˈʊdəv",
    "would've" to "wˈʊdəv",
    "should've" to "ʃˈʊdəv",
    "might've" to "mˈIɾəv",
    "must've" to "mˈʌstəv",
    "ma'am" to "mˈæm",
    "o'clock" to "əklˈɑk",
    "y'all" to "jˈɔl",
    "'twas" to "twˈʌz"
  )

  private val PAST_READ_PRECEDERS = setOf(
    "had", "have", "has", "was", "were", "being", "been",
    "already", "just", "yesterday", "once", "previously", "lately", "newly", "well"
  )

  /**
   * Translates plain English text into Kokoro IPA phonemes with contextual prosody.
   */
  private val britishWords = mapOf(
    "bath" to "bˈɑːθ", "path" to "pˈɑːθ", "after" to "ˈɑːftə", "last" to "lˈɑːst",
    "ask" to "ˈɑːsk", "asked" to "ˈɑːskt", "answer" to "ˈɑːnsə", "class" to "klˈɑːs",
    "glass" to "ɡlˈɑːs", "grass" to "ɡɹˈɑːs", "pass" to "pˈɑːs", "past" to "pˈɑːst",
    "dance" to "dˈɑːns", "chance" to "ʧˈɑːns", "can't" to "kˈɑːnt", "rather" to "ɹˈɑːðə",
    "fast" to "fˈɑːst", "half" to "hˈɑːf", "laugh" to "lˈɑːf", "father" to "fˈɑːðə",
    "water" to "wˈɔːtə", "better" to "bˈɛtə", "letter" to "lˈɛtə", "little" to "lˈɪtᵊl",
    "car" to "kˈɑː", "heart" to "hˈɑːt", "dark" to "dˈɑːk", "door" to "dˈɔː",
    "thought" to "θˈɔːt", "morning" to "mˈɔːnɪŋ", "here" to "hˈɪə", "there" to "ðˈɛə",
    "again" to "əɡˈɛn", "schedule" to "ʃˈɛdjuːl", "tomato" to "təmˈɑːtəʊ",
    "either" to "ˈIðə", "neither" to "nˈIðə", "new" to "njˈuː", "news" to "njˈuːz",
    "tune" to "tjˈuːn", "student" to "stjˈuːdənt", "z" to "zˈɛd"
  )

  fun phonemize(text: String, context: Context? = null, british: Boolean = false): String {
    if (context != null && !isLoaded) {
      initialize(context)
    }

    val trimmed = text.trim()
    if (trimmed.isEmpty()) return ""

    val tokens = tokenizeText(trimmed)
    if (tokens.isEmpty()) return ""

    // First pass: resolve base phonemes for each word using neighbor context (for heteronyms)
    val basePhonemes = arrayOfNulls<String>(tokens.size)
    for (i in tokens.indices) {
      val token = tokens[i]
      if (token.isPunctuation) continue

      val prevWord = prevWordText(tokens, i)?.lowercase(Locale.US)
      val nextWord = nextWordText(tokens, i)?.lowercase(Locale.US)
      val prevPunct = if (i > 0 && tokens[i - 1].isPunctuation) tokens[i - 1].text else null
      val nextPunct = if (i + 1 < tokens.size && tokens[i + 1].isPunctuation) tokens[i + 1].text else null

      basePhonemes[i] = (if (british) britishWords[token.text.lowercase(Locale.ROOT)] else null)
        ?: resolveHeteronym(token.text, prevWord, nextWord, prevPunct, nextPunct)
        ?: wordToPhonemes(token.text)
    }

    // Second pass: apply natural English weak-form reduction & assemble phoneme string
    val sb = StringBuilder(trimmed.length * 2)
    for (i in tokens.indices) {
      val token = tokens[i]
      if (token.isPunctuation) {
        sb.append(token.text)
        if (token.text != "'" && token.text != "“" && token.text != "‘") {
          sb.append(' ')
        }
      } else {
        if (i > 0 && !sb.endsWith(' ') && !sb.endsWith('“') && !sb.endsWith('‘') && !sb.endsWith('\'')) {
          sb.append(' ')
        }
        val nextWordIdx = nextWordIndex(tokens, i)
        val nextPhoneme = if (nextWordIdx >= 0) basePhonemes[nextWordIdx] else null
        val prevPunct = if (i > 0 && tokens[i - 1].isPunctuation) tokens[i - 1].text else null
        val nextPunct = if (i + 1 < tokens.size && tokens[i + 1].isPunctuation) tokens[i + 1].text else null

        val finalPhoneme = applyWeakFormIfAppropriate(
          rawWord = token.text,
          defaultPhoneme = basePhonemes[i] ?: "",
          nextPhoneme = nextPhoneme,
          isStartOfUtterance = i == 0,
          prevPunct = prevPunct,
          nextPunct = nextPunct,
        )
        sb.append(finalPhoneme)
      }
    }

    return sb.toString().replace(Regex("\\s+"), " ").trim()
  }

  private fun prevWordText(tokens: List<Token>, index: Int): String? {
    for (j in index - 1 downTo 0) {
      if (!tokens[j].isPunctuation) return tokens[j].text.trim('\'', '"', '-', ' ')
      if (tokens[j].text in CLAUSE_BOUNDARY_PUNCT) break
    }
    return null
  }

  private fun nextWordIndex(tokens: List<Token>, index: Int): Int {
    for (j in index + 1 until tokens.size) {
      if (!tokens[j].isPunctuation) return j
      if (tokens[j].text in setOf(".", "!", "?", "—", "…")) break
    }
    return -1
  }

  private fun nextWordText(tokens: List<Token>, index: Int): String? {
    val idx = nextWordIndex(tokens, index)
    return if (idx >= 0) tokens[idx].text.trim('\'', '"', '-', ' ') else null
  }

  private fun startsWithVowelPhoneme(phoneme: String?): Boolean {
    if (phoneme.isNullOrEmpty()) return false
    for (ch in phoneme) {
      if (ch == 'ˈ' || ch == 'ˌ') continue
      return ch in VOWEL_PHONEMES
    }
    return false
  }

  private fun applyWeakFormIfAppropriate(
    rawWord: String,
    defaultPhoneme: String,
    nextPhoneme: String?,
    isStartOfUtterance: Boolean,
    prevPunct: String?,
    nextPunct: String?,
  ): String {
    val clean = rawWord.trim('\'', '"', '-', ' ')
    // Preserve intentional ALL-CAPS emphasis (e.g. "THE book", "A choice")
    if (clean.length > 1 && clean.all { it.isUpperCase() }) return defaultPhoneme
    if (clean == "A" && isStartOfUtterance && nextPunct in setOf(".", ",", ":")) return defaultPhoneme

    val lower = clean.lowercase(Locale.US)
    val beforePause = nextPunct in setOf(",", ".", "!", "?", ";", ":", "—", "…")

    return when (lower) {
      "the" -> {
        if (clean == "THE") defaultPhoneme
        else if (startsWithVowelPhoneme(nextPhoneme)) "ði"
        else "ðə"
      }
      "a" -> {
        val midSentenceCap = clean == "A" && !isStartOfUtterance
        if (beforePause || midSentenceCap || nextPunct == ".") defaultPhoneme
        else "ə"
      }
      "to" -> {
        if (beforePause || nextPhoneme == null || startsWithVowelPhoneme(nextPhoneme)) defaultPhoneme
        else "tə"
      }
      "of" -> {
        if (beforePause) defaultPhoneme
        else "əv"
      }
      "and" -> {
        if (beforePause || prevPunct in setOf(".", "!", "?")) defaultPhoneme
        else "ənd"
      }
      "but" -> {
        if (beforePause || isStartOfUtterance) defaultPhoneme
        else "bət"
      }
      "for" -> {
        if (beforePause || isStartOfUtterance) defaultPhoneme
        else "fəɹ"
      }
      else -> defaultPhoneme
    }
  }

  private fun resolveHeteronym(
    rawWord: String,
    prevWord: String?,
    nextWord: String?,
    prevPunct: String?,
    nextPunct: String?,
  ): String? {
    val lower = rawWord.trim('\'', '"', '-', ' ').lowercase(Locale.US)
    return when (lower) {
      "read" -> {
        when {
          prevWord == "to" || prevWord == "will" || prevWord == "can" || prevWord == "would" -> "ɹˈid"
          prevWord in PAST_READ_PRECEDERS || nextWord in setOf("already", "yesterday") -> "ɹˈɛd"
          else -> null
        }
      }
      "live" -> {
        when {
          prevWord in setOf("to", "will", "would", "can", "could", "might", "may", "must", "should", "they", "we", "you", "i", "people", "don't", "didn't", "do", "does") ||
            nextWord in setOf("in", "at", "on", "with", "here", "there", "alone", "forever", "together", "through", "out", "off") -> "lˈɪv"
          nextWord in setOf("broadcast", "show", "wire", "music", "stream", "coverage", "performance", "audience", "ammunition") -> "lˈIv"
          else -> null
        }
      }
      "wind" -> {
        when {
          prevWord in setOf("to", "will", "would", "can") ||
            nextWord in setOf("up", "down", "back", "around", "its") -> "wˈInd"
          else -> null
        }
      }
      "tear" -> {
        when {
          prevWord in setOf("to", "will", "would", "can", "could", "might", "don't") ||
            nextWord in setOf("down", "up", "apart", "open", "off", "out", "away", "into", "it", "the") -> "tˈɛɹ"
          else -> null
        }
      }
      "bow" -> {
        when {
          prevWord in setOf("to", "take", "a", "deep", "low", "curt") ||
            nextWord in setOf("down", "to", "before", "his", "her") -> "bˈW"
          else -> null
        }
      }
      "close" -> {
        when {
          prevWord in setOf("to", "will", "would", "please", "don't", "didn't", "did") ||
            nextWord in setOf("the", "my", "your", "his", "her", "this", "that", "it", "down", "up") -> "klˈOz"
          else -> null
        }
      }
      "use" -> {
        when {
          prevWord in setOf("no", "any", "what", "of", "the", "a", "good", "little", "much") && nextWord != "it" -> "jˈus"
          else -> null
        }
      }
      "present" -> {
        when {
          prevWord in setOf("to", "will", "would", "can", "must", "let") &&
            nextWord in setOf("the", "a", "this", "you", "my", "our", "him", "her", "them", "it") -> "pɹɪzˈɛnt"
          else -> null
        }
      }
      "record" -> {
        when {
          prevWord in setOf("to", "will", "would", "can", "must") -> "ɹɪkˈɔɹd"
          else -> null
        }
      }
      "minute" -> {
        when {
          nextWord in setOf("detail", "details", "fraction", "amount", "amounts", "scale", "particle", "particles", "traces") -> "mInˈut"
          else -> null
        }
      }
      "lead" -> {
        when {
          prevWord in setOf("like", "heavy", "solid", "of", "pure") ||
            nextWord in setOf("pipe", "pipes", "paint", "bullet", "bullets", "weight", "weights", "ball") -> "lˈɛd"
          else -> null
        }
      }
      "wound" -> {
        when {
          prevWord in setOf("had", "have", "has", "was", "were") && nextWord in setOf("up", "around", "tight", "the") -> "wˈWnd"
          else -> null
        }
      }
      else -> null
    }
  }

  private data class Token(val text: String, val isPunctuation: Boolean)

  private fun tokenizeText(text: String): List<Token> {
    val result = ArrayList<Token>()
    var i = 0
    val len = text.length
    var inSingleQuote = false

    while (i < len) {
      val c = text[i]
      if (c.isWhitespace()) {
        i++
        continue
      }

      // Check multi-char punctuation FIRST (ellipsis "..." and em-dash "--")
      if (c == '.' && i + 2 < len && text[i + 1] == '.' && text[i + 2] == '.') {
        result.add(Token("…", true))
        i += 3
        continue
      }
      if (c == '-' && i + 1 < len && text[i + 1] == '-') {
        result.add(Token("—", true))
        i += 2
        continue
      }

      // Single punctuation tokens supported cleanly by Kokoro vocab
      if (c == ',' || c == '.' || c == '!' || c == '?' || c == ';' || c == ':' ||
          c == '—' || c == '…' || c == '(' || c == ')' || c == '“' || c == '”' || c == '"') {
        result.add(Token(c.toString(), true))
        i++
        continue
      }
      if (c == '–') {
        result.add(Token("—", true))
        i++
        continue
      }
      if (c == '‘' || c == '«' || c == '»' || (c == '’' && inSingleQuote)) {
        result.add(Token(if (c == '‘' || c == '«') "“" else "”", true))
        if (c == '‘' || c == '’') inSingleQuote = c == '‘'
        i++
        continue
      }

      // Word with apostrophe / hyphen (e.g. didn't, Jason's, half-blood)
      val start = i
      while (i < len && (text[i].isLetterOrDigit() || text[i] == '\'' || text[i] == '-' ||
          (text[i] == '’' && (!inSingleQuote || (i + 1 < len && text[i + 1].isLetter()))))) {
        i++
      }
      val word = text.substring(start, i).replace('’', '\'')
      if (word.isNotEmpty()) {
        result.add(Token(word, false))
      } else {
        // A book may contain ornaments or symbols that have no speech token.
        i++
      }
    }

    return result
  }

  private fun spellAcronym(word: String): String {
    return word.mapNotNull { ch -> LETTER_PHONEMES[ch.uppercaseChar()] }.joinToString(" ")
  }

  private fun lookupLexicon(raw: String, lower: String): String? {
    return lexicon[raw] ?: lexicon[lower]
  }

  internal fun wordToPhonemes(word: String): String {
    val clean = word.trim('\'', '"', '-', ' ')
    if (clean.isEmpty()) return ""

    val lower = clean.lowercase(Locale.US)

    // 1. Direct contraction lookup
    CONTRACTIONS[lower]?.let { return it }

    // 2. Spelled acronyms & consonant-only ALL-CAPS initialisms (e.g. "FBI", "CPU", "NPC")
    if (clean.length in 2..5 && clean.all { it.isUpperCase() }) {
      val hasVowel = clean.any { it in setOf('A', 'E', 'I', 'O', 'U', 'Y') }
      if (clean in SPELLED_ACRONYMS || !hasVowel) {
        return spellAcronym(clean)
      }
    }

    // 3. Direct lexicon lookup (exact proper-noun casing first, then lowercase)
    lookupLexicon(clean, lower)?.let { return it }

    // 4. Hyphenated compound words (preserving case of each part)
    if (clean.contains('-')) {
      val parts = clean.split('-').map { wordToPhonemes(it) }
      return parts.filter { it.isNotBlank() }.joinToString(" ")
    }

    // 5. Morphological inflection handling (preserving original casing for possessives!)
    tryMorphologicalInflection(clean, lower)?.let { return it }

    // 6. Rule-based English phonics fallback
    return ruleBasedPhonics(lower)
  }

  private fun tryMorphologicalInflection(cleanRaw: String, lower: String): String? {
    // Possessive 's (e.g. "Jason's", "London's", "child's")
    if (lower.endsWith("'s") && lower.length > 2) {
      val rootRaw = cleanRaw.substring(0, cleanRaw.length - 2)
      val rootLower = lower.substring(0, lower.length - 2)
      val rootPhon = lookupLexicon(rootRaw, rootLower) ?: ruleBasedPhonics(rootLower)
      if (rootPhon.isNotBlank()) return appendPluralS(rootPhon)
    }

    // Possessive s' (e.g. "boys'", "James'")
    if (cleanRaw.endsWith("'") && lower.length > 2) {
      val rootRaw = cleanRaw.dropLast(1)
      val rootLower = lower.dropLast(1)
      lookupLexicon(rootRaw, rootLower)?.let { return it }
    }

    // Suffix -s / -es / -ies
    if (lower.endsWith("s") && lower.length > 3) {
      val root1Raw = cleanRaw.substring(0, cleanRaw.length - 1)
      val root1Lower = lower.substring(0, lower.length - 1)
      lookupLexicon(root1Raw, root1Lower)?.let { return appendPluralS(it) }

      if (lower.endsWith("es") && lower.length > 4) {
        val root2Raw = cleanRaw.substring(0, cleanRaw.length - 2)
        val root2Lower = lower.substring(0, lower.length - 2)
        lookupLexicon(root2Raw, root2Lower)?.let { return appendPluralEs(it) }
      }
      if (lower.endsWith("ies") && lower.length > 4) {
        val rootYRaw = cleanRaw.substring(0, cleanRaw.length - 3) + "y"
        val rootYLower = lower.substring(0, lower.length - 3) + "y"
        lookupLexicon(rootYRaw, rootYLower)?.let { return appendPluralS(it) }
      }
    }

    // Suffix -ed
    if (lower.endsWith("ed") && lower.length > 3) {
      val rootD = lower.substring(0, lower.length - 1)
      lexicon[rootD]?.let { return appendPastEd(it) }

      val rootEd = lower.substring(0, lower.length - 2)
      lexicon[rootEd]?.let { return appendPastEd(it) }

      if (lower.endsWith("ied") && lower.length > 4) {
        val rootY = lower.substring(0, lower.length - 3) + "y"
        lexicon[rootY]?.let { return appendPastEd(it) }
      }
    }

    // Suffix -ing
    if (lower.endsWith("ing") && lower.length > 4) {
      val rootIng = lower.substring(0, lower.length - 3)
      lexicon[rootIng]?.let { return it + "ɪŋ" }

      val rootE = rootIng + "e"
      lexicon[rootE]?.let { return it.trimEnd('e', 'i', 'I') + "ɪŋ" }
    }

    // Suffixes -ly, -er, -est, -ness, -ment, -ful, -less
    if (lower.endsWith("ly") && lower.length > 4) {
      lexicon[lower.substring(0, lower.length - 2)]?.let { return it + "li" }
    }
    if (lower.endsWith("er") && lower.length > 3) {
      lexicon[lower.substring(0, lower.length - 2)]?.let { return it + "əɹ" }
    }
    if (lower.endsWith("est") && lower.length > 4) {
      lexicon[lower.substring(0, lower.length - 3)]?.let { return it + "ᵻst" }
    }
    if (lower.endsWith("ness") && lower.length > 5) {
      lexicon[lower.substring(0, lower.length - 4)]?.let { return it + "nəs" }
    }
    if (lower.endsWith("ment") && lower.length > 5) {
      lexicon[lower.substring(0, lower.length - 4)]?.let { return it + "mənt" }
    }
    if (lower.endsWith("ful") && lower.length > 4) {
      lexicon[lower.substring(0, lower.length - 3)]?.let { return it + "fəl" }
    }
    if (lower.endsWith("less") && lower.length > 5) {
      lexicon[lower.substring(0, lower.length - 4)]?.let { return it + "ləs" }
    }

    // Prefixes un-, re-, dis-
    for ((prefix, prefixPhon) in listOf("un" to "ʌn", "re" to "ɹi", "dis" to "dɪs")) {
      if (lower.startsWith(prefix) && lower.length > prefix.length + 3) {
        val stem = lower.substring(prefix.length)
        lexicon[stem]?.let { return prefixPhon + it }
      }
    }

    return null
  }

  private fun appendPluralS(rootPhonemes: String): String {
    val last = rootPhonemes.lastOrNull() ?: return "s"
    return when (last) {
      's', 'z', 'ʃ', 'ʒ', 'ʧ', 'ʤ' -> rootPhonemes + "ᵻz"
      'p', 't', 'k', 'f', 'θ' -> rootPhonemes + "s"
      else -> rootPhonemes + "z"
    }
  }

  private fun appendPluralEs(rootPhonemes: String): String {
    val last = rootPhonemes.lastOrNull() ?: return "ᵻz"
    return when (last) {
      's', 'z', 'ʃ', 'ʒ', 'ʧ', 'ʤ' -> rootPhonemes + "ᵻz"
      else -> rootPhonemes + "z"
    }
  }

  private fun appendPastEd(rootPhonemes: String): String {
    val last = rootPhonemes.lastOrNull() ?: return "d"
    return when (last) {
      't', 'd' -> rootPhonemes + "ᵻd"
      'p', 'k', 'f', 's', 'ʃ', 'ʧ', 'θ' -> rootPhonemes + "t"
      else -> rootPhonemes + "d"
    }
  }

  /**
   * Enhanced English letter-to-sound phonetic generator for fantasy names and rare OOV terms.
   */
  internal fun ruleBasedPhonics(word: String): String {
    if (word.isEmpty()) return ""
    val sb = StringBuilder()
    var i = 0
    val len = word.length
    var hasVowel = false

    sb.append('ˈ')

    while (i < len) {
      val c = word[i]
      val next = if (i + 1 < len) word[i + 1] else ' '
      val next2 = if (i + 2 < len) word[i + 2] else ' '
      val next3 = if (i + 3 < len) word[i + 3] else ' '

      // Suffixes: -tion, -sion
      if (i + 3 < len && word.substring(i, i + 4) == "tion") {
        sb.append("ʃən")
        hasVowel = true
        i += 4
        continue
      }
      if (i + 3 < len && word.substring(i, i + 4) == "sion") {
        sb.append("ʒən")
        hasVowel = true
        i += 4
        continue
      }

      // Silent initial digraphs: kn-, wr-, gn-, ps-
      if (i == 0 && len >= 3 && ((c == 'k' && next == 'n') || (c == 'g' && next == 'n'))) {
        sb.append('n')
        i += 2
        continue
      }
      if (i == 0 && len >= 3 && c == 'w' && next == 'r') {
        sb.append('ɹ')
        i += 2
        continue
      }
      if (i == 0 && len >= 3 && c == 'p' && next == 's') {
        sb.append('s')
        i += 2
        continue
      }

      // Trigraphs: -igh, -dge
      if (c == 'i' && next == 'g' && next2 == 'h') {
        sb.append('I')
        hasVowel = true
        i += 3
        continue
      }
      if (c == 'd' && next == 'g' && (next2 == 'e' || next2 == 'i' || next2 == 'y')) {
        sb.append('ʤ')
        i += 2
        continue
      }

      // Common digraphs
      if (c == 't' && next == 'h') {
        sb.append(if (word.length <= 4 && (word == "the" || word == "this" || word == "that" || word == "them" || word == "with")) 'ð' else 'θ')
        i += 2
        continue
      }
      if (c == 's' && next == 'h') {
        sb.append('ʃ')
        i += 2
        continue
      }
      if (c == 'c' && next == 'h') {
        sb.append('ʧ')
        i += 2
        continue
      }
      if (c == 'p' && next == 'h') {
        sb.append('f')
        i += 2
        continue
      }
      if (c == 'w' && next == 'h') {
        sb.append('w')
        i += 2
        continue
      }
      if (c == 'n' && next == 'g') {
        sb.append('ŋ')
        i += 2
        continue
      }
      if (c == 'c' && next == 'k') {
        sb.append('k')
        i += 2
        continue
      }
      if (c == 'q' && next == 'u') {
        sb.append("kw")
        i += 2
        continue
      }
      if (c == 'g' && next == 'h') {
        // Skip silent gh unless initial "gh-" -> g
        if (i == 0) sb.append('ɡ')
        i += 2
        continue
      }

      // Vowel teams
      if (c == 'e' && (next == 'e' || next == 'a')) {
        sb.append('i')
        hasVowel = true
        i += 2
        continue
      }
      if (c == 'o' && next == 'o') {
        sb.append(if (next2 == 'k' || next2 == 'd') 'ʊ' else 'u')
        hasVowel = true
        i += 2
        continue
      }
      if (c == 'a' && (next == 'i' || next == 'y')) {
        sb.append('A')
        hasVowel = true
        i += 2
        continue
      }
      if (c == 'a' && (next == 'u' || next == 'w')) {
        sb.append('ɔ')
        hasVowel = true
        i += 2
        continue
      }
      if (c == 'o' && (next == 'i' || next == 'y')) {
        sb.append('Q')
        hasVowel = true
        i += 2
        continue
      }
      if (c == 'o' && (next == 'u' || next == 'w')) {
        sb.append(if (word.endsWith("ow") && word.length <= 4) 'O' else 'W')
        hasVowel = true
        i += 2
        continue
      }
      if (c == 'e' && (next == 'w' || next == 'u')) {
        sb.append("ju")
        hasVowel = true
        i += 2
        continue
      }
      if ((c == 'i' || c == 'u') && next == 'r') {
        sb.append("ɜɹ")
        hasVowel = true
        i += 2
        continue
      }
      if (c == 'e' && next == 'r') {
        sb.append('ɚ')
        hasVowel = true
        i += 2
        continue
      }
      if (c == 'a' && next == 'r') {
        sb.append("ɑɹ")
        hasVowel = true
        i += 2
        continue
      }
      if (c == 'o' && next == 'r') {
        sb.append("ɔɹ")
        hasVowel = true
        i += 2
        continue
      }

      // Final "-le" syllable (e.g., "cattle", "able", "bottle")
      if (c == 'l' && next == 'e' && i + 2 == len && i > 0) {
        sb.append("əl")
        i += 2
        continue
      }

      // Magic-E pattern: Vowel + Single Consonant + final silent 'e' (V + C + e#)
      val isMagicE = i + 2 == len - 1 && next in 'a'..'z' &&
        next !in setOf('a', 'e', 'i', 'o', 'u', 'y', 'w', 'h', 'r') && next2 == 'e'
      if (c == 'a') {
        sb.append(if (isMagicE) 'A' else if (i == len - 1) 'ə' else 'æ')
        hasVowel = true
        i++
        continue
      }
      if (c == 'e') {
        if (i == len - 1 && hasVowel) {
          i++
          continue
        }
        sb.append(if (isMagicE) 'i' else 'ɛ')
        hasVowel = true
        i++
        continue
      }
      if (c == 'i') {
        sb.append(if (isMagicE) 'I' else 'ɪ')
        hasVowel = true
        i++
        continue
      }
      if (c == 'o') {
        sb.append(if (isMagicE || i == len - 1) 'O' else 'ɑ')
        hasVowel = true
        i++
        continue
      }
      if (c == 'u') {
        sb.append(if (isMagicE) "ju" else 'ʌ')
        hasVowel = true
        i++
        continue
      }
      if (c == 'y') {
        sb.append(if (i == 0) 'j' else if (isMagicE) 'I' else 'i')
        hasVowel = true
        i++
        continue
      }

      // Consonants
      if (c == 'c') {
        sb.append(if (next == 'e' || next == 'i' || next == 'y') 's' else 'k')
        i++
        continue
      }
      if (c == 'g') {
        sb.append(if (next == 'e' || next == 'i' || next == 'y') 'ʤ' else 'ɡ')
        i++
        continue
      }
      if (c == 'j') {
        sb.append('ʤ')
        i++
        continue
      }
      if (c == 'r') {
        sb.append('ɹ')
        i++
        continue
      }
      if (c == 'x') {
        sb.append(if (i == 0) 'z' else "ks")
        i++
        continue
      }

      // Skip consecutive identical consonant ("tt" -> "t")
      if (next == c && next in 'a'..'z') {
        i++
        continue
      }

      if (c in 'a'..'z') {
        sb.append(c)
      }
      i++
    }

    return sb.toString()
  }
}
