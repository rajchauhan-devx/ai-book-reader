import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Image,
  PanResponder,
  ScrollView,
  Pressable,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import {
  AlertCircle,
  Bookmark,
  Gauge,
  List,
  Moon,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Sparkles,
  Volume2,
} from 'lucide-react-native';
import { BookCover } from './BookCover';
import {
  formatDurationMs,
  formatSleepTimerLabel,
  formatSpeedLabel,
  SkipSecondsIcon,
  SleepTimerModal,
  SpeedSelectorModal,
} from './PlayerOptionModals';
import type { PlayerState, SleepTimerPreset } from '../services/narrationPlayer';
import {
  DEFAULT_VOICES,
  narrationPipelineService,
  type ChapterPreparationProgress,
  type VoiceProfile,
} from '../services/narrationPipeline';
import { useAppTheme } from '../theme/ThemeProvider';
import { radius, spacing } from '../theme/tokens';
import type { Book, BookIntroPlan } from '../types/library';

export interface ListenPlayerViewProps {
  caption?: string;
  onlineVoice?: string;
  book: Book | null;
  chapterTitle: string;
  activeSentenceIndex: number;
  totalSentences: number;
  positionMs: number;
  durationMs: number;
  isCurrentBookPlaying: boolean;
  isPlaying: boolean;
  isBuffering: boolean;
  playerState: PlayerState;
  isBookmarked: boolean;
  chapterPrepProgress?: ChapterPreparationProgress | null;
  hasPrevChapter: boolean;
  hasNextChapter: boolean;
  introPlan?: BookIntroPlan | null;
  isAtIntroSection?: boolean;
  onPlayPause: () => void | Promise<void>;
  onSkipBack10s: () => void | Promise<void>;
  onSkipForward10s: () => void | Promise<void>;
  onPrevChapter: () => void | Promise<void>;
  onNextChapter: () => void | Promise<void>;
  onSeekMs: (positionMs: number) => void | Promise<void>;
  onToggleBookmark: () => void;
  onOpenVoicePicker: () => void;
  onOpenChapters: () => void;
  onSetSpeed: (speed: number) => Promise<boolean>;
  onSetSleepTimer: (preset: SleepTimerPreset) => Promise<boolean>;
  onCancelChapterPrep?: () => void;
  onListenShortIntro?: () => void | Promise<void>;
  onSkipIntroToStory?: () => void | Promise<void>;
  onOpenIntroOptions?: () => void;
}

