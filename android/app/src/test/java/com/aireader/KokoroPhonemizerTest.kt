package com.aireader

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class KokoroPhonemizerTest {

  @Test(timeout = 2000)
  fun readsThroughBookOrnamentsAndSingleQuotedDialogue() {
    assertEquals(KokoroPhonemizer.phonemize("One two."), KokoroPhonemizer.phonemize("One ✦ two."))
    assertEquals(KokoroPhonemizer.phonemize("“Don't go!”"), KokoroPhonemizer.phonemize("‘Don’t go!’"))
  }

  @Test
  fun preservesEllipsisInsteadOfThreeSeparatePeriods() {
    val out = KokoroPhonemizer.phonemize("Wait... what happened?")
    assertTrue("Expected '…' pause token in: $out", out.contains("…"))
    assertFalse("Should not emit dotted '. . .' in: $out", out.contains(". . ."))
  }

  @Test
  fun appliesNaturalEnglishWeakFormsForTheAndA() {
    val beforeConsonant = KokoroPhonemizer.phonemize("the book on a table")
    assertTrue("Expected unstressed 'ðə' before consonant in: $beforeConsonant", beforeConsonant.startsWith("ðə "))
    assertTrue("Expected unstressed 'ə' for 'a' in: $beforeConsonant", beforeConsonant.contains(" ə "))

    val beforeVowel = KokoroPhonemizer.phonemize("the apple fell")
    assertTrue("Expected 'ði' before vowel word in: $beforeVowel", beforeVowel.startsWith("ði "))
  }

  @Test
  fun disambiguatesCommonHeteronymsByContext() {
    val pastRead = KokoroPhonemizer.phonemize("He had read it.")
    val presentRead = KokoroPhonemizer.phonemize("He likes to read it.")
    assertTrue("Expected past /red/ in: $pastRead", pastRead.contains("ɹˈɛd"))
    assertTrue("Expected present /reed/ in: $presentRead", presentRead.contains("ɹˈid"))

    val verbClose = KokoroPhonemizer.phonemize("Please close the door.")
    assertTrue("Expected verb /kloze/ in: $verbClose", verbClose.contains("klˈOz"))
  }

  @Test
  fun spellsOutKnownAllCapsAcronymsCleanly() {
    val out = KokoroPhonemizer.phonemize("The FBI arrived.")
    assertTrue("Expected spelled letters 'ɛf bˈi ˈI' in: $out", out.contains("ˈɛf bˈi ˈI"))
  }

  @Test
  fun expandedContractionsAndPhonicsFallbackProduceValidIpa() {
    val out = KokoroPhonemizer.phonemize("She'd think they're knighted, shouldn't they?")
    assertTrue(out.contains("ʃˈid"))
    assertTrue(out.contains("ðˈɛɹ"))
    assertTrue(out.contains("ʃˈʊdənt"))

    // Verify silent 'kn' & magic-e phonics fallback
    val knight = KokoroPhonemizer.ruleBasedPhonics("knite")
    assertFalse("Initial silent k skipped", knight.contains("k"))
    assertTrue("Magic-e produces long I", knight.contains("I"))
    assertEquals("ˈnIt", knight)
  }
}
