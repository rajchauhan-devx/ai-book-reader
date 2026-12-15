import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { BookDetailsScreen } from '../src/screens/BookDetailsScreen';
import type { Book, BookChapter } from '../src/types/library';

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();
const mockNavigation = { navigate: mockNavigate, goBack: mockGoBack };
const mockRemoveBook = jest.fn();

let mockRouteBookId = 'book-1';

jest.mock('@react-navigation/native', () => ({
  useNavigation: () => mockNavigation,
  useRoute: () => ({ params: { bookId: mockRouteBookId } }),
}));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 24, bottom: 16, left: 0, right: 0 }),
}));

let mockIsDark = true;

jest.mock('../src/theme/ThemeProvider', () => ({
  useAppTheme: () => {
    const tokens = require('../src/theme/tokens');
    return {
      colors: mockIsDark ? tokens.darkColors : tokens.lightColors,
      isDark: mockIsDark,
      preference: mockIsDark ? 'dark' : 'light',
    };
  },
}));

jest.mock('../src/components/BookMetadataEditor', () => ({
  BookMetadataEditor: () => {
    const ReactLib = require('react');
    const { Text } = require('react-native');
    return ReactLib.createElement(Text, null, 'MockMetadataEditor');
  },
}));

jest.mock('../src/components/BookPreparationPanel', () => ({
  BookPreparationPanel: () => {
    const ReactLib = require('react');
    const { Text } = require('react-native');
    return ReactLib.createElement(Text, null, 'MockPreparationPanel');
  },
}));

const mockChapters: BookChapter[] = [
  { id: 'ch-1', title: 'Prologue', ordinal: 0, sourceAnchor: 'ch1.xhtml' },
  { id: 'ch-2', title: 'Chapter 1: Into the Mirror', ordinal: 1, sourceAnchor: 'ch2.xhtml' },
];

