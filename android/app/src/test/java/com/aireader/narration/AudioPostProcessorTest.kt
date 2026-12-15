package com.aireader.narration

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.sin
import kotlin.math.sqrt

class AudioPostProcessorTest {

  private fun sineWave(sampleRate: Int, durationMs: Int, amplitude: Float): FloatArray {
    val n = sampleRate * durationMs / 1000
    return FloatArray(n) { i ->
      (amplitude * sin(2.0 * PI * 440.0 * i / sampleRate)).toFloat()
    }
  }

  @Test
  fun trimsExcessLeadingAndTrailingSilenceWhileKeepingNaturalTails() {
    val rate = 24_000
    val leadSilence = FloatArray(rate / 2) // 500ms silence
    val speech = sineWave(rate, 200, 0.4f) // 200ms speech
    val tailSilence = FloatArray(rate / 2) // 500ms silence
    val combined = leadSilence + speech + tailSilence

    val trimmed = AudioPostProcessor.trimSilence(combined, sampleRate = rate, keepLeadMs = 20, keepTailMs = 25)
    // Original was 1200ms (28800 samples); trimmed should be ~245ms (~5880 samples)
    assertTrue("Expected much shorter array, got ${trimmed.size}", trimmed.size < 7000)
    assertTrue("Expected speech preserved, got ${trimmed.size}", trimmed.size >= speech.size)
  }

  @Test
  fun appliesEdgeFadesToPreventBoundaryClicks() {
    val samples = FloatArray(2400) { 0.8f }
    AudioPostProcessor.applyEdgeFades(samples, sampleRate = 24_000, fadeInMs = 5, fadeOutMs = 10)
    assertEquals(0f, samples.first(), 0.001f)
    assertEquals(0f, samples.last(), 0.001f)
    assertTrue("Mid speech stays loud", samples[1200] > 0.79f)
  }

  @Test
  fun normalizesQuietSpeechAndRespectedWhisperGainMultiplier() {
    val quiet = sineWave(24_000, 300, 0.04f)
    val normalOut = AudioPostProcessor.normalizeActiveLoudness(quiet, targetRms = 0.145f, gainMultiplier = 1.0f)
    val whisperOut = AudioPostProcessor.normalizeActiveLoudness(quiet, targetRms = 0.145f, gainMultiplier = 0.75f)

    fun rms(arr: FloatArray) = sqrt(arr.sumOf { (it * it).toDouble() } / arr.size).toFloat()
    assertTrue("Quiet audio boosted", rms(normalOut) > rms(quiet))
    assertTrue("Whisper output quieter than normal", rms(whisperOut) < rms(normalOut))
    assertTrue("No harsh clipping", normalOut.all { abs(it) <= 0.98f })
  }

  @Test
  fun fullProcessAddsCalibratedTailSilenceAndSmoothEnds() {
    val raw = FloatArray(12000) + sineWave(24_000, 250, 0.25f) + FloatArray(12000)
    val processed = AudioPostProcessor.process(
      rawSamples = raw,
      sampleRate = 24_000,
      leadPauseMs = 0,
      tailPauseMs = 500,
      gainMultiplier = 1.0f,
    )
    // At least 500ms of tail samples + 250ms speech
    assertTrue(processed.size >= 24_000 * 750 / 1000)
    assertEquals(0f, processed.last(), 0.0001f)
  }
}
