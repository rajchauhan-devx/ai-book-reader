import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Gauge,
  Moon,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
} from 'lucide-react-native';
import {
  formatSleepTimerLabel,
  formatSpeedLabel,
  SkipSecondsIcon,
  SleepTimerModal,
  SpeedSelectorModal,
} from './PlayerOptionModals';
import { useNarrationPlayer } from '../state/NarrationPlayerProvider';
import {
  DEFAULT_VOICES,
  narrationPipelineService,
  type VoiceProfile,
} from '../services/narrationPipeline';
import { useAppTheme } from '../theme/ThemeProvider';
import { radius, spacing } from '../theme/tokens';

interface ReaderPlayerBarProps {
  displayVoice?: string;
  displaySpeed?: number;
  bookId: string;
  chapterId: string;
  chapterTitle?: string;
  bookTitle?: string;
  activeSentenceIndex: number;
  totalSentences: number;
  pageSize?: number;
  onOpenVoicePicker: () => void;
  onPrevChapter?: () => void;
  onNextChapter?: () => void;
  onStepSentence?: (delta: number) => void;
  onStepSeconds?: (deltaSec: number) => void | Promise<void>;
  onSyncToNarration?: () => void;
  hasPrevChapter?: boolean;
  hasNextChapter?: boolean;
}

