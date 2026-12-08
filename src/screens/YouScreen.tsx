import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { BrowserIntegrationStatus } from '../collectors/desktopCollectorClient';
import type { DesktopRecordingStatus } from '../collectors/desktopRecordingStatus';
import { DesktopRecordingNotice } from '../components/DesktopRecordingNotice';
import { DeviceSyncControls } from '../components/DeviceSyncControls';
import { IosFocusAndLinkingPanel } from '../components/IosFocusAndLinkingPanel';
import { filterContextApplications } from '../data/activityContext';
import { CollectorStatus, DeviceRecord, RawObservation, RepositoryDiagnostics } from '../data/contracts';
import { ActivityPurpose, DigitalActivityCategory, DigitalActivityRule } from '../domain/types';
import { createDefaultIosFocusConfig, IosFocusConfig } from '../focus/iosFocusModel';
import { canonicalizeDigitalDomain, classifyDigitalApplication, classifyDigitalDomain, isBrowserNoiseDomain, normalizeDigitalApplication } from '../reconstruction/digitalActivityClassifier';
import type { KnownPlaceClusteringResult } from '../reconstruction/knownPlaceEngine';
import type { AtiraEncryptedBackupEnvelope, AtiraGdprExportEnvelope } from '../data/privacyExport';
import { colours, createAppStyles, radius, useTheme } from '../theme';

type SectionId = 'sources' | 'focus' | 'context' | 'privacy';

interface Props {
  desktopRecording?: DesktopRecordingStatus;
  onImportPairedDevice: (restoreRemovedDevice?: boolean) => Promise<{ imported: number; deleted: number; replay: boolean } | null>;
  onExportPairedDevice: (pairId: string) => Promise<{ observations: number } | null>;
  onRemovePairedDevice: (pairId: string) => Promise<void>;
  collectorStatuses: CollectorStatus[];
  diagnostics: RepositoryDiagnostics | null;
  actionError: string | null;
  knownPlaceCount: number;
  knownPlaceClustering?: KnownPlaceClusteringResult;
  placeLabels?: Record<string, string>;
  onSetPlaceLabel?: (placeId: string, label: string | null) => Promise<void>;
  onSyncDesktopActivity: () => Promise<void>;
  devices: DeviceRecord[];
  observations: RawObservation[];
  digitalActivityRules: DigitalActivityRule[];
  onUpdateDeviceLabel: (deviceId: string, label: string) => Promise<void>;
  onUpdateDeviceRole: (deviceId: string, role: NonNullable<DeviceRecord['role']>) => Promise<void>;
  onUpsertDigitalActivityRule: (rule: Omit<DigitalActivityRule, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDeleteDigitalActivityRule: (id: string) => Promise<void>;
  desktopControl: { available: boolean; paused: boolean; running: boolean; launchAtLogin: boolean };
  onSetDesktopPaused: (paused: boolean) => Promise<void>;
  onSetDesktopAutoLaunch: (enabled: boolean) => Promise<void>;
  onDeleteDesktopHistory: (range: '7d' | '30d' | 'all') => Promise<void>;
  onExportFullDataJson?: () => Promise<AtiraGdprExportEnvelope>;
  onCreateEncryptedBackup?: (passphrase: string) => Promise<AtiraEncryptedBackupEnvelope>;
  onRestoreEncryptedBackup?: (rawArchive: string, passphrase: string) => Promise<AtiraGdprExportEnvelope['summary']>;
  onEraseAllLocalData?: () => Promise<void>;
  browserIntegration: BrowserIntegrationStatus;
  onRequestBrowserPairingCode: () => Promise<{ code: string; expiresAt: string }>;
  onDisconnectBrowser: () => Promise<void>;
  iosFocusConfig?: IosFocusConfig;
  onSaveIosFocusConfig?: (config: IosFocusConfig) => Promise<void>;
}

const emptyClustering: KnownPlaceClusteringResult = { places: [], assignments: [] };

export function YouScreen({
  diagnostics,
  actionError,
  knownPlaceClustering = emptyClustering,
  placeLabels = {},
  onSetPlaceLabel,
  onSyncDesktopActivity,
  devices,
  observations,
  digitalActivityRules,
  onUpdateDeviceLabel,
  onUpdateDeviceRole,
  onUpsertDigitalActivityRule,
  onDeleteDigitalActivityRule,
  desktopControl,
  desktopRecording,
  onSetDesktopPaused,
  onSetDesktopAutoLaunch,
  onDeleteDesktopHistory,
  onExportFullDataJson,
  onCreateEncryptedBackup,
  onRestoreEncryptedBackup,
  onEraseAllLocalData,
  browserIntegration,
  onRequestBrowserPairingCode,
  onDisconnectBrowser,
  onImportPairedDevice,
  onExportPairedDevice,
  onRemovePairedDevice,
  iosFocusConfig,
  onSaveIosFocusConfig,
}: Props) {
  const { palette, mode, toggleMode } = useTheme();
  const [section, setSection] = useState<SectionId>('sources');
  const [openSource, setOpenSource] = useState<'windows' | 'browser' | 'phone' | 'sync' | null>(null);
  const [fallbackFocusConfig, setFallbackFocusConfig] = useState<IosFocusConfig>(() => createDefaultIosFocusConfig());
  const [desktopBusy, setDesktopBusy] = useState(false);
  const [privacyBusy, setPrivacyBusy] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<'7d' | '30d' | 'all' | 'everything' | null>(null);
  const [backupPassphrase, setBackupPassphrase] = useState('');
  const [restoreText, setRestoreText] = useState('');
  const [showRestoreBox, setShowRestoreBox] = useState(false);
  const [privacyStatus, setPrivacyStatus] = useState<string | null>(null);
  const [privacyError, setPrivacyError] = useState<string | null>(null);
  const [openNotice, setOpenNotice] = useState<'medical' | 'licenses' | null>(null);
  const [browserCode, setBrowserCode] = useState<{ code: string; expiresAt: string } | null>(null);
  const [browserBusy, setBrowserBusy] = useState(false);

  const triggerJsonDownload = (filename: string, data: unknown) => {
    if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') return false;
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1_000);
    return true;
  };

  const handleExportJson = async () => {
    if (!onExportFullDataJson) return;
    setPrivacyBusy(true); setPrivacyError(null); setPrivacyStatus(null);
    try {
      const env = await onExportFullDataJson();
      const dateStamp = env.exportedAt.slice(0, 10);
      triggerJsonDownload(`atira-export-${dateStamp}.json`, env);
      setPrivacyStatus(`Exported ${env.summary.observationCount} observations across ${env.summary.dayCount} days (JSON).`);
    } catch (err) {
      setPrivacyError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setPrivacyBusy(false);
    }
  };

