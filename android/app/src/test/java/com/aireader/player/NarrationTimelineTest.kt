package com.aireader.player

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test

class NarrationTimelineTest {

  @Test
  fun computesOffsetsAndSkipsZeroDurationSegments() {
    val durations = longArrayOf(0L, 4_000L, 8_000L, 0L, 6_000L)
    val (offsets, total) = NarrationPlaybackService.computeSegmentOffsets(durations)

    assertArrayEquals(longArrayOf(0L, 0L, 4_000L, 12_000L, 12_000L), offsets)
    assertEquals(18_000L, total)

    // Skipping +10s from 1s into segment 1 (chapter pos 1s -> 11s) lands 7s into segment 2
    val fwd = NarrationPlaybackService.mapTimeToSegment(durations, offsets, 11_000L, fallbackIndex = 1)
    assertEquals(2 to 7_000L, fwd)

    // Skipping -10s from 3s into segment 4 (chapter pos 15s -> 5s) lands 1s into segment 2
    val back = NarrationPlaybackService.mapTimeToSegment(durations, offsets, 5_000L, fallbackIndex = 1)
    assertEquals(2 to 1_000L, back)

    // Seeking past end clamps near end of last speakable segment
    val pastEnd = NarrationPlaybackService.mapTimeToSegment(durations, offsets, 25_000L, fallbackIndex = 1)
    assertEquals(4 to 5_750L, pastEnd)
  }

  @Test
  fun estimatesZeroDurationForDecorativeText() {
    assertEquals(0L, NarrationPlaybackService.estimateSentenceDurationMs("***"))
    assertEquals(0L, NarrationPlaybackService.estimateSentenceDurationMs("   "))
    val spoken = NarrationPlaybackService.estimateSentenceDurationMs("A gentle breeze swept across the quiet valley.")
    assertEquals(true, spoken >= 1_200L)
  }

  @Test
  fun resolveChapterDurationNeverFallsBackToSingleSentenceOnMultiSentenceChapter() {
    assertEquals(
      0L,
      NarrationPlaybackService.resolveChapterDurationMs(
        chapterDurationMs = 0L,
        totalSentencesInChapter = 42,
        activeSegmentDurationMs = 3_200L,
      ),
    )
    assertEquals(
      210_000L,
      NarrationPlaybackService.resolveChapterDurationMs(
        chapterDurationMs = 210_000L,
        totalSentencesInChapter = 42,
        activeSegmentDurationMs = 3_200L,
      ),
    )
    assertEquals(
      3_200L,
      NarrationPlaybackService.resolveChapterDurationMs(
        chapterDurationMs = 0L,
        totalSentencesInChapter = 1,
        activeSegmentDurationMs = 3_200L,
      ),
    )
  }

  @Test
  fun computesSpeedFlushSeekTargetOnlyInsideSafeBounds() {
    assertEquals(1_250L, NarrationPlaybackService.computeSpeedFlushSeekTargetMs(1_250L, 4_000L))
    assertEquals(null, NarrationPlaybackService.computeSpeedFlushSeekTargetMs(3_900L, 4_000L))
    assertEquals(null, NarrationPlaybackService.computeSpeedFlushSeekTargetMs(-1L, 4_000L))
    assertEquals(null, NarrationPlaybackService.computeSpeedFlushSeekTargetMs(100L, 200L))
  }
}
