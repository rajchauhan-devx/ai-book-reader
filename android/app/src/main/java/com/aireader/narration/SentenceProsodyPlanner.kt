package com.aireader.narration

import java.util.Locale

internal data class SentenceSpeechPlan(
  val primaryVoiceId: String,
  val blendVoiceId: String? = null,
  val blendWeight: Float = 0f,
  val expression: String = "natural",
  val speedFactor: Float = 1.0f,
  val gainMultiplier: Float = 1.0f,
  val leadPauseMs: Int = 0,
  val tailPauseMs: Int = 280,
)

internal enum class SpeakerGender { MALE, FEMALE, NEUTRAL }

/**
 * Pure on-device narrative prosody, pause timing, and optional multi-voice dialogue planner.
 *
 * Inspects sentence structure, literary punctuation, block transitions (paragraphs & headings),
 * and dialogue attributions to give Kokoro-82M human-like rhythm and expressive dynamics.
 */
internal object SentenceProsodyPlanner {

  private val WHISPER_CUES = Regex(
    "\\b(whispered|whispers|whisper|murmured|murmurs|breathed|hushed|muttered|softly|quietly|under his breath|under her breath|in a low voice)\\b",
    RegexOption.IGNORE_CASE
  )
  private val URGENT_CUES = Regex(
    "\\b(shouted|yelled|screamed|gasped|exclaimed|cried out|called for help)\\b",
    RegexOption.IGNORE_CASE
  )
  private val TENSION_CUES = Regex(
    """\b(held (?:his|her|their|my) breath|blood ran cold|in the dead silence|heart (?:pounded|hammered)|a chill ran down|the floorboards? creaked)\b""",
    RegexOption.IGNORE_CASE,
  )
  private val WARM_CUES = Regex(
    """\b(burst (?:out laughing|into laughter)|(?:beamed|laughed|cheered) with (?:joy|delight)|couldn['’]t (?:stop smiling|contain (?:her|his|their) excitement)|we did it[!])""",
    RegexOption.IGNORE_CASE,
  )

  private val SAD_CUES = Regex(
    """\b(?:sobbed|wept|through (?:his|her|their) tears|voice broke|choked back tears|said sadly|heart sank|tears rolled)\b""",
    RegexOption.IGNORE_CASE,
  )
  private enum class Delivery(val speed: Float, val gain: Float, val pauseMs: Int) {
    STEADY(1f, 1f, 0),
    SOMBER(0.93f, 0.91f, 95),
    HUSHED(0.92f, 0.84f, 65),
    SUSPENSE(0.95f, 0.94f, 115),
    LIVELY(1.045f, 1.045f, -30),
    URGENT(1.075f, 1.075f, -65),
  }

  private fun deliveryFor(text: String): Delivery = when {
    WHISPER_CUES.containsMatchIn(text) -> Delivery.HUSHED
    SAD_CUES.containsMatchIn(text) -> Delivery.SOMBER
    WARM_CUES.containsMatchIn(text) -> Delivery.LIVELY
    URGENT_CUES.containsMatchIn(text) -> Delivery.URGENT
    TENSION_CUES.containsMatchIn(text) -> Delivery.SUSPENSE
    containsQuotedDialogue(text) && '!' in text && text.length < 110 -> Delivery.URGENT
    else -> Delivery.STEADY
  }
  private val MALE_TAG_CUES = Regex(
    "(?:\\b(?:he|his|him|himself)\\s+(?:said|asked|replied|whispered|muttered|shouted|yelled|laughed|added|continued|called|sighed|cried|told|answered|noted|explained|thought)|\\b(?:said|asked|replied|whispered|muttered|shouted|cried|told|answered)\\s+(?:he|Mr\\.|Mister|Dr\\.|Doctor|Sir|Father|King|Prince|Uncle|Grandpa|Captain|Professor)(?=\\b)|\\bMr\\.|\\bSir\\b|\\bKing\\b)",
    RegexOption.IGNORE_CASE
  )
  private val FEMALE_TAG_CUES = Regex(
    "(?:\\b(?:she|her|hers|herself)\\s+(?:said|asked|replied|whispered|muttered|shouted|yelled|laughed|added|continued|called|sighed|cried|told|answered|noted|explained|thought)|\\b(?:said|asked|replied|whispered|muttered|shouted|cried|told|answered)\\s+(?:she|Mrs\\.|Missus|Ms\\.|Miss|Lady|Mother|Queen|Princess|Aunt|Grandma)(?=\\b)|\\bMrs\\.|\\bMiss\\b|\\bLady\\b|\\bQueen\\b)",
    RegexOption.IGNORE_CASE
  )

