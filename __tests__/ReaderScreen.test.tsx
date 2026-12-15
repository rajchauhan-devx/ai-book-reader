import React from 'react';
import TestRenderer, { act } from 'react-test-renderer';
import { ReaderScreen } from '../src/screens/ReaderScreen';
import { ReaderPlayerBar } from '../src/components/ReaderPlayerBar';
import { ListenPlayerView } from '../src/components/ListenPlayerView';
import { bookLibraryService } from '../src/services/bookLibrary';
import type { Book, ChapterPage } from '../src/types/library';
import type { PlaybackState } from '../src/services/narrationPlayer';

let mockRouteParams: {
  bookId: string;
  initialChapterId?: string;
  initialSentenceIndex?: number;
  mode?: 'read' | 'audiobook';
  initialPlayAction?: 'short_intro' | 'story_start' | 'beginning';
} = { bookId: 'test-book' };

const mockNavigate = jest.fn();
const mockGoBack = jest.fn();

jest.mock('@react-navigation/native', () => ({
  useRoute: () => ({ params: mockRouteParams }),
  useNavigation: () => ({ navigate: mockNavigate, goBack: mockGoBack }),
}));

jest.mock('../src/theme/ThemeProvider', () => ({
  useAppTheme: () => ({
    colors: require('../src/theme/tokens').lightColors,
    isDark: false,
    preference: 'system',
    setPreference: jest.fn(),
  }),
}));

let mockPlayerStateValue = {
  state: 'idle' as PlaybackState,
  bookId: null as string | null,
  chapterId: null as string | null,
  bookTitle: null as string | null,
  chapterTitle: null as string | null,
  sentenceIndex: 0,
  totalSentences: 0,
  positionMs: 0,
  durationMs: 0,
  speed: 1.0,
  sleepTimerSecondsRemaining: 0,
  isSleepTimerActive: false,
  sleepTimerEndOfChapter: false,
};

const mockPlayerPlay = jest.fn().mockResolvedValue(true);
const mockPlayerPlayShortIntro = jest.fn().mockResolvedValue(true);
const mockPlayerPlayAtTime = jest.fn().mockResolvedValue(true);
const mockPlayerPause = jest.fn().mockResolvedValue(true);
const mockPlayerStop = jest.fn().mockResolvedValue(true);
const mockPlayerSkipTime = jest.fn().mockResolvedValue(true);
const mockPlayerSeekTime = jest.fn().mockResolvedValue(true);

jest.mock('../src/state/NarrationPlayerProvider', () => ({
  useNarrationPlayer: () => ({
    get playerState() {
      return mockPlayerStateValue;
    },
    get isPlaying() {
      return mockPlayerStateValue.state === 'playing';
    },
    get isBuffering() {
      return mockPlayerStateValue.state === 'buffering';
    },
    play: mockPlayerPlay,
    playShortIntro: mockPlayerPlayShortIntro,
    playAtTime: mockPlayerPlayAtTime,
    pause: mockPlayerPause,
    resume: jest.fn(),
    stop: mockPlayerStop,
    seekSentence: jest.fn(),
    nextSentence: jest.fn(),
    prevSentence: jest.fn(),
    skipTime: mockPlayerSkipTime,
    seekTime: mockPlayerSeekTime,
    setSpeed: jest.fn(),
    setSleepTimer: jest.fn(),
  }),
}));

