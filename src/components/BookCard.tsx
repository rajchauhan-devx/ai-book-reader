import {BookProgress} from './ReadingProgress';
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { MoreHorizontal } from 'lucide-react-native';
import { useAppTheme } from '../theme/ThemeProvider';
import { radius, typography } from '../theme/tokens';
import { BookCover } from './BookCover';
import type { Book } from '../types/library';

type Props = {
  book: Book;
  width: number;
  compact?: boolean;
  onPress: () => void;
  onLongPress?: () => void;
  onMenu?: () => void;
  selecting?: boolean;
  selected?: boolean;
};

export function BookCard({
  book,
  width,
  compact,
  onPress,
  onLongPress,
  onMenu,
  selecting,
  selected,
}: Props) {
  const { colors } = useAppTheme();
  const compactGrid = !compact && width < 130;
  const isScanning = book.importState === 'queued' || book.importState === 'parsing';
  const scanPercent = Math.min(100, Math.max(0, book.preparationProgress ?? 0));
  const needsPrep = !book.isSample && (book.importState === 'pending_parse' || book.importState === 'failed');

  return (
    <View style={[{ width }, compact && styles.listRow]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${book.title} by ${book.author}, ${book.progress}% complete${book.hasRecordedNarration ? ', original narration included' : ''}`}
        accessibilityState={{ selected: !!selected }}
        onPress={onPress}
        onLongPress={onLongPress}
        style={({ pressed }) => [compact && styles.listContent, pressed && styles.pressed]}
      >
        <View>
          <BookCover
            book={book}
            width={compact ? 56 : width}
            height={compact ? 76 : Math.round(width * 1.42)}
            cornerRadius={compactGrid ? 10 : 12}
          />
          {!compact && isScanning && (
            <View pointerEvents="none" style={styles.scanOverlay}>
              <Text style={styles.scanOverlayText} numberOfLines={1}>
                {`Scanning ${scanPercent}%`}
              </Text>
              <View style={styles.scanTrack}>
                <View
                  style={[
                    styles.scanFill,
                    { backgroundColor: colors.action, width: `${Math.max(10, scanPercent)}%` },
                  ]}
                />
              </View>
            </View>
          )}
          {!compact && needsPrep && (
            <View pointerEvents="none" style={[styles.prepPill, { backgroundColor: colors.overlay }]}>
              <Text style={styles.prepPillText} numberOfLines={1}>
                {book.importState === 'failed' ? 'Retry scan' : 'Prepare'}
              </Text>
            </View>
          )}
        </View>
        <View style={[styles.copy, !compact && styles.gridCopy]}>
          <Text
            style={[typography.label, compactGrid && styles.compactTitle, { color: colors.ink }]}
            numberOfLines={2}
          >
            {book.title}
          </Text>
          {compact && (
            <Text style={[typography.small, { color: colors.inkMuted }]} numberOfLines={1}>
              {isScanning
                ? `Scanning · ${scanPercent}%`
                : needsPrep
                ? book.importState === 'failed'
                  ? 'Scan needs retry'
                  : 'Ready to scan'
                : book.author}
            </Text>
          )}
          {!!book.parserVersion && !isScanning && !selecting && <BookProgress book={book} />}
          {selecting && <Text style={[typography.small, { color: colors.brand }]}>{selected ? 'Selected' : 'Select book'}</Text>}
        </View>
      </Pressable>
      {onMenu && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`More options for ${book.title}`}
          hitSlop={compactGrid ? 6 : undefined}
          onPress={onMenu}
          style={[
            styles.menu,
            !compact && styles.gridMenu,
            compactGrid && styles.compactGridMenu,
            { backgroundColor: colors.surfaceMuted },
          ]}
        >
          <MoreHorizontal size={compactGrid ? 16 : 19} color={colors.ink} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  listRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 12 },
  listContent: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 14, marginRight: 8 },
  pressed: { opacity: 0.76 },
  copy: { flex: 1, gap: 2 },
  gridCopy: { marginTop: 6 },
  compactTitle: { fontSize: 13, lineHeight: 17 },
  menu: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  gridMenu: { position: 'absolute', top: 5, right: 5, opacity: 0.94 },
  compactGridMenu: { width: 32, height: 32, borderRadius: 16, top: 4, right: 4 },
  scanOverlay: {
    position: 'absolute',
    left: 6,
    right: 6,
    bottom: 6,
    backgroundColor: 'rgba(15, 16, 21, 0.84)',
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 4,
    gap: 3,
  },
  scanOverlayText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
    textAlign: 'center',
  },
  scanTrack: {
    height: 3,
    borderRadius: radius.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.24)',
    overflow: 'hidden',
  },
  scanFill: {
    height: '100%',
    borderRadius: radius.pill,
  },
  prepPill: {
    position: 'absolute',
    left: 6,
    bottom: 6,
    borderRadius: radius.pill,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  prepPillText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '700',
  },
});
