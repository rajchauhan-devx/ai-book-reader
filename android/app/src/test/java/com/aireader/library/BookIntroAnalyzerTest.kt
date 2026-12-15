package com.aireader.library

import org.junit.Assert.*
import org.junit.Test

class BookIntroAnalyzerTest {

  private fun book(id: String = "b1", title: String = "Deep Focus", format: String = "epub"): BookEntity =
    BookEntity().apply {
      this.id = id
      this.title = title
      this.author = "Cal Author"
      this.format = format
    }

  private fun chapter(id: String, ordinal: Int, title: String): ChapterEntity =
    ChapterEntity().apply {
      this.id = id
      this.bookId = "b1"
      this.ordinal = ordinal
      this.title = title
    }

  private fun makeContent(vararg paragraphs: Pair<String, List<String>>): Pair<List<ContentBlockEntity>, List<SentenceEntity>> {
    val blocks = mutableListOf<ContentBlockEntity>()
    val sentences = mutableListOf<SentenceEntity>()
    paragraphs.forEachIndexed { bIdx, (bText, sTexts) ->
      val blockId = "blk-$bIdx-${bText.hashCode()}"
      blocks.add(
        ContentBlockEntity().apply {
          id = blockId
          ordinal = bIdx
          text = bText
          kind = "paragraph"
        }
      )
      sTexts.forEachIndexed { sIdx, sText ->
        sentences.add(
          SentenceEntity().apply {
            id = "sent-$bIdx-$sIdx-${sText.hashCode()}"
            this.blockId = blockId
            ordinal = sIdx
            text = sText
            normalizedText = sText
          }
        )
      }
    }
    return blocks to sentences
  }

  @Test
  fun detectsEpubFrontMatterAndCondensesWrittenIntro() {
    val chapters = listOf(
      chapter("c0", 0, "Cover"),
      chapter("c1", 1, "Copyright"),
      chapter("c2", 2, "Table of Contents"),
      chapter("c3", 3, "Introduction"),
      chapter("c4", 4, "Chapter 1"),
      chapter("c5", 5, "Chapter 2"),
    )

    val contentMap = mapOf(
      "c0" to makeContent("Deep Focus" to listOf("Deep Focus.")),
      "c1" to makeContent(
        "Copyright © 2025 Cal Author. All rights reserved. ISBN 978-0-12-345678-9." to listOf(
          "Copyright © 2025 Cal Author.",
          "All rights reserved.",
          "ISBN 978-0-12-345678-9.",
        )
      ),
      "c2" to makeContent(
        "Chapter 1 ..... 1" to listOf("Chapter 1 ..... 1."),
        "Chapter 2 ..... 24" to listOf("Chapter 2 ..... 24."),
      ),
      "c3" to makeContent(
        "In this book we explore why sustained attention is becoming rare and valuable." to listOf(
          "In this book we explore why sustained attention is becoming rare and valuable.",
          "Modern knowledge workers switch tools every few minutes, which fractures deep cognitive output.",
          "This introduction summarizes three practical habits tested across software engineering teams.",
          "All rights reserved by the publisher.",
          "By the final section, you will have a repeatable daily schedule for uninterrupted focus.",
        )
      ),
      "c4" to makeContent(
        "Chapter 1: The Distracted Office" to listOf("Chapter 1: The Distracted Office."),
        "Tuesday morning began with forty unread messages." to listOf("Tuesday morning began with forty unread messages."),
      ),
      "c5" to makeContent(
        "Chapter 2" to listOf("Chapter 2.")
      ),
    )

    val plan = BookIntroAnalyzer.analyzeChapters(book(), chapters) { id ->
      contentMap[id] ?: (emptyList<ContentBlockEntity>() to emptyList())
    }

    assertTrue(plan.hasIntro)
    assertEquals(4, plan.storyStartChapterIndex)
    assertEquals("c4", plan.storyStartChapterId)
    assertEquals("Chapter 1", plan.storyStartChapterTitle)
    assertEquals(0, plan.storyStartSentenceIndex)
    assertEquals(listOf("Cover", "Copyright", "Table of Contents"), plan.skippedFrontMatterTitles)
    assertEquals(listOf("Introduction"), plan.writtenIntroTitles)
    assertTrue(plan.hasWrittenIntro)
    assertTrue(plan.shortIntroSentences.first().contains("Deep Focus"))
    assertFalse(plan.shortIntroText.contains("All rights reserved"))
    assertFalse(plan.shortIntroText.contains("ISBN"))
    assertTrue(plan.estimatedDurationSec > 0)
  }