  private val MALE_NAMES = setOf(
    "john", "james", "robert", "michael", "william", "david", "richard", "joseph", "thomas", "charles",
    "christopher", "daniel", "matthew", "anthony", "mark", "paul", "steven", "andrew", "joshua", "kevin",
    "brian", "george", "edward", "ronald", "timothy", "jason", "jeffrey", "ryan", "jacob", "gary",
    "nicholas", "eric", "jonathan", "stephen", "larry", "justin", "scott", "brandon", "benjamin", "samuel",
    "frank", "gregory", "raymond", "alexander", "patrick", "jack", "dennis", "jerry", "tyler", "aaron",
    "henry", "peter", "harry", "ron", "draco", "percy", "leo", "luke", "arthur", "sherlock", "watson",
    "darcy", "frodo", "bilbo", "gandalf", "aragorn", "atticus", "jay", "nick", "tom", "adam"
  )

  private val FEMALE_NAMES = setOf(
    "mary", "patricia", "jennifer", "linda", "elizabeth", "barbara", "susan", "jessica", "sarah", "karen",
    "nancy", "lisa", "betty", "margaret", "sandra", "ashley", "kimberly", "emily", "donna", "michelle",
    "dorothy", "carol", "amanda", "melissa", "deborah", "stephanie", "rebecca", "sharon", "laura",
    "cynthia", "kathleen", "amy", "angela", "shirley", "anna", "rachel", "catherine", "grace", "alice",
    "claire", "victoria", "emma", "olivia", "sophia", "ava", "isabella", "mia", "charlotte", "amelia",
    "harper", "evelyn", "abigail", "annabeth", "piper", "hazel", "hermione", "ginny", "luna", "bella",
    "nicole", "jane", "eliza", "jo", "meg", "beth", "marilla", "anne", "katniss", "clara"
  )

  private val DIALOGUE_ATTR_NAME = Regex(
    "(?:\\b(?:said|asked|replied|whispered|muttered|shouted|yelled|laughed|added|continued|called|sighed|cried|answered)\\s+([A-Z][a-z]{2,18})|\\b([A-Z][a-z]{2,18})\\s+(?:said|asked|replied|whispered|muttered|shouted|yelled|laughed|added|continued|called|sighed|cried|answered))\\b"
  )

  private val MALE_VOICE_IDS = setOf("am_michael", "am_adam", "bm_george")
  private val QUOTED_REGEX = Regex("[“\"][^”\"]+[”\"]|^[“\"]")

