import React, { useState } from 'react';
import { Image, StyleSheet, Text, View } from 'react-native';
import { BookOpen, Headphones } from 'lucide-react-native';
import type { Book } from '../types/library';

type Props = {
  book: Book;
  width?: number;
  height?: number;
  cornerRadius?: number;
  showCornerIcon?: boolean;
  resizeMode?: 'cover' | 'contain';
};

export function BookCover({
  book,
  width = 132,
  height = 190,
  cornerRadius = 12,
  showCornerIcon = true,
  resizeMode = 'cover',
}: Props) {
  const [failedUri, setFailedUri] = useState<string>();
  const imageUri = book.cover.imageUri;
  const hasImage = Boolean(imageUri && imageUri !== failedUri);
  const label = `${book.title} book cover${book.hasRecordedNarration ? ', original narration included' : ''}`;
  const compact = width < 90;

  const bgStyle =
    hasImage && resizeMode === 'contain'
      ? styles.transparentBg
      : { backgroundColor: book.cover.background };

  return (
    <View
      accessibilityRole="image"
      accessibilityLabel={label}
      style={[
        styles.cover,
        { width, height, borderRadius: cornerRadius },
        bgStyle,
      ]}
    >
      {hasImage ? (
        <Image
          source={{ uri: imageUri! }}
          onError={() => setFailedUri(imageUri)}
          resizeMode={resizeMode}
          style={StyleSheet.absoluteFill}
        />
      ) : (
        <View style={[styles.fallback, !showCornerIcon && styles.titleOnly, compact && styles.compact]}>
          <View style={[styles.orbit, { backgroundColor: book.cover.accent }]} />
          {showCornerIcon && <BookOpen size={compact ? 20 : 30} color={book.hasRecordedNarration ? 'transparent' : '#FFFFFF'} strokeWidth={1.6} />}
          {!compact && (
            <Text style={styles.title} numberOfLines={3}>{book.title}</Text>
          )}
        </View>
      )}
      {showCornerIcon && book.hasRecordedNarration && (
        <View pointerEvents="none" style={[styles.audioBadge, compact && styles.smallBadge]}>
          <Headphones size={compact ? 12 : 16} strokeWidth={2.4} color="#182009" />
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  cover: { overflow: 'hidden' },
  transparentBg: { backgroundColor: 'transparent' },
  audioBadge: { position: 'absolute', top: 7, left: 7, width: 28, height: 28, borderRadius: 14, backgroundColor: '#D9F99D', borderWidth: 1, borderColor: '#253317', alignItems: 'center', justifyContent: 'center' },
  smallBadge: { top: 2, left: 2, width: 19, height: 19, borderRadius: 10 },
  fallback: { flex: 1, justifyContent: 'space-between', padding: 12 },
  titleOnly: { justifyContent: 'flex-end' },
  compact: { justifyContent: 'center', alignItems: 'center', padding: 2 },
  orbit: { position: 'absolute', right: '-40%', top: '15%', width: '116%', aspectRatio: 1, borderRadius: 999, opacity: 0.26 },
  title: { color: '#FFFFFF', fontSize: 14, lineHeight: 18, fontWeight: '800' },
});
