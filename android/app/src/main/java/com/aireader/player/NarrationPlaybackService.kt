package com.aireader.player

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.media.MediaMetadataRetriever
import android.media.MediaPlayer
import com.aireader.library.RecordedClip
import com.aireader.library.RecordedNarration
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.support.v4.media.MediaMetadataCompat
import android.support.v4.media.session.MediaSessionCompat
import android.support.v4.media.session.PlaybackStateCompat
import androidx.core.app.NotificationCompat
import androidx.media.app.NotificationCompat.MediaStyle
import com.aireader.KokoroOnnxEngine
import com.aireader.MainActivity
import com.aireader.ModelPackStore
import com.aireader.NarrationEngineModule
import com.aireader.library.LibraryDatabase
import com.aireader.narration.AudioCacheStore
import com.aireader.narration.NarrationSynthesizer
import com.aireader.narration.VoiceCatalog
import android.util.Log
import java.io.File
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger


data class PlaybackSnapshot(
  val state: String, // "idle", "playing", "paused", "buffering", "ended", "error"
  val bookId: String?,
  val chapterId: String?,
  val bookTitle: String?,
  val chapterTitle: String?,
  val sentenceIndex: Int,
  val totalSentences: Int,
  val positionMs: Long,
  val durationMs: Long,
  val speed: Float,
  val sleepTimerSecondsRemaining: Long,
  val isSleepTimerActive: Boolean,
  val sleepTimerEndOfChapter: Boolean,
  val pagePreparationReady: Int = 0,
  val pagePreparationTotal: Int = 0,
  val errorMessage: String? = null,
  val engineMode: String = "kokoro",
  val voiceId: String = "af_heart",
  val expression: String = "natural",
  val multiVoice: Boolean = true,
  val isModelLoaded: Boolean = false,
  val isShortIntro: Boolean = false,
  val shortIntroTargetChapterId: String? = null,
)

data class ChapterTimelineInfo(
  val durationMs: Long,
  val segmentDurationsMs: LongArray,
)

class NarrationPlaybackService : Service() {

  companion object {
    const val CHANNEL_ID = "narration_playback"
    const val NOTIFICATION_ID = 2001
    const val DEFAULT_PAGE_SIZE = 20
    const val PREBUFFER_PAGE_SIZE = 20

    const val ACTION_PLAY = "com.aireader.player.ACTION_PLAY"
    const val ACTION_PAUSE = "com.aireader.player.ACTION_PAUSE"
    const val ACTION_RESUME = "com.aireader.player.ACTION_RESUME"
    const val ACTION_STOP = "com.aireader.player.ACTION_STOP"
    const val ACTION_PREV_SENTENCE = "com.aireader.player.ACTION_PREV_SENTENCE"
    const val ACTION_NEXT_SENTENCE = "com.aireader.player.ACTION_NEXT_SENTENCE"
    const val ACTION_SEEK_SENTENCE = "com.aireader.player.ACTION_SEEK_SENTENCE"
    const val ACTION_SEEK_TIME = "com.aireader.player.ACTION_SEEK_TIME"
    const val ACTION_SKIP_TIME = "com.aireader.player.ACTION_SKIP_TIME"
    const val ACTION_SET_SPEED = "com.aireader.player.ACTION_SET_SPEED"
    const val ACTION_SET_SLEEP_TIMER = "com.aireader.player.ACTION_SET_SLEEP_TIMER"
    const val ACTION_SET_ENGINE_CONFIG = "com.aireader.player.ACTION_SET_ENGINE_CONFIG"
    const val ACTION_SET_PERFORMANCE_MODE = "com.aireader.player.ACTION_SET_PERFORMANCE_MODE"
    const val ACTION_SET_SENTENCE_STYLES = "com.aireader.player.ACTION_SET_SENTENCE_STYLES"

    private const val PLAYER_PREFS = "narration-player-config"
    private const val PREF_VOICE_ID = "voiceId"
    private const val PREF_EXPRESSION = "expression"
    private const val PREF_MULTI_VOICE = "multiVoice"
    private const val PREF_SPEED = "speed"

    @Volatile
    private var defaultsLoaded = false

    @Volatile
    var defaultVoiceId: String = "af_heart"

    @Volatile
    var defaultExpression: String = "natural"

    @Volatile
    var defaultMultiVoice: Boolean = true

    @Volatile
    var defaultSpeed: Float = 1.0f

    fun ensureDefaultsLoaded(context: Context) {
      if (defaultsLoaded) return
      synchronized(this) {
        if (defaultsLoaded) return
        val prefs = context.getSharedPreferences(PLAYER_PREFS, Context.MODE_PRIVATE)
        defaultVoiceId = VoiceCatalog.findVoice(prefs.getString(PREF_VOICE_ID, "af_heart")).id
        defaultExpression = VoiceCatalog.findExpression(prefs.getString(PREF_EXPRESSION, "natural")).id
        defaultMultiVoice = prefs.getBoolean(PREF_MULTI_VOICE, true)
        defaultSpeed = prefs.getFloat(PREF_SPEED, 1.0f).coerceIn(0.75f, 2.0f)
        defaultsLoaded = true
        if (!isServiceActive) {
          currentSnapshot = currentSnapshot.copy(
            voiceId = defaultVoiceId,
            expression = defaultExpression,
            multiVoice = defaultMultiVoice,
            speed = defaultSpeed,
            engineMode = activeEngineMode,
          )
        }
      }
    }

    fun getLatestSnapshot(context: Context): PlaybackSnapshot {
      ensureDefaultsLoaded(context)
      return currentSnapshot
    }

    fun applyEngineConfigFromModule(
      context: Context,
      voiceId: String?,
      expression: String?,
      multiVoice: Boolean?,
    ): PlaybackSnapshot {
      ensureDefaultsLoaded(context)
      val nextVoice = if (!voiceId.isNullOrBlank()) VoiceCatalog.findVoice(voiceId).id else defaultVoiceId
      val nextExpr = if (!expression.isNullOrBlank()) VoiceCatalog.findExpression(expression).id else defaultExpression
      val nextMulti = multiVoice ?: defaultMultiVoice

      defaultVoiceId = nextVoice
      defaultExpression = nextExpr
      defaultMultiVoice = nextMulti

      context.getSharedPreferences(PLAYER_PREFS, Context.MODE_PRIVATE)
        .edit()
        .putString(PREF_VOICE_ID, nextVoice)
        .putString(PREF_EXPRESSION, nextExpr)
        .putBoolean(PREF_MULTI_VOICE, nextMulti)
        .apply()

      if (!isServiceActive) {
        currentSnapshot = currentSnapshot.copy(
          voiceId = nextVoice,
          expression = nextExpr,
          multiVoice = nextMulti,
          engineMode = activeEngineMode,
        )
      }
      return currentSnapshot
    }

    fun applySpeedFromModule(context: Context, speed: Float): PlaybackSnapshot {
      ensureDefaultsLoaded(context)
      val clamped = speed.coerceIn(0.75f, 2.0f)
      defaultSpeed = clamped
      context.getSharedPreferences(PLAYER_PREFS, Context.MODE_PRIVATE)
        .edit()
        .putFloat(PREF_SPEED, clamped)
        .apply()
      if (!isServiceActive) {
        currentSnapshot = currentSnapshot.copy(speed = clamped)
      }
      return currentSnapshot
    }

    val sentenceEmotionStyles = java.util.concurrent.ConcurrentHashMap<String, String>()

    @Volatile
    var sentenceCacheInvalidated: Boolean = false

    const val EXTRA_BOOK_ID = "bookId"
    const val EXTRA_CHAPTER_ID = "chapterId"
    const val EXTRA_SENTENCE_INDEX = "sentenceIndex"
    const val EXTRA_VOICE_ID = "voiceId"
    const val EXTRA_EXPRESSION = "expression"
    const val EXTRA_SPEED = "speed"
    const val EXTRA_PAGE_SIZE = "pageSize"
    const val EXTRA_DELTA_MS = "deltaMs"
    const val EXTRA_POSITION_MS = "positionMs"
    const val EXTRA_MINUTES = "minutes"
    const val EXTRA_END_OF_CHAPTER = "endOfChapter"
    const val EXTRA_ENGINE_MODE = "engineMode"
    const val EXTRA_MULTI_VOICE = "multiVoice"
    const val EXTRA_TARGET_CHAPTER_ID = "targetChapterId"
    const val EXTRA_TARGET_SENTENCE_INDEX = "targetSentenceIndex"

    @Volatile
    var activeEngineMode: String = "kokoro"

    @Volatile
    var lastErrorMessage: String? = null

    @Volatile
    var isServiceActive: Boolean = false

    @Volatile
    internal var onnxEngineInstance: KokoroOnnxEngine? = null

    val isModelLoaded: Boolean
      get() = onnxEngineInstance != null

    fun unloadOnnxEngine() {
      try {
        onnxEngineInstance?.close()
      } catch (_: Exception) {}
      onnxEngineInstance = null
    }

    @Volatile
    var currentSnapshot: PlaybackSnapshot = PlaybackSnapshot(
      state = "idle",
      bookId = null,
      chapterId = null,
      bookTitle = null,
      chapterTitle = null,
      sentenceIndex = 0,
      totalSentences = 0,
      positionMs = 0L,
      durationMs = 0L,
      speed = 1.0f,
      sleepTimerSecondsRemaining = 0L,
      isSleepTimerActive = false,
      sleepTimerEndOfChapter = false,
      pagePreparationReady = 0,
      pagePreparationTotal = 0,
      errorMessage = null,
      engineMode = "kokoro",
      voiceId = "af_heart",
      expression = "natural",
      multiVoice = true,
      isModelLoaded = false,
    )
      private set

    var stateListener: ((PlaybackSnapshot) -> Unit)? = null

    fun computeSegmentOffsets(durations: LongArray): Pair<LongArray, Long> {
      val offsets = LongArray(durations.size)
      var running = 0L
      for (i in durations.indices) {
        offsets[i] = running
        running += durations[i].coerceAtLeast(0L)
      }
      return offsets to running
    }

    fun mapTimeToSegment(
      durations: LongArray,
      offsets: LongArray,
      targetMs: Long,
      fallbackIndex: Int = 0,
    ): Pair<Int, Long> {
      if (durations.isEmpty() || offsets.size != durations.size) {
        return fallbackIndex.coerceAtLeast(0) to 0L
      }
      val clampedTarget = targetMs.coerceAtLeast(0L)
      var lastValid = -1
      for (i in durations.indices) {
        val dur = durations[i]
        if (dur <= 0L) continue
        lastValid = i
        val start = offsets[i]
        if (clampedTarget < start + dur) {
          return i to (clampedTarget - start).coerceAtLeast(0L)
        }
      }
      if (lastValid < 0) return fallbackIndex.coerceIn(0, durations.lastIndex) to 0L
      val lastDur = durations[lastValid]
      return lastValid to (lastDur - 250L).coerceAtLeast(0L)
    }

    fun estimateSentenceDurationMs(rawText: String): Long {
      val normalized = com.aireader.narration.TextNormalizer.normalizeForKokoro(rawText)
      if (normalized.isBlank()) return 0L
      return (normalized.length * 62L + 260L).coerceIn(1_200L, 12_000L)
    }

    internal fun resolveChapterDurationMs(
      chapterDurationMs: Long,
      totalSentencesInChapter: Int,
      activeSegmentDurationMs: Long,
    ): Long {
      if (chapterDurationMs > 0L) return chapterDurationMs
      if (totalSentencesInChapter <= 1) return activeSegmentDurationMs.coerceAtLeast(0L)
      return 0L
    }

    internal fun computeSpeedFlushSeekTargetMs(
      curPosMs: Long,
      upperBoundMs: Long,
    ): Long? {
      if (curPosMs < 0L || upperBoundMs <= 250L) return null
      if (curPosMs >= upperBoundMs - 150L) return null
      return curPosMs.coerceIn(0L, upperBoundMs - 150L)
    }

    fun resolveTrackDurationMs(file: File): Long {
      if (!file.exists()) return 0L
      val retriever = MediaMetadataRetriever()
      return try {
        retriever.setDataSource(file.absolutePath)
        retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull()?.coerceAtLeast(0L) ?: 0L
      } catch (_: Exception) {
        0L
      } finally {
        runCatching { retriever.release() }
      }
    }

    internal fun computeClipTimings(
      context: Context,
      bookId: String,
      clips: List<RecordedClip>,
    ): Pair<LongArray, LongArray> {
      if (clips.isEmpty()) return LongArray(0) to LongArray(0)
      val durations = LongArray(clips.size)
      val offsets = LongArray(clips.size)
      val trackDurationCache = HashMap<String, Long>()
      var running = 0L
      for (i in clips.indices) {
        offsets[i] = running
        val clip = clips[i]
        val dur = if (clip.end > clip.begin) {
          (clip.end - clip.begin).toLong()
        } else {
          val trackDur = trackDurationCache.getOrPut(clip.track) {
            runCatching {
              resolveTrackDurationMs(RecordedNarration.trackFile(context, bookId, clip.track))
            }.getOrDefault(0L)
          }
          if (trackDur > clip.begin) trackDur - clip.begin else 5_000L
        }
        durations[i] = dur.coerceAtLeast(200L)
        running += durations[i]
      }
      return durations to offsets
    }

    fun computeChapterTimelineInfo(
      context: Context,
      bookId: String,
      chapterId: String,
      voiceId: String? = null,
      expression: String? = null,
      multiVoice: Boolean? = null,
    ): ChapterTimelineInfo {
      ensureDefaultsLoaded(context)
      val effVoice = VoiceCatalog.findVoice(voiceId ?: defaultVoiceId).id
      val effExpr = VoiceCatalog.findExpression(expression ?: defaultExpression).id
      val effMulti = multiVoice ?: defaultMultiVoice

      val db = LibraryDatabase.get(context)
      val dao = db.libraryDao()
      if (chapterId == com.aireader.library.BookIntroAnalyzer.SHORT_INTRO_CHAPTER_ID) {
        val plan = com.aireader.library.BookIntroAnalyzer.analyzeBook(dao, bookId)
          ?: return ChapterTimelineInfo(0L, LongArray(0))
        if (plan.shortIntroSentences.isEmpty()) return ChapterTimelineInfo(0L, LongArray(0))
        val synthetic = buildShortIntroSentences(bookId, plan.shortIntroSentences)
        val segDurs = LongArray(synthetic.size)
        var total = 0L
        for (i in synthetic.indices) {
          val est = estimateSentenceDurationMs(synthetic[i].normalizedText)
          segDurs[i] = est
          total += est
        }
        return ChapterTimelineInfo(total, segDurs)
      }
      val sentences = dao.chapterSentences(chapterId)
      if (sentences.isEmpty()) return ChapterTimelineInfo(0L, LongArray(0))

      val book = dao.getBook(bookId)
      val preferOrig = RecordedNarration.preferences(context).getBoolean("original-$bookId", true)
      val clips = if (preferOrig) {
        RecordedNarration.clips(context, book, dao).filter { it.chapter == chapterId }
      } else {
        emptyList()
      }

      if (clips.isNotEmpty()) {
        val (clipDurs, _) = computeClipTimings(context, bookId, clips)
        val segDurs = LongArray(sentences.size)
        for (i in clips.indices) {
          val clip = clips[i]
          val first = clip.first.coerceIn(0, sentences.lastIndex)
          val last = clip.last.coerceIn(first, sentences.lastIndex)
          val count = (last - first + 1).coerceAtLeast(1)
          val perSentence = (clipDurs[i] / count).coerceAtLeast(1L)
          var remainder = clipDurs[i] - perSentence * count
          for (sIdx in first..last) {
            val extra = if (remainder > 0L) {
              remainder--
              1L
            } else 0L
            segDurs[sIdx] += perSentence + extra
          }
        }
        return ChapterTimelineInfo(clipDurs.sum(), segDurs)
      }

      val blocks = dao.chapterBlocks(chapterId)
      val blockKinds = NarrationSynthesizer.buildBlockKindMap(blocks)
      val cacheStore = AudioCacheStore(context)
      val segDurs = LongArray(sentences.size)
      var total = 0L
      for (i in sentences.indices) {
        val sentence = sentences[i]
        val rawText = if (sentence.normalizedText.isNotBlank()) sentence.normalizedText else sentence.text
        val est = estimateSentenceDurationMs(rawText)
        if (est <= 0L) {
          segDurs[i] = 0L
          continue
        }
        val styleKey = "${chapterId}:${i}"
        val dynamicEmotion = sentenceEmotionStyles[styleKey] ?: sentenceEmotionStyles[i.toString()]
        val cached = NarrationSynthesizer.findValidCachedTarget(
          cacheStore = cacheStore,
          bookId = bookId,
          chapterId = chapterId,
          sentences = sentences,
          blockKindMap = blockKinds,
          sentenceIndex = i,
          baseVoiceId = effVoice,
          baseExpression = effExpr,
          multiVoiceEnabled = effMulti,
          explicitEmotionOverride = dynamicEmotion,
        )
        val dur = if (cached != null) {
          cacheStore.wavDurationMs(cached).takeIf { it > 0L } ?: est
        } else {
          est
        }
        segDurs[i] = dur
        total += dur
      }
      return ChapterTimelineInfo(total, segDurs)
    }

    internal fun buildShortIntroSentences(
      bookId: String,
      texts: List<String>,
    ): List<com.aireader.library.SentenceEntity> {
      val blockId = "short-intro-block-$bookId"
      return texts.mapIndexed { idx, txt ->
        com.aireader.library.SentenceEntity().apply {
          id = "short-intro-$bookId-$idx"
          this.blockId = blockId
          ordinal = idx
          text = txt
          normalizedText = txt
        }
      }
    }
  }

