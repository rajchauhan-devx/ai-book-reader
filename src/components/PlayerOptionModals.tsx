import React from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  Check,
  RotateCcw,
  RotateCw,
  X,
} from 'lucide-react-native';
import type { PlayerState, SleepTimerPreset } from '../services/narrationPlayer';
import { useAppTheme } from '../theme/ThemeProvider';
import { radius, spacing } from '../theme/tokens';

export const SPEED_OPTIONS: number[] = [0.75, 0.85, 0.9, 0.95, 1, 1.05, 1.1, 1.15, 1.25, 1.5, 1.75, 2];

export const SLEEP_OPTIONS: { key: SleepTimerPreset; label: string }[] = [
  { key: 'off', label: 'Off' },
  { key: '10m', label: '10 minutes' },
  { key: '20m', label: '20 minutes' },
  { key: '30m', label: '30 minutes' },
  { key: '45m', label: '45 minutes' },
  { key: '60m', label: '60 minutes' },
  { key: 'chapter', label: 'End of Chapter' },
];

export function formatSpeedLabel(speed: number): string {
  return `${(speed ?? 1.0).toFixed(2).replace(/\.?0+$/, '')}×`;
}

export function formatSleepTimerLabel(
  playerState: Pick<
    PlayerState,
    'isSleepTimerActive' | 'sleepTimerEndOfChapter' | 'sleepTimerSecondsRemaining'
  >,
): string | null {
  if (!playerState.isSleepTimerActive) return null;
  if (playerState.sleepTimerEndOfChapter) return 'End';
  const mins = Math.ceil(playerState.sleepTimerSecondsRemaining / 60);
  return `${mins}m`;
}

export function formatDurationMs(ms: number): string {
  const safeSec = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
  const hrs = Math.floor(safeSec / 3600);
  const mins = Math.floor((safeSec % 3600) / 60);
  const secs = safeSec % 60;
  const pad = (n: number) => (n < 10 ? `0${n}` : `${n}`);
  if (hrs > 0) {
    return `${hrs}:${pad(mins)}:${pad(secs)}`;
  }
  return `${mins}:${pad(secs)}`;
}

interface SkipSecondsIconProps {
  direction: 'back' | 'forward';
  seconds?: number;
  size?: number;
  color: string;
}

export function SkipSecondsIcon({
  direction,
  seconds = 10,
  size = 24,
  color,
}: SkipSecondsIconProps) {
  const Icon = direction === 'back' ? RotateCcw : RotateCw;
  const fontSize = Math.max(8, Math.round(size * 0.34));
  return (
    <View style={[styles.skipWrap, { width: size + 8, height: size + 8 }]}>
      <Icon size={size} color={color} strokeWidth={1.9} />
      <Text
        style={[
          styles.skipBadge,
          { color, fontSize, lineHeight: fontSize + 2 },
        ]}
      >
        {seconds}
      </Text>
    </View>
  );
}

interface SpeedSelectorModalProps {
  visible: boolean;
  currentSpeed: number;
  onSelectSpeed: (speed: number) => void | Promise<unknown>;
  onClose: () => void;
}

