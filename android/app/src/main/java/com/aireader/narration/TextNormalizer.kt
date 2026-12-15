package com.aireader.narration

import java.util.Locale
import java.util.regex.Pattern

object TextNormalizer {

  private val ONES = arrayOf(
    "", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine",
    "ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen",
    "seventeen", "eighteen", "nineteen"
  )

  private val TENS = arrayOf(
    "", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"
  )

  private val ORDINAL_ONES = arrayOf(
    "", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth",
    "tenth", "eleventh", "twelfth", "thirteenth", "fourteenth", "fifteenth", "sixteenth",
    "seventeenth", "eighteenth", "nineteenth"
  )

  private val ORDINAL_TENS = arrayOf(
    "", "", "twentieth", "thirtieth", "fortieth", "fiftieth", "sixtieth", "seventieth", "eightieth", "ninetieth"
  )

  private val ROMAN_VALUES = mapOf(
    "I" to 1, "II" to 2, "III" to 3, "IV" to 4, "V" to 5,
    "VI" to 6, "VII" to 7, "VIII" to 8, "IX" to 9, "X" to 10,
    "XI" to 11, "XII" to 12, "XIII" to 13, "XIV" to 14, "XV" to 15,
    "XVI" to 16, "XVII" to 17, "XVIII" to 18, "XIX" to 19, "XX" to 20
  )

  private val MONARCH_NAMES = setOf(
    "king", "queen", "henry", "edward", "george", "richard",
    "louis", "charles", "james", "william", "elizabeth", "pope", "john", "paul"
  )

  private val ABBREVIATIONS = listOf(
    Pattern.compile("\\bMr\\.(?=\\s|$)", Pattern.CASE_INSENSITIVE) to "Mister",
    Pattern.compile("\\bMrs\\.(?=\\s|$)", Pattern.CASE_INSENSITIVE) to "Missus",
    Pattern.compile("\\bMs\\.(?=\\s|$)", Pattern.CASE_INSENSITIVE) to "Miss",
    Pattern.compile("\\bDr\\.(?=\\s|$)", Pattern.CASE_INSENSITIVE) to "Doctor",
    Pattern.compile("\\bProf\\.(?=\\s|$)", Pattern.CASE_INSENSITIVE) to "Professor",
    Pattern.compile("\\b([A-Z][a-z]{2,})\\s+St\\.(?=[,.;!?]|\\s+(?:Then|And|But|He|She|We|It|The|$))") to "$1 Street",
    Pattern.compile("\\bSt\\.(?=\\s+[A-Z])") to "Saint",
    Pattern.compile("\\bCapt\\.(?=\\s|$)", Pattern.CASE_INSENSITIVE) to "Captain",
    Pattern.compile("\\bCol\\.(?=\\s|$)", Pattern.CASE_INSENSITIVE) to "Colonel",
    Pattern.compile("\\bGen\\.(?=\\s|$)", Pattern.CASE_INSENSITIVE) to "General",
    Pattern.compile("\\bLt\\.(?=\\s|$)", Pattern.CASE_INSENSITIVE) to "Lieutenant",
    Pattern.compile("\\bLieut\\.(?=\\s|$)", Pattern.CASE_INSENSITIVE) to "Lieutenant",
    Pattern.compile("\\bSgt\\.(?=\\s|$)", Pattern.CASE_INSENSITIVE) to "Sergeant",
    Pattern.compile("\\bMaj\\.(?=\\s|$)", Pattern.CASE_INSENSITIVE) to "Major",
    Pattern.compile("\\bCmdr\\.(?=\\s|$)", Pattern.CASE_INSENSITIVE) to "Commander",
    Pattern.compile("\\bGov\\.(?=\\s|$)", Pattern.CASE_INSENSITIVE) to "Governor",
    Pattern.compile("\\bSen\\.(?=\\s|$)", Pattern.CASE_INSENSITIVE) to "Senator",
    Pattern.compile("\\bRep\\.(?=\\s|$)", Pattern.CASE_INSENSITIVE) to "Representative",
    Pattern.compile("\\bHon\\.(?=\\s|$)", Pattern.CASE_INSENSITIVE) to "Honorable",
    Pattern.compile("\\bPres\\.(?=\\s|$)", Pattern.CASE_INSENSITIVE) to "President",
    Pattern.compile("\\bFr\\.(?=\\s|$)", Pattern.CASE_INSENSITIVE) to "Father",
    Pattern.compile("\\bRev\\.(?=\\s|$)", Pattern.CASE_INSENSITIVE) to "Reverend",
    Pattern.compile("\\bJr\\.(?=\\s|[.,]|$)", Pattern.CASE_INSENSITIVE) to "Junior",
    Pattern.compile("\\bSr\\.(?=\\s|[.,]|$)", Pattern.CASE_INSENSITIVE) to "Senior",
    Pattern.compile("\\bchap\\.\\s*(\\d+)", Pattern.CASE_INSENSITIVE) to "chapter $1",
    Pattern.compile("\\bch\\.\\s*(\\d+)", Pattern.CASE_INSENSITIVE) to "chapter $1",
    Pattern.compile("\\bvol\\.\\s*(\\d+)", Pattern.CASE_INSENSITIVE) to "volume $1",
    Pattern.compile("\\bsec\\.\\s*(\\d+)", Pattern.CASE_INSENSITIVE) to "section $1",
    Pattern.compile("\\bpp\\.\\s*(\\d+)", Pattern.CASE_INSENSITIVE) to "pages $1",
    Pattern.compile("\\bp\\.\\s*(\\d+)", Pattern.CASE_INSENSITIVE) to "page $1",
    Pattern.compile("\\bno\\.\\s*(\\d+)", Pattern.CASE_INSENSITIVE) to "number $1",
    Pattern.compile("\\bvs\\.(?=\\s|$)", Pattern.CASE_INSENSITIVE) to "versus",
    Pattern.compile("\\betc\\.(?=[,;])", Pattern.CASE_INSENSITIVE) to "etcetera",
    Pattern.compile("\\betc\\.", Pattern.CASE_INSENSITIVE) to "etcetera.",
    Pattern.compile("\\be\\.g\\.,?\\s*", Pattern.CASE_INSENSITIVE) to "for example, ",
    Pattern.compile("\\bi\\.e\\.,?\\s*", Pattern.CASE_INSENSITIVE) to "that is, ",
    Pattern.compile("\\bU\\.S\\.A\\.", Pattern.CASE_INSENSITIVE) to "U S A",
    Pattern.compile("\\bU\\.S\\.", Pattern.CASE_INSENSITIVE) to "U S",
    Pattern.compile("\\bU\\.K\\.", Pattern.CASE_INSENSITIVE) to "U K",
    Pattern.compile("\\bPh\\.D\\.", Pattern.CASE_INSENSITIVE) to "P H D",
    Pattern.compile("\\ba\\.m\\.", Pattern.CASE_INSENSITIVE) to "A M",
    Pattern.compile("\\bp\\.m\\.", Pattern.CASE_INSENSITIVE) to "P M",
    Pattern.compile("\\bapprox\\.(?=\\s|$)", Pattern.CASE_INSENSITIVE) to "approximately",
    Pattern.compile("\\bdept\\.(?=\\s|$)", Pattern.CASE_INSENSITIVE) to "department"
  )

