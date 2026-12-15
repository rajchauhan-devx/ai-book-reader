import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {
  initialNarrationSnapshot,
  narrationEngineService,
  type NarrationEngineSnapshot,
  type PerformanceMode,
  type VoiceTestResult,
} from '../services/narrationEngine';
import {narrationPipelineService} from '../services/narrationPipeline';

type NarrationContextValue = {
  status: NarrationEngineSnapshot;
  result: VoiceTestResult | null;
  error: string | null;
  testNaturalVoice: (voiceId?: string, text?: string, expression?: string) => Promise<void>;
  testPhoneVoice: (text?: string) => Promise<void>;
  stop: () => Promise<void>;
  setPerformanceMode: (mode: PerformanceMode) => Promise<void>;
  refresh: () => Promise<void>;
};

const NarrationContext = createContext<NarrationContextValue | null>(null);

export function NarrationEngineProvider({children}: {children: React.ReactNode}) {
  const [status, setStatus] = useState(initialNarrationSnapshot);
  const [result, setResult] = useState<VoiceTestResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setStatus(await narrationEngineService.getStatus());
  }, []);

  useEffect(() => {
    let mounted = true;
    const unsubscribe = narrationEngineService.subscribe(snapshot => {
      if (mounted) {
        setStatus(snapshot);
      }
    });
    refresh().catch(refreshError => {
      if (mounted) {
        setError(
          refreshError instanceof Error
            ? refreshError.message
            : 'The voice engine could not be checked.',
        );
      }
    });
    return () => {
      mounted = false;
      unsubscribe();
    };
  }, [refresh]);

  const test = useCallback(
    async (preferNatural: boolean, text?: string, voiceId?: string, expression?: string) => {
      setError(null);
      setResult(null);
      try {
        setResult(
          await narrationEngineService.test(preferNatural, text, voiceId, expression),
        );
      } catch (testError) {
        const message =
          testError instanceof Error
            ? testError.message
            : 'The voice test failed.';
        if (!message.toLowerCase().includes('cancel')) {
          setError(message);
        }
      }
    },
    [],
  );

  const stop = useCallback(async () => {
    await narrationEngineService.cancel();
    setStatus(current => ({
      ...current,
      state: 'idle',
      running: false,
      message: 'Voice test stopped',
    }));
  }, []);

  const setPerformanceMode = useCallback(
    async (mode: PerformanceMode) => {
      const persisted = await narrationEngineService.setMode(mode);
      setStatus(current => ({...current, performanceMode: persisted}));
      await refresh().catch(() => undefined);
    },
    [refresh],
  );

  const testNaturalVoice = useCallback(
    async (voiceId?: string, text?: string, expression?: string) => {
      let resolvedVoice = typeof voiceId === 'string' && voiceId.trim().length > 0 ? voiceId : undefined;
      let resolvedExpr = typeof expression === 'string' && expression.trim().length > 0 ? expression : undefined;
      if (!resolvedVoice || !resolvedExpr) {
        const prefs = await narrationPipelineService.getPreferences().catch(() => null);
        if (!resolvedVoice) resolvedVoice = prefs?.voiceId;
        if (!resolvedExpr) resolvedExpr = prefs?.expression;
      }
      await test(
        true,
        typeof text === 'string' ? text : undefined,
        resolvedVoice,
        resolvedExpr,
      );
    },
    [test],
  );

  const value = useMemo<NarrationContextValue>(
    () => ({
      status,
      result,
      error,
      testNaturalVoice,
      testPhoneVoice: (text?: string) =>
        test(true, typeof text === 'string' ? text : undefined),
      stop,
      setPerformanceMode,
      refresh,
    }),
    [error, refresh, result, setPerformanceMode, status, stop, test, testNaturalVoice],
  );

  return (
    <NarrationContext.Provider value={value}>
      {children}
    </NarrationContext.Provider>
  );
}

const defaultNarrationContextValue: NarrationContextValue = {
  status: initialNarrationSnapshot,
  result: null,
  error: null,
  testNaturalVoice: async () => {},
  testPhoneVoice: async () => {},
  stop: async () => {},
  setPerformanceMode: async () => {},
  refresh: async () => {},
};

export function useNarrationEngine() {
  const value = useContext(NarrationContext);
  return value ?? defaultNarrationContextValue;
}

export default NarrationEngineProvider;