  const handleEncryptedBackup = async () => {
    if (!onCreateEncryptedBackup) return;
    setPrivacyBusy(true); setPrivacyError(null); setPrivacyStatus(null);
    try {
      const archive = await onCreateEncryptedBackup(backupPassphrase);
      const dateStamp = archive.createdAt.slice(0, 10);
      triggerJsonDownload(`atira-backup-${dateStamp}.atira-backup`, archive);
      setBackupPassphrase('');
      setPrivacyStatus('Downloaded AES-256-GCM encrypted backup. Keep your passphrase safe — ATIRA cannot recover it.');
    } catch (err) {
      setPrivacyError(err instanceof Error ? err.message : 'Encrypted backup failed.');
    } finally {
      setPrivacyBusy(false);
    }
  };

  const handleRestoreBackup = async () => {
    if (!onRestoreEncryptedBackup) return;
    setPrivacyBusy(true); setPrivacyError(null); setPrivacyStatus(null);
    try {
      const summary = await onRestoreEncryptedBackup(restoreText.trim(), backupPassphrase);
      setBackupPassphrase('');
      setRestoreText('');
      setShowRestoreBox(false);
      setPrivacyStatus(`Restored ${summary.observationCount} observations and ${summary.dayCount} days from encrypted backup.`);
    } catch (err) {
      setPrivacyError(err instanceof Error ? err.message : 'Restore failed.');
    } finally {
      setPrivacyBusy(false);
    }
  };