  val NON_TERMINAL_ABBREVIATIONS = setOf(
    "mr", "mrs", "ms", "miss", "dr", "prof", "capt", "col", "gen", "lt", "lieut",
    "sgt", "maj", "cmdr", "adm", "gov", "sen", "rep", "rev", "fr", "hon", "pres",
    "jr", "sr", "vs", "v", "eg", "ie", "viz", "al", "approx", "ca", "cf",
    "vol", "vols", "chap", "ch", "sec", "no", "nos", "p", "pp", "ed", "eds", "fig",
    "figs", "art", "bk", "bks", "op", "cit", "ibid", "loc", "dept"
  )

  private val UNSPACED_TITLES_PATTERN = Pattern.compile(
    """\b(Mr|Mrs|Ms|Miss|Dr|Prof|Capt|Col|Gen|Lt|Lieut|Sgt|Maj|Cmdr|Adm|Gov|Sen|Rep|Rev|Fr|Sr|Jr|St|vs|etc|approx|vol|chap|ch|sec|pp|no)\.([A-Za-z])""",
    Pattern.CASE_INSENSITIVE
  )

  fun fixUnspacedTitles(text: String?): String {
    if (text.isNullOrBlank()) return ""
    val matcher = UNSPACED_TITLES_PATTERN.matcher(text)
    val sb = StringBuffer()
    while (matcher.find()) {
      val title = matcher.group(1) ?: ""
      val nextChar = matcher.group(2) ?: ""
      val formattedTitle = title.replaceFirstChar { if (it.isLowerCase()) it.titlecase(Locale.ROOT) else it.toString() }
      val formattedNext = nextChar.replaceFirstChar { if (it.isLowerCase()) it.titlecase(Locale.ROOT) else it.toString() }
      matcher.appendReplacement(sb, "$formattedTitle. $formattedNext")
    }
    matcher.appendTail(sb)
    return sb.toString()
  }

  fun isAbbreviationOrInitial(text: String?): Boolean {
    if (text.isNullOrBlank()) return false
    val trimmed = text.trim()
    val cleaned = trimmed.replace(Regex("""[”"’'»\)\],;:]+$"""), "").trim()
    if (!cleaned.endsWith(".")) return false

    val lastWord = cleaned.substringAfterLast(' ')
      .trim()
      .lowercase(Locale.ROOT)
      .removeSuffix(".")

    if (lastWord.isEmpty()) return false
    if (lastWord.length == 1 && lastWord[0].isLetter()) return true
    if (Regex("""^[a-z](\.[a-z])+$""").matches(lastWord)) return true
    if (lastWord in NON_TERMINAL_ABBREVIATIONS) return true

    return false
  }