export function ListenPlayerView({
  book,
  caption,
  onlineVoice,
  chapterTitle,
  activeSentenceIndex,
  totalSentences,
  positionMs,
  durationMs,
  isCurrentBookPlaying,
  isPlaying,
  isBuffering,
  playerState,
  isBookmarked,
  chapterPrepProgress,
  hasPrevChapter,
  hasNextChapter,
  introPlan,
  isAtIntroSection,
  onPlayPause,
  onSkipBack10s,
  onSkipForward10s,
  onPrevChapter,
  onNextChapter,
  onSeekMs,
  onToggleBookmark,
  onOpenVoicePicker,
  onOpenChapters,
  onSetSpeed,
  onSetSleepTimer,
  onCancelChapterPrep,
  onListenShortIntro,
  onSkipIntroToStory,
  onOpenIntroOptions,
}: ListenPlayerViewProps) {
  const { colors, isDark, accessibility } = useAppTheme();
  const scale = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    const motion = Animated.timing(scale, {toValue: isPlaying && isCurrentBookPlaying ? 1.035 : 1,
      duration: accessibility?.reduceMotion ? 0 : 380, useNativeDriver: true});
    motion.start();
    return () => motion.stop();
  }, [isPlaying, isCurrentBookPlaying, scale, accessibility?.reduceMotion]);
  const { width, height } = useWindowDimensions();
  const compact = width < 395;
  const short = height < 720;

  const [showSpeedModal, setShowSpeedModal] = useState(false);
  const [showSleepModal, setShowSleepModal] = useState(false);
  const [voices, setVoices] = useState<VoiceProfile[]>(DEFAULT_VOICES);

  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubMs, setScrubMs] = useState(0);
  const trackWidthRef = useRef(0);
  const grantXRef = useRef(0);
  const durationRef = useRef(durationMs);
  durationRef.current = durationMs;
  const onSeekMsRef = useRef(onSeekMs);
  onSeekMsRef.current = onSeekMs;
  const scrubMsRef = useRef(0);

  useEffect(() => {
    let mounted = true;
    narrationPipelineService
      .getCuratedVoices()
      .then(catalog => {
        if (mounted && catalog.voices.length > 0) {
          setVoices(catalog.voices);
        }
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
    };
  }, [playerState.voiceId]);

  const activeVoiceLabel = onlineVoice?.split('-').pop()?.replace('Neural', '') ||
    (voices
      .find(v => v.id === (playerState.voiceId || 'af_heart'))
      ?.name.split(' ')[0] ?? 'Voice');

  const isCurrentBuffering = isCurrentBookPlaying && isBuffering;
  const currentErrorMessage = isCurrentBookPlaying ? playerState.errorMessage : null;

  const displaySentenceIndex = isCurrentBookPlaying
    ? playerState.sentenceIndex
    : activeSentenceIndex;

  const displayTotalSentences = Math.max(
    1,
    isCurrentBookPlaying
      ? playerState.totalSentences || totalSentences
      : totalSentences,
  );

  const safeDurationMs = Math.max(0, durationMs);
  const clampedPositionMs =
    safeDurationMs > 0
      ? Math.min(safeDurationMs, Math.max(0, positionMs))
      : Math.max(0, positionMs);

  const displayPositionMs = isScrubbing ? scrubMs : clampedPositionMs;
  const remainingLabel = safeDurationMs > 0
    ? formatDurationMs(Math.max(0, safeDurationMs - displayPositionMs) / Math.max(0.75, playerState.speed || 1)) + ' left'
    : '';
  const progressRatio =
    safeDurationMs > 0
      ? Math.min(1, Math.max(0, displayPositionMs / safeDurationMs))
      : displayTotalSentences > 1
      ? Math.min(1, Math.max(0, displaySentenceIndex / (displayTotalSentences - 1)))
      : 0;

  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => durationRef.current > 0,
        onMoveShouldSetPanResponder: () => durationRef.current > 0,
        onPanResponderGrant: evt => {
          const trackW = trackWidthRef.current;
          const dur = durationRef.current;
          if (trackW <= 0 || dur <= 0) return;
          const locX = Math.min(trackW, Math.max(0, evt.nativeEvent.locationX));
          grantXRef.current = locX;
          const nextMs = Math.round((locX / trackW) * dur);
          scrubMsRef.current = nextMs;
          setIsScrubbing(true);
          setScrubMs(nextMs);
        },
        onPanResponderMove: (_evt, gestureState) => {
          const trackW = trackWidthRef.current;
          const dur = durationRef.current;
          if (trackW <= 0 || dur <= 0) return;
          const currentX = Math.min(
            trackW,
            Math.max(0, grantXRef.current + gestureState.dx),
          );
          const nextMs = Math.round((currentX / trackW) * dur);
          scrubMsRef.current = nextMs;
          setScrubMs(nextMs);
        },
        onPanResponderRelease: () => {
          const target = scrubMsRef.current;
          setIsScrubbing(false);
          if (durationRef.current > 0) {
            onSeekMsRef.current(target);
          }
        },
        onPanResponderTerminate: () => {
          setIsScrubbing(false);
        },
      }),
    [],
  );

  const sleepLabel = formatSleepTimerLabel(playerState);
  const speedLabel = formatSpeedLabel(playerState?.speed ?? 1.0);

  // Responsive YouTube Music-style artwork dimensions lifted comfortably above controls
  const availableH = Math.max(460, height - 150);
  const coverHeight = short
    ? Math.round(Math.max(95, (height - 500) * 0.75))
    : Math.round(Math.min(Math.max(120, availableH * (caption ? 0.285 : 0.34)), 276));
  const coverWidth = Math.round(Math.min(width - 80, coverHeight * 0.74, 224));

  const themePurple = '#24243D';
  const themePurpleSoft = '#3A3A54';
  const playerBg = isDark ? '#171829' : colors.canvas;
  const primaryBtnBg = colors.action;
  const primaryBtnIcon = colors.onAction;
  const trackBg = isDark ? 'rgba(200, 205, 222, 0.24)' : 'rgba(36, 36, 61, 0.18)';
  const trackFill = isDark ? colors.action : themePurple;
  const chipBg = isDark ? '#282946' : '#E7E7F1';

  const ambientPrimaryStyle = useMemo(
    () => ({
      backgroundColor: isDark ? themePurple : book?.cover.background ?? themePurple,
      opacity: isDark ? 0.85 : 0.14,
    }),
    [book?.cover.background, isDark],
  );

  const ambientAccentStyle = useMemo(
    () => ({
      backgroundColor: isDark ? themePurpleSoft : themePurple,
      opacity: isDark ? 0.55 : 0.08,
    }),
    [isDark],
  );

  const artworkBackdropStyle = useMemo(
    () => ({
      backgroundColor: isDark ? 'rgba(36, 36, 61, 0.75)' : 'rgba(36, 36, 61, 0.09)',
      borderColor: isDark ? 'rgba(222, 248, 93, 0.16)' : 'rgba(36, 36, 61, 0.12)',
    }),
    [isDark],
  );

  const modelStatusDotStyle = useMemo(
    () => ({
      backgroundColor: playerState.isModelLoaded ? '#10B981' : '#9CA3AF',
    }),
    [playerState.isModelLoaded],
  );

  return (
    <ScrollView style={{flex: 1, backgroundColor: playerBg}} showsVerticalScrollIndicator={false}
      contentContainerStyle={[styles.container, compact && {paddingHorizontal: 14}, short && {paddingBottom: 10}]}>
      {/* Deep purple + book cover ambient wash */}
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.ambientWrap]}>
        {!!book?.cover.imageUri && <Image source={{uri: book.cover.imageUri}} blurRadius={35}
          resizeMode="cover" style={[StyleSheet.absoluteFill, {width: '100%', height: '100%', opacity: isDark ? 0.26 : 0.14}]} />}
        <View style={[styles.ambientGlowPrimary, ambientPrimaryStyle]} />
        <View style={[styles.ambientGlowAccent, ambientAccentStyle]} />
      </View>

      {/* Conditional status banner (error / buffering / chapter prep) */}
      <View style={styles.statusArea}>
        {currentErrorMessage ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Narration Error: ${currentErrorMessage}. Tap to configure settings.`}
            onPress={onOpenVoicePicker}
            style={styles.errorPill}
          >
            <AlertCircle size={15} color="#DC2626" />
            <Text style={styles.errorPillText} numberOfLines={1}>
              {currentErrorMessage}
            </Text>
            <Text style={styles.errorFixText}>Fix →</Text>
          </Pressable>
        ) : isCurrentBuffering ? (
          <View style={[styles.bufferingPill, { backgroundColor: chipBg }]}>
            <ActivityIndicator size="small" color={colors.listen} />
            <Text style={[styles.bufferingText, { color: colors.ink }]}>
              {playerState.pagePreparationTotal && playerState.pagePreparationTotal > 0
                ? `Preparing narration (${playerState.pagePreparationReady || 0}/${playerState.pagePreparationTotal})…`
                : 'Preparing narration…'}
            </Text>
          </View>
        ) : chapterPrepProgress &&
          chapterPrepProgress.state !== 'idle' &&
          chapterPrepProgress.state !== 'ready' ? (
          <View style={[styles.bufferingPill, { backgroundColor: chipBg }]}>
            <Text style={[styles.bufferingText, { color: colors.ink }]} numberOfLines={1}>
              {chapterPrepProgress.state === 'failed'
                ? 'Chapter preparation stopped'
                : `Preparing chapter (${chapterPrepProgress.readySegments}/${chapterPrepProgress.totalSegments})`}
            </Text>
            {(chapterPrepProgress.state === 'generating' ||
              chapterPrepProgress.state === 'preparing') &&
            onCancelChapterPrep ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Cancel chapter audio preparation"
                onPress={onCancelChapterPrep}
              >
                <Text style={[styles.cancelPrepText, { color: colors.danger }]}>
                  Cancel
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {isCurrentBookPlaying && playerState.isShortIntro ? (
          <View style={[styles.introStatusBanner, { backgroundColor: chipBg }]}>
            <Sparkles size={14} color={colors.listen} />
            <Text style={[styles.introStatusText, { color: colors.ink }]} numberOfLines={1}>
              Short Intro · Next: {introPlan?.storyStartChapterTitle ?? 'Story'}
            </Text>
            {onSkipIntroToStory ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Skip short intro and start story"
                onPress={onSkipIntroToStory}
                style={[styles.introActionChip, { backgroundColor: colors.action }]}
              >
                <Text style={[styles.introActionChipText, { color: colors.onAction }]}>
                  Skip to story →
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : introPlan?.hasIntro && (isAtIntroSection || displaySentenceIndex === 0) ? (
          <View style={styles.introChoiceRow}>
            {introPlan.hasWrittenIntro && onListenShortIntro ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Listen intro in short"
                onPress={onListenShortIntro}
                style={[styles.introChoiceChip, { backgroundColor: chipBg }]}
              >
                <Sparkles size={13} color={colors.listen} />
                <Text style={[styles.introChoiceText, { color: colors.ink }]}>
                  Short intro
                </Text>
              </Pressable>
            ) : null}
            {onSkipIntroToStory ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Skip intro to story"
                onPress={onSkipIntroToStory}
                style={[styles.introChoiceChip, { backgroundColor: chipBg }]}
              >
                <SkipForward size={13} color={colors.ink} />
                <Text style={[styles.introChoiceText, { color: colors.ink }]} numberOfLines={1}>
                  Skip to {introPlan.storyStartChapterTitle}
                </Text>
              </Pressable>
            ) : null}
            {onOpenIntroOptions ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Intro options"
                onPress={onOpenIntroOptions}
                style={[styles.introChoiceChip, { backgroundColor: chipBg }]}
              >
                <Text style={[styles.introChoiceText, { color: colors.inkMuted }]}>
                  Options
                </Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}
      </View>

      <View style={styles.topSpacer} />

      {/* Hero Artwork */}
      <View style={styles.artworkStage}>
        <View style={[styles.artworkHalo, artworkBackdropStyle]}>
          <Animated.View style={[styles.artworkShadow, {transform: [{scale}]}]}>
            {book ? (
              <BookCover
                book={book}
                width={coverWidth}
                height={coverHeight}
                cornerRadius={18}
                showCornerIcon={false}
                resizeMode="contain"
              />
            ) : (
              <View
                style={[
                  styles.fallbackCover,
                  {
                    width: coverWidth,
                    height: coverHeight,
                    backgroundColor: themePurple,
                  },
                ]}
              />
            )}
          </Animated.View>
        </View>
      </View>
      {!!caption && <Text accessibilityLabel={'Current sentence. ' + caption}
        numberOfLines={height < 710 ? 2 : 3}
        style={{color: colors.ink, textAlign: 'center', marginHorizontal: 24, marginTop: 14, fontSize: 16, lineHeight: 22, fontFamily: 'serif'}}>
        {caption}
      </Text>}
      <View style={styles.midSpacer} />

      {/* Player Controls Deck */}
      <View style={[styles.controlsDeck, short && {gap: 6}]}>
        {/* Title, Author & Bookmark Row */}
        <View style={styles.titleRow}>
          <View style={styles.titleCopy}>
            <Text style={[styles.chapterTitle, { color: colors.ink }]} numberOfLines={2}>
              {chapterTitle || book?.title || 'Book Narration'}
            </Text>
            <Text
              style={[styles.bookSubtitle, { color: colors.inkMuted }]}
              numberOfLines={1}
            >
              {book ? `${book.title}${book.author ? ` · ${book.author}` : ''}` : 'AI Narration'}
            </Text>
          </View>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              isBookmarked ? 'Remove bookmark' : 'Bookmark this sentence'
            }
            onPress={onToggleBookmark}
            style={[
              styles.bookmarkBtn,
              {
                backgroundColor: isBookmarked ? colors.action : chipBg,
              },
            ]}
          >
            <Bookmark
              size={20}
              color={isBookmarked ? colors.onAction : colors.ink}
              fill={isBookmarked ? colors.onAction : 'transparent'}
            />
          </Pressable>
        </View>

        {/* Interactive Chapter Scrubber */}
        <View style={styles.scrubberSection}>
          <View
            accessibilityRole="adjustable"
            accessibilityLabel={`Playback position ${formatDurationMs(displayPositionMs)}${remainingLabel ? ', ' + remainingLabel : ''}`}
            pointerEvents="box-only"
            onLayout={e => {
              trackWidthRef.current = e.nativeEvent.layout.width;
            }}
            {...panResponder.panHandlers}
            style={styles.scrubberHitArea}
          >
            <View
              style={[
                styles.scrubberTrack,
                isScrubbing ? styles.scrubberTrackActive : styles.scrubberTrackIdle,
                { backgroundColor: trackBg },
              ]}
            >
              <View
                style={[
                  styles.scrubberFill,
                  {
                    backgroundColor: trackFill,
                    width: `${Math.round(progressRatio * 1000) / 10}%`,
                  },
                ]}
              />
            </View>
            <View
              style={[
                styles.scrubberThumb,
                {
                  backgroundColor: trackFill,
                  left: `${Math.round(progressRatio * 1000) / 10}%`,
                  transform: [
                    { translateX: isScrubbing ? -9 : -6.5 },
                    { scale: isScrubbing ? 1.25 : 1 },
                  ],
                },
              ]}
            />
          </View>

          <View style={styles.timestampsRow}>
            <Text style={[styles.timeText, { color: colors.inkMuted }]}>
              {formatDurationMs(displayPositionMs)}
            </Text>
            <Text style={[styles.sentenceMetaText, { color: colors.inkMuted }]}>
              {`Sentence ${displaySentenceIndex + 1} of ${displayTotalSentences}`}
            </Text>
            <Text style={[styles.timeText, { color: colors.inkMuted }]}>
              {remainingLabel || '—'}
            </Text>
          </View>
        </View>

        {/* Main 5-Button Transport Row */}
        <View style={styles.transportRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Previous chapter"
            disabled={!hasPrevChapter}
            onPress={onPrevChapter}
            style={[styles.transportSideBtn, !hasPrevChapter && styles.disabledBtn]}
          >
            <SkipBack size={26} color={colors.ink} fill={colors.ink} />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Skip backward 10 seconds"
            onPress={onSkipBack10s}
            style={styles.transportSkipBtn}
          >
            <SkipSecondsIcon direction="back" seconds={10} size={30} color={colors.ink} />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={
              isPlaying && isCurrentBookPlaying ? 'Pause narration' : 'Play narration'
            }
            onPress={onPlayPause}
            style={[
              styles.playPauseCircle,
              { backgroundColor: primaryBtnBg },
            ]}
          >
            {isCurrentBuffering ? (
              <ActivityIndicator size="small" color={primaryBtnIcon} />
            ) : isPlaying && isCurrentBookPlaying ? (
              <Pause size={30} color={primaryBtnIcon} fill={primaryBtnIcon} />
            ) : (
              <Play
                size={30}
                color={primaryBtnIcon}
                fill={primaryBtnIcon}
                style={styles.playIconNudge}
              />
            )}
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Skip forward 10 seconds"
            onPress={onSkipForward10s}
            style={styles.transportSkipBtn}
          >
            <SkipSecondsIcon direction="forward" seconds={10} size={30} color={colors.ink} />
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Next chapter"
            disabled={!hasNextChapter}
            onPress={onNextChapter}
            style={[styles.transportSideBtn, !hasNextChapter && styles.disabledBtn]}
          >
            <SkipForward size={26} color={colors.ink} fill={colors.ink} />
          </Pressable>
        </View>

        {/* Bottom Utility Row */}
        <View style={[styles.utilityRow, compact && {justifyContent: 'space-evenly'}]}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Playback speed ${playerState?.speed ?? 1.0}x. Tap to change.`}
            onPress={() => setShowSpeedModal(true)}
            style={[styles.utilityPill, { backgroundColor: chipBg }]}
          >
            <Gauge size={15} color={colors.ink} />
            <Text style={[styles.utilityText, { color: colors.ink }]}>
              {speedLabel}
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Voice settings: ${activeVoiceLabel}`}
            onPress={onOpenVoicePicker}
            style={[styles.utilityPill, { backgroundColor: chipBg }]}
          >
            <Volume2 size={15} color={colors.ink} />
            <Text style={[styles.utilityText, { color: colors.ink }]} numberOfLines={1}>
              {activeVoiceLabel}
            </Text>
            {!compact && <View style={[styles.statusDot, modelStatusDotStyle]} />}
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Sleep timer settings"
            onPress={() => setShowSleepModal(true)}
            style={[
              styles.utilityPill,
              {
                backgroundColor: playerState.isSleepTimerActive
                  ? colors.action
                  : chipBg,
              },
            ]}
          >
            <Moon
              size={15}
              color={playerState.isSleepTimerActive ? colors.onAction : colors.ink}
            />
            {(!compact || sleepLabel) && <Text numberOfLines={1}
              style={[styles.utilityText, {color: playerState.isSleepTimerActive ? colors.onAction : colors.ink}]}>
              {sleepLabel ?? 'Sleep'}
            </Text>}
          </Pressable>

          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Chapters"
            onPress={onOpenChapters}
            style={[styles.utilityPill, { backgroundColor: chipBg }]}
          >
            <List size={15} color={colors.ink} />
            {!compact && <Text style={[styles.utilityText, { color: colors.ink }]}>Chapters</Text>}
          </Pressable>
        </View>
      </View>

      <View style={styles.bottomLift} />

      <SpeedSelectorModal
        visible={showSpeedModal}
        currentSpeed={playerState.speed}
        onSelectSpeed={onSetSpeed}
        onClose={() => setShowSpeedModal(false)}
      />

      <SleepTimerModal
        visible={showSleepModal}
        playerState={playerState}
        onSelectPreset={onSetSleepTimer}
        onClose={() => setShowSleepModal(false)}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flexGrow: 1,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
    paddingBottom: spacing.lg,
    overflow: 'hidden',
  },
  ambientWrap: {
    overflow: 'hidden',
  },
  ambientGlowPrimary: {
    position: 'absolute',
    top: -120,
    left: -70,
    right: -70,
    height: 460,
    borderRadius: 240,
  },
  ambientGlowAccent: {
    position: 'absolute',
    top: 30,
    right: -90,
    width: 300,
    height: 300,
    borderRadius: 150,
  },
  statusArea: {
    minHeight: 24,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  introStatusBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: radius.pill,
    paddingLeft: 12,
    paddingRight: 6,
    paddingVertical: 4,
    maxWidth: '100%',
  },
  introStatusText: {
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 1,
  },
  introActionChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  introActionChipText: {
    fontSize: 11.5,
    fontWeight: '700',
  },
  introChoiceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    flexWrap: 'wrap',
    gap: 6,
  },
  introChoiceChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 5,
    maxWidth: 180,
  },
  introChoiceText: {
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 1,
  },
  topSpacer: {
    flexGrow: 0.35,
    minHeight: 4,
  },
  midSpacer: {
    flexGrow: 0.4,
    minHeight: 16,
  },
  bottomLift: {
    flexGrow: 0.65,
    minHeight: 24,
  },
  errorPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: '#FEF2F2',
    borderColor: '#FCA5A5',
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
    maxWidth: '100%',
  },
  errorPillText: {
    flexShrink: 1,
    fontSize: 12,
    fontWeight: '600',
    color: '#991B1B',
  },
  errorFixText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#DC2626',
  },
  bufferingPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: radius.pill,
    paddingHorizontal: spacing.sm,
    paddingVertical: 5,
  },
  bufferingText: {
    fontSize: 12,
    fontWeight: '600',
  },
  cancelPrepText: {
    fontSize: 12,
    fontWeight: '700',
    marginLeft: 4,
  },
  artworkStage: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.xs,
  },
  artworkHalo: {
    padding: 12,
    borderRadius: 28,
    borderWidth: 1,
  },
  artworkShadow: {
    borderRadius: 18,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 14 },
    shadowOpacity: 0.28,
    shadowRadius: 24,
    elevation: 12,
  },
  fallbackCover: {
    borderRadius: 18,
  },
  controlsDeck: {
    gap: spacing.sm + 2,
    paddingTop: spacing.xs,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  titleCopy: {
    flex: 1,
    gap: 3,
  },
  chapterTitle: {
    fontSize: 21,
    lineHeight: 26,
    fontWeight: '800',
    letterSpacing: -0.35,
  },
  bookSubtitle: {
    fontSize: 14,
    fontWeight: '500',
  },
  bookmarkBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scrubberSection: {
    gap: 4,
  },
  scrubberHitArea: {
    height: 30,
    justifyContent: 'center',
    position: 'relative',
  },
  scrubberTrack: {
    width: '100%',
    borderRadius: 99,
    overflow: 'hidden',
  },
  scrubberTrackIdle: {
    height: 4,
  },
  scrubberTrackActive: {
    height: 6,
  },
  scrubberFill: {
    height: '100%',
    borderRadius: 99,
  },
  scrubberThumb: {
    position: 'absolute',
    width: 13,
    height: 13,
    borderRadius: 6.5,
  },
  timestampsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  timeText: {
    fontSize: 12,
    fontWeight: '600',
    fontVariant: ['tabular-nums'],
  },
  sentenceMetaText: {
    fontSize: 11,
    fontWeight: '500',
  },
  transportRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.xs,
  },
  transportSideBtn: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  transportSkipBtn: {
    width: 52,
    height: 52,
    borderRadius: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playPauseCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.22,
    shadowRadius: 12,
    elevation: 6,
  },
  playIconNudge: {
    marginLeft: 3,
  },
  disabledBtn: {
    opacity: 0.3,
  },
  utilityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 6,
    paddingTop: 4,
  },
  utilityPill: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    minHeight: 44,
    minWidth: 44,
    flexShrink: 1,
    paddingHorizontal: 10,
    borderRadius: radius.pill,
    maxWidth: 120,
  },
  utilityText: {
    fontSize: 12,
    fontWeight: '600',
    flexShrink: 1,
  },
  statusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
});
