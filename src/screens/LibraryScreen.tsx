import {BookProgress, ReadingStats} from '../components/ReadingProgress';
import React, { useCallback, useMemo, useState } from 'react';
import {
  Alert,
  FlatList,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { BookOpen, Grid2X2, Headphones, List, Plus, Search, SlidersHorizontal, X } from 'lucide-react-native';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { Screen } from '../components/Screen';
import { AppButton } from '../components/AppButton';
import { BookCard } from '../components/BookCard';
import { BookCover } from '../components/BookCover';
import { IconButton } from '../components/IconButton';
import {
  LibrarySortMenu,
  librarySortOptions as sorts,
} from '../components/LibrarySortMenu';
import { useAppTheme } from '../theme/ThemeProvider';
import { radius, spacing, typography } from '../theme/tokens';
import type { RootStackParamList } from '../types/navigation';
import type { Book } from '../types/library';
import { useLibrary } from '../state/LibraryProvider';
import {
  filterBooks,
  continueReading,
  type LibrarySort,
} from '../services/libraryView';

export function LibraryScreen() {
  const { colors } = useAppTheme();
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { width } = useWindowDimensions();
  const {
    books,
    categories,
    addCategory,
    deleteCategory,
    loading,
    error,
    refresh,
    removeBook,
  } = useLibrary();
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<LibrarySort>('recent');
  const [selectedCategory, setSelectedCategory] = useState('all');
  const [showSearch, setShowSearch] = useState(false);
  const [showFilters, setShowFilters] = useState(false);
  const [listView, setListView] = useState(false);
  useFocusEffect(
    useCallback(() => {
      const frame = requestAnimationFrame(() => {
        refresh();
      });
      return () => cancelAnimationFrame(frame);
    }, [refresh]),
  );
  const [newCategoryModalOpen, setNewCategoryModalOpen] = useState(false);
  const [newCategoryInput, setNewCategoryInput] = useState('');
  const [sortOpen, setSortOpen] = useState(false);
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [removing, setRemoving] = useState(false);

  const columns = listView ? 1 : width >= 940 ? 5 : width >= 700 ? 4 : 3;
  const gridGap = 12;
  const cardWidth = Math.floor((width - 40 - (columns - 1) * gridGap) / columns);
  const resume = continueReading(books);
  const featured = resume?.parserVersion && selectedCategory === 'all' && !showSearch && !query && !selecting
    ? resume
    : undefined;

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {};
    categories.forEach(cat => {
      if (cat.toLowerCase() === 'default') {
        counts[cat] = books.filter(
          b => !b.genre || b.genre === 'Default' || b.genre === 'Uncategorized',
        ).length;
      } else {
        counts[cat] = books.filter(
          b => b.genre?.toLowerCase() === cat.toLowerCase(),
        ).length;
      }
    });
    return counts;
  }, [categories, books]);

  const visible = useMemo(
    () =>
      filterBooks(
        books,
        query,
        'all',
        'all',
        sort,
        selectedCategory,
      ),
    [books, query, sort, selectedCategory],
  );

  const selectedIds = books
    .filter(book => selected.has(book.id))
    .map(book => book.id);

  function toggle(id: string) {
    setSelected(current => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function details(book: Book) {
    navigation.navigate('BookDetails', { bookId: book.id });
  }

  function confirmRemove(ids: string[]) {
    if (!ids.length || removing) return;
    Alert.alert(
      'Remove ' + ids.length + ' book(s)?',
      'Private copies, prepared text and reading locations will be deleted. Original files and the voice model stay untouched.',
      [
        { text: 'Keep books', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            setRemoving(true);
            const failed: string[] = [];
            for (const id of ids) {
              try {
                await removeBook(id);
              } catch {
                failed.push(id);
              }
            }
            setSelected(new Set(failed));
            setSelecting(failed.length > 0);
            setRemoving(false);
            if (failed.length) {
              Alert.alert(
                'Some books could not be removed',
                'Retry the selected books.',
              );
            }
          },
        },
      ],
    );
  }

  return (
    <Screen scroll={false}>
      <LibrarySortMenu
        visible={sortOpen}
        value={sort}
        onSelect={setSort}
        onClose={() => setSortOpen(false)}
      />

      {/* New Category Creation Modal */}
      <Modal
        visible={newCategoryModalOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setNewCategoryModalOpen(false)}
      >
        <Pressable
          style={styles.modalOverlay}
          onPress={() => setNewCategoryModalOpen(false)}
        >
          <Pressable
            style={[
              styles.modalCard,
              { backgroundColor: colors.surface, borderColor: colors.border },
            ]}
            onPress={e => e.stopPropagation()}
          >
            <Text style={[styles.modalTitle, { color: colors.ink }]}>
              New Category
            </Text>
            <Text style={[styles.modalSubtitle, { color: colors.inkMuted }]}>
              Enter a category name to organize your library (e.g. Fantasy, Horror, Manga).
            </Text>
            <TextInput
              accessibilityLabel="Category name input"
              autoFocus
              placeholder="Category name…"
              placeholderTextColor={colors.inkMuted}
              value={newCategoryInput}
              onChangeText={setNewCategoryInput}
              style={[
                styles.modalInput,
                {
                  color: colors.ink,
                  borderColor: colors.border,
                  backgroundColor: colors.canvas,
                },
              ]}
            />
            <View style={styles.modalActions}>
              <AppButton
                label="Cancel"
                variant="ghost"
                onPress={() => setNewCategoryModalOpen(false)}
                style={styles.modalBtn}
              />
              <AppButton
                label="Create"
                disabled={!newCategoryInput.trim()}
                onPress={async () => {
                  const trimmed = newCategoryInput.trim();
                  if (trimmed) {
                    await addCategory(trimmed);
                    setSelectedCategory(trimmed);
                    setNewCategoryModalOpen(false);
                  }
                }}
                style={styles.modalBtn}
              />
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal visible={showFilters} transparent animationType="slide" onRequestClose={() => setShowFilters(false)}>
        <View style={styles.filtersOverlay}>
          <Pressable
            accessibilityLabel="Close library filters"
            onPress={() => setShowFilters(false)}
            style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }]}
          />
          <View style={[styles.filtersSheet, { backgroundColor: colors.surfaceElevated }]}>
            <View style={styles.topRow}>
              <Text style={[typography.sectionTitle, { color: colors.ink }]}>Library filters</Text>
              <IconButton icon={X} label="Close filters" onPress={() => setShowFilters(false)} />
            </View>
            <AppButton
              label={`Sort · ${sorts.find(item => item.value === sort)?.label ?? 'Recent'}`}
              variant="secondary"
              onPress={() => {
                setShowFilters(false);
                setSortOpen(true);
              }}
            />
            <Text style={[typography.label, { color: colors.inkMuted }]}>Category</Text>
            <ScrollView style={styles.categoryList} keyboardShouldPersistTaps="handled">
              {['all', ...categories.filter(category => category.toLowerCase() !== 'all')].map(category => {
                const isSelected = selectedCategory.toLowerCase() === category.toLowerCase();
                return (
                  <Pressable
                    key={category}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    onPress={() => {
                      setSelectedCategory(category);
                      setShowFilters(false);
                    }}
                    onLongPress={category === 'all' || category.toLowerCase() === 'default' ? undefined : () => {
                      Alert.alert('Delete category?', category, [
                        { text: 'Cancel', style: 'cancel' },
                        { text: 'Delete', style: 'destructive', onPress: async () => {
                          await deleteCategory(category);
                          if (isSelected) setSelectedCategory('all');
                        } },
                      ]);
                    }}
                    style={[styles.categoryChoice, isSelected && { backgroundColor: colors.brandSoft }]}
                  >
                    <Text style={[typography.label, { color: isSelected ? colors.brand : colors.ink }]}>
                      {category === 'all' ? 'All books' : category}
                    </Text>
                    <Text style={[typography.small, { color: colors.inkMuted }]}>
                      {category === 'all' ? books.length : categoryCounts[category] ?? 0}
                    </Text>
                  </Pressable>
                );
              })}
            </ScrollView>
            <AppButton
              label="New category"
              icon={Plus}
              variant="ghost"
              onPress={() => {
                setShowFilters(false);
                setNewCategoryInput('');
                setNewCategoryModalOpen(true);
              }}
            />
            {books.length > 0 && (
              <AppButton
                label={selecting ? 'Done selecting' : 'Select books'}
                variant="secondary"
                onPress={() => {
                  setSelecting(!selecting);
                  setSelected(new Set());
                  setShowFilters(false);
                }}
              />
            )}
          </View>
        </View>
      </Modal>

      <FlatList
        key={listView ? 'list' : columns}
        numColumns={columns}
        data={visible}
        keyExtractor={item => item.id}
        contentContainerStyle={styles.content}
        columnWrapperStyle={columns > 1 ? styles.row : undefined}
        keyboardShouldPersistTaps="handled"
        refreshing={loading}
        onRefresh={refresh}
        initialNumToRender={8}
        maxToRenderPerBatch={8}
        windowSize={5}
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={styles.topRow}>
              <Text style={[styles.title, { color: colors.ink }]}>Library</Text>
              <View style={styles.headerActions}>
                <IconButton
                  icon={showSearch ? X : Search}
                  label={showSearch ? 'Close search' : 'Search library'}
                  onPress={() => {
                    if (showSearch) setQuery('');
                    setShowSearch(!showSearch);
                  }}
                />
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Add a book"
                  onPress={() => navigation.navigate('ImportBook')}
                  style={[styles.addButton, { backgroundColor: colors.action }]}
                >
                  <Plus size={24} color={colors.onAction} />
                </Pressable>
              </View>
            </View>
            {showSearch ? (
              <View style={[styles.search, { backgroundColor: colors.surfaceMuted }]}>
                <Search size={18} color={colors.inkMuted} />
                <TextInput
                  autoFocus
                  accessibilityLabel="Search books or authors"
                  placeholder="Search books"
                  placeholderTextColor={colors.inkMuted}
                  value={query}
                  onChangeText={setQuery}
                  style={[styles.input, { color: colors.ink }]}
                />
              </View>
            ) : null}

            {featured ? (
              <View style={[styles.feature, styles.featureDark]}>
                <View style={[styles.featureOrbit, { backgroundColor: featured.cover.accent }]} />
                <View style={styles.featureArt} pointerEvents="none">
                  <BookCover book={featured} width={Math.min(162, (width - 40) * 0.39)} height={218} cornerRadius={14} />
                </View>
                <View style={styles.featureCopy}>
                  <Text style={styles.featureLabel}>{featured.lastOpenedAt ? 'Continue reading' : 'Ready to read'}</Text>
                  <Text style={styles.featureTitle} numberOfLines={3}>{featured.title}</Text>
                  <Text style={styles.featureAuthor} numberOfLines={1}>{featured.author}</Text>
                  <BookProgress book={featured} dark />
                  <View style={styles.featureActions}>
                    <AppButton
                      label="Read"
                      onPress={() => navigation.navigate('Reader', { bookId: featured.id, mode: 'read' })}
                    />
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Listen to ${featured.title}`}
                      onPress={() => navigation.navigate('Reader', { bookId: featured.id, mode: 'audiobook' })}
                      style={styles.featureListen}
                    >
                      <Headphones size={20} color="#F7F8FA" />
                    </Pressable>
                  </View>
                </View>
              </View>
            ) : null}

            {!!books.length && !selecting && !showSearch && <ReadingStats books={books} />}
            <View style={styles.tools}>
              <View style={styles.shelfCopy}>
                <Text style={[typography.sectionTitle, { color: colors.ink }]} numberOfLines={1}>
                  {selectedCategory === 'all' ? 'Your books' : selectedCategory}
                </Text>
                <Text style={[typography.small, { color: colors.inkMuted }]}>
                  {visible.length} {visible.length === 1 ? 'book' : 'books'}
                </Text>
              </View>
              {books.length > 1 && <Pressable accessibilityRole="button" accessibilityLabel="Recently added"
                accessibilityState={{selected: sort === 'added'}} onPress={() => setSort(sort === 'added' ? 'recent' : 'added')}
                style={{paddingHorizontal: 10, paddingVertical: 9, borderRadius: 16, backgroundColor: sort === 'added' ? colors.brandSoft : colors.surfaceMuted}}>
                <Text style={{fontSize: 12, fontWeight: '600', color: colors.ink}}>Newest</Text>
              </Pressable>}
              <IconButton icon={SlidersHorizontal} label="Filter and sort books" onPress={() => setShowFilters(true)} />
              <IconButton
                icon={listView ? Grid2X2 : List}
                label={listView ? 'Show grid view' : 'Show list view'}
                onPress={() => setListView(!listView)}
              />
            </View>

            {categories.length > 0 && books.length > 0 ? (
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.quickFilterRow}
              >
                {['all', ...categories.filter(c => c.toLowerCase() !== 'all')].map(cat => {
                  const active = selectedCategory.toLowerCase() === cat.toLowerCase();
                  return (
                    <Pressable
                      key={cat}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => setSelectedCategory(cat)}
                      style={[
                        styles.quickFilterChip,
                        {
                          backgroundColor: active ? colors.brandSoft : colors.surface,
                          borderColor: active ? colors.brand : colors.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.quickFilterText,
                          { color: active ? colors.brand : colors.inkMuted },
                        ]}
                      >
                        {cat === 'all' ? 'All' : cat}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            ) : null}

            {selecting ? (
              <AppButton
                label={'Remove selected · ' + selectedIds.length}
                variant="secondary"
                disabled={!selectedIds.length}
                loading={removing}
                onPress={() => confirmRemove(selectedIds)}
              />
            ) : null}

            {error ? (
              <>
                <Text style={{ color: colors.danger }}>{error}</Text>
                <AppButton
                  label="Reload library"
                  variant="secondary"
                  onPress={refresh}
                />
              </>
            ) : null}
          </View>
        }
        renderItem={({ item }) => (
          <BookCard
            book={item}
            width={cardWidth}
            compact={listView}
            selected={selected.has(item.id)}
            selecting={selecting && !item.isSample}
            onPress={() =>
              selecting && !item.isSample ? toggle(item.id) : details(item)
            }
          />
        )}
        ListEmptyComponent={
          <View style={styles.empty}>
            {!books.length && !loading ? <BookOpen size={34} color={colors.brand} /> : null}
            <Text
              style={[
                styles.subtitle,
                styles.emptyTitle,
                { color: colors.ink },
              ]}
            >
              {loading
                ? 'Opening your library…'
                : books.length
                ? 'No matching books'
                : 'No books yet'}
            </Text>
            <Text style={[styles.small, styles.emptyBody, { color: colors.inkMuted }]}>
              {books.length
                ? query.trim()
                  ? 'No books match your search.'
                  : 'No books in this category yet.'
                : 'Import an EPUB, text-based PDF or TXT to build your offline library.'}
            </Text>
            {books.length ? (
              <AppButton
                label={query ? 'Clear search' : 'Show all books'}
                variant="ghost"
                onPress={() => {
                  setQuery('');
                  setSelectedCategory('all');
                }}
              />
            ) : (
              <AppButton
                label="Import book"
                icon={Plus}
                onPress={() => navigation.navigate('ImportBook')}
              />
            )}
          </View>
        }
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 24 },
  header: { gap: 16, marginBottom: 16 },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  addButton: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center' },
  row: { gap: 12, marginBottom: 18 },
  title: typography.display,
  subtitle: typography.sectionTitle,
  small: typography.small,
  search: {
    flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 14, borderRadius: 16,
  },
  input: { ...typography.body, flex: 1, minHeight: 48 },
  feature: { borderRadius: 24, overflow: 'hidden', minHeight: 230, justifyContent: 'center', padding: 20 },
  featureDark: { backgroundColor: '#24243D' },
  featureOrbit: { position: 'absolute', right: '-14%', top: '-18%', width: '71%', aspectRatio: 1, borderRadius: 200, opacity: 0.16 },
  featureArt: { position: 'absolute', right: 12, bottom: 11 },
  featureCopy: { width: '56%', alignItems: 'flex-start' },
  featureLabel: { color: '#C8CDDE', fontWeight: '700', fontSize: 13 },
  featureTitle: { color: '#F7F8FA', fontWeight: '800', fontSize: 27, lineHeight: 29, letterSpacing: -1, marginTop: 8 },
  featureAuthor: { color: '#D3D6E4', fontSize: 12, marginTop: 7, maxWidth: '100%' },
  featureActions: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 15 },
  featureListen: { width: 48, height: 48, borderRadius: 24, backgroundColor: '#3A3A54', alignItems: 'center', justifyContent: 'center' },
  tools: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 4 },
  quickFilterRow: { gap: 8, paddingVertical: 2 },
  quickFilterChip: { paddingHorizontal: 13, paddingVertical: 6, borderRadius: radius.pill, borderWidth: 1 },
  quickFilterText: { fontSize: 12.5, fontWeight: '600' },
  shelfCopy: { flex: 1, gap: 2 },
  empty: { gap: 12, paddingVertical: 38, alignItems: 'center' },
  emptyTitle: { textAlign: 'center' },
  emptyBody: { textAlign: 'center', maxWidth: 300 },
  filtersOverlay: { flex: 1, justifyContent: 'flex-end' },
  filtersSheet: { maxHeight: '86%', borderTopLeftRadius: 28, borderTopRightRadius: 28, padding: 20, paddingBottom: 36, gap: 10 },
  categoryList: { flexGrow: 0 },
  categoryChoice: { minHeight: 46, paddingHorizontal: 12, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.65)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: spacing.lg,
  },
  modalCard: {
    width: '100%',
    maxWidth: 380,
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.lg,
    gap: spacing.md,
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  modalSubtitle: {
    fontSize: 13,
    lineHeight: 18,
  },
  modalInput: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: 12,
    fontSize: 15,
  },
  modalActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  modalBtn: {
    minWidth: 90,
  },
});
