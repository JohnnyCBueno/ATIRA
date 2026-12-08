import { useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { partitionBehaviorPatterns, PatternRecord, reviewBehaviorPattern } from '../analytics/behaviorPatterns';
import type { DenominatorKind } from '../analytics/denominatorLensEngine';
import { buildDigitalAudit } from '../analytics/digitalAuditEngine';
import { buildPatternReadout, scopeDigitalObservations, selectableDigitalDevices } from '../analytics/patternReadout';
import type { BrowserIntegrationStatus } from '../collectors/desktopCollectorClient';
import type { DesktopRecordingStatus } from '../collectors/desktopRecordingStatus';
import { BottomUpDiscoveryPanel } from '../components/BottomUpDiscoveryPanel';
import { DesktopRecordingNotice } from '../components/DesktopRecordingNotice';
import { ExplanationReview } from '../components/ExplanationReview';
import { BrowserMeaningPanel } from '../components/PatternContextPanel';
import { PatternVisualizations } from '../components/PatternVisualizations';
import { DeviceRecord, DiscoveryFeedbackEntry, LocationSegmentRecord, RawObservation } from '../data/contracts';
import { DigitalActivityRule, DigitalAudit, DigitalAuditRange } from '../domain/types';
import type { ExplanationKind } from '../ontology/behaviorExplanationEngine';
import { runBottomUpDiscovery } from '../ontology/bottomUpDiscoveryEngine';
import type { KnownPlaceClusteringResult } from '../reconstruction/knownPlaceEngine';
import { colours, createAppStyles, radius, useTheme } from '../theme';

type FilterId = 'all' | 'sleep' | 'focus' | 'body' | 'places' | 'digital';

interface Props {
  desktopRecording?: DesktopRecordingStatus;
  observations: RawObservation[];
  devices: DeviceRecord[];
  rules: DigitalActivityRule[];
  patterns: PatternRecord[];
  locationSegments?: LocationSegmentRecord[];
  knownPlaceClustering?: KnownPlaceClusteringResult;
  placeLabels?: Record<string, string>;
  discoveryFeedback?: Record<string, DiscoveryFeedbackEntry>;
  onFeedback: (id: string, answer: 'fits' | 'does_not_fit' | null) => Promise<void>;
  onExplanationFeedback: (patternId: string, explanationId: ExplanationKind, answer: 'fits' | 'does_not_fit' | null) => Promise<void>;
  onSetPlaceLabel?: (placeId: string, label: string | null) => Promise<void>;
  onSetDiscoveryFeedback?: (discoveryId: string, answer: 'fits' | 'does_not_fit' | null) => Promise<void>;
  onInspectLens?: (lens: DenominatorKind) => void;
  browserIntegration?: BrowserIntegrationStatus;
  onUpsertRule?: (rule: Omit<DigitalActivityRule, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
}

const filters: { id: FilterId; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'sleep', label: 'Sleep' },
  { id: 'focus', label: 'Focus' },
  { id: 'body', label: 'Body' },
  { id: 'places', label: 'Places' },
  { id: 'digital', label: 'Digital' },
];

const ranges: { id: DigitalAuditRange; label: string }[] = [
  { id: '7d', label: '7d' },
  { id: '30d', label: '30d' },
  { id: '90d', label: '90d' },
];

const emptyPlaceClustering: KnownPlaceClusteringResult = { places: [], assignments: [] };

export function PatternsScreen({
  observations,
  devices,
  rules,
  patterns,
  locationSegments = [],
  knownPlaceClustering = emptyPlaceClustering,
  placeLabels,
  discoveryFeedback,
  onFeedback,
  onExplanationFeedback,
  onSetPlaceLabel,
  onSetDiscoveryFeedback,
  onInspectLens,
  browserIntegration,
  onUpsertRule,
  desktopRecording,
}: Props) {
  const { palette } = useTheme();
  const [filterId, setFilterId] = useState<FilterId>('all');
  const [range, setRange] = useState<DigitalAuditRange>('30d');
  const [selectedDevice, setSelectedDevice] = useState<string | null>(null);
  const [showRawNumbers, setShowRawNumbers] = useState(true);

  const selectable = useMemo(() => selectableDigitalDevices(observations, devices), [observations, devices]);
  const effectiveDevice = selectedDevice && selectable.some((d) => d.id === selectedDevice) ? selectedDevice : null;
  const scopedObservations = useMemo(() => scopeDigitalObservations(observations, effectiveDevice), [observations, effectiveDevice]);
  const audit = useMemo(() => buildDigitalAudit(scopedObservations, devices, rules, range), [devices, scopedObservations, range, rules]);
  const readout = useMemo(() => buildPatternReadout(audit, scopedObservations, devices, rules), [audit, scopedObservations, devices, rules]);

  const rawBottomUp = useMemo(
    () => runBottomUpDiscovery({ observations, locationSegments, knownPlaceClustering, devices, rules, placeLabels, discoveryFeedback }),
    [observations, locationSegments, knownPlaceClustering, devices, rules, placeLabels, discoveryFeedback],
  );

  // Filter cross-domain discoveries cleanly by selected domain lens
  const filteredBottomUp = useMemo(() => {
    if (filterId === 'all') return rawBottomUp;
    const discoveries = rawBottomUp.discoveries.filter((item) => {
      const lower = item.title.toLowerCase();
      if (filterId === 'sleep') return lower.includes('sleep') || lower.includes('bedtime');
      if (filterId === 'body') return item.domains.includes('health') && !lower.includes('bedtime');
      if (filterId === 'places') return item.domains.includes('location');
      if (filterId === 'focus') return lower.includes('focus') || lower.includes('switching') || item.domains.includes('digital');
      if (filterId === 'digital') return item.domains.includes('digital');
      return true;
    });
    return { ...rawBottomUp, discoveries };
  }, [rawBottomUp, filterId]);

  const scopedPatterns = useMemo(() => {
    if (['sleep', 'body', 'places'].includes(filterId)) return [];
    return patterns.filter((p) =>
      (!effectiveDevice || p.deviceId === effectiveDevice)
      && (filterId !== 'focus' || p.family !== 'digital_window')
      && !p.observationIds.some((id) => readout.flaggedObservationIds.includes(id)),
    );
  }, [patterns, effectiveDevice, filterId, readout.flaggedObservationIds]);

  const { visible: visiblePatterns } = useMemo(() => partitionBehaviorPatterns(scopedPatterns), [scopedPatterns]);
  const totalLiveDiscoveries = filteredBottomUp.discoveries.length + visiblePatterns.length;
  const scopeLabel = effectiveDevice
    ? selectable.find((d) => d.id === effectiveDevice)!.label
    : selectable.length === 1
      ? selectable[0].label
      : `${selectable.length} computers`;

  const interactiveSec = audit.applications.reduce((sum, a) => sum + a.interactiveSeconds, 0);
  const passiveSec = audit.applications.reduce((sum, a) => sum + a.passiveSeconds, 0);
  const handsOnShare = interactiveSec + passiveSec >= 60 ? Math.round((interactiveSec / (interactiveSec + passiveSec)) * 100) : null;

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
      {/* Calm editorial header */}
      <View style={styles.headerRow}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.title, { color: palette.ink }]}>Patterns</Text>
          <Text style={[styles.subtitle, { color: palette.inkSoft }]}>Your full-time analyst — surfacing what repeats across your life.</Text>
        </View>
        <View style={[styles.rangePicker, { backgroundColor: palette.surfaceMuted }]}>
          {ranges.map((item) => {
            const active = item.id === range;
            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setRange(item.id)}
                style={[styles.rangeItem, active && { backgroundColor: palette.ink }]}
              >
                <Text style={[styles.rangeText, { color: active ? palette.canvas : palette.inkSoft }]}>{item.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {desktopRecording && !desktopRecording.healthy && <DesktopRecordingNotice recording={desktopRecording} compact />}

      {/* Filter pills + optional computer selector */}
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filterStrip}>
        {filters.map((item) => {
          const selected = item.id === filterId;
          return (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => setFilterId(item.id)}
              style={[styles.filterChip, { backgroundColor: selected ? palette.ink : palette.surface, borderColor: selected ? palette.ink : palette.line }]}
            >
              <Text style={[styles.filterLabel, { color: selected ? palette.canvas : palette.inkSoft }]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      {selectable.length > 1 && (
        <View style={styles.deviceRow}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ selected: effectiveDevice === null }}
            onPress={() => setSelectedDevice(null)}
            style={[styles.deviceChip, { backgroundColor: effectiveDevice === null ? palette.mossSoft : palette.surface, borderColor: effectiveDevice === null ? palette.moss : palette.line }]}
          >
            <Text style={[styles.deviceChipText, { color: effectiveDevice === null ? palette.moss : palette.inkSoft }]}>All computers</Text>
          </Pressable>
          {selectable.map((d) => (
            <Pressable
              key={d.id}
              accessibilityRole="button"
              accessibilityState={{ selected: effectiveDevice === d.id }}
              onPress={() => setSelectedDevice(d.id)}
              style={[styles.deviceChip, { backgroundColor: effectiveDevice === d.id ? palette.mossSoft : palette.surface, borderColor: effectiveDevice === d.id ? palette.moss : palette.line }]}
            >
              <Text style={[styles.deviceChipText, { color: effectiveDevice === d.id ? palette.moss : palette.inkSoft }]}>{d.label}</Text>
            </Pressable>
          ))}
        </View>
      )}

      {/* Quick coach takeaways from current range when present */}
      {filterId === 'all' && readout.findings.length > 0 && (
        <View style={styles.takeawayStrip}>
          {readout.findings.slice(0, 2).map((finding) => (
            <View key={finding.id} style={[styles.takeawayCard, { backgroundColor: palette.surface, borderColor: palette.line }]}>
              <Text style={[styles.takeawayKicker, { color: palette.moss }]}>{devices.find((d) => d.id === finding.deviceId)?.label.toUpperCase() ?? 'HIGHLIGHT'}</Text>
              <Text style={[styles.takeawayTitle, { color: palette.ink }]}>{finding.title}</Text>
              <Text style={[styles.takeawayDetail, { color: palette.inkSoft }]}>{finding.body}</Text>
            </View>
          ))}
        </View>
      )}

      {/* 1. Universal Cross-Domain Discoveries + Pull-Only Learning Drawer */}
      <BottomUpDiscoveryPanel
        result={filteredBottomUp}
        feedback={discoveryFeedback}
        onSetPlaceLabel={onSetPlaceLabel}
        onSetDiscoveryFeedback={onSetDiscoveryFeedback}
        onInspectLens={onInspectLens}
      />

      {/* 2. Personal Rhythm & Device Baselines */}
      {scopedPatterns.length > 0 && (
        <BehaviorDiscoveries
          patterns={scopedPatterns}
          devices={devices}
          onFeedback={onFeedback}
          onExplanationFeedback={onExplanationFeedback}
        />
      )}

      {/* Calm, encouraging baseline state when no discoveries exist in this filter yet */}
      {totalLiveDiscoveries === 0 && (
        <View style={[styles.quietEmptyCard, { backgroundColor: palette.surface, borderColor: palette.line }]}>
          <Text style={[styles.quietEmptyKicker, { color: palette.moss }]}>
            {filterId === 'all' ? 'LEARNING QUIETLY' : filters.find((f) => f.id === filterId)?.label.toUpperCase()}
          </Text>
          <Text style={[styles.quietEmptyTitle, { color: palette.ink }]}>
            {audit.observedDayCount === 0
              ? 'Waiting for your first observed days.'
              : filterId === 'all'
                ? 'Building your personal baseline.'
                : `No ${filters.find((f) => f.id === filterId)?.label.toLowerCase()} patterns surfaced yet.`}
          </Text>
          <Text style={[styles.quietEmptyBody, { color: palette.inkSoft }]}>
            {filterId === 'sleep' || filterId === 'body' || filterId === 'places'
              ? 'Cross-domain findings appear automatically once your phone health and location streams sync alongside desktop.'
              : `${audit.observedDayCount} observed ${audit.observedDayCount === 1 ? 'day' : 'days'} recorded so far. Early signals appear after 3–4 repetitions — nothing needs to be logged manually.`}
          </Text>
        </View>
      )}

      {/* Browser context nudge (only appears when unclassified browser time is significant) */}
      <BrowserMeaningPanel readout={readout} audit={audit} rules={rules} integration={browserIntegration} onSave={onUpsertRule} />

      {/* 3. Raw Numbers — always accessible beneath the analyst conclusions */}
      {(filterId === 'all' || filterId === 'digital' || filterId === 'focus') && audit.totalSeconds > 0 && (
        <View style={[styles.numbersSection, { borderTopColor: palette.line }]}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showRawNumbers }}
            onPress={() => setShowRawNumbers(!showRawNumbers)}
            style={styles.numbersHeader}
          >
            <View>
              <Text style={[styles.sectionTitle, { color: palette.ink }]}>Explore the numbers</Text>
              <Text style={[styles.sectionMeta, { color: palette.inkSoft }]}>{scopeLabel} · last {range}</Text>
            </View>
            <Text style={[styles.toggleText, { color: palette.moss }]}>{showRawNumbers ? 'Hide' : 'Show'}</Text>
          </Pressable>

          {showRawNumbers && (
            <View style={styles.numbersBody}>
              <View style={styles.statGrid}>
                <StatTile value={formatDuration(audit.totalSeconds)} label="Recorded time" />
                <StatTile value={`${audit.observedDayCount}/${audit.expectedDayCount}`} label="Active days" />
                <StatTile value={handsOnShare !== null ? `${handsOnShare}%` : '—'} label="Hands-on focus" />
                <StatTile value={String(audit.devices.length)} label={audit.devices.length === 1 ? 'Device' : 'Devices'} />
              </View>

              <PatternVisualizations
                audit={audit}
                workOnly={filterId === 'focus'}
                scopeLabel={scopeLabel}
                flaggedDays={[...new Set(readout.warnings.map((w) => w.dayId))]}
              />

              <ApplicationRanking audit={audit} workOnly={filterId === 'focus'} />
            </View>
          )}
        </View>
      )}
    </ScrollView>
  );
}