  private val mainHandler = Handler(Looper.getMainLooper())
  private val executor = Executors.newSingleThreadExecutor()
  private val prebufferExecutor = Executors.newSingleThreadExecutor()
  private val prebufferGeneration = AtomicInteger(0)
  private lateinit var audioManager: AudioManager
  private lateinit var mediaSession: MediaSessionCompat
  private lateinit var cacheStore: AudioCacheStore
  private lateinit var modelStore: ModelPackStore

  // Dual MediaPlayer pool for gapless hardware hand-off
  private var activePlayer: MediaPlayer? = null
  private var activePlayerPrepared = false
  private var nextPlayer: MediaPlayer? = null
  private var nextPreparedSentenceIndex = -1
  private var playWhenPrepared = true
  private var speedChangedWhilePaused = false

  private var onnxEngine: KokoroOnnxEngine? = null

  // Thread-safe immutable cache for active chapter sentences & block kinds
  private data class ChapterTextCache(
    val chapterId: String,
    val sentences: List<com.aireader.library.SentenceEntity>,
    val blockKindMap: Map<String, String>,
  )
  private val chapterCacheLock = Any()
  @Volatile private var chapterCache: ChapterTextCache? = null

  // Active track state
  private var currentBookId: String? = null
  private var currentChapterId: String? = null
  private var currentBookTitle: String? = null
  private var currentChapterTitle: String? = null
  private var currentSentenceIndex = 0
  private var totalSentencesInChapter = 0
  private var currentVoiceId = "af_heart"
  private var currentExpression = "natural"
  private var currentMultiVoice = true
  private var currentSpeed = 1.0f
  private var currentState = "idle" // idle, playing, paused, buffering, ended
  private var currentPageSize = DEFAULT_PAGE_SIZE
  private var currentPageStartIndex = -1
  private var currentPageEndIndex = -1
  private var pagePreparationReady = 0
  private var pagePreparationTotal = 0
  private var currentEngineMode = "kokoro"
  private var recordedClips: List<RecordedClip> = emptyList()
  private var recordedIndex = -1
  private var recordedReady = false
  private var preferOriginal = true
  private var lastCheckpoint = 0L
  private var lastRecordedPassage: Pair<String, Int>? = null
  private val recordedPrefs by lazy { RecordedNarration.preferences(applicationContext) }
  private val clipBoundary = Runnable { advanceRecording() }

  // Short-intro virtual chapter playback state
  @Volatile private var isShortIntroPlayback = false
  @Volatile private var shortIntroTargetChapterId: String? = null
  @Volatile private var shortIntroTargetSentenceIndex = 0
  @Volatile private var shortIntroTargetChapterTitle: String? = null
  @Volatile private var shortIntroSentences: List<com.aireader.library.SentenceEntity> = emptyList()

  // Chapter timeline & precise seek tracking
  private var segmentDurationsMs: LongArray = LongArray(0)
  private var segmentOffsetsMs: LongArray = LongArray(0)
  private var chapterDurationMs: Long = 0L
  private var recordedClipDurationsMs: LongArray = LongArray(0)
  private var recordedClipOffsetsMs: LongArray = LongArray(0)
  private var recordedChapterDurationMs: Long = 0L
  private var pendingStartOffsetMs: Long = 0L
  private var pendingSeekOffsetMs: Long = -1L

  // Sleep timer state
  private var sleepTimerEndTimeMs = 0L
  private var sleepTimerEndOfChapter = false
  private var isSleepTimerActive = false

  // Audio focus state
  private var hasAudioFocus = false
  private var resumeOnFocusGain = false
  private var audioFocusRequest: AudioFocusRequest? = null