const mockListChapters = jest.fn().mockResolvedValue(mockChapters);
const mockGetBookIntroPlan = jest.fn().mockResolvedValue(null);
const mockAnnotationsList = jest.fn().mockResolvedValue([
  {
    id: 'a-1',
    bookId: 'book-1',
    bookTitle: 'The Mirror of Infinite Endings',
    chapterId: 'ch-1',
    chapterTitle: 'Prologue',
    sentenceIndex: 0,
    text: 'Quote',
    type: 'bookmark',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
]);

jest.mock('../src/services/bookLibrary', () => ({
  bookLibraryService: {
    listChapters: (...args: unknown[]) => mockListChapters(...args),
    getBookIntroPlan: (...args: unknown[]) => mockGetBookIntroPlan(...args),
  },
  formatBookBytes: (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`,
}));

jest.mock('../src/services/annotations', () => ({
  annotationsService: {
    list: (...args: unknown[]) => mockAnnotationsList(...args),
  },
}));

const readyBook: Book = {
  id: 'book-1',
  title: 'The Mirror of Infinite Endings',
  author: 'Stephanie Garber',
  genre: 'Fictional',
  progress: 35,
  remaining: '4h 12m left',
  format: 'epub',
  sourceSizeBytes: 53 * 1024 * 1024,
  parserVersion: 'epub-2',
  cover: {
    background: '#24243D',
    accent: '#DEF85D',
    mark: 'ME',
  },
};

const unpreparedBook: Book = {
  id: 'book-2',
  title: 'Unprepared PDF',
  author: 'Unknown author',
  genre: 'Default',
  progress: 0,
  remaining: 'Ready to prepare',
  format: 'pdf',
  sourceSizeBytes: 8 * 1024 * 1024,
  cover: {
    background: '#243A35',
    accent: '#D9A64A',
    mark: 'UP',
  },
};

let mockBooks: Book[] = [readyBook, unpreparedBook];

jest.mock('../src/state/LibraryProvider', () => ({
  useLibrary: () => ({
    books: mockBooks,
    loading: false,
    removeBook: mockRemoveBook,
  }),
}));

function getAllText(root: TestRenderer.ReactTestInstance): string[] {
  return root
    .findAll(node => String(node.type) === 'Text')
    .map(node => node.children.map(child => (typeof child === 'string' ? child : '')).join(''))
    .filter(Boolean);
}

async function renderScreen(): Promise<TestRenderer.ReactTestRenderer> {
  let renderer!: TestRenderer.ReactTestRenderer;
  await act(async () => {
    renderer = TestRenderer.create(<BookDetailsScreen />);
    await Promise.resolve();
    await Promise.resolve();
  });
  return renderer;
}

describe('BookDetailsScreen', () => {
  let activeRenderer: TestRenderer.ReactTestRenderer | null = null;

  beforeEach(() => {
    jest.clearAllMocks();
    activeRenderer = null;
    mockRouteBookId = 'book-1';
    mockIsDark = true;
    mockBooks = [readyBook, unpreparedBook];
    mockListChapters.mockResolvedValue(mockChapters);
    mockGetBookIntroPlan.mockResolvedValue(null);
    mockAnnotationsList.mockResolvedValue([
      {
        id: 'a-1',
        bookId: 'book-1',
        bookTitle: 'The Mirror of Infinite Endings',
        chapterId: 'ch-1',
        chapterTitle: 'Prologue',
        sentenceIndex: 0,
        text: 'Quote',
        type: 'bookmark',
        createdAt: '2026-01-01T00:00:00Z',
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ]);
  });

  afterEach(async () => {
    if (activeRenderer) {
      await act(async () => {
        activeRenderer!.unmount();
      });
      activeRenderer = null;
    }
  });

  it('renders book identity, metadata chips, progress card, details grid, and triggers Read/Listen', async () => {
    const renderer = await renderScreen();
    activeRenderer = renderer;

    const texts = getAllText(renderer.root);
    expect(texts).toContain('FICTIONAL');
    expect(texts).toContain('The Mirror of Infinite Endings');
    expect(texts).toContain('Stephanie Garber');
    expect(texts).toContain('EPUB · 53 MB');
    expect(texts).toContain('2 chapters');
    expect(texts).toContain('35%');
    expect(texts).toContain('1 saved');
    expect(texts).toContain('1 passage');
    expect(texts).toContain('Kokoro AI voice');

    const readBtn = renderer.root.findByProps({ accessibilityLabel: 'Read' });
    const listenBtn = renderer.root.findByProps({ accessibilityLabel: 'Listen' });
    const backBtn = renderer.root.findByProps({ accessibilityLabel: 'Back' });

    act(() => {
      readBtn.props.onPress();
      listenBtn.props.onPress();
      backBtn.props.onPress();
    });

    expect(mockNavigate).toHaveBeenCalledWith('Reader', {
      bookId: 'book-1',
      initialChapterId: undefined,
      mode: 'read',
    });
    expect(mockNavigate).toHaveBeenCalledWith('Reader', {
      bookId: 'book-1',
      initialChapterId: undefined,
      mode: 'audiobook',
    });
    expect(mockGoBack).toHaveBeenCalledTimes(1);
  });

  it('expands Contents and navigates to a selected chapter', async () => {
    const renderer = await renderScreen();
    activeRenderer = renderer;

    const contentsBtn = renderer.root.findByProps({ accessibilityLabel: 'Contents' });
    expect(contentsBtn.props.accessibilityState).toEqual({ expanded: false });

    act(() => {
      contentsBtn.props.onPress();
    });

    const updatedContentsBtn = renderer.root.findByProps({ accessibilityLabel: 'Contents' });
    expect(updatedContentsBtn.props.accessibilityState).toEqual({ expanded: true });

    const texts = getAllText(renderer.root);
    expect(texts).toContain('Prologue');
    expect(texts).toContain('Chapter 1: Into the Mirror');

    const chapterPressable = renderer.root
      .findAllByProps({ accessibilityRole: 'button' })
      .find(node => getAllText(node).includes('Chapter 1: Into the Mirror'));

    expect(chapterPressable).toBeDefined();
    act(() => {
      chapterPressable!.props.onPress();
    });

    expect(mockNavigate).toHaveBeenCalledWith('Reader', {
      bookId: 'book-1',
      initialChapterId: 'ch-2',
      mode: 'read',
    });
  });

  it('expands Manage book section to reveal metadata, preparation, and removal controls', async () => {
    mockIsDark = false;
    const renderer = await renderScreen();
    activeRenderer = renderer;

    const manageBtn = renderer.root
      .findAllByProps({ accessibilityRole: 'button' })
      .find(node => getAllText(node).includes('Manage book'));

    expect(manageBtn).toBeDefined();
    act(() => {
      manageBtn!.props.onPress();
    });

    const texts = getAllText(renderer.root);
    expect(texts).toContain('MockMetadataEditor');
    expect(texts).toContain('MockPreparationPanel');
    expect(texts).toContain('Remove from library');
  });

  it('renders preparation panel directly when book text is not ready yet', async () => {
    mockRouteBookId = 'book-2';
    const renderer = await renderScreen();
    activeRenderer = renderer;

    const texts = getAllText(renderer.root);
    expect(texts).toContain('Unprepared PDF');
    expect(texts).toContain('MockPreparationPanel');
    expect(renderer.root.findAllByProps({ accessibilityLabel: 'Read' })).toHaveLength(0);
  });

  it('renders fallback view when book does not exist', async () => {
    mockRouteBookId = 'non-existent';
    const renderer = await renderScreen();
    activeRenderer = renderer;

    const texts = getAllText(renderer.root);
    expect(texts).toContain('Book not found');
    const backBtn = renderer.root.findByProps({ accessibilityLabel: 'Back to library' });
    act(() => {
      backBtn.props.onPress();
    });
    expect(mockGoBack).toHaveBeenCalled();
  });

  it('opens audio intro modal on unstarted book when intro exists and launches short intro or story skip', async () => {
    const freshBook: Book = { ...readyBook, id: 'fresh-1', progress: 0 };
    mockBooks = [freshBook];
    mockRouteBookId = 'fresh-1';
    mockGetBookIntroPlan.mockResolvedValue({
      bookId: 'fresh-1',
      hasIntro: true,
      storyStartChapterIndex: 1,
      storyStartChapterId: 'ch-2',
      storyStartChapterTitle: 'Chapter 1: Into the Mirror',
      storyStartSentenceIndex: 0,
      skippedFrontMatterTitles: ['Copyright'],
      writtenIntroTitles: ['Introduction'],
      hasWrittenIntro: true,
      shortIntroText: 'A concise written intro explaining the core premise.',
      estimatedDurationSec: 40,
      sourceWordCount: 420,
      shortWordCount: 9,
      introSections: [],
    });

    const renderer = await renderScreen();
    activeRenderer = renderer;

    const listenBtn = renderer.root.findByProps({ accessibilityLabel: 'Listen' });
    act(() => {
      listenBtn.props.onPress();
    });

    const texts = getAllText(renderer.root);
    expect(texts).toContain('Listen intro in short');
    expect(texts).toContain('Skip intro & start story');

    const previewBtn = renderer.root.findByProps({ accessibilityLabel: 'Preview short intro text' });
    act(() => {
      previewBtn.props.onPress();
    });
    expect(getAllText(renderer.root)).toContain('A concise written intro explaining the core premise.');

    const shortBtn = renderer.root.findByProps({ accessibilityLabel: 'Listen to intro in short' });
    act(() => {
      shortBtn.props.onPress();
    });

    expect(mockNavigate).toHaveBeenCalledWith('Reader', {
      bookId: 'fresh-1',
      initialChapterId: 'ch-2',
      initialSentenceIndex: 0,
      mode: 'audiobook',
      initialPlayAction: 'short_intro',
    });

    const quickBar = renderer.root.findByProps({ accessibilityLabel: 'Audio intro and story skip options' });
    act(() => {
      quickBar.props.onPress();
    });
    const skipBtn = renderer.root.findByProps({ accessibilityLabel: 'Skip intro and start story' });
    act(() => {
      skipBtn.props.onPress();
    });
    expect(mockNavigate).toHaveBeenCalledWith('Reader', {
      bookId: 'fresh-1',
      initialChapterId: 'ch-2',
      initialSentenceIndex: 0,
      mode: 'audiobook',
      initialPlayAction: 'story_start',
    });
  });
});
