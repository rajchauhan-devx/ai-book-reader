package com.aireader

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class PerformanceModeTest {
  @Test
  fun `parses battery balanced quality and legacy speed aliases accurately`() {
    assertEquals(PerformanceMode.BATTERY, PerformanceMode.from("battery"))
    assertEquals(PerformanceMode.BATTERY, PerformanceMode.from("BATTERY"))
    assertEquals(PerformanceMode.BALANCED, PerformanceMode.from("balanced"))
    assertEquals(PerformanceMode.QUALITY, PerformanceMode.from("quality"))
    assertEquals(PerformanceMode.QUALITY, PerformanceMode.from("speed"))
    assertEquals(PerformanceMode.BALANCED, PerformanceMode.from("unknown"))
  }

  @Test
  fun `scales page buffer sizes cleanly across performance modes`() {
    val batteryPage = NarrationEngineModule.pageSizeForMode(PerformanceMode.BATTERY)
    val balancedPage = NarrationEngineModule.pageSizeForMode(PerformanceMode.BALANCED)
    val qualityPage = NarrationEngineModule.pageSizeForMode(PerformanceMode.QUALITY)

    assertTrue(batteryPage < balancedPage)
    assertTrue(balancedPage < qualityPage)
  }

  @Test
  fun `allocates bounded thread counts per performance mode`() {
    val batteryThreads = NarrationEngineModule.threadsForMode(PerformanceMode.BATTERY)
    val balancedThreads = NarrationEngineModule.threadsForMode(PerformanceMode.BALANCED)
    val qualityThreads = NarrationEngineModule.threadsForMode(PerformanceMode.QUALITY)

    assertTrue(batteryThreads in 1..2)
    assertTrue(balancedThreads in 1..3)
    assertTrue(qualityThreads in 1..4)
    assertTrue(batteryThreads <= balancedThreads)
    assertTrue(balancedThreads <= qualityThreads)
  }
}
