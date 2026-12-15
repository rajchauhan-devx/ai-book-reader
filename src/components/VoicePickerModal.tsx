import React, {useCallback, useEffect, useState} from 'react';
import {
  ActivityIndicator,
  NativeModules,
  Alert,
  TextInput,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import {
  Check,
  CheckCircle2,
  Star,
  Square,
  Download,
  Play,
  Users,
  X,
  Zap,
} from 'lucide-react-native';
import {useAppTheme} from '../theme/ThemeProvider';
import {radius, spacing, typography} from '../theme/tokens';
import {AppButton} from './AppButton';
import {
  type ExpressionPreset,
  type NarrationPreferences,
  type VoiceProfile,
  DEFAULT_EXPRESSIONS,
  DEFAULT_VOICES,
  narrationPipelineService,
} from '../services/narrationPipeline';
import {type KokoroVoiceId} from '../services/kokoroTtsService';
import {narrationPlayerService} from '../services/narrationPlayer';
import {useNarrationPlayer} from '../state/NarrationPlayerProvider';
import {useNarrationEngine} from '../state/NarrationEngineProvider';
import {useModelDownload} from '../state/ModelDownloadProvider';

import {SPEED_OPTIONS} from './PlayerOptionModals';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {OnlineVoice} from './OnlineVoice';
const FAVORITES = '@ai-book-reader/voice-favorites';

type VoicePickerModalProps = {
  bookId?: string;
  previewText?: string;
  onSpeechChange?: () => void;
  originalSelected?: boolean;
  onChangeSource?: (original: boolean) => void;
  visible: boolean;
  onClose: () => void;
  onVoiceChanged?: (prefs: NarrationPreferences) => void;
};

export function VoicePickerModal({
  bookId, previewText, onSpeechChange,
  originalSelected = false,
  onChangeSource,
  visible,
  onClose,
  onVoiceChanged,
}: VoicePickerModalProps) {
  const {colors, accessibility} = useAppTheme();
  const reduceMotion = accessibility?.reduceMotion ?? false;
  const {
    testNaturalVoice,
    stop: stopEngineTest,
    status: voiceEngineStatus,
    result: voiceTestResult,
    error: previewError,
  } = useNarrationEngine();
  const {setSpeed: setPlayerSpeed, playerState, isPlaying, pause} = useNarrationPlayer();
  const canApply = !playerState?.bookId || playerState.state === 'idle' || playerState.state === 'ended' || playerState.bookId === bookId;
  const {status: modelDownloadStatus, startDownload} = useModelDownload();

  const [favorites, setFavorites] = useState<string[]>([]);
  const [filter, setFilter] = useState('All');
  const [rules, setRules] = useState('');
  const [savedRules, setSavedRules] = useState('');
  const [online, setOnline] = useState('');
  const [voices, setVoices] = useState<VoiceProfile[]>(DEFAULT_VOICES);
  const [expressions, setExpressions] =
    useState<ExpressionPreset[]>(DEFAULT_EXPRESSIONS);
  const [selectedVoiceId, setSelectedVoiceId] = useState<KokoroVoiceId>('af_heart');
  const [selectedExpression, setSelectedExpression] = useState('natural');
  const [selectedSpeed, setSelectedSpeed] = useState(1.0);
  const [multiVoice, setMultiVoice] = useState(true);
  const [activePreviewVoiceId, setActivePreviewVoiceId] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);

  useEffect(() => {
    let mounted = true;
    if (visible) {
      setFilter('All');
      AsyncStorage.getItem(FAVORITES)?.then(raw => {
        const ids = JSON.parse(raw || '[]');
        if (mounted && Array.isArray(ids)) setFavorites(ids.filter(v => typeof v === 'string'));
      }).catch(() => {});
      NativeModules.NarrationEngine?.speechSettings?.(bookId || '').then((value: any) => {
        if (!mounted) return;
        setRules(value.dictionary || '');
        setSavedRules(value.dictionary || '');
        setOnline(value.cloud || '');
      }).catch(() => {});
      narrationPipelineService.getCuratedVoices().then(catalog => {
        if (mounted) {
          setVoices(catalog.voices);
          setExpressions(catalog.expressions);
        }
      });
      narrationPipelineService.getPreferences(bookId).then(prefs => {
        if (mounted) {
          setSelectedVoiceId(prefs.voiceId);
          setSelectedExpression(prefs.expression);
          setSelectedSpeed(prefs.speed ?? 1.0);
          setMultiVoice(prefs.multiVoice ?? true);
        }
      });
    }
    return () => {
      mounted = false;
    };
  }, [visible, bookId]);

  const save = (patch: Partial<NarrationPreferences>) => bookId
    ? narrationPipelineService.savePreferences(patch, bookId)
    : narrationPipelineService.savePreferences(patch);
  const changeFavorite = (id: string) => {
    const next = favorites.includes(id) ? favorites.filter(v => v !== id) : [...favorites, id];
    setFavorites(next);
    AsyncStorage.setItem(FAVORITES, JSON.stringify(next)).catch(() => Alert.alert('Could not save favorites'));
  };
  const saveRules = async () => {
    const lines = rules.trim().split('\n').filter(line => line.trim());
    if (lines.length > 80 || lines.some(line => !/^[^=]{1,60}=[^=]{1,80}$/.test(line) ||
      line.split('=').some(part => !part.trim()))) {
      Alert.alert('Check pronunciation', 'Use one entry per line, like Hermione = Her my oh nee. Up to 80 entries.');
      return;
    }
    try {
      await NativeModules.NarrationEngine.saveDictionary(rules);
      setSavedRules(rules);
      onSpeechChange?.();
    } catch { Alert.alert('Could not save pronunciations'); }
  };

  const handleSelectVoice = async (voiceId: KokoroVoiceId) => {
    if (online && bookId) {
      await NativeModules.NarrationEngine.setOnlineVoice(bookId, '', '', '');
      setOnline('');
      onSpeechChange?.();
    }
    setSelectedVoiceId(voiceId);
    const updated = await save({
      voiceId,
      expression: selectedExpression,
      multiVoice,
      speed: selectedSpeed,
    });
    if (canApply) await narrationPlayerService.setEngineConfig(voiceId, selectedExpression, multiVoice);
    onVoiceChanged?.(updated);
  };

  const handleSelectExpression = async (exprId: string) => {
    setSelectedExpression(exprId);
    const updated = await save({
      voiceId: selectedVoiceId,
      expression: exprId,
      multiVoice,
      speed: selectedSpeed,
    });
    if (canApply) await narrationPlayerService.setEngineConfig(selectedVoiceId, exprId, multiVoice);
    onVoiceChanged?.(updated);
  };

  const handleToggleMultiVoice = async (nextValue: boolean) => {
    setMultiVoice(nextValue);
    const updated = await save({
      voiceId: selectedVoiceId,
      expression: selectedExpression,
      multiVoice: nextValue,
      speed: selectedSpeed,
    });
    if (canApply) await narrationPlayerService.setEngineConfig(selectedVoiceId, selectedExpression, nextValue);
    onVoiceChanged?.(updated);
  };

  const handleSelectSpeed = async (speed: number) => {
    setSelectedSpeed(speed);
    const speedPromise = canApply ? (bookId ? setPlayerSpeed(speed, bookId) : setPlayerSpeed(speed)) : Promise.resolve(true);
    const updated = await save({
      voiceId: selectedVoiceId,
      expression: selectedExpression,
      multiVoice,
      speed,
    });
    await speedPromise;
    onVoiceChanged?.(updated);
  };

  const handlePreview = useCallback(
    async (voiceIdToTest?: string) => {
      const targetId = voiceIdToTest || selectedVoiceId;
      if (isPlaying) await pause();
      const busyNow =
        previewing ||
        voiceEngineStatus.state === 'preparing' ||
        voiceEngineStatus.state === 'generating' ||
        voiceEngineStatus.state === 'playing';
      if (busyNow) {
        await stopEngineTest().catch(() => undefined);
        if (activePreviewVoiceId === targetId) {
          setActivePreviewVoiceId(null);
          return;
        }
      }
      setActivePreviewVoiceId(targetId);
      setPreviewing(true);
      try {
        await testNaturalVoice(targetId, previewText?.trim().slice(0, 320) || undefined, selectedExpression);
      } finally {
        setPreviewing(false);
      }
    },
    [
      activePreviewVoiceId,
      isPlaying,
      pause,
      previewText,
      previewing,
      selectedVoiceId,
      selectedExpression,
      stopEngineTest,
      testNaturalVoice,
      voiceEngineStatus.state,
    ],
  );

  const dismiss = () => {
    stopEngineTest().catch(() => {});
    setActivePreviewVoiceId(null);
    onClose();
  };
  const isTesting =
    previewing ||
    voiceEngineStatus.state === 'preparing' ||
    voiceEngineStatus.state === 'generating' ||
    voiceEngineStatus.state === 'playing';

  const isModelInstalled =
    modelDownloadStatus.state === 'ready' || voiceEngineStatus.modelInstalled;

  const currentSelectedProfile =
    voices.find(v => v.id === selectedVoiceId) || voices[0];
  const activeTestingProfile =
    voices.find(v => v.id === activePreviewVoiceId) || currentSelectedProfile;

  const currentVoiceName = currentSelectedProfile?.name || 'Kokoro';
  const activeVoiceName = activeTestingProfile?.name || currentVoiceName;

  return (
    <Modal
      visible={visible}
      transparent
      animationType={reduceMotion ? 'none' : 'slide'}
      onRequestClose={dismiss}>
      <View style={styles.overlay}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={dismiss}
          accessibilityLabel="Close voice picker modal"
        />
        <View
          style={[
            styles.sheetCard,
            {backgroundColor: colors.surfaceElevated},
          ]}>
          <View style={[styles.handle, {backgroundColor: colors.inkMuted}]} />
          <View style={styles.sheetHeader}>
            <Text style={[styles.modalTitle, {color: colors.ink}]}>{bookId ? 'Voice for this book' : 'Default voice'}</Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close"
              onPress={dismiss}
              style={styles.closeBtn}>
              <X size={22} color={colors.inkMuted} />
            </Pressable>
          </View>

          <ScrollView
            style={styles.sheetBody}
            contentContainerStyle={styles.sheetBodyContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={true}>
            {onChangeSource && (
              <View style={styles.sourceRow}>
                {(['Original narration', 'AI voices'] as const).map((label, index) => {
                  const original = index === 0;
                  const selected = original === originalSelected;
                  return (
                    <Pressable key={label} accessibilityRole="radio" accessibilityState={{selected}}
                      onPress={() => onChangeSource(original)}
                      style={[styles.sourceChoice, {backgroundColor: selected ? colors.brandSoft : colors.surfaceMuted}]}>
                      <Text style={[styles.voiceName, {color: colors.ink}]}>{label}</Text>
                      {selected && <Check size={16} color={colors.brand} />}
                    </Pressable>
                  );
                })}
              </View>
            )}
            {!originalSelected && <>
            {!isModelInstalled && (
              <View style={[styles.offlineBanner, {backgroundColor: colors.surfaceMuted}]}>
                <View style={styles.flex}>
                  <Text style={[styles.bannerTitle, {color: colors.ink}]}>Offline voice</Text>
                  <Text style={[styles.bannerSubtitle, {color: colors.inkMuted}]}>
                    {modelDownloadStatus.state === 'downloading'
                      ? `Downloading · ${Math.round(modelDownloadStatus.progress * 100)}%`
                      : 'Download to preview voices and listen offline.'}
                  </Text>
                </View>
                <AppButton
                  label="Download"
                  icon={Download}
                  disabled={modelDownloadStatus.state === 'downloading'}
                  onPress={() => startDownload(false)}
                />
              </View>
            )}

            {!!online && <Text style={{color: colors.brand, paddingVertical: 8}}>Azure Speech · {online}. Choose a narrator below to return to offline playback.</Text>}
            <Text style={[styles.sectionHeading, {color: colors.inkMuted}]}>Narrator</Text>
            <Text style={[styles.voiceDesc, {color: colors.inkMuted}]}>
              {previewText ? 'Preview this passage without changing your narrator.' : 'Play a sample, then tap a name to select it.'}
            </Text>
            {previewText ? <Text numberOfLines={2} style={{color: colors.ink, marginVertical: 8, fontStyle: 'italic'}}>{previewText}</Text> : null}
            <View style={[styles.speedRow, {marginVertical: 10}]}>
              {['All', 'American', 'British', 'Favorites'].map(label => (
                <Pressable key={label} accessibilityRole="button" accessibilityState={{selected: filter === label}}
                  onPress={() => setFilter(label)} style={[styles.speedChip, {backgroundColor: filter === label ? colors.brandSoft : colors.surfaceMuted, borderColor: filter === label ? colors.brand : colors.border}]}>
                  <Text style={{color: colors.ink, fontSize: 12}}>{label}</Text>
                </Pressable>
              ))}
            </View>
            {filter === 'Favorites' && !favorites.length && <Text style={{color: colors.inkMuted}}>Tap a star to keep a narrator here.</Text>}
            {previewError && <Text style={{color: colors.danger, marginBottom: 8}}>{previewError}</Text>}
            <View style={styles.voiceList}>
              {voices.filter(v => filter === 'All' || (filter === 'Favorites' ? favorites.includes(v.id) :
                (v.accent ?? (v.id.startsWith('b') ? 'British' : 'American')) === filter)).map(profile => {
                const isSelected = !online && profile.id === selectedVoiceId;
                const isAuditioning = isTesting && activePreviewVoiceId === profile.id;
                const [name, description] = profile.name.split(' (');
                const detail = profile.tone || description?.replace(/\)$/, '') || profile.descriptor;

                return (
                  <View key={profile.id} style={[
                    styles.voiceCard,
                    isSelected && {backgroundColor: colors.surfaceMuted},
                  ]}>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={`Audition ${profile.name}`}
                      accessibilityState={{busy: isAuditioning}}
                      onPress={() => isModelInstalled || !NativeModules.NarrationEngine
                        ? handlePreview(profile.id)
                        : Alert.alert('Download the offline voice pack', 'Use Download above to preview offline narrators.')}
                      style={[styles.previewPlayBtn, {backgroundColor: colors.surface}]}
                    >
                      {isAuditioning
                        ? <Square size={14} color={colors.brand} fill={colors.brand} />
                        : <Play size={15} color={colors.ink} fill={colors.ink} />}
                    </Pressable>
                    <Pressable
                      accessibilityRole="radio"
                      accessibilityLabel={`${profile.name}, ${profile.descriptor}`}
                      accessibilityState={{selected: isSelected}}
                      onPress={() => handleSelectVoice(profile.id as KokoroVoiceId)}
                      style={styles.voiceChoice}
                    >
                      <View style={styles.flex}>
                        <Text style={[styles.voiceName, {color: colors.ink}]} numberOfLines={1}>{name}</Text>
                        <Text style={[styles.voiceDesc, {color: colors.inkMuted}]} numberOfLines={1}>{detail}</Text>
                      </View>
                      {isSelected && !online && <Check size={21} color={colors.brand} />}
                    </Pressable>
                    <Pressable accessibilityRole="button" accessibilityLabel={'Favorite ' + name}
                      accessibilityState={{selected: favorites.includes(profile.id)}}
                      onPress={() => changeFavorite(profile.id)} style={styles.previewPlayBtn}>
                      <Star size={18} color={favorites.includes(profile.id) ? colors.brand : colors.inkMuted}
                        fill={favorites.includes(profile.id) ? colors.brand : 'transparent'} />
                    </Pressable>
                  </View>
                );
              })}
            </View>

            {/* EXPRESSION / PACING */}
            <Text style={[styles.sectionHeading, {color: colors.inkMuted}]}>
              Expression
            </Text>
            <View style={styles.expressionRow}>
              {expressions.map(expr => {
                const isSelected = expr.id === selectedExpression;
                return (
                  <Pressable
                    key={expr.id}
                    accessibilityRole="radio"
                    accessibilityState={{selected: isSelected}}
                    onPress={() => handleSelectExpression(expr.id)}
                    style={[
                      styles.exprCard,
                      {
                        backgroundColor: colors.canvas,
                        borderColor: isSelected ? colors.brand : colors.border,
                      },
                      isSelected && {backgroundColor: colors.brandSoft},
                    ]}>
                    <Text
                      style={[
                        styles.exprName,
                        {color: colors.ink},
                        isSelected && styles.selectedFont,
                      ]}>
                      {expr.name}
                    </Text>
                    <Text style={[styles.exprDesc, {color: colors.inkMuted}]}>
                      {expr.descriptor}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            </>}

            {/* PLAYBACK SPEED */}
            <Text style={[styles.sectionHeading, {color: colors.inkMuted}]}>
              Playback speed
            </Text>
            <View style={styles.speedRow}>
              {SPEED_OPTIONS.map(speed => {
                const isSelected = Math.abs(selectedSpeed - speed) < 0.005;
                return (
                  <Pressable
                    key={speed}
                    accessibilityRole="radio"
                    accessibilityState={{selected: isSelected}}
                    accessibilityLabel={`${speed}x speed`}
                    onPress={() => handleSelectSpeed(speed)}
                    style={[
                      styles.speedChip,
                      {
                        backgroundColor: isSelected ? colors.brandSoft : colors.canvas,
                        borderColor: isSelected ? colors.brand : colors.border,
                      },
                    ]}>
                    <Text
                      style={[
                        styles.speedChipText,
                        {color: isSelected ? colors.brand : colors.ink},
                      ]}>
                      {speed.toFixed(2).replace(/\.?0+$/, '')}×
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {!originalSelected && <>
            {/* MULTI-VOICE DIALOGUE ACTING */}
            <Text style={[styles.sectionHeading, {color: colors.inkMuted}]}>
              Dialogue
            </Text>
            <Pressable
              accessibilityRole="switch"
              accessibilityState={{checked: multiVoice}}
              accessibilityLabel="Character dialogue voices"
              onPress={() => handleToggleMultiVoice(!multiVoice)}
              style={[
                styles.multiVoiceCard,
                {
                  backgroundColor: multiVoice ? colors.brandSoft : colors.canvas,
                  borderColor: multiVoice ? colors.brand : colors.border,
                },
              ]}>
              <View
                style={[
                  styles.multiVoiceIconWrap,
                  {backgroundColor: colors.surface},
                ]}>
                <Users size={16} color={multiVoice ? colors.brand : colors.inkMuted} />
              </View>
              <View style={styles.flex}>
                <Text style={[styles.exprName, {color: colors.ink}]}>
                  Character Dialogue Acting
                </Text>
                <Text style={[styles.exprDesc, {color: colors.inkMuted}]}>
                  Use character voices for attributed dialogue with offline narration.
                </Text>
              </View>
              <Switch
                value={multiVoice}
                onValueChange={handleToggleMultiVoice}
                trackColor={{false: colors.border, true: colors.brand}}
                thumbColor={colors.white}
              />
            </Pressable>

            <Text style={[styles.sectionHeading, {color: colors.ink}]}>Pronunciation dictionary</Text>
            <Text style={[styles.voiceDesc, {color: colors.inkMuted}]}>Applies to all books. Enter one word and its pronunciation per line.</Text>
            <TextInput multiline maxLength={4000} value={rules} onChangeText={setRules}
              placeholder="Hermione = Her my oh nee" placeholderTextColor={colors.inkMuted}
              accessibilityLabel="Pronunciation dictionary" autoCorrect={false}
              style={{backgroundColor: colors.surfaceMuted, color: colors.ink, padding: 14, minHeight: 78, borderRadius: 14, marginVertical: 10, textAlignVertical: 'top'}} />
            {rules !== savedRules && <AppButton label="Save pronunciations" onPress={saveRules} />}
            {bookId && visible && <OnlineVoice bookId={bookId} voice={online} onChange={voice => {
              setOnline(voice);
              onSpeechChange?.();
            }} />}
            {/* REAL-TIME SYNTHESIS & ENGINE FEEDBACK CARD */}
            {isTesting || voiceTestResult ? (
              <View
                style={[
                  styles.testStatusCard,
                  {
                    backgroundColor: colors.canvas,
                    borderColor: '#10B981',
                  },
                ]}>
                <View style={styles.testStatusRow}>
                  {isTesting ? (
                    <ActivityIndicator size="small" color={colors.brand} />
                  ) : (
                    <CheckCircle2 size={15} color="#059669" />
                  )}
                  <View style={styles.flex}>
                    <Text
                      style={[
                        styles.testStatusTitle,
                        {color: colors.ink},
                      ]}>
                      {isTesting
                        ? `Synthesizing ${activeVoiceName}…`
                        : 'Kokoro On-Device Engine Active'}
                    </Text>
                    <Text
                      style={[
                        styles.testStatusDesc,
                        {color: colors.inkMuted},
                      ]}>
                      {isTesting
                        ? 'Running 100% offline neural synthesis on your device'
                        : voiceTestResult?.fallbackReason
                        ? voiceTestResult.fallbackReason
                        : voiceTestResult?.message || voiceEngineStatus.message}
                    </Text>
                  </View>
                </View>
              </View>
            ) : null}

            </>}
            <View style={styles.spacer} />
          </ScrollView>

          <View style={[styles.sheetFooter, {backgroundColor: colors.surfaceElevated}]}>
            <AppButton label="Done" fullWidth onPress={dismiss} />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  sourceRow: {flexDirection: 'row', gap: 8, marginBottom: 14},
  sourceChoice: {minHeight: 46, paddingHorizontal: 8, flex: 1, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6},
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'flex-end',
  },
  sheetCard: {
    maxHeight: '76%',
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
  },
  handle: {
    width: 42,
    height: 4,
    borderRadius: 4,
    opacity: 0.42,
    alignSelf: 'center',
    marginTop: 10,
  },
  sheetHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 22,
    paddingTop: 6,
  },
  modalTitle: typography.sectionTitle,
  closeBtn: {width: 46, height: 46, justifyContent: 'center', alignItems: 'center'},
  sheetBody: {flexGrow: 0},
  sheetBodyContent: {paddingHorizontal: 22, paddingBottom: 12},
  offlineBanner: {padding: 12, borderRadius: 16, marginVertical: 8, flexDirection: 'row', alignItems: 'center', gap: 10},
  bannerTitle: typography.label,
  bannerSubtitle: typography.small,
  sectionHeading: {...typography.label, marginTop: 11, marginBottom: 7},
  voiceList: {gap: 3},
  voiceCard: {minHeight: 57, borderRadius: 16, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 7, gap: 9},
  voiceChoice: {flex: 1, minHeight: 52, alignItems: 'center', flexDirection: 'row', paddingRight: 8, gap: 6},
  voiceName: typography.title,
  previewPlayBtn: {width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center'},
  testStatusCard: {
    borderRadius: radius.md,
    borderWidth: 1,
    padding: spacing.sm,
    marginTop: spacing.sm,
  },
  testStatusRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
  },
  testStatusTitle: {
    fontSize: 12,
    fontWeight: '700',
  },
  testStatusDesc: {
    fontSize: 11,
    marginTop: 2,
  },
  voiceDesc: typography.small,
  expressionRow: {
    flexDirection: 'row',
    gap: spacing.xs,
  },
  exprCard: {
    flex: 1,
    borderRadius: radius.md,
    borderWidth: 1,
    padding: spacing.sm,
  },
  multiVoiceCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    borderRadius: radius.md,
    borderWidth: 1,
    padding: spacing.sm,
  },
  multiVoiceIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  exprName: {
    fontSize: 13,
    fontWeight: '600',
  },
  exprDesc: {
    fontSize: 11,
    marginTop: 2,
  },
  selectedFont: {
    fontWeight: '700',
  },
  speedRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xs,
  },
  speedChip: {
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: radius.md,
    borderWidth: 1,
    minWidth: 52,
    alignItems: 'center',
    justifyContent: 'center',
  },
  speedChipText: {
    fontSize: 13,
    fontWeight: '700',
  },
  spacer: {
    height: spacing.md,
  },
  sheetFooter: {paddingHorizontal: 22, paddingTop: 8, paddingBottom: 32},
  flex: {
    flex: 1,
  },
});
