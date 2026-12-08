import { StatusBar } from 'expo-status-bar';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, SafeAreaView, Text, useWindowDimensions, View } from 'react-native';
import { partitionBehaviorPatterns } from './src/analytics/behaviorPatterns';
import type { DenominatorKind } from './src/analytics/denominatorLensEngine';
import { EventDetailModal } from './src/components/EventDetailModal';
import { selectTimelineDay, timelineDaysWithToday } from './src/data/daySelection';
import { useTimelineStore } from './src/data/useTimelineStore';
import { buildDevPreviewBundle, isDevPreviewAvailable } from './src/dev/devPreviewDataset';
import { runBottomUpDiscovery } from './src/ontology/bottomUpDiscoveryEngine';
import { PatternsScreen } from './src/screens/PatternsScreen';
import { TimelineScreen } from './src/screens/TimelineScreen';
import { YouScreen } from './src/screens/YouScreen';
import { radius, shadow, ThemeProvider, useTheme } from './src/theme';

type TabId = 'timeline' | 'patterns' | 'you';

const tabs: { id: TabId; label: string; icon: string }[] = [
  { id: 'timeline', label: 'Timeline', icon: '◷' },
  { id: 'patterns', label: 'Patterns', icon: '✦' },
  { id: 'you', label: 'You', icon: '◉' },
];

export default function App() {
  return (
    <ThemeProvider>
      <AtiraShell />
    </ThemeProvider>
  );
}