jest.mock('../src/services/bookLibrary', () => ({
  bookLibraryService: {
    getBook: jest.fn(),
    listChapters: jest.fn(),
    getBookIntroPlan: jest.fn().mockResolvedValue(null),
    getChapterPage: jest.fn(),
    getReadingPosition: jest.fn(),
    saveReadingPosition: jest.fn().mockResolvedValue(undefined),
    savePreviewPosition: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('../src/services/annotations', () => ({
  annotationsService: {
    list: jest.fn().mockResolvedValue([]),
    add: jest.fn().mockResolvedValue({ id: 'ann-1' }),
    update: jest.fn().mockResolvedValue(null),
    remove: jest.fn().mockResolvedValue(true),
  },
}));

jest.mock('../src/services/readerPreferences', () => ({
  defaultReaderPreferences: { fontFamily: 'serif', fontSize: 20, lineHeight: 1.7 },
  readerPreferencesRepository: {
    get: jest.fn().mockResolvedValue({ fontFamily: 'serif', fontSize: 20, lineHeight: 1.7 }),
    set: jest.fn().mockResolvedValue(undefined),
  },
}));

const mockBook: Book = {
  id: 'test-book',
  title: 'Test Book Title',
  author: 'Test Author',
  progress: 10,
  remaining: '',
  cover: { background: '#FFF', accent: '#000', mark: 'T' },
};

const mockChapters = [
  { id: 'ch-1', title: 'Chapter 1: The Beginning', ordinal: 0, sourceAnchor: 'c1' },
  { id: 'ch-2', title: 'Chapter 2: The Journey', ordinal: 1, sourceAnchor: 'c2' },
];

const mockPage: ChapterPage = {
  chapterId: 'ch-1',
  chapterTitle: 'Chapter 1: The Beginning',
  offset: 0,
  totalBlocks: 10,
  totalSentences: 5,
  nextOffset: 5,
  blocks: [
    {
      id: 'b-1',
      text: 'First paragraph sentence one. First paragraph sentence two.',
      kind: 'paragraph',
      ordinal: 0,
      sourceAnchor: 'p0',
      sentenceStartIndex: 0,
      sentences: [
        {
          id: 's-0',
          text: 'First paragraph sentence one.',
          normalizedText: 'First paragraph sentence one.',
          ordinal: 0,
          index: 0,
          sourceAnchor: 's0',
        },
        {
          id: 's-1',
          text: 'First paragraph sentence two.',
          normalizedText: 'First paragraph sentence two.',
          ordinal: 1,
          index: 1,
          sourceAnchor: 's1',
        },
      ],
    },
  ],
};

let tree: TestRenderer.ReactTestRenderer;

describe('ReaderScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockRouteParams = { bookId: 'test-book' };
    mockPlayerStateValue = {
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
    };
    jest.mocked(bookLibraryService.getBook).mockResolvedValue(mockBook);
    jest.mocked(bookLibraryService.listChapters).mockResolvedValue(mockChapters);
    jest.mocked(bookLibraryService.getChapterPage).mockResolvedValue(mockPage);
    jest.mocked(bookLibraryService.getReadingPosition).mockResolvedValue(null);
  });

  afterEach(async () => {
    if (tree) {
      await act(async () => {
        tree.unmount();
      });
    }
  });

  it('loads book chapters and first chapter page by default', async () => {
    await act(async () => {
      tree = TestRenderer.create(<ReaderScreen />);
    });

    expect(bookLibraryService.getBook).toHaveBeenCalledWith('test-book');
    expect(bookLibraryService.listChapters).toHaveBeenCalledWith('test-book');
    expect(bookLibraryService.getChapterPage).toHaveBeenCalledWith('test-book', 'ch-1', 0);
  });

  it('restores saved reading position when available', async () => {
    jest.mocked(bookLibraryService.getReadingPosition).mockResolvedValueOnce({
      bookId: 'test-book',
      chapterId: 'ch-2',
      sentenceIndex: 12,
      audioOffsetMs: 0,
      updatedAt: '2026-09-04T10:00:00.000Z',
    });

    await act(async () => {
      tree = TestRenderer.create(<ReaderScreen />);
    });

    expect(bookLibraryService.getChapterPage).toHaveBeenCalledWith('test-book', 'ch-2', 0);
  });

  it('restores exact initialChapterId and initialSentenceIndex from route params', async () => {
    mockRouteParams = {
      bookId: 'test-book',
      initialChapterId: 'ch-2',
      initialSentenceIndex: 25,
    };

    await act(async () => {
      tree = TestRenderer.create(<ReaderScreen />);
    });

    expect(bookLibraryService.getChapterPage).toHaveBeenCalledWith('test-book', 'ch-2', 24);
  });

  it('saves reading position on sentence tap', async () => {
    await act(async () => {
      tree = TestRenderer.create(<ReaderScreen />);
    });

    // Find sentence text element and trigger press
    const texts = tree.root.findAllByType('Text' as any);
    const sentenceText = texts.find(t =>
      t.props.children && String(t.props.children).includes('First paragraph sentence two.')
    );

    expect(sentenceText).toBeDefined();

    if (sentenceText && sentenceText.props.onPress) {
      await act(async () => {
        sentenceText.props.onPress();
      });

      expect(bookLibraryService.saveReadingPosition).toHaveBeenCalledWith(
        expect.objectContaining({
          bookId: 'test-book',
          chapterId: 'ch-1',
          sentenceIndex: 1,
        }),
      );
    }
  });

  it('opens on Listen tab in audiobook mode with 10s skips, switches to Read tab while playing, and does not snap back on paging', async () => {
    mockRouteParams = { bookId: 'test-book', mode: 'audiobook' };
    mockPlayerStateValue = {
      ...mockPlayerStateValue,
      state: 'playing' as any,
      bookId: 'test-book',
      chapterId: 'ch-1',
      sentenceIndex: 1,
      totalSentences: 20,
      positionMs: 12000,
      durationMs: 60000,
    };

    const page2: ChapterPage = {
      ...mockPage,
      offset: 5,
      nextOffset: null,
      blocks: [
        {
          id: 'b-2',
          text: 'Page two sentence.',
          kind: 'paragraph',
          ordinal: 5,
          sourceAnchor: 'p5',
          sentenceStartIndex: 10,
          sentences: [
            {
              id: 's-10',
              text: 'Page two sentence.',
              normalizedText: 'Page two sentence.',
              ordinal: 0,
              index: 10,
              sourceAnchor: 's10',
            },
          ],
        },
      ],
    };

    jest
      .mocked(bookLibraryService.getChapterPage)
      .mockResolvedValueOnce(mockPage)
      .mockResolvedValueOnce(page2)
      .mockResolvedValueOnce(page2)
      .mockResolvedValue({ ...mockPage, chapterId: 'ch-2' });

    await act(async () => {
      tree = TestRenderer.create(<ReaderScreen />);
    });

    // Starts on the YouTube Music-style Listen tab
    const listenTabBtn = tree.root.findByProps({ accessibilityRole: 'tab', accessibilityLabel: 'Listen' });
    const readTabBtn = tree.root.findByProps({ accessibilityRole: 'tab', accessibilityLabel: 'Read' });
    expect(listenTabBtn.props.accessibilityState).toEqual({ selected: true });
    expect(readTabBtn.props.accessibilityState).toEqual({ selected: false });

    const listenView = tree.root.findByType(ListenPlayerView);
    const skipBack10 = listenView.findByProps({ accessibilityLabel: 'Skip backward 10 seconds' });
    const skipFwd10 = listenView.findByProps({ accessibilityLabel: 'Skip forward 10 seconds' });
    await act(async () => {
      await skipBack10.props.onPress();
      await skipFwd10.props.onPress();
    });
    expect(mockPlayerSkipTime).toHaveBeenCalledWith(-10000);
    expect(mockPlayerSkipTime).toHaveBeenCalledWith(10000);

    // Switch to Read tab inside Listen UI without pausing playback
    await act(async () => {
      readTabBtn.props.onPress();
    });
    expect(mockPlayerPause).not.toHaveBeenCalled();

    const nextPageBtn = tree.root.findByProps({ label: 'Next page' });
    await act(async () => {
      nextPageBtn.props.onPress();
    });

    // Should stay on offset 5 (Page 2) and NOT snap back to offset 0
    expect(bookLibraryService.getChapterPage).toHaveBeenLastCalledWith('test-book', 'ch-1', 5);

    const playerBar = tree.root.findByType(ReaderPlayerBar);
    const nextChapterBtn = playerBar.findByProps({ accessibilityLabel: 'Next chapter' });
    await act(async () => {
      await nextChapterBtn.props.onPress();
    });

    expect(mockPlayerPlay).toHaveBeenCalledWith(
      'test-book',
      'ch-2',
      0,
      undefined,
      undefined,
      undefined,
      expect.any(Number),
    );
  });

  it('keeps pure read mode focused on reading without headphone or narration controls', async () => {
    mockRouteParams = { bookId: 'test-book', mode: 'read' };
    await act(async () => {
      tree = TestRenderer.create(<ReaderScreen />);
    });

    expect(
      tree.root.findAllByProps({ accessibilityLabel: 'Switch to Audiobook mode' }),
    ).toHaveLength(0);
    expect(tree.root.findAllByType(ListenPlayerView)).toHaveLength(0);
    expect(tree.root.findAllByType(ReaderPlayerBar)).toHaveLength(0);

    // Core reading toolbar controls remain available
    expect(
      tree.root.findByProps({ accessibilityLabel: 'Bookmark this sentence' }),
    ).toBeTruthy();
    expect(
      tree.root.findByProps({ accessibilityLabel: 'Search in chapter' }),
    ).toBeTruthy();
    expect(
      tree.root.findByProps({ accessibilityLabel: 'Appearance settings' }),
    ).toBeTruthy();
    expect(
      tree.root.findByProps({ accessibilityLabel: 'Chapters' }),
    ).toBeTruthy();

    // Tapping a sentence only exposes reading actions (no Play / Listen audio buttons)
    const texts = tree.root.findAllByType('Text' as any);
    const sentenceNode = texts.find(
      t =>
        t.props.children &&
        String(t.props.children).includes('First paragraph sentence one.') &&
        typeof t.props.onPress === 'function',
    );
    expect(sentenceNode).toBeDefined();
    await act(async () => {
      sentenceNode!.props.onPress();
    });

    expect(
      tree.root.findAllByProps({
        accessibilityLabel: 'Play continuous narration from here',
      }),
    ).toHaveLength(0);
    expect(
      tree.root.findAllByProps({ accessibilityLabel: 'Listen to sentence' }),
    ).toHaveLength(0);
    expect(
      tree.root.findByProps({ accessibilityLabel: 'Highlight Yellow' }),
    ).toBeTruthy();
    expect(
      tree.root.findByProps({ accessibilityLabel: 'Bookmark sentence' }),
    ).toBeTruthy();
    expect(
      tree.root.findByProps({ accessibilityLabel: 'Add note' }),
    ).toBeTruthy();
    expect(
      tree.root.findByProps({ accessibilityLabel: 'Share passage' }),
    ).toBeTruthy();
  });

  it('handles idle 10s forward/back and playAtTime on Listen tab in audiobook mode', async () => {
    mockRouteParams = { bookId: 'test-book', mode: 'audiobook' };
    await act(async () => {
      tree = TestRenderer.create(<ReaderScreen />);
    });

    const listenView = tree.root.findByType(ListenPlayerView);
    const fwd10 = listenView.findByProps({
      accessibilityLabel: 'Skip forward 10 seconds',
    });
    const back10 = listenView.findByProps({
      accessibilityLabel: 'Skip backward 10 seconds',
    });
    const playBtn = listenView.findByProps({
      accessibilityLabel: 'Play narration',
    });

    await act(async () => {
      await fwd10.props.onPress();
    });
    await act(async () => {
      await back10.props.onPress();
    });
    await act(async () => {
      await fwd10.props.onPress();
    });
    await act(async () => {
      await playBtn.props.onPress();
    });

    expect(
      mockPlayerPlayAtTime.mock.calls.length + mockPlayerPlay.mock.calls.length,
    ).toBeGreaterThanOrEqual(1);
  });

  it('keeps chapter-level offset and duration while buffering a mid-chapter sentence', async () => {
    mockRouteParams = { bookId: 'test-book', mode: 'audiobook' };
    mockPlayerStateValue = {
      ...mockPlayerStateValue,
      state: 'buffering',
      bookId: 'test-book',
      chapterId: 'ch-1',
      sentenceIndex: 1,
      totalSentences: 2,
      positionMs: 0,
      durationMs: 0,
    };

    await act(async () => {
      tree = TestRenderer.create(<ReaderScreen />);
    });

    const listenView = tree.root.findByType(ListenPlayerView);
    expect(listenView.props.positionMs).toBeGreaterThan(0);
    expect(listenView.props.durationMs).toBeGreaterThan(listenView.props.positionMs);
  });

  it('lets the user switch between the 5 curated reading fonts from Appearance settings', async () => {
    mockRouteParams = { bookId: 'test-book', mode: 'read' };
    await act(async () => {
      tree = TestRenderer.create(<ReaderScreen />);
    });

    const appearanceBtn = tree.root.findByProps({
      accessibilityLabel: 'Appearance settings',
    });
    await act(async () => {
      appearanceBtn.props.onPress();
    });

    const fontRadios = tree.root.findAll(
      node =>
        node.props.accessibilityRole === 'radio' &&
        typeof node.props.onPress === 'function',
    );
    expect(fontRadios).toHaveLength(5);

    const garamondBtn = tree.root.findByProps({
      accessibilityLabel: 'Garamond font, Classic novel',
    });
    await act(async () => {
      garamondBtn.props.onPress();
    });

    const { readerPreferencesRepository } = require('../src/services/readerPreferences');
    expect(readerPreferencesRepository.set).toHaveBeenCalledWith(
      expect.objectContaining({ fontFamily: 'garamond' }),
    );
  });

  it('uses prefetched page cache for instant next page turn and renders human page numbers', async () => {
    const nextPageData: ChapterPage = {
      ...mockPage,
      offset: 5,
      totalBlocks: 10,
      nextOffset: null,
      blocks: [
        {
          id: 'b-next',
          text: 'Second page paragraph.',
          kind: 'paragraph',
          ordinal: 5,
          sourceAnchor: 'p5',
          sentenceStartIndex: 2,
          sentences: [
            {
              id: 's-next',
              text: 'Second page paragraph.',
              normalizedText: 'Second page paragraph.',
              ordinal: 0,
              index: 2,
              sourceAnchor: 's5',
            },
          ],
        },
      ],
    };

    (bookLibraryService.getChapterPage as jest.Mock)
      .mockResolvedValueOnce(mockPage)
      .mockResolvedValueOnce(nextPageData);

    mockRouteParams = { bookId: 'test-book', mode: 'read' };
    await act(async () => {
      tree = TestRenderer.create(<ReaderScreen />);
    });

    const pageTexts = tree.root
      .findAllByType('Text' as any)
      .map(t => (Array.isArray(t.props.children) ? t.props.children.join('') : String(t.props.children ?? '')));
    expect(pageTexts.some(txt => txt.includes('Page 1 of'))).toBe(true);
    const initialCalls = (bookLibraryService.getChapterPage as jest.Mock).mock.calls.length;
    expect(initialCalls).toBe(2); // current page + prefetched next page

    const nextPageBtn = tree.root.findByProps({ accessibilityLabel: 'Next page' });
    await act(async () => {
      nextPageBtn.props.onPress();
    });

    const nextPageTexts = tree.root
      .findAllByType('Text' as any)
      .map(t => (Array.isArray(t.props.children) ? t.props.children.join('') : String(t.props.children ?? '')));
    expect(nextPageTexts.some(txt => txt.includes('Second page paragraph.'))).toBe(true);
    // Served from prefetched cache without re-fetching offset 5
    expect((bookLibraryService.getChapterPage as jest.Mock).mock.calls.length).toBe(2);
  });

  it('auto-starts short intro when initialPlayAction is short_intro and pauses it via Listen player', async () => {
    (bookLibraryService.getBookIntroPlan as jest.Mock).mockResolvedValueOnce({
      bookId: 'test-book',
      hasIntro: true,
      storyStartChapterIndex: 0,
      storyStartChapterId: 'ch1',
      storyStartChapterTitle: 'Chapter 1: Awakening',
      storyStartSentenceIndex: 0,
      skippedFrontMatterTitles: ['Copyright'],
      writtenIntroTitles: ['Preface'],
      hasWrittenIntro: true,
      shortIntroText: 'Key opening premise from the author preface.',
      estimatedDurationSec: 30,
      sourceWordCount: 250,
      shortWordCount: 8,
      introSections: [],
    });

    mockPlayerStateValue = {
      ...mockPlayerStateValue,
      state: 'playing',
      bookId: 'test-book',
      chapterId: '__short_intro__',
      sentenceIndex: 1,
      totalSentences: 3,
      positionMs: 8000,
      durationMs: 30000,
    };

    mockRouteParams = {
      bookId: 'test-book',
      initialChapterId: 'ch1',
      mode: 'audiobook',
      initialPlayAction: 'short_intro',
    };

    await act(async () => {
      tree = TestRenderer.create(<ReaderScreen />);
    });

    expect(mockPlayerPlayShortIntro).toHaveBeenCalledWith(
      'test-book',
      'ch1',
      0,
      undefined,
      undefined,
      undefined,
      20,
    );

    const listenView = tree.root.findByType(ListenPlayerView);
    expect(listenView.props.chapterTitle).toBe('Short Intro');
    expect(listenView.props.isCurrentBookPlaying).toBe(true);

    await act(async () => {
      await listenView.props.onPlayPause();
    });
    expect(mockPlayerPause).toHaveBeenCalledTimes(1);
  });
});
