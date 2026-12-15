import React, { ComponentRef, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  Bookmark,
  BookOpen,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  FileText,
  Headphones,
  List,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react-native';
import { useNavigation, useRoute } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AppButton } from '../components/AppButton';
import { BookCover } from '../components/BookCover';
import { BookPreparationPanel } from '../components/BookPreparationPanel';
import { BookMetadataEditor } from '../components/BookMetadataEditor';
import { AudioIntroModal } from '../components/AudioIntroModal';
import { books as sampleBooks } from '../data/mockBooks';
import { useAppTheme } from '../theme/ThemeProvider';
import { radius, spacing, typography } from '../theme/tokens';
import type { RootStackParamList } from '../types/navigation';
import type { BookChapter, BookIntroPlan } from '../types/library';
import { useLibrary } from '../state/LibraryProvider';
import { annotationsService } from '../services/annotations';
import { bookLibraryService, formatBookBytes } from '../services/bookLibrary';

type RouteProps = NativeStackScreenProps<RootStackParamList, 'BookDetails'>['route'];

const FADE_OPACITIES = [
  0, 0.02, 0.05, 0.09, 0.14, 0.21, 0.29, 0.38, 0.48, 0.59, 0.7, 0.8, 0.89, 0.96, 1,
];

export function BookDetailsScreen() {
  const { colors, isDark } = useAppTheme();
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const route = useRoute<RouteProps>();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { books, loading, removeBook } = useLibrary();
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [removing, setRemoving] = useState(false);
  const [showContents, setShowContents] = useState(false);
  const [showManagement, setShowManagement] = useState(false);
  const [chapters, setChapters] = useState<BookChapter[]>([]);
  const [chapterError, setChapterError] = useState(false);
  const [savedCount, setSavedCount] = useState(0);
  const [introPlan, setIntroPlan] = useState<BookIntroPlan | null>(null);
  const [showAudioIntroModal, setShowAudioIntroModal] = useState(false);

  const importedBook = books.find(item => item.id === route.params.bookId);
  const book = importedBook ?? sampleBooks.find(item => item.id === route.params.bookId);
  const ready = !!book?.parserVersion;
  const bookId = book?.id;

  useEffect(() => {
    if (!ready || !bookId) return;
    let current = true;
    bookLibraryService.listChapters(bookId).then(items => {
      if (current) {
        setChapterError(false);
        setChapters(items);
      }
    }).catch(() => {
      if (current) setChapterError(true);
    });
    if (typeof bookLibraryService.getBookIntroPlan === 'function') {
      bookLibraryService.getBookIntroPlan(bookId).then(plan => {
        if (current) {
          setIntroPlan(plan);
        }
      }).catch(() => undefined);
    }
    return () => { current = false; };
  }, [bookId, ready, book?.parserVersion]);

  const loadSavedCount = useCallback(() => {
    if (!bookId) return () => {};
    let current = true;
    annotationsService.list({ bookId }).then(items => {
      if (current) setSavedCount(items.length);
    }).catch(() => undefined);
    return () => { current = false; };
  }, [bookId]);

  useEffect(() => {
    const cancel = loadSavedCount();
    const unsubscribe = navigation.addListener?.('focus', loadSavedCount);
    return () => {
      cancel();
      unsubscribe?.();
    };
  }, [loadSavedCount, navigation]);

  useEffect(() => () => {
    if (scrollTimerRef.current) {
      clearTimeout(scrollTimerRef.current);
    }
  }, []);

  const heroStyles = useMemo(() => {
    const hasCustomArtwork = Boolean(book?.cover.imageUri);
    const topTint = hasCustomArtwork
      ? isDark
        ? '#2B2E48'
        : '#D8DCE8'
      : book?.cover.background || '#24243D';
    return {
      wash: {
        backgroundColor: topTint,
        opacity: isDark ? 0.62 : 0.48,
      },
    };
  }, [book?.cover.background, book?.cover.imageUri, isDark]);

  if (!book) {
    return (
      <View style={[styles.root, styles.missing, { backgroundColor: colors.canvas, paddingTop: insets.top }]}>
        <Text style={[typography.sectionTitle, { color: colors.ink }]}>
          {loading ? 'Opening book…' : 'Book not found'}
        </Text>
        <AppButton label="Back to library" onPress={() => navigation.goBack()} />
      </View>
    );
  }

  const openReader = (
    mode: 'read' | 'audiobook',
    chapterId?: string,
    initialSentenceIndex?: number,
    initialPlayAction?: 'short_intro' | 'story_start' | 'beginning',
  ) => {
    if (initialPlayAction || initialSentenceIndex !== undefined) {
      navigation.navigate('Reader', {
        bookId: book.id,
        initialChapterId: chapterId,
        initialSentenceIndex,
        mode,
        initialPlayAction,
      });
    } else {
      navigation.navigate('Reader', { bookId: book.id, initialChapterId: chapterId, mode });
    }
  };

  const handleListenPress = () => {
    if (progress === 0 && introPlan?.hasIntro) {
      setShowAudioIntroModal(true);
    } else {
      openReader('audiobook');
    }
  };

  const openManagementPanel = () => {
    setShowManagement(true);
    if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = setTimeout(() => {
      scrollRef.current?.scrollToEnd({ animated: true });
    }, 80);
  };

  const confirmRemoval = () => Alert.alert(
    'Remove this book?',
    'Its private copy and saved reading position will be removed from this phone.',
    [
      { text: 'Keep book', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          setRemoving(true);
          try {
            await removeBook(book.id);
            navigation.navigate('MainTabs', { screen: 'Library' });
          } catch (error) {
            setRemoving(false);
            Alert.alert('Book not removed', error instanceof Error ? error.message : 'Please try again.');
          }
        },
      },
    ],
  );

  const progress = Math.min(100, Math.max(0, book.progress));
  const hasCoverImage = Boolean(book.cover.imageUri);
  const coverHeight = Math.round(Math.max(198, Math.min(266, height * 0.29)));
  const coverWidth = Math.round(Math.min(width - 120, coverHeight * 0.65));
  const categoryLabel =
    book.genre && book.genre !== 'Uncategorized' && book.genre !== 'Default'
      ? book.genre
      : null;

  const glassButtonStyle = {
    backgroundColor: isDark ? 'rgba(255, 255, 255, 0.12)' : 'rgba(255, 255, 255, 0.88)',
    borderColor: isDark ? 'rgba(255, 255, 255, 0.16)' : 'rgba(21, 22, 27, 0.09)',
  };

  const trackBgStyle = {
    backgroundColor: isDark ? 'rgba(255, 255, 255, 0.09)' : colors.surfaceMuted,
  };

  const dangerSurfaceStyle = {
    backgroundColor: isDark ? 'rgba(255, 147, 154, 0.11)' : 'rgba(179, 38, 40, 0.08)',
    borderColor: isDark ? 'rgba(255, 147, 154, 0.24)' : 'rgba(179, 38, 40, 0.20)',
  };

  const secondaryButtonStyle = {
    flex: 1,
    backgroundColor: colors.surfaceElevated,
    borderColor: colors.border,
  };

  const formatLabel = `${book.format?.toUpperCase() ?? 'Book'}${book.sourceSizeBytes ? ` · ${formatBookBytes(book.sourceSizeBytes)}` : ''}`;
  const progressStatusText =
    progress === 0
      ? 'Not started yet · Read or listen offline'
      : progress === 100
      ? 'Finished reading · Revisit anytime'
      : book.remaining || `${progress}% complete`;

  return (
    <View style={[styles.root, { backgroundColor: colors.canvas }]}>
      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 28 }]}
      >
        {/* Full-bleed atmospheric hero stage */}
        <View style={styles.heroStage}>
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <View style={[StyleSheet.absoluteFill, heroStyles.wash]} />
            <View style={styles.heroFadeStack}>
              {FADE_OPACITIES.map((opacity, idx) => (
                <View
                  key={idx}
                  style={[styles.heroFadeStep, { backgroundColor: colors.canvas, opacity }]}
                />
              ))}
            </View>
          </View>

          {/* Top Navigation Bar */}
          <View style={[styles.topBar, { paddingTop: insets.top + 8 }]}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              onPress={() => navigation.goBack()}
              style={({ pressed }) => [styles.topCircleBtn, glassButtonStyle, pressed && styles.pressed]}
            >
              <ChevronLeft size={22} color={colors.ink} strokeWidth={2.2} />
            </Pressable>

            {importedBook ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Book options"
                onPress={() => Alert.alert('Book options', book.title, [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Edit book details', onPress: openManagementPanel },
                  { text: 'Remove from library', style: 'destructive', onPress: confirmRemoval },
                ])}
                style={({ pressed }) => [styles.topCircleBtn, glassButtonStyle, pressed && styles.pressed]}
              >
                <Ellipsis size={21} color={colors.ink} />
              </Pressable>
            ) : (
              <View style={styles.topCirclePlaceholder} />
            )}
          </View>

          {/* Elevated Cover Showcase */}
          <View style={styles.coverStage}>
            <View style={hasCoverImage ? styles.imageCoverWrap : styles.generatedCoverWrap}>
              <BookCover
                book={book}
                width={coverWidth}
                height={coverHeight}
                cornerRadius={12}
                showCornerIcon={false}
                resizeMode={hasCoverImage ? 'contain' : 'cover'}
              />
            </View>
          </View>
        </View>

        {/* Main Content Column */}
        <View style={styles.content}>
          {/* Editorial Title, Author & Metadata Strip */}
          <View style={styles.headerBlock}>
            {categoryLabel && (
              <View style={[styles.genrePill, { backgroundColor: colors.brandSoft }]}>
                <Text style={[styles.genrePillText, { color: colors.brand }]} numberOfLines={1}>
                  {categoryLabel.toUpperCase()}
                </Text>
              </View>
            )}

            <Text style={[styles.title, { color: colors.ink }]} numberOfLines={3}>
              {book.title}
            </Text>
            <Text style={[styles.author, { color: colors.inkMuted }]} numberOfLines={2}>
              {book.author}
            </Text>

            <View style={styles.metaStrip}>
              <View style={[styles.metaChip, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <FileText size={13} color={colors.inkMuted} />
                <Text style={[styles.metaChipText, { color: colors.inkMuted }]}>{formatLabel}</Text>
              </View>

              {ready && chapters.length > 0 && (
                <View style={[styles.metaChip, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                  <List size={13} color={colors.inkMuted} />
                  <Text style={[styles.metaChipText, { color: colors.inkMuted }]}>
                    {chapters.length} {chapters.length === 1 ? 'chapter' : 'chapters'}
                  </Text>
                </View>
              )}

              {book.hasRecordedNarration && (
                <View style={[styles.metaChip, { backgroundColor: colors.brandSoft, borderColor: colors.brandSoft }]}>
                  <Headphones size={13} color={colors.brand} />
                  <Text style={[styles.metaChipText, { color: colors.brand }]}>Original narration</Text>
                </View>
              )}
            </View>
          </View>

          {/* Primary Actions & Reading Progress */}
          {ready && (
            <>
              <View style={styles.actionsRow}>
                <AppButton
                  label="Read"
                  icon={BookOpen}
                  onPress={() => openReader('read')}
                  style={styles.flex}
                />
                <AppButton
                  label="Listen"
                  icon={Headphones}
                  variant="secondary"
                  onPress={handleListenPress}
                  style={secondaryButtonStyle}
                />
              </View>

              {introPlan?.hasIntro && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Audio intro and story skip options"
                  onPress={() => setShowAudioIntroModal(true)}
                  style={({ pressed }) => [
                    styles.introQuickBar,
                    { backgroundColor: colors.surface, borderColor: colors.border },
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={[styles.introQuickIcon, { backgroundColor: colors.listenSoft }]}>
                    {introPlan.hasWrittenIntro ? (
                      <Sparkles size={16} color={colors.listen} />
                    ) : (
                      <SkipForward size={16} color={colors.listen} />
                    )}
                  </View>
                  <View style={styles.flex}>
                    <Text style={[styles.introQuickTitle, { color: colors.ink }]} numberOfLines={1}>
                      {introPlan.hasWrittenIntro
                        ? 'Listen short intro or skip to story'
                        : 'Skip intro & start with story'}
                    </Text>
                    <Text style={[styles.introQuickSub, { color: colors.inkMuted }]} numberOfLines={1}>
                      {introPlan.hasWrittenIntro
                        ? `~${Math.max(15, Math.round(introPlan.estimatedDurationSec / 5) * 5)}s summary · Story starts at ${introPlan.storyStartChapterTitle}`
                        : `Jump directly to ${introPlan.storyStartChapterTitle}`}
                    </Text>
                  </View>
                  <ChevronRight size={17} color={colors.listen} />
                </Pressable>
              )}

              <View style={[styles.card, styles.progressCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
                <View style={styles.progressHeader}>
                  <View style={styles.progressTitleWrap}>
                    <View
                      style={[
                        styles.statusDot,
                        {
                          backgroundColor:
                            progress === 100
                              ? colors.success
                              : progress > 0
                              ? colors.listen
                              : colors.inkMuted,
                        },
                      ]}
                    />
                    <Text style={[typography.label, { color: colors.ink }]}>
                      {progress === 100 ? 'Completed' : 'Reading progress'}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.percentPill,
                      { backgroundColor: progress > 0 ? colors.brandSoft : colors.surfaceMuted },
                    ]}
                  >
                    <Text style={[styles.percentText, { color: progress > 0 ? colors.brand : colors.inkMuted }]}>
                      {progress}%
                    </Text>
                  </View>
                </View>

                <View style={[styles.track, trackBgStyle]}>
                  <View style={[styles.fill, { width: `${progress}%`, backgroundColor: colors.listen }]} />
                </View>

                <View style={styles.progressFooter}>
                  <Text style={[typography.small, styles.flex, { color: colors.inkMuted }]} numberOfLines={1}>
                    {progressStatusText}
                  </Text>
                  {savedCount > 0 && (
                    <View style={styles.savedInlineBadge}>
                      <Bookmark size={12} color={colors.brand} />
                      <Text style={[styles.savedInlineText, { color: colors.brand }]}>
                        {savedCount} saved
                      </Text>
                    </View>
                  )}
                </View>
              </View>
            </>
          )}

          {importedBook && !ready && <BookPreparationPanel book={importedBook} />}

          {/* Table of Contents Card */}
          {ready && (
            <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Contents"
                accessibilityState={{ expanded: showContents }}
                onPress={() => setShowContents(!showContents)}
                style={({ pressed }) => [styles.accordionHeader, pressed && styles.pressed]}
              >
                <View style={[styles.iconTile, { backgroundColor: colors.brandSoft }]}>
                  <List size={19} color={colors.brand} />
                </View>
                <View style={styles.flex}>
                  <Text style={[typography.title, { color: colors.ink }]}>Contents</Text>
                  <Text style={[typography.small, { color: colors.inkMuted }]}>
                    {chapters.length > 0
                      ? `${chapters.length} ${chapters.length === 1 ? 'chapter' : 'chapters'} · Tap to browse`
                      : chapterError
                      ? 'Chapters unavailable'
                      : 'Loading chapters…'}
                  </Text>
                </View>
                <View style={[styles.chevronTile, { backgroundColor: colors.surfaceMuted }]}>
                  {showContents ? (
                    <ChevronDown size={18} color={colors.ink} />
                  ) : (
                    <ChevronRight size={18} color={colors.inkMuted} />
                  )}
                </View>
              </Pressable>

              {showContents && (
                <View style={[styles.accordionBody, { borderTopColor: colors.border }]}>
                  {chapters.length === 0 ? (
                    <Text style={[typography.small, styles.emptyChaptersText, { color: colors.inkMuted }]}>
                      {chapterError ? 'Chapters could not be loaded.' : 'Loading chapters…'}
                    </Text>
                  ) : (
                    chapters.map((chapter, index) => (
                      <React.Fragment key={chapter.id}>
                        {index > 0 && <View style={[styles.chapterDivider, { backgroundColor: colors.border }]} />}
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => openReader('read', chapter.id)}
                          style={({ pressed }) => [styles.chapterRow, pressed && styles.pressed]}
                        >
                          <View style={[styles.chapterIndexBadge, { backgroundColor: colors.surfaceMuted }]}>
                            <Text style={[styles.chapterIndexText, { color: colors.inkMuted }]}>
                              {index + 1}
                            </Text>
                          </View>
                          <Text style={[styles.chapterTitle, styles.flex, { color: colors.ink }]} numberOfLines={2}>
                            {chapter.title}
                          </Text>
                          <ChevronRight size={17} color={colors.inkMuted} />
                        </Pressable>
                      </React.Fragment>
                    ))
                  )}
                </View>
              )}
            </View>
          )}

          {/* Book Details Summary Card */}
          <View style={[styles.card, styles.infoCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <Text style={[styles.sectionEyebrow, { color: colors.inkMuted }]}>BOOK DETAILS</Text>
            <View style={styles.infoGrid}>
              <View style={[styles.infoTile, { backgroundColor: colors.canvas, borderColor: colors.border }]}>
                <Text style={[styles.infoLabel, { color: colors.inkMuted }]}>FORMAT</Text>
                <Text style={[styles.infoValue, { color: colors.ink }]} numberOfLines={1}>
                  {formatLabel}
                </Text>
              </View>

              <View style={[styles.infoTile, { backgroundColor: colors.canvas, borderColor: colors.border }]}>
                <Text style={[styles.infoLabel, { color: colors.inkMuted }]}>CATEGORY</Text>
                <Text style={[styles.infoValue, { color: colors.ink }]} numberOfLines={1}>
                  {book.genre && book.genre !== 'Uncategorized' ? book.genre : 'Default'}
                </Text>
              </View>

              <View style={[styles.infoTile, { backgroundColor: colors.canvas, borderColor: colors.border }]}>
                <View style={styles.infoLabelRow}>
                  <Sparkles size={11} color={colors.brand} />
                  <Text style={[styles.infoLabel, { color: colors.inkMuted }]}>NARRATION</Text>
                </View>
                <Text style={[styles.infoValue, { color: colors.ink }]} numberOfLines={1}>
                  {book.hasRecordedNarration ? 'Original audio' : 'Kokoro AI voice'}
                </Text>
              </View>

              <View style={[styles.infoTile, { backgroundColor: colors.canvas, borderColor: colors.border }]}>
                <Text style={[styles.infoLabel, { color: colors.inkMuted }]}>SAVED</Text>
                <Text style={[styles.infoValue, { color: colors.ink }]} numberOfLines={1}>
                  {savedCount} {savedCount === 1 ? 'passage' : 'passages'}
                </Text>
              </View>
            </View>
          </View>

          {/* Manage Book Card */}
          {importedBook && (
            <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: showManagement }}
                onPress={() => setShowManagement(!showManagement)}
                style={({ pressed }) => [styles.accordionHeader, pressed && styles.pressed]}
              >
                <View style={[styles.iconTile, { backgroundColor: colors.surfaceMuted }]}>
                  <SlidersHorizontal size={18} color={colors.ink} />
                </View>
                <View style={styles.flex}>
                  <Text style={[typography.title, { color: colors.ink }]}>Manage book</Text>
                  <Text style={[typography.small, { color: colors.inkMuted }]}>
                    Edit title, category, cover or remove
                  </Text>
                </View>
                <View style={[styles.chevronTile, { backgroundColor: colors.surfaceMuted }]}>
                  {showManagement ? (
                    <ChevronDown size={18} color={colors.ink} />
                  ) : (
                    <ChevronRight size={18} color={colors.inkMuted} />
                  )}
                </View>
              </Pressable>

              {showManagement && (
                <View style={[styles.managementBody, { borderTopColor: colors.border }]}>
                  <BookMetadataEditor book={importedBook} />
                  {ready && <BookPreparationPanel book={importedBook} />}
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Remove from library"
                    disabled={removing}
                    onPress={confirmRemoval}
                    style={({ pressed }) => [
                      styles.removeButton,
                      dangerSurfaceStyle,
                      pressed && styles.pressed,
                      removing && styles.disabledBtn,
                    ]}
                  >
                    {removing ? (
                      <ActivityIndicator size="small" color={colors.danger} />
                    ) : (
                      <Trash2 size={17} color={colors.danger} />
                    )}
                    <Text style={[styles.removeButtonText, { color: colors.danger }]}>
                      Remove from library
                    </Text>
                  </Pressable>
                </View>
              )}
            </View>
          )}
        </View>
      </ScrollView>

      {introPlan?.hasIntro && (
        <AudioIntroModal
          visible={showAudioIntroModal}
          bookTitle={book.title}
          introPlan={introPlan}
          firstChapterTitle={chapters[0]?.title ?? 'Beginning'}
          onListenShortIntro={() => {
            setShowAudioIntroModal(false);
            openReader(
              'audiobook',
              introPlan.storyStartChapterId,
              introPlan.storyStartSentenceIndex,
              'short_intro',
            );
          }}
          onSkipToStory={() => {
            setShowAudioIntroModal(false);
            openReader(
              'audiobook',
              introPlan.storyStartChapterId,
              introPlan.storyStartSentenceIndex,
              'story_start',
            );
          }}
          onPlayFromStart={() => {
            setShowAudioIntroModal(false);
            openReader('audiobook', chapters[0]?.id, 0, 'beginning');
          }}
          onClose={() => setShowAudioIntroModal(false)}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  scrollContent: { flexGrow: 1 },
  missing: { justifyContent: 'center', alignItems: 'center', gap: 14, padding: 24 },
  pressed: { opacity: 0.78 },
  disabledBtn: { opacity: 0.5 },
  flex: { flex: 1 },

  heroStage: {
    position: 'relative',
    overflow: 'hidden',
    paddingBottom: 14,
  },
  heroFadeStack: {
    position: 'absolute',
    top: 48,
    left: 0,
    right: 0,
    bottom: 0,
  },
  heroFadeStep: {
    flex: 1,
  },

  topBar: {
    paddingHorizontal: 18,
    paddingBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 2,
  },
  topCircleBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  topCirclePlaceholder: {
    width: 42,
    height: 42,
  },

  coverStage: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 4,
    paddingBottom: 8,
  },
  imageCoverWrap: {
    borderRadius: 12,
    overflow: 'hidden',
  },
  generatedCoverWrap: {
    borderRadius: 12,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.34,
    shadowRadius: 22,
    elevation: 14,
  },

  content: {
    paddingHorizontal: 20,
    gap: 14,
    width: '100%',
    maxWidth: 724,
    alignSelf: 'center',
  },
  headerBlock: {
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  genrePill: {
    paddingHorizontal: 11,
    paddingVertical: 4,
    borderRadius: radius.pill,
    marginBottom: 8,
  },
  genrePillText: {
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  title: {
    fontSize: 22,
    lineHeight: 28,
    fontWeight: '800',
    letterSpacing: -0.45,
    textAlign: 'center',
  },
  author: {
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '500',
    textAlign: 'center',
    marginTop: 4,
  },
  metaStrip: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'center',
    gap: 8,
    marginTop: 12,
  },
  metaChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  metaChipText: {
    fontSize: 12,
    fontWeight: '600',
  },

  actionsRow: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 4,
  },
  introQuickBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 11,
    paddingHorizontal: 13,
    paddingVertical: 11,
    borderRadius: radius.lg,
    borderWidth: 1,
  },
  introQuickIcon: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  introQuickTitle: {
    fontSize: 13.5,
    fontWeight: '700',
  },
  introQuickSub: {
    fontSize: 12,
    marginTop: 1,
  },

  card: {
    borderRadius: radius.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },

  progressCard: {
    padding: 16,
    gap: 10,
  },
  progressHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  progressTitleWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statusDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
  },
  percentPill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: radius.pill,
  },
  percentText: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  track: {
    height: 7,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  fill: {
    height: '100%',
    borderRadius: radius.pill,
  },
  progressFooter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
  },
  savedInlineBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  savedInlineText: {
    fontSize: 12,
    fontWeight: '700',
  },

  accordionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    minHeight: 64,
  },
  iconTile: {
    width: 38,
    height: 38,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chevronTile: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  accordionBody: {
    borderTopWidth: 1,
  },
  emptyChaptersText: {
    padding: 16,
  },
  chapterDivider: {
    height: 1,
    marginLeft: 56,
  },
  chapterRow: {
    minHeight: 52,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  chapterIndexBadge: {
    width: 30,
    height: 30,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chapterIndexText: {
    fontSize: 12,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  chapterTitle: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '600',
  },

  infoCard: {
    padding: 16,
    gap: 12,
  },
  sectionEyebrow: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  infoGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  infoTile: {
    flexBasis: '47%',
    flexGrow: 1,
    borderRadius: radius.md,
    borderWidth: 1,
    padding: 12,
    gap: 4,
  },
  infoLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  infoLabel: {
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.7,
  },
  infoValue: {
    fontSize: 14,
    fontWeight: '600',
  },

  managementBody: {
    borderTopWidth: 1,
    padding: 16,
    gap: spacing.md,
  },
  removeButton: {
    minHeight: 48,
    borderRadius: radius.pill,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: spacing.md,
  },
  removeButtonText: {
    ...typography.label,
  },
});