export function ReaderPlayerBar({
  displayVoice,
  displaySpeed,
  bookId,
  chapterId,
  chapterTitle: _chapterTitle,
  bookTitle: _bookTitle,
  activeSentenceIndex,
  totalSentences,
  pageSize,
  onOpenVoicePicker,
  onPrevChapter,
  onNextChapter,
  onStepSentence,
  onStepSeconds,
  onSyncToNarration,
  hasPrevChapter = false,
  hasNextChapter = false,
}: ReaderPlayerBarProps) {
  const { colors, isDark } = useAppTheme();
  const {
    playerState,
    isPlaying,
    isBuffering,
    play,
    pause,
    resume,
    nextSentence,
    prevSentence,
    skipTime,
    setSpeed,
    setSleepTimer,
  } = useNarrationPlayer();

  const [showSpeedModal, setShowSpeedModal] = useState(false);
  const [showSleepModal, setShowSleepModal] = useState(false);
  const [voices, setVoices] = useState<VoiceProfile[]>(DEFAULT_VOICES);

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

  const activeVoiceLabel = displayVoice || (
    voices
      .find(v => v.id === (playerState.voiceId || 'af_heart'))
      ?.name.split(' ')[0] ?? 'Voice');

  const isCurrentBookPlaying =
    playerState.bookId === bookId && playerState.chapterId === chapterId;

  const isCurrentBuffering = isCurrentBookPlaying && isBuffering;
  const isCurrentError = isCurrentBookPlaying && playerState.state === 'error';
  const currentErrorMessage = isCurrentBookPlaying ? playerState.errorMessage : null;

  const displaySentenceIndex = isCurrentBookPlaying
    ? playerState.sentenceIndex
    : activeSentenceIndex;

  const displayTotalSentences = isCurrentBookPlaying
    ? playerState.totalSentences || totalSentences
    : totalSentences;

  const handlePlayPause = async () => {
    if (isCurrentBookPlaying && playerState.state !== 'idle' && playerState.state !== 'ended') {
      if (isPlaying) {
        await pause();
      } else {
        onSyncToNarration?.();
        await resume();
      }
    } else {
      onSyncToNarration?.();
      // Start playing this chapter and sentence
      if (pageSize !== undefined) {
        await play(
          bookId,
          chapterId,
          activeSentenceIndex,
          undefined,
          undefined,
          undefined,
          pageSize,
        );
      } else {
        await play(bookId, chapterId, activeSentenceIndex);
      }
    }
  };

  const handlePrevSentence = async () => {
    if (isCurrentBookPlaying) {
      onSyncToNarration?.();
      await prevSentence();
    } else if (onStepSentence) {
      onStepSentence(-1);
    } else {
      await prevSentence();
    }
  };

  const handleNextSentence = async () => {
    if (isCurrentBookPlaying) {
      onSyncToNarration?.();
      await nextSentence();
    } else if (onStepSentence) {
      onStepSentence(1);
    } else {
      await nextSentence();
    }
  };

  const handleSkipBack = async () => {
    if (isCurrentBookPlaying) {
      onSyncToNarration?.();
      await skipTime(-10000);
    } else if (onStepSeconds) {
      await onStepSeconds(-10);
    } else if (onStepSentence) {
      onStepSentence(-3);
    } else {
      await skipTime(-10000);
    }
  };

  const handleSkipForward = async () => {
    if (isCurrentBookPlaying) {
      onSyncToNarration?.();
      await skipTime(10000);
    } else if (onStepSeconds) {
      await onStepSeconds(10);
    } else if (onStepSentence) {
      onStepSentence(3);
    } else {
      await skipTime(10000);
    }
  };

  const timerLabel = formatSleepTimerLabel(playerState);

  const barThemedStyle = React.useMemo(
    () => ({
      borderTopColor: colors.border,
    }),
    [colors.border],
  );

  return (
    <View
      style={[
        styles.barContainer,
        isDark ? styles.barDark : styles.barLight,
        barThemedStyle,
      ]}
    >
      {/* Top Status / Progress row */}
      <View style={styles.topStatusRow}>
        <View style={styles.sentenceInfo}>
          <Text style={[styles.sentenceBadge, isCurrentError ? styles.errorText : { color: colors.ink }]}>
            {isCurrentError
              ? 'Narration Error'
              : isCurrentBuffering
              ? (playerState.pagePreparationTotal && playerState.pagePreparationTotal > 0
                  ? `Preparing page (${playerState.pagePreparationReady || 0}/${playerState.pagePreparationTotal})…`
                  : 'Preparing narration…')
              : `Sentence ${displaySentenceIndex + 1} of ${displayTotalSentences || 1}`}
          </Text>
        </View>

        <View style={styles.topActionsRow}>
          {/* Speed Selector Button */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Playback speed ${displaySpeed ?? playerState?.speed ?? 1.0}x. Tap to change.`}
            onPress={() => setShowSpeedModal(true)}
            style={[styles.miniPill, { backgroundColor: colors.surfaceMuted }]}
          >
            <Gauge size={13} color={colors.ink} />
            <Text style={[styles.miniPillText, { color: colors.ink }]}>
              {formatSpeedLabel(displaySpeed ?? playerState?.speed ?? 1.0)}
            </Text>
          </Pressable>

          {/* Sleep Timer Button */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Sleep timer settings"
            onPress={() => setShowSleepModal(true)}
            style={[
              styles.miniPill,
              {
                backgroundColor: playerState.isSleepTimerActive
                  ? colors.listenSoft
                  : colors.surfaceMuted,
              },
            ]}
          >
            <Moon
              size={13}
              color={
                playerState.isSleepTimerActive ? colors.listen : colors.ink
              }
            />
            {timerLabel && (
              <Text
                style={[
                  styles.miniPillText,
                  styles.boldText,
                  { color: colors.listen },
                ]}
              >
                {timerLabel}
              </Text>
            )}
          </Pressable>

          {/* Voice Picker Button */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Voice settings: ${activeVoiceLabel}`}
            onPress={onOpenVoicePicker}
            style={[styles.miniPill, { backgroundColor: colors.surfaceMuted }]}
          >
            <Volume2 size={13} color={colors.ink} />
            <Text style={[styles.miniPillText, { color: colors.ink }]}>
              {activeVoiceLabel}
            </Text>
            <View
              style={[
                styles.engineStatusDot,
                { backgroundColor: playerState.isModelLoaded ? '#10B981' : '#9CA3AF' },
              ]}
            />
          </Pressable>
        </View>
      </View>

      {/* Error notification banner if any engine/API issue occurred */}
      {currentErrorMessage ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Narration Error: ${currentErrorMessage}. Tap to configure settings.`}
          onPress={onOpenVoicePicker}
          style={styles.errorBanner}
        >
          <AlertCircle size={14} color="#DC2626" />
          <Text style={styles.errorBannerText} numberOfLines={2}>
            {currentErrorMessage}
          </Text>
          <Text style={styles.errorActionText}>Fix Settings →</Text>
        </Pressable>
      ) : null}

      {/* Main Playback Controls */}
      <View style={styles.controlsRow}>
        {/* Previous Chapter */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Previous chapter"
          disabled={!hasPrevChapter}
          onPress={onPrevChapter}
          style={[
            styles.navBtn,
            !hasPrevChapter && styles.disabledBtn,
          ]}
        >
          <SkipBack size={18} color={colors.ink} />
        </Pressable>

        {/* Skip Back 10s */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Skip backward 10 seconds"
          onPress={handleSkipBack}
          style={styles.navBtn}
        >
          <SkipSecondsIcon direction="back" seconds={10} size={22} color={colors.ink} />
        </Pressable>

        {/* Previous Sentence */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Previous sentence"
          disabled={displaySentenceIndex <= 0}
          onPress={handlePrevSentence}
          style={[
            styles.navBtn,
            displaySentenceIndex <= 0 && styles.disabledBtn,
          ]}
        >
          <ChevronLeft size={24} color={colors.ink} />
        </Pressable>

        {/* Center Big Play/Pause Button */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={
            isPlaying && isCurrentBookPlaying ? 'Pause narration' : 'Play narration'
          }
          onPress={handlePlayPause}
          style={[
            styles.mainPlayBtn,
            { backgroundColor: colors.action },
          ]}
        >
          {isCurrentBuffering ? (
            <ActivityIndicator size="small" color={colors.onAction} />
          ) : isPlaying && isCurrentBookPlaying ? (
            <Pause size={24} color={colors.onAction} />
          ) : (
            <Play size={24} color={colors.onAction} fill={colors.onAction} />
          )}
        </Pressable>

        {/* Next Sentence */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Next sentence"
          disabled={displaySentenceIndex >= displayTotalSentences - 1}
          onPress={handleNextSentence}
          style={[
            styles.navBtn,
            displaySentenceIndex >= displayTotalSentences - 1 && styles.disabledBtn,
          ]}
        >
          <ChevronRight size={24} color={colors.ink} />
        </Pressable>

        {/* Skip Forward 10s */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Skip forward 10 seconds"
          onPress={handleSkipForward}
          style={styles.navBtn}
        >
          <SkipSecondsIcon direction="forward" seconds={10} size={22} color={colors.ink} />
        </Pressable>

        {/* Next Chapter */}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Next chapter"
          disabled={!hasNextChapter}
          onPress={onNextChapter}
          style={[
            styles.navBtn,
            !hasNextChapter && styles.disabledBtn,
          ]}
        >
          <SkipForward size={18} color={colors.ink} />
        </Pressable>
      </View>

      <SpeedSelectorModal
        visible={showSpeedModal}
        currentSpeed={displaySpeed ?? playerState.speed}
        onSelectSpeed={value => setSpeed(value, bookId)}
        onClose={() => setShowSpeedModal(false)}
      />

      <SleepTimerModal
        visible={showSleepModal}
        playerState={playerState}
        onSelectPreset={setSleepTimer}
        onClose={() => setShowSleepModal(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  barContainer: {
    borderTopWidth: 1,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.lg,
  },
  topStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.xs,
  },
  sentenceInfo: {
    flex: 1,
  },
  sentenceBadge: {
    fontSize: 12,
    fontWeight: '600',
  },
  topActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  miniPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: radius.pill,
  },
  miniPillText: {
    fontSize: 11,
    fontWeight: '600',
  },
  engineStatusDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    marginLeft: 2,
  },
  controlsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  navBtn: {
    width: 42,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 21,
  },
  mainPlayBtn: {
    width: 58,
    height: 58,
    borderRadius: 29,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: '#D97706',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
  },
  barDark: {
    backgroundColor: '#171829',
  },
  barLight: {
    backgroundColor: '#FFFFFF',
  },
  disabledBtn: {
    opacity: 0.3,
  },
  boldText: {
    fontWeight: '700',
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FEF2F2',
    borderColor: '#FCA5A5',
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.sm,
    paddingVertical: 6,
    marginBottom: spacing.xs,
    gap: 6,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '500',
    color: '#991B1B',
  },
  errorActionText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#DC2626',
  },
  errorText: {
    color: '#DC2626',
  },
});
