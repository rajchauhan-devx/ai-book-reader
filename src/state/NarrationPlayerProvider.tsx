import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  initialPlayerState,
  narrationPlayerService,
  type PlayerState,
  type SleepTimerPreset,
} from '../services/narrationPlayer';
import { narrationPipelineService } from '../services/narrationPipeline';

interface NarrationPlayerContextValue {
  playerState: PlayerState;
  isPlaying: boolean;
  isBuffering: boolean;
  play: (
    bookId: string,
    chapterId: string,
    sentenceIndex: number,
    voiceId?: string,
    expression?: string,
    speed?: number,
    pageSize?: number,
  ) => Promise<boolean>;
  playShortIntro: (
    bookId: string,
    targetChapterId?: string | null,
    targetSentenceIndex?: number,
    voiceId?: string,
    expression?: string,
    speed?: number,
    pageSize?: number,
  ) => Promise<boolean>;
  playAtTime: (
    bookId: string,
    chapterId: string,
    positionMs: number,
    voiceId?: string,
    expression?: string,
    speed?: number,
    pageSize?: number,
  ) => Promise<boolean>;
  pause: () => Promise<boolean>;
  resume: () => Promise<boolean>;
  stop: () => Promise<boolean>;
  seekSentence: (sentenceIndex: number) => Promise<boolean>;
  nextSentence: () => Promise<boolean>;
  prevSentence: () => Promise<boolean>;
  skipTime: (deltaMs: number) => Promise<boolean>;
  seekTime: (positionMs: number) => Promise<boolean>;
  setSpeed: (speed: number, bookId?: string) => Promise<boolean>;
  setEngineConfig: (
    voiceId?: string,
    expression?: string,
    multiVoice?: boolean,
  ) => Promise<boolean>;
  setSleepTimer: (preset: SleepTimerPreset) => Promise<boolean>;
}

const NarrationPlayerContext = createContext<NarrationPlayerContextValue | null>(null);

