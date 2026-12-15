import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  defaultReaderPreferences,
  normalizeReaderPreferences,
  readerPreferencesRepository,
} from '../src/services/readerPreferences';
import {
  getReaderFontOption,
  READER_FONTS,
  resolveReaderFontFamily,
} from '../src/services/readerFonts';

describe('reader appearance preferences', () => {
  beforeEach(() => jest.clearAllMocks());

  it('exposes exactly the 5 curated reading fonts', () => {
    expect(READER_FONTS).toHaveLength(5);
    expect(READER_FONTS.map(f => f.id)).toEqual([
      'literata',
      'garamond',
      'slab',
      'inter',
      'atkinson',
    ]);
  });

  it('bounds unsafe or stale stored values and migrates legacy serif/sans', () => {
    expect(
      normalizeReaderPreferences({
        fontFamily: 'unknown',
        fontSize: 200,
        lineHeight: 0.2,
      }),
    ).toEqual({ fontFamily: 'literata', fontSize: 28, lineHeight: 1.4 });

    expect(
      normalizeReaderPreferences({
        fontFamily: 'serif',
        fontSize: 20,
        lineHeight: 1.7,
      }).fontFamily,
    ).toBe('literata');

    expect(
      normalizeReaderPreferences({
        fontFamily: 'sans',
        fontSize: 20,
        lineHeight: 1.7,
      }).fontFamily,
    ).toBe('inter');

    expect(normalizeReaderPreferences(null)).toEqual(defaultReaderPreferences);
  });

  it('loads defaults for damaged JSON and persists all 5 curated font choices', async () => {
    jest.mocked(AsyncStorage.getItem).mockResolvedValueOnce('{damaged');
    await expect(readerPreferencesRepository.get()).resolves.toEqual(
      defaultReaderPreferences,
    );

    await expect(
      readerPreferencesRepository.set({
        fontFamily: 'atkinson',
        fontSize: 23.6,
        lineHeight: 1.84,
      }),
    ).resolves.toEqual({ fontFamily: 'atkinson', fontSize: 24, lineHeight: 1.8 });

    expect(AsyncStorage.setItem).toHaveBeenCalledWith(
      '@ai-book-reader/reader-appearance',
      JSON.stringify({ fontFamily: 'atkinson', fontSize: 24, lineHeight: 1.8 }),
    );

    expect(getReaderFontOption('garamond').label).toBe('Garamond');
    expect(resolveReaderFontFamily('slab')).toBeTruthy();
  });
});
