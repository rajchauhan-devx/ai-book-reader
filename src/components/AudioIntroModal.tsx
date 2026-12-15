import React, { useMemo, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  ChevronDown,
  ChevronRight,
  Headphones,
  Play,
  SkipForward,
  Sparkles,
  X,
} from 'lucide-react-native';
import { useAppTheme } from '../theme/ThemeProvider';
import { radius, spacing, typography } from '../theme/tokens';
import type { BookIntroPlan } from '../types/library';

export interface AudioIntroModalProps {
  visible: boolean;
  bookTitle: string;
  introPlan: BookIntroPlan;
  firstChapterTitle: string;
  onListenShortIntro: () => void;
  onSkipToStory: () => void;
  onPlayFromStart: () => void;
  onClose: () => void;
}

export function formatShortIntroDuration(seconds: number): string {
  if (seconds <= 0) return '~30 sec';
  if (seconds < 60) return `~${Math.max(10, Math.round(seconds / 5) * 5)} sec`;
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  return rem >= 15 ? `~${mins}m ${Math.round(rem / 5) * 5}s` : `~${mins} min`;
}

export function AudioIntroModal({
  visible,
  bookTitle,
  introPlan,
  firstChapterTitle,
  onListenShortIntro,
  onSkipToStory,
  onPlayFromStart,
  onClose,
}: AudioIntroModalProps) {
  const { colors, isDark } = useAppTheme();
  const [showPreview, setShowPreview] = useState(false);

  const detectedSummary = useMemo(() => {
    const names = [
      ...introPlan.skippedFrontMatterTitles,
      ...introPlan.writtenIntroTitles,
    ].filter(Boolean);
    if (names.length === 0) {
      return `Intro detected before ${introPlan.storyStartChapterTitle}`;
    }
    const visibleNames = names.slice(0, 3).join(', ');
    const extra = names.length > 3 ? ` +${names.length - 3} more` : '';
    return `Before story: ${visibleNames}${extra}`;
  }, [
    introPlan.skippedFrontMatterTitles,
    introPlan.storyStartChapterTitle,
    introPlan.writtenIntroTitles,
  ]);

  const writtenSourceLabel = useMemo(() => {
    if (introPlan.writtenIntroTitles.length > 0) {
      return `From ${introPlan.writtenIntroTitles.slice(0, 2).join(' & ')}`;
    }
    return 'From written intro';
  }, [introPlan.writtenIntroTitles]);

  const cardSurface = useMemo(
    () => ({
      backgroundColor: colors.surface,
      borderColor: colors.border,
    }),
    [colors.border, colors.surface],
  );

  const highlightCardStyle = useMemo(
    () => ({
      backgroundColor: isDark ? 'rgba(139, 92, 246, 0.14)' : '#F5F0FF',
      borderColor: isDark ? 'rgba(167, 139, 250, 0.38)' : '#D8B4FE',
    }),
    [isDark],
  );

  const secondaryCardStyle = useMemo(
    () => ({
      backgroundColor: colors.canvas,
      borderColor: colors.border,
    }),
    [colors.border, colors.canvas],
  );

  const skippedCountLabel = useMemo(() => {
    const count = introPlan.introSections.length;
    if (count > 0) {
      return `Skips ${count} intro ${count === 1 ? 'section' : 'sections'}`;
    }
    return `Starts right at ${introPlan.storyStartChapterTitle}`;
  }, [introPlan.introSections.length, introPlan.storyStartChapterTitle]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable style={styles.overlay} onPress={onClose}>
        <Pressable
          style={[styles.sheet, cardSurface]}
          onPress={e => e.stopPropagation()}
        >
          {/* Header */}
          <View style={styles.headerRow}>
            <View style={[styles.eyebrowPill, { backgroundColor: colors.listenSoft }]}>
              <Headphones size={12} color={colors.listen} />
              <Text style={[styles.eyebrowText, { color: colors.listen }]}>
                AUDIO START OPTIONS
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close audio intro options"
              onPress={onClose}
              style={[styles.closeBtn, { backgroundColor: colors.surfaceMuted }]}
            >
              <X size={18} color={colors.inkMuted} />
            </Pressable>
          </View>

          <Text style={[styles.title, { color: colors.ink }]} numberOfLines={2}>
            How would you like to begin {bookTitle}?
          </Text>
          <Text style={[styles.subtitle, { color: colors.inkMuted }]} numberOfLines={2}>
            {detectedSummary}
          </Text>

          {/* Option 1: Listen intro in short */}
          {introPlan.hasWrittenIntro && introPlan.shortIntroText.length > 0 && (
            <View style={[styles.optionCard, highlightCardStyle]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Listen to intro in short"
                onPress={onListenShortIntro}
                style={({ pressed }) => [
                  styles.optionPressArea,
                  pressed && styles.pressed,
                ]}
              >
                <View style={styles.optionTopRow}>
                  <View
                    style={[
                      styles.iconBadge,
                      { backgroundColor: colors.listen },
                    ]}
                  >
                    <Sparkles size={18} color="#FFFFFF" />
                  </View>
                  <View style={styles.optionCopy}>
                    <View style={styles.optionTitleRow}>
                      <Text style={[styles.optionTitle, { color: colors.ink }]}>
                        Listen intro in short
                      </Text>
                      <View
                        style={[
                          styles.durationPill,
                          { backgroundColor: colors.surface },
                        ]}
                      >
                        <Text
                          style={[styles.durationText, { color: colors.listen }]}
                        >
                          {formatShortIntroDuration(introPlan.estimatedDurationSec)}
                        </Text>
                      </View>
                    </View>
                    <Text
                      style={[styles.optionDesc, { color: colors.inkMuted }]}
                    >
                      {writtenSourceLabel} · Then starts{' '}
                      {introPlan.storyStartChapterTitle}
                    </Text>
                  </View>
                  <ChevronRight size={18} color={colors.listen} />
                </View>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={
                  showPreview ? 'Hide short intro text' : 'Preview short intro text'
                }
                onPress={() => setShowPreview(prev => !prev)}
                style={[styles.previewToggle, { borderTopColor: colors.border }]}
              >
                <Text style={[styles.previewToggleText, { color: colors.listen }]}>
                  {showPreview
                    ? 'Hide written summary'
                    : `Preview condensed intro (${introPlan.shortWordCount} of ${introPlan.sourceWordCount} words)`}
                </Text>
                <ChevronDown
                  size={15}
                  color={colors.listen}
                  style={showPreview ? styles.chevronFlipped : undefined}
                />
              </Pressable>

              {showPreview && (
                <ScrollView
                  style={styles.previewScroll}
                  nestedScrollEnabled
                >
                  <Text style={[styles.previewBody, { color: colors.ink }]}>
                    {introPlan.shortIntroText}
                  </Text>
                </ScrollView>
              )}
            </View>
          )}

          {/* Option 2: Skip intro & start story */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Skip intro and start story"
            onPress={onSkipToStory}
            style={({ pressed }) => [
              styles.optionCard,
              styles.optionPressArea,
              secondaryCardStyle,
              pressed && styles.pressed,
            ]}
          >
            <View style={styles.optionTopRow}>
              <View
                style={[styles.iconBadge, { backgroundColor: colors.brandSoft }]}
              >
                <SkipForward size={18} color={colors.brand} />
              </View>
              <View style={styles.optionCopy}>
                <View style={styles.optionTitleRow}>
                  <Text style={[styles.optionTitle, { color: colors.ink }]}>
                    Skip intro & start story
                  </Text>
                </View>
                <Text style={[styles.optionDesc, { color: colors.inkMuted }]}>
                  Jump directly to {introPlan.storyStartChapterTitle} ·{' '}
                  {skippedCountLabel}
                </Text>
              </View>
              <ChevronRight size={18} color={colors.inkMuted} />
            </View>
          </Pressable>

          {/* Option 3: Play from very beginning */}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Play full book from beginning"
            onPress={onPlayFromStart}
            style={({ pressed }) => [
              styles.fullStartRow,
              { borderColor: colors.border },
              pressed && styles.pressed,
            ]}
          >
            <Play size={14} color={colors.inkMuted} />
            <Text
              style={[styles.fullStartText, { color: colors.inkMuted }]}
              numberOfLines={1}
            >
              Play from very beginning ({firstChapterTitle || 'Start'})
            </Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(10, 11, 20, 0.58)',
    justifyContent: 'center',
    padding: spacing.lg,
  },
  sheet: {
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: spacing.lg,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  eyebrowPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radius.pill,
  },
  eyebrowText: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    ...typography.sectionTitle,
    fontSize: 19,
    lineHeight: 25,
  },
  subtitle: {
    ...typography.small,
    lineHeight: 18,
  },
  optionCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  optionPressArea: {
    padding: 14,
  },
  optionTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconBadge: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionCopy: {
    flex: 1,
    gap: 3,
  },
  optionTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  optionTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  durationPill: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: radius.pill,
  },
  durationText: {
    fontSize: 11,
    fontWeight: '700',
  },
  optionDesc: {
    fontSize: 12.5,
    lineHeight: 17,
  },
  previewToggle: {
    borderTopWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  previewToggleText: {
    fontSize: 12,
    fontWeight: '700',
  },
  chevronFlipped: {
    transform: [{ rotate: '180deg' }],
  },
  previewScroll: {
    maxHeight: 130,
    paddingHorizontal: 14,
    paddingBottom: 12,
  },
  previewBody: {
    fontSize: 13,
    lineHeight: 19,
  },
  fullStartRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 11,
    paddingHorizontal: 12,
    borderRadius: radius.pill,
    borderWidth: 1,
    marginTop: 2,
  },
  fullStartText: {
    fontSize: 13,
    fontWeight: '600',
  },
  pressed: {
    opacity: 0.78,
  },
});