  fun planSentence(
    text: String,
    baseVoiceId: String,
    baseExpression: String,
    multiVoiceEnabled: Boolean = false,
    prevText: String? = null,
    nextText: String? = null,
    sameBlockAsNext: Boolean = true,
    sameBlockAsPrev: Boolean = true,
    blockKind: String = "paragraph",
    explicitEmotionOverride: String? = null,
  ): SentenceSpeechPlan {
    val trimmed = text.trim()
    val effectiveExpression = (explicitEmotionOverride?.takeIf { it.isNotBlank() } ?: baseExpression).lowercase(Locale.ROOT)

    val isHeading = blockKind == "heading"
    val isQuoted = containsQuotedDialogue(trimmed)
    val nextIsQuoted = nextText != null && containsQuotedDialogue(nextText.trim())
    val ending = trimmed.trimEnd('”', '"', '’', '\'', '»', ')').trimEnd()
    val endsWithDash = ending.endsWith("—")
    val endsWithEllipsis = ending.endsWith("…") || ending.endsWith("...")
    val isQuestion = ending.endsWith("?")
    val isExclamation = ending.endsWith("!")
    val current = deliveryFor(trimmed)
    // Let a strong beat settle over the next line. Never carry it across a paragraph
    // or assign the preceding speaker's emotion to a new line of dialogue.
    val carry = current == Delivery.STEADY && !isQuoted && sameBlockAsPrev && !isHeading
    val delivery = if (carry && prevText != null) deliveryFor(prevText) else current
    val intensity = when (effectiveExpression) {
      "calm" -> 0.4f
      "expressive" -> 1.20f
      else -> 1f
    } * if (isHeading) 0f else if (carry) 0.35f else 1f

    // 1. Calibrate base cadence and pause durations
    val exprBaseSpeed = when (effectiveExpression) {
      "calm" -> 0.94f
      "expressive" -> 1.01f
      else -> 1.0f
    }
    val exprPauseOffset = when (effectiveExpression) {
      "calm" -> 95
      "expressive" -> -15
      else -> 0
    }

    var prosodySpeed = exprBaseSpeed * (1f + (delivery.speed - 1f) * intensity)
    var gainMultiplier = 1f + (delivery.gain - 1f) * intensity

    if (isHeading) {
      prosodySpeed *= 0.93f
      gainMultiplier = 1.02f
    } else if (endsWithEllipsis) {
      prosodySpeed *= 0.97f
    } else if (isQuestion && effectiveExpression == "expressive") {
      prosodySpeed *= 1.02f
    }

    // 2. Context-aware breath pauses between sentences / paragraphs / headings
    val leadPauseMs = if (isHeading && !sameBlockAsPrev) 280 else 0
    val tailPauseMs = when {
      isHeading -> 640
      endsWithDash && nextIsQuoted -> 145
      endsWithEllipsis -> if (sameBlockAsNext) 445 else 550
      isQuoted && nextIsQuoted -> if (sameBlockAsNext) 190 else 245
      !sameBlockAsNext -> 540
      endsWithDash -> 205
      isQuestion -> 315
      isExclamation -> 225
      !isQuoted && nextIsQuoted && deliveryFor(nextText) == Delivery.URGENT -> 365
      isQuoted || nextIsQuoted -> 240
      nextText != null && nextText.trimStart().startsWith("And ", ignoreCase = true) -> 160
      trimmed.length <= 28 -> 185
      trimmed.length >= 160 -> 310
      else -> 245
    }.let { (it + exprPauseOffset + (delivery.pauseMs * intensity).toInt()).coerceIn(120, 820) }

    // 3. Optional Multi-Voice Dialogue Casting
    var resolvedVoiceId = baseVoiceId
    if (multiVoiceEnabled && !isHeading && isQuoted) {
      val speakerGender = inferSpeakerGender(trimmed, prevText, nextText)
      val named = attributedName(trimmed)
        ?: nextText?.takeIf { sameBlockAsNext && !containsQuotedDialogue(it) }?.let(::attributedName)
        ?: prevText?.takeIf { sameBlockAsPrev && !containsQuotedDialogue(it) }?.let(::attributedName)
      resolvedVoiceId = if (named != null) castName(baseVoiceId, named)
        else selectCastVoice(baseVoiceId, speakerGender)
    }

    return SentenceSpeechPlan(
      primaryVoiceId = resolvedVoiceId,
      expression = effectiveExpression,
      speedFactor = prosodySpeed.coerceIn(0.84f, 1.12f),
      gainMultiplier = gainMultiplier,
      leadPauseMs = leadPauseMs,
      tailPauseMs = tailPauseMs,
    )
  }

