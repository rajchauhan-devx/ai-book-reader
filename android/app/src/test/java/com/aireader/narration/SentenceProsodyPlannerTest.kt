package com.aireader.narration

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class SentenceProsodyPlannerTest {

  private fun natural(text: String, previous: String? = null, sameParagraph: Boolean = true) =
    SentenceProsodyPlanner.planSentence(text, "am_michael", "natural", prevText = previous, sameBlockAsPrev = sameParagraph)

  @Test
  fun letsSuspenseFadeOverOneNarrativeBeat() {
    val cue = "She held her breath."
    val neutral = natural("The handle turned.")
    val following = natural("The handle turned.", cue)
    val tense = natural(cue)
    assertTrue(tense.speedFactor < following.speedFactor && following.speedFactor < neutral.speedFactor)
    assertTrue(tense.tailPauseMs > following.tailPauseMs && following.tailPauseMs > neutral.tailPauseMs)
    assertEquals(neutral, natural("The handle turned.", cue, sameParagraph = false))
    assertEquals(natural("“Hello.”"), natural("“Hello.”", cue))
  }

  @Test
  fun distinguishesSpokenUrgencyFromOrdinaryWordsAndJoy() {
    val neutral = natural("Each train makes one run per day.")
    val urgent = natural("‘Run!’")
    val happy = natural("“We did it!”")
    val quiet = natural("“Wait,” she whispered.")
    assertEquals(1f, neutral.speedFactor, 0f)
    assertTrue(urgent.speedFactor > happy.speedFactor && happy.speedFactor > neutral.speedFactor)
    assertTrue(quiet.gainMultiplier < neutral.gainMultiplier)
    assertEquals(neutral.primaryVoiceId, quiet.primaryVoiceId)
    assertEquals(null, quiet.blendVoiceId)
  }

  @Test
  fun interruptionsHandOffFasterThanTrailingThoughts() {
    fun pause(line: String) = SentenceProsodyPlanner.planSentence(
      line, "af_heart", "natural", nextText = "‘Wait.’", sameBlockAsNext = false,
    ).tailPauseMs
    assertTrue(pause("‘I thought—’") < pause("‘I thought…’"))
  }

  @Test
  fun slowsSlightlyAndQuietensWhispers() {
    val normal = SentenceProsodyPlanner.planSentence(
      text = "He walked across the room.",
      baseVoiceId = "af_heart",
      baseExpression = "natural",
    )
    val whisper = SentenceProsodyPlanner.planSentence(
      text = "“Don’t make a sound,” she whispered softly.",
      baseVoiceId = "af_heart",
      baseExpression = "expressive",
    )

    assertTrue("Whisper speed slower", whisper.speedFactor < normal.speedFactor)
    assertTrue("Whisper gain softer", whisper.gainMultiplier < normal.gainMultiplier)
  }

  @Test
  fun addsLongerPauseOnParagraphAndHeadingTransitions() {
    val midParagraph = SentenceProsodyPlanner.planSentence(
      text = "First sentence.",
      baseVoiceId = "af_heart",
      baseExpression = "natural",
      sameBlockAsNext = true,
      blockKind = "paragraph",
    )
    val endOfParagraph = SentenceProsodyPlanner.planSentence(
      text = "End of paragraph.",
      baseVoiceId = "af_heart",
      baseExpression = "natural",
      sameBlockAsNext = false,
      blockKind = "paragraph",
    )
    val heading = SentenceProsodyPlanner.planSentence(
      text = "Chapter One: The Journey",
      baseVoiceId = "af_heart",
      baseExpression = "natural",
      sameBlockAsNext = false,
      sameBlockAsPrev = false,
      blockKind = "heading",
    )

    assertTrue(endOfParagraph.tailPauseMs > midParagraph.tailPauseMs)
    assertTrue(heading.tailPauseMs > endOfParagraph.tailPauseMs)
    assertTrue(heading.leadPauseMs > 0)
  }

  @Test
  fun castsOppositeGenderDialogueWhenMultiVoiceEnabled() {
    val narratorMaleTurn = SentenceProsodyPlanner.planSentence(
      text = "“We leave at dawn,” he said firmly.",
      baseVoiceId = "af_heart",
      baseExpression = "natural",
      multiVoiceEnabled = true,
    )
    assertEquals("am_michael", narratorMaleTurn.primaryVoiceId)

    val narratorNamedMaleTurn = SentenceProsodyPlanner.planSentence(
      text = "“Look over there!” shouted Jason.",
      baseVoiceId = "af_heart",
      baseExpression = "expressive",
      multiVoiceEnabled = true,
    )
    assertEquals("am_michael", narratorNamedMaleTurn.primaryVoiceId)

    val singleNarratorTurn = SentenceProsodyPlanner.planSentence(
      text = "“We leave at dawn,” he said firmly.",
      baseVoiceId = "af_heart",
      baseExpression = "natural",
      multiVoiceEnabled = false,
    )
    assertEquals("af_heart", singleNarratorTurn.primaryVoiceId)
  }

  @Test
  fun respectsCalmExpressionWithLongerPausesAndRelaxedPace() {
    val calm = SentenceProsodyPlanner.planSentence(
      text = "The forest grew still.",
      baseVoiceId = "af_heart",
      baseExpression = "calm",
    )
    val expressive = SentenceProsodyPlanner.planSentence(
      text = "The forest grew still!",
      baseVoiceId = "af_heart",
      baseExpression = "expressive",
    )

    assertTrue(calm.speedFactor < expressive.speedFactor)
    assertTrue(calm.tailPauseMs > expressive.tailPauseMs)
  }
}
