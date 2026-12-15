import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Alert, Pressable, SectionList, Share, StyleSheet, Text, View } from 'react-native';
import { Bookmark, Highlighter, Share2, StickyNote, Trash2 } from 'lucide-react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Screen } from '../components/Screen';
import { BookCover } from '../components/BookCover';
import { useLibrary } from '../state/LibraryProvider';
import { annotationsService, type AnnotationType, type BookAnnotation } from '../services/annotations';
import { useAppTheme } from '../theme/ThemeProvider';
import { typography } from '../theme/tokens';
import type { RootStackParamList } from '../types/navigation';
import type { Book } from '../types/library';

type FilterTab = 'all' | AnnotationType;
type SavedBook = { key: string; title: string; book?: Book; data: BookAnnotation[] };

const filters: { value: FilterTab; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'highlight', label: 'Highlights' },
  { value: 'note', label: 'Notes' },
  { value: 'bookmark', label: 'Bookmarks' },
];

const annotationIcons = { bookmark: Bookmark, highlight: Highlighter, note: StickyNote };

export function BookmarksScreen() {
  const { colors } = useAppTheme();
  const { books } = useLibrary();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [filter, setFilter] = useState<FilterTab>('all');
  const [items, setItems] = useState<BookAnnotation[]>([]);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const load = useCallback(async () => {
    try {
      setItems(await annotationsService.list());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const refresh = () => { load().catch(() => undefined); };
    refresh();
    return navigation.addListener?.('focus', refresh);
  }, [load, navigation]);

  const sections = useMemo(() => {
    const groups = new Map<string, SavedBook>();
    for (const item of items) {
      if (filter !== 'all' && item.type !== filter) continue;
      const group = groups.get(item.bookId);
      if (group) group.data.push(item);
      else {
        const book = books.find(entry => entry.id === item.bookId);
        groups.set(item.bookId, { key: item.bookId, title: book?.title ?? item.bookTitle, book, data: [item] });
      }
    }
    return Array.from(groups.values());
  }, [books, filter, items]);

  function remove(item: BookAnnotation) {
    Alert.alert('Remove saved passage?', 'This removes the bookmark, highlight, or note from Saved.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: async () => {
        try {
          await annotationsService.remove(item.id);
          await load();
        } catch {
          Alert.alert('Passage could not be removed');
        }
      } },
    ]);
  }

  async function exportSaved() {
    setExporting(true);
    try {
      await Share.share({
        title: 'AI Book Reader - Saved Passages',
        message: await annotationsService.exportToMarkdown(),
      });
    } catch {
      Alert.alert('Saved passages could not be exported');
    } finally {
      setExporting(false);
    }
  }

  return (
    <Screen scroll={false}>
      <SectionList<BookAnnotation, SavedBook>
        contentContainerStyle={styles.content}
        sections={sections}
        keyExtractor={item => item.id}
        stickySectionHeadersEnabled={false}
        ListHeaderComponent={
          <>
            <View style={styles.titleRow}>
              <Text style={[typography.display, { color: colors.ink }]}>Saved</Text>
              {items.length > 0 && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Export saved passages"
                  onPress={exportSaved}
                  disabled={exporting}
                  style={styles.icon}
                >
                  <Share2 size={22} color={colors.ink} />
                </Pressable>
              )}
            </View>
            <View style={[styles.filters, { backgroundColor: colors.surfaceMuted }]}>
              {filters.map(choice => {
                const selected = filter === choice.value;
                return (
                  <Pressable
                    key={choice.value}
                    accessibilityRole="button"
                    accessibilityLabel={`Filter by ${choice.label}`}
                    accessibilityState={{ selected }}
                    onPress={() => setFilter(choice.value)}
                    style={[styles.filter, selected && { backgroundColor: colors.action }]}
                  >
                    <Text style={[styles.filterLabel, { color: selected ? colors.onAction : colors.inkMuted }]}>{choice.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </>
        }
        ListEmptyComponent={
          <View style={styles.empty}>
            {loading ? <ActivityIndicator color={colors.brand} /> : (
              <>
                <Bookmark size={34} color={colors.brand} />
                <Text style={[typography.sectionTitle, styles.centered, { color: colors.ink }]}>
                  {items.length ? 'Nothing in this filter' : 'No saved passages yet'}
                </Text>
                {!items.length && (
                  <Text style={[typography.body, styles.centered, { color: colors.inkMuted }]}>
                    Tap a sentence while reading to bookmark it, highlight it, or add a note.
                  </Text>
                )}
              </>
            )}
          </View>
        }
        renderSectionHeader={({ section }) => (
          <View style={styles.group}>
            {section.book ? <BookCover book={section.book} width={42} height={55} cornerRadius={8} /> : <Bookmark size={25} color={colors.brand} />}
            <Text style={[typography.sectionTitle, styles.flex, { color: colors.ink }]}>{section.title}</Text>
          </View>
        )}
        renderItem={({ item }) => {
          const Icon = annotationIcons[item.type];
          return (
            <View style={[styles.passage, item.type === 'highlight' && { backgroundColor: colors.brandSoft }]}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Open ${item.type} in ${item.bookTitle}`}
                onPress={() => navigation.navigate('Reader', {
                  bookId: item.bookId,
                  initialChapterId: item.chapterId,
                  initialSentenceIndex: item.sentenceIndex,
                })}
                style={styles.passageLink}
              >
                <Icon size={17} color={colors.brand} />
                <View style={styles.flex}>
                  <Text style={[styles.excerpt, { color: colors.ink }]} numberOfLines={3}>{item.note || item.text}</Text>
                  <Text style={[typography.small, { color: colors.inkMuted }]} numberOfLines={1}>{item.chapterTitle}</Text>
                </View>
              </Pressable>
              <Pressable accessibilityRole="button" accessibilityLabel="Delete item" onPress={() => remove(item)} style={styles.icon}>
                <Trash2 size={16} color={colors.inkMuted} />
              </Pressable>
            </View>
          );
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 26 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 },
  icon: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  filters: { flexDirection: 'row', flexWrap: 'wrap', padding: 4, gap: 2, borderRadius: 22, alignSelf: 'stretch' },
  filter: { flexGrow: 1, minHeight: 42, borderRadius: 24, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center' },
  filterLabel: { fontSize: 12, fontWeight: '700' },
  group: { flexDirection: 'row', gap: 12, alignItems: 'center', marginTop: 22, marginBottom: 8 },
  passage: { flexDirection: 'row', alignItems: 'center', borderRadius: 15, marginVertical: 3 },
  passageLink: { flex: 1, flexDirection: 'row', gap: 10, paddingVertical: 10, paddingLeft: 10, alignItems: 'flex-start' },
  excerpt: { fontSize: 15, lineHeight: 21, fontWeight: '500', marginBottom: 2 },
  flex: { flex: 1 },
  empty: { minHeight: 230, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 18, gap: 11 },
  centered: { textAlign: 'center' },
});