  data class SentenceSpan(val start: Int, val end: Int, val text: String)

  fun shouldStitchSentences(currentText: String, nextText: String): Boolean {
    val curr = currentText.trim()
    val next = nextText.trim()
    if (curr.isEmpty() || next.isEmpty()) return true

    if (isAbbreviationOrInitial(curr)) return true

    val endsWithTerminal = curr.endsWith(".") || curr.endsWith("!") || curr.endsWith("?") ||
      curr.endsWith(".”") || curr.endsWith("!”") || curr.endsWith("?”") ||
      curr.endsWith(".\"") || curr.endsWith("!\"") || curr.endsWith("?\"") ||
      curr.endsWith(".’") || curr.endsWith("!’") || curr.endsWith("?’") ||
      curr.endsWith(".»") || curr.endsWith("!»") || curr.endsWith("?»") ||
      curr.endsWith("…") || curr.endsWith("…”") || curr.endsWith("…\"")
    if (!endsWithTerminal) return true

    val firstNextChar = next.first()
    if (firstNextChar.isLowerCase()) return true
    if (firstNextChar in setOf(',', ';', ':', ')', ']', '}', '»', '—', '-')) return true

    return false
  }

  fun splitSentences(raw: String): List<SentenceSpan> {
    if (raw.isBlank()) return emptyList()
    val iterator = java.text.BreakIterator.getSentenceInstance(Locale.ROOT)
    iterator.setText(raw)

    val rawSlices = mutableListOf<Pair<Int, Int>>()
    var start = iterator.first()
    var end = iterator.next()
    while (end != java.text.BreakIterator.DONE) {
      if (end > start) {
        rawSlices.add(Pair(start, end))
      }
      start = end
      end = iterator.next()
    }
    if (rawSlices.isEmpty()) return emptyList()

    val result = mutableListOf<SentenceSpan>()
    var currentStart = rawSlices[0].first
    var currentEnd = rawSlices[0].second

    for (i in 1 until rawSlices.size) {
      val nextSlice = rawSlices[i]
      val currentText = raw.substring(currentStart, currentEnd)
      val nextText = raw.substring(nextSlice.first, nextSlice.second)

      if (shouldStitchSentences(currentText, nextText)) {
        currentEnd = nextSlice.second
      } else {
        val sliceStr = raw.substring(currentStart, currentEnd)
        if (sliceStr.isNotBlank()) {
          result.add(SentenceSpan(currentStart, currentEnd, sliceStr))
        }
        currentStart = nextSlice.first
        currentEnd = nextSlice.second
      }
    }

    val finalStr = raw.substring(currentStart, currentEnd)
    if (finalStr.isNotBlank()) {
      result.add(SentenceSpan(currentStart, currentEnd, finalStr))
    }

    return result
  }

  fun integerToWords(number: Long): String {
    if (number == 0L) return "zero"
    if (number < 0L) return "negative ${integerToWords(Math.abs(number))}"

    fun convertHundreds(n: Int): String {
      val sb = StringBuilder()
      var rem = n
      if (rem >= 100) {
        sb.append(ONES[rem / 100]).append(" hundred")
        rem %= 100
        if (rem > 0) sb.append(" ")
      }
      if (rem >= 20) {
        sb.append(TENS[rem / 10])
        val single = rem % 10
        if (single > 0) sb.append("-").append(ONES[single])
      } else if (rem > 0) {
        sb.append(ONES[rem])
      }
      return sb.toString()
    }

    val sb = StringBuilder()
    val billions = (number / 1_000_000_000L).toInt()
    val millions = ((number % 1_000_000_000L) / 1_000_000L).toInt()
    val thousands = ((number % 1_000_000L) / 1_000L).toInt()
    val remainder = (number % 1_000L).toInt()

    if (billions > 0) sb.append(convertHundreds(billions)).append(" billion ")
    if (millions > 0) sb.append(convertHundreds(millions)).append(" million ")
    if (thousands > 0) sb.append(convertHundreds(thousands)).append(" thousand ")
    if (remainder > 0) sb.append(convertHundreds(remainder))

    return sb.toString().trim()
  }

  fun ordinalToWords(number: Int): String? {
    if (number <= 0 || number >= 1000) return null
    if (number < 20) return ORDINAL_ONES[number]
    if (number < 100) {
      val tensDigit = number / 10
      val onesDigit = number % 10
      return if (onesDigit == 0) {
        ORDINAL_TENS[tensDigit]
      } else {
        "${TENS[tensDigit]}-${ORDINAL_ONES[onesDigit]}"
      }
    }
    val hundreds = number / 100
    val rem = number % 100
    return if (rem == 0) {
      "${ONES[hundreds]} hundredth"
    } else {
      "${ONES[hundreds]} hundred ${ordinalToWords(rem)}"
    }
  }

