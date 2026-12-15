package com.aireader.narration

import com.aireader.KokoroOnnxEngine
import com.aireader.ModelPackCatalog
import com.aireader.WavAudio
import com.aireader.SpeechOptions
import com.aireader.library.ContentBlockEntity
import com.aireader.library.SentenceEntity
import java.io.File

internal data class PlannedSentenceTarget(
  val normalizedText: String,
  val plan: SentenceSpeechPlan,
  val cacheFile: File,
  val cloud: String?,
)

/**
 * Shared synthesis pipeline used by both live playback (NarrationPlaybackService)
 * and background chapter pre-generation (ChapterNarrationWorker) so cached audio
 * has identical human prosody, breath timing, loudness leveling, and dialogue acting.
 */
internal object NarrationSynthesizer {

  fun buildBlockKindMap(blocks: List<ContentBlockEntity>): Map<String, String> {
    if (blocks.isEmpty()) return emptyMap()
    val map = HashMap<String, String>(blocks.size)
    for (b in blocks) {
      map[b.id] = b.kind
    }
    return map
  }

  fun planAndResolveTarget(
    cacheStore: AudioCacheStore,
    bookId: String,
    chapterId: String,
    sentences: List<SentenceEntity>,
    blockKindMap: Map<String, String>,
    sentenceIndex: Int,
    baseVoiceId: String,
    baseExpression: String,
    multiVoiceEnabled: Boolean,
    explicitEmotionOverride: String? = null,
  ): PlannedSentenceTarget? {
    if (sentenceIndex < 0 || sentenceIndex >= sentences.size) return null

    val sentence = sentences[sentenceIndex]
    val rawText = if (sentence.normalizedText.isNotBlank()) {
      sentence.normalizedText
    } else {
      sentence.text
    }

    val normalized = TextNormalizer.normalizeForKokoro(rawText)
    if (normalized.isBlank()) return null

    val prevSentence = sentences.getOrNull(sentenceIndex - 1)
    val nextSentence = sentences.getOrNull(sentenceIndex + 1)

    val prevText = prevSentence?.let { it.normalizedText.ifBlank { it.text } }
    val nextText = nextSentence?.let { it.normalizedText.ifBlank { it.text } }

    val plan = SentenceProsodyPlanner.planSentence(
      text = normalized,
      baseVoiceId = baseVoiceId,
      baseExpression = baseExpression,
      multiVoiceEnabled = multiVoiceEnabled,
      prevText = prevText,
      nextText = nextText,
      sameBlockAsNext = nextSentence == null || nextSentence.blockId == sentence.blockId,
      sameBlockAsPrev = prevSentence == null || prevSentence.blockId == sentence.blockId,
      blockKind = blockKindMap[sentence.blockId] ?: "paragraph",
      explicitEmotionOverride = explicitEmotionOverride,
    )

    val spoken = SpeechOptions.pronounce(normalized, SpeechOptions.rules(cacheStore.context))
    val cloud = SpeechOptions.cloud(cacheStore.context, bookId)
    val cacheKey = cacheStore.computeCacheKey(
      normalizedText = spoken,
      modelPackId = ModelPackCatalog.AUDIO_PIPELINE_VERSION,
      modelVersion = listOf(
        ModelPackCatalog.PACK_VERSION, cloud, plan.primaryVoiceId, plan.blendVoiceId, plan.blendWeight,
        plan.speedFactor, plan.gainMultiplier, plan.leadPauseMs, plan.tailPauseMs, multiVoiceEnabled,
      ).joinToString(":"),
      voiceId = baseVoiceId,
      expression = plan.expression,
    )

    val targetFile = cacheStore.segmentFile(bookId, baseVoiceId, chapterId, sentenceIndex, cacheKey)
    return PlannedSentenceTarget(spoken, plan, targetFile, cloud)
  }