  const syncDesktop = async () => {
    setDesktopBusy(true);
    try { await onSyncDesktopActivity(); }
    catch { /* surfaced via actionError */ }
    finally { setDesktopBusy(false); }
  };

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <View>
          <Text style={[styles.title, { color: palette.ink }]}>You</Text>
          <Text style={[styles.subtitle, { color: palette.inkSoft }]}>Sources, Focus controls, your personal context, and privacy.</Text>
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={toggleMode}
          style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.pill, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.line }}
        >
          <Text style={{ fontSize: 12, fontWeight: '700', color: palette.ink }}>
            {mode === 'dark' ? '☀ Alabaster Light' : '◐ Obsidian Dark'}
          </Text>
        </Pressable>
      </View>

      <View style={styles.tabRow}>
        {([
          { id: 'sources', label: 'Sources' },
          { id: 'focus', label: 'Focus & iPhone' },
          { id: 'context', label: 'Context' },
          { id: 'privacy', label: 'Privacy' },
        ] as const).map((item) => {
          const active = section === item.id;
          return (
            <Pressable
              key={item.id}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setSection(item.id)}
              style={[styles.tabPill, { backgroundColor: active ? palette.ink : palette.surface, borderColor: active ? palette.ink : palette.line }]}
            >
              <Text style={[styles.tabLabel, { color: active ? palette.canvas : palette.inkSoft }]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {/* 1. SOURCES — Calm grouped settings rows (expand on tap, zero copy walls) */}
      {section === 'sources' && (
        <View style={[styles.group, { backgroundColor: palette.surface, borderColor: palette.line }]}>
          {/* Windows Desktop Collector */}
          <SourceRow
            title="Windows activity"
            subtitle="Apps and focus rhythm · titles off"
            badge={desktopRecording?.healthy ? 'Live' : (desktopRecording?.label ?? 'Checking')}
            badgeLive={Boolean(desktopRecording?.healthy)}
            expanded={openSource === 'windows'}
            onToggle={() => setOpenSource(openSource === 'windows' ? null : 'windows')}
          >
            {desktopRecording && <DesktopRecordingNotice recording={desktopRecording} />}
            <View style={styles.pillRow}>
              <Text style={[styles.metaChip, { color: palette.moss, backgroundColor: palette.mossSoft }]}>No screenshots</Text>
              <Text style={[styles.metaChip, { color: palette.moss, backgroundColor: palette.mossSoft }]}>No keystrokes</Text>
              <Text style={[styles.metaChip, { color: palette.moss, backgroundColor: palette.mossSoft }]}>Window titles off</Text>
            </View>
            <Pressable accessibilityRole="button" disabled={desktopBusy} onPress={() => void syncDesktop()} style={[styles.primaryButton, { backgroundColor: palette.ink }, desktopBusy && styles.disabled]}>
              <Text style={[styles.primaryButtonText, { color: palette.canvas }]}>{desktopBusy ? 'Syncing…' : 'Sync now'}</Text>
            </Pressable>
            {actionError?.startsWith('Desktop companion') && <Text style={[styles.errorText, { color: palette.coral }]}>{actionError}</Text>}
          </SourceRow>

          {/* Browser Extension */}
          <SourceRow
            title="Browser activity"
            subtitle={browserIntegration.paired
              ? `${browserIntegration.browsers.map((b) => labelBrowser(b.browser)).join(', ')} · domain only`
              : 'Domain-only visibility for Chrome, Edge, Brave, Firefox'}
            badge={!browserIntegration.available ? 'Desktop app' : browserIntegration.paired ? `${browserIntegration.connectedBrowserCount} paired` : 'Optional'}
            badgeLive={browserIntegration.available && browserIntegration.paired}
            expanded={openSource === 'browser'}
            onToggle={() => setOpenSource(openSource === 'browser' ? null : 'browser')}
          >
            <View style={styles.pillRow}>
              <Text style={[styles.metaChip, { color: palette.moss, backgroundColor: palette.mossSoft }]}>Domain only</Text>
              <Text style={[styles.metaChip, { color: palette.moss, backgroundColor: palette.mossSoft }]}>No URLs or content</Text>
              <Text style={[styles.metaChip, { color: palette.moss, backgroundColor: palette.mossSoft }]}>No incognito</Text>
            </View>
            {browserCode && (
              <View style={[styles.codeBox, { backgroundColor: palette.surface, borderColor: palette.line }]}>
                <Text style={[styles.codeLabel, { color: palette.inkSoft }]}>ONE-TIME CODE · 5 MIN</Text>
                <Text selectable style={[styles.codeValue, { color: palette.ink }]}>{browserCode.code}</Text>
              </View>
            )}
            <View style={styles.buttonRow}>
              <Pressable
                accessibilityRole="button"
                disabled={!browserIntegration.available || browserBusy}
                onPress={() => {
                  setBrowserBusy(true);
                  void onRequestBrowserPairingCode().then(setBrowserCode).finally(() => setBrowserBusy(false));
                }}
                style={[styles.primaryButton, { backgroundColor: palette.ink }, (!browserIntegration.available || browserBusy) && styles.disabled]}
              >
                <Text style={[styles.primaryButtonText, { color: palette.canvas }]}>
                  {browserBusy ? 'Working…' : browserIntegration.paired ? 'Add browser' : 'Connect browser'}
                </Text>
              </Pressable>
              {browserIntegration.paired && (
                <Pressable
                  accessibilityRole="button"
                  disabled={browserBusy}
                  onPress={() => {
                    setBrowserBusy(true);
                    void onDisconnectBrowser().then(() => setBrowserCode(null)).finally(() => setBrowserBusy(false));
                  }}
                  style={[styles.secondaryButton, { backgroundColor: palette.surface, borderColor: palette.line }]}
                >
                  <Text style={[styles.secondaryButtonText, { color: palette.ink }]}>Disconnect</Text>
                </Pressable>
              )}
            </View>
          </SourceRow>

          {/* iPhone & Health / Location */}
          <SourceRow
            title="iPhone, Location & Health"
            subtitle="Apple HealthKit · Motion-gated Places · iPhone App-Linking"
            badge="Ready for iOS"
            expanded={openSource === 'phone'}
            onToggle={() => setOpenSource(openSource === 'phone' ? null : 'phone')}
          >
            <Text style={[styles.rowDetail, { color: palette.inkSoft }]}>
              Once installed via TestFlight on your iPhone, Apple HealthKit (sleep, heart rate, workouts, HRV), motion-gated location places, and your linked iPhone apps sync automatically into this timeline.
            </Text>
            <Pressable accessibilityRole="button" onPress={() => setSection('focus')} style={[styles.secondaryButton, { backgroundColor: palette.surface, borderColor: palette.line }]}>
              <Text style={[styles.secondaryButtonText, { color: palette.ink }]}>Configure Focus & iPhone apps →</Text>
            </Pressable>
          </SourceRow>

          {/* Encrypted Cross-Device Sync */}
          <SourceRow
            title="Cross-device encrypted sync"
            subtitle="End-to-end encrypted AES-256-GCM history transfer"
            badge="Local E2EE"
            expanded={openSource === 'sync'}
            onToggle={() => setOpenSource(openSource === 'sync' ? null : 'sync')}
            last
          >
            <DeviceSyncControls onImport={onImportPairedDevice} onExport={onExportPairedDevice} onRemove={onRemovePairedDevice} />
          </SourceRow>
        </View>
      )}

      {/* 2. FOCUS & IPHONE */}
      {section === 'focus' && (
        <IosFocusAndLinkingPanel
          config={iosFocusConfig ?? fallbackFocusConfig}
          onSaveConfig={onSaveIosFocusConfig ?? ((next) => setFallbackFocusConfig(next))}
        />
      )}

      {/* 3. CONTEXT — Places + Devices & App Rules */}
      {section === 'context' && (
        <View style={{ gap: 16 }}>
          {knownPlaceClustering.places.length > 0 && onSetPlaceLabel && (
            <PlacesContextCard
              clustering={knownPlaceClustering}
              placeLabels={placeLabels}
              onSetPlaceLabel={onSetPlaceLabel}
            />
          )}
          <DeviceActivityControls
            devices={devices}
            observations={observations}
            rules={digitalActivityRules}
            onUpdateDeviceLabel={onUpdateDeviceLabel}
            onUpdateDeviceRole={onUpdateDeviceRole}
            onUpsertRule={onUpsertDigitalActivityRule}
            onDeleteRule={onDeleteDigitalActivityRule}
          />
        </View>
      )}

      {/* 4. PRIVACY & DATA */}
      {section === 'privacy' && (
        <View style={{ gap: 16 }}>
          <View style={[styles.group, { backgroundColor: palette.surface, borderColor: palette.line }]}>
            <SettingToggle
              title="Private mode"
              detail={desktopControl.available ? 'Pause Windows collection until you resume' : 'Available in the installed desktop app'}
              value={desktopControl.paused}
              onPress={() => {
                if (!desktopControl.available || privacyBusy) return;
                setPrivacyBusy(true);
                void onSetDesktopPaused(!desktopControl.paused).finally(() => setPrivacyBusy(false));
              }}
            />
            <SettingToggle
              title="Start quietly with Windows"
              detail="Resume passive collection automatically after sign-in"
              value={desktopControl.launchAtLogin}
              onPress={() => {
                if (!desktopControl.available || privacyBusy) return;
                setPrivacyBusy(true);
                void onSetDesktopAutoLaunch(!desktopControl.launchAtLogin).finally(() => setPrivacyBusy(false));
              }}
              last
            />
          </View>

          {/* Data Portability & Encrypted Offline Backup (GDPR Art. 20) */}
          <View style={[styles.group, { backgroundColor: palette.surface, borderColor: palette.line }]}>
            <View style={styles.groupHeader}><Text style={[styles.groupTitle, { color: palette.inkSoft }]}>Your data · export & encrypted backup</Text></View>
            <View style={{ paddingHorizontal: 18, paddingBottom: 16, paddingTop: 6, gap: 10 }}>
              <Text style={[styles.sourceSubtitle, { color: palette.inkSoft }]}>
                Export your entire local timeline as plain JSON (GDPR portability), or create a passphrase-protected AES-256-GCM backup archive you can restore on a new device.
              </Text>
              <View style={styles.buttonRow}>
                <Pressable
                  accessibilityRole="button"
                  disabled={privacyBusy || !onExportFullDataJson}
                  onPress={() => void handleExportJson()}
                  style={[styles.secondaryButton, { backgroundColor: palette.surfaceElevated, borderColor: palette.line }, (privacyBusy || !onExportFullDataJson) && styles.disabled]}
                >
                  <Text style={[styles.secondaryButtonText, { color: palette.ink }]}>Export JSON</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  disabled={privacyBusy}
                  onPress={() => { setShowRestoreBox(!showRestoreBox); setPrivacyError(null); }}
                  style={[styles.secondaryButton, { backgroundColor: palette.surfaceElevated, borderColor: palette.line }]}
                >
                  <Text style={[styles.secondaryButtonText, { color: palette.ink }]}>{showRestoreBox ? 'Close restore' : 'Restore backup'}</Text>
                </Pressable>
              </View>

              <View style={styles.inlineEdit}>
                <TextInput
                  value={backupPassphrase}
                  onChangeText={setBackupPassphrase}
                  secureTextEntry
                  placeholder="Passphrase (8+ chars) for AES-256-GCM backup…"
                  placeholderTextColor={palette.inkSoft}
                  style={[styles.inlineInput, { borderColor: palette.line, backgroundColor: palette.canvas, color: palette.ink }]}
                />
                <Pressable
                  accessibilityRole="button"
                  disabled={privacyBusy || backupPassphrase.trim().length < 8 || !onCreateEncryptedBackup}
                  onPress={() => void handleEncryptedBackup()}
                  style={[styles.smallButton, { backgroundColor: palette.moss }, (privacyBusy || backupPassphrase.trim().length < 8 || !onCreateEncryptedBackup) && styles.disabled]}
                >
                  <Text style={styles.smallButtonText}>Save backup</Text>
                </Pressable>
              </View>

              {showRestoreBox && (
                <View style={{ gap: 8, paddingTop: 6 }}>
                  <Text style={[styles.sourceSubtitle, { color: palette.inkSoft }]}>
                    Paste the contents of a `.atira-backup` file below and enter its passphrase above to restore:
                  </Text>
                  <TextInput
                    value={restoreText}
                    onChangeText={setRestoreText}
                    multiline
                    placeholder='{"format":"atira-encrypted-backup",...}'
                    placeholderTextColor={palette.inkSoft}
                    style={[styles.searchInput, { minHeight: 74, paddingVertical: 8, borderColor: palette.line, backgroundColor: palette.canvas, color: palette.ink }]}
                  />
                  <Pressable
                    accessibilityRole="button"
                    disabled={privacyBusy || !restoreText.trim() || backupPassphrase.trim().length < 8 || !onRestoreEncryptedBackup}
                    onPress={() => void handleRestoreBackup()}
                    style={[styles.primaryButton, { backgroundColor: palette.ink, alignSelf: 'flex-start' }, (privacyBusy || !restoreText.trim() || backupPassphrase.trim().length < 8) && styles.disabled]}
                  >
                    <Text style={[styles.primaryButtonText, { color: palette.canvas }]}>Unlock & restore</Text>
                  </Pressable>
                </View>
              )}

              {privacyStatus && <Text style={{ fontSize: 12, fontWeight: '600', color: palette.moss }}>{privacyStatus}</Text>}
              {privacyError && <Text accessibilityRole="alert" style={[styles.errorText, { color: palette.coral }]}>{privacyError}</Text>}
            </View>
          </View>

          <View style={[styles.group, { backgroundColor: palette.surface, borderColor: palette.line }]}>
            <View style={styles.groupHeader}><Text style={[styles.groupTitle, { color: palette.inkSoft }]}>History deletion · right to erasure</Text></View>
            {(['7d', '30d', 'all'] as const).map((range) => (
              <Pressable
                key={range}
                accessibilityRole="button"
                disabled={!desktopControl.available || privacyBusy}
                onPress={() => setPendingDelete(range)}
                style={[styles.actionRow, { borderBottomColor: palette.line }]}
              >
                <Text style={[styles.actionRowTitle, { color: palette.ink }]}>
                  {range === 'all' ? 'Delete all desktop history' : `Delete last ${range === '7d' ? '7' : '30'} days`}
                </Text>
                <Text style={[styles.deleteText, { color: palette.coral }]}>Delete</Text>
              </Pressable>
            ))}
            <Pressable
              accessibilityRole="button"
              disabled={privacyBusy || !onEraseAllLocalData}
              onPress={() => setPendingDelete('everything')}
              style={[styles.actionRow, { borderBottomColor: palette.line }, !pendingDelete && styles.rowLast]}
            >
              <View style={{ flex: 1 }}>
                <Text style={[styles.actionRowTitle, { color: palette.coral }]}>Erase all local ATIRA data</Text>
                <Text style={[styles.sourceSubtitle, { color: palette.inkSoft }]}>Permanently clears all timelines, health, places, rules, labels, and desktop history</Text>
              </View>
              <Text style={[styles.deleteText, { color: palette.coral }]}>Erase all</Text>
            </Pressable>
            {pendingDelete && (
              <View style={[styles.confirmBox, { backgroundColor: palette.surfaceElevated, borderTopColor: palette.line }]}>
                <Text style={[styles.confirmText, { color: palette.ink }]}>
                  {pendingDelete === 'everything'
                    ? 'Permanently erase ALL local ATIRA records across every domain (desktop, health, places, labels, rules, and Focus config)? This cannot be undone unless you have a backup.'
                    : `Permanently remove ${pendingDelete === 'all' ? 'all desktop sessions' : `the last ${pendingDelete === '7d' ? '7' : '30'} days`} and their derived summaries?`}
                </Text>
                <View style={styles.buttonRow}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => {
                      const range = pendingDelete;
                      setPendingDelete(null);
                      setPrivacyBusy(true);
                      const op = range === 'everything' && onEraseAllLocalData
                        ? onEraseAllLocalData().then(() => setPrivacyStatus('All local ATIRA data permanently erased.'))
                        : onDeleteDesktopHistory(range as '7d' | '30d' | 'all');
                      void op.finally(() => setPrivacyBusy(false));
                    }}
                    style={[styles.dangerButton, { backgroundColor: palette.coral }]}
                  >
                    <Text style={styles.primaryButtonText}>{pendingDelete === 'everything' ? 'Confirm full erasure' : 'Confirm deletion'}</Text>
                  </Pressable>
                  <Pressable accessibilityRole="button" onPress={() => setPendingDelete(null)} style={[styles.secondaryButton, { backgroundColor: palette.surface, borderColor: palette.line }]}>
                    <Text style={[styles.secondaryButtonText, { color: palette.ink }]}>Cancel</Text>
                  </Pressable>
                </View>
              </View>
            )}
          </View>

          {/* Non-Medical Notice & Third-Party Licenses */}
          <View style={[styles.group, { backgroundColor: palette.surface, borderColor: palette.line }]}>
            <SourceRow
              title="Privacy & non-medical notice"
              subtitle="Local-first guarantees and personal wellness disclaimer"
              badge="Important"
              expanded={openNotice === 'medical'}
              onToggle={() => setOpenNotice(openNotice === 'medical' ? null : 'medical')}
            >
              <Text style={[styles.rowDetail, { color: palette.inkSoft }]}>
                ATIRA is a private, local-first personal awareness and lifestyle companion. It is NOT a medical device and is not intended to diagnose, treat, cure, or prevent any disease or clinical condition. Heart rate, HRV, sleep, and activity insights reflect personal statistical correlations only — never clinical advice.
              </Text>
              <Text style={[styles.rowDetail, { color: palette.inkSoft }]}>
                By default, all observations stay encrypted on your own devices. ATIRA never captures screenshots, keystrokes, window titles, page contents, or full URLs, and never sells or shares data with advertisers or data brokers.
              </Text>
            </SourceRow>
            <SourceRow
              title="Open-source notices"
              subtitle="MIT, Apache-2.0, and BSD third-party components"
              badge="Licenses"
              expanded={openNotice === 'licenses'}
              onToggle={() => setOpenNotice(openNotice === 'licenses' ? null : 'licenses')}
              last
            >
              <Text style={[styles.rowDetail, { color: palette.inkSoft }]}>
                ATIRA is built with open-source software including React, React Native, Expo, React Native SVG, Electron, TypeScript, and Vite (MIT / Apache-2.0 / BSD-3-Clause). Complete attribution is maintained in Docs/compliance/THIRD_PARTY_LICENSES.md.
              </Text>
            </SourceRow>
          </View>

          {/* Compact honest local storage summary */}
          <View style={styles.storageStrip}>
            <Text style={[styles.storageText, { color: palette.inkSoft }]}>
              {diagnostics?.adapter === 'desktop-encrypted' ? 'Encrypted local store' : diagnostics?.adapter === 'sqlite' ? 'Encrypted SQLite' : 'Local dev store'}
              {' · '}
              {diagnostics?.dayCount ?? 0} days · {diagnostics?.observationCount ?? 0} observations · schema v{diagnostics?.schemaVersion ?? 10}
            </Text>
          </View>
        </View>
      )}
    </ScrollView>
  );
}

function SourceRow({
  title,
  subtitle,
  badge,
  badgeLive = false,
  expanded,
  onToggle,
  last = false,
  children,
}: {
  title: string;
  subtitle: string;
  badge: string;
  badgeLive?: boolean;
  expanded: boolean;
  onToggle: () => void;
  last?: boolean;
  children: React.ReactNode;
}) {
  const { palette } = useTheme();
  return (
    <View style={[styles.rowContainer, { backgroundColor: palette.surface, borderBottomColor: palette.line }, last && styles.rowLast]}>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded }} onPress={onToggle} style={styles.sourceRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.sourceTitle, { color: palette.ink }]}>{title}</Text>
          <Text style={[styles.sourceSubtitle, { color: palette.inkSoft }]}>{subtitle}</Text>
        </View>
        <View style={[styles.badge, { backgroundColor: badgeLive ? palette.mossSoft : palette.surfaceMuted }]}>
          <Text style={[styles.badgeText, { color: badgeLive ? palette.moss : palette.inkSoft }]}>{badge}</Text>
        </View>
        <Text style={[styles.chevron, { color: palette.inkSoft }]}>{expanded ? '−' : '+'}</Text>
      </Pressable>
      {expanded && <View style={[styles.expandedBody, { borderTopColor: palette.line, backgroundColor: palette.surfaceElevated }]}>{children}</View>}
    </View>
  );
}