function AtiraShell() {
  const { mode, palette, toggleMode } = useTheme();
  const [activeTab, setActiveTab] = useState<TabId>('timeline');
  const [activeLens, setActiveLens] = useState<DenominatorKind | null>(null);
  const [selectedDayId, setSelectedDayId] = useState(() => localDayId(new Date()));
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const devPreviewSupported = isDevPreviewAvailable();
  const [devPreviewOn, setDevPreviewOn] = useState(false);
  const [devPlaceLabels, setDevPlaceLabels] = useState<Record<string, string>>({});

  const store = useTimelineStore();
  const devBundle = useMemo(() => (devPreviewSupported && devPreviewOn ? buildDevPreviewBundle(new Date()) : null), [devPreviewSupported, devPreviewOn]);

  // Active view switches cleanly between real local store and strictly dev-only in-memory preview
  const effectiveDays = devBundle ? devBundle.days : timelineDaysWithToday(store.days, new Date());
  const effectiveObservations = devBundle ? devBundle.observations : store.observations;
  const effectiveDevices = devBundle ? devBundle.devices : store.devices;
  const effectiveLocationSegments = devBundle ? devBundle.locationSegments : store.locationSegments;
  const effectivePlaceLabels = useMemo(
    () => (devBundle ? { ...devBundle.placeLabels, ...devPlaceLabels } : store.placeLabels),
    [devBundle, devPlaceLabels, store.placeLabels],
  );
  const effectiveKnownPlaceClustering = useMemo(() => {
    if (!devBundle) return store.knownPlaceClustering;
    return {
      ...devBundle.knownPlaceClustering,
      places: devBundle.knownPlaceClustering.places.map((p) => ({
        ...p,
        label: effectivePlaceLabels[p.id] ?? p.label,
      })),
    };
  }, [devBundle, store.knownPlaceClustering, effectivePlaceLabels]);

  const handleSetPlaceLabel = async (placeId: string, label: string | null) => {
    if (devBundle) {
      setDevPlaceLabels((prev) => {
        const next = { ...prev };
        const trimmed = label?.trim() ?? '';
        if (!trimmed) delete next[placeId];
        else next[placeId] = trimmed;
        return next;
      });
      return;
    }
    await store.setPlaceLabel(placeId, label);
  };

  const { width } = useWindowDimensions();
  const selectedDay = selectTimelineDay(effectiveDays, selectedDayId, new Date());
  const selectedEvent = effectiveDays.flatMap((day) => day.events).find((event) => event.id === selectedEventId) ?? null;
  const selectedEventDay = selectedEvent ? effectiveDays.find((day) => day.events.some((event) => event.id === selectedEvent.id)) : null;
  const realLocationSegmentIds = new Set(effectiveLocationSegments.filter((segment) => segment.origin === 'real').map((segment) => segment.id));
  const realKnownPlaceCount = effectiveKnownPlaceClustering.places.filter((place) => effectiveKnownPlaceClustering.assignments.some((assignment) => assignment.placeId === place.id && realLocationSegmentIds.has(assignment.segmentId))).length;
  const observedDayCount = useMemo(() => new Set(effectiveObservations.map((item) => item.startedAt.slice(0, 10))).size, [effectiveObservations]);
  const isDesktop = Platform.OS === 'web' && width >= 900;
  const desktopLive = store.desktopRecording.healthy;

  const whisperHeadline = useMemo(() => {
    const cross = runBottomUpDiscovery({
      observations: effectiveObservations,
      locationSegments: effectiveLocationSegments,
      knownPlaceClustering: effectiveKnownPlaceClustering,
      devices: effectiveDevices,
      rules: store.digitalActivityRules,
      placeLabels: effectivePlaceLabels,
      discoveryFeedback: store.discoveryFeedback,
    });
    if (cross.discoveries.length > 0) return cross.discoveries[0].title;
    const active = partitionBehaviorPatterns(store.patternRecords).visible;
    return active[0]?.title ?? null;
  }, [effectiveObservations, effectiveLocationSegments, effectiveKnownPlaceClustering, effectiveDevices, store.digitalActivityRules, effectivePlaceLabels, store.discoveryFeedback, store.patternRecords]);

  const jumpToLens = (lens: DenominatorKind) => {
    setActiveLens(lens);
    setActiveTab('timeline');
  };

  const currentScreen = useMemo(() => {
    if (!selectedDay) return null;
    if (activeTab === 'patterns') {
      return (
        <PatternsScreen
          observations={effectiveObservations}
          devices={effectiveDevices}
          rules={store.digitalActivityRules}
          patterns={devBundle ? [] : store.patternRecords}
          locationSegments={effectiveLocationSegments}
          knownPlaceClustering={effectiveKnownPlaceClustering}
          placeLabels={effectivePlaceLabels}
          discoveryFeedback={store.discoveryFeedback}
          onFeedback={store.setPatternFeedback}
          onExplanationFeedback={store.setExplanationFeedback}
          onSetPlaceLabel={handleSetPlaceLabel}
          onSetDiscoveryFeedback={store.setDiscoveryFeedback}
          onInspectLens={jumpToLens}
          browserIntegration={store.browserIntegration}
          onUpsertRule={store.upsertDigitalActivityRule}
          desktopRecording={store.desktopRecording}
        />
      );
    }
    if (activeTab === 'you') {
      return (
        <YouScreen
          onImportPairedDevice={store.importPairedDevice}
          onExportPairedDevice={store.exportPairedDevice}
          onRemovePairedDevice={store.removePairedDevice}
          collectorStatuses={store.collectorStatuses}
          diagnostics={store.diagnostics}
          actionError={store.actionError}
          onSyncDesktopActivity={store.syncDesktopActivity}
          knownPlaceCount={realKnownPlaceCount}
          knownPlaceClustering={effectiveKnownPlaceClustering}
          placeLabels={effectivePlaceLabels}
          onSetPlaceLabel={handleSetPlaceLabel}
          devices={effectiveDevices}
          observations={effectiveObservations}
          digitalActivityRules={store.digitalActivityRules}
          onUpdateDeviceLabel={store.updateDeviceLabel}
          onUpdateDeviceRole={store.updateDeviceRole}
          onUpsertDigitalActivityRule={store.upsertDigitalActivityRule}
          onDeleteDigitalActivityRule={store.deleteDigitalActivityRule}
          desktopControl={store.desktopControl}
          desktopRecording={store.desktopRecording}
          onSetDesktopPaused={store.setDesktopPaused}
          onSetDesktopAutoLaunch={store.setDesktopAutoLaunch}
          onDeleteDesktopHistory={store.deleteDesktopHistory}
          onExportFullDataJson={store.exportFullDataJson}
          onCreateEncryptedBackup={store.createEncryptedBackup}
          onRestoreEncryptedBackup={store.restoreEncryptedBackup}
          onEraseAllLocalData={store.eraseAllLocalData}
          browserIntegration={store.browserIntegration}
          onRequestBrowserPairingCode={store.requestBrowserPairingCode}
          onDisconnectBrowser={store.disconnectBrowserIntegration}
          iosFocusConfig={store.iosFocusConfig}
          onSaveIosFocusConfig={store.saveIosFocusConfig}
        />
      );
    }
    return (
      <TimelineScreen
        observations={effectiveObservations}
        devices={effectiveDevices}
        rules={store.digitalActivityRules}
        onSavePurpose={store.upsertDigitalActivityRule}
        desktopRecording={store.desktopRecording}
        days={effectiveDays}
        selectedDay={selectedDay}
        locationSegments={effectiveLocationSegments}
        knownPlaceClustering={effectiveKnownPlaceClustering}
        placeLabels={effectivePlaceLabels}
        onSetPlaceLabel={handleSetPlaceLabel}
        whisperHeadline={whisperHeadline}
        activeLens={activeLens}
        onChangeLens={setActiveLens}
        onOpenPatterns={() => setActiveTab('patterns')}
        onOpenSources={() => setActiveTab('you')}
        onSelectDay={setSelectedDayId}
        onOpenEvent={(event) => setSelectedEventId(event.id)}
      />
    );
  }, [activeLens, activeTab, devBundle, effectiveDays, effectiveDevices, effectiveKnownPlaceClustering, effectiveLocationSegments, effectiveObservations, effectivePlaceLabels, realKnownPlaceCount, selectedDay, store, whisperHeadline]);

  if (store.loading) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: palette.canvas, alignItems: 'center', justifyContent: 'center', padding: 32 }}>
        <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
        <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: palette.ink, alignItems: 'center', justifyContent: 'center', marginBottom: 20 }}>
          <Text style={{ color: palette.canvas, fontSize: 22, fontWeight: '700' }}>A</Text>
        </View>
        <ActivityIndicator color={palette.moss} size="large" />
        <Text style={{ color: palette.ink, fontSize: 19, fontWeight: '700', marginTop: 16 }}>Opening ATIRA</Text>
        <Text style={{ color: palette.inkSoft, fontSize: 13, marginTop: 6 }}>Loading your local timeline…</Text>
      </SafeAreaView>
    );
  }

  if (store.error || !selectedDay) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: palette.canvas, alignItems: 'center', justifyContent: 'center', padding: 32 }}>
        <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
        <Text style={{ color: palette.ink, fontSize: 19, fontWeight: '700' }}>ATIRA couldn’t open its local store.</Text>
        <Text style={{ color: palette.inkSoft, fontSize: 13, marginTop: 6 }}>{store.error ?? 'No timeline data available.'}</Text>
        <Pressable accessibilityRole="button" onPress={() => void store.retry()} style={{ backgroundColor: palette.ink, borderRadius: radius.pill, paddingHorizontal: 18, paddingVertical: 11, marginTop: 18 }}>
          <Text style={{ color: palette.canvas, fontSize: 12, fontWeight: '700' }}>Try again</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: palette.canvas, paddingTop: Platform.OS === 'android' ? 26 : 0 }}>
      <StatusBar style={mode === 'dark' ? 'light' : 'dark'} />
      {isDesktop ? (
        <View style={{ flex: 1, flexDirection: 'row', backgroundColor: palette.canvas }}>
          {/* Atmospheric Slim Desktop Sidebar */}
          <View style={{ width: 232, backgroundColor: palette.canvasDeep, borderRightWidth: 1, borderRightColor: palette.line, paddingHorizontal: 16, paddingTop: 26, paddingBottom: 18 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 6 }}>
              <View style={{ width: 34, height: 34, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: palette.moss, marginRight: 10 }}>
                <Text style={{ color: palette.canvasDeep, fontSize: 15, fontWeight: '800' }}>A</Text>
              </View>
              <View style={{ flex: 1 }}>
                <Text style={{ color: palette.ink, fontSize: 16, fontWeight: '700', letterSpacing: 1.2 }}>ATIRA</Text>
                <Text style={{ color: palette.inkSoft, fontSize: 10, fontWeight: '600', letterSpacing: 0.7 }}>PERSONAL INTELLIGENCE</Text>
              </View>
            </View>

            <View style={{ marginTop: 30, gap: 4 }}>
              {tabs.map((tab) => {
                const selected = tab.id === activeTab;
                return (
                  <Pressable
                    key={tab.id}
                    accessibilityRole="tab"
                    accessibilityState={{ selected }}
                    onPress={() => { setActiveTab(tab.id); if (tab.id !== 'timeline') setActiveLens(null); }}
                    style={({ pressed }) => ({
                      minHeight: 44,
                      borderRadius: 12,
                      flexDirection: 'row',
                      alignItems: 'center',
                      paddingHorizontal: 12,
                      backgroundColor: selected ? palette.mossSoft : 'transparent',
                      opacity: pressed ? 0.75 : 1,
                    })}
                  >
                    <Text style={{ width: 26, color: selected ? palette.moss : palette.inkMuted, fontSize: 16, fontWeight: '700' }}>{tab.icon}</Text>
                    <Text style={{ color: selected ? palette.moss : palette.inkSoft, fontSize: 13, fontWeight: selected ? '700' : '600' }}>{tab.label}</Text>
                  </Pressable>
                );
              })}
            </View>

            {/* Footer Controls: Theme Switcher + Strictly __DEV__ 3-Pillar Preview + Live Status */}
            <View style={{ marginTop: 'auto', gap: 8 }}>
              <Pressable
                accessibilityRole="button"
                onPress={toggleMode}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  paddingHorizontal: 12,
                  paddingVertical: 9,
                  borderRadius: 12,
                  backgroundColor: palette.surface,
                  borderWidth: 1,
                  borderColor: palette.line,
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: '600', color: palette.ink }}>
                  {mode === 'dark' ? '◐ Obsidian' : '☀ Alabaster'}
                </Text>
                <Text style={{ fontSize: 10, fontWeight: '700', color: palette.moss }}>Switch</Text>
              </Pressable>

              {devPreviewSupported && (
                <Pressable
                  accessibilityRole="switch"
                  accessibilityState={{ checked: devPreviewOn }}
                  onPress={() => { setDevPreviewOn((v) => !v); setActiveLens(null); }}
                  style={{
                    paddingHorizontal: 12,
                    paddingVertical: 9,
                    borderRadius: 12,
                    backgroundColor: devPreviewOn ? palette.indigoSoft : palette.surface,
                    borderWidth: 1,
                    borderColor: devPreviewOn ? palette.indigo : palette.line,
                  }}
                >
                  <Text style={{ fontSize: 10, fontWeight: '800', letterSpacing: 0.7, color: devPreviewOn ? palette.indigo : palette.inkMuted }}>
                    DEV ONLY · IN-MEMORY
                  </Text>
                  <Text style={{ fontSize: 12, fontWeight: '700', color: palette.ink, marginTop: 2 }}>
                    {devPreviewOn ? '✓ 3-Pillar Preview ON' : 'Preview 3-Pillar Life'}
                  </Text>
                </Pressable>
              )}

              <View style={{ borderTopWidth: 1, borderTopColor: palette.line, paddingTop: 12, paddingHorizontal: 4 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: desktopLive ? palette.mossGlow : palette.amber, marginRight: 8 }} />
                  <Text style={{ color: palette.ink, fontSize: 12, fontWeight: '600' }}>{store.desktopRecording.label}</Text>
                </View>
                <Text style={{ color: palette.inkSoft, fontSize: 11, marginTop: 3 }}>
                  {observedDayCount} {observedDayCount === 1 ? 'day' : 'days'} · {devPreviewOn ? 'dev preview' : 'local-first'}
                </Text>
              </View>
            </View>
          </View>

          <View style={{ flex: 1, minWidth: 0, backgroundColor: palette.canvas }}>
            {currentScreen}
          </View>
        </View>
      ) : (
        <View style={{ flex: 1, backgroundColor: palette.canvas }}>
          {/* Compact mobile utility bar for Theme + Dev Preview */}
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingHorizontal: 20, paddingTop: 10, paddingBottom: 2 }}>
            <Text style={{ fontSize: 12, fontWeight: '800', letterSpacing: 1.2, color: palette.moss }}>ATIRA</Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {devPreviewSupported && (
                <Pressable
                  accessibilityRole="switch"
                  accessibilityState={{ checked: devPreviewOn }}
                  onPress={() => { setDevPreviewOn((v) => !v); setActiveLens(null); }}
                  style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: devPreviewOn ? palette.indigoSoft : palette.surface, borderWidth: 1, borderColor: devPreviewOn ? palette.indigo : palette.line }}
                >
                  <Text style={{ fontSize: 10, fontWeight: '700', color: devPreviewOn ? palette.indigo : palette.inkSoft }}>
                    {devPreviewOn ? '✓ 3-Pillar Dev' : 'Dev Preview'}
                  </Text>
                </Pressable>
              )}
              <Pressable
                accessibilityRole="button"
                onPress={toggleMode}
                style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.line }}
              >
                <Text style={{ fontSize: 11, fontWeight: '700', color: palette.ink }}>{mode === 'dark' ? '☀' : '◐'}</Text>
              </Pressable>
            </View>
          </View>

          <View style={{ flex: 1 }}>{currentScreen}</View>

          <View style={{ position: 'absolute', bottom: Platform.OS === 'web' ? 14 : 10, left: 16, right: 16, alignItems: 'center' }}>
            <View style={{ width: '100%', maxWidth: 420, minHeight: 62, borderRadius: radius.large, padding: 6, flexDirection: 'row', backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.line, ...shadow }}>
              {tabs.map((tab) => {
                const selected = tab.id === activeTab;
                return (
                  <Pressable
                    key={tab.id}
                    accessibilityRole="tab"
                    accessibilityState={{ selected }}
                    onPress={() => { setActiveTab(tab.id); if (tab.id !== 'timeline') setActiveLens(null); }}
                    style={{ flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 16, backgroundColor: selected ? palette.ink : 'transparent' }}
                  >
                    <Text style={{ color: selected ? palette.canvas : palette.inkSoft, fontSize: 17, fontWeight: '700' }}>{tab.icon}</Text>
                    <Text style={{ color: selected ? palette.canvas : palette.inkSoft, fontSize: 11, fontWeight: '600', marginTop: 2 }}>{tab.label}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        </View>
      )}
      <EventDetailModal
        event={selectedEvent}
        onClose={() => setSelectedEventId(null)}
        onConfirm={(eventId) => {
          if (!selectedEventDay) return;
          void store.updateEvent({ dayId: selectedEventDay.id, eventId, action: 'confirm' }).then(() => setSelectedEventId(null));
        }}
        onCorrect={(eventId, title) => {
          if (!selectedEventDay) return;
          void store.updateEvent({ dayId: selectedEventDay.id, eventId, action: 'relabel', correctedTitle: title }).then(() => setSelectedEventId(null));
        }}
      />
    </SafeAreaView>
  );
}

function localDayId(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}
