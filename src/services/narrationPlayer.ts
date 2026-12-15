import { NativeEventEmitter, NativeModules } from 'react-native';

export type PlaybackState = 'idle' | 'playing' | 'paused' | 'buffering' | 'ended' | 'error';

export type SleepTimerPreset = 'off' | '10m' | '20m' | '30m' | '45m' | '60m' | 'chapter';

export interface ChapterTimelineInfo {
  durationMs: number;
  segmentDurationsMs: number[];
}

export interface PlayerState {
  state: PlaybackState;
  bookId: string | null;
  chapterId: string | null;
  bookTitle: string | null;
  chapterTitle: string | null;
  sentenceIndex: number;
  totalSentences: number;
  positionMs: number;
  durationMs: number;
  speed: number;
  sleepTimerSecondsRemaining: number;
  isSleepTimerActive: boolean;
  sleepTimerEndOfChapter: boolean;
  pagePreparationReady?: number;
  pagePreparationTotal?: number;
  errorMessage?: string | null;
  engineMode?: string;
  voiceId?: string;
  expression?: string;
  multiVoice?: boolean;
  isModelLoaded?: boolean;
  isShortIntro?: boolean;
  shortIntroTargetChapterId?: string | null;
}

export const initialPlayerState: PlayerState = {
  state: 'idle',
  bookId: null,
  chapterId: null,
  bookTitle: null,
  chapterTitle: null,
  sentenceIndex: 0,
  totalSentences: 0,
  positionMs: 0,
  durationMs: 0,
  speed: 1.0,
  sleepTimerSecondsRemaining: 0,
  isSleepTimerActive: false,
  sleepTimerEndOfChapter: false,
  pagePreparationReady: 0,
  pagePreparationTotal: 0,
  errorMessage: null,
  engineMode: 'kokoro',
  voiceId: 'af_heart',
  expression: 'natural',
  multiVoice: true,
  isModelLoaded: false,
  isShortIntro: false,
  shortIntroTargetChapterId: null,
};

const NativePlayer = NativeModules.NarrationPlayer;
const playerEmitter = NativePlayer ? new NativeEventEmitter(NativePlayer) : null;

class NarrationPlayerService {
  private fallbackState: PlayerState = { ...initialPlayerState };
  private mockListeners: Set<(state: PlayerState) => void> = new Set();

  async getPlayerState(): Promise<PlayerState> {
    if (!NativePlayer) {
      return { ...this.fallbackState };
    }
    try {
      const state = await NativePlayer.getPlayerState();
      return this.normalizeState(state);
    } catch {
      return { ...this.fallbackState };
    }
  }

  async setOriginalNarration(bookId: string, original: boolean): Promise<void> {
    await NativePlayer?.setOriginalNarration(bookId, original);
  }

  async setEngineConfig(
    voiceId?: string,
    expression?: string,
    multiVoice?: boolean,
  ): Promise<boolean> {
    this.fallbackState = {
      ...this.fallbackState,
      ...(voiceId ? { voiceId } : {}),
      ...(expression ? { expression } : {}),
      ...(typeof multiVoice === 'boolean' ? { multiVoice } : {}),
    };
    if (!NativePlayer?.setEngineConfig) {
      this.emitMockState();
      return true;
    }
    try {
      return await NativePlayer.setEngineConfig(
        voiceId ?? null,
        expression ?? null,
        typeof multiVoice === 'boolean' ? multiVoice : null,
      );
    } catch {
      return false;
    }
  }

  async setSentenceStyles(
    styles: Record<string, string>,
    chapterId?: string,
  ): Promise<boolean> {
    if (!NativePlayer?.setSentenceStyles) {
      return true;
    }
    try {
      return await NativePlayer.setSentenceStyles(styles, chapterId ?? null);
    } catch {
      return false;
    }
  }

  async play(
    bookId: string,
    chapterId: string,
    sentenceIndex: number,
    voiceId?: string,
    expression?: string,
    speed?: number,
    pageSize?: number,
    engineMode?: string,
    multiVoice?: boolean,
  ): Promise<boolean> {
    if (!NativePlayer) {
      this.fallbackState = {
        ...this.fallbackState,
        state: 'playing',
        bookId,
        chapterId,
        sentenceIndex,
        speed: speed ?? this.fallbackState.speed,
        engineMode: engineMode ?? this.fallbackState.engineMode,
        voiceId: voiceId ?? this.fallbackState.voiceId,
      };
      this.emitMockState();
      return true;
    }
    return NativePlayer.play(
      bookId,
      chapterId,
      sentenceIndex,
      voiceId ?? 'af_heart',
      expression ?? 'natural',
      speed ?? 1.0,
      pageSize ?? 20,
      engineMode ?? 'kokoro',
      multiVoice ?? true,
    );
  }

