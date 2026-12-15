import React, { useCallback, useState } from 'react';
import {
  Alert,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from 'react-native';
import {
  AlertCircle,
  Archive,
  CheckCircle,
  Cloud,
  DownloadCloud,
  FileCheck,
  UploadCloud,
} from 'lucide-react-native';
import { useFocusEffect } from '@react-navigation/native';
import { Screen } from '../components/Screen';
import { AppButton } from '../components/AppButton';
import { useAppTheme } from '../theme/ThemeProvider';
import { radius, spacing, typography } from '../theme/tokens';
import {
  storageBackupService,
  type BackupStatus,
  type BackupPreviewResult,
  type StorageBreakdown,
} from '../services/storageBackup';
import { annotationsService } from '../services/annotations';
import { useLibrary } from '../state/LibraryProvider';

export function BackupRestoreScreen() {
  const { colors } = useAppTheme();
  const { refresh: refreshLibrary } = useLibrary();
  const [includeAudio, setIncludeAudio] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [isPreviewing, setIsPreviewing] = useState(false);
  const [restoreUri, setRestoreUri] = useState<string | null>(null);
  const [previewResult, setPreviewResult] = useState<BackupPreviewResult | null>(null);
  const [conflictStrategy, setConflictStrategy] = useState<'merge' | 'replace'>('merge');
  const [storageInfo, setStorageInfo] = useState<StorageBreakdown | null>(null);
  const [notesCount, setNotesCount] = useState(0);
  const [automatic, setAutomatic] = useState<BackupStatus | null>(null);
  const [autoBusy, setAutoBusy] = useState(false);
  const refreshStatus = useCallback(async () => {
    try { setAutomatic(await storageBackupService.backupStatus?.()); } catch {}
  }, []);
  const update = async (action: 'connect' | 'save' | 'stop') => {
    setAutoBusy(true);
    try { await storageBackupService.automaticBackup(action); }
    catch (e: any) { Alert.alert('Backup needs attention', e.message ?? 'Try another location.'); }
    finally { await refreshStatus(); setAutoBusy(false); }
  };
  const busy = autoBusy || isExporting || isPreviewing || isRestoring;

  const refreshData = useCallback(async () => {
    try {
      const [breakdown, annotations] = await Promise.all([
        storageBackupService.getStorageBreakdown(),
        annotationsService.list().catch(() => []),
      ]);
      setStorageInfo(breakdown);
      setNotesCount(annotations.length);
    } catch {
      // Non-blocking
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      refreshData();
      refreshStatus();
      if (typeof storageBackupService.backupStatus !== 'function') return;
      const interval = setInterval(refreshStatus, 10000);
      return () => clearInterval(interval);
    }, [refreshData, refreshStatus]),
  );

  const handleExportBackup = async (share = false) => {
    setIsExporting(true);
    try {
      const result = share
        ? await storageBackupService.exportBackup(includeAudio)
        : await storageBackupService.saveBackupToFile(includeAudio);
      if (!result) return;
      const size = (result.sizeBytes / (1024 * 1024)).toFixed(1);
      Alert.alert(
        share ? 'Backup ready to share' : 'Backup saved',
        share
          ? 'Choose Save to Drive in the Android share menu. Check that the upload finishes before uninstalling.'
          : `Saved ${result.bookCount} book(s) (${size} MB). If you chose Drive, check that the file is in My Drive before uninstalling.`,
      );
    } catch (err: any) {
      Alert.alert('Export Failed', err.message ?? 'Could not create backup archive.');
    } finally {
      setIsExporting(false);
      refreshStatus();
    }
  };

  const handleInspectBackup = async () => {
    setIsPreviewing(true);
    try {
      const uri = await storageBackupService.chooseBackupFile();
      if (!uri) return;
      setRestoreUri(null);
      setPreviewResult(null);
      const preview = await storageBackupService.previewBackup(uri);
      setRestoreUri(uri);
      setPreviewResult(preview);
      setConflictStrategy('merge');
    } catch (err: any) {
      Alert.alert('Invalid Backup', err.message ?? 'Could not read this backup file.');
      setPreviewResult(null);
    } finally {
      setIsPreviewing(false);
    }
  };

  const handleConfirmRestore = async () => {
    if (!restoreUri) return;
    setIsRestoring(true);
    try {
      const result = await storageBackupService.restoreBackup(
        restoreUri,
        conflictStrategy,
      );
      Alert.alert(
        'Restore Complete',
        `Restored ${result.restoredBooks} book(s) and ${result.annotationsRestored} saved passage(s). Restored books may take a moment to prepare.`,
      );
      setPreviewResult(null);
      setRestoreUri(null);
      await Promise.all([refreshData(), refreshLibrary()]);
    } catch (err: any) {
      Alert.alert('Restore Failed', err.message ?? 'Could not restore backup archive.');
    } finally {
      setIsRestoring(false);
    }
  };

  return (
    <Screen contentStyle={styles.content}>
      {/* Overview Card */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.cardHeader}>
          <Cloud size={22} color={colors.brand} />
          <Text style={[styles.cardTitle, { color: colors.ink }]}>Google Drive backup</Text>
        </View>
        <Text style={[styles.cardBody, { color: colors.inkMuted }]}>
          Save your books, bookmarks, notes, highlights, and reading progress to Google Drive. After
          reinstalling, choose the latest backup from the same Google account to restore your library.
          For automatic updates, create a dedicated file in Drive. Android checks for changes periodically
          and after you leave the app. Updates rewrite the whole library without generated audio and may use mobile data.
        </Text>
      </View>

      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.cardTitle, {color: colors.ink}]}>Automatic backup</Text>
        <Text style={[styles.cardBody, {color: colors.inkMuted}]}>
          {automatic?.enabled ? automatic.location + ' · Last verified ' + new Date(automatic.lastSaved).toLocaleString()
            : 'Off · Choose a location that allows ongoing access. Keep a separate manual copy before uninstalling.'}
        </Text>
        {!!automatic?.error && <Text style={{color: colors.danger}}>{automatic.error}</Text>}
        {automatic?.enabled && <>
          <AppButton label={autoBusy ? 'Working…' : 'Back up now'} disabled={busy} onPress={() => update('save')} />
          <Text style={[styles.cardBody, {color: colors.inkMuted}]}>
            The file was checked on this device. Verify the upload in Drive before uninstalling.
          </Text>
        </>}
        <AppButton label={automatic?.enabled ? 'Choose a new file' : 'Set up automatic backup'}
          variant={automatic?.enabled ? 'secondary' : 'primary'}
          disabled={busy} onPress={() => update('connect')} />
        {automatic?.enabled && <Pressable accessibilityRole="button" disabled={busy}
          onPress={() => update('stop')} style={{paddingVertical: 12}}>
          <Text style={{color: colors.ink, textAlign: 'center'}}>Turn off automatic backup</Text>
        </Pressable>}
        {!!automatic?.manual && <Text style={{color: colors.inkMuted}}>
          Last manual save · {new Date(automatic.manual).toLocaleString()}
        </Text>}
      </View>

      {/* Export Section */}
      <Text style={[styles.sectionTitle, { color: colors.ink }]}>Export backup</Text>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.statsRow}>
          <Text style={[styles.statsText, { color: colors.ink }]}>
             {storageInfo?.books.length ?? 0} {storageInfo?.books.length === 1 ? 'book' : 'books'} · {notesCount} {notesCount === 1 ? 'saved passage' : 'saved passages'}
          </Text>
        </View>

        {/* Audio Toggle */}
        <View style={styles.toggleRow}>
          <View style={styles.toggleCopy}>
            <Text style={[styles.toggleLabel, { color: colors.ink }]}>Include speech audio</Text>
            <Text style={[styles.toggleHint, { color: colors.inkMuted }]}>
              {includeAudio
                ? 'Backups will be much larger (audio included).'
                : 'Keep backups smaller. You can regenerate speech audio after restoring.'}
            </Text>
          </View>
          <Switch
            accessibilityRole="switch"
            accessibilityLabel="Include speech audio in backup"
            value={includeAudio}
            onValueChange={setIncludeAudio}
            disabled={busy}
            trackColor={{ false: colors.surfaceMuted, true: colors.brand }}
          />
        </View>

        <AppButton
          label={isExporting ? 'Preparing backup…' : 'Save backup file'}
          icon={UploadCloud}
          onPress={() => handleExportBackup()}
          fullWidth
          disabled={busy}
        />
        <AppButton
          label="Share backup"
          icon={Archive}
          variant="secondary"
          onPress={() => handleExportBackup(true)}
          fullWidth
          disabled={busy}
          style={styles.secondaryButton}
        />
        <Text style={[styles.pickerHint, { color: colors.inkMuted }]}>
          Choose Drive in the file picker. If Drive is missing, use Share backup and choose Save to Drive.
        </Text>
      </View>

      {/* Restore Section */}
      <Text style={[styles.sectionTitle, { color: colors.ink }]}>Restore backup</Text>
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <AppButton
          label={isPreviewing ? 'Opening backup…' : 'Choose backup file'}
          icon={DownloadCloud}
          variant="secondary"
          onPress={handleInspectBackup}
          fullWidth
          disabled={busy}
        />
        <Text style={[styles.pickerHint, { color: colors.inkMuted }]}>
          Open Drive in the file picker, then select an .aireader.zip backup.
        </Text>

        {/* Restore Preview Card */}
        {previewResult && (
          <View
            style={[
              styles.previewCard,
              { backgroundColor: colors.surfaceMuted, borderColor: colors.border },
            ]}
          >
            <View style={styles.previewRow}>
              <FileCheck size={18} color={colors.brand} />
              <Text style={[styles.previewHeading, { color: colors.ink }]}>Backup Verified</Text>
            </View>

            <Text style={[styles.previewDetail, { color: colors.ink }]}>
              • Books in backup: {previewResult.bookCount}
            </Text>
            <Text style={[styles.previewDetail, { color: colors.ink }]}>
              • Audio included: {previewResult.hasAudio ? 'Yes' : 'No (Text & Notes only)'}
            </Text>
            <Text style={[styles.previewDetail, { color: colors.ink }]}>
              • Original book files: {(previewResult.totalSizeBytes / (1024 * 1024)).toFixed(1)} MB
            </Text>
            {previewResult.createdAt ? (
              <Text style={[styles.previewDetail, { color: colors.inkMuted }]}>
                • Created: {new Date(previewResult.createdAt).toLocaleString()}
              </Text>
            ) : null}

            {/* Conflict Warnings */}
            {previewResult.conflicts.length > 0 ? (
              <View style={styles.conflictBox}>
                <AlertCircle size={16} color="#B91C1C" />
                <Text style={styles.conflictText}>
                  {previewResult.conflicts.length} book(s) already exist in your library.
                </Text>
              </View>
            ) : null}

            {/* Strategy Options */}
            <View style={styles.strategyRow}>
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected: conflictStrategy === 'merge' }}
                onPress={() => setConflictStrategy('merge')}
                style={[
                  styles.strategyOption,
                  conflictStrategy === 'merge' && { backgroundColor: colors.brandSoft },
                ]}
              >
                <Text
                  style={[
                    styles.strategyText,
                    { color: conflictStrategy === 'merge' ? colors.brand : colors.ink },
                  ]}
                >
                  Merge notes & progress
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected: conflictStrategy === 'replace' }}
                onPress={() => setConflictStrategy('replace')}
                style={[
                  styles.strategyOption,
                  conflictStrategy === 'replace' && { backgroundColor: colors.brandSoft },
                ]}
              >
                <Text
                  style={[
                    styles.strategyText,
                    { color: conflictStrategy === 'replace' ? colors.brand : colors.ink },
                  ]}
                >
                  Replace existing
                </Text>
              </Pressable>
            </View>

            <AppButton
              label={isRestoring ? 'Restoring library…' : 'Confirm and restore'}
              icon={CheckCircle}
              onPress={handleConfirmRestore}
              fullWidth
              disabled={busy}
            />
          </View>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { padding: spacing.lg, paddingBottom: spacing.xxxl },
  card: {
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    marginBottom: spacing.lg,
  },
  cardHeader: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.xs },
  cardTitle: { ...typography.title },
  cardBody: { ...typography.small, lineHeight: 18 },
  sectionTitle: { ...typography.sectionTitle, marginTop: spacing.md, marginBottom: spacing.sm },
  statsRow: { marginBottom: spacing.md },
  statsText: { ...typography.label, fontSize: 13 },
  toggleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#E5E7EB',
    marginBottom: spacing.md,
    gap: spacing.sm,
  },
  toggleCopy: { flex: 1 },
  toggleLabel: { ...typography.label, fontSize: 13 },
  toggleHint: { ...typography.small, fontSize: 11, marginTop: 2 },
  secondaryButton: { marginTop: spacing.sm },
  pickerHint: { ...typography.small, marginTop: spacing.sm },
  previewCard: {
    marginTop: spacing.md,
    padding: spacing.md,
    borderRadius: radius.md,
    borderWidth: 1,
    gap: 6,
  },
  previewRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, marginBottom: 4 },
  previewHeading: { ...typography.label, fontSize: 14, fontWeight: '700' },
  previewDetail: { ...typography.small, fontSize: 12 },
  conflictBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    padding: 8,
    backgroundColor: '#FEE2E2',
    borderRadius: 8,
    marginTop: 4,
  },
  conflictText: { fontSize: 11, color: '#B91C1C', fontWeight: '600' },
  strategyRow: { flexDirection: 'row', gap: 8, marginVertical: 8 },
  strategyOption: {
    flex: 1,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: 'transparent',
  },
  strategyText: { fontSize: 11, fontWeight: '600' },
});
