import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  NativeModules,
  AppState,
  Alert,
  FlatList,
  Modal,
  Pressable,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  Bookmark,
  Check,
  ChevronLeft,
  ChevronRight,
  Headphones,
  List,
  Minus,
  Moon,
  Play,
  Plus,
  Search,
  Share2,
  StickyNote,
  Sun,
  Type,
  Volume2,
  X,
} from 'lucide-react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';
import { bookLibraryService } from '../services/bookLibrary';
import {
  annotationsService,
  type BookAnnotation,
  type HighlightColor,
} from '../services/annotations';
import {
  defaultReaderPreferences,
  readerPreferencesRepository,
  type ReaderPreferences,
} from '../services/readerPreferences';
import {
  resolveReaderFontFamily,
  type ReaderFontId,
} from '../services/readerFonts';
import { ReaderFontPicker } from '../components/ReaderFontPicker';
import {
  narrationPipelineService,
  type ChapterAudioStatus,
  type ChapterPreparationProgress,
} from '../services/narrationPipeline';
import { VoicePickerModal } from '../components/VoicePickerModal';
import { ReaderPlayerBar } from '../components/ReaderPlayerBar';
import { ListenPlayerView } from '../components/ListenPlayerView';
import { AudioIntroModal } from '../components/AudioIntroModal';
import { narrationPlayerService } from '../services/narrationPlayer';
import { useNarrationPlayer } from '../state/NarrationPlayerProvider';
import { AppButton } from '../components/AppButton';
import { fixLigatureSplits, isAbbreviationOrInitial } from '../services/textNormalizer';
import { useAppTheme } from '../theme/ThemeProvider';
import { radius, spacing } from '../theme/tokens';
import type { Book, BookChapter, BookIntroPlan, ChapterPage } from '../types/library';
import type { RootStackParamList } from '../types/navigation';

const SHORT_INTRO_CHAPTER_ID = '__short_intro__';

type RouteProps = NativeStackScreenProps<RootStackParamList, 'Reader'>['route'];

const HIGHLIGHT_COLORS: { key: HighlightColor; label: string; lightBg: string; darkBg: string }[] = [
  { key: 'yellow', label: 'Yellow', lightBg: '#FEF08A', darkBg: '#713F12' },
  { key: 'green', label: 'Green', lightBg: '#BBF7D0', darkBg: '#14532D' },
  { key: 'blue', label: 'Blue', lightBg: '#BFDBFE', darkBg: '#1E3A8A' },
  { key: 'pink', label: 'Pink', lightBg: '#FBCFE8', darkBg: '#831843' },
];

function cleanDisplayText(text: string): string {
  if (!text) return '';
  const cleaned = text
    .replace(/[\u00AD\u200B\uFEFF]/g, '')
    .replace(/([A-Za-z]+)[-\u2010]\s*[\r\n]+\s*([a-z]+)/g, '$1$2')
    .replace(/[\r\n]+/g, ' ')
    .replace(/\s+/g, ' ');
  return fixLigatureSplits(cleaned);
}

function mergeBlockStrings(prevText: string, currText: string): string {
  const p = prevText.trim();
  const c = currText.trim();
  const compoundPrefix = /\b(self|well|half|all|ex|non|anti)[-\u00AD]$/i;
  if (/[-\u00AD]$/.test(p) && !compoundPrefix.test(p)) {
    return `${p.slice(0, -1)}${c}`;
  }
  const separator = /[-—\u00AD]$/.test(p) ? '' : ' ';
  return `${p}${separator}${c}`;
}

type DisplaySentence = ChapterPage['blocks'][number]['sentences'][number] & {
  displayText: string;
};

type DisplayBlock = Omit<ChapterPage['blocks'][number], 'sentences'> & {
  displayText: string;
  sentences: DisplaySentence[];
};
function parseChapterHeading(title?: string): { chapterTag: string | null; chapterTitle: string } {
  if (!title) return { chapterTag: null, chapterTitle: '' };
  const trimmed = title.trim();
  const match = trimmed.match(/^(chapter\s+\d+|\d+)[.:\-—\s]+(.*)$/i);
  if (match) {
    const rawNum = match[1].replace(/chapter\s+/i, '').trim();
    const rest = match[2].trim();
    if (rest) {
      return {
        chapterTag: `CHAPTER ${rawNum}`,
        chapterTitle: rest,
      };
    }
  }
  return { chapterTag: null, chapterTitle: trimmed };
}