export function SpeedSelectorModal({
  visible,
  currentSpeed,
  onSelectSpeed,
  onClose,
}: SpeedSelectorModalProps) {
  const { colors } = useAppTheme();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.modalBackdrop} onPress={onClose}>
        <Pressable
          onPress={e => e.stopPropagation()}
          style={[
            styles.sheetContainer,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.sheetHeader}>
            <Text style={[styles.sheetTitle, { color: colors.ink }]}>
              Playback Speed
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close speed selection"
              onPress={onClose}
              style={styles.sheetCloseBtn}
            >
              <X size={18} color={colors.inkMuted} />
            </Pressable>
          </View>

          <View style={styles.optionsGrid}>
            {SPEED_OPTIONS.map(spd => {
              const isSelected = Math.abs(currentSpeed - spd) < 0.005;
              return (
                <Pressable
                  key={spd}
                  accessibilityRole="button"
                  accessibilityLabel={`${spd}x speed`}
                  onPress={async () => {
                    await onSelectSpeed(spd);
                    onClose();
                  }}
                  style={[
                    styles.speedOptionBtn,
                    {
                      backgroundColor: isSelected
                        ? colors.listenSoft
                        : colors.surfaceMuted,
                      borderColor: isSelected ? colors.listen : colors.border,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.speedOptionText,
                      isSelected ? styles.boldText : styles.mediumText,
                      {
                        color: isSelected ? colors.listen : colors.ink,
                      },
                    ]}
                  >
                    {formatSpeedLabel(spd)}
                  </Text>
                  {isSelected && <Check size={16} color={colors.listen} />}
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

interface SleepTimerModalProps {
  visible: boolean;
  playerState: Pick<
    PlayerState,
    'isSleepTimerActive' | 'sleepTimerEndOfChapter'
  >;
  onSelectPreset: (preset: SleepTimerPreset) => void | Promise<unknown>;
  onClose: () => void;
}

export function SleepTimerModal({
  visible,
  playerState,
  onSelectPreset,
  onClose,
}: SleepTimerModalProps) {
  const { colors } = useAppTheme();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.modalBackdrop} onPress={onClose}>
        <Pressable
          onPress={e => e.stopPropagation()}
          style={[
            styles.sheetContainer,
            { backgroundColor: colors.surface, borderColor: colors.border },
          ]}
        >
          <View style={styles.sheetHeader}>
            <Text style={[styles.sheetTitle, { color: colors.ink }]}>
              Sleep Timer
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close sleep timer selection"
              onPress={onClose}
              style={styles.sheetCloseBtn}
            >
              <X size={18} color={colors.inkMuted} />
            </Pressable>
          </View>

          <View style={styles.sleepOptionsList}>
            {SLEEP_OPTIONS.map(opt => {
              const isSelected =
                opt.key === 'chapter'
                  ? playerState.sleepTimerEndOfChapter
                  : opt.key === 'off'
                  ? !playerState.isSleepTimerActive
                  : playerState.isSleepTimerActive &&
                    !playerState.sleepTimerEndOfChapter;

              return (
                <Pressable
                  key={opt.key}
                  accessibilityRole="button"
                  accessibilityLabel={opt.label}
                  onPress={async () => {
                    await onSelectPreset(opt.key);
                    onClose();
                  }}
                  style={[
                    styles.sleepOptionRow,
                    isSelected && { backgroundColor: colors.listenSoft },
                  ]}
                >
                  <Text
                    style={[
                      styles.sleepOptionLabel,
                      isSelected ? styles.boldText : styles.regularText,
                      {
                        color: isSelected ? colors.listen : colors.ink,
                      },
                    ]}
                  >
                    {opt.label}
                  </Text>
                  {isSelected && <Check size={18} color={colors.listen} />}
                </Pressable>
              );
            })}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const styles = StyleSheet.create({
  skipWrap: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  skipBadge: {
    position: 'absolute',
    fontWeight: '800',
    letterSpacing: -0.4,
    paddingTop: 2,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    borderTopLeftRadius: radius.lg,
    borderTopRightRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.md,
    paddingBottom: spacing.xl,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  sheetTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  sheetCloseBtn: {
    padding: 4,
  },
  optionsGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
  },
  speedOptionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '30%',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
  },
  speedOptionText: {
    fontSize: 14,
  },
  sleepOptionsList: {
    gap: 4,
  },
  sleepOptionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radius.md,
  },
  sleepOptionLabel: {
    fontSize: 15,
  },
  boldText: {
    fontWeight: '700',
  },
  mediumText: {
    fontWeight: '500',
  },
  regularText: {
    fontWeight: '400',
  },
});
