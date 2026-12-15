package com.aireader.player

import android.content.Intent
import android.os.Build
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.bridge.ReadableMap
import com.facebook.react.bridge.WritableMap
import com.facebook.react.modules.core.DeviceEventManagerModule
import java.util.concurrent.Executors

class NarrationPlayerModule(reactContext: ReactApplicationContext) : ReactContextBaseJavaModule(reactContext) {

  companion object {
    const val EVENT_STATE_CHANGED = "NarrationPlayerStateChanged"
  }

  private var listenerCount = 0
  private val timelineExecutor = Executors.newSingleThreadExecutor()

  init {
    NarrationPlaybackService.stateListener = { snapshot ->
      emitState(snapshot)
    }
  }

  override fun getName(): String = "NarrationPlayer"

  @ReactMethod
  fun addListener(eventName: String) {
    listenerCount++
  }

  @ReactMethod
  fun removeListeners(count: Double) {
    listenerCount = (listenerCount - count.toInt()).coerceAtLeast(0)
  }

  @ReactMethod
  fun getPlayerState(promise: Promise) {
    try {
      promise.resolve(snapshotToMap(NarrationPlaybackService.getLatestSnapshot(reactApplicationContext)))
    } catch (e: Exception) {
      promise.reject("PLAYER_STATE_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun setOriginalNarration(bookId: String, original: Boolean, promise: Promise) {
    try {
      com.aireader.library.RecordedNarration.preferences(reactApplicationContext).edit()
        .putBoolean("original-$bookId", original).apply()
      if (NarrationPlaybackService.isServiceActive) {
        startService(Intent(reactApplicationContext, NarrationPlaybackService::class.java).apply {
          action = "SET_RECORDED_SOURCE"
          putExtra(NarrationPlaybackService.EXTRA_BOOK_ID, bookId)
          putExtra("original", original)
        })
      }
      promise.resolve(true)
    } catch (e: Exception) { promise.reject("CONFIG_ERROR", e.message, e) }
  }

  @ReactMethod
  fun setEngineConfig(
    voiceId: String?,
    expression: String?,
    multiVoice: Boolean?,
    promise: Promise,
  ) {
    try {
      NarrationPlaybackService.activeEngineMode = "kokoro"
      val updatedSnapshot = NarrationPlaybackService.applyEngineConfigFromModule(
        reactApplicationContext,
        voiceId,
        expression,
        multiVoice,
      )

      if (NarrationPlaybackService.isServiceActive) {
        val intent = Intent(reactApplicationContext, NarrationPlaybackService::class.java).apply {
          action = NarrationPlaybackService.ACTION_SET_ENGINE_CONFIG
          putExtra(NarrationPlaybackService.EXTRA_VOICE_ID, NarrationPlaybackService.defaultVoiceId)
          putExtra(NarrationPlaybackService.EXTRA_EXPRESSION, NarrationPlaybackService.defaultExpression)
          putExtra(NarrationPlaybackService.EXTRA_MULTI_VOICE, NarrationPlaybackService.defaultMultiVoice)
        }
        startService(intent)
      } else {
        emitState(updatedSnapshot)
      }
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("CONFIG_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun play(
    bookId: String,
    chapterId: String,
    sentenceIndex: Double,
    voiceId: String?,
    expression: String?,
    speed: Double?,
    pageSize: Double?,
    engineMode: String?,
    multiVoice: Boolean?,
    promise: Promise,
  ) {
    launchPlayback(
      bookId = bookId,
      chapterId = chapterId,
      sentenceIndex = sentenceIndex.toInt(),
      startPositionMs = -1L,
      voiceId = voiceId,
      expression = expression,
      speed = speed,
      pageSize = pageSize,
      engineMode = engineMode,
      multiVoice = multiVoice,
      promise = promise,
    )
  }

  @ReactMethod
  fun playAtTime(
    bookId: String,
    chapterId: String,
    positionMs: Double,
    voiceId: String?,
    expression: String?,
    speed: Double?,
    pageSize: Double?,
    engineMode: String?,
    multiVoice: Boolean?,
    promise: Promise,
  ) {
    launchPlayback(
      bookId = bookId,
      chapterId = chapterId,
      sentenceIndex = 0,
      startPositionMs = positionMs.toLong().coerceAtLeast(0L),
      voiceId = voiceId,
      expression = expression,
      speed = speed,
      pageSize = pageSize,
      engineMode = engineMode,
      multiVoice = multiVoice,
      promise = promise,
    )
  }

  @ReactMethod
  fun playShortIntro(
    bookId: String,
    targetChapterId: String?,
    targetSentenceIndex: Double?,
    voiceId: String?,
    expression: String?,
    speed: Double?,
    pageSize: Double?,
    multiVoice: Boolean?,
    promise: Promise,
  ) {
    launchPlayback(
      bookId = bookId,
      chapterId = com.aireader.library.BookIntroAnalyzer.SHORT_INTRO_CHAPTER_ID,
      sentenceIndex = 0,
      startPositionMs = -1L,
      voiceId = voiceId,
      expression = expression,
      speed = speed,
      pageSize = pageSize,
      engineMode = "kokoro",
      multiVoice = multiVoice,
      promise = promise,
      targetChapterId = targetChapterId,
      targetSentenceIndex = (targetSentenceIndex?.toInt() ?: 0).coerceAtLeast(0),
    )
  }

  private fun launchPlayback(
    bookId: String,
    chapterId: String,
    sentenceIndex: Int,
    startPositionMs: Long,
    voiceId: String?,
    expression: String?,
    speed: Double?,
    pageSize: Double?,
    engineMode: String?,
    multiVoice: Boolean?,
    promise: Promise,
    targetChapterId: String? = null,
    targetSentenceIndex: Int = 0,
  ) {
    try {
      NarrationPlaybackService.ensureDefaultsLoaded(reactApplicationContext)
      val effectiveVoice = voiceId?.takeIf { it.isNotBlank() } ?: NarrationPlaybackService.defaultVoiceId
      val effectiveExpr = expression?.takeIf { it.isNotBlank() } ?: NarrationPlaybackService.defaultExpression
      val effectiveSpeed = (speed?.toFloat() ?: NarrationPlaybackService.defaultSpeed).coerceIn(0.75f, 2.0f)
      val effectiveMulti = multiVoice ?: NarrationPlaybackService.defaultMultiVoice
      val effectiveEngine = engineMode ?: NarrationPlaybackService.activeEngineMode

      NarrationPlaybackService.applyEngineConfigFromModule(
        reactApplicationContext,
        effectiveVoice,
        effectiveExpr,
        effectiveMulti,
      )
      NarrationPlaybackService.applySpeedFromModule(reactApplicationContext, effectiveSpeed)

      val intent = Intent(reactApplicationContext, NarrationPlaybackService::class.java).apply {
        action = NarrationPlaybackService.ACTION_PLAY
        putExtra(NarrationPlaybackService.EXTRA_BOOK_ID, bookId)
        putExtra(NarrationPlaybackService.EXTRA_CHAPTER_ID, chapterId)
        putExtra(NarrationPlaybackService.EXTRA_SENTENCE_INDEX, sentenceIndex)
        if (!targetChapterId.isNullOrBlank()) {
          putExtra(NarrationPlaybackService.EXTRA_TARGET_CHAPTER_ID, targetChapterId)
          putExtra(NarrationPlaybackService.EXTRA_TARGET_SENTENCE_INDEX, targetSentenceIndex)
        }
        if (startPositionMs >= 0L) {
          putExtra(NarrationPlaybackService.EXTRA_POSITION_MS, startPositionMs)
        }
        putExtra(NarrationPlaybackService.EXTRA_VOICE_ID, NarrationPlaybackService.defaultVoiceId)
        putExtra(NarrationPlaybackService.EXTRA_EXPRESSION, NarrationPlaybackService.defaultExpression)
        putExtra(NarrationPlaybackService.EXTRA_SPEED, NarrationPlaybackService.defaultSpeed)
        putExtra(NarrationPlaybackService.EXTRA_ENGINE_MODE, effectiveEngine)
        putExtra(NarrationPlaybackService.EXTRA_MULTI_VOICE, NarrationPlaybackService.defaultMultiVoice)
        if (pageSize != null && pageSize > 0) {
          putExtra(NarrationPlaybackService.EXTRA_PAGE_SIZE, pageSize.toInt())
        }
      }
      startService(intent)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("PLAY_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun pause(promise: Promise) {
    try {
      val intent = Intent(reactApplicationContext, NarrationPlaybackService::class.java).apply {
        action = NarrationPlaybackService.ACTION_PAUSE
      }
      startService(intent)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("PAUSE_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun resume(promise: Promise) {
    try {
      val intent = Intent(reactApplicationContext, NarrationPlaybackService::class.java).apply {
        action = NarrationPlaybackService.ACTION_RESUME
      }
      startService(intent)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("RESUME_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun stop(promise: Promise) {
    try {
      val intent = Intent(reactApplicationContext, NarrationPlaybackService::class.java).apply {
        action = NarrationPlaybackService.ACTION_STOP
      }
      startService(intent)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("STOP_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun seekSentence(sentenceIndex: Double, promise: Promise) {
    try {
      val intent = Intent(reactApplicationContext, NarrationPlaybackService::class.java).apply {
        action = NarrationPlaybackService.ACTION_SEEK_SENTENCE
        putExtra(NarrationPlaybackService.EXTRA_SENTENCE_INDEX, sentenceIndex.toInt())
      }
      startService(intent)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("SEEK_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun nextSentence(promise: Promise) {
    try {
      val intent = Intent(reactApplicationContext, NarrationPlaybackService::class.java).apply {
        action = NarrationPlaybackService.ACTION_NEXT_SENTENCE
      }
      startService(intent)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("SEEK_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun prevSentence(promise: Promise) {
    try {
      val intent = Intent(reactApplicationContext, NarrationPlaybackService::class.java).apply {
        action = NarrationPlaybackService.ACTION_PREV_SENTENCE
      }
      startService(intent)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("SEEK_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun skipTime(deltaMs: Double, promise: Promise) {
    try {
      val intent = Intent(reactApplicationContext, NarrationPlaybackService::class.java).apply {
        action = NarrationPlaybackService.ACTION_SKIP_TIME
        putExtra(NarrationPlaybackService.EXTRA_DELTA_MS, deltaMs.toLong())
      }
      startService(intent)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("SKIP_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun seekTime(positionMs: Double, promise: Promise) {
    try {
      val intent = Intent(reactApplicationContext, NarrationPlaybackService::class.java).apply {
        action = NarrationPlaybackService.ACTION_SEEK_TIME
        putExtra(NarrationPlaybackService.EXTRA_POSITION_MS, positionMs.toLong().coerceAtLeast(0L))
      }
      startService(intent)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("SEEK_TIME_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun getChapterTimeline(
    bookId: String,
    chapterId: String,
    voiceId: String?,
    expression: String?,
    multiVoice: Boolean?,
    promise: Promise,
  ) {
    timelineExecutor.execute {
      try {
        val info = NarrationPlaybackService.computeChapterTimelineInfo(
          context = reactApplicationContext,
          bookId = bookId,
          chapterId = chapterId,
          voiceId = voiceId,
          expression = expression,
          multiVoice = multiVoice,
        )
        val segs = Arguments.createArray()
        for (dur in info.segmentDurationsMs) {
          segs.pushDouble(dur.toDouble())
        }
        val map = Arguments.createMap().apply {
          putDouble("durationMs", info.durationMs.toDouble())
          putArray("segmentDurationsMs", segs)
        }
        promise.resolve(map)
      } catch (e: Exception) {
        promise.reject("TIMELINE_ERROR", e.message, e)
      }
    }
  }

  @ReactMethod
  fun setSpeed(speed: Double, promise: Promise) {
    try {
      val updatedSnapshot = NarrationPlaybackService.applySpeedFromModule(
        reactApplicationContext,
        speed.toFloat(),
      )
      if (NarrationPlaybackService.isServiceActive) {
        val intent = Intent(reactApplicationContext, NarrationPlaybackService::class.java).apply {
          action = NarrationPlaybackService.ACTION_SET_SPEED
          putExtra(NarrationPlaybackService.EXTRA_SPEED, updatedSnapshot.speed)
        }
        startService(intent)
      } else {
        emitState(updatedSnapshot)
      }
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("SPEED_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun setSleepTimer(minutes: Double, endOfChapter: Boolean, promise: Promise) {
    try {
      val intent = Intent(reactApplicationContext, NarrationPlaybackService::class.java).apply {
        action = NarrationPlaybackService.ACTION_SET_SLEEP_TIMER
        putExtra(NarrationPlaybackService.EXTRA_MINUTES, minutes.toInt())
        putExtra(NarrationPlaybackService.EXTRA_END_OF_CHAPTER, endOfChapter)
      }
      startService(intent)
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("SLEEP_TIMER_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun setSentenceStyles(styles: ReadableMap, chapterId: String?, promise: Promise) {
    try {
      val iterator = styles.keySetIterator()
      while (iterator.hasNextKey()) {
        val key = iterator.nextKey()
        val style = styles.getString(key)
        if (style != null) {
          if (!chapterId.isNullOrBlank()) {
            NarrationPlaybackService.sentenceEmotionStyles["${chapterId}:${key}"] = style
          }
          NarrationPlaybackService.sentenceEmotionStyles[key] = style
        }
      }
      NarrationPlaybackService.sentenceCacheInvalidated = true
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("SET_STYLES_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun isModelRunning(promise: Promise) {
    try {
      promise.resolve(NarrationPlaybackService.isModelLoaded)
    } catch (e: Exception) {
      promise.reject("STATUS_ERROR", e.message, e)
    }
  }

  @ReactMethod
  fun unloadModel(promise: Promise) {
    try {
      NarrationPlaybackService.unloadOnnxEngine()
      promise.resolve(true)
    } catch (e: Exception) {
      promise.reject("UNLOAD_ERROR", e.message, e)
    }
  }

  private fun startService(intent: Intent) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      if (intent.action == NarrationPlaybackService.ACTION_PLAY) {
        reactApplicationContext.startForegroundService(intent)
      } else if (NarrationPlaybackService.isServiceActive) {
        reactApplicationContext.startService(intent)
      }
    } else {
      reactApplicationContext.startService(intent)
    }
  }

  private fun emitState(snapshot: PlaybackSnapshot) {
    if (listenerCount <= 0 || !reactApplicationContext.hasActiveReactInstance()) return
    try {
      reactApplicationContext
        .getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter::class.java)
        .emit(EVENT_STATE_CHANGED, snapshotToMap(snapshot))
    } catch (_: Exception) { }
  }

  private fun snapshotToMap(snapshot: PlaybackSnapshot): WritableMap {
    return Arguments.createMap().apply {
      putString("state", snapshot.state)
      putString("bookId", snapshot.bookId)
      putString("chapterId", snapshot.chapterId)
      putString("bookTitle", snapshot.bookTitle)
      putString("chapterTitle", snapshot.chapterTitle)
      putInt("sentenceIndex", snapshot.sentenceIndex)
      putInt("totalSentences", snapshot.totalSentences)
      putDouble("positionMs", snapshot.positionMs.toDouble())
      putDouble("durationMs", snapshot.durationMs.toDouble())
      putDouble("speed", snapshot.speed.toDouble())
      putDouble("sleepTimerSecondsRemaining", snapshot.sleepTimerSecondsRemaining.toDouble())
      putBoolean("isSleepTimerActive", snapshot.isSleepTimerActive)
      putBoolean("sleepTimerEndOfChapter", snapshot.sleepTimerEndOfChapter)
      putInt("pagePreparationReady", snapshot.pagePreparationReady)
      putInt("pagePreparationTotal", snapshot.pagePreparationTotal)
      putString("errorMessage", snapshot.errorMessage)
      putString("engineMode", snapshot.engineMode)
      putString("voiceId", snapshot.voiceId)
      putString("expression", snapshot.expression)
      putBoolean("multiVoice", snapshot.multiVoice)
      putBoolean("isModelLoaded", snapshot.isModelLoaded)
      putBoolean("isShortIntro", snapshot.isShortIntro)
      putString("shortIntroTargetChapterId", snapshot.shortIntroTargetChapterId)
    }
  }
}
