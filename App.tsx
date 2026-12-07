import { StatusBar } from 'expo-status-bar';
import { useMemo, useState } from 'react';
import { ActivityIndicator, Platform, Pressable, SafeAreaView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { EventDetailModal } from './src/components/EventDetailModal';
import { useTimelineStore } from './src/data/useTimelineStore';
import { selectTimelineDay, timelineDaysWithToday } from './src/data/daySelection';
import { AppProfile } from './src/domain/types';
import { profiles } from './src/fixtures/demoDay';
import { PatternsScreen } from './src/screens/PatternsScreen';
import { TimelineScreen } from './src/screens/TimelineScreen';
import { YouScreen } from './src/screens/YouScreen';
import { colours, radius, shadow, createAppStyles } from './src/theme';

type TabId = 'timeline' | 'patterns' | 'you';

const tabs: { id: TabId; label: string; icon: string }[] = [
  { id: 'timeline', label: 'Timeline', icon: '◷' },
  { id: 'patterns', label: 'Patterns', icon: '✦' },
  { id: 'you', label: 'You', icon: '◉' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<TabId>('timeline');
  const [selectedDayId, setSelectedDayId] = useState(() => localDayId(new Date()));
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [profileId, setProfileId] = useState<AppProfile>('ios-global');
  const {
    days,
    collectorStatuses,
    diagnostics,
    loading,
    error,
    actionError,
    lastReconstruction,
    locationSegments,
    knownPlaceClustering,
    observations,
    devices,
    digitalActivityRules,
    patternRecords,
    setPatternFeedback,
    setExplanationFeedback,
    desktopControl,
    desktopRecording,
    browserIntegration,
    retry,
    updateEvent,
    captureLocation,
    enableBackgroundLocation,
    syncDesktopActivity,
    connectHuaweiHealth,
    disconnectHuaweiHealth,
    runSyntheticReconstruction,
    updateDeviceLabel,
    updateDeviceRole,
    importPairedDevice,
    exportPairedDevice,
    removePairedDevice,
    upsertDigitalActivityRule,
    deleteDigitalActivityRule,
    setDesktopPaused,
    setDesktopAutoLaunch,
    deleteDesktopHistory,
    requestBrowserPairingCode,
    disconnectBrowserIntegration,
  } = useTimelineStore();
  const { width } = useWindowDimensions();
  const profile = profiles.find((item) => item.id === profileId) ?? profiles[1];
  // Today without evidence is an honest empty view, not an automatic jump to
  // the last historical day. This placeholder is never written to history.
  const selectedDay = selectTimelineDay(days, selectedDayId, new Date());
  const selectedEvent = days.flatMap((day) => day.events).find((event) => event.id === selectedEventId) ?? null;
  const selectedEventDay = selectedEvent ? days.find((day) => day.events.some((event) => event.id === selectedEvent.id)) : null;
  const realLocationSegmentIds = new Set(locationSegments.filter((segment) => segment.origin === 'real').map((segment) => segment.id));
  const realKnownPlaceCount = knownPlaceClustering.places.filter((place) => knownPlaceClustering.assignments.some((assignment) => assignment.placeId === place.id && realLocationSegmentIds.has(assignment.segmentId))).length;
  const isDesktop = Platform.OS === 'web' && width >= 900;
  const showDesktopRail = width >= 1400;
  const desktopLive = desktopRecording.healthy;
  const healthCollector = collectorStatuses.find((status) => status.source === 'health');

  const currentScreen = useMemo(() => {
    if (!selectedDay) return null;
    if (activeTab === 'patterns') return <PatternsScreen observations={observations} devices={devices} rules={digitalActivityRules} patterns={patternRecords} onFeedback={setPatternFeedback} onExplanationFeedback={setExplanationFeedback} browserIntegration={browserIntegration} onUpsertRule={upsertDigitalActivityRule} desktopRecording={desktopRecording} />;
    if (activeTab === 'you') return (
      <YouScreen
        onImportPairedDevice={importPairedDevice}
        onExportPairedDevice={exportPairedDevice}
        onRemovePairedDevice={removePairedDevice}
        profile={profile}
        onChangeProfile={setProfileId}
        collectorStatuses={collectorStatuses}
        diagnostics={diagnostics}
        actionError={actionError}
        lastReconstruction={lastReconstruction}
        onCaptureLocation={captureLocation}
        onEnableBackgroundLocation={enableBackgroundLocation}
        onSyncDesktopActivity={syncDesktopActivity}
        onConnectHuaweiHealth={connectHuaweiHealth}
        onDisconnectHuaweiHealth={disconnectHuaweiHealth}
        onRunSyntheticReconstruction={runSyntheticReconstruction}
        knownPlaceCount={realKnownPlaceCount}
        devices={devices}
        observations={observations}
        digitalActivityRules={digitalActivityRules}
        onUpdateDeviceLabel={updateDeviceLabel}
        onUpdateDeviceRole={updateDeviceRole}
        onUpsertDigitalActivityRule={upsertDigitalActivityRule}
        onDeleteDigitalActivityRule={deleteDigitalActivityRule}
        desktopControl={desktopControl}
        desktopRecording={desktopRecording}
        onSetDesktopPaused={setDesktopPaused}
        onSetDesktopAutoLaunch={setDesktopAutoLaunch}
        onDeleteDesktopHistory={deleteDesktopHistory}
        browserIntegration={browserIntegration}
        onRequestBrowserPairingCode={requestBrowserPairingCode}
        onDisconnectBrowser={disconnectBrowserIntegration}
      />
    );
    return (
      <TimelineScreen
        observations={observations}
        devices={devices}
        rules={digitalActivityRules}
        onSavePurpose={upsertDigitalActivityRule}
        desktopRecording={desktopRecording}
        days={timelineDaysWithToday(days, new Date())}
        selectedDay={selectedDay}
        locationSegments={locationSegments}
        knownPlaceClustering={knownPlaceClustering}
        onSelectDay={setSelectedDayId}
        onOpenEvent={(event) => setSelectedEventId(event.id)}
      />
    );
  }, [actionError, activeTab, browserIntegration, captureLocation, collectorStatuses, connectHuaweiHealth, days, deleteDesktopHistory, deleteDigitalActivityRule, desktopControl, desktopRecording, devices, diagnostics, digitalActivityRules, disconnectBrowserIntegration, disconnectHuaweiHealth, enableBackgroundLocation, knownPlaceClustering, lastReconstruction, locationSegments, observations, patternRecords, setPatternFeedback, setExplanationFeedback, profile, requestBrowserPairingCode, runSyntheticReconstruction, selectedDay, setDesktopAutoLaunch, setDesktopPaused, syncDesktopActivity, updateDeviceLabel, updateDeviceRole, upsertDigitalActivityRule, importPairedDevice, exportPairedDevice, removePairedDevice]);

  if (loading) {
    return (
      <SafeAreaView style={styles.startup}>
        <StatusBar style="dark" />
        <View style={styles.startupMark}><Text style={styles.startupMarkText}>A</Text></View>
        <ActivityIndicator color={colours.moss} size="large" />
        <Text style={styles.startupTitle}>Opening your private timeline</Text>
        <Text style={styles.startupBody}>Preparing the local data store and collector states…</Text>
      </SafeAreaView>
    );
  }

  if (error || !selectedDay) {
    return (
      <SafeAreaView style={styles.startup}>
        <StatusBar style="dark" />
        <Text style={styles.startupTitle}>ATIRA couldn’t open its local timeline.</Text>
        <Text style={styles.startupBody}>{error ?? 'No reconstructed days are available.'}</Text>
        <Pressable accessibilityRole="button" onPress={() => void retry()} style={styles.retryButton}><Text style={styles.retryText}>Try again</Text></Pressable>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.root}>
      <StatusBar style="dark" />
      {isDesktop ? (
        <View style={[styles.appFrame, styles.desktopFrame]}>
          <View style={styles.desktopSidebar}>
            <View style={styles.desktopBrandRow}>
              <View style={styles.desktopBrandMark}><Text style={styles.desktopBrandMarkText}>A</Text></View>
              <View style={styles.desktopBrandCopy}>
                <Text style={styles.desktopBrand}>ATIRA</Text>
                <Text style={styles.desktopBrandMeta}>PERSONAL INTELLIGENCE</Text>
              </View>
            </View>
            <Text style={styles.desktopSidebarIntro}>A clearer picture of your life.</Text>
            <View style={styles.desktopNav}>
              <Text style={styles.desktopNavHeading}>YOUR SPACE</Text>
              {tabs.map((tab) => {
                const selected = tab.id === activeTab;
                return (
                  <Pressable
                    key={tab.id}
                    accessibilityRole="tab"
                    accessibilityState={{ selected }}
                    onPress={() => setActiveTab(tab.id)}
                    style={({ pressed }) => [styles.desktopNavItem, selected && styles.desktopNavItemSelected, pressed && styles.navPressed]}
                  >
                    <Text style={[styles.desktopNavIcon, selected && styles.desktopNavIconSelected]}>{tab.icon}</Text>
                    <Text style={[styles.desktopNavLabel, selected && styles.desktopNavLabelSelected]}>{tab.label}</Text>
                    {selected && <View style={styles.desktopNavIndicator} />}
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.desktopSidebarFooter}>
              <View style={styles.desktopStatusRow}>
                <View style={[styles.desktopStatusDot, desktopLive && styles.desktopStatusDotLive]} />
                <Text style={styles.desktopStatusText}>{desktopRecording.label}</Text>
              </View>
              <Text style={styles.desktopPrivacy}>Local-first · window titles off</Text>
            </View>
          </View>
          <View style={styles.desktopWorkspace}>
            <View style={styles.desktopScreen}>
              <View style={styles.workspaceTopbar}>
                <Text style={styles.workspaceBreadcrumb}>Your space  /  <Text style={{ color: colours.ink }}>{tabs.find((tab) => tab.id === activeTab)?.label}</Text></Text>
                <Pressable accessibilityRole="button" accessibilityLabel={`Manage connected sources (${desktopRecording.label})`} onPress={() => setActiveTab('you')} style={styles.sourceButton}>
                  <View style={[styles.desktopStatusDot, desktopLive && styles.desktopStatusDotLive]} />
                  <Text style={styles.sourceButtonText}>Manage sources</Text>
                  <Text style={styles.sourceButtonText}>↗</Text>
                </Pressable>
              </View>
              {currentScreen}
            </View>
            {showDesktopRail && (
              <View style={styles.desktopRail}>
                <Text style={styles.desktopRailEyebrow}>THE BIGGER PICTURE</Text>
                <Text style={styles.desktopRailTitle}>Understanding takes time.</Text>
                <View style={styles.journeyCard}>
                  <Text style={styles.journeyNumber}>{new Set(observations.map((item) => item.startedAt.slice(0, 10))).size}</Text>
                  <Text style={styles.journeyLabel}>days with observations</Text>
                  <View style={styles.journeyLine} />
                  <Text style={styles.journeyBody}>Every observed day adds context. Patterns become more useful as your history grows.</Text>
                  <Pressable accessibilityRole="button" onPress={() => setActiveTab('patterns')} style={styles.journeyAction}><Text style={styles.journeyActionText}>Explore your patterns  →</Text></Pressable>
                </View>
                <View style={styles.desktopConnectorCard}>
                  <Text style={styles.desktopConnectorHeading}>YOUR CONNECTIONS</Text>
                  {[
                    { label: 'Desktop activity', status: desktopRecording.label },
                    { label: 'Huawei Health', status: healthCollector?.state.startsWith('available') ? 'Connected' : 'Not connected' },
                    { label: 'Phone location', status: collectorStatuses.find((item) => item.source === 'location')?.state.startsWith('available') ? 'Connected' : 'Not connected' },
                  ].map((item) => <View key={item.label} style={styles.desktopConnectorRow}><Text style={styles.desktopConnectorName}>{item.label}</Text><Text style={styles.desktopConnectorState}>{item.status}</Text></View>)}
                  <Pressable accessibilityRole="button" onPress={() => setActiveTab('you')} style={styles.journeyAction}><Text style={styles.journeyActionText}>Manage connections  →</Text></Pressable>
                </View>
                <Text style={styles.railFootnote}>Your life is more than your screen. Connected sources gradually bring the rest into view.</Text>
              </View>
            )}
          </View>
        </View>
      ) : (
        <View style={styles.appFrame}>
          <View style={styles.screen}>{currentScreen}</View>
          <View style={styles.navOuter}>
            <View style={styles.nav}>
            {tabs.map((tab) => {
              const selected = tab.id === activeTab;
              return (
                <Pressable
                  key={tab.id}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                  onPress={() => setActiveTab(tab.id)}
                  style={({ pressed }) => [styles.navItem, selected && styles.navItemSelected, pressed && styles.navPressed]}
                >
                  <Text style={[styles.navIcon, selected && styles.navIconSelected]}>{tab.icon}</Text>
                  <Text style={[styles.navLabel, selected && styles.navLabelSelected]}>{tab.label}</Text>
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
          void updateEvent({ dayId: selectedEventDay.id, eventId, action: 'confirm' }).then(() => setSelectedEventId(null));
        }}
        onCorrect={(eventId, title) => {
          if (!selectedEventDay) return;
          void updateEvent({ dayId: selectedEventDay.id, eventId, action: 'relabel', correctedTitle: title }).then(() => setSelectedEventId(null));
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

const styles = createAppStyles({
  workspaceTopbar: { height: 64, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: colours.line, marginHorizontal: 24 },
  workspaceBreadcrumb: { fontSize: 12, color: colours.inkSoft },
  sourceButton: { flexDirection: 'row', gap: 8, alignItems: 'center', padding: 10, borderRadius: 10, backgroundColor: colours.surface },
  sourceButtonText: { fontSize: 12, color: colours.inkSoft },
  journeyCard: { padding: 22, backgroundColor: '#E5EEE9', borderRadius: 20, marginTop: 6 },
  journeyNumber: { fontSize: 46, fontWeight: '600', color: colours.moss, letterSpacing: -2 },
  journeyLabel: { fontSize: 13, color: colours.ink },
  journeyLine: { height: 1, backgroundColor: '#C9DAD1', marginVertical: 20 },
  journeyBody: { fontSize: 13, lineHeight: 21, color: colours.inkSoft },
  journeyAction: { paddingVertical: 14, marginTop: 8 },
  journeyActionText: { fontSize: 12, fontWeight: '600', color: colours.moss },
  railFootnote: { fontSize: 12, lineHeight: 20, color: colours.inkSoft, margin: 16 },

  startup: { flex: 1, backgroundColor: colours.canvas, alignItems: 'center', justifyContent: 'center', padding: 32 },
  startupMark: { width: 62, height: 62, borderRadius: 31, backgroundColor: colours.ink, alignItems: 'center', justifyContent: 'center', marginBottom: 22 },
  startupMarkText: { color: colours.white, fontSize: 23, fontWeight: '700' },
  startupTitle: { color: colours.ink, fontSize: 20, lineHeight: 26, fontWeight: '700', textAlign: 'center', marginTop: 18 },
  startupBody: { color: colours.inkSoft, fontSize: 12, lineHeight: 21, textAlign: 'center', marginTop: 7 },
  retryButton: { backgroundColor: colours.ink, borderRadius: radius.pill, paddingHorizontal: 18, paddingVertical: 12, marginTop: 18 },
  retryText: { color: colours.white, fontSize: 12, fontWeight: '700' },
  root: { flex: 1, backgroundColor: colours.canvas, paddingTop: Platform.OS === 'android' ? 26 : 0 },
  appFrame: { flex: 1, width: '100%', alignSelf: 'center', backgroundColor: colours.canvas },
  screen: { flex: 1 },
  navOuter: { position: 'absolute', bottom: Platform.OS === 'web' ? 14 : 8, left: 14, right: 14, alignItems: 'center' },
  nav: { width: '100%', maxWidth: 450, minHeight: 68, borderRadius: radius.large, padding: 6, flexDirection: 'row', backgroundColor: colours.surface, borderWidth: 1, borderColor: '#E0D9CE', ...shadow },
  navItem: { flex: 1, alignItems: 'center', justifyContent: 'center', borderRadius: 18 },
  navItemSelected: { backgroundColor: colours.ink },
  navIcon: { color: colours.inkSoft, fontSize: 19, lineHeight: 21, fontWeight: '700' },
  navIconSelected: { color: colours.white },
  navLabel: { color: colours.inkSoft, fontSize: 11, fontWeight: '600', marginTop: 3 },
  navLabelSelected: { color: colours.white },
  navPressed: { opacity: 0.7 },
  desktopFrame: { flexDirection: 'row', alignSelf: 'stretch' },
  desktopSidebar: { width: 244, backgroundColor: '#FDFEFC', borderRightWidth: 1, borderRightColor: colours.line, paddingHorizontal: 18, paddingTop: 32, paddingBottom: 22 },
  desktopBrandRow: { flexDirection: 'row', alignItems: 'center' },
  desktopBrandCopy: { flex: 1, minWidth: 0 },
  desktopBrandMark: { width: 38, height: 38, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: colours.moss, marginRight: 11 },
  desktopBrandMarkText: { color: colours.white, fontSize: 16, fontWeight: '700' },
  desktopBrand: { color: colours.ink, fontSize: 18, fontWeight: '700', letterSpacing: 1.2 },
  desktopBrandMeta: { color: colours.inkSoft, fontSize: 10, fontWeight: '700', letterSpacing: 1.0, marginTop: 2 },
  desktopSidebarIntro: { color: colours.inkSoft, fontSize: 13, lineHeight: 20, marginTop: 24, maxWidth: 185 },
  desktopNav: { marginTop: 42 },
  desktopNavHeading: { color: '#6E837C', fontSize: 10, fontWeight: '700', letterSpacing: 1.6, marginBottom: 10, marginLeft: 10 },
  desktopNavItem: { minHeight: 48, borderRadius: 14, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, marginBottom: 6 },
  desktopNavItemSelected: { backgroundColor: colours.mossSoft },
  desktopNavIcon: { width: 29, color: '#8FA19B', fontSize: 17, fontWeight: '700' },
  desktopNavIconSelected: { color: colours.moss },
  desktopNavLabel: { color: colours.inkSoft, fontSize: 12, fontWeight: '600' },
  desktopNavLabelSelected: { color: colours.moss },
  desktopNavIndicator: { marginLeft: 'auto', width: 6, height: 6, borderRadius: 3, backgroundColor: colours.coral },
  desktopSidebarFooter: { marginTop: 'auto', borderTopWidth: 1, borderTopColor: colours.line, paddingTop: 17 },
  desktopStatusRow: { flexDirection: 'row', alignItems: 'center' },
  desktopStatusDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colours.amber, marginRight: 8 },
  desktopStatusDotLive: { backgroundColor: '#61C39B' },
  desktopStatusText: { color: colours.inkSoft, fontSize: 12, fontWeight: '600' },
  desktopPrivacy: { color: '#738A82', fontSize: 10, fontWeight: '700', marginTop: 7 },
  desktopWorkspace: { flex: 1, width: '100%', maxWidth: 1560, alignSelf: 'stretch', marginHorizontal: 'auto', flexDirection: 'row', gap: 26, paddingHorizontal: 24 },
  desktopScreen: { flex: 1, minWidth: 0, maxWidth: 1100 },
  desktopRail: { width: 264, paddingTop: 104, paddingBottom: 24 },
  desktopRailEyebrow: { color: colours.moss, fontSize: 10, fontWeight: '700', letterSpacing: 1.5 },
  desktopRailTitle: { color: colours.ink, fontSize: 23, fontWeight: '700', letterSpacing: -0.4, marginTop: 5, marginBottom: 16 },
  desktopMetricCard: { backgroundColor: colours.ink, borderRadius: radius.large, padding: 18 },
  desktopMetricLabel: { color: '#83A69A', fontSize: 10, fontWeight: '700', letterSpacing: 1.2 },
  desktopMetricValue: { color: colours.white, fontSize: 36, lineHeight: 41, fontWeight: '700', marginTop: 7 },
  desktopMetricDetail: { color: '#AFC0BA', fontSize: 11, lineHeight: 17, marginTop: 3 },
  desktopMetricGrid: { flexDirection: 'row', gap: 8, marginTop: 8 },
  desktopSmallMetric: { flex: 1, backgroundColor: colours.surface, borderWidth: 1, borderColor: colours.line, borderRadius: radius.medium, padding: 13 },
  desktopSmallValue: { color: colours.ink, fontSize: 20, fontWeight: '700' },
  desktopSmallLabel: { color: colours.inkSoft, fontSize: 10, lineHeight: 15, marginTop: 3 },
  desktopConnectorCard: { backgroundColor: colours.surface, borderWidth: 1, borderColor: colours.line, borderRadius: radius.large, padding: 16, marginTop: 15 },
  desktopConnectorHeading: { color: colours.inkSoft, fontSize: 10, fontWeight: '700', letterSpacing: 1.2, marginBottom: 8 },
  desktopConnectorRow: { minHeight: 35, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderBottomWidth: 1, borderBottomColor: '#EEEAE3' },
  desktopConnectorRowLast: { minHeight: 35, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  desktopConnectorName: { color: colours.ink, fontSize: 12, fontWeight: '700' },
  desktopConnectorState: { color: colours.moss, fontSize: 10, fontWeight: '700', letterSpacing: 0.7 },
  desktopPrivacyCard: { flexDirection: 'row', backgroundColor: colours.mossSoft, borderRadius: radius.medium, padding: 14, marginTop: 15 },
  desktopPrivacyIcon: { color: colours.moss, fontSize: 20, width: 30, fontWeight: '700' },
  desktopPrivacyCopy: { flex: 1 },
  desktopPrivacyTitle: { color: colours.ink, fontSize: 12, fontWeight: '700' },
  desktopPrivacyBody: { color: colours.inkSoft, fontSize: 10, lineHeight: 16, marginTop: 3 },
});