export function ReaderScreen() {
  const { colors, isDark, preference, setPreference } = useAppTheme();
  const navigation = useNavigation();
  const route = useRoute<RouteProps>();
  const { bookId, initialChapterId, initialSentenceIndex, mode, initialPlayAction } =
    route.params;
  const [readerMode, setReaderMode] = useState<'read' | 'audiobook'>(
    mode ?? 'read',
  );
  const [listenTab, setListenTab] = useState<'listen' | 'read'>('listen');

  useEffect(() => {
    if (mode) {
      setReaderMode(mode);
      if (mode === 'audiobook') {
        setListenTab('listen');
      }
    }
  }, [mode]);

  // Book & Chapter state
  const [book, setBook] = useState<Book | null>(null);
  const [chapters, setChapters] = useState<BookChapter[]>([]);
  const [currentChapterIndex, setCurrentChapterIndex] = useState(0);
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<ChapterPage | null>(null);

  const pageCacheRef = useRef<Map<string, ChapterPage>>(new Map());

  useEffect(() => {
    pageCacheRef.current.clear();
  }, [bookId]);

  const displayBlocks = useMemo<DisplayBlock[]>(() => {
    if (!page?.blocks || page.blocks.length === 0) return [];
    const merged: ChapterPage['blocks'][number][] = [];

    function shouldMergeBlocks(
      prev: ChapterPage['blocks'][number],
      curr: ChapterPage['blocks'][number],
    ): boolean {
      if (prev.kind !== 'paragraph' || curr.kind !== 'paragraph') return false;
      const p = prev.text.trim();
      const c = curr.text.trim();
      if (!p || !c) return false;

      if (/[-—\u00AD]$/.test(p)) return true;

      const firstChar = c[0];
      if (firstChar >= 'a' && firstChar <= 'z') return true;
      if (/^[,;:\])}»—]/.test(c)) return true;

      const endsWithTerm = /[.!?”"’»]$/.test(p) && !isAbbreviationOrInitial(p);
      if (!endsWithTerm) {
        if (!/^[“"‘']/.test(c)) {
          const lastWord = (p.split(/\s+/).pop() || '').toLowerCase();
          const danglingWords = new Set([
            'and', 'or', 'but', 'a', 'an', 'the', 'of', 'to', 'in', 'on', 'at', 'with',
            'for', 'from', 'as', 'by', 'were', 'was', 'is', 'are', 'had', 'have', 'has',
            'would', 'could', 'should', 'been', 'that', 'which', 'who', 'whose', 'what',
            'where', 'when', 'if', 'than', 'into', 'onto', 'upon', 'so', 'nor', 'yet',
            'my', 'his', 'her', 'their', 'our', 'your', 'its', 'like', 'not', 'too',
          ]);
          if (danglingWords.has(lastWord) || /[,;:]$/.test(p)) return true;
          if (/[a-zA-Z0-9]$/.test(p) || isAbbreviationOrInitial(p)) return true;
        }
      }
      return false;
    }

    for (const block of page.blocks) {
      if (merged.length === 0) {
        merged.push(block);
      } else {
        const last = merged[merged.length - 1];
        if (shouldMergeBlocks(last, block)) {
          merged[merged.length - 1] = {
            ...last,
            text: mergeBlockStrings(last.text, block.text),
            sentences: [...(last.sentences || []), ...(block.sentences || [])],
          };
        } else {
          merged.push(block);
        }
      }
    }

    return merged.map(block => ({
      ...block,
      displayText: cleanDisplayText(block.text),
      sentences: (block.sentences || []).map(sentence => ({
        ...sentence,
        displayText: cleanDisplayText(sentence.text).trim(),
      })),
    }));
  }, [page?.blocks]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<string>('');

  // Reader state
  const [activeSentenceIndex, setActiveSentenceIndex] = useState<number>(
    initialSentenceIndex ?? 0,
  );
  const [preferences, setPreferences] = useState<ReaderPreferences>(
    defaultReaderPreferences,
  );
  const readerFontFamily = resolveReaderFontFamily(preferences.fontFamily);
  const [annotations, setAnnotations] = useState<BookAnnotation[]>([]);

  // Modals & Panels
  const [showChapters, setShowChapters] = useState(false);
  const [showAppearance, setShowAppearance] = useState(false);
  const [showSearch, setShowSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedSentence, setSelectedSentence] = useState<{
    id: string;
    text: string;
    index: number;
    blockId: string;
  } | null>(null);
  const [showSentenceModal, setShowSentenceModal] = useState(false);
  const [showNoteModal, setShowNoteModal] = useState(false);
  const [noteText, setNoteText] = useState('');

  // Narration state
  const focusMode = preferences.autoHide === true;
  const toggleFocus = () => {
    const updated = {...preferences, autoHide: !focusMode};
    setPreferences(updated);
    readerPreferencesRepository.set(updated).catch(() => {});
  };
  const [controlsHidden, setControlsHidden] = useState(false);
  const [onlineVoice, setOnlineVoice] = useState('');
  const [bookVoice, setBookVoice] = useState<import('../services/narrationPipeline').NarrationPreferences | null>(null);
  const [showVoicePicker, setShowVoicePicker] = useState(false);
  const [showAudioIntroModal, setShowAudioIntroModal] = useState(false);
  const [introPlan, setIntroPlan] = useState<BookIntroPlan | null>(null);
  const [isListeningSentence, setIsListeningSentence] = useState(false);
  const [chapterAudioStatus, setChapterAudioStatus] = useState<ChapterAudioStatus | null>(null);
  const [chapterPrepProgress, setChapterPrepProgress] = useState<ChapterPreparationProgress | null>(null);
  const [chapterTimeline, setChapterTimeline] = useState<{
    durationMs: number;
    segmentDurationsMs: number[];
  }>({ durationMs: 0, segmentDurationsMs: [] });
  const [idleOffsetInSentenceMs, setIdleOffsetInSentenceMs] = useState(0);

  // Narration player integration
  const {
    playerState,
    isPlaying,
    isBuffering,
    play,
    playShortIntro,
    playAtTime,
    pause,
    resume,
    stop,
    skipTime,
    seekTime,
    setSpeed,
    setSleepTimer,
  } = useNarrationPlayer();

  const refreshSpeech = useCallback(() => {
    narrationPipelineService.getPreferences?.(bookId)?.then(setBookVoice).catch(() => {});
    NativeModules.NarrationEngine?.speechSettings?.(bookId).then((s: any) => setOnlineVoice(s.cloud || '')).catch(() => {});
  }, [bookId]);
  useEffect(refreshSpeech, [refreshSpeech]);
  useEffect(() => {
    if (!focusMode || showSearch || showAppearance || showChapters || readerMode !== 'read') {
      setControlsHidden(false);
      return;
    }
    if (controlsHidden) return;
    const delay = setTimeout(() => setControlsHidden(true), 4000);
    return () => clearTimeout(delay);
  }, [focusMode, controlsHidden, showSearch, showAppearance, showChapters, readerMode]);

  useEffect(() => {
    if ((readerMode === 'audiobook' && listenTab === 'listen') || !page || isPlaying || loading || showAppearance || showChapters) return;
    let start = Date.now();
    let foreground = AppState.currentState === 'active';
    const record = () => {
      const now = Date.now();
      if (foreground && navigation.isFocused?.() !== false) NativeModules.StorageBackup?.addReadingTime?.(Math.min(15000, now - start));
      start = now;
    };
    const interval = setInterval(record, 10000);
    const sub = AppState.addEventListener('change', state => {record(); foreground = state === 'active';});
    return () => { clearInterval(interval); sub.remove(); record(); };
  }, [readerMode, listenTab, isPlaying, loading, showAppearance, showChapters, page, navigation]);

  const playRef = useRef(play);
  playRef.current = play;
  const playShortIntroRef = useRef(playShortIntro);
  playShortIntroRef.current = playShortIntro;
  const handledPlayActionRef = useRef<string | null>(null);

  const [userScrolledAway, setUserScrolledAway] = useState(false);
  const scrollPauseTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const listRef = useRef<FlatList<DisplayBlock>>(null);
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollToTopOnPageLoadRef = useRef(false);
  const scrollToSentenceOnLoadRef = useRef<number | null>(null);
  const updateActiveSentenceOnPageLoadRef = useRef(false);
  const pendingPlayerChapterRef = useRef<string | null>(null);
  const prevPlayerChapterIdRef = useRef<string | null>(playerState.chapterId);
  const lastSyncedSentenceRef = useRef<{ chapterId: string; sentenceIndex: number } | null>(null);
  const currentChapter = chapters[currentChapterIndex];

  const isNarrationActive =
    playerState.bookId === bookId &&
    playerState.chapterId === currentChapter?.id &&
    (playerState.state === 'playing' ||
      playerState.state === 'buffering' ||
      playerState.state === 'paused');
  const isNarrationActiveRef = useRef(isNarrationActive);
  isNarrationActiveRef.current = isNarrationActive;

  useEffect(() => {
    return () => {
      if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
      if (scrollPauseTimeoutRef.current) clearTimeout(scrollPauseTimeoutRef.current);
    };
  }, []);

  // Save exact sentence position
  const persistSentencePosition = useCallback(
    async (sentenceIndex: number, audioOffsetMs = 0) => {
      if (!currentChapter) return;
      try {
        await bookLibraryService.saveReadingPosition({
          bookId,
          chapterId: currentChapter.id,
          sentenceIndex,
          audioOffsetMs,
          updatedAt: new Date().toISOString(),
        });
        setSaveStatus('Saved');
        if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
        saveTimeoutRef.current = setTimeout(() => setSaveStatus(''), 2000);
      } catch {
        // Non-blocking
      }
    },
    [bookId, currentChapter],
  );

  // Sync reading position and highlight with active audio sentence
  useEffect(() => {
    if (
      readerMode === 'audiobook' &&
      isNarrationActive &&
      playerState.sentenceIndex !== undefined &&
      (!pendingPlayerChapterRef.current ||
        playerState.chapterId === pendingPlayerChapterRef.current)
    ) {
      setActiveSentenceIndex(playerState.sentenceIndex);
      if (playerState.chapterId === currentChapter?.id && playerState.state === 'playing') {
        persistSentencePosition(playerState.sentenceIndex);
      }
    }
  }, [
    readerMode,
    isNarrationActive,
    playerState.chapterId,
    playerState.sentenceIndex,
    currentChapter?.id,
    persistSentencePosition,
  ]);

  // Follow automatic chapter transitions from the playback service
  useEffect(() => {
    if (playerState.bookId !== bookId) {
      prevPlayerChapterIdRef.current = playerState.chapterId;
      return;
    }
    if (pendingPlayerChapterRef.current) {
      if (playerState.chapterId === pendingPlayerChapterRef.current) {
        pendingPlayerChapterRef.current = null;
      } else {
        return;
      }
    }
    const prevChap = prevPlayerChapterIdRef.current;
    prevPlayerChapterIdRef.current = playerState.chapterId;

    if (
      readerMode === 'audiobook' &&
      (listenTab === 'listen' || !userScrolledAway) &&
      (playerState.state === 'playing' || playerState.state === 'buffering') &&
      playerState.chapterId &&
      prevChap &&
      playerState.chapterId !== prevChap &&
      currentChapter &&
      playerState.chapterId !== currentChapter.id
    ) {
      const nextIdx = chapters.findIndex(c => c.id === playerState.chapterId);
      if (nextIdx >= 0) {
        scrollToTopOnPageLoadRef.current = true;
        scrollToSentenceOnLoadRef.current = null;
        updateActiveSentenceOnPageLoadRef.current = false;
        lastSyncedSentenceRef.current = null;
        setCurrentChapterIndex(nextIdx);
        setOffset(0);
        setActiveSentenceIndex(playerState.sentenceIndex ?? 0);
      }
    }
  }, [
    bookId,
    chapters,
    currentChapter,
    listenTab,
    playerState.bookId,
    playerState.chapterId,
    playerState.sentenceIndex,
    playerState.state,
    readerMode,
    userScrolledAway,
  ]);

  // Auto-scroll to center the currently spoken sentence
  useEffect(() => {
    if (
      readerMode !== 'audiobook' ||
      listenTab !== 'read' ||
      !isNarrationActive ||
      !isPlaying ||
      userScrolledAway ||
      !page
    )
      return;
    const blockIdx = displayBlocks.findIndex(b =>
      b.sentences?.some(s => s.index === playerState.sentenceIndex),
    );
    if (blockIdx >= 0 && listRef.current) {
      try {
        listRef.current.scrollToIndex({
          index: blockIdx,
          viewPosition: 0.35,
          animated: true,
        });
      } catch {
        // Non-fatal
      }
    }
  }, [
    displayBlocks,
    readerMode,
    listenTab,
    isNarrationActive,
    isPlaying,
    userScrolledAway,
    page,
    playerState.sentenceIndex,
  ]);

  // Auto-advance or rewind page ONLY when the spoken sentence actively moves off-page
  useEffect(() => {
    if (
      readerMode !== 'audiobook' ||
      !isNarrationActive ||
      (listenTab === 'read' && userScrolledAway) ||
      !currentChapter ||
      !page ||
      page.chapterId !== currentChapter.id ||
      page.blocks.length === 0
    ) {
      return;
    }

    const targetSentence = playerState.sentenceIndex;
    const prevSynced = lastSyncedSentenceRef.current;
    if (
      prevSynced &&
      prevSynced.chapterId === currentChapter.id &&
      prevSynced.sentenceIndex === targetSentence
    ) {
      return;
    }
    lastSyncedSentenceRef.current = {
      chapterId: currentChapter.id,
      sentenceIndex: targetSentence,
    };

    const currentSentences = page.blocks.flatMap(b => b.sentences || []);
    if (currentSentences.length === 0) return;

    const minIdx = currentSentences[0].index;
    const maxIdx = currentSentences[currentSentences.length - 1].index;

    if (targetSentence >= minIdx && targetSentence <= maxIdx) {
      return;
    }

    let cancelled = false;
    scrollToTopOnPageLoadRef.current = false;
    scrollToSentenceOnLoadRef.current = targetSentence;
    if (typeof bookLibraryService.getSentencePageOffset === 'function') {
      bookLibraryService
        .getSentencePageOffset(bookId, currentChapter.id, targetSentence)
        .then(exactOffset => {
          if (cancelled) return;
          if (exactOffset !== null && exactOffset !== page.offset) {
            setOffset(exactOffset);
          } else if (targetSentence > maxIdx && page.nextOffset !== null) {
            setOffset(page.nextOffset);
          } else if (targetSentence < minIdx && page.offset > 0) {
            setOffset(Math.max(0, page.offset - 24));
          }
        })
        .catch(() => {
          if (cancelled) return;
          if (targetSentence > maxIdx && page.nextOffset !== null) {
            setOffset(page.nextOffset);
          } else if (targetSentence < minIdx && page.offset > 0) {
            setOffset(Math.max(0, page.offset - 24));
          }
        });
    } else if (targetSentence > maxIdx && page.nextOffset !== null) {
      setOffset(page.nextOffset);
    } else if (targetSentence < minIdx && page.offset > 0) {
      setOffset(Math.max(0, page.offset - 24));
    }

    return () => {
      cancelled = true;
    };
  }, [
    bookId,
    currentChapter,
    readerMode,
    listenTab,
    isNarrationActive,
    userScrolledAway,
    page,
    playerState.sentenceIndex,
  ]);

  // Apply pending scroll-to-top or scroll-to-sentence after a new page renders
  useEffect(() => {
    if (!page || !listRef.current) return;
    const targetSentence = scrollToSentenceOnLoadRef.current;
    if (targetSentence !== null) {
      const blockIdx = displayBlocks.findIndex(b =>
        b.sentences?.some(s => s.index === targetSentence),
      );
      if (blockIdx >= 0) {
        scrollToSentenceOnLoadRef.current = null;
        scrollToTopOnPageLoadRef.current = false;
        try {
          listRef.current.scrollToIndex({
            index: blockIdx,
            viewPosition: 0.35,
            animated: false,
          });
        } catch {
          // Non-fatal
        }
        return;
      }
    }
    if (scrollToTopOnPageLoadRef.current) {
      scrollToTopOnPageLoadRef.current = false;
      try {
        listRef.current.scrollToOffset({ offset: 0, animated: false });
      } catch {
        // Non-fatal
      }
    }
  }, [page, displayBlocks]);

  const currentPageSentenceCount = useMemo(() => {
    if (!page) return 20;
    const count = page.blocks.reduce((acc, b) => acc + (b.sentences?.length || 0), 0);
    return count > 0 ? count : 20;
  }, [page]);

  const handleScrollBeginDrag = () => {
    setUserScrolledAway(true);
    if (scrollPauseTimeoutRef.current) clearTimeout(scrollPauseTimeoutRef.current);
    const onSpokenPage = displayBlocks.some(b =>
      b.sentences?.some(s => s.index === playerState.sentenceIndex),
    );
    if (onSpokenPage) {
      scrollPauseTimeoutRef.current = setTimeout(() => {
        setUserScrolledAway(false);
      }, 10000);
    }
  };

  const handleClearScrollAway = useCallback(() => {
    if (scrollPauseTimeoutRef.current) clearTimeout(scrollPauseTimeoutRef.current);
    setUserScrolledAway(false);
    lastSyncedSentenceRef.current = null;
  }, []);

  const handleReturnToNarration = useCallback(async () => {
    setUserScrolledAway(false);
    lastSyncedSentenceRef.current = null;
    if (scrollPauseTimeoutRef.current) clearTimeout(scrollPauseTimeoutRef.current);
    if (!currentChapter || playerState.bookId !== bookId) return;

    if (playerState.chapterId && playerState.chapterId !== currentChapter.id) {
      const chapIdx = chapters.findIndex(c => c.id === playerState.chapterId);
      if (chapIdx >= 0) {
        scrollToSentenceOnLoadRef.current = playerState.sentenceIndex;
        setCurrentChapterIndex(chapIdx);
        if (typeof bookLibraryService.getSentencePageOffset === 'function') {
          const exactOffset = await bookLibraryService.getSentencePageOffset(
            bookId,
            playerState.chapterId,
            playerState.sentenceIndex,
          );
          setOffset(exactOffset ?? 0);
        } else {
          setOffset(0);
        }
        return;
      }
    }

    const blockIdx = displayBlocks.findIndex(b =>
      b.sentences?.some(s => s.index === playerState.sentenceIndex),
    );
    if (blockIdx >= 0 && listRef.current) {
      try {
        listRef.current.scrollToIndex({
          index: blockIdx,
          viewPosition: 0.35,
          animated: true,
        });
      } catch {
        // Non-fatal
      }
    } else if (typeof bookLibraryService.getSentencePageOffset === 'function') {
      const exactOffset = await bookLibraryService.getSentencePageOffset(
        bookId,
        currentChapter.id,
        playerState.sentenceIndex,
      );
      if (exactOffset !== null && exactOffset !== offset) {
        scrollToSentenceOnLoadRef.current = playerState.sentenceIndex;
        setOffset(exactOffset);
      }
    }
  }, [
    bookId,
    chapters,
    currentChapter,
    displayBlocks,
    offset,
    playerState.bookId,
    playerState.chapterId,
    playerState.sentenceIndex,
  ]);

  const handleTurnPage = useCallback(
    (nextOffset: number) => {
      if (scrollPauseTimeoutRef.current) {
        clearTimeout(scrollPauseTimeoutRef.current);
      }
      scrollToTopOnPageLoadRef.current = true;
      scrollToSentenceOnLoadRef.current = null;
      updateActiveSentenceOnPageLoadRef.current = !isNarrationActive;
      if (isNarrationActive) {
        setUserScrolledAway(true);
      }
      setOffset(Math.max(0, nextOffset));
    },
    [isNarrationActive],
  );

  const handleSwitchChapter = useCallback(
    async (targetIndex: number, syncPlayer: boolean) => {
      const clamped = Math.max(0, Math.min(chapters.length - 1, targetIndex));
      const targetChapter = chapters[clamped];
      if (!targetChapter) return;
      if (scrollPauseTimeoutRef.current) {
        clearTimeout(scrollPauseTimeoutRef.current);
      }
      scrollToTopOnPageLoadRef.current = true;
      scrollToSentenceOnLoadRef.current = null;
      updateActiveSentenceOnPageLoadRef.current = false;
      lastSyncedSentenceRef.current = null;
      setUserScrolledAway(false);
      setCurrentChapterIndex(clamped);
      setOffset(0);
      setActiveSentenceIndex(0);

      if (syncPlayer && playerState.bookId === bookId) {
        if (playerState.state === 'playing' || playerState.state === 'buffering') {
          pendingPlayerChapterRef.current = targetChapter.id;
          await play(
            bookId,
            targetChapter.id,
            0,
            undefined,
            undefined,
            undefined,
            currentPageSentenceCount,
          );
        } else if (playerState.chapterId !== targetChapter.id) {
          await stop();
        }
      }
    },
    [
      bookId,
      chapters,
      currentPageSentenceCount,
      play,
      playerState.bookId,
      playerState.chapterId,
      playerState.state,
      stop,
    ],
  );

  const handleStepSentence = useCallback(
    async (delta: number) => {
      if (!currentChapter) return;
      const total =
        page?.totalSentences ||
        chapterAudioStatus?.totalSegments ||
        currentPageSentenceCount ||
        1;
      const target = Math.max(0, Math.min(total - 1, activeSentenceIndex + delta));
      setActiveSentenceIndex(target);
      persistSentencePosition(target);

      const pageSentences = page?.blocks.flatMap(b => b.sentences || []) ?? [];
      const minIdx = pageSentences[0]?.index;
      const maxIdx = pageSentences[pageSentences.length - 1]?.index;

      if (minIdx !== undefined && maxIdx !== undefined && target >= minIdx && target <= maxIdx) {
        const blockIdx = displayBlocks.findIndex(b =>
          b.sentences?.some(s => s.index === target),
        );
        if (blockIdx >= 0 && listRef.current) {
          try {
            listRef.current.scrollToIndex({
              index: blockIdx,
              viewPosition: 0.35,
              animated: true,
            });
          } catch {
            // Non-fatal
          }
        }
      } else if (typeof bookLibraryService.getSentencePageOffset === 'function') {
        const exactOffset = await bookLibraryService.getSentencePageOffset(
          bookId,
          currentChapter.id,
          target,
        );
        if (exactOffset !== null && exactOffset !== offset) {
          scrollToSentenceOnLoadRef.current = target;
          setOffset(exactOffset);
        }
      } else if (minIdx !== undefined && maxIdx !== undefined) {
        if (target > maxIdx && page?.nextOffset !== null && page?.nextOffset !== undefined) {
          scrollToSentenceOnLoadRef.current = target;
          setOffset(page.nextOffset);
        } else if (target < minIdx && (page?.offset ?? 0) > 0) {
          scrollToSentenceOnLoadRef.current = target;
          setOffset(Math.max(0, (page?.offset ?? 0) - 24));
        }
      }
    },
    [
      activeSentenceIndex,
      bookId,
      chapterAudioStatus?.totalSegments,
      currentChapter,
      currentPageSentenceCount,
      displayBlocks,
      offset,
      page,
      persistSentencePosition,
    ],
  );

  const returnChipThemed = useMemo(
    () => ({
      backgroundColor: colors.listen,
      shadowColor: isDark ? '#000' : '#854D0E',
    }),
    [colors.listen, isDark],
  );

  const playActionLabelStyle = useMemo(
    () => ({
      color: colors.listen,
      fontWeight: '700' as const,
    }),
    [colors.listen],
  );

  // 1. Load preferences and refresh whenever ReaderScreen regains focus
  useEffect(() => {
    const syncReaderPrefs = () => {
      readerPreferencesRepository.get().then(setPreferences).catch(() => undefined);
    };
    syncReaderPrefs();
    const unsubscribe = navigation.addListener?.('focus', syncReaderPrefs);
    return unsubscribe;
  }, [navigation]);

  // 2. Load annotations for this book
  const refreshAnnotations = useCallback(async () => {
    try {
      const items = await annotationsService.list({ bookId });
      setAnnotations(items);
    } catch {
      // Non-fatal
    }
  }, [bookId]);

  useEffect(() => {
    refreshAnnotations();
  }, [refreshAnnotations]);

  // Chapter audio status & preparation progress
  const refreshAudioStatus = useCallback(async () => {
    if (readerMode !== 'audiobook' || !currentChapter) {
      setChapterAudioStatus(null);
      return;
    }
    try {
      const status = await narrationPipelineService.getChapterAudioStatus(
        bookId,
        currentChapter.id,
      );
      setChapterAudioStatus(status);
    } catch {
      // Non-fatal
    }
  }, [bookId, currentChapter, readerMode]);

  useEffect(() => {
    refreshAudioStatus();
  }, [refreshAudioStatus]);

  // Fetch chapter timeline (durations per sentence) for scrubber & 10s skip preview
  useEffect(() => {
    if (readerMode !== 'audiobook' || !currentChapter) return;
    if (typeof narrationPlayerService?.getChapterTimeline !== 'function') return;
    let active = true;
    narrationPlayerService
      .getChapterTimeline(
        bookId,
        currentChapter.id,
        bookVoice?.voiceId ?? playerState.voiceId,
        bookVoice?.expression ?? playerState.expression,
        bookVoice?.multiVoice ?? playerState.multiVoice,
      )
      .then(info => {
        if (active) {
          setChapterTimeline(info);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [
    bookId,
    chapterAudioStatus?.readySegments,
    bookVoice,
    currentChapter,
    playerState.expression,
    playerState.multiVoice,
    playerState.voiceId,
    readerMode,
  ]);

  const isShortIntroInPlayer =
    playerState.bookId === bookId &&
    playerState.chapterId === SHORT_INTRO_CHAPTER_ID &&
    playerState.state !== 'idle' &&
    playerState.state !== 'ended';

  const isCurrentChapterInPlayer =
    playerState.bookId === bookId &&
    playerState.chapterId === currentChapter?.id &&
    playerState.state !== 'idle' &&
    playerState.state !== 'ended';

  const isAudioSessionActive = isCurrentChapterInPlayer || isShortIntroInPlayer;

  const isAtIntroSection = Boolean(
    introPlan?.hasIntro &&
      (currentChapterIndex < introPlan.storyStartChapterIndex ||
        (currentChapterIndex === introPlan.storyStartChapterIndex &&
          activeSentenceIndex < introPlan.storyStartSentenceIndex)),
  );

  const restoredOffset = useRef<{chapter: string; ms: number} | null>(null);
  useEffect(() => {
    const saved = restoredOffset.current;
    if (saved && currentChapter?.id === saved.chapter && !isCurrentChapterInPlayer) {
      setIdleOffsetInSentenceMs(saved.ms);
      restoredOffset.current = null;
      return;
    }
    setIdleOffsetInSentenceMs(0);
  }, [currentChapter?.id, isCurrentChapterInPlayer]);

  const listenTotalSentences =
    page?.totalSentences ||
    chapterAudioStatus?.totalSegments ||
    (page?.blocks.reduce((acc, b) => acc + (b.sentences?.length || 0), 0) || 1);

  const effectiveSegmentDurations = useMemo(() => {
    if (chapterTimeline.segmentDurationsMs.length > 0) {
      return chapterTimeline.segmentDurationsMs;
    }
    const total = Math.max(1, listenTotalSentences);
    const durations = new Array<number>(total).fill(3200);
    if (page?.blocks) {
      for (const b of page.blocks) {
        for (const s of b.sentences || []) {
          if (s.index >= 0 && s.index < total) {
            durations[s.index] = Math.min(
              12000,
              Math.max(1200, (s.text?.length || 45) * 62 + 260),
            );
          }
        }
      }
    }
    return durations;
  }, [chapterTimeline.segmentDurationsMs, listenTotalSentences, page?.blocks]);

  const effectiveChapterDurationMs = useMemo(() => {
    if (chapterTimeline.durationMs > 0) {
      return chapterTimeline.durationMs;
    }
    return effectiveSegmentDurations.reduce((sum, d) => sum + d, 0);
  }, [chapterTimeline.durationMs, effectiveSegmentDurations]);

  const sumChapterOffsetMs = useCallback(
    (sentenceIndex: number, offsetInSentenceMs: number): number => {
      let sum = 0;
      const limit = Math.min(Math.max(0, sentenceIndex), effectiveSegmentDurations.length);
      for (let i = 0; i < limit; i++) {
        sum += effectiveSegmentDurations[i] ?? 0;
      }
      const maxCur = effectiveSegmentDurations[sentenceIndex] ?? 0;
      const clampedInSeg =
        maxCur > 0 ? Math.min(maxCur, Math.max(0, offsetInSentenceMs)) : 0;
      return sum + clampedInSeg;
    },
    [effectiveSegmentDurations],
  );

  const idleChapterPositionMs = useMemo(
    () => sumChapterOffsetMs(activeSentenceIndex, idleOffsetInSentenceMs),
    [activeSentenceIndex, idleOffsetInSentenceMs, sumChapterOffsetMs],
  );

  const listenDisplayPositionMs = isShortIntroInPlayer
    ? playerState.positionMs
    : isCurrentChapterInPlayer
    ? playerState.durationMs <= 0 &&
      playerState.positionMs <= 0 &&
      playerState.sentenceIndex > 0
      ? sumChapterOffsetMs(playerState.sentenceIndex, 0)
      : playerState.positionMs
    : idleChapterPositionMs;
  const listenDisplayDurationMs = isShortIntroInPlayer
    ? playerState.durationMs > 0
      ? playerState.durationMs
      : Math.max(1000, (introPlan?.estimatedDurationSec ?? 0) * 1000)
    : isCurrentChapterInPlayer && playerState.durationMs > 0
    ? playerState.durationMs
    : effectiveChapterDurationMs;

  const mapChapterMsToSentence = useCallback(
    (targetMs: number): { sentenceIndex: number; offsetMs: number } => {
      const clamped = Math.max(0, targetMs);
      let running = 0;
      for (let i = 0; i < effectiveSegmentDurations.length; i++) {
        const segDur = effectiveSegmentDurations[i] ?? 0;
        if (segDur <= 0) continue;
        if (clamped < running + segDur) {
          return { sentenceIndex: i, offsetMs: clamped - running };
        }
        running += segDur;
      }
      const lastIdx = Math.max(0, effectiveSegmentDurations.length - 1);
      return { sentenceIndex: lastIdx, offsetMs: 0 };
    },
    [effectiveSegmentDurations],
  );

  const handleListenPlayPause = useCallback(async () => {
    if (!currentChapter) return;
    if (isAudioSessionActive) {
      if (isPlaying) {
        await pause();
      } else {
        handleClearScrollAway();
        await resume();
      }
      return;
    }
    handleClearScrollAway();
    if (idleOffsetInSentenceMs > 0 && typeof playAtTime === 'function') {
      await playAtTime(
        bookId,
        currentChapter.id,
        idleChapterPositionMs,
        undefined,
        undefined,
        undefined,
        currentPageSentenceCount,
      );
    } else {
      await play(
        bookId,
        currentChapter.id,
        activeSentenceIndex,
        undefined,
        undefined,
        undefined,
        currentPageSentenceCount,
      );
    }
  }, [
    activeSentenceIndex,
    bookId,
    currentChapter,
    currentPageSentenceCount,
    handleClearScrollAway,
    idleChapterPositionMs,
    idleOffsetInSentenceMs,
    isAudioSessionActive,
    isPlaying,
    pause,
    play,
    playAtTime,
    resume,
  ]);

  const handleSkipSeconds = useCallback(
    async (deltaSec: number) => {
      if (!currentChapter) return;
      if (isAudioSessionActive) {
        handleClearScrollAway();
        await skipTime(deltaSec * 1000);
        return;
      }
      const targetMs = Math.max(
        0,
        Math.min(
          effectiveChapterDurationMs,
          idleChapterPositionMs + deltaSec * 1000,
        ),
      );
      const { sentenceIndex, offsetMs } = mapChapterMsToSentence(targetMs);
      setActiveSentenceIndex(sentenceIndex);
      setIdleOffsetInSentenceMs(offsetMs);
      persistSentencePosition(sentenceIndex, offsetMs);
    },
    [
      currentChapter,
      effectiveChapterDurationMs,
      handleClearScrollAway,
      idleChapterPositionMs,
      isAudioSessionActive,
      mapChapterMsToSentence,
      persistSentencePosition,
      skipTime,
    ],
  );

  const handleSeekChapterTimeMs = useCallback(
    async (targetMs: number) => {
      if (!currentChapter) return;
      if (isAudioSessionActive && typeof seekTime === 'function') {
        handleClearScrollAway();
        await seekTime(targetMs);
        return;
      }
      const { sentenceIndex, offsetMs } = mapChapterMsToSentence(targetMs);
      setActiveSentenceIndex(sentenceIndex);
      setIdleOffsetInSentenceMs(offsetMs);
      persistSentencePosition(sentenceIndex, offsetMs);
    },
    [
      currentChapter,
      handleClearScrollAway,
      isAudioSessionActive,
      mapChapterMsToSentence,
      persistSentencePosition,
      seekTime,
    ],
  );

  const jumpToChapterTarget = useCallback(
    (targetIdx: number, targetSentenceIndex: number) => {
      const clamped = Math.max(0, Math.min(chapters.length - 1, targetIdx));
      if (scrollPauseTimeoutRef.current) {
        clearTimeout(scrollPauseTimeoutRef.current);
      }
      scrollToTopOnPageLoadRef.current = targetSentenceIndex === 0;
      scrollToSentenceOnLoadRef.current =
        targetSentenceIndex > 0 ? targetSentenceIndex : null;
      updateActiveSentenceOnPageLoadRef.current = false;
      lastSyncedSentenceRef.current = null;
      setUserScrolledAway(false);
      setCurrentChapterIndex(clamped);
      setOffset(0);
      setActiveSentenceIndex(targetSentenceIndex);
    },
    [chapters.length],
  );

  const handleListenShortIntro = useCallback(async () => {
    if (!introPlan?.hasWrittenIntro || typeof playShortIntro !== 'function') return;
    setShowAudioIntroModal(false);
    setReaderMode('audiobook');
    setListenTab('listen');
    jumpToChapterTarget(
      introPlan.storyStartChapterIndex,
      introPlan.storyStartSentenceIndex,
    );
    await playShortIntro(
      bookId,
      introPlan.storyStartChapterId,
      introPlan.storyStartSentenceIndex,
      undefined,
      undefined,
      undefined,
      currentPageSentenceCount,
    );
  }, [
    bookId,
    currentPageSentenceCount,
    introPlan,
    jumpToChapterTarget,
    playShortIntro,
  ]);

  const handleSkipIntroToStory = useCallback(async () => {
    if (!introPlan?.hasIntro) return;
    setShowAudioIntroModal(false);
    const targetChapter = chapters[introPlan.storyStartChapterIndex];
    if (!targetChapter) return;
    jumpToChapterTarget(
      introPlan.storyStartChapterIndex,
      introPlan.storyStartSentenceIndex,
    );
    pendingPlayerChapterRef.current = targetChapter.id;
    await play(
      bookId,
      targetChapter.id,
      introPlan.storyStartSentenceIndex,
      undefined,
      undefined,
      undefined,
      currentPageSentenceCount,
    );
  }, [
    bookId,
    chapters,
    currentPageSentenceCount,
    introPlan,
    jumpToChapterTarget,
    play,
  ]);

  const handlePlayFromBeginning = useCallback(async () => {
    const firstChap = chapters[0];
    if (!firstChap) return;
    setShowAudioIntroModal(false);
    jumpToChapterTarget(0, 0);
    pendingPlayerChapterRef.current = firstChap.id;
    await play(
      bookId,
      firstChap.id,
      0,
      undefined,
      undefined,
      undefined,
      currentPageSentenceCount,
    );
  }, [bookId, chapters, currentPageSentenceCount, jumpToChapterTarget, play]);

  const handleSelectListenTab = useCallback(
    (tab: 'listen' | 'read') => {
      setListenTab(tab);
      if (tab === 'read') {
        setShowSearch(false);
        handleClearScrollAway();
        if (isNarrationActive) {
          handleReturnToNarration();
        }
      }
    },
    [handleClearScrollAway, handleReturnToNarration, isNarrationActive],
  );

  useEffect(() => {
    const unsub = narrationPipelineService.subscribeChapterProgress(progress => {
      if (
        progress.bookId === bookId &&
        (!currentChapter || progress.chapterId === currentChapter.id)
      ) {
        setChapterPrepProgress(progress);
        if (
          progress.state === 'ready' ||
          progress.state === 'failed' ||
          progress.state === 'cancelled'
        ) {
          refreshAudioStatus();
          if (progress.state === 'ready') {
            setTimeout(() => setChapterPrepProgress(null), 4000);
          }
        }
      }
    });
    return unsub;
  }, [bookId, currentChapter, refreshAudioStatus]);

  // 3. Initial load: Book, Chapters, and Reading Position
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    Promise.all([
      bookLibraryService.getBook(bookId),
      bookLibraryService.listChapters(bookId),
      bookLibraryService.getReadingPosition(bookId),
      typeof bookLibraryService.getBookIntroPlan === 'function'
        ? bookLibraryService.getBookIntroPlan(bookId).catch(() => null)
        : Promise.resolve(null),
    ])
      .then(async ([bookResult, chaptersResult, positionResult, introPlanResult]) => {
        if (!active) return;
        if (!chaptersResult.length) {
          throw new Error('No prepared chapters found. Prepare this book before reading.');
        }

        setBook(bookResult);
        setChapters(chaptersResult);
        setIntroPlan(introPlanResult);

        // Determine starting chapter & offset
        let targetChapterIndex = 0;
        let targetOffset = 0;
        let targetSentenceIndex = 0;

        if (initialChapterId) {
          const idx = chaptersResult.findIndex(c => c.id === initialChapterId);
          targetChapterIndex = Math.max(0, idx);
          targetSentenceIndex = initialSentenceIndex ?? 0;
          targetOffset = Math.floor(targetSentenceIndex / 24) * 24;
        } else if (positionResult) {
          const idx = chaptersResult.findIndex(c => c.id === positionResult.chapterId);
          targetChapterIndex = Math.max(0, idx);
          targetSentenceIndex = positionResult.sentenceIndex;
          restoredOffset.current = {chapter: positionResult.chapterId, ms: positionResult.audioOffsetMs || 0};
          if (bookResult && bookResult.previewChapterId === positionResult.chapterId) {
            targetOffset = bookResult.previewBlockOffset ?? 0;
          }
        }

        const resolvedChapter = chaptersResult[targetChapterIndex];
        if (
          resolvedChapter &&
          targetSentenceIndex > 0 &&
          typeof bookLibraryService.getSentencePageOffset === 'function'
        ) {
          const exactOffset = await bookLibraryService.getSentencePageOffset(
            bookId,
            resolvedChapter.id,
            targetSentenceIndex,
          );
          if (!active) return;
          if (exactOffset !== null) {
            targetOffset = exactOffset;
          }
        }

        scrollToSentenceOnLoadRef.current =
          targetSentenceIndex > 0 ? targetSentenceIndex : null;
        setCurrentChapterIndex(targetChapterIndex);
        setOffset(targetOffset);
        setActiveSentenceIndex(targetSentenceIndex);

        const actionKey = initialPlayAction
          ? `${bookId}:${initialPlayAction}:${initialChapterId ?? ''}:${initialSentenceIndex ?? 0}`
          : null;
        if (actionKey && handledPlayActionRef.current !== actionKey) {
          handledPlayActionRef.current = actionKey;
          if (
            initialPlayAction === 'short_intro' &&
            introPlanResult?.hasWrittenIntro &&
            typeof playShortIntroRef.current === 'function'
          ) {
            playShortIntroRef
              .current(
                bookId,
                introPlanResult.storyStartChapterId,
                introPlanResult.storyStartSentenceIndex,
                undefined,
                undefined,
                undefined,
                20,
              )
              .catch(() => undefined);
          } else if (initialPlayAction === 'story_start' && resolvedChapter) {
            pendingPlayerChapterRef.current = resolvedChapter.id;
            playRef
              .current(
                bookId,
                resolvedChapter.id,
                targetSentenceIndex,
                undefined,
                undefined,
                undefined,
                20,
              )
              .catch(() => undefined);
          } else if (initialPlayAction === 'beginning' && chaptersResult[0]) {
            pendingPlayerChapterRef.current = chaptersResult[0].id;
            playRef
              .current(
                bookId,
                chaptersResult[0].id,
                0,
                undefined,
                undefined,
                undefined,
                20,
              )
              .catch(() => undefined);
          }
        }
      })
      .catch(reason => {
        if (active) {
          setError(reason.message ?? 'Failed to open book.');
          setLoading(false);
        }
      });

    return () => {
      active = false;
    };
  }, [bookId, initialChapterId, initialPlayAction, initialSentenceIndex]);

  // 4. Load page text when chapter or offset changes, using prefetched cache for instant page turns
  useEffect(() => {
    if (!currentChapter) return;
    let active = true;
    const chapterId = currentChapter.id;
    const cacheKeyFor = (off: number) => `${bookId}:${chapterId}:${off}`;

    const storeCachedPage = (off: number, value: ChapterPage) => {
      const cache = pageCacheRef.current;
      const key = cacheKeyFor(off);
      if (cache.has(key)) cache.delete(key);
      cache.set(key, value);
      if (cache.size > 12) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey) cache.delete(oldestKey);
      }
    };

    const normalizeAndPersistSentences = (pageData: ChapterPage) => {
      const updates = pageData.blocks
        .flatMap(b => b.sentences || [])
        .map(s => {
          const fixed = fixLigatureSplits(s.text);
          return fixed !== s.text && s.id.length > 0
            ? { id: s.id, normalizedText: fixed }
            : null;
        })
        .filter((u): u is { id: string; normalizedText: string } => u !== null);

      if (updates.length > 0 && typeof bookLibraryService.updateSentencesBatch === 'function') {
        bookLibraryService.updateSentencesBatch(updates).catch(() => undefined);
      }
    };

    const applyLoadedPage = (result: ChapterPage) => {
      if (!active) return;
      storeCachedPage(result.offset, result);
      setPage(result);
      setLoading(false);

      if (updateActiveSentenceOnPageLoadRef.current) {
        updateActiveSentenceOnPageLoadRef.current = false;
        const firstSentence = result.blocks.flatMap(b => b.sentences || [])[0];
        if (firstSentence && !isNarrationActiveRef.current) {
          setActiveSentenceIndex(firstSentence.index);
        }
      }

      bookLibraryService
        .savePreviewPosition(bookId, result.chapterId, result.offset)
        .catch(() => undefined);

      normalizeAndPersistSentences(result);

      if (result.nextOffset !== null && result.nextOffset !== undefined) {
        const nextOffset = result.nextOffset;
        if (!pageCacheRef.current.has(cacheKeyFor(nextOffset))) {
          bookLibraryService
            .getChapterPage(bookId, chapterId, nextOffset)
            .then(nextPageResult => {
              if (!active) return;
              storeCachedPage(nextOffset, nextPageResult);
              normalizeAndPersistSentences(nextPageResult);
            })
            .catch(() => undefined);
        }
      }
    };

    setError(null);
    const cached = pageCacheRef.current.get(cacheKeyFor(offset));
    if (cached) {
      applyLoadedPage(cached);
    } else {
      setLoading(true);
      bookLibraryService
        .getChapterPage(bookId, chapterId, offset)
        .then(applyLoadedPage)
        .catch(reason => {
          if (active) {
            setError(reason.message ?? 'This chapter could not be loaded.');
            setLoading(false);
          }
        });
    }

    return () => {
      active = false;
    };
  }, [bookId, currentChapter, offset]);

  // Sentence tap handler
  const handleSentencePress = (sentence: {
    id: string;
    text: string;
    index: number;
    blockId: string;
  }) => {
    setActiveSentenceIndex(sentence.index);
    setSelectedSentence(sentence);
    setShowSentenceModal(true);
    persistSentencePosition(sentence.index);
  };

  const handleListenSentence = async () => {
    if (!selectedSentence || !currentChapter) return;
    setIsListeningSentence(true);
    try {
      const result = await narrationPipelineService.generateSentenceAudio(
        bookId,
        currentChapter.id,
        selectedSentence.index,
      );
      setShowSentenceModal(false);
      refreshAudioStatus();
      Alert.alert(
        'Playing Narration',
        `Sentence ${selectedSentence.index + 1} (${result.isCached ? 'cached' : 'generated'} with ${
          result.engine === 'kokoro' || result.engine === 'natural' ? 'Kokoro Neural' : 'System Voice'
        }, ${Math.max(1, Math.round(result.durationMs / 1000))}s)`,
      );
    } catch (err: any) {
      Alert.alert(
        'Narration Error',
        err.message ?? 'Could not generate sentence audio.',
      );
    } finally {
      setIsListeningSentence(false);
    }
  };

  const handlePrepareChapterAudio = async () => {
    if (!currentChapter) return;
    try {
      const started = await narrationPipelineService.prepareChapterAudio(
        bookId,
        currentChapter.id,
      );
      if (started) {
        Alert.alert(
          'Narration Started',
          'The chapter is being generated in the background. Audio will be ready for offline listening.',
        );
      }
    } catch (err: any) {
      Alert.alert(
        'Preparation Notice',
        err.message ?? 'Could not start background narration.',
      );
    }
  };

  const handleCancelChapterAudio = async () => {
    if (!currentChapter) return;
    await narrationPipelineService.cancelChapterPreparation(
      bookId,
      currentChapter.id,
    );
    setChapterPrepProgress(null);
  };

  // Annotations lookup for current chapter
  const chapterAnnotations = useMemo(() => {
    if (!currentChapter) return new Map<number, BookAnnotation[]>();
    const map = new Map<number, BookAnnotation[]>();
    for (const ann of annotations) {
      if (ann.chapterId === currentChapter.id) {
        const list = map.get(ann.sentenceIndex) || [];
        list.push(ann);
        map.set(ann.sentenceIndex, list);
      }
    }
    return map;
  }, [annotations, currentChapter]);

  // Bookmark toggle on active sentence
  const handleToggleBookmark = async (sentenceIndex: number, sentenceText: string) => {
    if (!currentChapter || !book) return;
    const existing = (chapterAnnotations.get(sentenceIndex) || []).find(
      a => a.type === 'bookmark',
    );
    if (existing) {
      await annotationsService.remove(existing.id);
    } else {
      await annotationsService.add({
        bookId,
        bookTitle: book.title,
        chapterId: currentChapter.id,
        chapterTitle: currentChapter.title,
        sentenceIndex,
        text: sentenceText,
        type: 'bookmark',
      });
    }
    await refreshAnnotations();
  };

  // Highlight color handler
  const handleSetHighlight = async (
    sentenceIndex: number,
    sentenceText: string,
    color: HighlightColor,
  ) => {
    if (!currentChapter || !book) return;
    const existing = (chapterAnnotations.get(sentenceIndex) || []).find(
      a => a.type === 'highlight',
    );
    if (existing && existing.color === color) {
      await annotationsService.remove(existing.id);
    } else if (existing) {
      await annotationsService.update(existing.id, { color });
    } else {
      await annotationsService.add({
        bookId,
        bookTitle: book.title,
        chapterId: currentChapter.id,
        chapterTitle: currentChapter.title,
        sentenceIndex,
        text: sentenceText,
        type: 'highlight',
        color,
      });
    }
    await refreshAnnotations();
  };

  // Note save handler
  const handleSaveNote = async () => {
    if (!selectedSentence || !currentChapter || !book || !noteText.trim()) return;
    const existing = (chapterAnnotations.get(selectedSentence.index) || []).find(
      a => a.type === 'note',
    );
    if (existing) {
      await annotationsService.update(existing.id, { note: noteText.trim() });
    } else {
      await annotationsService.add({
        bookId,
        bookTitle: book.title,
        chapterId: currentChapter.id,
        chapterTitle: currentChapter.title,
        sentenceIndex: selectedSentence.index,
        text: selectedSentence.text,
        type: 'note',
        note: noteText.trim(),
      });
    }
    setShowNoteModal(false);
    setNoteText('');
    await refreshAnnotations();
  };

  // Appearance controls
  const updateFontFamily = (family: ReaderFontId) => {
    const updated = { ...preferences, fontFamily: family };
    setPreferences(updated);
    readerPreferencesRepository.set(updated).catch(() => undefined);
  };

  const adjustFontSize = (delta: number) => {
    const next = Math.min(28, Math.max(16, preferences.fontSize + delta));
    const updated = { ...preferences, fontSize: next };
    setPreferences(updated);
    readerPreferencesRepository.set(updated).catch(() => undefined);
  };

  const adjustLineHeight = (delta: number) => {
    const next = Math.min(2.0, Math.max(1.4, Math.round((preferences.lineHeight + delta) * 10) / 10));
    const updated = { ...preferences, lineHeight: next };
    setPreferences(updated);
    readerPreferencesRepository.set(updated).catch(() => undefined);
  };

  // Search filter
  const matchingSentenceIndices = useMemo(() => {
    if (!searchQuery.trim() || searchQuery.trim().length < 2 || !page) {
      return new Set<number>();
    }
    const query = searchQuery.trim().toLowerCase();
    const set = new Set<number>();
    for (const block of page.blocks) {
      for (const s of block.sentences) {
        if (s.text.toLowerCase().includes(query)) {
          set.add(s.index);
        }
      }
    }
    return set;
  }, [page, searchQuery]);

  const activeSentenceBookmarked = Boolean(
    (chapterAnnotations.get(activeSentenceIndex) || []).some(
      a => a.type === 'bookmark',
    ),
  );

  // Selected sentence annotations
  const selectedAnnotations = selectedSentence
    ? chapterAnnotations.get(selectedSentence.index) || []
    : [];
  const selectedHighlight = selectedAnnotations.find(a => a.type === 'highlight');
  const selectedBookmark = selectedAnnotations.find(a => a.type === 'bookmark');
  const selectedNote = selectedAnnotations.find(a => a.type === 'note');

  const isListenPlayerTab = readerMode === 'audiobook' && listenTab === 'listen';
  const originalAvailable = !!book?.hasRecordedNarration && !!currentChapter &&
    !!book.recordedChapterIds?.includes(currentChapter.id) && !isShortIntroInPlayer;
  const originalSelected = originalAvailable && book?.preferOriginal !== false;
  const caption = page?.blocks.flatMap(b => b.sentences ?? []).find(s =>
    s.index === (isCurrentChapterInPlayer ? playerState.sentenceIndex : activeSentenceIndex))?.text;
  const showReadContent = readerMode === 'read' || listenTab === 'read';

  const listenTopbarStyle = useMemo(
    () => ({
      borderBottomColor: isListenPlayerTab ? 'transparent' : colors.border,
    }),
    [colors.border, isListenPlayerTab],
  );

  const listenPillBgStyle = useMemo(
    () => ({
      backgroundColor: isDark ? '#24243D' : '#E7E7F1',
    }),
    [isDark],
  );

  const listenActiveTabBgStyle = useMemo(
    () => ({
      backgroundColor: colors.action,
    }),
    [colors.action],
  );

  if (loading && !page) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.surface }]}>
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.brand} />
          <Text style={[styles.loadingText, { color: colors.inkMuted }]}>
            Opening reader…
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  if (error && !page) {
    return (
      <SafeAreaView style={[styles.safe, { backgroundColor: colors.surface }]}>
        <View style={styles.topbar}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={() => navigation.goBack()}
            style={styles.topIcon}
          >
            <ChevronLeft size={24} color={colors.ink} />
          </Pressable>
        </View>
        <View style={[styles.center, { padding: spacing.xl }]}>
          <Text style={[styles.errorTitle, { color: colors.danger }]}>
            Unable to load book
          </Text>
          <Text style={[styles.errorText, { color: colors.inkMuted }]}>
            {error}
          </Text>
          <AppButton
            label="Return to Library"
            onPress={() => navigation.goBack()}
            style={{ marginTop: spacing.md }}
          />
        </View>
      </SafeAreaView>
    );
  }

  const handleBookmarkActiveSentence = () => {
    if (page && page.blocks.length > 0) {
      const allSentences = page.blocks.flatMap(b => b.sentences || []);
      const s =
        allSentences.find(item => item.index === activeSentenceIndex) ??
        allSentences[0];
      handleToggleBookmark(
        activeSentenceIndex,
        s ? s.text : 'Bookmarked sentence',
      );
    } else {
      handleToggleBookmark(activeSentenceIndex, 'Bookmarked sentence');
    }
  };

  return (
    <SafeAreaView
      style={[
        styles.safe,
        {
          backgroundColor: isListenPlayerTab
            ? isDark
              ? '#171829'
              : colors.canvas
            : colors.surface,
        },
      ]}
    >
      {/* Top Navigation Bar */}
      {controlsHidden ? <Pressable accessibilityRole="button" accessibilityLabel="Show reading controls"
        onPress={() => setControlsHidden(false)} style={{alignSelf: 'center', paddingHorizontal: 30, paddingVertical: 12}}>
        <View style={{width: 36, height: 4, backgroundColor: colors.border, borderRadius: 4}} />
      </Pressable> : readerMode === 'audiobook' ? (
        <View style={[styles.topbar, listenTopbarStyle]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={() => navigation.goBack()}
            style={styles.topIcon}
          >
            <ChevronLeft size={24} color={colors.ink} />
          </Pressable>

          <View style={styles.listenTabsCenter}>
            <View
              accessibilityRole="tablist"
              style={[styles.listenTabPill, listenPillBgStyle]}
            >
              <Pressable
                accessibilityRole="tab"
                accessibilityLabel="Listen"
                accessibilityState={{ selected: listenTab === 'listen' }}
                onPress={() => handleSelectListenTab('listen')}
                style={[
                  styles.listenTabItem,
                  listenTab === 'listen' && [
                    styles.listenTabItemActive,
                    listenActiveTabBgStyle,
                  ],
                ]}
              >
                <Text
                  style={[
                    styles.listenTabLabel,
                    {
                      color:
                        listenTab === 'listen' ? colors.onAction : colors.inkMuted,
                    },
                  ]}
                >
                  Listen
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="tab"
                accessibilityLabel="Read"
                accessibilityState={{ selected: listenTab === 'read' }}
                onPress={() => handleSelectListenTab('read')}
                style={[
                  styles.listenTabItem,
                  listenTab === 'read' && [
                    styles.listenTabItemActive,
                    listenActiveTabBgStyle,
                  ],
                ]}
              >
                <Text
                  style={[
                    styles.listenTabLabel,
                    {
                      color:
                        listenTab === 'read' ? colors.onAction : colors.inkMuted,
                    },
                  ]}
                >
                  Read
                </Text>
              </Pressable>
            </View>
          </View>

          <View style={styles.topBarSpacer} />
        </View>
      ) : (
        <View style={[styles.topbar, { borderBottomColor: colors.border }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Back"
            onPress={() => navigation.goBack()}
            style={styles.topIcon}
          >
            <ChevronLeft size={24} color={colors.ink} />
          </Pressable>

          <View style={styles.headingCopy}>
            <Text style={[styles.bookTitle, { color: colors.ink }]} numberOfLines={1}>
              {book?.title ?? 'AI Book Reader'}
            </Text>
            <Text style={[styles.chapterLabel, { color: colors.inkMuted }]} numberOfLines={1}>
              {currentChapter?.title ?? 'Chapter'}
              {saveStatus ? ` · ${saveStatus}` : ''}
            </Text>
          </View>

          <View style={styles.topActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                activeSentenceBookmarked ? 'Remove bookmark' : 'Bookmark this sentence'
              }
              onPress={handleBookmarkActiveSentence}
              style={styles.topIcon}
            >
              <Bookmark
                size={22}
                color={activeSentenceBookmarked ? colors.listen : colors.ink}
                fill={activeSentenceBookmarked ? colors.listen : 'transparent'}
              />
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Search in chapter"
              onPress={() => setShowSearch(v => !v)}
              style={styles.topIcon}
            >
              <Search size={22} color={colors.ink} />
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Appearance settings"
              onPress={() => setShowAppearance(true)}
              style={styles.topIcon}
            >
              <Type size={22} color={colors.ink} />
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Chapters"
              onPress={() => setShowChapters(true)}
              style={styles.topIcon}
            >
              <List size={22} color={colors.ink} />
            </Pressable>
          </View>
        </View>
      )}

      {/* Sub-toolbar for Read tab inside Listen UI */}
      {readerMode === 'audiobook' && listenTab === 'read' && (
        <View
          style={[
            styles.listenReadToolbar,
            { backgroundColor: colors.surface, borderBottomColor: colors.border },
          ]}
        >
          <View style={styles.listenReadMeta}>
            <Text style={[styles.listenReadTitle, { color: colors.ink }]} numberOfLines={1}>
              {currentChapter?.title ?? book?.title ?? 'Chapter'}
            </Text>
            {saveStatus ? (
              <Text style={[styles.listenReadSaved, { color: colors.inkMuted }]}>
                · {saveStatus}
              </Text>
            ) : null}
          </View>
          <View style={styles.topActions}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={
                activeSentenceBookmarked ? 'Remove bookmark' : 'Bookmark this sentence'
              }
              onPress={handleBookmarkActiveSentence}
              style={styles.topIcon}
            >
              <Bookmark
                size={20}
                color={activeSentenceBookmarked ? colors.listen : colors.ink}
                fill={activeSentenceBookmarked ? colors.listen : 'transparent'}
              />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Search in chapter"
              onPress={() => setShowSearch(v => !v)}
              style={styles.topIcon}
            >
              <Search size={20} color={colors.ink} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Appearance settings"
              onPress={() => setShowAppearance(true)}
              style={styles.topIcon}
            >
              <Type size={20} color={colors.ink} />
            </Pressable>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Chapters"
              onPress={() => setShowChapters(true)}
              style={styles.topIcon}
            >
              <List size={20} color={colors.ink} />
            </Pressable>
          </View>
        </View>
      )}

      {/* YouTube Music-style Listen Tab */}
      {isListenPlayerTab && (
        <ListenPlayerView
          caption={isShortIntroInPlayer ? undefined : caption}
          onlineVoice={originalSelected ? 'Original' : onlineVoice}
          book={book}
          chapterTitle={isShortIntroInPlayer ? 'Short Intro' : currentChapter?.title ?? 'Chapter'}
          activeSentenceIndex={isShortIntroInPlayer ? playerState.sentenceIndex : activeSentenceIndex}
          totalSentences={
            isShortIntroInPlayer
              ? Math.max(1, playerState.totalSentences)
              : listenTotalSentences
          }
          positionMs={listenDisplayPositionMs}
          durationMs={listenDisplayDurationMs}
          isCurrentBookPlaying={isAudioSessionActive}
          isPlaying={isPlaying}
          isBuffering={isBuffering}
          playerState={isAudioSessionActive || !bookVoice ? playerState : {...playerState, ...bookVoice}}
          isBookmarked={activeSentenceBookmarked}
          chapterPrepProgress={chapterPrepProgress}
          hasPrevChapter={currentChapterIndex > 0}
          hasNextChapter={currentChapterIndex < chapters.length - 1}
          introPlan={introPlan}
          isAtIntroSection={isAtIntroSection}
          onPlayPause={handleListenPlayPause}
          onSkipBack10s={() => handleSkipSeconds(-10)}
          onSkipForward10s={() => handleSkipSeconds(10)}
          onPrevChapter={() => handleSwitchChapter(currentChapterIndex - 1, true)}
          onNextChapter={() => handleSwitchChapter(currentChapterIndex + 1, true)}
          onSeekMs={handleSeekChapterTimeMs}
          onToggleBookmark={handleBookmarkActiveSentence}
          onOpenVoicePicker={() => setShowVoicePicker(true)}
          onOpenChapters={() => setShowChapters(true)}
          onSetSpeed={async speed => {
            const result = await setSpeed(speed, bookId);
            setBookVoice(current => current ? {...current, speed} : null);
            return result;
          }}
          onSetSleepTimer={setSleepTimer}
          onCancelChapterPrep={handleCancelChapterAudio}
          onListenShortIntro={handleListenShortIntro}
          onSkipIntroToStory={handleSkipIntroToStory}
          onOpenIntroOptions={() => setShowAudioIntroModal(true)}
        />
      )}

      {/* Read View (used in Read mode OR Read tab inside Listen UI) */}
      {showReadContent && (
        <>
          {/* In-Book Search Bar */}
          {showSearch && (
        <View
          style={[
            styles.searchBar,
            { backgroundColor: colors.canvas, borderBottomColor: colors.border },
          ]}
        >
          <Search size={18} color={colors.inkMuted} style={styles.searchIcon} />
          <TextInput
            accessibilityLabel="Search text in chapter"
            placeholder="Search this chapter…"
            placeholderTextColor={colors.inkMuted}
            value={searchQuery}
            onChangeText={setSearchQuery}
            style={[styles.searchInput, { color: colors.ink }]}
            autoFocus
          />
          {searchQuery ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Clear search"
              onPress={() => setSearchQuery('')}
              style={styles.searchAction}
            >
              <X size={18} color={colors.inkMuted} />
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close search"
            onPress={() => {
              setShowSearch(false);
              setSearchQuery('');
            }}
            style={styles.searchAction}
          >
            <Text style={[styles.searchCloseText, { color: colors.brand }]}>
              Done
            </Text>
          </Pressable>
        </View>
      )}

      {/* Search results summary */}
      {showSearch && searchQuery.trim().length >= 2 && (
        <View style={[styles.searchSummary, { backgroundColor: colors.canvas }]}>
          <Text style={[styles.searchSummaryText, { color: colors.inkMuted }]}>
            {matchingSentenceIndices.size === 0
              ? 'No matches in this page'
              : `${matchingSentenceIndices.size} matching sentence${
                  matchingSentenceIndices.size > 1 ? 's' : ''
                }`}
          </Text>
        </View>
      )}

      {/* Background preparation progress banner */}
      {readerMode === 'audiobook' &&
        chapterPrepProgress &&
        chapterPrepProgress.state !== 'idle' &&
        chapterPrepProgress.state !== 'ready' && (
          <View
            style={[
              styles.prepBanner,
              {
                backgroundColor:
                  chapterPrepProgress.state === 'failed'
                    ? (isDark ? '#3D1C19' : '#FDE8E7')
                    : colors.listenSoft,
                borderBottomColor:
                  chapterPrepProgress.state === 'failed'
                    ? colors.danger
                    : colors.listen,
              },
            ]}
          >
            <View style={styles.prepBannerContent}>
              <View style={styles.prepBannerInfo}>
                <Text style={[styles.prepBannerTitle, { color: colors.ink }]}>
                  {chapterPrepProgress.state === 'failed'
                    ? 'Narration stopped'
                    : `Generating Audio (${chapterPrepProgress.readySegments}/${chapterPrepProgress.totalSegments})`}
                </Text>
                {chapterPrepProgress.message ? (
                  <Text
                    style={[styles.prepBannerSub, { color: colors.inkMuted }]}
                    numberOfLines={1}
                  >
                    {chapterPrepProgress.message}
                  </Text>
                ) : null}
              </View>
              {(chapterPrepProgress.state === 'generating' ||
                chapterPrepProgress.state === 'preparing') && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Cancel chapter audio preparation"
                  onPress={handleCancelChapterAudio}
                  style={[styles.prepCancelBtn, { borderColor: colors.danger }]}
                >
                  <Text style={[styles.prepCancelText, { color: colors.danger }]}>
                    Cancel
                  </Text>
                </Pressable>
              )}
            </View>
          </View>
        )}

      {/* Page-level audio preparation banner */}
      {readerMode === 'audiobook' &&
        isNarrationActive &&
        playerState.state === 'buffering' && (
          <View
            style={[
              styles.prepBanner,
              {
                backgroundColor: colors.listenSoft,
                borderBottomColor: colors.listen,
              },
            ]}
          >
            <View style={styles.prepBannerContent}>
              <ActivityIndicator
                size="small"
                color={colors.listen}
                style={{ marginRight: spacing.sm }}
              />
              <View style={styles.prepBannerInfo}>
                <Text style={[styles.prepBannerTitle, { color: colors.ink }]}>
                  {playerState.pagePreparationTotal && playerState.pagePreparationTotal > 0
                    ? `Preparing Page Narration (${playerState.pagePreparationReady || 0}/${playerState.pagePreparationTotal} ready)`
                    : 'Preparing page audio for continuous narration…'}
                </Text>
                <Text style={[styles.prepBannerSub, { color: colors.inkMuted }]}>
                  Synthesizing page upfront so it plays without stuttering
                </Text>
              </View>
            </View>
          </View>
        )}

      {/* Reader Content */}
      <FlatList<DisplayBlock>
        ref={listRef}
        data={displayBlocks}
        keyExtractor={item => item.id}
        contentContainerStyle={[
          styles.contentList,
          readerMode === 'read'
            ? styles.readModePadding
            : styles.audioModePadding,
        ]}
        onScrollBeginDrag={() => {
          if (focusMode && readerMode === 'read') setControlsHidden(true);
          handleScrollBeginDrag();
        }}
        onScrollToIndexFailed={info => {
          listRef.current?.scrollToOffset({
            offset: info.averageItemLength * info.index,
            animated: true,
          });
        }}
        ListHeaderComponent={
          (() => {
            const { chapterTag, chapterTitle } = parseChapterHeading(currentChapter?.title);
            return (
              <View style={styles.chapterHeader}>
                {chapterTag ? (
                  <Text style={[styles.chapterTag, { color: colors.listen }]}>
                    {chapterTag}
                  </Text>
                ) : null}
                <Text style={[styles.chapterHeading, { color: colors.ink, fontFamily: readerFontFamily }]}>
                  {chapterTitle || currentChapter?.title}
                </Text>
                {readerMode === 'audiobook' &&
                  chapterAudioStatus &&
                  chapterAudioStatus.totalSegments > 0 && (
                  <View style={styles.audioStatusRow}>
                    <View
                      style={[
                        styles.audioBadge,
                        {
                          backgroundColor: chapterAudioStatus.isComplete
                            ? colors.brandSoft
                            : colors.listenSoft,
                        },
                      ]}
                    >
                      <Headphones
                        size={13}
                        color={
                          chapterAudioStatus.isComplete ? colors.brand : colors.listen
                        }
                      />
                      <Text
                        style={[
                          styles.audioBadgeText,
                          {
                            color: chapterAudioStatus.isComplete
                              ? colors.brand
                              : colors.listen,
                          },
                        ]}
                      >
                        {chapterAudioStatus.isComplete
                          ? 'Audio Ready'
                          : `${chapterAudioStatus.readySegments} / ${chapterAudioStatus.totalSegments} prepared`}
                      </Text>
                    </View>

                    {!chapterAudioStatus.isComplete &&
                      (!chapterPrepProgress ||
                        chapterPrepProgress.state === 'idle' ||
                        chapterPrepProgress.state === 'cancelled' ||
                        chapterPrepProgress.state === 'failed') && (
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel="Prepare entire chapter audio"
                          onPress={handlePrepareChapterAudio}
                          style={[styles.prepHeaderBtn, { borderColor: colors.listen }]}
                        >
                          <Volume2 size={13} color={colors.listen} />
                          <Text
                            style={[
                              styles.prepHeaderBtnText,
                              { color: colors.listen },
                            ]}
                          >
                            Prepare Chapter
                          </Text>
                        </Pressable>
                      )}
                  </View>
                )}
              </View>
            );
          })()
        }
        renderItem={({ item: block }) => {
          const isHeading = block.kind === 'heading';

          return (
            <View style={styles.blockWrapper}>
              <Text
                style={[
                  isHeading ? styles.headingBlock : styles.paragraphBlock,
                  {
                    fontFamily: readerFontFamily,
                    fontSize: isHeading
                      ? preferences.fontSize + 4
                      : preferences.fontSize,
                    lineHeight: Math.round(
                      (isHeading
                        ? preferences.fontSize + 4
                        : preferences.fontSize) * preferences.lineHeight,
                    ),
                    color: colors.ink,
                  },
                ]}
              >
                {block.sentences && block.sentences.length > 0
                  ? block.sentences.map(sentence => {
                      const isPlayingSentence =
                        readerMode === 'audiobook' &&
                        isNarrationActive &&
                        sentence.index === playerState.sentenceIndex;
                      const isActive = sentence.index === activeSentenceIndex;
                      const isMatchingSearch = matchingSentenceIndices.has(
                        sentence.index,
                      );
                      const sentenceAnns =
                        chapterAnnotations.get(sentence.index) || [];
                      const highlight = sentenceAnns.find(
                        a => a.type === 'highlight',
                      );
                      const isBookmarked = sentenceAnns.some(
                        a => a.type === 'bookmark',
                      );
                      const hasNote = sentenceAnns.some(a => a.type === 'note');

                      let bg = 'transparent';
                      if (isMatchingSearch) {
                        bg = isDark ? '#6B501A' : '#FDE68A';
                      } else if (isPlayingSentence) {
                        bg = isDark ? 'rgba(224, 172, 97, 0.28)' : 'rgba(200, 135, 40, 0.20)';
                      } else if (isActive) {
                        bg = isDark ? 'rgba(224, 172, 97, 0.16)' : 'rgba(200, 135, 40, 0.10)';
                      } else if (highlight) {
                        const colorSpec = HIGHLIGHT_COLORS.find(
                          c => c.key === highlight.color,
                        );
                        bg = colorSpec
                          ? isDark
                            ? colorSpec.darkBg
                            : colorSpec.lightBg
                          : isDark
                          ? '#713F12'
                          : '#FEF08A';
                      }

                      return (
                        <Text
                          key={sentence.id}
                          onPress={() =>
                            handleSentencePress({
                              id: sentence.id,
                              text: sentence.text,
                              index: sentence.index,
                              blockId: block.id,
                            })
                          }
                          style={[
                            styles.sentence,
                            { backgroundColor: bg },
                            isPlayingSentence && styles.spokenSentence,
                            isBookmarked && styles.bookmarkedSentence,
                            hasNote && styles.notedSentence,
                          ]}
                        >
                          {sentence.displayText}{' '}
                        </Text>
                      );
                    })
                  : block.displayText}
              </Text>
            </View>
          );
        }}
        ListFooterComponent={
          page ? (
            <View style={styles.footerContainer}>
              <View style={styles.paginationRow}>
                {page.offset > 0 ? (
                  <AppButton
                    label="Previous page"
                    variant="secondary"
                    onPress={() => handleTurnPage(Math.max(0, page.offset - 24))}
                  />
                ) : currentChapterIndex > 0 ? (
                  <AppButton
                    label="Previous chapter"
                    variant="secondary"
                    onPress={() =>
                      handleSwitchChapter(
                        currentChapterIndex - 1,
                        readerMode === 'audiobook',
                      )
                    }
                  />
                ) : null}

                <Text style={[styles.pageIndicator, { color: colors.inkMuted }]}>
                  Page {Math.floor(page.offset / 24) + 1} of{' '}
                  {Math.max(1, Math.ceil(page.totalBlocks / 24))}
                </Text>

                {page.nextOffset !== null ? (
                  <AppButton
                    label="Next page"
                    variant="secondary"
                    onPress={() => handleTurnPage(page.nextOffset ?? page.offset + 24)}
                  />
                ) : currentChapterIndex < chapters.length - 1 ? (
                  <AppButton
                    label="Next chapter"
                    variant="secondary"
                    onPress={() =>
                      handleSwitchChapter(
                        currentChapterIndex + 1,
                        readerMode === 'audiobook',
                      )
                    }
                  />
                ) : null}
              </View>
            </View>
          ) : undefined
        }
      />

      {/* Floating Return to Narration Chip */}
      {readerMode === 'audiobook' && isNarrationActive && userScrolledAway && (
        <View style={styles.returnChipWrapper} pointerEvents="box-none">
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Return to spoken sentence"
            onPress={handleReturnToNarration}
            style={[styles.returnToNarrationChip, returnChipThemed]}
          >
            <Headphones size={15} color="#FFFFFF" />
            <Text style={styles.returnToNarrationText}>Return to narration</Text>
          </Pressable>
        </View>
      )}

      {/* Reader Bottom Player Bar */}
      {currentChapter && readerMode === 'audiobook' && (
        <ReaderPlayerBar
          displayVoice={originalSelected ? 'Original' : onlineVoice ? onlineVoice.slice(6, -6) : !isAudioSessionActive && bookVoice ? bookVoice.voiceId.slice(3, 4).toUpperCase() + bookVoice.voiceId.slice(4) : undefined}
          displaySpeed={!isAudioSessionActive ? bookVoice?.speed : undefined}
          bookId={bookId}
          chapterId={currentChapter.id}
          chapterTitle={currentChapter.title}
          bookTitle={book?.title}
          activeSentenceIndex={activeSentenceIndex}
          totalSentences={listenTotalSentences}
          pageSize={currentPageSentenceCount}
          onOpenVoicePicker={() => setShowVoicePicker(true)}
          hasPrevChapter={currentChapterIndex > 0}
          hasNextChapter={currentChapterIndex < chapters.length - 1}
          onPrevChapter={() => handleSwitchChapter(currentChapterIndex - 1, true)}
          onNextChapter={() => handleSwitchChapter(currentChapterIndex + 1, true)}
          onStepSentence={handleStepSentence}
          onStepSeconds={handleSkipSeconds}
          onSyncToNarration={handleClearScrollAway}
        />
      )}
        </>
      )}

      {/* Sentence Action Modal */}
      <Modal
        visible={showSentenceModal}
        transparent
        animationType="fade"
        onRequestClose={() => setShowSentenceModal(false)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setShowSentenceModal(false)}
        >
          <Pressable
            style={[
              styles.actionSheet,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
            onPress={e => e.stopPropagation()}
          >
            <View style={styles.sheetHeader}>
              <Text
                style={[styles.sheetExcerpt, { color: colors.ink }]}
                numberOfLines={3}
              >
                “{cleanDisplayText(selectedSentence?.text || '')}”
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close actions"
                onPress={() => setShowSentenceModal(false)}
                style={styles.closeBtn}
              >
                <X size={20} color={colors.inkMuted} />
              </Pressable>
            </View>

            {/* Note Display if existing */}
            {selectedNote?.note ? (
              <View
                style={[
                  styles.noteExcerptBox,
                  { backgroundColor: colors.canvas, borderColor: colors.border },
                ]}
              >
                <Text style={[styles.noteExcerptLabel, { color: colors.brand }]}>
                  YOUR NOTE:
                </Text>
                <Text style={[styles.noteExcerptContent, { color: colors.ink }]}>
                  {selectedNote.note}
                </Text>
              </View>
            ) : null}

            {/* Highlight color picker */}
            <View style={styles.actionSection}>
              <Text style={[styles.sectionHeading, { color: colors.inkMuted }]}>
                HIGHLIGHT
              </Text>
              <View style={styles.colorRow}>
                {HIGHLIGHT_COLORS.map(c => {
                  const isSelected = selectedHighlight?.color === c.key;
                  return (
                    <Pressable
                      key={c.key}
                      accessibilityRole="button"
                      accessibilityLabel={`Highlight ${c.label}`}
                      onPress={() => {
                        if (selectedSentence) {
                          handleSetHighlight(
                            selectedSentence.index,
                            selectedSentence.text,
                            c.key,
                          );
                        }
                      }}
                      style={[
                        styles.colorCircle,
                        { backgroundColor: isDark ? c.darkBg : c.lightBg },
                        isSelected && [
                          styles.selectedColorCircle,
                          { borderColor: colors.brand },
                        ],
                      ]}
                    >
                      {isSelected ? (
                        <Check size={16} color={isDark ? '#FFF' : '#000'} />
                      ) : null}
                    </Pressable>
                  );
                })}
                {selectedHighlight ? (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Remove highlight"
                    onPress={() => {
                      if (selectedHighlight) {
                        annotationsService
                          .remove(selectedHighlight.id)
                          .then(refreshAnnotations);
                      }
                    }}
                    style={[
                      styles.removeHighlightBtn,
                      { borderColor: colors.border },
                    ]}
                  >
                    <X size={14} color={colors.inkMuted} />
                    <Text
                      style={[styles.removeHighlightText, { color: colors.inkMuted }]}
                    >
                      Clear
                    </Text>
                  </Pressable>
                ) : null}
              </View>
            </View>

            {/* Actions Grid */}
            <View style={styles.sheetActionsGrid}>
              {readerMode === 'audiobook' && (
                <>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Play continuous narration from here"
                    onPress={async () => {
                      if (selectedSentence && currentChapter) {
                        setShowSentenceModal(false);
                        handleClearScrollAway();
                        setListenTab('read');
                        setReaderMode('audiobook');
                        await play(
                          bookId,
                          currentChapter.id,
                          selectedSentence.index,
                          undefined,
                          undefined,
                          undefined,
                          currentPageSentenceCount,
                        );
                      }
                    }}
                    style={[
                      styles.sheetActionItem,
                      {
                        backgroundColor: colors.listenSoft,
                        borderColor: colors.listen,
                      },
                    ]}
                  >
                    <Play size={20} color={colors.listen} fill={colors.listen} />
                    <Text style={[styles.sheetActionLabel, playActionLabelStyle]}>
                      Play
                    </Text>
                  </Pressable>

                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Listen to sentence"
                    disabled={isListeningSentence}
                    onPress={handleListenSentence}
                    style={[
                      styles.sheetActionItem,
                      {
                        backgroundColor: colors.canvas,
                        borderColor: colors.border,
                      },
                    ]}
                  >
                    {isListeningSentence ? (
                      <ActivityIndicator size="small" color={colors.listen} />
                    ) : (
                      <Volume2 size={20} color={colors.listen} />
                    )}
                    <Text
                      style={[
                        styles.sheetActionLabel,
                        { color: colors.listen },
                      ]}
                    >
                      {isListeningSentence ? 'Generating…' : 'Listen'}
                    </Text>
                  </Pressable>
                </>
              )}

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  selectedBookmark ? 'Remove bookmark' : 'Bookmark sentence'
                }
                onPress={() => {
                  if (selectedSentence) {
                    handleToggleBookmark(
                      selectedSentence.index,
                      selectedSentence.text,
                    );
                  }
                }}
                style={[
                  styles.sheetActionItem,
                  {
                    backgroundColor: colors.canvas,
                    borderColor: selectedBookmark ? colors.listen : colors.border,
                  },
                ]}
              >
                <Bookmark
                  size={20}
                  color={selectedBookmark ? colors.listen : colors.ink}
                  fill={selectedBookmark ? colors.listen : 'transparent'}
                />
                <Text
                  style={[
                    styles.sheetActionLabel,
                    { color: selectedBookmark ? colors.listen : colors.ink },
                  ]}
                >
                  {selectedBookmark ? 'Bookmarked' : 'Bookmark'}
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={selectedNote ? 'Edit note' : 'Add note'}
                onPress={() => {
                  setNoteText(selectedNote?.note ?? '');
                  setShowNoteModal(true);
                  setShowSentenceModal(false);
                }}
                style={[styles.sheetActionItem, { backgroundColor: colors.canvas }]}
              >
                <StickyNote size={20} color={colors.ink} />
                <Text style={[styles.sheetActionLabel, { color: colors.ink }]}>
                  {selectedNote ? 'Edit note' : 'Add note'}
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Share passage"
                onPress={() => {
                  if (selectedSentence) {
                    Share.share({ message: cleanDisplayText(selectedSentence.text) });
                  }
                }}
                style={[styles.sheetActionItem, { backgroundColor: colors.canvas }]}
              >
                <Share2 size={20} color={colors.ink} />
                <Text style={[styles.sheetActionLabel, { color: colors.ink }]}>
                  Share
                </Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Note Editor Modal */}
      <Modal
        visible={showNoteModal}
        transparent
        animationType="slide"
        onRequestClose={() => setShowNoteModal(false)}
      >
        <SafeAreaView style={styles.noteModalContainer}>
          <View
            style={[
              styles.noteModalCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.sheetHeader}>
              <Text style={[styles.modalTitle, { color: colors.ink }]}>
                {selectedNote ? 'Edit Note' : 'Add Note'}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                onPress={() => setShowNoteModal(false)}
              >
                <X size={22} color={colors.inkMuted} />
              </Pressable>
            </View>

            <Text
              style={[styles.noteExcerptPreview, { color: colors.inkMuted }]}
              numberOfLines={2}
            >
              “{cleanDisplayText(selectedSentence?.text || '')}”
            </Text>

            <TextInput
              accessibilityLabel="Note text"
              placeholder="Write your note here…"
              placeholderTextColor={colors.inkMuted}
              value={noteText}
              onChangeText={setNoteText}
              multiline
              numberOfLines={4}
              style={[
                styles.noteInput,
                {
                  color: colors.ink,
                  backgroundColor: colors.canvas,
                  borderColor: colors.border,
                },
              ]}
              autoFocus
            />

            <View style={styles.noteModalButtons}>
              <AppButton
                label="Cancel"
                variant="secondary"
                onPress={() => setShowNoteModal(false)}
                style={styles.modalBtnFlex}
              />
              <AppButton
                label="Save note"
                onPress={handleSaveNote}
                disabled={!noteText.trim()}
                style={styles.modalBtnFlex}
              />
            </View>
          </View>
        </SafeAreaView>
      </Modal>

      {/* Table of Contents Modal */}
      <Modal
        visible={showChapters}
        animationType="slide"
        onRequestClose={() => setShowChapters(false)}
      >
        <SafeAreaView
          style={[styles.fullModalSafe, { backgroundColor: colors.canvas }]}
        >
          <View
            style={[
              styles.modalTopBar,
              { backgroundColor: colors.surface, borderBottomColor: colors.border },
            ]}
          >
            <Text style={[styles.modalHeading, { color: colors.ink }]}>
              Table of Contents
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close table of contents"
              onPress={() => setShowChapters(false)}
              style={styles.topIcon}
            >
              <X size={24} color={colors.ink} />
            </Pressable>
          </View>

          <FlatList
            data={chapters}
            keyExtractor={item => item.id}
            renderItem={({ item, index }) => {
              const isCurrent = index === currentChapterIndex;
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`Chapter ${index + 1}: ${item.title}`}
                  onPress={() => {
                    setShowChapters(false);
                    handleSwitchChapter(index, readerMode === 'audiobook');
                  }}
                  style={[
                    styles.tocItem,
                    {
                      backgroundColor: isCurrent ? colors.brandSoft : colors.surface,
                      borderBottomColor: colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.tocNumber,
                      { color: isCurrent ? colors.brand : colors.inkMuted },
                    ]}
                  >
                    {index + 1}
                  </Text>
                  <Text
                    style={[
                      styles.tocTitle,
                      { color: colors.ink },
                      isCurrent
                        ? styles.currentTocTitle
                        : styles.regularTocTitle,
                    ]}
                    numberOfLines={2}
                  >
                    {item.title}
                  </Text>
                  {isCurrent ? (
                    <Check size={18} color={colors.brand} />
                  ) : (
                    <ChevronRight size={18} color={colors.inkMuted} />
                  )}
                </Pressable>
              );
            }}
          />
        </SafeAreaView>
      </Modal>

      {/* Appearance Modal */}
      <Modal
        visible={showAppearance}
        transparent
        animationType="fade"
        onRequestClose={() => setShowAppearance(false)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setShowAppearance(false)}
        >
          <Pressable
            style={[
              styles.appearanceCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
            onPress={e => e.stopPropagation()}
          >
            <View style={styles.sheetHeader}>
              <Text style={[styles.modalTitle, { color: colors.ink }]}>
                Reading Appearance
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close appearance"
                onPress={() => setShowAppearance(false)}
              >
                <X size={22} color={colors.inkMuted} />
              </Pressable>
            </View>

            {readerMode === 'read' && <Pressable accessibilityRole="switch" accessibilityState={{checked: focusMode}}
              onPress={toggleFocus} style={styles.prefRow}>
              <Text style={[styles.prefLabel, {color: colors.ink}]}>Auto-hide reading controls</Text>
              <Text style={{color: colors.brand, fontWeight: '600'}}>{focusMode ? 'On' : 'Off'}</Text>
            </Pressable>}
            {/* Font Family Selection */}
            <View style={styles.fontSection}>
              <Text style={[styles.fontSectionLabel, { color: colors.inkMuted }]}>
                FONT
              </Text>
              <ReaderFontPicker
                value={preferences.fontFamily}
                onChange={updateFontFamily}
              />
            </View>

            {/* Font Size Controls */}
            <View style={styles.prefRow}>
              <Text style={[styles.prefLabel, { color: colors.ink }]}>
                Font Size
              </Text>
              <View style={styles.stepper}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Decrease font size"
                  onPress={() => adjustFontSize(-2)}
                  disabled={preferences.fontSize <= 16}
                  style={[
                    styles.stepperBtn,
                    { borderColor: colors.border },
                    preferences.fontSize <= 16 && styles.disabledButton,
                  ]}
                >
                  <Minus size={18} color={colors.ink} />
                </Pressable>
                <Text style={[styles.stepperValue, { color: colors.ink }]}>
                  {preferences.fontSize} sp
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Increase font size"
                  onPress={() => adjustFontSize(2)}
                  disabled={preferences.fontSize >= 28}
                  style={[
                    styles.stepperBtn,
                    { borderColor: colors.border },
                    preferences.fontSize >= 28 && styles.disabledButton,
                  ]}
                >
                  <Plus size={18} color={colors.ink} />
                </Pressable>
              </View>
            </View>

            {/* Line Spacing Controls */}
            <View style={styles.prefRow}>
              <Text style={[styles.prefLabel, { color: colors.ink }]}>
                Line Spacing
              </Text>
              <View style={styles.stepper}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Decrease line spacing"
                  onPress={() => adjustLineHeight(-0.1)}
                  disabled={preferences.lineHeight <= 1.4}
                  style={[
                    styles.stepperBtn,
                    { borderColor: colors.border },
                    preferences.lineHeight <= 1.4 && styles.disabledButton,
                  ]}
                >
                  <Minus size={18} color={colors.ink} />
                </Pressable>
                <Text style={[styles.stepperValue, { color: colors.ink }]}>
                  {preferences.lineHeight.toFixed(1)}×
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Increase line spacing"
                  onPress={() => adjustLineHeight(0.1)}
                  disabled={preferences.lineHeight >= 2.0}
                  style={[
                    styles.stepperBtn,
                    { borderColor: colors.border },
                    preferences.lineHeight >= 2.0 && styles.disabledButton,
                  ]}
                >
                  <Plus size={18} color={colors.ink} />
                </Pressable>
              </View>
            </View>

            {/* Theme Toggle */}
            <View style={styles.prefRow}>
              <Text style={[styles.prefLabel, { color: colors.ink }]}>Theme</Text>
              <View style={styles.toggleGroup}>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Light warm theme"
                  onPress={() => setPreference('light')}
                  style={[
                    styles.toggleBtn,
                    preference === 'light' && { backgroundColor: colors.brand },
                  ]}
                >
                  <Sun
                    size={16}
                    color={preference === 'light' ? colors.white : colors.ink}
                  />
                  <Text
                    style={[
                      styles.toggleBtnText,
                      {
                        color:
                          preference === 'light' ? colors.white : colors.ink,
                      },
                    ]}
                  >
                    Warm
                  </Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Dark theme"
                  onPress={() => setPreference('dark')}
                  style={[
                    styles.toggleBtn,
                    preference === 'dark' && { backgroundColor: colors.brand },
                  ]}
                >
                  <Moon
                    size={16}
                    color={preference === 'dark' ? colors.white : colors.ink}
                  />
                  <Text
                    style={[
                      styles.toggleBtnText,
                      {
                        color:
                          preference === 'dark' ? colors.white : colors.ink,
                      },
                    ]}
                  >
                    Dark
                  </Text>
                </Pressable>
              </View>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      {/* Voice and Narration Picker Modal */}
      {readerMode === 'audiobook' && (
        <VoicePickerModal
          visible={showVoicePicker}
          bookId={bookId}
          originalSelected={originalSelected}
          onChangeSource={originalAvailable ? async original => {
            try {
              await narrationPlayerService.setOriginalNarration(bookId, original);
              setBook(current => current ? {...current, preferOriginal: original} : current);
            } catch { Alert.alert('Unable to change audio source'); }
          } : undefined}
          previewText={caption || page?.blocks.find(b => b.kind === 'paragraph')?.text}
          onSpeechChange={() => {
            if (isAudioSessionActive) stop();
            refreshSpeech();
            refreshAudioStatus();
          }}
          onVoiceChanged={prefs => {
            setBookVoice(prefs);
            refreshAudioStatus();
          }}
          onClose={() => {
            setShowVoicePicker(false);
            refreshSpeech();
            refreshAudioStatus();
          }}
        />
      )}

      {introPlan?.hasIntro && (
        <AudioIntroModal
          visible={showAudioIntroModal}
          bookTitle={book?.title ?? 'this book'}
          introPlan={introPlan}
          firstChapterTitle={chapters[0]?.title ?? 'Beginning'}
          onListenShortIntro={handleListenShortIntro}
          onSkipToStory={handleSkipIntroToStory}
          onPlayFromStart={handlePlayFromBeginning}
          onClose={() => setShowAudioIntroModal(false)}
        />
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  loadingText: { marginTop: spacing.md, fontSize: 15 },
  errorTitle: { fontSize: 20, fontWeight: '700', marginBottom: spacing.xs },
  errorText: { fontSize: 14, textAlign: 'center', maxWidth: 300 },
  topbar: {
    height: 56,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    gap: 4,
  },
  topIcon: {
    width: 38,
    height: 38,
    borderRadius: 19,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headingCopy: { flex: 1, paddingHorizontal: spacing.xs, alignItems: 'center' },
  bookTitle: { fontSize: 13, fontWeight: '700', letterSpacing: 0.1, textAlign: 'center' },
  chapterLabel: { fontSize: 11, marginTop: 1, textAlign: 'center' },
  topActions: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  listenTabsCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listenTabPill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.pill,
    padding: 3,
    gap: 2,
  },
  listenTabItem: {
    paddingHorizontal: 18,
    paddingVertical: 6,
    borderRadius: radius.pill,
    minWidth: 74,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listenTabItemActive: {
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.12,
    shadowRadius: 3,
    elevation: 2,
  },
  listenTabLabel: {
    fontSize: 13,
    fontWeight: '700',
  },
  topBarSpacer: {
    width: 38,
  },
  listenReadToolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: spacing.md,
    paddingRight: spacing.xs,
    paddingVertical: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  listenReadMeta: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: spacing.xs,
  },
  listenReadTitle: {
    fontSize: 13,
    fontWeight: '700',
    flexShrink: 1,
  },
  listenReadSaved: {
    fontSize: 12,
    marginLeft: 4,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderBottomWidth: 1,
    gap: spacing.xs,
  },
  searchIcon: { marginRight: spacing.xxs },
  searchInput: { flex: 1, height: 40, fontSize: 15 },
  searchAction: { padding: spacing.xs },
  searchCloseText: { fontSize: 14, fontWeight: '700' },
  searchSummary: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xxs,
  },
  searchSummaryText: { fontSize: 12 },
  content: { paddingHorizontal: 22, paddingTop: spacing.md },
  chapterHeader: {
    marginTop: spacing.xs,
    marginBottom: 28,
    paddingBottom: spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(150, 150, 150, 0.15)',
  },
  chapterTag: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 2,
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  chapterHeading: {
    fontSize: 23,
    lineHeight: 31,
    fontWeight: '700',
    letterSpacing: -0.2,
  },
  blockWrapper: { marginBottom: 18 },
  headingBlock: { fontWeight: '700', marginTop: spacing.lg, marginBottom: spacing.xs },
  paragraphBlock: { textAlign: 'left' },
  sentence: { borderRadius: 4, paddingVertical: 1 },
  bookmarkedSentence: { textDecorationLine: 'underline' },
  notedSentence: { borderBottomWidth: 1, borderBottomColor: '#D69A45' },
  footerContainer: { marginTop: spacing.xl, paddingBottom: spacing.xxl },
  paginationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.xs,
  },
  pageIndicator: { fontSize: 12, textAlign: 'center', flex: 1 },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  actionSheet: {
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.lg,
    gap: spacing.md,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  sheetExcerpt: { flex: 1, fontSize: 15, fontStyle: 'italic', marginRight: spacing.sm },
  closeBtn: { padding: spacing.xxs },
  noteExcerptBox: {
    padding: spacing.sm,
    borderRadius: radius.sm,
    borderWidth: 1,
    gap: spacing.xxs,
  },
  noteExcerptLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  noteExcerptContent: { fontSize: 13 },
  actionSection: { gap: spacing.xs },
  sectionHeading: { fontSize: 11, fontWeight: '800', letterSpacing: 1.2 },
  colorRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  colorCircle: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removeHighlightBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    gap: 4,
  },
  removeHighlightText: { fontSize: 12 },
  sheetActionsGrid: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  sheetActionItem: {
    flex: 1,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
  },
  sheetActionLabel: { fontSize: 12, fontWeight: '600' },
  noteModalContainer: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  noteModalCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.lg,
    gap: spacing.md,
  },
  modalTitle: { fontSize: 18, fontWeight: '700' },
  noteExcerptPreview: { fontSize: 13, fontStyle: 'italic' },
  noteInput: {
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.sm,
    fontSize: 15,
    minHeight: 100,
    textAlignVertical: 'top',
  },
  noteModalButtons: { flexDirection: 'row', gap: spacing.sm },
  modalBtnFlex: { flex: 1 },
  fullModalSafe: { flex: 1 },
  modalTopBar: {
    height: 60,
    borderBottomWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.md,
  },
  modalHeading: { fontSize: 18, fontWeight: '700' },
  tocItem: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: spacing.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: spacing.sm,
  },
  tocNumber: { fontSize: 14, fontWeight: '700', minWidth: 28 },
  tocTitle: { flex: 1, fontSize: 15 },
  appearanceCard: {
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.lg,
    gap: spacing.lg,
  },
  prefRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  prefLabel: { fontSize: 15, fontWeight: '600' },
  toggleGroup: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: '#D9D2C5',
    borderRadius: radius.sm,
    overflow: 'hidden',
  },
  toggleBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    gap: 6,
  },
  toggleBtnText: { fontSize: 14, fontWeight: '600' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  stepperBtn: {
    width: 38,
    height: 38,
    borderRadius: radius.sm,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepperValue: { fontSize: 15, fontWeight: '700', minWidth: 54, textAlign: 'center' },
  contentList: {
    paddingHorizontal: 22,
    paddingTop: spacing.md,
    width: '100%',
    maxWidth: 680,
    alignSelf: 'center',
  },
  readModePadding: { paddingBottom: 50 },
  audioModePadding: { paddingBottom: 130 },
  selectedColorCircle: { borderWidth: 2.5 },
  currentTocTitle: { fontWeight: '700' },
  regularTocTitle: { fontWeight: '400' },
  fontSection: { gap: spacing.xs },
  fontSectionLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 1.1 },
  disabledButton: { opacity: 0.4 },
  audioStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  audioBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  audioBadgeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  prepHeaderBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  prepHeaderBtnText: {
    fontSize: 12,
    fontWeight: '600',
  },
  prepBanner: {
    borderBottomWidth: 1,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  prepBannerContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  prepBannerInfo: {
    flex: 1,
  },
  prepBannerTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  prepBannerSub: {
    fontSize: 12,
    marginTop: 2,
  },
  prepCancelBtn: {
    borderWidth: 1,
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.xxs,
    borderRadius: radius.sm,
  },
  prepCancelText: {
    fontSize: 12,
    fontWeight: '600',
  },
  spokenSentence: {
    borderRadius: 3,
  },
  returnChipWrapper: {
    position: 'absolute',
    bottom: 90,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 10,
  },
  returnToNarrationChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs,
    borderRadius: radius.pill,
    elevation: 4,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
  },
  returnToNarrationText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
  },
});
