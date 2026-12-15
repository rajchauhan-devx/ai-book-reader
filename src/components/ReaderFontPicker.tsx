import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import {
  normalizeReaderFontId,
  READER_FONTS,
  resolveReaderFontFamily,
  type ReaderFontFamily,
  type ReaderFontId,
} from '../services/readerFonts';
import { useAppTheme } from '../theme/ThemeProvider';
import { radius } from '../theme/tokens';

type Props = {
  value: ReaderFontFamily;
  onChange: (fontId: ReaderFontId) => void;
};

export function ReaderFontPicker({ value, onChange }: Props) {
  const { colors } = useAppTheme();
  const activeId = normalizeReaderFontId(value);

  return (
    <View style={styles.grid}>
      {READER_FONTS.map(font => {
        const selected = activeId === font.id;
        const fontFamily = resolveReaderFontFamily(font.id);

        return (
          <Pressable
            key={font.id}
            accessibilityRole="radio"
            accessibilityLabel={`${font.label} font, ${font.descriptor}`}
            accessibilityState={{ selected }}
            onPress={() => onChange(font.id)}
            style={({ pressed }) => [
              styles.card,
              {
                backgroundColor: selected ? colors.brandSoft : colors.surfaceMuted,
                borderColor: selected ? colors.brand : colors.border,
              },
              pressed && styles.pressed,
            ]}
          >
            <Text
              style={[
                styles.sample,
                { color: selected ? colors.brand : colors.ink, fontFamily },
              ]}
            >
              {font.sample}
            </Text>
            <Text
              style={[
                styles.label,
                { color: selected ? colors.brand : colors.ink, fontFamily },
              ]}
              numberOfLines={1}
            >
              {font.label}
            </Text>
            <Text
              style={[styles.descriptor, { color: colors.inkMuted }]}
              numberOfLines={1}
            >
              {font.descriptor}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  card: {
    flexBasis: '30%',
    flexGrow: 1,
    minHeight: 74,
    borderRadius: radius.md,
    borderWidth: 1.5,
    paddingVertical: 10,
    paddingHorizontal: 8,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
  },
  pressed: {
    opacity: 0.78,
  },
  sample: {
    fontSize: 20,
    lineHeight: 24,
    fontWeight: '400',
  },
  label: {
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '700',
  },
  descriptor: {
    fontSize: 10.5,
    lineHeight: 13,
    fontWeight: '500',
  },
});