  private fun yearToWords(year: Int): String {
    if (year in 2000..2009) {
      val suffix = if (year == 2000) "" else " ${ONES[year - 2000]}"
      return "two thousand$suffix".trim()
    }
    val century = year / 100
    val decade = year % 100
    val centuryWord = integerToWords(century.toLong())
    if (decade == 0) return "$centuryWord hundred"
    if (decade < 10) return "$centuryWord oh-${ONES[decade]}"
    return "$centuryWord ${integerToWords(decade.toLong())}"
  }

  private fun decimalToWords(numStr: String): String {
    val parts = numStr.split(".")
    if (parts.size != 2) return numStr
    val whole = parts[0].toLongOrNull() ?: return numStr
    val dec = parts[1]
    val decWords = dec.map { d ->
      val idx = d.digitToIntOrNull() ?: 0
      if (idx == 0) "zero" else ONES[idx]
    }.joinToString(" ")
    return "${integerToWords(whole)} point $decWords"
  }

  /**
   * Standard narration normalization (keeps backward-compatible comma replacement for legacy tests).
   */
  fun normalize(rawText: String?): String = normalizeInternal(rawText, preserveProsody = false)

  /**
   * Expressive normalization tuned specifically for Kokoro-82M neural synthesis.
   * Preserves em-dash ('—'), ellipsis ('…'), dialogue quotes, and nuanced punctuation
   * that Kokoro-82M natively models for natural breath pauses and narrative cadence.
   */
  fun normalizeForKokoro(rawText: String?): String = normalizeInternal(rawText, preserveProsody = true)