export function NarrationPlayerProvider({ children }: { children: React.ReactNode }) {
  const [playerState, setPlayerState] = useState<PlayerState>(initialPlayerState);

  useEffect(() => {
    let active = true;

    // Subscribe to native playback events first so mount-time sync events aren't missed
    const unsubscribe = narrationPlayerService.subscribe(state => {
      if (active) {
        setPlayerState(state);
      }
    });

    (async () => {
      try {
        const nativeState = await narrationPlayerService.getPlayerState();
        if (active) {
          setPlayerState(nativeState);
        }
        if (nativeState.bookId && nativeState.state !== 'idle') return;
        const prefs = await narrationPipelineService.getPreferences();
        await narrationPlayerService.setEngineConfig(
          prefs.voiceId,
          prefs.expression,
          prefs.multiVoice,
        );
        await narrationPlayerService.setSpeed(prefs.speed);
        const syncedState = await narrationPlayerService.getPlayerState();
        if (active) {
          setPlayerState(syncedState);
        }
      } catch {
        // ignore startup sync error
      }
    })();

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const resolvePlaybackOptions = useCallback(
    async (bookId: string, voiceId?: string, expression?: string, speed?: number) => {
      let effectiveVoice = voiceId;
      let effectiveExpression = expression;
      let effectiveMultiVoice = true;
      let effectiveSpeed = speed;
      try {
        const prefs = await narrationPipelineService.getPreferences(bookId);
        if (!effectiveVoice) {
          effectiveVoice = prefs.voiceId || 'af_heart';
        }
        if (!effectiveExpression) {
          effectiveExpression = prefs.expression || 'natural';
        }
        if (typeof effectiveSpeed !== 'number' || !Number.isFinite(effectiveSpeed)) {
          effectiveSpeed = prefs.speed || playerState.speed;
        }
        effectiveMultiVoice = prefs.multiVoice ?? true;
      } catch {
        if (!effectiveVoice) {
          effectiveVoice = 'af_heart';
        }
        if (!effectiveExpression) {
          effectiveExpression = 'natural';
        }
        if (typeof effectiveSpeed !== 'number' || !Number.isFinite(effectiveSpeed)) {
          effectiveSpeed = playerState.speed;
        }
      }
      return {
        voiceId: effectiveVoice,
        expression: effectiveExpression,
        speed: effectiveSpeed ?? playerState.speed,
        multiVoice: effectiveMultiVoice,
      };
    },
    [playerState.speed],
  );

  const play = useCallback(
    async (
      bookId: string,
      chapterId: string,
      sentenceIndex: number,
      voiceId?: string,
      expression?: string,
      speed?: number,
      pageSize?: number,
    ) => {
      const opts = await resolvePlaybackOptions(bookId, voiceId, expression, speed);
      return narrationPlayerService.play(
        bookId,
        chapterId,
        sentenceIndex,
        opts.voiceId,
        opts.expression,
        opts.speed,
        pageSize,
        'kokoro',
        opts.multiVoice,
      );
    },
    [resolvePlaybackOptions],
  );

  const playShortIntro = useCallback(
    async (
      bookId: string,
      targetChapterId?: string | null,
      targetSentenceIndex?: number,
      voiceId?: string,
      expression?: string,
      speed?: number,
      pageSize?: number,
    ) => {
      const opts = await resolvePlaybackOptions(bookId, voiceId, expression, speed);
      return narrationPlayerService.playShortIntro(
        bookId,
        targetChapterId,
        targetSentenceIndex,
        opts.voiceId,
        opts.expression,
        opts.speed,
        pageSize,
        opts.multiVoice,
      );
    },
    [resolvePlaybackOptions],
  );

  const playAtTime = useCallback(
    async (
      bookId: string,
      chapterId: string,
      positionMs: number,
      voiceId?: string,
      expression?: string,
      speed?: number,
      pageSize?: number,
    ) => {
      const opts = await resolvePlaybackOptions(bookId, voiceId, expression, speed);
      return narrationPlayerService.playAtTime(
        bookId,
        chapterId,
        positionMs,
        opts.voiceId,
        opts.expression,
        opts.speed,
        pageSize,
        'kokoro',
        opts.multiVoice,
      );
    },
    [resolvePlaybackOptions],
  );

  const pause = useCallback(async () => {
    return narrationPlayerService.pause();
  }, []);

  const resume = useCallback(async () => {
    return narrationPlayerService.resume();
  }, []);

  const stop = useCallback(async () => {
    return narrationPlayerService.stop();
  }, []);

  const seekSentence = useCallback(async (sentenceIndex: number) => {
    return narrationPlayerService.seekSentence(sentenceIndex);
  }, []);

  const nextSentence = useCallback(async () => {
    return narrationPlayerService.nextSentence();
  }, []);

  const prevSentence = useCallback(async () => {
    return narrationPlayerService.prevSentence();
  }, []);

  const skipTime = useCallback(async (deltaMs: number) => {
    return narrationPlayerService.skipTime(deltaMs);
  }, []);

  const seekTime = useCallback(async (positionMs: number) => {
    return narrationPlayerService.seekTime(positionMs);
  }, []);

  const setSpeed = useCallback(async (speed: number, bookId?: string) => {
    const clampedSpeed = Math.min(2.0, Math.max(0.75, speed));
    if (bookId && playerState.bookId && playerState.bookId !== bookId && playerState.state !== 'idle') {
      await narrationPipelineService.savePreferences({speed: clampedSpeed}, bookId);
      return true;
    }
    setPlayerState(prev => ({ ...prev, speed: clampedSpeed }));
    const speedPromise = narrationPlayerService.setSpeed(clampedSpeed);
    narrationPipelineService
      .savePreferences({ speed: clampedSpeed }, bookId)
      .catch(() => undefined);
    return speedPromise;
  }, [playerState.bookId, playerState.state]);

  const setEngineConfig = useCallback(
    async (voiceId?: string, expression?: string, multiVoice?: boolean) => {
      setPlayerState(prev => ({
        ...prev,
        ...(voiceId ? { voiceId } : {}),
        ...(expression ? { expression } : {}),
        ...(typeof multiVoice === 'boolean' ? { multiVoice } : {}),
      }));
      return narrationPlayerService.setEngineConfig(voiceId, expression, multiVoice);
    },
    [],
  );

  const setSleepTimer = useCallback(async (preset: SleepTimerPreset) => {
    return narrationPlayerService.setSleepTimer(preset);
  }, []);

  const value = useMemo<NarrationPlayerContextValue>(() => ({
    playerState,
    isPlaying: playerState.state === 'playing',
    isBuffering: playerState.state === 'buffering',
    play,
    playShortIntro,
    playAtTime,
    pause,
    resume,
    stop,
    seekSentence,
    nextSentence,
    prevSentence,
    skipTime,
    seekTime,
    setSpeed,
    setEngineConfig,
    setSleepTimer,
  }), [
    playerState,
    play,
    playShortIntro,
    playAtTime,
    pause,
    resume,
    stop,
    seekSentence,
    nextSentence,
    prevSentence,
    skipTime,
    seekTime,
    setSpeed,
    setEngineConfig,
    setSleepTimer,
  ]);

  return (
    <NarrationPlayerContext.Provider value={value}>
      {children}
    </NarrationPlayerContext.Provider>
  );
}

const defaultFallbackValue: NarrationPlayerContextValue = {
  playerState: initialPlayerState,
  isPlaying: false,
  isBuffering: false,
  play: async () => false,
  playShortIntro: async () => false,
  playAtTime: async () => false,
  pause: async () => false,
  resume: async () => false,
  stop: async () => false,
  seekSentence: async () => false,
  nextSentence: async () => false,
  prevSentence: async () => false,
  skipTime: async () => false,
  seekTime: async () => false,
  setSpeed: async () => false,
  setEngineConfig: async () => false,
  setSleepTimer: async () => false,
};

export function useNarrationPlayer(): NarrationPlayerContextValue {
  const ctx = useContext(NarrationPlayerContext);
  return ctx ?? defaultFallbackValue;
}