  async playShortIntro(
    bookId: string,
    targetChapterId?: string | null,
    targetSentenceIndex?: number,
    voiceId?: string,
    expression?: string,
    speed?: number,
    pageSize?: number,
    multiVoice?: boolean,
  ): Promise<boolean> {
    if (!NativePlayer?.playShortIntro) {
      this.fallbackState = {
        ...this.fallbackState,
        state: 'playing',
        bookId,
        chapterId: '__short_intro__',
        chapterTitle: 'Short Intro',
        sentenceIndex: 0,
        speed: speed ?? this.fallbackState.speed,
        engineMode: 'kokoro',
        voiceId: voiceId ?? this.fallbackState.voiceId,
        isShortIntro: true,
        shortIntroTargetChapterId: targetChapterId ?? null,
      };
      this.emitMockState();
      return true;
    }
    return NativePlayer.playShortIntro(
      bookId,
      targetChapterId ?? null,
      Math.max(0, targetSentenceIndex ?? 0),
      voiceId ?? 'af_heart',
      expression ?? 'natural',
      speed ?? 1.0,
      pageSize ?? 20,
      multiVoice ?? true,
    );
  }

  async playAtTime(
    bookId: string,
    chapterId: string,
    positionMs: number,
    voiceId?: string,
    expression?: string,
    speed?: number,
    pageSize?: number,
    engineMode?: string,
    multiVoice?: boolean,
  ): Promise<boolean> {
    const safePos = Math.max(0, Math.round(positionMs));
    if (!NativePlayer?.playAtTime) {
      this.fallbackState = {
        ...this.fallbackState,
        state: 'playing',
        bookId,
        chapterId,
        positionMs: safePos,
        speed: speed ?? this.fallbackState.speed,
        engineMode: engineMode ?? this.fallbackState.engineMode,
        voiceId: voiceId ?? this.fallbackState.voiceId,
      };
      this.emitMockState();
      return true;
    }
    return NativePlayer.playAtTime(
      bookId,
      chapterId,
      safePos,
      voiceId ?? 'af_heart',
      expression ?? 'natural',
      speed ?? 1.0,
      pageSize ?? 20,
      engineMode ?? 'kokoro',
      multiVoice ?? true,
    );
  }

  async pause(): Promise<boolean> {
    if (!NativePlayer) {
      this.fallbackState = { ...this.fallbackState, state: 'paused' };
      this.emitMockState();
      return true;
    }
    return NativePlayer.pause();
  }

  async resume(): Promise<boolean> {
    if (!NativePlayer) {
      this.fallbackState = { ...this.fallbackState, state: 'playing' };
      this.emitMockState();
      return true;
    }
    return NativePlayer.resume();
  }

  async stop(): Promise<boolean> {
    if (!NativePlayer) {
      this.fallbackState = { ...initialPlayerState };
      this.emitMockState();
      return true;
    }
    return NativePlayer.stop();
  }

  async seekSentence(sentenceIndex: number): Promise<boolean> {
    if (!NativePlayer) {
      this.fallbackState = {
        ...this.fallbackState,
        sentenceIndex: Math.max(0, sentenceIndex),
        positionMs: 0,
      };
      this.emitMockState();
      return true;
    }
    return NativePlayer.seekSentence(sentenceIndex);
  }

  async nextSentence(): Promise<boolean> {
    if (!NativePlayer) {
      return this.seekSentence(this.fallbackState.sentenceIndex + 1);
    }
    if (typeof NativePlayer.nextSentence === 'function') {
      return NativePlayer.nextSentence();
    }
    const state = await this.getPlayerState();
    return this.seekSentence(state.sentenceIndex + 1);
  }

  async prevSentence(): Promise<boolean> {
    if (!NativePlayer) {
      return this.seekSentence(Math.max(0, this.fallbackState.sentenceIndex - 1));
    }
    if (typeof NativePlayer.prevSentence === 'function') {
      return NativePlayer.prevSentence();
    }
    const state = await this.getPlayerState();
    return this.seekSentence(Math.max(0, state.sentenceIndex - 1));
  }

  async skipTime(deltaMs: number): Promise<boolean> {
    if (!NativePlayer) {
      const maxDur = this.fallbackState.durationMs;
      const rawNext = Math.max(0, this.fallbackState.positionMs + deltaMs);
      const nextPos = maxDur > 0 ? Math.min(maxDur, rawNext) : rawNext;
      this.fallbackState = { ...this.fallbackState, positionMs: nextPos };
      this.emitMockState();
      return true;
    }
    return NativePlayer.skipTime(deltaMs);
  }

  async seekTime(positionMs: number): Promise<boolean> {
    const clampedPos = Math.max(0, Math.round(positionMs));
    if (!NativePlayer?.seekTime) {
      const maxDur = this.fallbackState.durationMs;
      const nextPos = maxDur > 0 ? Math.min(maxDur, clampedPos) : clampedPos;
      this.fallbackState = { ...this.fallbackState, positionMs: nextPos };
      this.emitMockState();
      return true;
    }
    return NativePlayer.seekTime(clampedPos);
  }