  private fun normalizeInternal(rawText: String?, preserveProsody: Boolean): String {
    if (rawText.isNullOrBlank()) return ""
    var text = fixUnspacedTitles(rawText.trim())

    // Normalize whitespace/dashes before expansion
    for ((pattern, replacement) in ABBREVIATIONS) {
      text = pattern.matcher(text).replaceAll(replacement)
    }

    text = text.replace("&", " and ")
      .replace("@", " at ")
      .replace("+", " plus ")
      .replace("=", " equals ")

    // Clock times before generic numbers: "7:30 p.m." or "12:05" -> "seven thirty P M"
    text = text.replace(Regex("\\b([01]?\\d|2[0-3]):([0-5]\\d)(?:\\s*(a\\.m\\.|p\\.m\\.|am|pm|A M|P M))?(?=\\s|[,.;:!?]|$)", RegexOption.IGNORE_CASE)) { match ->
      val hour = match.groupValues[1].toIntOrNull() ?: return@replace match.value
      val min = match.groupValues[2].toIntOrNull() ?: return@replace match.value
      val suffixRaw = match.groupValues[3].replace(".", "").replace(" ", "").uppercase(Locale.ROOT)
      val hourWord = integerToWords(hour.toLong())
      val minWord = when {
        min == 0 -> if (suffixRaw.isEmpty()) "o'clock" else ""
        min < 10 -> "oh-${ONES[min]}"
        else -> integerToWords(min.toLong())
      }
      val suffix = when (suffixRaw) {
        "AM" -> "A M"
        "PM" -> "P M"
        else -> ""
      }
      listOf(hourWord, minWord, suffix).filter { it.isNotEmpty() }.joinToString(" ")
    }

    // Structural & Monarch Roman Numerals: "Chapter IV" -> "Chapter four", "Henry VIII" -> "Henry the eighth"
    text = text.replace(Regex("\\b(Chapter|Part|Book|Volume|Act|Scene|Section|World War|King|Queen|Henry|Edward|George|Richard|Louis|Charles|James|William|Elizabeth|Pope|John|Paul)\\s+(I|II|III|IV|V|VI|VII|VIII|IX|X|XI|XII|XIII|XIV|XV|XVI|XVII|XVIII|XIX|XX)\\b", RegexOption.IGNORE_CASE)) { match ->
      val prefix = match.groupValues[1]
      val roman = match.groupValues[2].uppercase(Locale.ROOT)
      val value = ROMAN_VALUES[roman] ?: return@replace match.value
      if (prefix.lowercase(Locale.ROOT) in MONARCH_NAMES) {
        "$prefix the ${ordinalToWords(value) ?: integerToWords(value.toLong())}"
      } else {
        "$prefix ${integerToWords(value.toLong())}"
      }
    }

    // Remove thousands grouping commas inside numbers (e.g. "$1,250" -> "$1250", "10,000" -> "10000")
    text = text.replace(Regex("(?<=\\d),(?=\\d{3}\\b)"), "")

    // Pauses
    if (preserveProsody) {
      text = text.replace(Regex("\\s*(?:[\\u2014\\u2013]|--+)\\s*"), " — ")
      text = text.replace(Regex("\\.{3,}|\\u2026"), "…")
    } else {
      text = text.replace(Regex("[\\u2014\\u2013]|--+"), ", ")
      text = text.replace(Regex("\\.{3,}|\\u2026"), ", ")
    }

    // Strip markdown chars cleanly without breaking spacing around emphasized words
    text = text.replace(Regex("[*_~`#\\[\\]]"), "")

    // Numeric ranges: "10-15" -> "ten to fifteen"
    text = text.replace(Regex("\\b(\\d{1,4})\\s*-\\s*(\\d{1,4})\\b")) { match ->
      val a = match.groupValues[1].toLongOrNull() ?: return@replace match.value
      val b = match.groupValues[2].toLongOrNull() ?: return@replace match.value
      "${integerToWords(a)} to ${integerToWords(b)}"
    }

    // Currencies
    text = text.replace(Regex("\\$([0-9]+(?:\\.[0-9]{1,2})?)")) { match ->
      val numStr = match.groupValues[1]
      val num = numStr.toDoubleOrNull() ?: return@replace match.value
      if (!numStr.contains(".")) {
        val w = integerToWords(num.toLong())
        "$w dollar${if (num.toLong() == 1L) "" else "s"}"
      } else {
        val parts = numStr.split(".")
        val dWords = integerToWords(parts[0].toLongOrNull() ?: 0L)
        val cents = parts[1].padEnd(2, '0').toIntOrNull() ?: 0
        val cWords = integerToWords(cents.toLong())
        "$dWords dollar${if (parts[0] == "1") "" else "s"} and $cWords cent${if (cents == 1) "" else "s"}"
      }
    }

    text = text.replace(Regex("£([0-9]+(?:\\.[0-9]{1,2})?)")) { match ->
      val numStr = match.groupValues[1]
      if (!numStr.contains(".")) {
        val num = numStr.toLongOrNull() ?: return@replace match.value
        "${integerToWords(num)} pound${if (num == 1L) "" else "s"}"
      } else {
        val parts = numStr.split(".")
        val pWords = integerToWords(parts[0].toLongOrNull() ?: 0L)
        val pence = parts[1].padEnd(2, '0').toIntOrNull() ?: 0
        "$pWords pound${if (parts[0] == "1") "" else "s"} and ${integerToWords(pence.toLong())} pence"
      }
    }

    text = text.replace(Regex("€([0-9]+(?:\\.[0-9]{1,2})?)")) { match ->
      val numStr = match.groupValues[1]
      val num = numStr.split(".")[0].toLongOrNull() ?: return@replace match.value
      "${integerToWords(num)} euro${if (num == 1L) "" else "s"}"
    }

    // Percentages (handles both "50%" and "50.5%")
    text = text.replace(Regex("([0-9]+(?:\\.[0-9]+)?)\\s*%")) { match ->
      val raw = match.groupValues[1]
      if (raw.contains(".")) {
        "${decimalToWords(raw)} percent"
      } else {
        val num = raw.toLongOrNull()
        if (num != null) "${integerToWords(num)} percent" else match.value
      }
    }

    // Ordinals (1st through 999th)
    text = text.replace(Regex("\\b([0-9]{1,3})(?:st|nd|rd|th)\\b", RegexOption.IGNORE_CASE)) { match ->
      val num = match.groupValues[1].toIntOrNull() ?: return@replace match.value
      ordinalToWords(num) ?: match.value
    }

    // Decade years: 1980s, 1990's -> "nineteen eighties"
    text = text.replace(Regex("\\b(1[89])([2-9]0)'?s\\b")) { match ->
      val century = match.groupValues[1].toInt()
      val decade = match.groupValues[2].toInt()
      val decadePlural = when (decade) {
        20 -> "twenties"
        30 -> "thirties"
        40 -> "forties"
        50 -> "fifties"
        60 -> "sixties"
        70 -> "seventies"
        80 -> "eighties"
        90 -> "nineties"
        else -> integerToWords(decade.toLong())
      }
      "${integerToWords(century.toLong())} $decadePlural"
    }

    // 4-digit years (1000-2099)
    text = text.replace(Regex("\\b(1[0-9]{3}|20[0-9]{2})\\b")) { match ->
      val yr = match.value.toIntOrNull()
      if (yr != null) yearToWords(yr) else match.value
    }

    // Decimals
    text = text.replace(Regex("\\b([0-9]+\\.[0-9]+)\\b")) { match ->
      decimalToWords(match.groupValues[1])
    }

    // Standalone negative integers: "-5" -> "negative five"
    text = text.replace(Regex("(?<=^|\\s)-([0-9]{1,9})\\b")) { match ->
      val num = match.groupValues[1].toLongOrNull()
      if (num != null) "negative ${integerToWords(num)}" else match.value
    }

    // Integers up to 9 digits
    text = text.replace(Regex("\\b([0-9]{1,9})\\b")) { match ->
      val num = match.value.toLongOrNull()
      if (num != null) integerToWords(num) else match.value
    }

    text = fixLigatureSplits(text)

    // Restore clean punctuation spacing after de-ligaturing (preserving '—' spaces when prosody-aware)
    return text.replace(Regex("[ \\t]+"), " ").trim()
  }