  // Noisy receiver
  private var noisyReceiverRegistered = false
  private val becomingNoisyReceiver = object : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
      if (intent?.action == AudioManager.ACTION_AUDIO_BECOMING_NOISY) {
        pausePlayback()
      }
    }
  }

  private var listeningSince = 0L
  private fun trackListening(flush: Boolean = false) {
    val now = android.os.SystemClock.elapsedRealtime()
    val audible = currentState == "playing" && activePlayerPrepared &&
      runCatching { activePlayer?.isPlaying == true }.getOrDefault(false)
    if (listeningSince != 0L && (flush || !audible || now - listeningSince >= 5000L)) {
      com.aireader.ReadingTime.add(applicationContext, true, now - listeningSince)
      listeningSince = 0L
    }
    if (!flush && audible && listeningSince == 0L) listeningSince = now
  }

  // Periodic ticker for playback position and sleep timer
  private val tickerRunnable = object : Runnable {
    override fun run() {
      trackListening()
      if (currentState == "playing" || isSleepTimerActive) {
        if (currentState == "playing" && activePlayerPrepared && recordedReady && android.os.SystemClock.elapsedRealtime() - lastCheckpoint >= 5000) saveRecordingPosition()
        if (currentState == "playing" && activePlayerPrepared && !recordedReady &&
          android.os.SystemClock.elapsedRealtime() - lastCheckpoint >= 5000) checkpoint()
        checkSleepTimer()
        updateSnapshot()
        mainHandler.postDelayed(this, 250)
      }
    }
  }

  override fun onCreate() {
    super.onCreate()
    isServiceActive = true
    ensureDefaultsLoaded(applicationContext)
    currentVoiceId = defaultVoiceId
    currentExpression = defaultExpression
    currentMultiVoice = defaultMultiVoice
    currentSpeed = defaultSpeed
    currentPageSize = NarrationEngineModule.pageSizeForMode(
      NarrationEngineModule.readPerformanceMode(applicationContext),
    )
    audioManager = getSystemService(Context.AUDIO_SERVICE) as AudioManager
    cacheStore = AudioCacheStore(applicationContext)
    modelStore = ModelPackStore(applicationContext)

    createNotificationChannel()
    setupMediaSession()
  }

  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (intent == null) return START_NOT_STICKY

    when (intent.action) {
      ACTION_SET_ENGINE_CONFIG -> {
        val oldVoice = currentVoiceId
        val oldExpression = currentExpression
        val oldMultiVoice = currentMultiVoice
        intent.getStringExtra(EXTRA_VOICE_ID)?.takeIf { it.isNotBlank() }?.let {
          currentVoiceId = VoiceCatalog.findVoice(it).id
        }
        intent.getStringExtra(EXTRA_EXPRESSION)?.takeIf { it.isNotBlank() }?.let {
          currentExpression = VoiceCatalog.findExpression(it).id
        }
        if (intent.hasExtra(EXTRA_MULTI_VOICE)) {
          currentMultiVoice = intent.getBooleanExtra(EXTRA_MULTI_VOICE, currentMultiVoice)
        }
        applyEngineConfigFromModule(
          applicationContext,
          currentVoiceId,
          currentExpression,
          currentMultiVoice,
        )
        val configChanged = oldVoice != currentVoiceId ||
          oldExpression != currentExpression ||
          oldMultiVoice != currentMultiVoice
        if (configChanged && !(preferOriginal && recordedClips.isNotEmpty())) {
          prebufferGeneration.incrementAndGet()
          onnxEngine?.cancel()
          releasePlayers()
          pendingStartOffsetMs = 0L
          pendingSeekOffsetMs = -1L
          pagePreparationReady = 0
          pagePreparationTotal = 0
          val activeBookId = currentBookId
          val activeChapterId = currentChapterId
          if (activeBookId != null && activeChapterId != null) {
            refreshKokoroTimelineAsync(activeBookId, activeChapterId)
            if (currentState == "playing" || currentState == "buffering") {
              playWhenPrepared = true
              loadAndPlaySentence(currentSentenceIndex, autoPlay = true)
            } else {
              updateSnapshot()
              updateMediaSessionPlaybackState()
              if (currentState == "paused" || currentState == "ended" || currentState == "error") {
                updateForegroundNotification()
              }
            }
          } else {
            updateSnapshot()
          }
        } else {
          updateSnapshot()
        }
      }
      "SET_RECORDED_SOURCE" -> {
        if (intent.getStringExtra(EXTRA_BOOK_ID) == currentBookId) {
          preferOriginal = intent.getBooleanExtra("original", true)
          if (recordedClips.isNotEmpty()) {
            val playing = currentState in setOf("playing", "buffering")
            saveRecordingPosition()
            prebufferGeneration.incrementAndGet()
            onnxEngine?.cancel()
            releasePlayers()
            currentEngineMode = if (preferOriginal) "original" else "kokoro"
            if (playing) {
              playWhenPrepared = true
              loadAndPlaySentence(currentSentenceIndex, autoPlay = true)
            } else {
              updateSnapshot()
            }
          }
        }
      }
      ACTION_SET_PERFORMANCE_MODE -> {
        val mode = NarrationEngineModule.readPerformanceMode(applicationContext)
        currentPageSize = NarrationEngineModule.pageSizeForMode(mode)
        onnxEngine?.updateThreadCount(NarrationEngineModule.threadsForMode(mode))
      }
      ACTION_PLAY -> {
        pausedAt = 0L
        val bId = intent.getStringExtra(EXTRA_BOOK_ID) ?: return START_NOT_STICKY
        val cId = intent.getStringExtra(EXTRA_CHAPTER_ID) ?: return START_NOT_STICKY
        val sIdx = intent.getIntExtra(EXTRA_SENTENCE_INDEX, 0)
        val startPosMs = intent.getLongExtra(EXTRA_POSITION_MS, -1L)
        val vId = intent.getStringExtra(EXTRA_VOICE_ID) ?: currentVoiceId
        val expr = intent.getStringExtra(EXTRA_EXPRESSION) ?: currentExpression
        val spd = intent.getFloatExtra(EXTRA_SPEED, currentSpeed)
        val modePageSize = NarrationEngineModule.pageSizeForMode(
          NarrationEngineModule.readPerformanceMode(applicationContext),
        )
        val pSize = intent.getIntExtra(EXTRA_PAGE_SIZE, modePageSize)
        val multi = if (intent.hasExtra(EXTRA_MULTI_VOICE)) {
          intent.getBooleanExtra(EXTRA_MULTI_VOICE, currentMultiVoice)
        } else {
          currentMultiVoice
        }
        val targetChapId = intent.getStringExtra(EXTRA_TARGET_CHAPTER_ID)
        val targetSentIdx = intent.getIntExtra(EXTRA_TARGET_SENTENCE_INDEX, 0).coerceAtLeast(0)
        currentEngineMode = "kokoro"
        applyEngineConfigFromModule(applicationContext, vId, expr, multi)
        applySpeedFromModule(applicationContext, spd)
        startPlayback(
          bId, cId, sIdx, defaultVoiceId, defaultExpression, defaultSpeed, pSize, multi, startPosMs,
          targetChapId, targetSentIdx,
        )
        updateForegroundNotification()
      }
      ACTION_PAUSE -> pausePlayback()
      ACTION_RESUME -> resumePlayback()
      ACTION_STOP -> stopPlayback()
      ACTION_PREV_SENTENCE -> navigateSentence(-1)
      ACTION_NEXT_SENTENCE -> navigateSentence(1)
      ACTION_SEEK_SENTENCE -> {
        val target = intent.getIntExtra(EXTRA_SENTENCE_INDEX, currentSentenceIndex)
        seekToSentence(target)
      }
      ACTION_SEEK_TIME -> {
        pausedAt = 0L
        val targetMs = intent.getLongExtra(EXTRA_POSITION_MS, 0L)
        seekToChapterTime(targetMs)
      }
      ACTION_SKIP_TIME -> {
        pausedAt = 0L
        val deltaMs = intent.getLongExtra(EXTRA_DELTA_MS, 0L)
        skipTime(deltaMs)
      }
      ACTION_SET_SPEED -> {
        val spd = intent.getFloatExtra(EXTRA_SPEED, 1.0f)
        setPlaybackSpeed(spd)
      }
      ACTION_SET_SLEEP_TIMER -> {
        val minutes = intent.getIntExtra(EXTRA_MINUTES, 0)
        val endOfChap = intent.getBooleanExtra(EXTRA_END_OF_CHAPTER, false)
        configureSleepTimer(minutes, endOfChap)
      }
      ACTION_SET_SENTENCE_STYLES -> {
        sentenceCacheInvalidated = true
      }
    }

    return START_STICKY
  }

  override fun onDestroy() {
    saveRecordingPosition()
    isServiceActive = false
    prebufferGeneration.incrementAndGet()
    prebufferExecutor.shutdownNow()
    executor.shutdownNow()
    mainHandler.removeCallbacks(tickerRunnable)
    unregisterNoisyReceiver()
    abandonAudioFocus()
    releasePlayers()
    mediaSession.release()
    try {
      onnxEngine?.close()
    } catch (_: Exception) {}
    onnxEngine = null
    onnxEngineInstance = null
    currentState = "idle"
    updateSnapshot()
    super.onDestroy()
  }

  private fun setupMediaSession() {
    mediaSession = MediaSessionCompat(this, "NarrationPlaybackSession").apply {
      setFlags(
        MediaSessionCompat.FLAG_HANDLES_MEDIA_BUTTONS or
          MediaSessionCompat.FLAG_HANDLES_TRANSPORT_CONTROLS,
      )
      setCallback(object : MediaSessionCompat.Callback() {
        override fun onPlay() {
          resumePlayback()
        }
        override fun onPause() {
          pausePlayback()
        }
        override fun onSkipToNext() {
          navigateSentence(1)
        }
        override fun onSkipToPrevious() {
          navigateSentence(-1)
        }
        override fun onFastForward() {
          skipTime(10_000L)
        }
        override fun onRewind() {
          skipTime(-10_000L)
        }
        override fun onSeekTo(pos: Long) {
          seekToChapterTime(pos)
        }
        override fun onStop() {
          stopPlayback()
        }
      })
      isActive = true
    }
  }

  private fun startPlayback(
    bookId: String,
    chapterId: String,
    sentenceIndex: Int,
    voiceId: String,
    expression: String,
    speed: Float,
    pageSize: Int = DEFAULT_PAGE_SIZE,
    multiVoice: Boolean = currentMultiVoice,
    startPositionMs: Long = -1L,
    targetChapterId: String? = null,
    targetSentenceIndex: Int = 0,
  ) {
    prebufferGeneration.incrementAndGet()
    onnxEngine?.cancel()
    releasePlayers()
    playWhenPrepared = true
    lastErrorMessage = null
    lastRecordedPassage = null
    recordedClips = emptyList()
    recordedClipDurationsMs = LongArray(0)
    recordedClipOffsetsMs = LongArray(0)
    recordedChapterDurationMs = 0L
    segmentDurationsMs = LongArray(0)
    segmentOffsetsMs = LongArray(0)
    chapterDurationMs = 0L
    pendingStartOffsetMs = startPositionMs.coerceAtLeast(0L)
    pendingSeekOffsetMs = -1L
    val isShortIntroReq = chapterId == com.aireader.library.BookIntroAnalyzer.SHORT_INTRO_CHAPTER_ID
    isShortIntroPlayback = isShortIntroReq
    shortIntroTargetChapterId = targetChapterId?.takeIf { it.isNotBlank() }
    shortIntroTargetSentenceIndex = targetSentenceIndex.coerceAtLeast(0)
    shortIntroTargetChapterTitle = null
    shortIntroSentences = emptyList()
    preferOriginal = if (isShortIntroReq) false else recordedPrefs.getBoolean("original-$bookId", true)
    val request = prebufferGeneration.get()
    currentState = "buffering"
    currentBookId = bookId
    currentChapterId = chapterId
    currentSentenceIndex = sentenceIndex.coerceAtLeast(0)
    totalSentencesInChapter = 0
    pagePreparationReady = 0
    pagePreparationTotal = 0
    currentVoiceId = voiceId
    currentExpression = expression
    currentMultiVoice = multiVoice
    currentSpeed = speed
    currentPageSize = pageSize.coerceIn(5, 100)
    updateSnapshot()

    executor.execute {
      try {
        val db = LibraryDatabase.get(applicationContext)
        val dao = db.libraryDao()
        val book = dao.getBook(bookId)

        var resolvedTargetChapId = targetChapterId?.takeIf { it.isNotBlank() }
        var resolvedTargetSentIdx = targetSentenceIndex.coerceAtLeast(0)
        var resolvedChapterTitle: String
        val sentences: List<com.aireader.library.SentenceEntity>
        val recordings: List<RecordedClip>

        if (isShortIntroReq) {
          val plan = com.aireader.library.BookIntroAnalyzer.analyzeBook(dao, bookId)
          if (plan == null || !plan.hasWrittenIntro || plan.shortIntroSentences.isEmpty()) {
            val fallbackChap = resolvedTargetChapId
              ?: plan?.storyStartChapterId?.takeIf { it.isNotBlank() }
              ?: dao.listChapters(bookId).firstOrNull()?.id
            val fallbackSent = if (resolvedTargetChapId != null) resolvedTargetSentIdx else (plan?.storyStartSentenceIndex ?: 0)
            if (!fallbackChap.isNullOrBlank()) {
              mainHandler.post {
                if (request == prebufferGeneration.get() && currentBookId == bookId && currentChapterId == chapterId) {
                  startPlayback(bookId, fallbackChap, fallbackSent, voiceId, expression, speed, pageSize, multiVoice)
                }
              }
              return@execute
            }
          }
          val synthetic = buildShortIntroSentences(bookId, plan?.shortIntroSentences.orEmpty())
          shortIntroSentences = synthetic
          synchronized(chapterCacheLock) {
            chapterCache = ChapterTextCache(
              chapterId,
              synthetic,
              mapOf("short-intro-block-$bookId" to "paragraph"),
            )
          }
          if (resolvedTargetChapId == null) {
            resolvedTargetChapId = plan?.storyStartChapterId?.takeIf { it.isNotBlank() }
            resolvedTargetSentIdx = plan?.storyStartSentenceIndex ?: 0
          }
          resolvedChapterTitle = "Short Intro"
          sentences = synthetic
          recordings = emptyList()
        } else {
          val chapter = dao.getChapter(bookId, chapterId)
          resolvedChapterTitle = chapter?.title ?: "Chapter"
          recordings = RecordedNarration.clips(applicationContext, book, dao).filter { it.chapter == chapterId }
          sentences = getChapterSentences(chapterId)
        }

        val clipTimings = if (recordings.isNotEmpty()) {
          computeClipTimings(applicationContext, bookId, recordings)
        } else {
          LongArray(0) to LongArray(0)
        }
        val kokoroDurations = buildKokoroDurationsArray(
          bookId = bookId,
          chapterId = chapterId,
          sentences = sentences,
          voiceId = effectiveVoiceId(voiceId),
          expression = expression,
          multiVoice = multiVoice,
        )

        mainHandler.post {
          if (request != prebufferGeneration.get() || currentBookId != bookId || currentChapterId != chapterId) return@post
          currentBookTitle = book?.title ?: "Book Narration"
          currentChapterTitle = resolvedChapterTitle
          if (isShortIntroReq) {
            shortIntroTargetChapterId = resolvedTargetChapId
            shortIntroTargetSentenceIndex = resolvedTargetSentIdx
          }
          totalSentencesInChapter = sentences.size
          applyKokoroDurations(kokoroDurations)
          recordedClips = recordings
          recordedClipDurationsMs = clipTimings.first
          recordedClipOffsetsMs = clipTimings.second
          recordedChapterDurationMs = clipTimings.first.sum()

          val clampedStart = if (sentences.isEmpty()) 0 else currentSentenceIndex.coerceIn(0, sentences.lastIndex)
          currentSentenceIndex = clampedStart
          currentPageStartIndex = clampedStart
          currentPageEndIndex = (clampedStart + currentPageSize).coerceAtMost(sentences.size)
          currentEngineMode = "kokoro"
          if (playWhenPrepared) {
            requestAudioFocus()
            registerNoisyReceiver()
          }
          if (startPositionMs >= 0L) {
            pendingStartOffsetMs = 0L
            if (preferOriginal && recordedClips.isNotEmpty()) {
              val (clipIdx, offsetInClip) = mapRecordedTimeToClip(startPositionMs)
              seekOrPlayClip(clipIdx, offsetInClip, playWhenPrepared)
            } else {
              val (targetIdx, offsetInSentence) = mapChapterTimeToSentence(startPositionMs)
              loadAndPlaySentence(targetIdx, autoPlay = playWhenPrepared, startOffsetMs = offsetInSentence)
            }
          } else {
            pendingStartOffsetMs = 0L
            if (!playRecordedSentence(currentSentenceIndex, restore = true, autoPlay = playWhenPrepared)) {
              prepareAndPlayPage(currentPageStartIndex, currentPageEndIndex, currentSentenceIndex, playWhenPrepared)
            }
          }
        }
      } catch (e: Exception) {
        mainHandler.post {
          if (request != prebufferGeneration.get()) return@post
          pendingStartOffsetMs = 0L
          currentState = "idle"
          updateSnapshot()
        }
      }
    }
  }

  private fun effectiveVoiceId(voiceId: String = currentVoiceId): String {
    return VoiceCatalog.findVoice(voiceId).id
  }

  private fun isSpeakableSentence(chapterId: String, sentenceIndex: Int): Boolean {
    val cache = chapterCache
    if (cache == null || cache.chapterId != chapterId) return true
    val sentence = cache.sentences.getOrNull(sentenceIndex) ?: return false
    val rawText = if (sentence.normalizedText.isNotBlank()) sentence.normalizedText else sentence.text
    return com.aireader.narration.TextNormalizer.normalizeForKokoro(rawText).isNotBlank()
  }

  private fun resolveSpeakableIndex(chapterId: String, startIndex: Int, direction: Int = 1): Int {
    val cache = chapterCache
    if (cache == null || cache.chapterId != chapterId || cache.sentences.isEmpty()) return startIndex
    val total = cache.sentences.size
    if (direction >= 0) {
      var idx = startIndex.coerceAtLeast(0)
      while (idx < total && !isSpeakableSentence(chapterId, idx)) {
        idx++
      }
      return idx
    } else {
      var idx = startIndex.coerceAtMost(total - 1)
      while (idx >= 0 && !isSpeakableSentence(chapterId, idx)) {
        idx--
      }
      if (idx < 0) {
        // Fallback forward if leading sentences are all decorative
        idx = 0
        while (idx < total && !isSpeakableSentence(chapterId, idx)) {
          idx++
        }
      }
      return idx
    }
  }

  private fun buildKokoroDurationsArray(
    bookId: String,
    chapterId: String,
    sentences: List<com.aireader.library.SentenceEntity>,
    voiceId: String,
    expression: String,
    multiVoice: Boolean,
  ): LongArray {
    if (sentences.isEmpty()) return LongArray(0)
    val cache = chapterCache?.takeIf { it.chapterId == chapterId }
    val blockKinds = cache?.blockKindMap ?: emptyMap()
    val durations = LongArray(sentences.size)
    for (i in sentences.indices) {
      val s = sentences[i]
      val rawText = if (s.normalizedText.isNotBlank()) s.normalizedText else s.text
      val est = estimateSentenceDurationMs(rawText)
      if (est <= 0L) {
        durations[i] = 0L
        continue
      }
      val styleKey = "${chapterId}:${i}"
      val dynamicEmotion = sentenceEmotionStyles[styleKey] ?: sentenceEmotionStyles[i.toString()]
      val cached = NarrationSynthesizer.findValidCachedTarget(
        cacheStore = cacheStore,
        bookId = bookId,
        chapterId = chapterId,
        sentences = sentences,
        blockKindMap = blockKinds,
        sentenceIndex = i,
        baseVoiceId = voiceId,
        baseExpression = expression,
        multiVoiceEnabled = multiVoice,
        explicitEmotionOverride = dynamicEmotion,
      )
      durations[i] = if (cached != null) {
        cacheStore.wavDurationMs(cached).takeIf { it > 0L } ?: est
      } else {
        est
      }
    }
    return durations
  }

  private fun applyKokoroDurations(durations: LongArray) {
    segmentDurationsMs = durations
    val (offsets, total) = computeSegmentOffsets(durations)
    segmentOffsetsMs = offsets
    chapterDurationMs = total
  }

  private fun refreshKokoroTimelineAsync(bookId: String, chapterId: String) {
    val request = prebufferGeneration.get()
    val vId = effectiveVoiceId(currentVoiceId)
    val expr = currentExpression
    val multi = currentMultiVoice
    executor.execute {
      try {
        val sentences = getChapterSentences(chapterId)
        val durations = buildKokoroDurationsArray(bookId, chapterId, sentences, vId, expr, multi)
        mainHandler.post {
          if (request == prebufferGeneration.get() && currentBookId == bookId && currentChapterId == chapterId) {
            applyKokoroDurations(durations)
            updateSnapshot()
            updateMediaSessionPlaybackState()
          }
        }
      } catch (_: Exception) {}
    }
  }

  private fun updateKokoroSegmentDuration(sentenceIndex: Int, durationMs: Long) {
    if (durationMs <= 0L || sentenceIndex !in segmentDurationsMs.indices) return
    if (segmentDurationsMs[sentenceIndex] == durationMs) return
    segmentDurationsMs[sentenceIndex] = durationMs
    val (offsets, total) = computeSegmentOffsets(segmentDurationsMs)
    segmentOffsetsMs = offsets
    chapterDurationMs = total
  }

  private fun ensureKokoroTimelineFromCache() {
    val bId = currentBookId ?: return
    val cId = currentChapterId ?: return
    val sentences = chapterCache?.takeIf { it.chapterId == cId }?.sentences ?: return
    if (segmentDurationsMs.size == sentences.size && chapterDurationMs > 0L) return
    val durations = buildKokoroDurationsArray(
      bookId = bId,
      chapterId = cId,
      sentences = sentences,
      voiceId = effectiveVoiceId(currentVoiceId),
      expression = currentExpression,
      multiVoice = currentMultiVoice,
    )
    applyKokoroDurations(durations)
  }

  private fun mapChapterTimeToSentence(targetMs: Long): Pair<Int, Long> {
    val total = totalSentencesInChapter
    if (total <= 0) return 0 to 0L
    val cId = currentChapterId ?: return 0 to 0L
    ensureKokoroTimelineFromCache()
    val firstSpeakable = resolveSpeakableIndex(cId, 0, direction = 1).coerceIn(0, total - 1)
    return mapTimeToSegment(
      durations = segmentDurationsMs,
      offsets = segmentOffsetsMs,
      targetMs = targetMs,
      fallbackIndex = firstSpeakable,
    )
  }

  private fun mapRecordedTimeToClip(targetMs: Long): Pair<Int, Int> {
    if (recordedClips.isEmpty()) return 0 to 0
    val (idx, offset) = mapTimeToSegment(
      durations = recordedClipDurationsMs,
      offsets = recordedClipOffsetsMs,
      targetMs = targetMs,
      fallbackIndex = 0,
    )
    return idx to offset.toInt()
  }

  private fun seekPlayerCompat(mp: MediaPlayer, positionMs: Long) {
    val safePos = positionMs.coerceAtLeast(0L)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      mp.seekTo(safePos, MediaPlayer.SEEK_CLOSEST)
    } else {
      mp.seekTo(safePos.toInt())
    }
  }

  private fun findCachedFileForSentence(
    bookId: String,
    chapterId: String,
    sentenceIndex: Int,
    voiceId: String = effectiveVoiceId(currentVoiceId),
    expression: String = currentExpression,
    multiVoice: Boolean = currentMultiVoice,
  ): File? {
    val cache = chapterCache
    if (cache == null || cache.chapterId != chapterId || cache.sentences.isEmpty()) return null
    val styleKey = "${chapterId}:${sentenceIndex}"
    val dynamicEmotion = sentenceEmotionStyles[styleKey] ?: sentenceEmotionStyles[sentenceIndex.toString()]
    return NarrationSynthesizer.findValidCachedTarget(
      cacheStore = cacheStore,
      bookId = bookId,
      chapterId = chapterId,
      sentences = cache.sentences,
      blockKindMap = cache.blockKindMap,
      sentenceIndex = sentenceIndex,
      baseVoiceId = voiceId,
      baseExpression = expression,
      multiVoiceEnabled = multiVoice,
      explicitEmotionOverride = dynamicEmotion,
    )
  }

  private fun prepareAndPlayPage(
    pageStart: Int,
    pageEnd: Int,
    playFromIndex: Int,
    autoPlay: Boolean = playWhenPrepared,
    startOffsetMs: Long = 0L,
  ) {
    val bId = currentBookId ?: return
    val cId = currentChapterId ?: return

    val resolvedPlayIndex = resolveSpeakableIndex(cId, playFromIndex, direction = 1)
    if (resolvedPlayIndex < 0 || (totalSentencesInChapter > 0 && resolvedPlayIndex >= totalSentencesInChapter)) {
      pendingStartOffsetMs = 0L
      pendingSeekOffsetMs = -1L
      if (autoPlay) {
        handleChapterTransition()
      } else {
        currentState = "paused"
        updateSnapshot()
        updateForegroundNotification()
        updateMediaSessionPlaybackState()
      }
      return
    }

    val effectiveOffsetMs = if (resolvedPlayIndex == playFromIndex) startOffsetMs.coerceAtLeast(0L) else 0L
    val effectivePageEnd = if (totalSentencesInChapter > 0) {
      maxOf(pageEnd, resolvedPlayIndex + currentPageSize).coerceAtMost(totalSentencesInChapter)
    } else {
      maxOf(pageEnd, resolvedPlayIndex + currentPageSize)
    }
    currentPageStartIndex = resolvedPlayIndex
    currentPageEndIndex = effectivePageEnd
    currentSentenceIndex = resolvedPlayIndex
    playWhenPrepared = autoPlay
    pendingStartOffsetMs = effectiveOffsetMs
    pendingSeekOffsetMs = -1L

    val vId = effectiveVoiceId(currentVoiceId)
    val expr = currentExpression
    val multiVoice = currentMultiVoice

    // Check which speakable sentences in [resolvedPlayIndex, effectivePageEnd) are missing from cache
    val missingIndices = mutableListOf<Int>()
    for (i in resolvedPlayIndex until effectivePageEnd) {
      if (!isSpeakableSentence(cId, i)) continue
      if (findCachedFileForSentence(bId, cId, i, vId, expr, multiVoice) == null) {
        missingIndices.add(i)
      }
    }

    // Fast path: If the requested sentence is ALREADY cached, play/prepare it immediately with 0 delay!
    val firstFile = findCachedFileForSentence(bId, cId, resolvedPlayIndex, vId, expr, multiVoice)
    if (firstFile != null) {
      pagePreparationReady = 0
      pagePreparationTotal = 0
      lastErrorMessage = null
      playSentenceAudio(firstFile, resolvedPlayIndex, autoPlay, effectiveOffsetMs)

      // Pre-buffer any remaining uncached sentences on this page in the background
      if (missingIndices.isNotEmpty()) {
        val currentGen = prebufferGeneration.incrementAndGet()
        prebufferExecutor.execute {
          try {
            for (missingIdx in missingIndices) {
              if (prebufferGeneration.get() != currentGen) return@execute
              val synth = synthesizeSentence(
                bId,
                cId,
                missingIdx,
                vId,
                expr,
                multiVoice,
                isCancelled = { prebufferGeneration.get() != currentGen },
              )
              if (synth == null || !cacheStore.isValidWav(synth)) break
              // Arm gapless nextPlayer only when activePlayer is already prepared and playing
              val upcomingSpeakable = resolveSpeakableIndex(cId, currentSentenceIndex + 1, direction = 1)
              if (missingIdx == upcomingSpeakable) {
                mainHandler.post {
                  if (prebufferGeneration.get() == currentGen &&
                    activePlayerPrepared &&
                    currentState == "playing" &&
                    nextPreparedSentenceIndex != missingIdx
                  ) {
                    prepareNextSentence(missingIdx)
                  }
                }
              }
            }
            if (prebufferGeneration.get() == currentGen) {
              prebufferPage(effectivePageEnd, currentPageSize)
            }
          } catch (_: Exception) {}
        }
      } else {
        prebufferPage(effectivePageEnd, currentPageSize)
      }
      return
    }

    // Slow path: resolvedPlayIndex needs synthesis. Synthesize it FIRST and play/prepare as soon as it's ready!
    val currentGen = prebufferGeneration.incrementAndGet()
    currentState = if (autoPlay) "buffering" else "paused"
    pagePreparationTotal = missingIndices.size.coerceAtLeast(1)
    pagePreparationReady = 0
    updateSnapshot()
    updateForegroundNotification()
    updateMediaSessionPlaybackState()

    prebufferExecutor.execute {
      try {
        // Ensure resolvedPlayIndex is synthesized first
        val orderedIndices = if (missingIndices.contains(resolvedPlayIndex)) {
          listOf(resolvedPlayIndex) + missingIndices.filter { it != resolvedPlayIndex }
        } else {
          missingIndices
        }

        var firstPlayed = false
        var firstFailed = false

        for (missingIdx in orderedIndices) {
          if (prebufferGeneration.get() != currentGen) {
            return@execute
          }
          val synth = synthesizeSentence(
            bId,
            cId,
            missingIdx,
            vId,
            expr,
            multiVoice,
            isCancelled = { prebufferGeneration.get() != currentGen },
          )
          if (synth == null || !cacheStore.isValidWav(synth)) {
            if (missingIdx == resolvedPlayIndex) {
              firstFailed = true
              break
            }
            continue
          }

          if (missingIdx == resolvedPlayIndex && !firstPlayed) {
            firstPlayed = true
            val readyFile = findCachedFileForSentence(bId, cId, resolvedPlayIndex, vId, expr, multiVoice)
            if (readyFile != null) {
              mainHandler.post {
                if (prebufferGeneration.get() == currentGen && currentBookId == bId && currentChapterId == cId) {
                  lastErrorMessage = null
                  playSentenceAudio(readyFile, resolvedPlayIndex, playWhenPrepared, effectiveOffsetMs)
                }
              }
            } else {
              firstFailed = true
              break
            }
          } else {
            mainHandler.post {
              if (prebufferGeneration.get() == currentGen) {
                val upcomingSpeakable = resolveSpeakableIndex(cId, currentSentenceIndex + 1, direction = 1)
                if (missingIdx == upcomingSpeakable &&
                  activePlayerPrepared &&
                  currentState == "playing" &&
                  nextPreparedSentenceIndex != missingIdx
                ) {
                  prepareNextSentence(missingIdx)
                }
                if (pagePreparationTotal > 0) {
                  pagePreparationReady = (pagePreparationReady + 1).coerceAtMost(pagePreparationTotal)
                  updateSnapshot()
                  updateForegroundNotification()
                }
              }
            }
          }
        }

        if (firstFailed) {
          mainHandler.post {
            if (prebufferGeneration.get() == currentGen && currentBookId == bId && currentChapterId == cId) {
              currentState = "error"
              if (lastErrorMessage == null) {
                lastErrorMessage = "Audio generation failed for sentence ${resolvedPlayIndex + 1}."
              }
              updateSnapshot()
              updateForegroundNotification()
              updateMediaSessionPlaybackState()
            }
          }
        } else if (prebufferGeneration.get() == currentGen) {
          // Page prebuffering complete, start next page prebuffer
          prebufferPage(effectivePageEnd, currentPageSize)
        }
      } catch (e: Exception) {
        mainHandler.post {
          if (prebufferGeneration.get() == currentGen) {
            currentState = "error"
            lastErrorMessage = e.message ?: "Page preparation encountered an error."
            updateSnapshot()
            updateForegroundNotification()
            updateMediaSessionPlaybackState()
          }
        }
      }
    }
  }

  private fun loadAndPlaySentence(
    index: Int,
    autoPlay: Boolean = playWhenPrepared,
    startOffsetMs: Long = 0L,
  ) {
    playWhenPrepared = autoPlay
    pendingStartOffsetMs = startOffsetMs.coerceAtLeast(0L)
    pendingSeekOffsetMs = -1L
    if (autoPlay) {
      requestAudioFocus()
      registerNoisyReceiver()
    }
    if (playRecordedSentence(index, restore = false, autoPlay = autoPlay, startOffsetMs = startOffsetMs)) return
    currentEngineMode = "kokoro"
    val total = totalSentencesInChapter
    val pageEnd = if (total > 0) {
      (index + currentPageSize).coerceAtMost(total)
    } else {
      index + currentPageSize
    }
    currentPageStartIndex = index
    currentPageEndIndex = pageEnd
    prepareAndPlayPage(currentPageStartIndex, currentPageEndIndex, index, autoPlay, startOffsetMs)
  }

  private fun clipIndexForSentence(sentence: Int): Int {
    if (recordedClips.isEmpty()) return -1
    val index = recordedClips.indexOfFirst { it.last >= sentence }
    return if (index >= 0) index else recordedClips.lastIndex
  }

  private fun playRecordedSentence(
    sentence: Int,
    restore: Boolean = false,
    autoPlay: Boolean = true,
    startOffsetMs: Long = 0L,
  ): Boolean {
    if (!preferOriginal || recordedClips.isEmpty()) return false
    val index = clipIndexForSentence(sentence)
    val book = currentBookId ?: return false
    val saved = recordedPrefs.getInt("clip-$book", -1)
    val savedClip = recordedClips.getOrNull(saved)
    val resume = restore && savedClip != null && savedClip.chapter == recordedPrefs.getString("chapter-$book", null) &&
      sentence in savedClip.first..savedClip.last
    seekOrPlayClip(
      index = if (resume) saved else index,
      offset = if (resume) recordedPrefs.getInt("offset-$book", 0) else startOffsetMs.coerceAtLeast(0L).toInt(),
      autoPlay = autoPlay,
    )
    return true
  }

  private fun seekOrPlayClip(index: Int, offset: Int = 0, autoPlay: Boolean = true) {
    if (index !in recordedClips.indices) return
    val targetClip = recordedClips[index]
    val activeClip = recordedClips.getOrNull(recordedIndex)
    val player = activePlayer
    if (player != null && activePlayerPrepared && recordedReady && activeClip?.track == targetClip.track) {
      val dur = runCatching { player.duration }.getOrDefault(-1)
      if (dur > 0 && targetClip.begin < dur) {
        val end = if (targetClip.end < 0) dur else minOf(targetClip.end, dur)
        if (targetClip.begin < end) {
          val target = (targetClip.begin.toLong() + offset)
            .coerceIn(targetClip.begin.toLong(), (end - 1).coerceAtLeast(targetClip.begin).toLong())
          val clampedOffsetInClip = (target - targetClip.begin.toLong()).coerceAtLeast(0L)
          mainHandler.removeCallbacks(clipBoundary)
          recordedIndex = index
          currentEngineMode = "original"
          currentSentenceIndex = targetClip.first
          playWhenPrepared = autoPlay
          speedChangedWhilePaused = false
          lastErrorMessage = null
          pendingStartOffsetMs = clampedOffsetInClip
          pendingSeekOffsetMs = clampedOffsetInClip
          currentState = if (autoPlay) "playing" else "paused"
          updateSnapshot()
          player.setOnSeekCompleteListener { mp ->
            mp.setOnSeekCompleteListener(null)
            if (mp !== activePlayer || !recordedReady) return@setOnSeekCompleteListener
            pendingStartOffsetMs = 0L
            pendingSeekOffsetMs = -1L
            applySpeedToPlayer(mp, currentSpeed)
            if (playWhenPrepared) {
              if (!mp.isPlaying) mp.start()
              currentState = "playing"
              mainHandler.removeCallbacks(tickerRunnable)
              mainHandler.post(tickerRunnable)
              scheduleClipBoundary()
            } else {
              if (mp.isPlaying) mp.pause()
              currentState = "paused"
            }
            saveRecordingPosition()
            updateSnapshot()
            updateForegroundNotification()
            updateMediaSessionPlaybackState()
          }
          seekPlayerCompat(player, target)
          return
        }
      }
    }
    playClip(index, offset, autoPlay)
  }

  private fun playClip(index: Int, offset: Int = 0, autoPlay: Boolean = true) {
    val clip = recordedClips[index]
    val book = currentBookId ?: return
    val request = prebufferGeneration.incrementAndGet()
    releasePlayers()
    recordedIndex = index
    currentEngineMode = "original"
    currentSentenceIndex = clip.first
    playWhenPrepared = autoPlay
    pendingStartOffsetMs = offset.toLong().coerceAtLeast(0L)
    pendingSeekOffsetMs = -1L
    currentState = if (autoPlay) "buffering" else "paused"
    pagePreparationTotal = 0
    pagePreparationReady = 0
    lastErrorMessage = null
    updateSnapshot()
    updateMediaSessionPlaybackState()
    fun failed() {
      if (request != prebufferGeneration.get()) return
      pendingStartOffsetMs = 0L
      pendingSeekOffsetMs = -1L
      releasePlayers(clearRecordedIndex = false)
      currentState = "error"
      lastErrorMessage = "This recording could not be played. Choose an AI voice to listen to this chapter."
      updateSnapshot()
      updateMediaSessionPlaybackState()
      updateForegroundNotification()
    }
    executor.execute {
      try {
        val file = RecordedNarration.trackFile(applicationContext, book, clip.track)
        mainHandler.post {
          if (request != prebufferGeneration.get()) return@post
          try {
            val player = MediaPlayer()
            activePlayerPrepared = false
            activePlayer = player
            player.setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
              .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            player.setDataSource(file.absolutePath)
            player.setOnPreparedListener { mp ->
              if (mp !== activePlayer) return@setOnPreparedListener
              activePlayerPrepared = true
              val end = if (clip.end < 0) mp.duration else minOf(clip.end, mp.duration)
              if (clip.begin >= end) { failed(); return@setOnPreparedListener }
              val clipDur = (end - clip.begin).toLong().coerceAtLeast(200L)
              if (index in recordedClipDurationsMs.indices && recordedClipDurationsMs[index] != clipDur) {
                recordedClipDurationsMs[index] = clipDur
                val (offsets, total) = computeSegmentOffsets(recordedClipDurationsMs)
                recordedClipOffsetsMs = offsets
                recordedChapterDurationMs = total
              }
              fun beginPlayback() {
                if (mp !== activePlayer) return
                recordedReady = true
                pendingStartOffsetMs = 0L
                pendingSeekOffsetMs = -1L
                if (playWhenPrepared) {
                  if (kotlin.math.abs(currentSpeed - 1.0f) > 0.01f) {
                    applySpeedToPlayer(mp, currentSpeed)
                  }
                  speedChangedWhilePaused = false
                  mp.start()
                  currentState = "playing"
                  saveRecordingPosition()
                  updateSnapshot()
                  updateForegroundNotification()
                  updateMediaSessionPlaybackState()
                  mainHandler.removeCallbacks(tickerRunnable)
                  mainHandler.post(tickerRunnable)
                  scheduleClipBoundary()
                } else {
                  if (mp.isPlaying) mp.pause()
                  currentState = "paused"
                  saveRecordingPosition()
                  updateSnapshot()
                  updateForegroundNotification()
                  updateMediaSessionPlaybackState()
                }
              }
              val target = (clip.begin.toLong() + offset).coerceIn(clip.begin.toLong(), (end - 1).toLong())
              if (target == 0L) beginPlayback() else {
                pendingSeekOffsetMs = (target - clip.begin.toLong()).coerceAtLeast(0L)
                mp.setOnSeekCompleteListener { seekMp ->
                  seekMp.setOnSeekCompleteListener(null)
                  beginPlayback()
                }
                seekPlayerCompat(mp, target)
              }
            }
            player.setOnCompletionListener { if (it === activePlayer) advanceRecording(finishedFile = true) }
            player.setOnErrorListener { mp, _, _ -> if (mp === activePlayer) failed(); true }
            player.prepareAsync()
          } catch (_: Exception) { failed() }
        }
      } catch (_: Exception) { mainHandler.post { failed() } }
    }
  }

  private fun scheduleClipBoundary() {
    mainHandler.removeCallbacks(clipBoundary)
    if (!recordedReady || !activePlayerPrepared || currentState != "playing") return
    val clip = recordedClips.getOrNull(recordedIndex) ?: return
    val player = activePlayer ?: return
    val dur = runCatching { player.duration }.getOrDefault(-1)
    if (clip.end >= 0 && dur > 0 && clip.end < dur) {
      val delay = ((clip.end - player.currentPosition) / currentSpeed).toLong().coerceAtLeast(1)
      mainHandler.postDelayed(clipBoundary, delay)
    }
  }

  private fun advanceRecording(finishedFile: Boolean = false) {
    val clip = recordedClips.getOrNull(recordedIndex) ?: return
    val player = activePlayer ?: return
    if (!recordedReady || !activePlayerPrepared || currentState != "playing") return
    if (!finishedFile && player.currentPosition + 8 < clip.end) { scheduleClipBoundary(); return }
    val next = recordedClips.getOrNull(recordedIndex + 1)
    if (next == null) {
      recordedPrefs.edit().remove("clip-$currentBookId").apply()
      releasePlayers()
      if (sleepTimerEndOfChapter) stopPlayback() else handleChapterTransition()
    } else if (!finishedFile && next.track == clip.track && kotlin.math.abs(next.begin - clip.end) <= 12) {
      recordedIndex++
      currentSentenceIndex = next.first
      saveRecordingPosition()
      updateSnapshot()
      scheduleClipBoundary()
    } else playClip(recordedIndex + 1, 0, true)
  }

  private fun checkpoint() {
    val book = currentBookId ?: return
    val chapter = currentChapterId ?: return
    if (!activePlayerPrepared || isShortIntroPlayback || recordedReady) return
    val index = currentSentenceIndex
    val offset = currentSegmentPosMs().coerceAtLeast(0L)
    lastCheckpoint = android.os.SystemClock.elapsedRealtime()
    executor.execute {
      runCatching { com.aireader.library.LibraryActions.saveReadingPosition(
        LibraryDatabase.get(applicationContext), book, chapter, index, offset
      ) }
    }
  }

  private fun saveRecordingPosition() {
    val book = currentBookId ?: return
    val clip = recordedClips.getOrNull(recordedIndex) ?: return
    if (!recordedReady || !activePlayerPrepared) return
    val curPos = runCatching { activePlayer?.currentPosition }.getOrNull() ?: return
    val offset = curPos - clip.begin
    lastCheckpoint = android.os.SystemClock.elapsedRealtime()
    val passage = clip.chapter to clip.first
    if (lastRecordedPassage != passage || currentState == "playing") {
      lastRecordedPassage = passage
      executor.execute {
        runCatching { com.aireader.library.LibraryActions.saveReadingPosition(
          LibraryDatabase.get(applicationContext), book, clip.chapter, clip.first, offset.coerceAtLeast(0).toLong()
        ) }
      }
    }
    recordedPrefs.edit().putString("chapter-$book", clip.chapter).putInt("clip-$book", recordedIndex)
      .putInt("offset-$book", offset.coerceAtLeast(0)).apply()
  }

  private fun playSentenceAudio(
    file: File,
    sentenceIndex: Int,
    autoPlay: Boolean = playWhenPrepared,
    startOffsetMs: Long = 0L,
  ) {
    try {
      releasePlayers()
      currentSentenceIndex = sentenceIndex
      playWhenPrepared = autoPlay
      pendingStartOffsetMs = startOffsetMs.coerceAtLeast(0L)
      pendingSeekOffsetMs = -1L
      if (!autoPlay) {
        currentState = "paused"
        updateSnapshot()
      }
      val player = MediaPlayer().apply {
        setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build(),
        )
        setDataSource(file.absolutePath)
        setOnPreparedListener { mp ->
          if (mp !== activePlayer) return@setOnPreparedListener
          activePlayerPrepared = true
          val safeDur = runCatching { mp.duration.toLong() }.getOrDefault(0L)
          if (safeDur > 0L) {
            updateKokoroSegmentDuration(sentenceIndex, safeDur)
          }
          fun finishPrepared() {
            if (mp !== activePlayer) return
            pendingStartOffsetMs = 0L
            pendingSeekOffsetMs = -1L
            if (playWhenPrepared) {
              if (kotlin.math.abs(currentSpeed - 1.0f) > 0.01f) {
                applySpeedToPlayer(mp, currentSpeed)
              }
              speedChangedWhilePaused = false
              mp.start()
              currentState = "playing"
              pagePreparationReady = 0
              pagePreparationTotal = 0
              updateSnapshot()
              updateForegroundNotification()
              updateMediaSessionPlaybackState()
              mainHandler.removeCallbacks(tickerRunnable)
              mainHandler.post(tickerRunnable)

              // Prepare next sentence for gapless hardware hand-off!
              prepareUpcomingSentence(sentenceIndex)
            } else {
              speedChangedWhilePaused = kotlin.math.abs(currentSpeed - 1.0f) > 0.01f
              if (mp.isPlaying) mp.pause()
              currentState = "paused"
              pagePreparationReady = 0
              pagePreparationTotal = 0
              updateSnapshot()
              updateForegroundNotification()
              updateMediaSessionPlaybackState()
            }
          }
          val clampedOffset = if (safeDur > 250L) startOffsetMs.coerceIn(0L, safeDur - 200L) else 0L
          if (clampedOffset > 0L) {
            pendingSeekOffsetMs = clampedOffset
            mp.setOnSeekCompleteListener { seekMp ->
              seekMp.setOnSeekCompleteListener(null)
              finishPrepared()
            }
            seekPlayerCompat(mp, clampedOffset)
          } else {
            finishPrepared()
          }
        }
        setOnCompletionListener { mp ->
          if (mp !== activePlayer) return@setOnCompletionListener
          handleSentenceTransition(sentenceIndex)
        }
        setOnErrorListener { mp, _, _ ->
          if (mp !== activePlayer) return@setOnErrorListener true
          activePlayerPrepared = false
          pendingStartOffsetMs = 0L
          pendingSeekOffsetMs = -1L
          currentState = "paused"
          updateSnapshot()
          updateForegroundNotification()
          updateMediaSessionPlaybackState()
          true
        }
        prepareAsync()
      }
      activePlayer = player
    } catch (e: Exception) {
      activePlayerPrepared = false
      pendingStartOffsetMs = 0L
      pendingSeekOffsetMs = -1L
      currentState = "paused"
      updateSnapshot()
    }
  }

  private fun prepareNextSentence(nextIndex: Int) {
    val bId = currentBookId ?: return
    val cId = currentChapterId ?: return
    if (!activePlayerPrepared || activePlayer == null || currentState != "playing") {
      nextPreparedSentenceIndex = -1
      return
    }
    val resolvedNext = resolveSpeakableIndex(cId, nextIndex, direction = 1)
    val total = totalSentencesInChapter
    if (resolvedNext < 0 || (total > 0 && resolvedNext >= total)) {
      nextPreparedSentenceIndex = -1
      return
    }

    val cached = findCachedFileForSentence(bId, cId, resolvedNext)
    if (cached != null && cacheStore.isValidWav(cached)) {
      try {
        releaseNextPlayer()
        val np = MediaPlayer().apply {
          setAudioAttributes(
            AudioAttributes.Builder()
              .setUsage(AudioAttributes.USAGE_MEDIA)
              .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
              .build(),
          )
          setDataSource(cached.absolutePath)
          setOnPreparedListener { preparedMp ->
            if (preparedMp !== nextPlayer || activePlayer == null || !activePlayerPrepared || currentState != "playing") {
              runCatching {
                preparedMp.setOnPreparedListener(null)
                preparedMp.setOnCompletionListener(null)
                preparedMp.setOnErrorListener(null)
                preparedMp.reset()
                preparedMp.release()
              }
              return@setOnPreparedListener
            }
            try {
              activePlayer?.setNextMediaPlayer(preparedMp)
              nextPreparedSentenceIndex = resolvedNext
            } catch (_: Exception) {
              nextPreparedSentenceIndex = -1
            }
          }
          setOnCompletionListener { mp ->
            if (mp !== activePlayer) return@setOnCompletionListener
            handleSentenceTransition(resolvedNext)
          }
          setOnErrorListener { mp, _, _ ->
            if (mp === nextPlayer) {
              nextPreparedSentenceIndex = -1
              nextPlayer = null
            } else if (mp === activePlayer) {
              activePlayerPrepared = false
              currentState = "paused"
              updateSnapshot()
              updateForegroundNotification()
              updateMediaSessionPlaybackState()
            }
            true
          }
          prepareAsync()
        }
        nextPlayer = np
      } catch (_: Exception) {
        nextPreparedSentenceIndex = -1
      }
    } else {
      nextPreparedSentenceIndex = -1
    }
  }

  private fun handleSentenceTransition(completedIndex: Int) {
    if (currentState != "playing" || completedIndex != currentSentenceIndex) {
      return
    }
    if (sleepTimerEndOfChapter && completedIndex >= totalSentencesInChapter - 1) {
      stopPlayback()
      return
    }

    val bId = currentBookId ?: return
    val cId = currentChapterId ?: return
    val nextIndex = resolveSpeakableIndex(cId, completedIndex + 1, direction = 1)
    if (totalSentencesInChapter > 0 && nextIndex >= totalSentencesInChapter) {
      if (sleepTimerEndOfChapter) {
        stopPlayback()
      } else {
        handleChapterTransition()
      }
      return
    }

    // Case A: Hardware gapless handoff succeeded
    if (nextPreparedSentenceIndex == nextIndex && nextPlayer != null) {
      val oldActive = activePlayer
      activePlayer = nextPlayer
      activePlayerPrepared = true
      nextPlayer = null
      nextPreparedSentenceIndex = -1
      releasePlayerSafely(oldActive)

      if (kotlin.math.abs(currentSpeed - 1.0f) > 0.01f) {
        activePlayer?.let { applySpeedToPlayer(it, currentSpeed) }
      }

      currentSentenceIndex = nextIndex
      currentState = "playing"
      pendingStartOffsetMs = 0L
      pendingSeekOffsetMs = -1L
      val nextDur = runCatching { activePlayer?.duration?.toLong() }.getOrNull() ?: 0L
      if (nextDur > 0L) {
        updateKokoroSegmentDuration(nextIndex, nextDur)
      }
      pagePreparationReady = 0
      pagePreparationTotal = 0
      updateSnapshot()
      updateForegroundNotification()
      updateMediaSessionPlaybackState()

      prepareNextSentence(nextIndex + 1)
      if (nextIndex >= currentPageEndIndex) {
        val total = totalSentencesInChapter
        currentPageStartIndex = nextIndex
        currentPageEndIndex = if (total > 0) (nextIndex + currentPageSize).coerceAtMost(total) else nextIndex + currentPageSize
        prebufferPage(currentPageEndIndex, currentPageSize)
      }
      return
    }

    // Case B: nextIndex is within current page
    if (nextIndex < currentPageEndIndex) {
      val nextFile = findCachedFileForSentence(bId, cId, nextIndex)
      if (nextFile != null) {
        playSentenceAudio(nextFile, nextIndex, true)
        return
      } else {
        prepareAndPlayPage(currentPageStartIndex, currentPageEndIndex, nextIndex, true)
        return
      }
    }

    // Case C: Transition to the NEXT PAGE!
    val newPageStart = nextIndex
    val total = totalSentencesInChapter
    val newPageEnd = if (total > 0) {
      (newPageStart + currentPageSize).coerceAtMost(total)
    } else {
      newPageStart + currentPageSize
    }
    currentPageStartIndex = newPageStart
    currentPageEndIndex = newPageEnd

    val nextFile = findCachedFileForSentence(bId, cId, nextIndex)
    if (nextFile != null) {
      playSentenceAudio(nextFile, nextIndex, true)
      prebufferPage(newPageEnd, currentPageSize)
    } else {
      prepareAndPlayPage(newPageStart, newPageEnd, nextIndex, true)
    }
  }

  private fun handleChapterTransition() {
    val bId = currentBookId ?: return
    val finishedChapter = currentChapterId ?: return
    if (isShortIntroPlayback) {
      val nextChapId = shortIntroTargetChapterId
      val nextSentIdx = shortIntroTargetSentenceIndex
      val request = prebufferGeneration.get()
      if (!nextChapId.isNullOrBlank()) {
        mainHandler.post {
          if (request == prebufferGeneration.get() && bId == currentBookId && finishedChapter == currentChapterId) {
            startPlayback(
              bId,
              nextChapId,
              nextSentIdx,
              currentVoiceId,
              currentExpression,
              currentSpeed,
              currentPageSize,
              currentMultiVoice,
            )
          }
        }
        return
      }
    }
    val request = prebufferGeneration.get()
    trackListening(true)
    checkpoint()
    executor.execute {
      try {
        val db = LibraryDatabase.get(applicationContext)
        val chapters = db.libraryDao().listChapters(bId)
        val currentIdx = chapters.indexOfFirst { it.id == finishedChapter }
        if (currentIdx in 0 until chapters.size - 1) {
          val nextChap = chapters[currentIdx + 1]
          mainHandler.post {
            if (request == prebufferGeneration.get() && bId == currentBookId && finishedChapter == currentChapterId) startPlayback(bId, nextChap.id, 0, currentVoiceId, currentExpression, currentSpeed, currentPageSize, currentMultiVoice)
          }
        } else {
          // Book finished
          if (currentIdx >= 0 && request == prebufferGeneration.get()) {
            db.libraryDao().markProgress(bId, 100, System.currentTimeMillis())
            com.aireader.AutoBackup.enqueue(applicationContext)
          }
          mainHandler.post { finishBookPlayback(request, bId, finishedChapter) }
        }
      } catch (error: Exception) {
        Log.e("NarrationPlaybackService", "Could not finish chapter", error)
        mainHandler.post { finishBookPlayback(request, bId, finishedChapter) }
      }
    }
  }

  private fun finishBookPlayback(request: Int, book: String, chapter: String) {
    if (request != prebufferGeneration.get() || book != currentBookId || chapter != currentChapterId) return
    // A completed background session must not start another foreground service.
    prebufferGeneration.incrementAndGet()
    playWhenPrepared = false
    isSleepTimerActive = false
    sleepTimerEndTimeMs = 0L
    sleepTimerEndOfChapter = false
    mainHandler.removeCallbacks(tickerRunnable)
    currentState = "ended"
    updateSnapshot()
    updateMediaSessionPlaybackState()
    stopForeground(true)
    stopSelf()
  }

  private fun prebufferPage(startIndex: Int, count: Int = currentPageSize) {
    val bId = currentBookId ?: return
    val cId = currentChapterId ?: return
    val vId = effectiveVoiceId(currentVoiceId)
    val expr = currentExpression
    val multiVoice = currentMultiVoice
    val total = totalSentencesInChapter
    if (total <= 0) return

    val reserve = if (currentSpeed > 1.2f) (count * currentSpeed).toInt().coerceAtMost(24) else count
    val targetEnd = (startIndex + reserve).coerceAtMost(total)
    if (startIndex >= targetEnd) return

    val currentGen = prebufferGeneration.get()

    prebufferExecutor.execute {
      try {
        for (i in startIndex until targetEnd) {
          if (prebufferGeneration.get() != currentGen) {
            break
          }
          if (!isSpeakableSentence(cId, i)) {
            continue
          }
          val cached = findCachedFileForSentence(bId, cId, i, vId, expr, multiVoice)
          if (cached == null) {
            val synth = synthesizeSentence(
              bId,
              cId,
              i,
              vId,
              expr,
              multiVoice,
              isCancelled = { prebufferGeneration.get() != currentGen },
            )
            if (synth == null) {
              break
            }
          }
        }
      } catch (_: Exception) { }
    }
  }

  private fun getChapterSentences(chapterId: String): List<com.aireader.library.SentenceEntity> {
    if (chapterId == com.aireader.library.BookIntroAnalyzer.SHORT_INTRO_CHAPTER_ID) {
      val introList = shortIntroSentences
      if (introList.isNotEmpty()) {
        synchronized(chapterCacheLock) {
          val bId = currentBookId.orEmpty()
          if (chapterCache?.chapterId != chapterId || sentenceCacheInvalidated) {
            sentenceCacheInvalidated = false
            chapterCache = ChapterTextCache(chapterId, introList, mapOf("short-intro-block-$bId" to "paragraph"))
          }
        }
        return introList
      }
    }
    val existing = chapterCache
    if (!sentenceCacheInvalidated && existing != null && existing.chapterId == chapterId && existing.sentences.isNotEmpty()) {
      return existing.sentences
    }
    synchronized(chapterCacheLock) {
      val current = chapterCache
      if (!sentenceCacheInvalidated && current != null && current.chapterId == chapterId && current.sentences.isNotEmpty()) {
        return current.sentences
      }
      sentenceCacheInvalidated = false
      val db = LibraryDatabase.get(applicationContext)
      val dao = db.libraryDao()
      val list = dao.chapterSentences(chapterId)
      val blocks = dao.chapterBlocks(chapterId)
      val blockKinds = NarrationSynthesizer.buildBlockKindMap(blocks)
      chapterCache = ChapterTextCache(chapterId, list, blockKinds)
      return list
    }
  }

  private fun synthesizeSentence(
    bookId: String,
    chapterId: String,
    sentenceIndex: Int,
    voiceId: String,
    expression: String,
    multiVoice: Boolean = currentMultiVoice,
    isCancelled: () -> Boolean = { false },
  ): File? {
    if (isCancelled()) return null

    val sentences = getChapterSentences(chapterId)
    val blockKinds = chapterCache?.takeIf { it.chapterId == chapterId }?.blockKindMap ?: emptyMap()
    if (sentenceIndex < 0 || sentenceIndex >= sentences.size) return null

    if (!modelStore.isInstalled() && com.aireader.SpeechOptions.cloud(applicationContext, bookId) == null) {
      lastErrorMessage = "Kokoro voice model is not installed. Download it in Model Setup."
      return null
    }

    val styleKey = "${chapterId}:${sentenceIndex}"
    val dynamicEmotion = sentenceEmotionStyles[styleKey] ?: sentenceEmotionStyles[sentenceIndex.toString()]
    val selectedVoice = VoiceCatalog.findVoice(voiceId)

    try {
      val mode = NarrationEngineModule.readPerformanceMode(applicationContext)
      val threads = NarrationEngineModule.threadsForMode(mode)
      val kokoroEngine = (onnxEngine ?: KokoroOnnxEngine(modelStore, threads).also {
        onnxEngine = it
        onnxEngineInstance = it
        mainHandler.post { updateSnapshot() }
      }).apply {
        updateThreadCount(threads)
      }

      val targetFile = NarrationSynthesizer.synthesizeSentenceToCache(
        engine = kokoroEngine,
        cacheStore = cacheStore,
        bookId = bookId,
        chapterId = chapterId,
        sentences = sentences,
        blockKindMap = blockKinds,
        sentenceIndex = sentenceIndex,
        baseVoiceId = selectedVoice.id,
        baseExpression = expression,
        multiVoiceEnabled = multiVoice,
        explicitEmotionOverride = dynamicEmotion,
        isCancelled = isCancelled,
      )

      if (isCancelled()) return null
      if (targetFile != null && cacheStore.isValidWav(targetFile)) {
        lastErrorMessage = null
        val wavDur = cacheStore.wavDurationMs(targetFile)
        if (wavDur > 0L) {
          mainHandler.post { updateKokoroSegmentDuration(sentenceIndex, wavDur) }
        }
        return targetFile
      } else {
        lastErrorMessage = "Kokoro generation produced invalid audio."
        return null
      }
    } catch (e: Exception) {
      Log.e("NarrationPlaybackService", "Kokoro generation failed: ${e.message}", e)
      lastErrorMessage = "Kokoro engine error: ${e.message}"
      return null
    }
  }

  private var pausedAt = 0L

  private fun pausePlayback() {
    if (currentState == "playing") pausedAt = android.os.SystemClock.elapsedRealtime()
    trackListening(true)
    checkpoint()
    com.aireader.AutoBackup.enqueue(applicationContext)
    playWhenPrepared = false
    saveRecordingPosition()
    mainHandler.removeCallbacks(clipBoundary)
    if (currentState == "buffering" && recordedIndex >= 0) {
      prebufferGeneration.incrementAndGet()
      onnxEngine?.cancel()
      releasePlayers(clearRecordedIndex = false)
    }
    if (activePlayerPrepared) {
      activePlayer?.let {
        if (it.isPlaying) {
          it.pause()
        }
      }
    }
    currentState = "paused"
    updateSnapshot()
    updateForegroundNotification()
    updateMediaSessionPlaybackState()
  }

  private fun resumePlayback() {
    val rewind = currentState == "paused" && pausedAt != 0L &&
      android.os.SystemClock.elapsedRealtime() - pausedAt >= 60000L && activePlayerPrepared
    pausedAt = 0L
    playWhenPrepared = true
    if (rewind) {
      requestAudioFocus()
      registerNoisyReceiver()
      currentState = "playing"
      skipTime(-5000L)
      if (!activePlayerPrepared) return
    }
    val player = activePlayer
    if ((currentState == "paused" || rewind) && player != null && activePlayerPrepared) {
      requestAudioFocus()
      registerNoisyReceiver()
      val needsSpeedApply = speedChangedWhilePaused || kotlin.math.abs(currentSpeed - 1.0f) > 0.01f
      val shouldFlushSeek = speedChangedWhilePaused
      speedChangedWhilePaused = false
      currentState = "playing"
      if (shouldFlushSeek) {
        flushActivePlayerSpeedAndSeek(player, flushSeek = true)
      } else {
        if (needsSpeedApply) {
          applySpeedToPlayer(player, currentSpeed)
        }
        if (!player.isPlaying) {
          player.start()
        }
        prepareUpcomingSentence(currentSentenceIndex)
        scheduleClipBoundary()
        updateSnapshot()
        updateForegroundNotification()
        updateMediaSessionPlaybackState()
      }
      mainHandler.removeCallbacks(tickerRunnable)
      mainHandler.post(tickerRunnable)
    } else if (currentBookId != null && currentChapterId != null) {
      loadAndPlaySentence(currentSentenceIndex, autoPlay = true, startOffsetMs = pendingStartOffsetMs)
    }
  }

  private fun stopPlayback() {
    trackListening(true)
    checkpoint()
    com.aireader.AutoBackup.enqueue(applicationContext)
    playWhenPrepared = false
    pendingStartOffsetMs = 0L
    pendingSeekOffsetMs = -1L
    saveRecordingPosition()
    prebufferGeneration.incrementAndGet()
    onnxEngine?.cancel()
    releasePlayers()
    try {
      onnxEngine?.close()
    } catch (_: Exception) {}
    onnxEngine = null
    onnxEngineInstance = null
    currentState = "idle"
    isShortIntroPlayback = false
    shortIntroTargetChapterId = null
    shortIntroTargetSentenceIndex = 0
    shortIntroTargetChapterTitle = null
    isSleepTimerActive = false
    sleepTimerEndTimeMs = 0L
    sleepTimerEndOfChapter = false
    updateSnapshot()
    updateMediaSessionPlaybackState()
    stopForeground(true)
    stopSelf()
  }

  private fun navigateSentence(direction: Int) {
    if (direction == 0) return
    val shouldAutoPlay = currentState != "paused"
    playWhenPrepared = shouldAutoPlay
    prebufferGeneration.incrementAndGet()
    onnxEngine?.cancel()

    if (preferOriginal && recordedClips.isNotEmpty()) {
      val curClipIdx = if (recordedIndex in recordedClips.indices) recordedIndex else clipIndexForSentence(currentSentenceIndex)
      val targetIdx = curClipIdx + direction
      when {
        targetIdx < 0 -> seekOrPlayClip(0, 0, shouldAutoPlay)
        targetIdx >= recordedClips.size -> {
          if (shouldAutoPlay) handleChapterTransition()
          else seekOrPlayClip(recordedClips.lastIndex, 0, false)
        }
        else -> seekOrPlayClip(targetIdx, 0, shouldAutoPlay)
      }
      return
    }

    if (totalSentencesInChapter <= 0) {
      currentSentenceIndex = (currentSentenceIndex + direction).coerceAtLeast(0)
      updateSnapshot()
      return
    }

    val candidate = currentSentenceIndex + direction
    if (candidate < 0) {
      seekToSentence(0)
      return
    }
    if (candidate >= totalSentencesInChapter) {
      if (shouldAutoPlay) {
        handleChapterTransition()
      } else {
        seekToSentence(totalSentencesInChapter - 1)
      }
      return
    }

    val cId = currentChapterId ?: return
    val resolved = resolveSpeakableIndex(cId, candidate, direction)
    if (resolved >= totalSentencesInChapter) {
      if (shouldAutoPlay) {
        handleChapterTransition()
      }
      return
    }
    val target = resolved.coerceIn(0, totalSentencesInChapter - 1)
    releasePlayers()
    loadAndPlaySentence(target, autoPlay = shouldAutoPlay)
  }

  private fun seekToSentence(index: Int) {
    val shouldAutoPlay = currentState != "paused"
    playWhenPrepared = shouldAutoPlay
    prebufferGeneration.incrementAndGet()
    onnxEngine?.cancel()

    if (preferOriginal && recordedClips.isNotEmpty()) {
      val targetIdx = if (index == currentSentenceIndex + 1 && recordedIndex in 0 until recordedClips.lastIndex) {
        recordedIndex + 1
      } else {
        clipIndexForSentence(index)
      }
      seekOrPlayClip(targetIdx, 0, shouldAutoPlay)
      return
    }

    if (totalSentencesInChapter <= 0) {
      currentSentenceIndex = index.coerceAtLeast(0)
      updateSnapshot()
      return
    }

    val clamped = index.coerceIn(0, totalSentencesInChapter - 1)
    val cId = currentChapterId
    val resolved = if (cId != null) {
      resolveSpeakableIndex(cId, clamped, if (clamped >= currentSentenceIndex) 1 else -1)
        .coerceIn(0, totalSentencesInChapter - 1)
    } else {
      clamped
    }
    releasePlayers()
    loadAndPlaySentence(resolved, autoPlay = shouldAutoPlay)
  }

  private fun seekWithinActivePlayer(targetOffsetMs: Long) {
    val player = activePlayer ?: return
    if (!activePlayerPrepared) return
    val dur = runCatching { player.duration.toLong() }.getOrDefault(0L)
    val clamped = if (dur > 250L) targetOffsetMs.coerceIn(0L, dur - 200L) else 0L
    pendingSeekOffsetMs = clamped
    pendingStartOffsetMs = clamped
    player.setOnSeekCompleteListener { mp ->
      mp.setOnSeekCompleteListener(null)
      if (mp !== activePlayer) return@setOnSeekCompleteListener
      pendingSeekOffsetMs = -1L
      pendingStartOffsetMs = 0L
      updateSnapshot()
      updateMediaSessionPlaybackState()
    }
    seekPlayerCompat(player, clamped)
    updateSnapshot()
    updateMediaSessionPlaybackState()
  }

  private fun currentSegmentPosMs(): Long {
    if (pendingSeekOffsetMs >= 0L) return pendingSeekOffsetMs
    val player = activePlayer
    if (player != null && activePlayerPrepared) {
      if (preferOriginal && recordedClips.isNotEmpty()) {
        val clip = recordedClips.getOrNull(recordedIndex)
        if (recordedReady && clip != null) {
          return (runCatching { player.currentPosition.toLong() }.getOrDefault(clip.begin.toLong()) - clip.begin.toLong()).coerceAtLeast(0L)
        }
      } else {
        return runCatching { player.currentPosition.toLong() }.getOrDefault(0L).coerceAtLeast(0L)
      }
    }
    return pendingStartOffsetMs.coerceAtLeast(0L)
  }

  private fun currentChapterPosAndDurMs(): Pair<Long, Long> {
    if (currentBookId == null || currentChapterId == null || currentState == "idle") {
      return 0L to 0L
    }
    if (preferOriginal && recordedClips.isNotEmpty()) {
      val idx = if (recordedIndex in recordedClips.indices) recordedIndex else clipIndexForSentence(currentSentenceIndex).coerceAtLeast(0)
      val clipOffset = recordedClipOffsetsMs.getOrNull(idx) ?: 0L
      val totalDur = recordedChapterDurationMs.takeIf { it > 0L } ?: recordedClipDurationsMs.sum()
      val pos = (clipOffset + currentSegmentPosMs()).coerceIn(0L, totalDur.coerceAtLeast(clipOffset + currentSegmentPosMs()))
      return pos to totalDur
    }
    ensureKokoroTimelineFromCache()
    val segOffset = segmentOffsetsMs.getOrNull(currentSentenceIndex) ?: 0L
    val segPos = currentSegmentPosMs()
    val activeSegDur = if (activePlayerPrepared) {
      runCatching { activePlayer?.duration?.toLong()?.coerceAtLeast(0L) }.getOrNull() ?: 0L
    } else {
      0L
    }
    val totalDur = resolveChapterDurationMs(
      chapterDurationMs = chapterDurationMs,
      totalSentencesInChapter = totalSentencesInChapter,
      activeSegmentDurationMs = activeSegDur,
    )
    val pos = if (totalDur > 0L) (segOffset + segPos).coerceIn(0L, totalDur) else (segOffset + segPos).coerceAtLeast(0L)
    return pos to totalDur
  }

  private fun seekToChapterTime(targetMs: Long) {
    if (currentBookId == null || currentChapterId == null) return
    val shouldAutoPlay = currentState == "playing" || currentState == "buffering"
    playWhenPrepared = shouldAutoPlay
    prebufferGeneration.incrementAndGet()
    onnxEngine?.cancel()

    if (preferOriginal && recordedClips.isNotEmpty()) {
      val totalDur = recordedChapterDurationMs.takeIf { it > 0L } ?: recordedClipDurationsMs.sum()
      val clamped = if (totalDur > 0L) targetMs.coerceIn(0L, totalDur) else targetMs.coerceAtLeast(0L)
      val (clipIdx, offsetInClip) = mapRecordedTimeToClip(clamped)
      seekOrPlayClip(clipIdx, offsetInClip, shouldAutoPlay)
      return
    }

    ensureKokoroTimelineFromCache()
    val totalDur = chapterDurationMs
    val clamped = if (totalDur > 0L) targetMs.coerceIn(0L, totalDur) else targetMs.coerceAtLeast(0L)
    val (targetIdx, offsetInSentence) = mapChapterTimeToSentence(clamped)
    if (targetIdx == currentSentenceIndex && activePlayer != null && activePlayerPrepared) {
      seekWithinActivePlayer(offsetInSentence)
      updateForegroundNotification()
    } else {
      releasePlayers()
      loadAndPlaySentence(targetIdx, autoPlay = shouldAutoPlay, startOffsetMs = offsetInSentence)
    }
  }

  private fun skipTime(deltaMs: Long) {
    if (currentBookId == null || currentChapterId == null) return
    val shouldAutoPlay = currentState == "playing" || currentState == "buffering"
    playWhenPrepared = shouldAutoPlay
    if (preferOriginal && recordedClips.isNotEmpty()) {
      skipRecordedTime(deltaMs, shouldAutoPlay)
    } else {
      skipKokoroTime(deltaMs, shouldAutoPlay)
    }
  }

  private fun estimatedClipDurationMs(clip: RecordedClip): Long {
    return if (clip.end > clip.begin) (clip.end - clip.begin).toLong() else 5_000L
  }

  private fun skipRecordedTime(deltaMs: Long, shouldAutoPlay: Boolean) {
    val curClipIdx = if (recordedIndex in recordedClips.indices) recordedIndex else clipIndexForSentence(currentSentenceIndex)
    if (curClipIdx !in recordedClips.indices) return
    val totalDur = recordedChapterDurationMs.takeIf { it > 0L } ?: recordedClipDurationsMs.sum()
    val curChapterPos = (recordedClipOffsetsMs.getOrNull(curClipIdx) ?: 0L) + currentSegmentPosMs()
    val targetChapterPos = curChapterPos + deltaMs

    if (targetChapterPos <= 0L) {
      seekOrPlayClip(0, 0, shouldAutoPlay)
      return
    }
    if (totalDur > 0L && targetChapterPos >= totalDur) {
      if (shouldAutoPlay) {
        handleChapterTransition()
      } else {
        val lastIdx = recordedClips.lastIndex
        val lastDur = recordedClipDurationsMs.getOrNull(lastIdx) ?: estimatedClipDurationMs(recordedClips[lastIdx])
        seekOrPlayClip(lastIdx, (lastDur - 250L).coerceAtLeast(0L).toInt(), false)
      }
      return
    }
    val (targetIdx, offsetInClip) = mapRecordedTimeToClip(targetChapterPos)
    seekOrPlayClip(targetIdx, offsetInClip, shouldAutoPlay)
  }

  private fun skipKokoroTime(deltaMs: Long, shouldAutoPlay: Boolean) {
    val bId = currentBookId ?: return
    val cId = currentChapterId ?: return
    val player = activePlayer
    val curInSentence = currentSegmentPosMs()
    val durMs = if (player != null && activePlayerPrepared) {
      runCatching { player.duration.toLong() }.getOrDefault(0L).coerceAtLeast(0L)
    } else 0L
    if (durMs > 0L) {
      updateKokoroSegmentDuration(currentSentenceIndex, durMs)
    }

    if (totalSentencesInChapter <= 0) {
      if (deltaMs < 0) {
        currentSentenceIndex = (currentSentenceIndex - 1).coerceAtLeast(0)
        updateSnapshot()
      }
      return
    }

    ensureKokoroTimelineFromCache()
    val firstSpeakable = resolveSpeakableIndex(cId, 0, direction = 1).coerceIn(0, totalSentencesInChapter - 1)
    val curChapterPos = (segmentOffsetsMs.getOrNull(currentSentenceIndex) ?: 0L) + curInSentence
    val targetChapterPos = curChapterPos + deltaMs

    if (targetChapterPos <= 0L) {
      if (currentSentenceIndex == firstSpeakable && player != null && activePlayerPrepared) {
        seekWithinActivePlayer(0L)
      } else {
        prebufferGeneration.incrementAndGet()
        onnxEngine?.cancel()
        releasePlayers()
        loadAndPlaySentence(firstSpeakable, autoPlay = shouldAutoPlay, startOffsetMs = 0L)
      }
      return
    }

    val totalChapterDur = chapterDurationMs
    if (totalChapterDur > 0L && targetChapterPos >= totalChapterDur) {
      if (shouldAutoPlay) {
        handleChapterTransition()
      } else {
        val lastSpeakable = resolveSpeakableIndex(cId, totalSentencesInChapter - 1, direction = -1)
          .coerceIn(0, totalSentencesInChapter - 1)
        val lastDur = segmentDurationsMs.getOrNull(lastSpeakable) ?: 0L
        val nearEnd = (lastDur - 250L).coerceAtLeast(0L)
        if (lastSpeakable == currentSentenceIndex && player != null && activePlayerPrepared) {
          seekWithinActivePlayer(nearEnd)
        } else {
          prebufferGeneration.incrementAndGet()
          onnxEngine?.cancel()
          releasePlayers()
          loadAndPlaySentence(lastSpeakable, autoPlay = false, startOffsetMs = nearEnd)
        }
      }
      return
    }

    val (targetIdx, offsetInTarget) = mapChapterTimeToSentence(targetChapterPos)
    if (targetIdx == currentSentenceIndex && player != null && activePlayerPrepared) {
      seekWithinActivePlayer(offsetInTarget)
      return
    }

    prebufferGeneration.incrementAndGet()
    onnxEngine?.cancel()
    releasePlayers()
    loadAndPlaySentence(targetIdx, autoPlay = shouldAutoPlay, startOffsetMs = offsetInTarget)
  }

  private fun setPlaybackSpeed(speed: Float) {
    currentSpeed = speed.coerceIn(0.75f, 2.0f)
    applySpeedFromModule(applicationContext, currentSpeed)
    releaseNextPlayer()
    val mp = activePlayer
    if (activePlayerPrepared && mp != null) {
      if (currentState == "playing") {
        speedChangedWhilePaused = false
        flushActivePlayerSpeedAndSeek(mp, flushSeek = true)
      } else {
        // Defer applying playbackParams until resumePlayback() so setting params does not auto-start a paused MediaPlayer.
        speedChangedWhilePaused = true
      }
    } else {
      speedChangedWhilePaused = false
    }
    scheduleClipBoundary()
    updateSnapshot()
    updateMediaSessionPlaybackState()
  }

  private fun configureSleepTimer(minutes: Int, endOfChapter: Boolean) {
    sleepTimerEndOfChapter = endOfChapter
    if (endOfChapter) {
      isSleepTimerActive = true
      sleepTimerEndTimeMs = 0L
    } else if (minutes > 0) {
      isSleepTimerActive = true
      sleepTimerEndTimeMs = System.currentTimeMillis() + minutes * 60_000L
    } else {
      isSleepTimerActive = false
      sleepTimerEndTimeMs = 0L
      // restore volume in case fade began
      if (activePlayerPrepared) {
        runCatching { activePlayer?.setVolume(1.0f, 1.0f) }
      }
    }
    updateSnapshot()
  }

  private fun checkSleepTimer() {
    if (!isSleepTimerActive || sleepTimerEndOfChapter) return

    val remainingMs = sleepTimerEndTimeMs - System.currentTimeMillis()
    if (remainingMs <= 0) {
      isSleepTimerActive = false
      sleepTimerEndTimeMs = 0L
      if (activePlayerPrepared) {
        runCatching { activePlayer?.setVolume(1.0f, 1.0f) }
      }
      pausePlayback()
    } else if (remainingMs <= 5_000L) {
      // Smooth fade-out in final 5 seconds
      val fade = (remainingMs.toFloat() / 5_000L).coerceIn(0.05f, 1.0f)
      if (activePlayerPrepared) {
        runCatching { activePlayer?.setVolume(fade, fade) }
      }
    }
  }

  private fun updateSnapshot() {
    val (pos, dur) = currentChapterPosAndDurMs()

    val remainingSec = if (isSleepTimerActive && !sleepTimerEndOfChapter && sleepTimerEndTimeMs > 0L) {
      ((sleepTimerEndTimeMs - System.currentTimeMillis()) / 1000L).coerceAtLeast(0L)
    } else 0L

    val snapshot = PlaybackSnapshot(
      state = currentState,
      bookId = currentBookId,
      chapterId = currentChapterId,
      bookTitle = currentBookTitle,
      chapterTitle = currentChapterTitle,
      sentenceIndex = currentSentenceIndex,
      totalSentences = totalSentencesInChapter,
      positionMs = pos,
      durationMs = dur,
      speed = currentSpeed,
      sleepTimerSecondsRemaining = remainingSec,
      isSleepTimerActive = isSleepTimerActive,
      sleepTimerEndOfChapter = sleepTimerEndOfChapter,
      pagePreparationReady = pagePreparationReady,
      pagePreparationTotal = pagePreparationTotal,
      errorMessage = lastErrorMessage,
      engineMode = currentEngineMode,
      voiceId = currentVoiceId,
      expression = currentExpression,
      multiVoice = currentMultiVoice,
      isModelLoaded = onnxEngine != null,
      isShortIntro = isShortIntroPlayback,
      shortIntroTargetChapterId = shortIntroTargetChapterId,
    )
    currentSnapshot = snapshot
    stateListener?.invoke(snapshot)
  }

  private fun updateMediaSessionPlaybackState() {
    val stateCode = when (currentState) {
      "playing" -> PlaybackStateCompat.STATE_PLAYING
      "paused" -> PlaybackStateCompat.STATE_PAUSED
      "buffering" -> PlaybackStateCompat.STATE_BUFFERING
      "ended" -> PlaybackStateCompat.STATE_STOPPED
      "error" -> PlaybackStateCompat.STATE_ERROR
      else -> PlaybackStateCompat.STATE_NONE
    }

    val (safePos, safeDur) = currentChapterPosAndDurMs()

    val playbackState = PlaybackStateCompat.Builder()
      .setActions(
        PlaybackStateCompat.ACTION_PLAY or
          PlaybackStateCompat.ACTION_PAUSE or
          PlaybackStateCompat.ACTION_SKIP_TO_NEXT or
          PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS or
          PlaybackStateCompat.ACTION_FAST_FORWARD or
          PlaybackStateCompat.ACTION_REWIND or
          PlaybackStateCompat.ACTION_SEEK_TO or
          PlaybackStateCompat.ACTION_STOP,
      )
      .setState(
        stateCode,
        safePos,
        if (currentState == "playing") currentSpeed else 0f,
      )
      .build()

    mediaSession.setPlaybackState(playbackState)

    val metadata = MediaMetadataCompat.Builder()
      .putString(MediaMetadataCompat.METADATA_KEY_TITLE, currentChapterTitle ?: "Chapter")
      .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, currentBookTitle ?: "AI Book Reader")
      .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, safeDur)
      .build()

    mediaSession.setMetadata(metadata)
  }

  private fun updateForegroundNotification() {
    if (currentState == "ended") return
    val notification = buildNotification()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
      startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
    } else {
      startForeground(NOTIFICATION_ID, notification)
    }
  }

  private fun buildNotification(): Notification {
    val openAppIntent = PendingIntent.getActivity(
      this,
      0,
      Intent(this, MainActivity::class.java).apply {
        flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
      },
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    val prevIntent = PendingIntent.getService(
      this,
      1,
      Intent(this, NarrationPlaybackService::class.java).apply { action = ACTION_PREV_SENTENCE },
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    val rewIntent = PendingIntent.getService(
      this,
      2,
      Intent(this, NarrationPlaybackService::class.java).apply {
        action = ACTION_SKIP_TIME
        putExtra(EXTRA_DELTA_MS, -10_000L)
      },
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    val playPauseAction = if (currentState == "playing") ACTION_PAUSE else ACTION_RESUME
    val playPauseIcon = if (currentState == "playing") {
      android.R.drawable.ic_media_pause
    } else {
      android.R.drawable.ic_media_play
    }
    val playPauseIntent = PendingIntent.getService(
      this,
      3,
      Intent(this, NarrationPlaybackService::class.java).apply { action = playPauseAction },
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    val ffIntent = PendingIntent.getService(
      this,
      4,
      Intent(this, NarrationPlaybackService::class.java).apply {
        action = ACTION_SKIP_TIME
        putExtra(EXTRA_DELTA_MS, 10_000L)
      },
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    val nextIntent = PendingIntent.getService(
      this,
      5,
      Intent(this, NarrationPlaybackService::class.java).apply { action = ACTION_NEXT_SENTENCE },
      PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT,
    )

    val subtitle = when (currentState) {
      "buffering" -> if (pagePreparationTotal > 0) "Preparing page ($pagePreparationReady/$pagePreparationTotal)…" else "Preparing narration…"
      "error" -> lastErrorMessage ?: "Narration error"
      else -> "Sentence ${currentSentenceIndex + 1} of $totalSentencesInChapter"
    }

    return NotificationCompat.Builder(this, CHANNEL_ID)
      .setContentTitle(currentChapterTitle ?: "AI Book Reader")
      .setContentText("${currentBookTitle ?: ""} · $subtitle")
      .setSubText(currentBookTitle)
      .setSmallIcon(android.R.drawable.ic_media_play)
      .setContentIntent(openAppIntent)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setOngoing(currentState == "playing" || currentState == "buffering")
      .addAction(android.R.drawable.ic_media_previous, "Previous", prevIntent)
      .addAction(android.R.drawable.ic_media_rew, "-10s", rewIntent)
      .addAction(playPauseIcon, if (currentState == "playing") "Pause" else "Play", playPauseIntent)
      .addAction(android.R.drawable.ic_media_ff, "+10s", ffIntent)
      .addAction(android.R.drawable.ic_media_next, "Next", nextIntent)
      .setStyle(
        MediaStyle()
          .setMediaSession(mediaSession.sessionToken)
          .setShowActionsInCompactView(0, 2, 4),
      )
      .build()
  }

  private fun createNotificationChannel() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(
        CHANNEL_ID,
        "AI Book Reader Narration",
        NotificationManager.IMPORTANCE_LOW,
      ).apply {
        description = "Media controls and playback status for book narration"
        setShowBadge(false)
      }
      val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
      manager.createNotificationChannel(channel)
    }
  }

  private fun requestAudioFocus(): Boolean {
    if (hasAudioFocus) return true
    val result = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
        .setAudioAttributes(
          AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_MEDIA)
            .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
            .build(),
        )
        .setAcceptsDelayedFocusGain(false)
        .setOnAudioFocusChangeListener(focusChangeListener, mainHandler)
        .build()
      audioFocusRequest = request
      audioManager.requestAudioFocus(request)
    } else {
      @Suppress("DEPRECATION")
      audioManager.requestAudioFocus(
        focusChangeListener,
        AudioManager.STREAM_MUSIC,
        AudioManager.AUDIOFOCUS_GAIN,
      )
    }
    hasAudioFocus = (result == AudioManager.AUDIOFOCUS_REQUEST_GRANTED)
    return hasAudioFocus
  }

  private fun abandonAudioFocus() {
    if (!hasAudioFocus) return
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      audioFocusRequest?.let { audioManager.abandonAudioFocusRequest(it) }
    } else {
      @Suppress("DEPRECATION")
      audioManager.abandonAudioFocus(focusChangeListener)
    }
    hasAudioFocus = false
  }

  private val focusChangeListener = AudioManager.OnAudioFocusChangeListener { focusChange ->
    when (focusChange) {
      AudioManager.AUDIOFOCUS_LOSS -> {
        hasAudioFocus = false
        resumeOnFocusGain = false
        pausePlayback()
      }
      AudioManager.AUDIOFOCUS_LOSS_TRANSIENT -> {
        hasAudioFocus = false
        resumeOnFocusGain = (currentState == "playing")
        pausePlayback()
      }
      AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK -> {
        if (activePlayerPrepared) {
          runCatching { activePlayer?.setVolume(0.2f, 0.2f) }
        }
      }
      AudioManager.AUDIOFOCUS_GAIN -> {
        hasAudioFocus = true
        if (activePlayerPrepared) {
          runCatching { activePlayer?.setVolume(1.0f, 1.0f) }
        }
        if (resumeOnFocusGain) {
          resumeOnFocusGain = false
          resumePlayback()
        }
      }
    }
  }

  private fun registerNoisyReceiver() {
    if (!noisyReceiverRegistered) {
      registerReceiver(becomingNoisyReceiver, IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY))
      noisyReceiverRegistered = true
    }
  }

  private fun unregisterNoisyReceiver() {
    if (noisyReceiverRegistered) {
      try {
        unregisterReceiver(becomingNoisyReceiver)
      } catch (_: Exception) { }
      noisyReceiverRegistered = false
    }
  }

  private fun releasePlayerSafely(player: MediaPlayer?, stopIfPlaying: Boolean = false) {
    if (player == null) return
    runCatching {
      player.setOnPreparedListener(null)
      player.setOnCompletionListener(null)
      player.setOnErrorListener(null)
      player.setOnSeekCompleteListener(null)
      if (stopIfPlaying && player.isPlaying) {
        runCatching { player.stop() }
      }
      player.reset()
      player.release()
    }
  }

  private fun releaseNextPlayer() {
    val currentNext = nextPlayer
    nextPlayer = null
    nextPreparedSentenceIndex = -1
    runCatching { activePlayer?.setNextMediaPlayer(null) }
    releasePlayerSafely(currentNext)
  }

  private fun applySpeedToPlayer(mp: MediaPlayer, speed: Float): Boolean {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return false
    return try {
      val baseParams = runCatching { mp.playbackParams }
        .getOrElse { android.media.PlaybackParams() }
      val safePitch = if (baseParams.pitch > 0f) baseParams.pitch else 1.0f
      mp.playbackParams = baseParams
        .setSpeed(speed)
        .setPitch(safePitch)
        .setAudioFallbackMode(android.media.PlaybackParams.AUDIO_FALLBACK_MODE_DEFAULT)
      true
    } catch (_: Exception) {
      false
    }
  }

  private fun prepareUpcomingSentence(fromIndex: Int) {
    if (currentEngineMode == "original" || (preferOriginal && recordedClips.isNotEmpty())) return
    val upcoming = currentChapterId?.let { resolveSpeakableIndex(it, fromIndex + 1, direction = 1) } ?: (fromIndex + 1)
    prepareNextSentence(upcoming)
  }

  private fun flushActivePlayerSpeedAndSeek(mp: MediaPlayer, flushSeek: Boolean) {
    val isRecorded = preferOriginal && recordedClips.isNotEmpty()
    val clip = if (isRecorded) recordedClips.getOrNull(recordedIndex) else null
    val rawPos = if (pendingSeekOffsetMs >= 0L) {
      if (isRecorded && clip != null) clip.begin.toLong() + pendingSeekOffsetMs else pendingSeekOffsetMs
    } else {
      runCatching { mp.currentPosition.toLong() }.getOrDefault(-1L)
    }
    val fileDur = runCatching { mp.duration.toLong() }.getOrDefault(0L)
    val upperBound = if (isRecorded && clip != null && clip.end > 0) {
      minOf(clip.end.toLong(), fileDur)
    } else {
      fileDur
    }
    val targetFilePos = if (flushSeek) computeSpeedFlushSeekTargetMs(rawPos, upperBound) else null

    if (targetFilePos != null) {
      // Pause -> apply playbackParams -> seek to current position to flush AudioTrack's buffered PCM -> resume.
      runCatching {
        if (mp.isPlaying) mp.pause()
      }
      applySpeedToPlayer(mp, currentSpeed)
      val segRelative = if (isRecorded && clip != null) {
        (targetFilePos - clip.begin.toLong()).coerceAtLeast(0L)
      } else {
        targetFilePos.coerceAtLeast(0L)
      }
      pendingSeekOffsetMs = segRelative
      pendingStartOffsetMs = segRelative
      mp.setOnSeekCompleteListener { seekMp ->
        seekMp.setOnSeekCompleteListener(null)
        if (seekMp !== activePlayer) return@setOnSeekCompleteListener
        pendingSeekOffsetMs = -1L
        pendingStartOffsetMs = 0L
        if (currentState == "playing") {
          if (!seekMp.isPlaying) seekMp.start()
          scheduleClipBoundary()
          prepareUpcomingSentence(currentSentenceIndex)
        } else if (seekMp.isPlaying) {
          seekMp.pause()
        }
        updateSnapshot()
        updateForegroundNotification()
        updateMediaSessionPlaybackState()
      }
      seekPlayerCompat(mp, targetFilePos)
    } else {
      applySpeedToPlayer(mp, currentSpeed)
      if (currentState == "playing") {
        if (!mp.isPlaying) mp.start()
        scheduleClipBoundary()
        prepareUpcomingSentence(currentSentenceIndex)
      } else if (mp.isPlaying) {
        mp.pause()
      }
      updateSnapshot()
      updateForegroundNotification()
      updateMediaSessionPlaybackState()
    }
  }

  private fun releasePlayers(clearRecordedIndex: Boolean = true) {
    activePlayerPrepared = false
    speedChangedWhilePaused = false
    mainHandler.removeCallbacks(clipBoundary)
    recordedReady = false
    if (clearRecordedIndex) {
      recordedIndex = -1
    }

    val currentActive = activePlayer
    activePlayer = null
    val currentNext = nextPlayer
    nextPlayer = null
    nextPreparedSentenceIndex = -1

    try {
      currentActive?.setNextMediaPlayer(null)
    } catch (_: Exception) {}

    releasePlayerSafely(currentNext)
    releasePlayerSafely(currentActive, stopIfPlaying = true)
  }
}