function PlacesContextCard({
  clustering,
  placeLabels,
  onSetPlaceLabel,
}: {
  clustering: KnownPlaceClusteringResult;
  placeLabels: Record<string, string>;
  onSetPlaceLabel: (placeId: string, label: string | null) => Promise<void>;
}) {
  const { palette } = useTheme();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  return (
    <View style={[styles.group, { backgroundColor: palette.surface, borderColor: palette.line }]}>
      <View style={styles.groupHeader}><Text style={[styles.groupTitle, { color: palette.inkSoft }]}>Recurring places ({clustering.places.length})</Text></View>
      {clustering.places.map((place, idx) => {
        const currentLabel = placeLabels[place.id] ?? place.label;
        const editing = editingId === place.id;
        return (
          <View key={place.id} style={[styles.placeRow, { borderBottomColor: palette.line }, idx === clustering.places.length - 1 && styles.rowLast]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.sourceTitle, { color: palette.ink }]}>{currentLabel}</Text>
              <Text style={[styles.sourceSubtitle, { color: palette.inkSoft }]}>{place.visitCount} visits · {place.dayCount} days</Text>
            </View>
            {editing ? (
              <View style={styles.inlineEdit}>
                <TextInput
                  value={draft}
                  onChangeText={setDraft}
                  placeholder="Place name"
                  placeholderTextColor={palette.inkSoft}
                  style={[styles.inlineInput, { borderColor: palette.line, backgroundColor: palette.canvas, color: palette.ink }]}
                />
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    void onSetPlaceLabel(place.id, draft.trim() || null);
                    setEditingId(null);
                  }}
                  style={[styles.smallButton, { backgroundColor: palette.moss }]}
                >
                  <Text style={styles.smallButtonText}>Save</Text>
                </Pressable>
              </View>
            ) : (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setDraft(currentLabel);
                  setEditingId(place.id);
                }}
              >
                <Text style={[styles.editLink, { color: palette.moss }]}>Rename</Text>
              </Pressable>
            )}
          </View>
        );
      })}
    </View>
  );
}

