package com.aireader.narration

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.min
import kotlin.math.sqrt
import kotlin.math.tanh

/**
 * Pure Kotlin DSP pipeline for studio-grade audiobook audio segments (24 kHz mono float).
 *
 * Addresses key acoustic artifacts from raw neural TTS output:
 * 1. Trims excessive leading/trailing neural model silence (keeping short natural acoustic tails)
 * 2. Applies smooth raised-cosine fade-in / fade-out ramps to prevent boundary pops/clicks
 * 3. Levels loudness across short exclamations, narration, and long paragraphs via active-speech RMS
 * 4. Soft-limits peaks to prevent clipping and preserves deliberate quiet dynamics (e.g. whispers)
 * 5. Injects calibrated natural breath room for commas, headings, dialogue, and paragraph breaks
 */
internal object AudioPostProcessor {
  const val SAMPLE_RATE = 24_000

  fun process(
    rawSamples: FloatArray,
    sampleRate: Int = SAMPLE_RATE,
    leadPauseMs: Int = 0,
    tailPauseMs: Int = 260,
    gainMultiplier: Float = 1.0f,
    targetRms: Float = 0.145f,
  ): FloatArray {
    if (rawSamples.isEmpty()) return FloatArray(0)

    val trimmed = trimSilence(rawSamples, sampleRate)
    if (trimmed.isEmpty()) return FloatArray(0)

    val leveled = normalizeActiveLoudness(trimmed, targetRms, gainMultiplier)
    applyEdgeFades(leveled, sampleRate, fadeInMs = 6, fadeOutMs = 10)
    return padWithBreath(leveled, sampleRate, leadPauseMs, tailPauseMs)
  }

  /**
   * Trims dead silence emitted by the neural model before speech onset and after trailing decay,
   * preserving a tiny organic envelope margin so plosives and trailing sibilants stay crisp.
   */
  fun trimSilence(
    samples: FloatArray,
    sampleRate: Int = SAMPLE_RATE,
    keepLeadMs: Int = 18,
    keepTailMs: Int = 24,
    threshold: Float = 0.0045f,
  ): FloatArray {
    if (samples.isEmpty()) return FloatArray(0)

    // Smooth energy detection with a small ~5ms window to avoid mistaking a tiny isolated sample for onset
    val win = (sampleRate * 5 / 1000).coerceAtLeast(1)
    var firstSpeech = -1
    for (i in samples.indices) {
      if (abs(samples[i]) >= threshold) {
        firstSpeech = i
        break
      }
    }
    if (firstSpeech < 0) return samples.copyOf()

    var lastSpeech = samples.lastIndex
    for (i in samples.lastIndex downTo firstSpeech) {
      if (abs(samples[i]) >= threshold) {
        lastSpeech = i
        break
      }
    }

    val leadSamples = (sampleRate * keepLeadMs / 1000).coerceAtLeast(win)
    val tailSamples = (sampleRate * keepTailMs / 1000).coerceAtLeast(win)

    val start = (firstSpeech - leadSamples).coerceAtLeast(0)
    val end = (lastSpeech + tailSamples).coerceAtMost(samples.lastIndex)
    if (start > end) return samples.copyOf()

    return samples.copyOfRange(start, end + 1)
  }

  /**
   * Applies half-raised-cosine fade-in & fade-out ramps at boundaries to eliminate digital clicks.
   */
  fun applyEdgeFades(
    samples: FloatArray,
    sampleRate: Int = SAMPLE_RATE,
    fadeInMs: Int = 6,
    fadeOutMs: Int = 10,
  ) {
    if (samples.isEmpty()) return
    val n = samples.size
    val fadeInCount = min(n / 3, (sampleRate * fadeInMs / 1000).coerceAtLeast(1))
    val fadeOutCount = min(n / 3, (sampleRate * fadeOutMs / 1000).coerceAtLeast(1))

    for (i in 0 until fadeInCount) {
      val factor = (0.5 * (1.0 - cos(PI * i / fadeInCount))).toFloat()
      samples[i] *= factor
    }
    for (i in 0 until fadeOutCount) {
      val idx = n - 1 - i
      val factor = (0.5 * (1.0 - cos(PI * i / fadeOutCount))).toFloat()
      samples[idx] *= factor
    }
  }

  /**
   * Levels active-speech RMS loudness (ignoring intra-sentence pauses) and applies soft limiting.
   */
  fun normalizeActiveLoudness(
    samples: FloatArray,
    targetRms: Float = 0.145f,
    gainMultiplier: Float = 1.0f,
    activeThreshold: Float = 0.008f,
  ): FloatArray {
    if (samples.isEmpty()) return samples

    var sumSq = 0.0
    var activeCount = 0
    for (s in samples) {
      val a = abs(s)
      if (a >= activeThreshold) {
        sumSq += s.toDouble() * s.toDouble()
        activeCount++
      }
    }

    val result = samples.copyOf()
    if (activeCount < 64) {
      if (gainMultiplier != 1.0f) {
        for (i in result.indices) {
          result[i] = softClip(result[i] * gainMultiplier)
        }
      }
      return result
    }

    val rms = sqrt(sumSq / activeCount).toFloat()
    // Bound normalization gain against targetRms first, then apply intentional expression attenuation/boost
    val baseGain = (if (rms > 1e-4f) targetRms / rms else 1.0f).coerceIn(0.60f, 1.85f)
    val gain = baseGain * gainMultiplier.coerceIn(0.65f, 1.25f)

    for (i in result.indices) {
      result[i] = softClip(result[i] * gain)
    }
    return result
  }

  /**
   * Soft-knee limiter above 0.85 so peaks never harshly clip 16-bit PCM.
   */
  private fun softClip(sample: Float): Float {
    val threshold = 0.85f
    val a = abs(sample)
    if (a <= threshold) return sample
    val sign = if (sample >= 0f) 1f else -1f
    val excess = (a - threshold) / (1f - threshold)
    val shaped = threshold + (1f - threshold) * tanh(excess.toDouble()).toFloat() * 0.96f
    return sign * shaped.coerceAtMost(0.98f)
  }

  /**
   * Adds precise calibrated silence before/after the speech clip so consecutive sentences,
   * rapid dialogue, dramatic dashes, and paragraph breaks have natural human timing.
   */
  fun padWithBreath(
    samples: FloatArray,
    sampleRate: Int = SAMPLE_RATE,
    leadPauseMs: Int = 0,
    tailPauseMs: Int = 260,
  ): FloatArray {
    val leadCount = if (leadPauseMs > 0) (sampleRate * leadPauseMs / 1000).coerceIn(0, sampleRate * 2) else 0
    val tailCount = if (tailPauseMs > 0) (sampleRate * tailPauseMs / 1000).coerceIn(0, sampleRate * 3) else 0
    if (leadCount == 0 && tailCount == 0) return samples

    val padded = FloatArray(leadCount + samples.size + tailCount)
    samples.copyInto(padded, destinationOffset = leadCount)
    return padded
  }
}
