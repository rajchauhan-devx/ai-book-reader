package com.aireader.library

import java.io.File
import java.util.zip.ZipEntry
import java.util.zip.ZipFile
import java.util.zip.ZipOutputStream
import org.junit.Assert.*
import org.junit.Test

class RecordedNarrationTest {
  @Test fun acceptsEpubClocks() {
    assertEquals(12345, RecordedNarration.clock("00:12.345"))
    assertEquals(90000, RecordedNarration.clock("1.5min"))
    assertEquals(135, RecordedNarration.clock("135ms"))
    assertNull(RecordedNarration.clock("-1s"))
  }

  @Test fun mapsRepeatedPhrasesByIdAndSkipsUnrelatedAudio() {
    val file = File.createTempFile("read-along", ".epub")
    try {
      ZipOutputStream(file.outputStream()).use { out ->
        fun entry(name: String, data: String) {
          out.putNextEntry(ZipEntry(name)); out.write(data.toByteArray()); out.closeEntry()
        }
        entry("META-INF/container.xml", "<container><rootfile full-path='book.opf'/></container>")
        entry("book.opf", """<package><manifest>
          <item id="c" href="ch.xhtml" media-overlay="m"/>
          <item id="m" href="timing/a.smil"/><item id="a" href="voice.mp3" media-type="audio/mpeg"/>
          <item id="b" href="music.mp3" media-type="audio/mpeg"/></manifest></package>""")
        entry("ch.xhtml", "<body><p>Again.</p><p><span id='line'>Again.</span></p><p id='end'>At last. Home.</p></body>")
        entry("timing/a.smil", """<smil><body><seq>
          <par><text src="../ch.xhtml#line"/><audio src="../voice.mp3" clipBegin="2s" clipEnd="4s"/></par>
          <par><text src="../ch.xhtml#end"/><audio src="../voice.mp3" clipBegin="4s"/></par>
          <par><text src="../ch.xhtml#missing"/><audio src="../music.mp3"/></par>
          </seq></body></smil>""")
        entry("voice.mp3", "fixture"); entry("music.mp3", "fixture")
      }
      val chapter = ChapterEntity().apply { id = "chapter"; sourceAnchor = "epub:ch.xhtml" }
      val clips = ZipFile(file).use {
        RecordedNarration.read(it, { listOf(chapter) }, { listOf("Again.", "Again.", "At last.", "Home.") })
      }
      assertEquals(listOf(RecordedClip("chapter", 1, 1, "voice.mp3", 2000, 4000),
        RecordedClip("chapter", 2, 3, "voice.mp3", 4000, -1)), clips)
    } finally { file.delete() }
  }
}