  private fun containsQuotedDialogue(text: String): Boolean {
    return text.contains('“') || text.contains('”') || text.contains('‘') ||
      (text.startsWith("'") && text.indexOf('\'', 1) > 1) || QUOTED_REGEX.containsMatchIn(text)
  }

  fun isMaleVoice(voiceId: String): Boolean {
    return voiceId.startsWith("am_") || voiceId.startsWith("bm_") || voiceId in MALE_VOICE_IDS
  }

  internal fun inferSpeakerGender(
    sentence: String,
    prevText: String?,
    nextText: String?,
  ): SpeakerGender {
    // Prefer tags directly inside the sentence, then adjacent sentence attribution
    val primary = detectGenderInText(sentence)
    if (primary != SpeakerGender.NEUTRAL) return primary

    // Only check trailing sentence tag if sentence is pure quote (e.g. `"Hello."` + `He smiled.`)
    if (nextText != null && !containsQuotedDialogue(nextText)) {
      val fromNext = detectGenderInText(nextText)
      if (fromNext != SpeakerGender.NEUTRAL) return fromNext
    }
    if (prevText != null && !containsQuotedDialogue(prevText)) {
      val fromPrev = detectGenderInText(prevText)
      if (fromPrev != SpeakerGender.NEUTRAL) return fromPrev
    }
    return SpeakerGender.NEUTRAL
  }

  // A name always selects the same available voice, including after seeking,
  // pre-generating a chapter or reopening the book. No dependence on playback order.
  private fun attributedName(text: String): String? {
    val m = DIALOGUE_ATTR_NAME.findAll(text).lastOrNull() ?: return null
    return m.groupValues[1].ifEmpty { m.groupValues[2] }.lowercase(Locale.ROOT)
      .takeUnless { it in setOf("she", "they", "you", "the", "his", "her", "who", "and", "then") }
  }

  private fun castName(narrator: String, name: String): String {
    val british = narrator.startsWith("b")
    val cast = when {
      name in FEMALE_NAMES -> if (british) listOf("bf_emma") else listOf("af_bella", "af_sarah", "af_sky", "af_nicole")
      name in MALE_NAMES -> if (british) listOf("bm_george") else listOf("am_adam", "am_michael")
      // Unknown names keep the narrator instead of guessing from capitalisation.
      else -> return narrator
    }
    val voices = cast.filterNot { it == narrator }.ifEmpty { cast }
    return voices[Math.floorMod(name.hashCode(), voices.size)]
  }

  private fun detectGenderInText(text: String): SpeakerGender {
    val name = attributedName(text)
    if (name != null) {
      if (name in FEMALE_NAMES) return SpeakerGender.FEMALE
      if (name in MALE_NAMES) return SpeakerGender.MALE
    }
    // Check explicit pronoun / honorific dialogue tags first
    val hasMaleTag = MALE_TAG_CUES.containsMatchIn(text)
    val hasFemaleTag = FEMALE_TAG_CUES.containsMatchIn(text)
    if (hasMaleTag && !hasFemaleTag) return SpeakerGender.MALE
    if (hasFemaleTag && !hasMaleTag) return SpeakerGender.FEMALE

    return SpeakerGender.NEUTRAL
  }

  internal fun selectCastVoice(baseVoiceId: String, speakerGender: SpeakerGender): String {
    val isBritishBase = baseVoiceId.startsWith("bf_") || baseVoiceId.startsWith("bm_")
    return when (speakerGender) {
      SpeakerGender.MALE -> {
        if (isMaleVoice(baseVoiceId)) baseVoiceId
        else if (isBritishBase) "bm_george"
        else "am_michael"
      }
      SpeakerGender.FEMALE -> {
        if (!isMaleVoice(baseVoiceId)) {
          // Give quoted female speaker subtle differentiation from narrator if narrator is Heart
          if (baseVoiceId == "af_heart") "af_bella" else baseVoiceId
        } else {
          if (isBritishBase) "bf_emma" else "af_bella"
        }
      }
      SpeakerGender.NEUTRAL -> baseVoiceId
    }
  }
}
