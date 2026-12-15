package com.aireader

import com.aireader.narration.SentenceProsodyPlanner
import com.aireader.narration.TextNormalizer
import org.junit.Assert.*
import org.junit.Test

class NarrationQualityTest {
  @Test fun longSentencesRetainTheirEndings() {
    val t = KokoroTokenizer()
    val start = "When the rain reached the valley and the water swept through the fields, ".repeat(14)
    val a = t.encodeChunks(start + "turn left.")
    val b = t.encodeChunks(start + "turn right.")
    assertTrue(a.size > 1 && a.all { it.size in 3..512 && it.first() == 0L && it.last() == 0L })
    assertFalse(a.last().contentEquals(b.last()))
    assertTrue(a.first().contentEquals(b.first()))
    assertTrue(t.encodeChunks("Stay here.").size == 1)
  }

  @Test fun namesKeepTheSameVoiceInBothWordOrders() {
    fun voice(text: String) = SentenceProsodyPlanner.planSentence(
      TextNormalizer.normalizeForKokoro(text), "af_heart", "natural", true
    ).primaryVoiceId
    assertEquals(voice("\"Wait,\" said Alice."), voice("\"Wait,\" Alice said."))
    assertNotEquals(voice("“Wait,” said Alice."), voice("“Wait,” said John."))
    assertEquals(voice("“Hello,” said John."), voice("“Hello,” John said."))
  }

  @Test fun dictionaryUsesWholeNamesAndNeverRecurses() {
    val rules = "Jo = Joe\nJoe = Joel\nJo Smith = Jane"
    assertEquals("Joe, Joel, Jane and Jordan.", SpeechOptions.pronounce("Jo, Joe, Jo Smith and Jordan.", rules))
    assertEquals("No change", SpeechOptions.pronounce("No change", ""))
  }

  @Test fun britishVariantsAreLocalToTheVoice() {
    val us = KokoroPhonemizer.phonemize("past the glass")
    val uk = KokoroPhonemizer.phonemize("past the glass", british = true)
    assertTrue(uk.contains("ɑː"))
    assertNotEquals(us, uk)
    assertEquals(us, KokoroPhonemizer.phonemize("past the glass"))
  }

  @Test fun sadnessSoftensAndSlowsTheLine() {
    fun delivery(text: String) = SentenceProsodyPlanner.planSentence(text, "af_heart", "natural")
    val sad = delivery("Her voice broke.")
    val normal = delivery("She came home.")
    assertTrue(sad.gainMultiplier < normal.gainMultiplier && sad.speedFactor < normal.speedFactor)
  }
}
