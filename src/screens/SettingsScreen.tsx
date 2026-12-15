import React, {useCallback, useEffect, useState} from 'react';
import {Modal, Pressable, StyleSheet, Switch, Text, View} from 'react-native';
import {
  Accessibility,
  BookOpenText,
  ChevronRight,
  Database,
  Gauge,
  HardDrive,
  Info,
  Minus,
  Moon,
  PlayCircle,
  Plus,
  Smartphone,
  Sun,
  X,
} from 'lucide-react-native';
import {useNavigation} from '@react-navigation/native';
import type {NativeStackNavigationProp} from '@react-navigation/native-stack';
import {Screen} from '../components/Screen';
import {useAppTheme} from '../theme/ThemeProvider';
import {radius, spacing, typography, ThemePreference} from '../theme/tokens';
import type {RootStackParamList} from '../types/navigation';
import {useModelDownload} from '../state/ModelDownloadProvider';
import {useNarrationEngine} from '../state/NarrationEngineProvider';
import {useNarrationPlayer} from '../state/NarrationPlayerProvider';
import type {PerformanceMode} from '../services/narrationEngine';
import {VoicePickerModal} from '../components/VoicePickerModal';
import {ReaderFontPicker} from '../components/ReaderFontPicker';
import {
  DEFAULT_EXPRESSIONS,
  DEFAULT_VOICES,
  defaultNarrationPreferences,
  narrationPipelineService,
  type ExpressionPreset,
  type NarrationPreferences,
  type VoiceProfile,
} from '../services/narrationPipeline';
import {
  defaultReaderPreferences,
  readerPreferencesRepository,
  type ReaderPreferences,
} from '../services/readerPreferences';
import {
  getReaderFontOption,
  resolveReaderFontFamily,
} from '../services/readerFonts';

type PreferenceAction = 'voicePicker' | 'reading' | 'accessibility';

const baseRows: {
  icon: any;
  title: string;
  subtitle: string;
  route?: keyof RootStackParamList;
  action?: PreferenceAction;
}[] = [
  {icon: BookOpenText, title: 'Reading preferences', subtitle: 'Font, spacing, sentence highlight', action: 'reading'},
  {icon: Accessibility, title: 'Accessibility', subtitle: 'Contrast, motion and larger controls', action: 'accessibility'},
  {icon: PlayCircle, title: 'Voice & playback', subtitle: 'Voice, speed and expression', action: 'voicePicker'},
  {icon: Gauge, title: 'Offline voice', subtitle: 'Download and test your narrator', route: 'ModelSetup'},
  {icon: HardDrive, title: 'Storage', subtitle: 'Manage book files and audio', route: 'Storage'},
  {icon: Database, title: 'Backup & restore', subtitle: 'Save or restore your library with Google Drive', route: 'BackupRestore'},
  {icon: Info, title: 'Privacy & about', subtitle: 'Local processing and licenses', route: 'PrivacyAbout'},
];

