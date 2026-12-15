import AsyncStorage from '@react-native-async-storage/async-storage';
import type {PreferencesRepository} from './contracts';
import type {ThemePreference} from '../theme/tokens';

const keys = {
  theme: '@ai-book-reader/theme',
  onboarding: '@ai-book-reader/onboarding-complete',
  accessibility: '@ai-book-reader/accessibility-prefs',
} as const;

export type AccessibilityPreferences = {
  highContrastText: boolean;
  largerControls: boolean;
  reduceMotion: boolean;
};

export const defaultAccessibilityPreferences: AccessibilityPreferences = {
  highContrastText: false,
  largerControls: false,
  reduceMotion: false,
};

export function normalizeAccessibilityPreferences(
  value: unknown,
): AccessibilityPreferences {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return defaultAccessibilityPreferences;
  }
  const record = value as Record<string, unknown>;
  return {
    highContrastText: Boolean(record.highContrastText),
    largerControls: Boolean(record.largerControls),
    reduceMotion: Boolean(record.reduceMotion),
  };
}

export const accessibilityPreferencesRepository = {
  async get(): Promise<AccessibilityPreferences> {
    const raw = await AsyncStorage.getItem(keys.accessibility);
    if (!raw) return defaultAccessibilityPreferences;
    try {
      return normalizeAccessibilityPreferences(JSON.parse(raw));
    } catch {
      return defaultAccessibilityPreferences;
    }
  },

  async set(value: AccessibilityPreferences): Promise<AccessibilityPreferences> {
    const normalized = normalizeAccessibilityPreferences(value);
    await AsyncStorage.setItem(keys.accessibility, JSON.stringify(normalized));
    return normalized;
  },
};

function isThemePreference(value: string | null): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

class AsyncPreferencesRepository implements PreferencesRepository {
  async getTheme(): Promise<ThemePreference> {
    const value = await AsyncStorage.getItem(keys.theme);
    return isThemePreference(value) ? value : 'system';
  }

  async setTheme(theme: ThemePreference): Promise<void> {
    await AsyncStorage.setItem(keys.theme, theme);
  }

  async hasCompletedOnboarding(): Promise<boolean> {
    return (await AsyncStorage.getItem(keys.onboarding)) === 'true';
  }

  async completeOnboarding(): Promise<void> {
    await AsyncStorage.setItem(keys.onboarding, 'true');
  }
}

export const preferencesRepository: PreferencesRepository =
  new AsyncPreferencesRepository();

