import React from 'react';
import { Image } from 'react-native';
import TestRenderer, { act } from 'react-test-renderer';
import { BookCover } from '../src/components/BookCover';
import { BookDetailsScreen } from '../src/screens/BookDetailsScreen';
import type { Book } from '../src/types/library';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({ navigate: mockNavigate, goBack: mockGoBack }),
  useRoute: () => ({ params: { bookId: 'pdf-book-1' } }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('../src/theme/ThemeProvider', () => ({
  useAppTheme: () => ({
    colors: require('../src/theme/tokens').lightColors,
    isDark: false,
    preference: 'light',
  }),
}));

jest.mock('../src/components/Screen', () => ({
  Screen: ({ children }: { children: React.ReactNode }) => children,
}));

jest.mock('../src/components/BookMetadataEditor', () => ({
  BookMetadataEditor: () => null,
}));

jest.mock('../src/components/BookPreparationPanel', () => ({
  BookPreparationPanel: () => null,
}));

const pdfBookWithCover: Book = {
  id: 'pdf-book-1',
  title: 'Architecture Notes',
  author: 'Ada Lovelace',
  genre: 'Design',
  progress: 12,
  remaining: '12% complete',
  format: 'pdf',
  parserVersion: 'pdf-1',
  cover: {
    background: '#243A35',
    accent: '#D9A64A',
    mark: 'AN',
    imageUri: 'file:///books/pdf-book-1/cover-1.jpg',
  },
};

let mockBookValue: Book = pdfBookWithCover;

jest.mock('../src/services/bookLibrary', () => ({
  bookLibraryService: {
    listChapters: jest.fn().mockResolvedValue([]),
  },
  formatBookBytes: (bytes: number) => `${bytes} B`,
}));

jest.mock('../src/state/LibraryProvider', () => ({
  useLibrary: () => ({
    books: [mockBookValue],
    loading: false,
    removeBook: jest.fn(),
  }),
}));

describe('BookCover & BookDetailsScreen cover framing', () => {
  beforeEach(() => {
    mockBookValue = pdfBookWithCover;
  });

  it('renders embedded cover images and supports uncropped contain mode with error fallback', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(
        <BookCover book={pdfBookWithCover} resizeMode="contain" />,
      );
    });

    const image = renderer.root.findByType(Image);
    expect(image.props.source).toEqual({ uri: pdfBookWithCover.cover.imageUri });
    expect(image.props.resizeMode).toBe('contain');

    await act(async () => {
      image.props.onError();
    });

    expect(renderer.root.findAllByType(Image)).toHaveLength(0);
  });

  it('frames embedded cover artwork uncropped on BookDetailsScreen', async () => {
    let renderer!: TestRenderer.ReactTestRenderer;
    await act(async () => {
      renderer = TestRenderer.create(<BookDetailsScreen />);
    });

    const cover = renderer.root.findByType(BookCover);
    expect(cover.props.resizeMode).toBe('contain');
    const image = renderer.root.findByType(Image);
    expect(image.props.source).toEqual({ uri: pdfBookWithCover.cover.imageUri });
  });
});