export function SettingsScreen() {
  const {colors, preference, setPreference, accessibility, setAccessibility} =
    useAppTheme();
  const highContrastText = accessibility?.highContrastText ?? false;
  const largerControls = accessibility?.largerControls ?? false;
  const reduceMotion = accessibility?.reduceMotion ?? false;
  const navigation =
    useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const {status: modelStatus} = useModelDownload();
  const {
    status: voiceStatus,
    setPerformanceMode,
    refresh: refreshEngineStatus,
  } = useNarrationEngine();
  const {playerState} = useNarrationPlayer();

  const [showVoicePicker, setShowVoicePicker] = useState(false);
  const [showReadingModal, setShowReadingModal] = useState(false);
  const [showAccessibilityModal, setShowAccessibilityModal] = useState(false);
  const [voices, setVoices] = useState<VoiceProfile[]>(DEFAULT_VOICES);
  const [expressions, setExpressions] =
    useState<ExpressionPreset[]>(DEFAULT_EXPRESSIONS);
  const [narratorPrefs, setNarratorPrefs] = useState<NarrationPreferences>(
    defaultNarrationPreferences,
  );
  const [readerPrefs, setReaderPrefs] = useState<ReaderPreferences>(
    defaultReaderPreferences,
  );

  const loadSettingsState = useCallback(async () => {
    try {
      const [prefs, catalog, reader] = await Promise.all([
        narrationPipelineService.getPreferences(),
        narrationPipelineService.getCuratedVoices(),
        readerPreferencesRepository.get(),
      ]);
      setNarratorPrefs(prefs);
      setVoices(catalog.voices);
      setExpressions(catalog.expressions);
      setReaderPrefs(reader);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadSettingsState();
  }, [loadSettingsState]);

  useEffect(() => {
    const unsubscribe = navigation.addListener?.('focus', () => {
      loadSettingsState();
      refreshEngineStatus().catch(() => undefined);
    });
    return unsubscribe;
  }, [navigation, loadSettingsState, refreshEngineStatus]);

  useEffect(() => {
    if (playerState.bookId) return;
    if (playerState.voiceId || playerState.expression || typeof playerState.speed === 'number') {
      setNarratorPrefs(current => ({
        voiceId: (playerState.voiceId as NarrationPreferences['voiceId']) || current.voiceId,
        expression: playerState.expression || current.expression,
        multiVoice:
          typeof playerState.multiVoice === 'boolean'
            ? playerState.multiVoice
            : current.multiVoice,
        speed: playerState.speed || current.speed,
      }));
    }
  }, [playerState.bookId, playerState.expression, playerState.multiVoice, playerState.speed, playerState.voiceId]);

  const activeVoiceProfile = voices.find(v => v.id === narratorPrefs.voiceId);
  const activeVoiceName = activeVoiceProfile?.name.split(' ')[0] ?? 'Heart';
  const activeExpressionName =
    expressions.find(e => e.id === narratorPrefs.expression)?.name ?? 'Natural';
  const activeSpeedLabel = `${(narratorPrefs.speed || 1.0).toFixed(2).replace(/\.?0+$/, '')}×`;
  const dialogueSummary = narratorPrefs.multiVoice ? ' · Dialogue Cast' : '';

  const readingSubtitle = `${getReaderFontOption(readerPrefs.fontFamily).label} · ${readerPrefs.fontSize}pt · ${readerPrefs.lineHeight.toFixed(1)}× spacing`;

  const accessibilityFlags: string[] = [];
  if (highContrastText) accessibilityFlags.push('High contrast');
  if (largerControls) accessibilityFlags.push('Larger controls');
  if (reduceMotion) accessibilityFlags.push('Reduce motion');
  const accessibilitySubtitle =
    accessibilityFlags.length > 0
      ? accessibilityFlags.join(' · ')
      : 'Standard contrast, standard controls';

  const rows = baseRows.map(row => {
    if (row.action === 'voicePicker') {
      return {
        ...row,
        subtitle: `Voice: ${activeVoiceName} · ${activeExpressionName} · ${activeSpeedLabel}${dialogueSummary}`,
      };
    }
    if (row.action === 'reading') {
      return {...row, subtitle: readingSubtitle};
    }
    if (row.action === 'accessibility') {
      return {...row, subtitle: accessibilitySubtitle};
    }
    if (row.route === 'ModelSetup' && modelStatus.state === 'ready') {
      return {...row, subtitle: 'Installed · Test your narrator'};
    }
    return row;
  });

  const updateReaderPrefs = async (patch: Partial<ReaderPreferences>) => {
    const saved = await readerPreferencesRepository.set({
      ...readerPrefs,
      ...patch,
    });
    setReaderPrefs(saved);
  };

  const themes: {value: ThemePreference; label: string; icon: typeof Sun}[] = [
    {value: 'system', label: 'System', icon: Smartphone},
    {value: 'light', label: 'Light', icon: Sun},
    {value: 'dark', label: 'Dark', icon: Moon},
  ];
  const modes: {value: PerformanceMode; label: string; detail: string}[] = [
    {value: 'battery', label: 'Battery', detail: 'Cooler'},
    {value: 'balanced', label: 'Balanced', detail: 'Recommended'},
    {value: 'quality', label: 'Quality', detail: 'More detail'},
  ];

  return (
    <Screen contentStyle={styles.content}>
      <Text style={[styles.pageTitle, {color: colors.ink}]}>Settings</Text>

      <View style={[styles.themeCard, {backgroundColor: colors.surfaceMuted}]}>
        {themes.map(theme => {
          const Icon = theme.icon;
          const selected = preference === theme.value;
          return (
            <Pressable
              key={theme.value}
              accessibilityRole="radio"
              accessibilityState={{selected}}
              onPress={() => setPreference(theme.value)}
              style={[
                styles.themeOption,
                selected && {backgroundColor: colors.brandSoft},
              ]}>
              <Icon size={20} color={selected ? colors.brand : colors.inkMuted} />
              <Text style={[styles.themeText, {color: selected ? colors.brand : colors.ink}]}>
                {theme.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {[
        { label: 'Reading & audio', items: rows.filter(row => row.action || row.route === 'ModelSetup') },
        { label: 'App data', items: rows.filter(row => !row.action && row.route !== 'ModelSetup') },
      ].map(group => (
        <View key={group.label}>
          <Text style={[styles.sectionLabel, {color: colors.inkMuted}]}>{group.label}</Text>
          {group.items.map(row => {
            const Icon = row.icon;
            return (
              <Pressable
                key={row.title}
                accessibilityRole="button"
                accessibilityLabel={row.action === 'voicePicker' ? 'Kokoro Voice configuration' : undefined}
                onPress={() => {
                  if (row.action === 'voicePicker') setShowVoicePicker(true);
                  else if (row.action === 'reading') setShowReadingModal(true);
                  else if (row.action === 'accessibility') setShowAccessibilityModal(true);
                  else if (row.route === 'ModelSetup') navigation.navigate('ModelSetup');
                  else if (row.route === 'Storage') navigation.navigate('Storage');
                  else if (row.route === 'BackupRestore') navigation.navigate('BackupRestore');
                  else if (row.route === 'PrivacyAbout') navigation.navigate('PrivacyAbout');
                }}
                style={({pressed}) => [styles.row, largerControls && styles.rowLarge, {opacity: pressed ? 0.72 : 1}]}
              >
                <Icon size={21} color={colors.ink} />
                <View style={styles.rowCopy}>
                  <Text style={[styles.rowTitle, {color: colors.ink}]}>{row.title}</Text>
                  <Text style={[styles.rowSubtitle, {color: colors.inkMuted}]}>{row.subtitle}</Text>
                </View>
                <ChevronRight size={19} color={colors.inkMuted} />
              </Pressable>
            );
          })}
        </View>
      ))}

      <View style={[styles.modeCard, {backgroundColor: colors.surface}]}>
        <Text style={[styles.modeTitle, {color: colors.ink}]}>Performance Mode</Text>
        <Text style={[styles.modeBody, {color: colors.inkMuted}]}>
          Balanced works best for most phones. A mode change applies to the next sentence.
        </Text>
        <View style={[styles.modeOptions, {backgroundColor: colors.surfaceMuted}]}>
          {modes.map(mode => {
            const selected = voiceStatus.performanceMode === mode.value;
            return (
              <Pressable
                key={mode.value}
                accessibilityRole="radio"
                accessibilityState={{selected}}
                onPress={() => setPerformanceMode(mode.value)}
                style={[
                  styles.modeOption,
                  selected && {backgroundColor: colors.action},
                ]}>
                <Text style={[styles.modeLabel, {color: selected ? colors.onAction : colors.ink}]}>
                  {mode.label}
                </Text>
                <Text
                  style={[
                    styles.modeDetail,
                    {color: selected ? colors.onAction : colors.inkMuted},
                  ]}>
                  {mode.detail}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      <VoicePickerModal
        visible={showVoicePicker}
        onVoiceChanged={prefs => setNarratorPrefs(prefs)}
        onClose={() => {
          setShowVoicePicker(false);
          loadSettingsState();
        }}
      />

      <Modal
        visible={showReadingModal}
        transparent
        animationType={reduceMotion ? 'none' : 'fade'}
        onRequestClose={() => setShowReadingModal(false)}>
        <Pressable
          style={[styles.modalOverlay, {backgroundColor: colors.overlay}]}
          onPress={() => setShowReadingModal(false)}>
          <Pressable
            onPress={() => undefined}
            style={[
              styles.modalCard,
              {backgroundColor: colors.surface, borderColor: colors.border},
            ]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, {color: colors.ink}]}>
                Reading Appearance
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close reading settings"
                onPress={() => setShowReadingModal(false)}
                style={styles.modalClose}>
                <X size={20} color={colors.inkMuted} />
              </Pressable>
            </View>

            <Text style={[styles.modalSectionLabel, {color: colors.inkMuted}]}>
              FONT
            </Text>
            <ReaderFontPicker
              value={readerPrefs.fontFamily}
              onChange={fontFamily => updateReaderPrefs({fontFamily})}
            />

            <View style={styles.stepperRow}>
              <View style={styles.flex}>
                <Text style={[styles.rowTitle, {color: colors.ink}]}>Font Size</Text>
                <Text style={[styles.rowSubtitle, {color: colors.inkMuted}]}>
                  {readerPrefs.fontSize} pt
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Decrease font size"
                onPress={() =>
                  updateReaderPrefs({
                    fontSize: Math.max(16, readerPrefs.fontSize - 1),
                  })
                }
                style={[styles.stepperBtn, {backgroundColor: colors.surfaceMuted}]}>
                <Minus size={18} color={colors.ink} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Increase font size"
                onPress={() =>
                  updateReaderPrefs({
                    fontSize: Math.min(28, readerPrefs.fontSize + 1),
                  })
                }
                style={[styles.stepperBtn, {backgroundColor: colors.surfaceMuted}]}>
                <Plus size={18} color={colors.ink} />
              </Pressable>
            </View>

            <View style={styles.stepperRow}>
              <View style={styles.flex}>
                <Text style={[styles.rowTitle, {color: colors.ink}]}>
                  Line Spacing
                </Text>
                <Text style={[styles.rowSubtitle, {color: colors.inkMuted}]}>
                  {readerPrefs.lineHeight.toFixed(1)}× line height
                </Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Decrease line spacing"
                onPress={() =>
                  updateReaderPrefs({
                    lineHeight: Math.max(
                      1.4,
                      Math.round((readerPrefs.lineHeight - 0.1) * 10) / 10,
                    ),
                  })
                }
                style={[styles.stepperBtn, {backgroundColor: colors.surfaceMuted}]}>
                <Minus size={18} color={colors.ink} />
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Increase line spacing"
                onPress={() =>
                  updateReaderPrefs({
                    lineHeight: Math.min(
                      2.0,
                      Math.round((readerPrefs.lineHeight + 0.1) * 10) / 10,
                    ),
                  })
                }
                style={[styles.stepperBtn, {backgroundColor: colors.surfaceMuted}]}>
                <Plus size={18} color={colors.ink} />
              </Pressable>
            </View>

            <View
              style={[
                styles.previewBox,
                {backgroundColor: colors.canvas, borderColor: colors.border},
              ]}>
              <Text
                style={{
                  color: colors.ink,
                  fontFamily: resolveReaderFontFamily(readerPrefs.fontFamily),
                  fontSize: readerPrefs.fontSize,
                  lineHeight: Math.round(readerPrefs.fontSize * readerPrefs.lineHeight),
                }}>
                The lamp warmed the quiet study as every sentence flowed smoothly across the page.
              </Text>
            </View>
          </Pressable>
        </Pressable>
      </Modal>

      <Modal
        visible={showAccessibilityModal}
        transparent
        animationType={reduceMotion ? 'none' : 'fade'}
        onRequestClose={() => setShowAccessibilityModal(false)}>
        <Pressable
          style={[styles.modalOverlay, {backgroundColor: colors.overlay}]}
          onPress={() => setShowAccessibilityModal(false)}>
          <Pressable
            onPress={() => undefined}
            style={[
              styles.modalCard,
              {backgroundColor: colors.surface, borderColor: colors.border},
            ]}>
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, {color: colors.ink}]}>
                Accessibility
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close accessibility settings"
                onPress={() => setShowAccessibilityModal(false)}
                style={styles.modalClose}>
                <X size={20} color={colors.inkMuted} />
              </Pressable>
            </View>

            <Pressable
              accessibilityRole="switch"
              accessibilityState={{checked: highContrastText}}
              onPress={() => {
                setAccessibility({
                  highContrastText: !highContrastText,
                }).catch(() => undefined);
              }}
              style={styles.switchOptionRow}>
              <View style={styles.flex}>
                <Text style={[styles.rowTitle, {color: colors.ink}]}>
                  High contrast text & borders
                </Text>
                <Text style={[styles.rowSubtitle, {color: colors.inkMuted}]}>
                  Sharpens secondary labels and divider borders across screens
                </Text>
              </View>
              <Switch
                value={highContrastText}
                onValueChange={val => {
                  setAccessibility({highContrastText: val}).catch(() => undefined);
                }}
                trackColor={{false: colors.border, true: colors.brand}}
                thumbColor={colors.white}
              />
            </Pressable>

            <Pressable
              accessibilityRole="switch"
              accessibilityState={{checked: largerControls}}
              onPress={() => {
                setAccessibility({
                  largerControls: !largerControls,
                }).catch(() => undefined);
              }}
              style={styles.switchOptionRow}>
              <View style={styles.flex}>
                <Text style={[styles.rowTitle, {color: colors.ink}]}>
                  Larger touch targets
                </Text>
                <Text style={[styles.rowSubtitle, {color: colors.inkMuted}]}>
                  Adds extra vertical comfort to setting rows and controls
                </Text>
              </View>
              <Switch
                value={largerControls}
                onValueChange={val => {
                  setAccessibility({largerControls: val}).catch(() => undefined);
                }}
                trackColor={{false: colors.border, true: colors.brand}}
                thumbColor={colors.white}
              />
            </Pressable>

            <Pressable
              accessibilityRole="switch"
              accessibilityState={{checked: reduceMotion}}
              onPress={() => {
                setAccessibility({
                  reduceMotion: !reduceMotion,
                }).catch(() => undefined);
              }}
              style={styles.switchOptionRow}>
              <View style={styles.flex}>
                <Text style={[styles.rowTitle, {color: colors.ink}]}>
                  Reduce motion
                </Text>
                <Text style={[styles.rowSubtitle, {color: colors.inkMuted}]}>
                  Minimizes modal slide and fade animations
                </Text>
              </View>
              <Switch
                value={reduceMotion}
                onValueChange={val => {
                  setAccessibility({reduceMotion: val}).catch(() => undefined);
                }}
                trackColor={{false: colors.border, true: colors.brand}}
                thumbColor={colors.white}
              />
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: {paddingHorizontal: 20, paddingTop: 12, paddingBottom: 30},
  eyebrow: {...typography.small, fontWeight: '800', letterSpacing: 1.5},
  pageTitle: typography.display,
  sectionLabel: {...typography.label, marginTop: 24, marginBottom: 7},
  themeCard: {padding: 4, borderRadius: 28, flexDirection: 'row', gap: 3, marginTop: 16},
  themeOption: {flex: 1, minHeight: 45, borderRadius: 24, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7},
  themeText: typography.label,
  modelRow: {minHeight: 78, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: spacing.md, flexDirection: 'row', alignItems: 'center', gap: spacing.sm},
  modeCard: {borderRadius: 20, padding: spacing.md, marginTop: 22},
  modeTitle: typography.title,
  modeBody: {...typography.small, marginTop: spacing.xxs},
  modeOptions: {flexDirection: 'row', padding: 4, borderRadius: 12, marginTop: spacing.md, gap: 4},
  modeOption: {flex: 1, minHeight: 54, borderRadius: 10, alignItems: 'center', justifyContent: 'center'},
  modeLabel: {...typography.label, fontSize: 13},
  modeDetail: {...typography.small, fontSize: 10},
  modeDetailSelected: {color: 'rgba(255,255,255,0.72)'},
  list: {borderWidth: 1, borderRadius: radius.md, overflow: 'hidden'},
  row: {minHeight: 58, paddingHorizontal: 4, flexDirection: 'row', alignItems: 'center', gap: 15},
  rowLarge: {minHeight: 76},
  rowIcon: {width: 42, height: 42, borderRadius: 14, alignItems: 'center', justifyContent: 'center'},
  rowCopy: {flex: 1, gap: 2},
  rowTitle: typography.title,
  rowSubtitle: typography.small,
  storage: {marginTop: spacing.lg, minHeight: 84, padding: spacing.md, borderRadius: radius.md, flexDirection: 'row', alignItems: 'center', gap: spacing.sm},
  storageTitle: {color: '#FFFFFF', ...typography.title},
  storageSubtitle: {color: 'rgba(255,255,255,0.72)', ...typography.small},
  version: {...typography.small, textAlign: 'center', marginTop: spacing.xl},
  modalOverlay: {flex: 1, justifyContent: 'center', padding: spacing.lg},
  modalCard: {borderRadius: radius.lg, borderWidth: 1, padding: spacing.lg, gap: spacing.md},
  modalHeader: {flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'},
  modalTitle: typography.sectionTitle,
  modalClose: {padding: 6},
  modalSectionLabel: {...typography.small, fontSize: 11, fontWeight: '800', letterSpacing: 1.2},
  stepperRow: {flexDirection: 'row', alignItems: 'center', gap: spacing.xs},
  stepperBtn: {width: 42, height: 42, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center'},
  previewBox: {borderRadius: radius.md, borderWidth: 1, padding: spacing.md, marginTop: spacing.xs},
  switchOptionRow: {flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: spacing.xs},
  flex: {flex: 1},
});