function StatTile({ value, label }: { value: string; label: string }) {
  const { palette } = useTheme();
  return (
    <View style={[styles.statTile, { backgroundColor: palette.surface, borderColor: palette.line }]}>
      <Text style={[styles.statValue, { color: palette.ink }]}>{value}</Text>
      <Text style={[styles.statLabel, { color: palette.inkSoft }]}>{label}</Text>
    </View>
  );
}

function BehaviorDiscoveries({
  patterns,
  devices,
  onFeedback,
  onExplanationFeedback,
}: {
  patterns: PatternRecord[];
  devices: DeviceRecord[];
  onFeedback: Props['onFeedback'];
  onExplanationFeedback: Props['onExplanationFeedback'];
}) {
  const { palette } = useTheme();
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showReviewed, setShowReviewed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { visible, reviewed } = partitionBehaviorPatterns(patterns);
  const displayed = [...visible, ...(showReviewed ? reviewed : [])];

  if (displayed.length === 0 && reviewed.length === 0) return null;

  const save = async (record: PatternRecord, answer: 'fits' | 'does_not_fit' | null) => {
    setBusy(record.id); setError(null);
    try { await onFeedback(record.id, answer); }
    catch { setError('Could not save your feedback.'); }
    finally { setBusy(null); }
  };

  const saveExplanation = async (record: PatternRecord, id: ExplanationKind, answer: 'fits' | 'does_not_fit' | null) => {
    setBusy(record.id); setError(null);
    try { await onExplanationFeedback(record.id, id, answer); }
    catch { setError('Could not save your correction.'); }
    finally { setBusy(null); }
  };

  return (
    <View style={styles.feedSection}>
      {displayed.length > 0 && (
        <View style={styles.feedHeader}>
          <Text style={[styles.sectionTitle, { color: palette.ink }]}>Personal rhythm</Text>
          {reviewed.length > 0 && (
            <Pressable accessibilityRole="button" onPress={() => setShowReviewed(!showReviewed)}>
              <Text style={[styles.toggleText, { color: palette.moss }]}>{showReviewed ? 'Hide reviewed' : `Reviewed (${reviewed.length})`}</Text>
            </Pressable>
          )}
        </View>
      )}
      {displayed.length === 0 && reviewed.length > 0 && (
        <Pressable accessibilityRole="button" onPress={() => setShowReviewed(!showReviewed)} style={styles.reviewedPill}>
          <Text style={[styles.toggleText, { color: palette.moss }]}>Show {reviewed.length} reviewed {reviewed.length === 1 ? 'discovery' : 'discoveries'}</Text>
        </Pressable>
      )}

      {displayed.map((record) => {
        const review = reviewBehaviorPattern(record);
        const rejected = review.status === 'challenged' || review.status === 'dormant';
        const selectedAnswer = review.status === 'dormant' ? record.feedback?.answer ?? null : review.status === 'accepted' ? 'fits' : review.status === 'challenged' ? 'does_not_fit' : null;
        const isExpanded = expanded === record.id;
        const maximum = record.comparison ? Math.max(...record.comparison.values, 1) : 1;
        const deviceLabel = devices.find((item) => item.id === record.deviceId)?.label ?? 'Computer';

        return (
          <View key={record.id} style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.line }, rejected && styles.cardDim]}>
            <View style={styles.cardTop}>
              <View style={[styles.badge, { backgroundColor: review.status === 'accepted' ? palette.ink : palette.mossSoft }]}>
                <Text style={[styles.badgeText, { color: review.status === 'accepted' ? palette.canvas : palette.moss }]}>
                  {review.status === 'accepted' ? 'CONFIRMED' : rejected ? 'OFF BASE' : record.maturity.toUpperCase()}
                </Text>
              </View>
              <Text style={[styles.cardSource, { color: palette.inkSoft }]}>{deviceLabel} · {record.sampleDays} days</Text>
            </View>

            <Text style={[styles.cardTitle, { color: palette.ink }]}>{record.title}</Text>
            <Text style={[styles.cardSummary, { color: palette.inkSoft }]}>{record.summary}</Text>

            <ExplanationReview record={record} expanded={isExpanded} busy={busy != null} onFeedback={(id, answer) => void saveExplanation(record, id, answer)} />

            {record.comparison && (
              <View style={styles.comparison}>
                {record.comparison.labels.map((text, index) => (
                  <View key={text} style={styles.compRow}>
                    <Text style={[styles.compLabel, { color: palette.inkSoft }]}>{text}</Text>
                    <View style={[styles.compTrack, { backgroundColor: palette.surfaceMuted }]}>
                      <View style={[styles.compFill, { width: `${Math.max(4, Math.round((record.comparison!.values[index] / maximum) * 100))}%`, backgroundColor: index === 0 ? palette.moss : palette.coral }]} />
                    </View>
                    <Text style={[styles.compValue, { color: palette.ink }]}>{record.comparison!.values[index]}{record.comparison!.unit}</Text>
                  </View>
                ))}
              </View>
            )}

            <View style={[styles.cardFooter, { borderTopColor: palette.line }]}>
              <Pressable accessibilityRole="button" accessibilityState={{ expanded: isExpanded }} onPress={() => setExpanded(isExpanded ? null : record.id)} style={styles.whyButton}>
                <Text style={[styles.whyText, { color: palette.moss }]}>{isExpanded ? 'Hide evidence' : 'Why this?'}</Text>
              </Pressable>
              <View style={styles.feedbackButtons}>
                {(['fits', 'does_not_fit'] as const).map((answer) => {
                  const selected = selectedAnswer === answer;
                  return (
                    <Pressable
                      key={answer}
                      accessibilityRole="button"
                      accessibilityState={{ selected }}
                      disabled={busy != null}
                      onPress={() => void save(record, selected ? null : answer)}
                      style={[styles.fbButton, { borderColor: selected ? palette.moss : palette.line, backgroundColor: selected ? palette.mossSoft : 'transparent' }]}
                    >
                      <Text style={[styles.fbText, { color: selected ? palette.moss : palette.inkSoft }]}>
                        {answer === 'fits' ? 'Spot on' : 'Off base'}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>

            {isExpanded && (
              <View style={[styles.evidenceBox, { backgroundColor: palette.surfaceElevated }]}>
                <Text style={[styles.evidenceLabel, { color: palette.ink }]}>Supporting evidence</Text>
                {record.reasoning.map((line) => <Text key={line} style={[styles.evidenceLine, { color: palette.inkSoft }]}>• {line}</Text>)}
                <Text style={[styles.evidenceLabel, { color: palette.ink, marginTop: 10 }]}>Other possibilities</Text>
                {record.alternatives.map((line) => <Text key={line} style={[styles.evidenceLine, { color: palette.inkSoft }]}>• {line}</Text>)}
                <Text style={[styles.evidenceMeta, { color: palette.moss }]}>{record.observationIds.length} observations · correlation, not proven cause</Text>
              </View>
            )}
          </View>
        );
      })}
      {error && <Text accessibilityRole="alert" style={[styles.errorText, { color: palette.coral }]}>{error}</Text>}
    </View>
  );
}

function ApplicationRanking({ audit, workOnly }: { audit: DigitalAudit; workOnly: boolean }) {
  const { palette } = useTheme();
  const apps = audit.applications.filter((item) => !workOnly || item.purpose === 'work').slice(0, 10);
  if (apps.length === 0) return null;
  const maxSec = apps[0].durationSeconds || 1;
  return (
    <View style={[styles.appCard, { backgroundColor: palette.surface, borderColor: palette.line }]}>
      <Text style={[styles.appHeading, { color: palette.ink }]}>Top applications</Text>
      {apps.map((app) => (
        <View key={`${app.deviceId}:${app.applicationId}`} style={styles.appRow}>
          <View style={{ flex: 1, minWidth: 120 }}>
            <Text style={[styles.appName, { color: palette.ink }]}>{app.applicationName}</Text>
            <Text style={[styles.appMeta, { color: palette.inkSoft }]}>{app.deviceLabel} · {app.purpose.replaceAll('_', ' ')}</Text>
          </View>
          <View style={[styles.appTrack, { backgroundColor: palette.surfaceMuted }]}>
            <View style={[styles.appFill, { width: `${Math.max(4, Math.round((app.durationSeconds / maxSec) * 100))}%`, backgroundColor: palette.moss }]} />
          </View>
          <Text style={[styles.appDuration, { color: palette.ink }]}>{formatDuration(app.durationSeconds)}</Text>
        </View>
      ))}
    </View>
  );
}

function formatDuration(seconds: number) {
  if (seconds <= 0) return '0m';
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.round((seconds % 3600) / 60);
  return hours > 0 ? `${hours}h ${minutes}m` : `${Math.max(1, minutes)}m`;
}

const styles = createAppStyles({
  content: { paddingHorizontal: 24, paddingTop: 28, paddingBottom: 110, width: '100%', maxWidth: 920, alignSelf: 'center' },
  headerRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { fontSize: 32, fontWeight: '700', color: colours.ink, letterSpacing: -0.8 },
  subtitle: { fontSize: 13, color: colours.inkSoft, marginTop: 2 },

  rangePicker: { flexDirection: 'row', backgroundColor: colours.surfaceMuted, borderRadius: radius.pill, padding: 3 },
  rangeItem: { paddingHorizontal: 13, paddingVertical: 7, borderRadius: radius.pill },
  rangeSelected: { backgroundColor: colours.ink },
  rangeText: { fontSize: 12, fontWeight: '600', color: colours.inkSoft },
  rangeTextSelected: { color: colours.white },

  filterStrip: { gap: 7, paddingVertical: 16 },
  filterChip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.pill, backgroundColor: colours.surface, borderWidth: 1, borderColor: colours.line },
  filterChipSelected: { backgroundColor: colours.ink, borderColor: colours.ink },
  filterLabel: { fontSize: 12, fontWeight: '600', color: colours.inkSoft },
  filterLabelSelected: { color: colours.white },

  deviceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 12 },
  deviceChip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: colours.surface, borderWidth: 1, borderColor: colours.line },
  deviceChipSelected: { backgroundColor: colours.mossSoft, borderColor: colours.moss },
  deviceChipText: { fontSize: 11, fontWeight: '600', color: colours.inkSoft },
  deviceChipTextSelected: { color: colours.moss },

  takeawayStrip: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 14 },
  takeawayCard: { flexGrow: 1, flexBasis: 260, backgroundColor: colours.surface, borderRadius: radius.medium, borderWidth: 1, borderColor: colours.line, padding: 16 },
  takeawayKicker: { fontSize: 10, fontWeight: '700', color: colours.moss, letterSpacing: 1 },
  takeawayTitle: { fontSize: 15, fontWeight: '700', color: colours.ink, marginTop: 4 },
  takeawayDetail: { fontSize: 12, color: colours.inkSoft, marginTop: 3 },

  feedSection: { marginTop: 14, gap: 10 },
  feedHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: colours.ink },
  sectionMeta: { fontSize: 11, color: colours.inkSoft, marginTop: 1 },
  toggleText: { fontSize: 12, fontWeight: '700', color: colours.moss },
  reviewedPill: { alignSelf: 'flex-start', paddingVertical: 6 },

  card: { backgroundColor: colours.surface, borderRadius: radius.large, borderWidth: 1, borderColor: colours.line, padding: 18 },
  cardDim: { opacity: 0.65 },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  badge: { backgroundColor: colours.mossSoft, paddingHorizontal: 9, paddingVertical: 4, borderRadius: radius.pill },
  badgeConfirmed: { backgroundColor: colours.ink },
  badgeText: { fontSize: 10, fontWeight: '800', color: colours.moss, letterSpacing: 0.6 },
  badgeTextConfirmed: { color: colours.white },
  cardSource: { fontSize: 11, color: colours.inkSoft, fontWeight: '600' },
  cardTitle: { fontSize: 17, fontWeight: '700', color: colours.ink, marginTop: 10 },
  cardSummary: { fontSize: 13, color: colours.inkSoft, marginTop: 4 },

  comparison: { gap: 8, marginTop: 14 },
  compRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  compLabel: { width: 126, fontSize: 11, color: colours.inkSoft },
  compTrack: { flex: 1, height: 8, borderRadius: 5, backgroundColor: colours.surfaceMuted, overflow: 'hidden' },
  compFill: { height: 8, borderRadius: 5 },
  compValue: { minWidth: 46, textAlign: 'right', fontSize: 11, fontWeight: '700', color: colours.ink },

  cardFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: colours.line },
  whyButton: { paddingVertical: 6 },
  whyText: { fontSize: 12, fontWeight: '700', color: colours.moss },
  feedbackButtons: { flexDirection: 'row', gap: 8 },
  fbButton: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.small, borderWidth: 1, borderColor: colours.line },
  fbButtonSelected: { backgroundColor: colours.mossSoft, borderColor: colours.moss },
  fbText: { fontSize: 11, fontWeight: '700', color: colours.inkSoft },
  fbTextSelected: { color: colours.moss },

  evidenceBox: { marginTop: 12, backgroundColor: '#FAF9F5', borderRadius: radius.small, padding: 12, gap: 4 },
  evidenceLabel: { fontSize: 11, fontWeight: '700', color: colours.ink },
  evidenceLine: { fontSize: 11, color: colours.inkSoft },
  evidenceMeta: { fontSize: 10, fontWeight: '700', color: colours.moss, marginTop: 6 },
  errorText: { color: colours.coral, fontSize: 12, marginTop: 6 },

  quietEmptyCard: { marginTop: 8, backgroundColor: colours.surface, borderRadius: radius.large, borderWidth: 1, borderColor: colours.line, padding: 24 },
  quietEmptyKicker: { fontSize: 10, fontWeight: '800', color: colours.moss, letterSpacing: 1.1 },
  quietEmptyTitle: { fontSize: 20, fontWeight: '700', color: colours.ink, marginTop: 8 },
  quietEmptyBody: { fontSize: 13, color: colours.inkSoft, marginTop: 6, maxWidth: 560 },

  numbersSection: { marginTop: 26, borderTopWidth: 1, borderTopColor: colours.line, paddingTop: 20 },
  numbersHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  numbersBody: { marginTop: 14, gap: 14 },
  statGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  statTile: { flexGrow: 1, flexBasis: 140, backgroundColor: colours.surface, borderRadius: radius.medium, borderWidth: 1, borderColor: colours.line, padding: 15 },
  statValue: { fontSize: 20, fontWeight: '700', color: colours.ink },
  statLabel: { fontSize: 11, color: colours.inkSoft, marginTop: 2 },

  appCard: { backgroundColor: colours.surface, borderRadius: radius.large, borderWidth: 1, borderColor: colours.line, padding: 18, gap: 12 },
  appHeading: { fontSize: 14, fontWeight: '700', color: colours.ink },
  appRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  appName: { fontSize: 13, fontWeight: '600', color: colours.ink },
  appMeta: { fontSize: 11, color: colours.inkSoft },
  appTrack: { width: 100, height: 6, borderRadius: 3, backgroundColor: colours.surfaceMuted, overflow: 'hidden' },
  appFill: { height: 6, borderRadius: 3, backgroundColor: colours.moss },
  appDuration: { minWidth: 48, textAlign: 'right', fontSize: 12, fontWeight: '700', color: colours.ink },
});