  fun fixLigatureSplits(rawText: String?): String {
    if (rawText.isNullOrBlank()) return ""
    // Expand Unicode typographic ligatures before space/title cleanup
    val expandedLigatures = rawText
      .replace("\uFB00", "ff")
      .replace("\uFB01", "fi")
      .replace("\uFB02", "fl")
      .replace("\uFB03", "ffi")
      .replace("\uFB04", "ffl")
      .replace("\uFB05", "ft")
      .replace("\uFB06", "st")
    var text = fixUnspacedTitles(expandedLigatures)

    // Strip soft hyphens and invisible zero-width markers
    text = text.replace("\u00AD", "")
      .replace("\u200B", "")
      .replace("\uFEFF", "")
      .replace("\u00A0", " ")

    // De-hyphenate words broken by line-break or spaced hyphens: e.g. "in- formation" -> "information"
    text = text.replace(Regex("(\\b[A-Za-z]{2,})-(?:[ \\t]*\\r?\\n[ \\t]*|[ \\t]+)([a-z]{2,}\\b)")) { match ->
      val prefix = match.groupValues[1]
      val suffix = match.groupValues[2]
      // Keep legitimate compound prefixes
      if (prefix.equals("self", ignoreCase = true) ||
          prefix.equals("well", ignoreCase = true) ||
          prefix.equals("half", ignoreCase = true) ||
          prefix.equals("all", ignoreCase = true) ||
          prefix.equals("ex", ignoreCase = true) ||
          prefix.equals("non", ignoreCase = true) ||
          prefix.equals("anti", ignoreCase = true)) {
        "$prefix-$suffix"
      } else {
        "$prefix$suffix"
      }
    }

    // Common words frequently broken in EPUB/PDF OCR
    text = text.replace(Regex("\\bFinal y\\b"), "Finally")
    text = text.replace(Regex("\\bfinal y\\b"), "finally")
    text = text.replace(Regex("\\bmarshmal ow(s)?\\b", RegexOption.IGNORE_CASE)) { "marshmallow${it.groupValues[1]}" }
    text = text.replace(Regex("\\bstal ion(s)?\\b", RegexOption.IGNORE_CASE)) { "stallion${it.groupValues[1]}" }
    text = text.replace(Regex("\\bhil\\s+([,.!?;:])")) { "hill${it.groupValues[1]}" }
    text = text.replace(Regex("\\bhil\\b(?!\\s*([a-zA-Z]))"), "hill")

    // Contraction single-l ligature drops: "We'l" -> "We'll", "I'l" -> "I'll", etc.
    text = text.replace(Regex("\\b([Ww]e|[Ii]|[Yy]ou|[Hh]e|[Ss]he|[Tt]hey|[Ii]t|[Ww]ho|[Tt]hat|[Tt]here|[Ww]hat)['’]l\\b")) { match ->
      "${match.groupValues[1]}'ll"
    }

    // Common words where 'll' was reduced to single 'l'
    text = text.replace(Regex("\\bcal\\b(?=[ \\t]+[A-Za-z]|[,.!?;:]|$)", RegexOption.IGNORE_CASE)) { match ->
      if (match.value[0].isUpperCase()) "Call" else "call"
    }
    text = text.replace(Regex("\\bstil\\b", RegexOption.IGNORE_CASE)) { match ->
      if (match.value[0].isUpperCase()) "Still" else "still"
    }
    text = text.replace(Regex("\\bsmal\\b", RegexOption.IGNORE_CASE)) { match ->
      if (match.value[0].isUpperCase()) "Small" else "small"
    }
    text = text.replace(Regex("\\btal\\b", RegexOption.IGNORE_CASE)) { match ->
      if (match.value[0].isUpperCase()) "Tall" else "tall"
    }
    text = text.replace(Regex("\\byel\\b", RegexOption.IGNORE_CASE)) { match ->
      if (match.value[0].isUpperCase()) "Yell" else "yell"
    }
    text = text.replace(Regex("\\bfal\\b", RegexOption.IGNORE_CASE)) { match ->
      if (match.value[0].isUpperCase()) "Fall" else "fall"
    }
    text = text.replace(Regex("\\bwal\\b", RegexOption.IGNORE_CASE)) { match ->
      if (match.value[0].isUpperCase()) "Wall" else "wall"
    }
    text = text.replace(Regex("\\bbal\\b", RegexOption.IGNORE_CASE)) { match ->
      if (match.value[0].isUpperCase()) "Ball" else "ball"
    }
    text = text.replace(Regex("\\btel\\b", RegexOption.IGNORE_CASE)) { match ->
      if (match.value[0].isUpperCase()) "Tell" else "tell"
    }
    text = text.replace(Regex("\\bpul\\b", RegexOption.IGNORE_CASE)) { match ->
      if (match.value[0].isUpperCase()) "Pull" else "pull"
    }
    text = text.replace(Regex("\\bkil\\b", RegexOption.IGNORE_CASE)) { match ->
      if (match.value[0].isUpperCase()) "Kill" else "kill"
    }
    text = text.replace(Regex("\\bwel\\b(?=[ \\t]*,|[ \\t]+(?:done|known|said|thought|off|being|as|to))", RegexOption.IGNORE_CASE)) { match ->
      if (match.value[0].isUpperCase()) "Well" else "well"
    }
    text = text.replace(Regex("\\b(as|very|how)([ \\t]+)(wel)\\b", RegexOption.IGNORE_CASE)) { match ->
      val replacement = if (match.groupValues[3][0].isUpperCase()) "Well" else "well"
      "${match.groupValues[1]}${match.groupValues[2]}$replacement"
    }
    text = text.replace(Regex("\\bal\\b(?=[ \\t]+(?:of|the|right|day|night|over|about|around|alone|along|together|clear))", RegexOption.IGNORE_CASE)) { match ->
      if (match.value[0].isUpperCase()) "All" else "all"
    }
    text = text.replace(Regex("\\b(at|with|in)([ \\t]+)(al)\\b", RegexOption.IGNORE_CASE)) { match ->
      val replacement = if (match.groupValues[3][0].isUpperCase()) "All" else "all"
      "${match.groupValues[1]}${match.groupValues[2]}$replacement"
    }

    // Common broken double-l suffixes: "fil ed" -> "filled", "yel ed" -> "yelled", etc.
    text = text.replace(Regex("\\b(fil|yel|cal|kil|pul|rol|bel|dwi|stil|spe|sme|spi|dri|chi|gri|thr|swel|fulfi) (ed|ing|er|est)\\b", RegexOption.IGNORE_CASE)) { "${it.groupValues[1]}l${it.groupValues[2]}" }

    // Common -ly splits: "real ly" -> "really", "actual ly" -> "actually"
    text = text.replace(Regex("\\b([a-zA-Z]{3,}) (ly)\\b", RegexOption.IGNORE_CASE)) { "${it.groupValues[1]}${it.groupValues[2]}" }

    // Common ff, fi, fl, ffi, ffl ligature dropouts frequently found in PDFs
    text = text.replace(Regex("\\bof fice(s|r|rs)?\\b", RegexOption.IGNORE_CASE)) { "office${it.groupValues[1]}" }
    text = text.replace(Regex("\\bof fer(s|ed|ing)?\\b", RegexOption.IGNORE_CASE)) { "offer${it.groupValues[1]}" }
    text = text.replace(Regex("\\bof ficial(s|ly)?\\b", RegexOption.IGNORE_CASE)) { "official${it.groupValues[1]}" }
    text = text.replace(Regex("\\bof fspring\\b", RegexOption.IGNORE_CASE), "offspring")
    text = text.replace(Regex("\\bof fense(s)?\\b", RegexOption.IGNORE_CASE)) { "offense${it.groupValues[1]}" }
    text = text.replace(Regex("\\bef fect(s|ive|ively)?\\b", RegexOption.IGNORE_CASE)) { "effect${it.groupValues[1]}" }
    text = text.replace(Regex("\\bef fort(s|less)?\\b", RegexOption.IGNORE_CASE)) { "effort${it.groupValues[1]}" }
    text = text.replace(Regex("\\baf ter(wards|noon|noons)?\\b", RegexOption.IGNORE_CASE)) { "after${it.groupValues[1]}" }
    text = text.replace(Regex("\\baf fair(s)?\\b", RegexOption.IGNORE_CASE)) { "affair${it.groupValues[1]}" }
    text = text.replace(Regex("\\baf ford(able|s|ed|ing)?\\b", RegexOption.IGNORE_CASE)) { "afford${it.groupValues[1]}" }
    text = text.replace(Regex("\\baf fect(s|ed|ing)?\\b", RegexOption.IGNORE_CASE)) { "affect${it.groupValues[1]}" }
    text = text.replace(Regex("\\bdif fer(ent|ently|ence|ences|s|ed|ing)?\\b", RegexOption.IGNORE_CASE)) { "differ${it.groupValues[1]}" }
    text = text.replace(Regex("\\bdif ficult(y|ies)?\\b", RegexOption.IGNORE_CASE)) { "difficult${it.groupValues[1]}" }
    text = text.replace(Regex("\\bsuf fer(s|ed|ing|ings)?\\b", RegexOption.IGNORE_CASE)) { "suffer${it.groupValues[1]}" }
    text = text.replace(Regex("\\btra ffic\\b", RegexOption.IGNORE_CASE), "traffic")
    text = text.replace(Regex("\\bstaf f(s)?\\b", RegexOption.IGNORE_CASE)) { "staff${it.groupValues[1]}" }
    text = text.replace(Regex("\\bclif f(s)?\\b", RegexOption.IGNORE_CASE)) { "cliff${it.groupValues[1]}" }
    text = text.replace(Regex("\\bstif f(ly|en|ness)?\\b", RegexOption.IGNORE_CASE)) { "stiff${it.groupValues[1]}" }
    text = text.replace(Regex("\\bcon flict(s|ed|ing)?\\b", RegexOption.IGNORE_CASE)) { "conflict${it.groupValues[1]}" }
    text = text.replace(Regex("\\bcon firm(s|ed|ing|ation)?\\b", RegexOption.IGNORE_CASE)) { "confirm${it.groupValues[1]}" }
    text = text.replace(Regex("\\bcon fident(ly|ce)?\\b", RegexOption.IGNORE_CASE)) { "confident${it.groupValues[1]}" }
    text = text.replace(Regex("\\bcon fuse(s|d|ing|ion)?\\b", RegexOption.IGNORE_CASE)) { "confuse${it.groupValues[1]}" }
    text = text.replace(Regex("\\bcon fession(s)?\\b", RegexOption.IGNORE_CASE)) { "confession${it.groupValues[1]}" }
    text = text.replace(Regex("\\bin fluence(s|d)?\\b", RegexOption.IGNORE_CASE)) { "influence${it.groupValues[1]}" }
    text = text.replace(Regex("\\bin form(s|ed|ing|ation)?\\b", RegexOption.IGNORE_CASE)) { "inform${it.groupValues[1]}" }
    text = text.replace(Regex("\\bre flect(s|ed|ing|ion|ions)?\\b", RegexOption.IGNORE_CASE)) { "reflect${it.groupValues[1]}" }
    text = text.replace(Regex("\\bpro fessor(s)?\\b", RegexOption.IGNORE_CASE)) { "professor${it.groupValues[1]}" }
    text = text.replace(Regex("\\bde fine(s|d)?\\b", RegexOption.IGNORE_CASE)) { "define${it.groupValues[1]}" }
    text = text.replace(Regex("\\bde finite(ly)?\\b", RegexOption.IGNORE_CASE)) { "definite${it.groupValues[1]}" }
    text = text.replace(Regex("\\bfi nd(s|ing)?\\b", RegexOption.IGNORE_CASE)) { "find${it.groupValues[1]}" }
    text = text.replace(Regex("\\bfi rst(ly)?\\b", RegexOption.IGNORE_CASE)) { "first${it.groupValues[1]}" }
    text = text.replace(Regex("\\bfi ve\\b", RegexOption.IGNORE_CASE), "five")
    text = text.replace(Regex("\\bfi re(s|d|ing)?\\b", RegexOption.IGNORE_CASE)) { "fire${it.groupValues[1]}" }
    text = text.replace(Regex("\\bfi nal(ly|s)?\\b", RegexOption.IGNORE_CASE)) { "final${it.groupValues[1]}" }
    text = text.replace(Regex("\\bfi gure(s|d)?\\b", RegexOption.IGNORE_CASE)) { "figure${it.groupValues[1]}" }
    text = text.replace(Regex("\\bfl ow(s|ed|ing)?\\b", RegexOption.IGNORE_CASE)) { "flow${it.groupValues[1]}" }
    text = text.replace(Regex("\\bfl y(ing)?\\b", RegexOption.IGNORE_CASE)) { "fly${it.groupValues[1]}" }
    text = text.replace(Regex("\\bfl ight(s)?\\b", RegexOption.IGNORE_CASE)) { "flight${it.groupValues[1]}" }
    text = text.replace(Regex("\\bfl ame(s)?\\b", RegexOption.IGNORE_CASE)) { "flame${it.groupValues[1]}" }
    text = text.replace(Regex("\\bfl ash(es|ed|ing)?\\b", RegexOption.IGNORE_CASE)) { "flash${it.groupValues[1]}" }
    text = text.replace(Regex("\\bfl oor(s)?\\b", RegexOption.IGNORE_CASE)) { "floor${it.groupValues[1]}" }

    // Clean dangling spaces before punctuation (e.g. "word ," -> "word,")
    text = text.replace(Regex("\\s+([,.!?;:…])")) { it.groupValues[1] }

    // Clean spaces inside quotation marks: “ word ” -> “word”
    text = text.replace(Regex("([“‘])\\s+"), "$1")
    text = text.replace(Regex("\\s+([”’])"), "$1")

    // Collapse multiple consecutive spaces
    text = text.replace(Regex("[ \\t]+"), " ")

    return text.trim()
  }
}
