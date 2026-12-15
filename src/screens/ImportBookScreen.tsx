import React, { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import {
  BookOpen,
  Check,
  FileText,
  Folder,
  Headphones,
  Plus,
  Sparkles,
  X,
} from 'lucide-react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppButton } from '../components/AppButton';
import { useAppTheme } from '../theme/ThemeProvider';
import { radius, spacing, typography } from '../theme/tokens';
import { useLibrary } from '../state/LibraryProvider';
import { formatBookBytes } from '../services/bookLibrary';
import type { RootStackParamList } from '../types/navigation';
import type { BookSelection } from '../types/library';

function previewTitleFromSelection(name: string): string {
  const stem = name
    .replace(/\.(epub|pdf|txt)$/i, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s*\[[^[\]]{2,80}]\s*$/, '')
    .replace(/^#\d+(?:\.\d+)?\s+/, '')
    .trim();
  const articleMatch = stem.match(/^(.+),\s+(The|An|A)$/i);
  if (articleMatch) {
    return `${articleMatch[2]} ${articleMatch[1]}`.trim();
  }
  return stem || name;
}

export function ImportBookScreen() {
  const { colors } = useAppTheme();
  const navigation = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {
    books,
    error,
    categories,
    addCategory,
    importProgress,
    chooseBookSelection,
    importBookSelection,
    cancelImport,
    clearImportResult,
  } = useLibrary();

  const [file, setFile] = useState<BookSelection | null>(null);
  const [category, setCategory] = useState('Default');
  const [picking, setPicking] = useState(false);
  const [importedId, setImportedId] = useState<string>();
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategory, setNewCategory] = useState('');
  const [categoryError, setCategoryError] = useState(false);

  const copying = ['copying', 'checking', 'cancelling'].includes(importProgress.phase);
  const busy = picking || copying;
  const complete = !!importedId && importProgress.phase === 'complete';
  const copyPercent = Math.round(importProgress.progress * 100);

  const liveImportedBook = useMemo(
    () => (importedId ? books.find(item => item.id === importedId) : undefined),
    [books, importedId],
  );
  const isScanning =
    complete &&
    (liveImportedBook?.importState === 'queued' ||
      liveImportedBook?.importState === 'parsing');
  const isReady = complete && !!liveImportedBook?.parserVersion;
  const scanPercent = Math.round(liveImportedBook?.preparationProgress ?? 0);

  function dismiss() {
    if (busy) return;
    clearImportResult();
    navigation.goBack();
  }

  async function pickFile() {
    setPicking(true);
    clearImportResult();
    try {
      const selection = await chooseBookSelection();
      if (selection) {
        setFile(selection);
        setImportedId(undefined);
      }
    } finally {
      setPicking(false);
    }
  }

  async function addBook() {
    if (!file || busy) return;
    const book = await importBookSelection(file, category);
    if (book) setImportedId(book.id);
  }

  async function createCategory() {
    const label = newCategory.trim();
    if (!label) return;
    try {
      await addCategory(label);
      setCategory(label);
      setNewCategory('');
      setAddingCategory(false);
      setCategoryError(false);
    } catch {
      setCategoryError(true);
    }
  }

  const fileExtension = file?.name.split('.').pop()?.toUpperCase() || 'BOOK';

  return (
    <KeyboardAvoidingView behavior="height" style={styles.screen}>
      <Pressable
        accessibilityLabel="Dismiss import"
        accessibilityRole="button"
        onPress={dismiss}
        style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay }]}
      />
      <SafeAreaView
        edges={['bottom']}
        style={[styles.sheet, { backgroundColor: colors.surfaceElevated }]}
      >
        <View style={[styles.handle, { backgroundColor: colors.inkMuted }]} />
        <ScrollView
          keyboardShouldPersistTaps="handled"
          bounces={false}
          contentContainerStyle={styles.content}
        >
          <View style={styles.header}>
            <View style={styles.headerCopy}>
              <Text style={[typography.sectionTitle, { color: colors.ink }]}>
                {isReady
                  ? 'Book ready'
                  : isScanning
                  ? 'Scanning book'
                  : 'Add a book'}
              </Text>
              <Text style={[typography.small, { color: colors.inkMuted }]}>
                {isReady
                  ? 'Chapters, text, and cover are prepared offline'
                  : isScanning
                  ? 'Extracting chapters and preparing offline text'
                  : 'Private on-device import with automatic text scan'}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close import"
              accessibilityState={{ disabled: busy }}
              disabled={busy}
              onPress={dismiss}
              style={styles.close}
            >
              <X size={22} color={colors.ink} />
            </Pressable>
          </View>

          {!file ? (
            <View
              style={[
                styles.dropCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <View style={[styles.dropIcon, { backgroundColor: colors.brandSoft }]}>
                <Sparkles size={24} color={colors.brand} />
              </View>
              <Text style={[typography.title, { color: colors.ink }]}>
                Import EPUB, PDF, or TXT
              </Text>
              <Text style={[typography.small, styles.dropHint, { color: colors.inkMuted }]}>
                Books stay stored privately on your phone and scan automatically for reading and Kokoro AI narration.
              </Text>
              <View style={styles.formatRow}>
                {['EPUB', 'PDF', 'TXT'].map(fmt => (
                  <View
                    key={fmt}
                    style={[
                      styles.formatPill,
                      { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
                    ]}
                  >
                    <Text style={[styles.formatPillText, { color: colors.inkMuted }]}>
                      {fmt}
                    </Text>
                  </View>
                ))}
              </View>
            </View>
          ) : (
            <View
              style={[
                styles.fileCard,
                { backgroundColor: colors.surface, borderColor: colors.border },
              ]}
            >
              <View style={styles.fileIcon}>
                <FileText size={22} color="#FFFFFF" />
              </View>
              <View style={styles.flex}>
                <Text style={[typography.label, { color: colors.ink }]} numberOfLines={2}>
                  {liveImportedBook?.title ?? previewTitleFromSelection(file.name)}
                </Text>
                <Text style={[typography.small, { color: colors.inkMuted }]} numberOfLines={1}>
                  {fileExtension}
                  {file.size > 0 ? ` · ${formatBookBytes(file.size)}` : ''}
                  {liveImportedBook?.author && liveImportedBook.author !== 'Unknown author'
                    ? ` · ${liveImportedBook.author}`
                    : ''}
                </Text>
              </View>
              {!complete && !copying && (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Change file"
                  disabled={busy}
                  onPress={pickFile}
                  style={styles.changeBtn}
                >
                  <Text style={[typography.label, { color: colors.brand }]}>Change</Text>
                </Pressable>
              )}
            </View>
          )}

          {file && !complete && !copying && (
            <View style={styles.categorySection}>
              <View style={styles.categoryHeader}>
                <View style={styles.categoryTitleRow}>
                  <Folder size={15} color={colors.inkMuted} />
                  <Text style={[styles.sectionEyebrow, { color: colors.inkMuted }]}>
                    CATEGORY
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="New category"
                  onPress={() => setAddingCategory(!addingCategory)}
                >
                  <Text style={[styles.newCategoryLink, { color: colors.brand }]}>
                    {addingCategory ? 'Done' : '+ New'}
                  </Text>
                </Pressable>
              </View>

              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.categoryChips}
              >
                {categories.map(item => {
                  const selected = item === category;
                  return (
                    <Pressable
                      key={item}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      onPress={() => setCategory(item)}
                      style={[
                        styles.categoryChip,
                        {
                          backgroundColor: selected
                            ? colors.brandSoft
                            : colors.surfaceMuted,
                          borderColor: selected ? colors.brand : colors.border,
                        },
                      ]}
                    >
                      <Text
                        style={[
                          styles.categoryChipText,
                          { color: selected ? colors.brand : colors.ink },
                        ]}
                      >
                        {item}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>

              {addingCategory && (
                <View style={[styles.create, { backgroundColor: colors.surfaceMuted }]}>
                  <TextInput
                    accessibilityLabel="New category name"
                    autoFocus
                    placeholder="Category name (e.g. Fantasy)"
                    placeholderTextColor={colors.inkMuted}
                    value={newCategory}
                    onChangeText={setNewCategory}
                    onSubmitEditing={createCategory}
                    style={[styles.input, { color: colors.ink }]}
                  />
                  <AppButton
                    label="Create"
                    disabled={!newCategory.trim()}
                    onPress={createCategory}
                  />
                </View>
              )}
              {categoryError && (
                <Text style={{ color: colors.danger }}>
                  Could not create the category.
                </Text>
              )}
            </View>
          )}

          {(copying || complete || error) && (
            <View
              style={[
                styles.statusCard,
                {
                  backgroundColor: colors.surface,
                  borderColor: error ? colors.danger : colors.border,
                },
              ]}
              accessibilityLiveRegion="polite"
            >
              <View style={styles.statusHeader}>
                {copying || isScanning ? (
                  <ActivityIndicator size="small" color={colors.brand} />
                ) : (
                  <Check size={17} color={colors.brand} />
                )}
                <Text
                  style={[
                    typography.label,
                    styles.flex,
                    { color: error ? colors.danger : colors.ink },
                  ]}
                >
                  {error
                    ? error
                    : copying
                    ? `${importProgress.message}${copyPercent > 0 ? ` · ${copyPercent}%` : ''}`
                    : isReady
                    ? 'Ready to read & listen'
                    : isScanning
                    ? `${liveImportedBook?.preparationMessage ?? 'Scanning chapters & text'} · ${scanPercent}%`
                    : importProgress.message}
                </Text>
              </View>

              {(copying || isScanning) && (
                <View style={[styles.progressTrack, { backgroundColor: colors.surfaceMuted }]}>
                  <View
                    style={[
                      styles.progressFill,
                      {
                        backgroundColor: colors.listen,
                        width: `${copying ? Math.max(8, copyPercent) : Math.max(8, scanPercent)}%`,
                      },
                    ]}
                  />
                </View>
              )}
            </View>
          )}

          {copying ? (
            <AppButton
              label="Stop import"
              variant="secondary"
              disabled={importProgress.phase === 'cancelling'}
              onPress={cancelImport}
            />
          ) : complete && importedId ? (
            <View style={styles.completeActions}>
              {isReady && (
                <View style={styles.quickActionRow}>
                  <AppButton
                    label="Read now"
                    icon={BookOpen}
                    onPress={() =>
                      navigation.replace('Reader', {
                        bookId: importedId,
                        mode: 'read',
                      })
                    }
                    style={styles.flex}
                  />
                  <AppButton
                    label="Listen"
                    icon={Headphones}
                    variant="secondary"
                    onPress={() =>
                      navigation.replace('Reader', {
                        bookId: importedId,
                        mode: 'audiobook',
                      })
                    }
                    style={styles.flex}
                  />
                </View>
              )}
              <AppButton
                label="Open imported book"
                variant={isReady ? 'ghost' : 'primary'}
                onPress={() =>
                  navigation.replace('BookDetails', { bookId: importedId })
                }
              />
            </View>
          ) : file ? (
            <AppButton
              label="Add to library"
              icon={Plus}
              disabled={busy}
              onPress={addBook}
            />
          ) : (
            <AppButton
              label="Choose file"
              icon={Plus}
              loading={picking}
              onPress={pickFile}
            />
          )}

          <Text style={[typography.small, styles.footer, { color: colors.inkMuted }]}>
            100% offline · Stored privately on this device
          </Text>
        </ScrollView>
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, justifyContent: 'flex-end' },
  sheet: { maxHeight: '88%', borderTopLeftRadius: 28, borderTopRightRadius: 28 },
  handle: {
    alignSelf: 'center',
    opacity: 0.4,
    width: 42,
    height: 4,
    borderRadius: 4,
    marginTop: 10,
  },
  content: { paddingHorizontal: 22, paddingTop: 10, paddingBottom: 20, gap: 14 },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 },
  headerCopy: { flex: 1, gap: 2 },
  close: {
    width: 42,
    height: 42,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: -8,
  },
  dropCard: {
    borderRadius: radius.lg,
    borderWidth: 1,
    padding: spacing.lg,
    alignItems: 'center',
    gap: 8,
  },
  dropIcon: {
    width: 50,
    height: 50,
    borderRadius: 25,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  dropHint: { textAlign: 'center', maxWidth: 300, lineHeight: 18 },
  formatRow: { flexDirection: 'row', gap: 8, marginTop: 6 },
  formatPill: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  formatPillText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.5 },
  fileCard: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    borderRadius: radius.md,
    borderWidth: 1,
    padding: 12,
  },
  fileIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    backgroundColor: '#4941BC',
    alignItems: 'center',
    justifyContent: 'center',
  },
  flex: { flex: 1 },
  changeBtn: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 6 },
  categorySection: { gap: 8 },
  categoryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  categoryTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  sectionEyebrow: { fontSize: 11, fontWeight: '800', letterSpacing: 0.9 },
  newCategoryLink: { fontSize: 13, fontWeight: '700' },
  categoryChips: { gap: 8, paddingVertical: 2 },
  categoryChip: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: radius.pill,
    borderWidth: 1,
  },
  categoryChipText: { fontSize: 13, fontWeight: '600' },
  create: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: 14,
    padding: 6,
  },
  input: { minHeight: 44, flex: 1, paddingHorizontal: 8, ...typography.body },
  statusCard: {
    borderRadius: radius.md,
    borderWidth: 1,
    padding: 12,
    gap: 8,
  },
  statusHeader: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  progressTrack: {
    height: 6,
    borderRadius: radius.pill,
    overflow: 'hidden',
  },
  progressFill: { height: '100%', borderRadius: radius.pill },
  completeActions: { gap: 10 },
  quickActionRow: { flexDirection: 'row', gap: 10 },
  footer: { textAlign: 'center' },
});