function DeviceActivityControls({ devices, observations, rules, onUpdateDeviceLabel, onUpdateDeviceRole, onUpsertRule, onDeleteRule }: {
  devices: DeviceRecord[];
  observations: RawObservation[];
  rules: DigitalActivityRule[];
  onUpdateDeviceLabel: (deviceId: string, label: string) => Promise<void>;
  onUpdateDeviceRole: Props['onUpdateDeviceRole'];
  onUpsertRule: (rule: Omit<DigitalActivityRule, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onDeleteRule: (id: string) => Promise<void>;
}) {
  const { palette } = useTheme();
  const digitalDevices = useMemo(() => devices.filter((device) => ['computer', 'phone', 'tablet'].includes(device.deviceClass)
    || observations.some((observation) => observation.deviceId === device.id && ['desktop_foreground', 'app_foreground', 'browser_foreground'].includes(observation.kind))), [devices, observations]);
  const [selectedDeviceId, setSelectedDeviceId] = useState(() => digitalDevices.find((device) => device.deviceClass === 'computer' && !device.id.startsWith('legacy-'))?.id
    ?? digitalDevices[0]?.id
    ?? '');
  const [selectedApplicationId, setSelectedApplicationId] = useState<string | null>(null);
  const [applicationSearch, setApplicationSearch] = useState('');
  const [applicationFilter, setApplicationFilter] = useState<'all' | 'unresolved' | 'custom'>('all');
  const [visibleApplicationCount, setVisibleApplicationCount] = useState(25);
  const selectedDevice = digitalDevices.find((device) => device.id === selectedDeviceId) ?? digitalDevices[0];

  const applications = useMemo(() => {
    if (!selectedDevice) return [];
    const byId = new Map<string, { applicationId: string; rawName: string; sessionCount: number }>();
    for (const observation of observations) {
      if (observation.deviceId !== selectedDevice.id || !['desktop_foreground', 'app_foreground', 'browser_foreground'].includes(observation.kind)) continue;
      if (observation.payload.mocked === true || !Number.isFinite(observation.quality) || observation.quality < 0.5) continue;
      const domain = observation.kind === 'browser_foreground' && typeof observation.payload.domain === 'string' ? canonicalizeDigitalDomain(observation.payload.domain) : '';
      if (domain && isBrowserNoiseDomain(domain)) continue;
      const rawName = typeof observation.payload.application === 'string' ? observation.payload.application : '';
      const applicationId = domain ? `web:${domain}` : normalizeDigitalApplication(rawName);
      if (!applicationId) continue;
      const current = byId.get(applicationId) ?? { applicationId, rawName: domain || rawName, sessionCount: 0 };
      current.sessionCount += 1;
      byId.set(applicationId, current);
    }
    return [...byId.values()].map((item) => ({
      ...item,
      classification: item.applicationId.startsWith('web:') ? classifyDigitalDomain(item.rawName, selectedDevice.id, rules) : classifyDigitalApplication(item.rawName, selectedDevice.id, rules),
    })).filter((item) => !['atira', 'electron'].includes(item.applicationId)).sort((a, b) => b.sessionCount - a.sessionCount);
  }, [observations, rules, selectedDevice]);

  const selectedApplication = applications.find((item) => item.applicationId === selectedApplicationId) ?? null;
  const visibleApplications = filterContextApplications(applications, applicationSearch, applicationFilter);

  if (!selectedDevice) {
    return (
      <View style={[styles.emptyCard, { backgroundColor: palette.surface, borderColor: palette.line }]}>
        <Text style={[styles.sourceTitle, { color: palette.ink }]}>No devices registered yet</Text>
        <Text style={[styles.sourceSubtitle, { color: palette.inkSoft }]}>Devices and apps appear automatically once observations arrive.</Text>
      </View>
    );
  }

  return (
    <View style={[styles.contextCard, { backgroundColor: palette.surface, borderColor: palette.line }]}>
      <View style={styles.contextTop}>
        <Text style={[styles.contextTitle, { color: palette.ink }]}>Devices & app rules</Text>
        <Text style={[styles.contextMeta, { color: palette.moss }]}>{rules.length} custom {rules.length === 1 ? 'rule' : 'rules'}</Text>
      </View>

      {digitalDevices.length > 1 && (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
          {digitalDevices.map((device) => {
            const active = device.id === selectedDevice.id;
            return (
              <Pressable key={device.id} accessibilityRole="button" accessibilityState={{ selected: active }} onPress={() => { setSelectedDeviceId(device.id); setSelectedApplicationId(null); }} style={[styles.chip, { backgroundColor: active ? palette.ink : palette.surfaceMuted, borderColor: active ? palette.ink : palette.line }]}>
                <Text style={[styles.chipText, { color: active ? palette.canvas : palette.inkSoft }]}>{device.label}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}

      <DeviceLabelEditor key={`${selectedDevice.id}:${selectedDevice.label}`} device={selectedDevice} onSave={onUpdateDeviceLabel} />
      <DeviceRoleEditor device={selectedDevice} onSave={onUpdateDeviceRole} />

      <TextInput
        accessibilityLabel="Find an application or site"
        placeholder="Search apps & sites…"
        value={applicationSearch}
        onChangeText={(value) => { setApplicationSearch(value); setSelectedApplicationId(null); }}
        style={[styles.searchInput, { borderColor: palette.line, backgroundColor: palette.canvas, color: palette.ink }]}
        placeholderTextColor={palette.inkSoft}
      />

      <View style={styles.chipRow}>
        {(['all', 'unresolved', 'custom'] as const).map((filter) => {
          const active = applicationFilter === filter;
          return (
            <Pressable key={filter} accessibilityRole="button" accessibilityState={{ selected: active }} onPress={() => { setApplicationFilter(filter); setSelectedApplicationId(null); }} style={[styles.chip, { backgroundColor: active ? palette.ink : palette.surfaceMuted, borderColor: active ? palette.ink : palette.line }]}>
              <Text style={[styles.chipText, { color: active ? palette.canvas : palette.inkSoft }]}>
                {({ all: 'All', unresolved: 'Needs context', custom: 'Custom rules' })[filter]}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={[styles.appList, { borderColor: palette.line }]}>
        {visibleApplications.length === 0 ? (
          <Text style={[styles.emptyListText, { color: palette.inkSoft }]}>No matching apps or sites.</Text>
        ) : visibleApplications.slice(0, visibleApplicationCount).map((app, idx) => {
          const selected = selectedApplication?.applicationId === app.applicationId;
          return (
            <Pressable
              key={app.applicationId}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => setSelectedApplicationId(selected ? null : app.applicationId)}
              style={[styles.appRow, { borderBottomColor: palette.line, backgroundColor: selected ? palette.mossSoft : 'transparent' }, idx === Math.min(visibleApplicationCount, visibleApplications.length) - 1 && styles.rowLast]}
            >
              <View style={{ flex: 1 }}>
                <Text style={[styles.appName, { color: palette.ink }]}>{app.classification.applicationName}</Text>
                <Text style={[styles.appMeta, { color: palette.inkSoft }]}>{labelWords(app.classification.category)} · {labelWords(app.classification.purpose)}</Text>
              </View>
              <Text style={[styles.ruleTag, { color: app.classification.provenance === 'user_rule' ? palette.moss : palette.inkSoft }]}>
                {app.classification.excluded ? 'EXCLUDED' : app.classification.provenance === 'user_rule' ? 'CUSTOM' : app.classification.provenance === 'unclassified' ? 'TAG' : 'AUTO'}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {visibleApplicationCount < visibleApplications.length && (
        <Pressable accessibilityRole="button" onPress={() => setVisibleApplicationCount(visibleApplicationCount + 25)} style={[styles.secondaryButton, { backgroundColor: palette.surface, borderColor: palette.line }]}>
          <Text style={[styles.secondaryButtonText, { color: palette.ink }]}>Show more ({visibleApplications.length - visibleApplicationCount})</Text>
        </Pressable>
      )}

      {selectedApplication && (
        <ApplicationRuleEditor
          key={`${selectedDevice.id}:${selectedApplication.applicationId}:${rules.find((r) => r.deviceId === selectedDevice.id && r.applicationId === selectedApplication.applicationId)?.updatedAt ?? 'default'}`}
          deviceId={selectedDevice.id}
          applicationId={selectedApplication.applicationId}
          applicationName={selectedApplication.classification.applicationName}
          defaultCategory={selectedApplication.classification.category}
          defaultPurpose={selectedApplication.classification.purpose}
          rule={rules.find((r) => r.deviceId === selectedDevice.id && r.applicationId === selectedApplication.applicationId)}
          onSave={onUpsertRule}
          onReset={onDeleteRule}
        />
      )}
    </View>
  );
}

function DeviceRoleEditor({ device, onSave }: { device: DeviceRecord; onSave: Props['onUpdateDeviceRole'] }) {
  const { palette } = useTheme();
  const [busy, setBusy] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Text style={[styles.fieldLabel, { color: palette.inkSoft }]}>Device role</Text>
      <View style={styles.chipRow}>
        {(['unknown', 'work', 'personal', 'mixed'] as const).map((role) => {
          const active = (device.role ?? 'unknown') === role;
          return (
            <Pressable
              key={role}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              disabled={busy}
              onPress={() => { setBusy(true); void onSave(device.id, role).finally(() => setBusy(false)); }}
              style={[styles.chip, { backgroundColor: active ? palette.ink : palette.surfaceMuted, borderColor: active ? palette.ink : palette.line }]}
            >
              <Text style={[styles.chipText, { color: active ? palette.canvas : palette.inkSoft }]}>
                {role === 'unknown' ? 'Not set' : labelWords(role)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

function DeviceLabelEditor({ device, onSave }: { device: DeviceRecord; onSave: (deviceId: string, label: string) => Promise<void> }) {
  const { palette } = useTheme();
  const [label, setLabel] = useState(device.label);
  const [busy, setBusy] = useState(false);
  return (
    <View style={styles.inlineEdit}>
      <TextInput accessibilityLabel="Device name" value={label} onChangeText={setLabel} style={[styles.inlineInput, { borderColor: palette.line, backgroundColor: palette.canvas, color: palette.ink }]} />
      <Pressable
        accessibilityRole="button"
        disabled={busy || !label.trim() || label.trim() === device.label}
        onPress={() => { setBusy(true); void onSave(device.id, label).finally(() => setBusy(false)); }}
        style={[styles.smallButton, { backgroundColor: palette.moss }, (busy || !label.trim() || label.trim() === device.label) && styles.disabled]}
      >
        <Text style={styles.smallButtonText}>{busy ? 'Saving…' : 'Rename'}</Text>
      </Pressable>
    </View>
  );
}

function ApplicationRuleEditor({ deviceId, applicationId, applicationName, defaultCategory, defaultPurpose, rule, onSave, onReset }: {
  deviceId: string;
  applicationId: string;
  applicationName: string;
  defaultCategory: DigitalActivityCategory;
  defaultPurpose: ActivityPurpose;
  rule?: DigitalActivityRule;
  onSave: (rule: Omit<DigitalActivityRule, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onReset: (id: string) => Promise<void>;
}) {
  const { palette } = useTheme();
  const [alias, setAlias] = useState(rule?.alias ?? '');
  const [category, setCategory] = useState<DigitalActivityCategory>(rule?.category ?? defaultCategory);
  const [purpose, setPurpose] = useState<ActivityPurpose>(rule?.purpose ?? defaultPurpose);
  const [excluded, setExcluded] = useState(rule?.excluded ?? false);
  const [busy, setBusy] = useState(false);
  const categories: DigitalActivityCategory[] = ['creation', 'communication', 'learning', 'entertainment', 'browser', 'ai_assistance', 'other'];
  const purposes: ActivityPurpose[] = ['work', 'learning', 'personal', 'unknown'];

  const save = async () => {
    setBusy(true);
    try { await onSave({ deviceId, applicationId, alias: alias.trim() || undefined, category, purpose, excluded }); }
    finally { setBusy(false); }
  };

  return (
    <View style={[styles.ruleEditor, { backgroundColor: palette.surfaceElevated, borderColor: palette.line }]}>
      <Text style={[styles.sourceTitle, { color: palette.ink }]}>{applicationName}</Text>
      <TextInput accessibilityLabel="Display name" value={alias} onChangeText={setAlias} placeholder={`Display as ${applicationName}`} placeholderTextColor={palette.inkSoft} style={[styles.searchInput, { borderColor: palette.line, backgroundColor: palette.canvas, color: palette.ink }]} />
      <Text style={[styles.fieldLabel, { color: palette.inkSoft }]}>Category</Text>
      <View style={styles.chipRow}>
        {categories.map((item) => {
          const active = item === category;
          return (
            <Pressable key={item} accessibilityRole="button" accessibilityState={{ selected: active }} onPress={() => setCategory(item)} style={[styles.chip, { backgroundColor: active ? palette.ink : palette.surfaceMuted, borderColor: active ? palette.ink : palette.line }]}>
              <Text style={[styles.chipText, { color: active ? palette.canvas : palette.inkSoft }]}>{labelWords(item)}</Text>
            </Pressable>
          );
        })}
      </View>
      <Text style={[styles.fieldLabel, { color: palette.inkSoft }]}>Purpose</Text>
      <View style={styles.chipRow}>
        {purposes.map((item) => {
          const active = item === purpose;
          return (
            <Pressable key={item} accessibilityRole="button" accessibilityState={{ selected: active }} onPress={() => setPurpose(item)} style={[styles.chip, { backgroundColor: active ? palette.ink : palette.surfaceMuted, borderColor: active ? palette.ink : palette.line }]}>
              <Text style={[styles.chipText, { color: active ? palette.canvas : palette.inkSoft }]}>{labelWords(item)}</Text>
            </Pressable>
          );
        })}
      </View>
      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: excluded }} onPress={() => setExcluded((v) => !v)} style={styles.excludeRow}>
        <View style={[styles.checkBox, { borderColor: excluded ? palette.coral : palette.line, backgroundColor: excluded ? palette.coral : palette.surface }]}><Text style={styles.checkMark}>{excluded ? '✓' : ''}</Text></View>
        <Text style={[styles.sourceSubtitle, { color: palette.inkSoft }]}>Exclude from summaries (raw data stays intact)</Text>
      </Pressable>
      <View style={styles.buttonRow}>
        <Pressable accessibilityRole="button" disabled={busy} onPress={() => void save()} style={[styles.primaryButton, { backgroundColor: palette.ink }, busy && styles.disabled]}>
          <Text style={[styles.primaryButtonText, { color: palette.canvas }]}>{busy ? 'Saving…' : 'Save rule'}</Text>
        </Pressable>
        {rule && (
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => { setBusy(true); void onReset(rule.id).finally(() => setBusy(false)); }} style={[styles.secondaryButton, { backgroundColor: palette.surface, borderColor: palette.line }]}>
            <Text style={[styles.secondaryButtonText, { color: palette.ink }]}>Reset</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}

function SettingToggle({ title, detail, value, onPress, last = false }: { title: string; detail: string; value: boolean; onPress: () => void; last?: boolean }) {
  const { palette } = useTheme();
  return (
    <Pressable accessibilityRole="switch" accessibilityState={{ checked: value }} aria-checked={value} onPress={onPress} style={[styles.settingRow, { borderBottomColor: palette.line }, last && styles.rowLast]}>
      <View style={{ flex: 1, paddingRight: 12 }}>
        <Text style={[styles.sourceTitle, { color: palette.ink }]}>{title}</Text>
        <Text style={[styles.sourceSubtitle, { color: palette.inkSoft }]}>{detail}</Text>
      </View>
      <View style={[styles.toggle, { backgroundColor: value ? palette.moss : palette.surfaceMuted }]}><View style={[styles.toggleKnob, { backgroundColor: palette.white }, value && styles.toggleKnobOn]} /></View>
    </Pressable>
  );
}

function labelWords(value: string) { return value.replaceAll('_', ' ').replace(/^./, (letter) => letter.toUpperCase()); }
function labelBrowser(value: string) { return ({ chrome: 'Chrome', edge: 'Edge', brave: 'Brave', opera: 'Opera', firefox: 'Firefox', safari: 'Safari' } as Record<string, string>)[value] ?? 'Browser'; }

const styles = createAppStyles({
  content: { paddingHorizontal: 24, paddingTop: 28, paddingBottom: 110, width: '100%', maxWidth: 920, alignSelf: 'center' },
  title: { fontSize: 32, fontWeight: '700', color: colours.ink, letterSpacing: -0.8 },
  subtitle: { fontSize: 13, color: colours.inkSoft, marginTop: 2 },

  tabRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 20, marginBottom: 18 },
  tabPill: { paddingHorizontal: 16, paddingVertical: 9, borderRadius: radius.pill, backgroundColor: colours.surface, borderWidth: 1, borderColor: colours.line },
  tabPillActive: { backgroundColor: colours.ink, borderColor: colours.ink },
  tabLabel: { fontSize: 13, fontWeight: '600', color: colours.inkSoft },
  tabLabelActive: { color: colours.white },

  group: { backgroundColor: colours.surface, borderRadius: radius.large, borderWidth: 1, borderColor: colours.line, overflow: 'hidden' },
  groupHeader: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 6 },
  groupTitle: { fontSize: 11, fontWeight: '700', color: colours.inkSoft, letterSpacing: 0.7, textTransform: 'uppercase' },
  rowContainer: { borderBottomWidth: 1, borderBottomColor: colours.line },
  rowLast: { borderBottomWidth: 0 },
  sourceRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 16, gap: 12 },
  sourceTitle: { fontSize: 14, fontWeight: '700', color: colours.ink },
  sourceSubtitle: { fontSize: 12, color: colours.inkSoft, marginTop: 2 },
  badge: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: colours.surfaceMuted },
  badgeLive: { backgroundColor: colours.mossSoft },
  badgeText: { fontSize: 11, fontWeight: '700', color: colours.inkSoft },
  badgeTextLive: { color: colours.moss },
  chevron: { fontSize: 18, fontWeight: '600', color: colours.inkSoft, width: 18, textAlign: 'center' },
  expandedBody: { borderTopWidth: 1, borderTopColor: colours.line, backgroundColor: '#FAF9F5', padding: 18, gap: 12 },
  rowDetail: { fontSize: 12, color: colours.inkSoft },

  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  metaChip: { fontSize: 11, fontWeight: '600', color: colours.moss, backgroundColor: colours.mossSoft, paddingHorizontal: 10, paddingVertical: 4, borderRadius: radius.pill, overflow: 'hidden' },
  buttonRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  primaryButton: { backgroundColor: colours.ink, borderRadius: radius.small, paddingHorizontal: 16, paddingVertical: 10, alignItems: 'center', justifyContent: 'center' },
  primaryButtonText: { color: colours.white, fontSize: 12, fontWeight: '700' },
  secondaryButton: { backgroundColor: colours.surface, borderRadius: radius.small, borderWidth: 1, borderColor: colours.line, paddingHorizontal: 14, paddingVertical: 10, alignItems: 'center', justifyContent: 'center' },
  secondaryButtonText: { color: colours.ink, fontSize: 12, fontWeight: '600' },
  dangerButton: { backgroundColor: colours.coral, borderRadius: radius.small, paddingHorizontal: 16, paddingVertical: 10, alignItems: 'center', justifyContent: 'center' },
  disabled: { opacity: 0.48 },
  errorText: { color: colours.coral, fontSize: 12 },

  codeBox: { backgroundColor: colours.surface, borderRadius: radius.small, borderWidth: 1, borderColor: colours.line, padding: 14, alignItems: 'center' },
  codeLabel: { fontSize: 10, fontWeight: '700', color: colours.inkSoft, letterSpacing: 0.8 },
  codeValue: { fontSize: 24, fontWeight: '700', color: colours.ink, letterSpacing: 5, marginTop: 4 },

  placeRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 13, borderBottomWidth: 1, borderBottomColor: colours.line, gap: 10 },
  editLink: { fontSize: 12, fontWeight: '700', color: colours.moss },

  contextCard: { backgroundColor: colours.surface, borderRadius: radius.large, borderWidth: 1, borderColor: colours.line, padding: 18, gap: 12 },
  contextTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  contextTitle: { fontSize: 16, fontWeight: '700', color: colours.ink },
  contextMeta: { fontSize: 11, fontWeight: '700', color: colours.moss },
  fieldLabel: { fontSize: 11, fontWeight: '700', color: colours.inkSoft },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.pill, backgroundColor: colours.surfaceMuted, borderWidth: 1, borderColor: colours.line },
  chipActive: { backgroundColor: colours.ink, borderColor: colours.ink },
  chipText: { fontSize: 11, fontWeight: '600', color: colours.inkSoft },
  chipTextActive: { color: colours.white },

  inlineEdit: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  inlineInput: { flex: 1, minWidth: 140, minHeight: 38, borderRadius: radius.small, borderWidth: 1, borderColor: colours.line, backgroundColor: colours.canvas, paddingHorizontal: 10, fontSize: 12, color: colours.ink },
  smallButton: { backgroundColor: colours.moss, borderRadius: radius.small, paddingHorizontal: 14, minHeight: 38, alignItems: 'center', justifyContent: 'center' },
  smallButtonText: { color: colours.white, fontSize: 12, fontWeight: '700' },

  searchInput: { minHeight: 40, borderRadius: radius.small, borderWidth: 1, borderColor: colours.line, backgroundColor: colours.canvas, paddingHorizontal: 12, fontSize: 12, color: colours.ink },
  appList: { borderWidth: 1, borderColor: colours.line, borderRadius: radius.medium, overflow: 'hidden' },
  appRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: colours.line },
  appRowSelected: { backgroundColor: colours.mossSoft },
  appName: { fontSize: 13, fontWeight: '600', color: colours.ink },
  appMeta: { fontSize: 11, color: colours.inkSoft },
  ruleTag: { fontSize: 10, fontWeight: '700', color: colours.inkSoft },
  ruleTagCustom: { color: colours.moss },
  emptyListText: { fontSize: 12, color: colours.inkSoft, padding: 14 },
  emptyCard: { backgroundColor: colours.surface, borderRadius: radius.large, borderWidth: 1, borderColor: colours.line, padding: 20 },

  ruleEditor: { backgroundColor: '#FAF9F5', borderRadius: radius.medium, borderWidth: 1, borderColor: colours.line, padding: 14, gap: 10 },
  excludeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  checkBox: { width: 18, height: 18, borderRadius: 5, borderWidth: 1, borderColor: colours.line, backgroundColor: colours.surface, alignItems: 'center', justifyContent: 'center' },
  checkBoxOn: { backgroundColor: colours.coral, borderColor: colours.coral },
  checkMark: { color: colours.white, fontSize: 11, fontWeight: '700' },

  settingRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 18, paddingVertical: 15, borderBottomWidth: 1, borderBottomColor: colours.line },
  toggle: { width: 44, height: 26, borderRadius: 13, backgroundColor: colours.surfaceMuted, padding: 3, justifyContent: 'center' },
  toggleOn: { backgroundColor: colours.moss },
  toggleKnob: { width: 20, height: 20, borderRadius: 10, backgroundColor: colours.surface },
  toggleKnobOn: { alignSelf: 'flex-end' },

  actionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 18, paddingVertical: 14, borderBottomWidth: 1, borderBottomColor: colours.line },
  actionRowTitle: { fontSize: 13, fontWeight: '600', color: colours.ink },
  deleteText: { fontSize: 12, fontWeight: '700', color: colours.coral },
  confirmBox: { padding: 16, backgroundColor: '#FAF9F5', borderTopWidth: 1, borderTopColor: colours.line, gap: 10 },
  confirmText: { fontSize: 12, color: colours.ink },

  storageStrip: { alignItems: 'center', paddingVertical: 4 },
  storageText: { fontSize: 11, color: colours.inkSoft },
});
