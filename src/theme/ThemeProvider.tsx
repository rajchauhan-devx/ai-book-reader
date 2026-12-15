import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import {useColorScheme} from 'react-native';
import {
  accessibilityPreferencesRepository,
  defaultAccessibilityPreferences,
  preferencesRepository,
  type AccessibilityPreferences,
} from '../services/preferences';
import {
  AppColors,
  darkColors,
  lightColors,
  ThemePreference,
} from './tokens';

type AppThemeContextValue = {
  colors: AppColors;
  isDark: boolean;
  preference: ThemePreference;
  setPreference: (preference: ThemePreference) => void;
  accessibility: AccessibilityPreferences;
  setAccessibility: (patch: Partial<AccessibilityPreferences>) => Promise<void>;
};

const AppThemeContext = createContext<AppThemeContextValue | null>(null);

export function AppThemeProvider({children}: {children: React.ReactNode}) {
  const systemScheme = useColorScheme();
  const [preference, setPreference] = useState<ThemePreference>('system');
  const [accessibility, setAccessibilityState] =
    useState<AccessibilityPreferences>(defaultAccessibilityPreferences);

  useEffect(() => {
    let mounted = true;
    preferencesRepository
      .getTheme()
      .then(savedTheme => {
        if (mounted) {
          setPreference(savedTheme);
        }
      })
      .catch(() => undefined);
    accessibilityPreferencesRepository
      .get()
      .then(savedA11y => {
        if (mounted) {
          setAccessibilityState(savedA11y);
        }
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, []);

  const updatePreference = useCallback((nextPreference: ThemePreference) => {
    setPreference(nextPreference);
    preferencesRepository.setTheme(nextPreference).catch(() => undefined);
  }, []);

  const updateAccessibility = useCallback(
    async (patch: Partial<AccessibilityPreferences>) => {
      const merged = {...accessibility, ...patch};
      const saved = await accessibilityPreferencesRepository
        .set(merged)
        .catch(() => merged);
      setAccessibilityState(saved);
    },
    [accessibility],
  );

  const isDark =
    preference === 'system' ? systemScheme === 'dark' : preference === 'dark';
  const baseColors: AppColors = isDark ? darkColors : lightColors;
  const colors = useMemo<AppColors>(() => {
    if (!accessibility.highContrastText) {
      return baseColors;
    }
    return isDark
      ? {
          ...darkColors,
          ink: '#FFFFFF',
          inkMuted: '#D1D5DB',
          border: '#4B5563',
        }
      : {
          ...lightColors,
          ink: '#09090B',
          inkMuted: '#44403C',
          border: '#B8AFA0',
        };
  }, [accessibility.highContrastText, baseColors, isDark]);

  const value = useMemo(
    () => ({
      colors,
      isDark,
      preference,
      setPreference: updatePreference,
      accessibility,
      setAccessibility: updateAccessibility,
    }),
    [
      accessibility,
      colors,
      isDark,
      preference,
      updateAccessibility,
      updatePreference,
    ],
  );

  return (
    <AppThemeContext.Provider value={value}>
      {children}
    </AppThemeContext.Provider>
  );
}

export function useAppTheme() {
  const value = useContext(AppThemeContext);
  if (!value) {
    throw new Error('useAppTheme must be used inside AppThemeProvider');
  }
  return value;
}
