import { Platform } from 'react-native';

export type ReaderFontId =
  | 'literata'
  | 'garamond'
  | 'slab'
  | 'inter'
  | 'atkinson';

export type ReaderFontFamily = ReaderFontId | 'serif' | 'sans';

export type ReaderFontOption = {
  id: ReaderFontId;
  label: string;
  descriptor: string;
  sample: string;
  androidFontFamily: string;
  iosFontFamily: string;
};

export const READER_FONTS: readonly ReaderFontOption[] = [
  {
    id: 'literata',
    label: 'Literata',
    descriptor: 'Book serif',
    sample: 'Aa',
    androidFontFamily: 'Literata',
    iosFontFamily: 'Georgia',
  },
  {
    id: 'garamond',
    label: 'Garamond',
    descriptor: 'Classic novel',
    sample: 'Aa',
    androidFontFamily: 'EBGaramond',
    iosFontFamily: 'Palatino',
  },
  {
    id: 'slab',
    label: 'Roboto Slab',
    descriptor: 'Warm slab',
    sample: 'Aa',
    androidFontFamily: 'RobotoSlab',
    iosFontFamily: 'Rockwell',
  },
  {
    id: 'inter',
    label: 'Inter',
    descriptor: 'Modern sans',
    sample: 'Aa',
    androidFontFamily: 'Inter',
    iosFontFamily: 'System',
  },
  {
    id: 'atkinson',
    label: 'Atkinson',
    descriptor: 'Easy-read',
    sample: 'Aa',
    androidFontFamily: 'AtkinsonHyperlegible',
    iosFontFamily: 'Avenir Next',
  },
] as const;

export function normalizeReaderFontId(value: unknown): ReaderFontId {
  switch (value) {
    case 'literata':
    case 'serif':
      return 'literata';
    case 'garamond':
      return 'garamond';
    case 'slab':
      return 'slab';
    case 'inter':
    case 'sans':
      return 'inter';
    case 'atkinson':
      return 'atkinson';
    default:
      return 'literata';
  }
}

export function getReaderFontOption(value: unknown): ReaderFontOption {
  const id = normalizeReaderFontId(value);
  return READER_FONTS.find(font => font.id === id) ?? READER_FONTS[0];
}

export function resolveReaderFontFamily(value: unknown): string {
  const option = getReaderFontOption(value);
  return Platform.OS === 'ios' ? option.iosFontFamily : option.androidFontFamily;
}