  async getChapterTimeline(
    bookId: string,
    chapterId: string,
    voiceId?: string,
    expression?: string,
    multiVoice?: boolean,
  ): Promise<ChapterTimelineInfo> {
    if (!NativePlayer?.getChapterTimeline) {
      return { durationMs: 0, segmentDurationsMs: [] };
    }
    try {
      const raw = await NativePlayer.getChapterTimeline(
        bookId,
        chapterId,
        voiceId ?? null,
        expression ?? null,
        typeof multiVoice === 'boolean' ? multiVoice : null,
      );
      const segmentDurationsMs = Array.isArray(raw?.segmentDurationsMs)
        ? raw.segmentDurationsMs.map((n: unknown) => Math.max(0, Number(n) || 0))
        : [];
      return {
        durationMs: Math.max(0, Number(raw?.durationMs) || 0),
        segmentDurationsMs,
      };
    } catch {
      return { durationMs: 0, segmentDurationsMs: [] };
    }
  }

  async setSpeed(speed: number): Promise<boolean> {
    const clampedSpeed = Math.min(2.0, Math.max(0.75, speed));
    if (!NativePlayer) {
      this.fallbackState = { ...this.fallbackState, speed: clampedSpeed };
      this.emitMockState();
      return true;
    }
    return NativePlayer.setSpeed(clampedSpeed);
  }

  async setSleepTimer(preset: SleepTimerPreset): Promise<boolean> {
    let minutes = 0;
    let endOfChapter = false;

    switch (preset) {
      case '10m':
        minutes = 10;
        break;
      case '20m':
        minutes = 20;
        break;
      case '30m':
        minutes = 30;
        break;
      case '45m':
        minutes = 45;
        break;
      case '60m':
        minutes = 60;
        break;
      case 'chapter':
        endOfChapter = true;
        break;
      case 'off':
      default:
        minutes = 0;
        endOfChapter = false;
        break;
    }

    if (!NativePlayer) {
      this.fallbackState = {
        ...this.fallbackState,
        isSleepTimerActive: minutes > 0 || endOfChapter,
        sleepTimerEndOfChapter: endOfChapter,
        sleepTimerSecondsRemaining: minutes * 60,
      };
      this.emitMockState();
      return true;
    }

    return NativePlayer.setSleepTimer(minutes, endOfChapter);
  }

  async isModelRunning(): Promise<boolean> {
    if (!NativePlayer?.isModelRunning) {
      return false;
    }
    try {
      return await NativePlayer.isModelRunning();
    } catch {
      return false;
    }
  }

  async unloadModel(): Promise<boolean> {
    if (!NativePlayer?.unloadModel) {
      return true;
    }
    try {
      return await NativePlayer.unloadModel();
    } catch {
      return false;
    }
  }

  subscribe(listener: (state: PlayerState) => void): () => void {
    if (playerEmitter) {
      const subscription = playerEmitter.addListener(
        'NarrationPlayerStateChanged',
        rawState => {
          listener(this.normalizeState(rawState));
        },
      );
      return () => subscription.remove();
    } else {
      this.mockListeners.add(listener);
      return () => {
        this.mockListeners.delete(listener);
      };
    }
  }

  private normalizeState(raw: any): PlayerState {
    if (!raw) return { ...initialPlayerState };
    return {
      state: (raw.state as PlaybackState) || 'idle',
      bookId: raw.bookId ?? null,
      chapterId: raw.chapterId ?? null,
      bookTitle: raw.bookTitle ?? null,
      chapterTitle: raw.chapterTitle ?? null,
      sentenceIndex: Number(raw.sentenceIndex) || 0,
      totalSentences: Number(raw.totalSentences) || 0,
      positionMs: Number(raw.positionMs) || 0,
      durationMs: Number(raw.durationMs) || 0,
      speed: Number(raw.speed) || 1.0,
      sleepTimerSecondsRemaining: Number(raw.sleepTimerSecondsRemaining) || 0,
      isSleepTimerActive: Boolean(raw.isSleepTimerActive),
      sleepTimerEndOfChapter: Boolean(raw.sleepTimerEndOfChapter),
      pagePreparationReady: Number(raw.pagePreparationReady) || 0,
      pagePreparationTotal: Number(raw.pagePreparationTotal) || 0,
      errorMessage: raw.errorMessage ? String(raw.errorMessage) : null,
      engineMode: raw.engineMode ? String(raw.engineMode) : 'kokoro',
      voiceId: raw.voiceId ? String(raw.voiceId) : 'af_heart',
      expression: raw.expression ? String(raw.expression) : 'natural',
      multiVoice: typeof raw.multiVoice === 'boolean' ? raw.multiVoice : true,
      isModelLoaded: Boolean(raw.isModelLoaded),
      isShortIntro: Boolean(raw.isShortIntro),
      shortIntroTargetChapterId: raw.shortIntroTargetChapterId
        ? String(raw.shortIntroTargetChapterId)
        : null,
    };
  }

  private emitMockState() {
    const s = { ...this.fallbackState };
    for (const listener of this.mockListeners) {
      listener(s);
    }
  }
}

export const narrationPlayerService = new NarrationPlayerService();