  @Test
  fun detectsMidChapterStoryStartInTxtOpening() {
    val chapters = listOf(
      chapter("c0", 0, "Opening"),
      chapter("c1", 1, "Chapter 2"),
    )

    val contentMap = mapOf(
      "c0" to makeContent(
        "Preface" to listOf("Preface."),
        "We set out to map how calm reading improves long-term memory and focus in daily life." to listOf(
          "We set out to map how calm reading improves long-term memory and focus in daily life.",
          "The essays that follow collect concrete lessons from classrooms and independent labs.",
          "Skip ahead anytime if you want to jump straight into the narrative chapters.",
        ),
        "Chapter 1" to listOf("Chapter 1."),
        "The train arrived in the mist before dawn." to listOf("The train arrived in the mist before dawn."),
      ),
      "c1" to makeContent("Chapter 2" to listOf("Chapter 2.")),
    )

    val plan = BookIntroAnalyzer.analyzeChapters(book(format = "txt"), chapters) { id ->
      contentMap[id] ?: (emptyList<ContentBlockEntity>() to emptyList())
    }

    assertTrue(plan.hasIntro)
    assertEquals(0, plan.storyStartChapterIndex)
    assertEquals("c0", plan.storyStartChapterId)
    assertEquals(4, plan.storyStartSentenceIndex)
    assertTrue(plan.hasWrittenIntro)
    assertTrue(plan.shortIntroText.contains("calm reading"))
    assertFalse(plan.shortIntroText.contains("train arrived"))
  }

  @Test
  fun handlesPdfPagesAndStopsAfterPreface() {
    val chapters = listOf(
      chapter("p1", 0, "Page 1"),
      chapter("p2", 1, "Page 2"),
      chapter("p3", 2, "Page 3"),
      chapter("p4", 3, "Page 4"),
    )

    val contentMap = mapOf(
      "p1" to makeContent(
        "Copyright 2024 Sample Press. ISBN 1234567890." to listOf("Copyright 2024 Sample Press. ISBN 1234567890.")
      ),
      "p2" to makeContent(
        "Preface" to listOf("Preface."),
        "Why calm software architecture matters for small teams building offline mobile apps." to listOf(
          "Why calm software architecture matters for small teams building offline mobile apps.",
          "In this book you will learn how local databases keep audio and reading fast without cloud servers.",
          "Every pattern here was tested on modest phones with tight battery budgets.",
        ),
      ),
      "p3" to makeContent(
        "Chapter 1" to listOf("Chapter 1."),
        "Our first prototype launched on a Monday morning." to listOf("Our first prototype launched on a Monday morning."),
      ),
      "p4" to makeContent("More story text." to listOf("More story text.")),
    )

    val plan = BookIntroAnalyzer.analyzeChapters(book(format = "pdf"), chapters) { id ->
      contentMap[id] ?: (emptyList<ContentBlockEntity>() to emptyList())
    }

    assertTrue(plan.hasIntro)
    assertEquals(2, plan.storyStartChapterIndex)
    assertEquals("p3", plan.storyStartChapterId)
    assertTrue(plan.hasWrittenIntro)
    assertEquals(listOf("Copyright"), plan.skippedFrontMatterTitles)
    assertEquals(listOf("Preface"), plan.writtenIntroTitles)
  }

  @Test
  fun returnsNoIntroWhenBookStartsDirectlyWithStory() {
    val chapters = listOf(
      chapter("c0", 0, "Chapter 1"),
      chapter("c1", 1, "Chapter 2"),
    )
    val contentMap = mapOf(
      "c0" to makeContent(
        "The wind howled across the harbor as Mara untied the boat." to listOf(
          "The wind howled across the harbor as Mara untied the boat."
        )
      ),
      "c1" to makeContent("Chapter 2" to listOf("Chapter 2.")),
    )

    val plan = BookIntroAnalyzer.analyzeChapters(book(), chapters) { id ->
      contentMap[id] ?: (emptyList<ContentBlockEntity>() to emptyList())
    }

    assertFalse(plan.hasIntro)
    assertEquals(0, plan.storyStartChapterIndex)
    assertFalse(plan.hasWrittenIntro)
  }
}