  fun findValidCachedTarget(
    cacheStore: AudioCacheStore,
    bookId: String,
    chapterId: String,
    sentences: List<SentenceEntity>,
    blockKindMap: Map<String, String>,
    sentenceIndex: Int,
    baseVoiceId: String,
    baseExpression: String,
    multiVoiceEnabled: Boolean,
    explicitEmotionOverride: String? = null,
  ): File? {
    val resolved = planAndResolveTarget(
      cacheStore,
      bookId,
      chapterId,
      sentences,
      blockKindMap,
      sentenceIndex,
      baseVoiceId,
      baseExpression,
      multiVoiceEnabled,
      explicitEmotionOverride,
    ) ?: return null
    return if (cacheStore.isValidWav(resolved.cacheFile)) resolved.cacheFile else null
  }

  fun synthesizeSentenceToCache(
    engine: KokoroOnnxEngine,
    cacheStore: AudioCacheStore,
    bookId: String,
    chapterId: String,
    sentences: List<SentenceEntity>,
    blockKindMap: Map<String, String>,
    sentenceIndex: Int,
    baseVoiceId: String,
    baseExpression: String,
    multiVoiceEnabled: Boolean,
    explicitEmotionOverride: String? = null,
    isCancelled: () -> Boolean = { false },
  ): File? {
    if (isCancelled()) return null

    val resolved = planAndResolveTarget(
      cacheStore,
      bookId,
      chapterId,
      sentences,
      blockKindMap,
      sentenceIndex,
      baseVoiceId,
      baseExpression,
      multiVoiceEnabled,
      explicitEmotionOverride,
    ) ?: return null

    val targetFile = resolved.cacheFile
    if (cacheStore.isValidWav(targetFile)) return targetFile

    if (isCancelled()) return null
    targetFile.parentFile?.mkdirs()

    val samples = if (resolved.cloud != null) {
      SpeechOptions.speak(cacheStore.context, bookId, resolved.cloud, resolved.normalizedText, resolved.plan.speedFactor, isCancelled)
    } else engine.generate(
      text = resolved.normalizedText,
      voiceId = resolved.plan.primaryVoiceId,
      speed = resolved.plan.speedFactor,
      blendVoiceId = resolved.plan.blendVoiceId,
      blendWeight = resolved.plan.blendWeight,
      expression = resolved.plan.expression,
      isCancelled = isCancelled,
      onProgress = { _, _ -> },
    ).samples

    if (isCancelled()) return null

    val processedSamples = AudioPostProcessor.process(
      rawSamples = samples,
      sampleRate = KokoroOnnxEngine.SAMPLE_RATE,
      leadPauseMs = resolved.plan.leadPauseMs,
      tailPauseMs = resolved.plan.tailPauseMs,
      gainMultiplier = resolved.plan.gainMultiplier,
    )
    val safeSamples = if (processedSamples.isEmpty()) {
      FloatArray(KokoroOnnxEngine.SAMPLE_RATE * 300 / 1000)
    } else {
      processedSamples
    }

    val tempFile = File.createTempFile(".tmp_" + sentenceIndex + "_", ".wav", targetFile.parentFile)
    WavAudio.writeMonoPcm16(tempFile, safeSamples, KokoroOnnxEngine.SAMPLE_RATE)

    if (!cacheStore.isValidWav(tempFile)) {
      tempFile.delete()
      return null
    }

    // Remove older cached hashes for this sentence index to prevent orphaned audio files
    targetFile.parentFile?.listFiles { file ->
      file.isFile && file.name.startsWith("seg_${sentenceIndex}_") && file.name != targetFile.name
    }?.forEach { stale -> stale.delete() }

    if (targetFile.exists()) targetFile.delete()
    if (!tempFile.renameTo(targetFile)) {
      tempFile.copyTo(targetFile, overwrite = true)
      tempFile.delete()
    }
    return if (cacheStore.isValidWav(targetFile)) targetFile else null
  }
}
