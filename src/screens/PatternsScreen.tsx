import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { buildDigitalAudit } from '../analytics/digitalAuditEngine';
import { partitionBehaviorPatterns, PatternRecord, reviewBehaviorPattern } from '../analytics/behaviorPatterns';
import { PatternVisualizations } from '../components/PatternVisualizations';
import { ExplanationReview } from '../components/ExplanationReview';
import { BrowserMeaningPanel, DeviceObservationScope, PatternReadoutPanel } from '../components/PatternContextPanel';
import { buildPatternReadout, scopeDigitalObservations, selectableDigitalDevices } from '../analytics/patternReadout';
import type { BrowserIntegrationStatus } from '../collectors/desktopCollectorClient';
import type { DesktopRecordingStatus } from '../collectors/desktopRecordingStatus';
import { newestDesktopCapture } from '../collectors/desktopRecordingStatus';
import { DesktopRecordingNotice } from '../components/DesktopRecordingNotice';
import type { ExplanationKind } from '../ontology/behaviorExplanationEngine';
import { DeviceRecord, DiscoveryFeedbackEntry, LocationSegmentRecord, RawObservation } from '../data/contracts';
import type { KnownPlaceClusteringResult } from '../reconstruction/knownPlaceEngine';
import { runBottomUpDiscovery } from '../ontology/bottomUpDiscoveryEngine';
import { BottomUpDiscoveryPanel } from '../components/BottomUpDiscoveryPanel';
import { DigitalActivityCategory, DigitalActivityRule, DigitalAudit, DigitalAuditRange } from '../domain/types';
import { colours, radius, createAppStyles } from '../theme';

type DomainId = 'overview' | 'work' | 'digital' | 'body' | 'sleep' | 'travel' | 'learning';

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
  browserIntegration?: BrowserIntegrationStatus;
  onUpsertRule?: (rule: Omit<DigitalActivityRule, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
}

const domains: { id: DomainId; label: string; source?: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'work', label: 'Work & focus' },
  { id: 'digital', label: 'Digital life' },
  { id: 'body', label: 'Body & sport', source: 'a health or wearable source' },
  { id: 'sleep', label: 'Sleep', source: 'a sleep or health source' },
  { id: 'travel', label: 'Travel & places', source: 'a phone location collector' },
  { id: 'learning', label: 'Learning', source: 'more history or a classified learning source' },
];

const ranges: { id: DigitalAuditRange; label: string }[] = [
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
  { id: '90d', label: '90 days' },
];

const categoryColours: Record<DigitalActivityCategory, string> = {
  creation: colours.moss,
  communication: colours.coral,
  learning: '#596FA5',
  entertainment: '#8A641E',
  browser: colours.blue,
  ai_assistance: '#6B6789',
  other: colours.inkSoft,
};

const emptyPlaceClustering: KnownPlaceClusteringResult = { places: [], assignments: [] };

export function PatternsScreen({ observations, devices, rules, patterns, locationSegments = [], knownPlaceClustering = emptyPlaceClustering, placeLabels, discoveryFeedback, onFeedback, onExplanationFeedback, onSetPlaceLabel, onSetDiscoveryFeedback, browserIntegration, onUpsertRule, desktopRecording }: Props) {
  const [domainId, setDomainId] = useState<DomainId>('overview');
  const [range, setRange] = useState<DigitalAuditRange>('30d');
  const [selectedDevice, setSelectedDevice] = useState<string | null>(null);
  const selectable = useMemo(() => selectableDigitalDevices(observations, devices), [observations, devices]);
  const effectiveDevice = selectedDevice && selectable.some((d) => d.id === selectedDevice) ? selectedDevice : null;
  const scopedObservations = useMemo(() => scopeDigitalObservations(observations, effectiveDevice), [observations, effectiveDevice]);
  const latestCapture = newestDesktopCapture(scopedObservations);
  const audit = useMemo(() => buildDigitalAudit(scopedObservations, devices, rules, range), [devices, scopedObservations, range, rules]);
  const readout = useMemo(() => buildPatternReadout(audit, scopedObservations, devices, rules), [audit, scopedObservations, devices, rules]);
  const bottomUp = useMemo(() => runBottomUpDiscovery({ observations, locationSegments, knownPlaceClustering, devices, rules, placeLabels, discoveryFeedback }), [observations, locationSegments, knownPlaceClustering, devices, rules, placeLabels, discoveryFeedback]);
  const scopedPatterns = patterns.filter((p) => (!effectiveDevice || p.deviceId === effectiveDevice) && (domainId !== 'work' || p.family !== 'digital_window') && !p.observationIds.some((id) => readout.flaggedObservationIds.includes(id)));
  const scopeLabel = effectiveDevice ? selectable.find((d) => d.id === effectiveDevice)!.label : selectable.length === 1 ? selectable[0].label : `${selectable.length} computers · summed device-time`;
  const domain = domains.find((item) => item.id === domainId) ?? domains[0];
  const unavailable = Boolean(domain.source) && !(domain.id === 'learning' && audit.purposes.find((item) => item.purpose === 'learning')?.durationSeconds);

  return (
    <ScrollView showsVerticalScrollIndicator={false} contentInsetAdjustmentBehavior="automatic" contentContainerStyle={styles.content}>
      <Text style={styles.eyebrow}>PATTERNS</Text>
      <Text style={styles.title}>What stands out.</Text>
      <Text style={styles.subtitle}>Your clearest habits and shifts first — the numbers behind them right below.</Text>
      {desktopRecording && !desktopRecording.healthy && <DesktopRecordingNotice recording={desktopRecording} compact />}
      <DeviceObservationScope devices={selectable} selected={effectiveDevice} onSelect={setSelectedDevice} latestCapture={latestCapture} />

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.domainStrip}>
        {domains.map((item) => {
          const selected = item.id === domainId;
          return (
            <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected }} onPress={() => setDomainId(item.id)} style={[styles.domainChip, selected && styles.domainChipSelected]}>
              <Text style={[styles.domainLabel, selected && styles.domainLabelSelected]}>{item.label}</Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={styles.rangePicker}>
        {ranges.map((item) => (
          <Pressable key={item.id} accessibilityRole="button" accessibilityState={{ selected: item.id === range }} onPress={() => setRange(item.id)} style={[styles.rangeItem, item.id === range && styles.rangeSelected]}>
            <Text style={[styles.rangeText, item.id === range && styles.rangeTextSelected]}>{item.label}</Text>
          </Pressable>
        ))}
      </View>

      {unavailable ? <UnavailableDomain label={domain.label} source={domain.source ?? 'the relevant source'} /> : (
        <>
          <PatternReadoutPanel readout={readout} />
          {domainId === 'overview' && <BottomUpDiscoveryPanel result={bottomUp} feedback={discoveryFeedback} onSetPlaceLabel={onSetPlaceLabel} onSetDiscoveryFeedback={onSetDiscoveryFeedback} />}
          {scopedPatterns.length > 0 && <BehaviorDiscoveries patterns={scopedPatterns} devices={devices} onFeedback={onFeedback} onExplanationFeedback={onExplanationFeedback} />}
          {!readout.findings.length && !partitionBehaviorPatterns(scopedPatterns).visible.length && <MaturityHero audit={audit} domainId={domainId} patterns={scopedPatterns} />}
          <BrowserMeaningPanel readout={readout} audit={audit} rules={rules} integration={browserIntegration} onSave={onUpsertRule} />
          <Text style={[styles.sectionTitle, { marginTop: 24 }]}>The numbers behind it</Text>
          <Text style={styles.subtitle}>{scopeLabel} · {rangeLabel(range)}</Text>
          <AuditSummary audit={audit} domainId={domainId} />
          {audit.devices.length > 1 && <Text style={styles.subtitle}>{formatDuration(audit.elapsedSeconds ?? audit.totalSeconds)} elapsed observed time across your computers · {formatDuration(audit.simultaneousDeviceSeconds ?? 0)} overlapping device-time. The charts show summed device-time, not extra hours in your day. Overlap does not prove that you personally attended to both devices.</Text>}
          <PatternVisualizations audit={audit} workOnly={domainId === 'work'} scopeLabel={scopeLabel} flaggedDays={[...new Set(readout.warnings.map((w) => w.dayId))]} />
          <InteractionShape audit={audit} domainId={domainId} />
          {(domainId === 'work' || domainId === 'learning') && <Breakdown audit={audit} domainId={domainId} />}
          <ApplicationRanking audit={audit} domainId={domainId} />

        </>
      )}
    </ScrollView>
  );
}

function MaturityHero({ audit, domainId, patterns }: { audit: DigitalAudit; domainId: DomainId; patterns: PatternRecord[] }) {
  const workSeconds = audit.purposes.find((item) => item.purpose === 'work')?.durationSeconds ?? 0;
  const activePatterns = partitionBehaviorPatterns(patterns).visible;
  const title = activePatterns.length ? `${activePatterns.length} ${activePatterns.length === 1 ? 'discovery' : 'discoveries'} about your rhythm.` : audit.totalSeconds === 0
    ? 'Waiting for the first complete sessions.'
    : 'Building your personal baseline.';
  const body = activePatterns.length ? 'ATIRA compares your behaviour over time, on each device. Discoveries use up to 90 days of history; the charts below follow your selected range.' : audit.totalSeconds === 0
    ? 'Keep the Windows collector running while you use the computer. Missing evidence is never treated as zero activity.'
    : `${audit.observedDayCount} of ${audit.expectedDayCount} days contain usable digital evidence. ATIRA is looking for repeated timing, engagement and evening-to-morning relationships across up to 90 days of history.`;
  return (
    <View style={styles.hero}>
      <View style={styles.heroTop}>
        <Text style={styles.heroEyebrow}>{activePatterns.length ? 'PERSONAL PATTERNS' : 'OBSERVED HISTORY'} · {rangeLabel(audit.range).toUpperCase()}</Text>
        <View style={styles.maturityBadge}><Text style={styles.maturityBadgeText}>{activePatterns.length ? 'DISCOVERIES' : 'BUILDING CONTEXT'}</Text></View>
      </View>
      <Text style={styles.heroTitle}>{title}</Text>
      <Text style={styles.heroBody}>{body}</Text>
      {domainId === 'work' && <Text style={styles.heroFootnote}>{workSeconds > 0 ? `${formatDuration(workSeconds)} is currently classified as work.` : 'No observed time is currently classified as work.'}</Text>}
    </View>
  );
}

function AuditSummary({ audit, domainId }: { audit: DigitalAudit; domainId: DomainId }) {
  const workSeconds = audit.purposes.find((item) => item.purpose === 'work')?.durationSeconds ?? 0;
  const unknownSeconds = audit.purposes.find((item) => item.purpose === 'unknown')?.durationSeconds ?? 0;
  const primary = domainId === 'work' ? workSeconds : audit.totalSeconds;
  return (
    <View style={styles.metricsRow}>
      <Metric value={formatDuration(primary)} label={domainId === 'work' ? 'classified work' : 'recorded device-time'} />
      <Metric value={`${audit.observedDayCount}/${audit.expectedDayCount}`} label="days containing activity records" />
      <Metric value={formatDuration(unknownSeconds)} label="purpose unknown" />
      <Metric value={String(audit.devices.length)} label={audit.devices.length === 1 ? 'device' : 'devices'} />
    </View>
  );
}

function Metric({ value, label }: { value: string; label: string }) {
  return <View style={styles.metricCard}><Text style={styles.metricValue}>{value}</Text><Text style={styles.metricLabel}>{label}</Text></View>;
}

function BehaviorDiscoveries({ patterns, devices, onFeedback, onExplanationFeedback }: { patterns: PatternRecord[]; devices: DeviceRecord[]; onFeedback: Props['onFeedback']; onExplanationFeedback: Props['onExplanationFeedback'] }) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [showReviewed, setShowReviewed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { visible, reviewed } = partitionBehaviorPatterns(patterns);
  const displayed = [...visible, ...(showReviewed ? reviewed : [])];
  const save = async (record: PatternRecord, answer: 'fits' | 'does_not_fit' | null) => {
    setBusy(record.id); setError(null);
    try { await onFeedback(record.id, answer); }
    catch { setError('Could not save your feedback. Please try again.'); }
    finally { setBusy(null); }
  };
  const saveExplanation = async (record: PatternRecord, id: ExplanationKind, answer: 'fits' | 'does_not_fit' | null) => {
    setBusy(record.id); setError(null);
    try { await onExplanationFeedback(record.id, id, answer); }
    catch { setError('Could not save your explanation correction. Please try again.'); }
    finally { setBusy(null); }
  };
  return <View style={styles.section}>
    <View style={styles.sectionHeader}><Text style={styles.sectionTitle}>Discoveries</Text><Text style={styles.sectionMeta}>personal baselines · up to 90 days</Text></View>
    {visible.length === 0 && <View style={styles.learningCard}><Text style={styles.learningKicker}>{reviewed.length ? 'YOUR FEEDBACK IS REMEMBERED' : 'BUILDING YOUR BASELINE'}</Text><Text style={styles.learningTitle}>{reviewed.length ? 'No repeated claims to review.' : 'Looking for what repeats — and what explains it.'}</Text><Text style={styles.learningBody}>{reviewed.length ? 'Reviewed claims stay out of your discoveries. A changed interpretation needs new recorded days before ATIRA asks you to reconsider it.' : 'Timing patterns can emerge after six substantial recorded days. Engagement comparisons need eight measured days; evening-to-morning patterns need recorded evenings and comparable mornings. Nothing needs to be logged manually.'}</Text></View>}
    {reviewed.length > 0 && <Pressable accessibilityRole="button" accessibilityState={{ expanded: showReviewed }} onPress={() => setShowReviewed(!showReviewed)} style={styles.evidenceButton}><Text style={styles.evidenceAction}>{showReviewed ? 'Hide' : 'View'} reviewed discoveries ({reviewed.length})</Text></Pressable>}
    {displayed.map((record) => {
      const review = reviewBehaviorPattern(record);
      const rejected = review.status === 'challenged' || review.status === 'dormant';
      const selectedAnswer = review.status === 'dormant' ? record.feedback?.answer ?? null : review.status === 'accepted' ? 'fits' : review.status === 'challenged' ? 'does_not_fit' : null;
      const isExpanded = expanded === record.id;
      const maximum = record.comparison ? Math.max(...record.comparison.values, 1) : 1;
      return <View key={record.id} style={[styles.insightCard, rejected && styles.challengedCard]}>
        <Text style={styles.insightKicker}>{review.status === 'dormant' ? 'ARCHIVED · NOT CURRENT' : rejected ? 'CHALLENGED · HIDDEN FROM TOP INSIGHTS' : review.status === 'accepted' ? 'CONFIRMED BY YOU' : review.status === 'reconsidered' ? 'REVISED · NEW EVIDENCE' : record.maturity.toUpperCase()} · {record.sampleDays} DAYS · {devices.find((item) => item.id === record.deviceId)?.label ?? 'Recorded device'}</Text>
        <Text style={styles.insightTitle}>{record.title}</Text><Text style={styles.insightBody}>{record.summary}</Text>
        <ExplanationReview record={record} expanded={isExpanded} busy={busy != null} onFeedback={(id, answer) => void saveExplanation(record, id, answer)} />
        {record.comparison && <View style={styles.comparison}>{record.comparison.labels.map((text, index) => <View key={text} style={styles.comparisonRow}><Text style={styles.comparisonLabel}>{text}</Text><View style={styles.comparisonTrack}><View style={[styles.comparisonFill, { width: `${record.comparison!.values[index] / maximum * 100}%`, backgroundColor: index === 0 ? colours.moss : colours.coral }]} /></View><Text style={styles.comparisonValue}>{record.comparison!.values[index]}{record.comparison!.unit}</Text></View>)}</View>}
        {record.personalBaseline && <Text style={styles.insightBody}>Baseline shift · {record.personalBaseline.historicalDays.length} earlier days → {record.personalBaseline.recentDays.length} recent days ({record.personalBaseline.recentDays[0]} to {record.personalBaseline.recentDays.at(-1)})</Text>}
        {review.status === 'reconsidered' && <Text style={styles.insightBody}>You challenged the earlier version. The pattern shifted across {review.newDays} new days, so ATIRA is putting it back in front of you.</Text>}
        <View style={styles.confidenceRow}><Text style={styles.confidenceText}>{review.status === 'accepted' ? 'Locked into your model · ' : ''}rev {record.revision}</Text><Pressable accessibilityRole="button" accessibilityState={{ expanded: isExpanded }} onPress={() => setExpanded(isExpanded ? null : record.id)} style={styles.evidenceButton}><Text style={styles.evidenceAction}>{isExpanded ? 'Hide evidence' : 'Why this?'}</Text></Pressable></View>
        {isExpanded && <View style={styles.evidenceBox}><Text style={styles.evidenceLabel}>How ATIRA reached this</Text>{record.reasoning.map((line) => <Text key={line} style={styles.evidenceDetail}>• {line}</Text>)}<Text style={[styles.evidenceLabel, { marginTop: 12 }]}>Other possibilities to watch</Text>{record.alternatives.map((line) => <Text key={line} style={styles.evidenceDetail}>• {line}</Text>)}<Text style={styles.evidenceCount}>{record.observationIds.length} observations · correlation, not proven cause · engine v{record.engineVersion}</Text></View>}
        <View style={styles.feedbackRow}><Text style={styles.feedbackPrompt}>{record.dormant ? 'Archived; not an active pattern.' : rejected ? 'Marked off-base — ATIRA won’t repeat it unless evidence shifts.' : review.status === 'accepted' ? 'Confirmed — ATIRA is tracking this habit.' : 'Does this ring true?'}</Text>{(['fits', 'does_not_fit'] as const).map((answer) => <Pressable key={answer} accessibilityRole="button" accessibilityState={{ selected: selectedAnswer === answer }} disabled={busy != null} onPress={() => void save(record, selectedAnswer === answer ? null : answer)} style={[styles.feedbackButton, selectedAnswer === answer && styles.feedbackSelected]}><Text style={styles.feedbackText}>{answer === 'fits' ? 'Spot on' : 'Off base'}</Text></Pressable>)}</View>
      </View>;
    })}
    {error && <Text accessibilityRole="alert" style={styles.feedbackError}>{error}</Text>}
  </View>;
}

function InteractionShape({ audit, domainId }: { audit: DigitalAudit; domainId: DomainId }) {
  if (!['overview', 'work', 'digital'].includes(domainId)) return null;
  const applications = audit.applications.filter((application) => domainId !== 'work' || application.purpose === 'work');
  const interactive = applications.reduce((total, application) => total + application.interactiveSeconds, 0);
  const passive = applications.reduce((total, application) => total + application.passiveSeconds, 0);
  const classified = interactive + passive;
  const observed = applications.reduce((total, application) => total + application.durationSeconds, 0);
  if (classified < 60 || observed === 0 || classified / observed < 0.5) return null;
  const share = interactive / classified;
  const title = share >= 0.65 ? 'Mostly hands-on.' : share <= 0.35 ? 'Mostly passive.' : 'A mixed interaction rhythm.';
  const body = share >= 0.65
    ? 'Most qualified foreground time included recent keyboard or mouse input.'
    : share <= 0.35
      ? 'Most qualified foreground time continued without recent input—consistent with reading, watching, waiting or leaving an application visible.'
      : 'Foreground time alternated between active input and passive attention.';
  return (
    <View style={styles.interactionCard}>
      <View style={styles.interactionCopy}><Text style={styles.interactionKicker}>INTERACTION RHYTHM</Text><Text style={styles.interactionTitle}>{title}</Text><Text style={styles.interactionBody}>{body}</Text></View>
      <View style={styles.interactionMeasure}><Text style={styles.interactionValue}>{Math.round(share * 100)}%</Text><Text style={styles.interactionLabel}>hands-on share</Text></View>
    </View>
  );
}

function Breakdown({ audit, domainId }: { audit: DigitalAudit; domainId: DomainId }) {
  const items = domainId === 'work'
    ? audit.purposes.map((item) => ({ id: item.purpose, label: labelWords(item.purpose), durationSeconds: item.durationSeconds, colour: purposeColour(item.purpose) }))
    : audit.categories.map((item) => ({ id: item.category, label: labelWords(item.category), durationSeconds: item.durationSeconds, colour: categoryColours[item.category] }));
  const visible = items.filter((item) => item.durationSeconds > 0).sort((a, b) => b.durationSeconds - a.durationSeconds);
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}><Text style={styles.sectionTitle}>{domainId === 'work' ? 'Purpose classification' : 'Activity categories'}</Text><Text style={styles.sectionMeta}>derived from application sessions</Text></View>
      <View style={styles.breakdownCard}>
        {visible.length === 0 ? <Text style={styles.emptyText}>No classified activity in this range.</Text> : visible.map((item) => (
          <View key={item.id} style={styles.breakdownRow}>
            <View style={[styles.categoryDot, { backgroundColor: item.colour }]} />
            <Text style={styles.breakdownLabel}>{item.label}</Text>
            <Text style={styles.breakdownValue}>{formatDuration(item.durationSeconds)}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function ApplicationRanking({ audit, domainId }: { audit: DigitalAudit; domainId: DomainId }) {
  const applications = audit.applications.filter((item) => domainId !== 'work' || item.purpose === 'work');
  const maximum = applications[0]?.durationSeconds ?? 1;
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}><Text style={styles.sectionTitle}>Most observed applications</Text><Text style={styles.sectionMeta}>device-qualified</Text></View>
      <View style={styles.appCard}>
        {applications.length === 0 ? <Text style={styles.emptyText}>No applications meet this view’s criteria.</Text> : applications.slice(0, 12).map((application) => (
          <View key={`${application.deviceId}:${application.applicationId}`} style={styles.appRow}>
            <View style={styles.appIdentity}><Text style={styles.appName}>{application.applicationName}</Text><Text style={styles.appDevice}>{application.deviceLabel} · {labelWords(application.category)} · {labelWords(application.purpose)}</Text></View>
            <View style={styles.appMeasure}><Text style={styles.appDuration}>{formatDuration(application.durationSeconds)}</Text><View style={styles.appTrack}><View style={[styles.appFill, { width: `${Math.max(3, Math.round((application.durationSeconds / maximum) * 100))}%` }]} /></View></View>
            <Text style={[styles.ruleBadge, application.classificationProvenance === 'user_rule' && styles.ruleBadgeUser]}>{application.classificationProvenance === 'user_rule' ? 'YOUR RULE' : application.classificationProvenance === 'unclassified' ? 'NEEDS CONTEXT' : 'DEFAULT'}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function UnavailableDomain({ label, source }: { label: string; source: string }) {
  return (
    <View style={styles.unavailableCard}>
      <Text style={styles.unavailableKicker}>SOURCE NOT CONNECTED</Text>
      <Text style={styles.unavailableTitle}>{label} is waiting for real evidence.</Text>
      <Text style={styles.unavailableBody}>This view needs {source}. ATIRA will not substitute fixture statistics or infer a life pattern from unrelated laptop activity.</Text>
    </View>
  );
}

function rangeLabel(range: DigitalAuditRange) { return ranges.find((item) => item.id === range)?.label ?? range; }
function labelWords(value: string) { return value.replaceAll('_', ' ').replace(/^./, (letter) => letter.toUpperCase()); }
function purposeColour(purpose: string) { return purpose === 'work' ? colours.moss : purpose === 'learning' ? '#596FA5' : purpose === 'personal' ? colours.coral : colours.inkSoft; }
function formatDuration(seconds: number) { if (seconds <= 0) return '0m'; const hours = Math.floor(seconds / 3600); const minutes = Math.round((seconds % 3600) / 60); return hours > 0 ? `${hours}h ${minutes}m` : `${Math.max(1, minutes)}m`; }

const styles = createAppStyles({
  challengedCard: { opacity: 0.7 }, comparison: { gap: 9, marginTop: 17 }, comparisonRow: { flexDirection: 'row', alignItems: 'center', gap: 10, flexWrap: 'wrap' }, comparisonLabel: { minWidth: 120, maxWidth: 165, flexGrow: 1, color: colours.inkSoft, fontSize: 11 }, comparisonTrack: { flexGrow: 3, flexBasis: 120, height: 9, backgroundColor: '#EBEBE3', borderRadius: 8, overflow: 'hidden' }, comparisonFill: { height: 9, borderRadius: 8 }, comparisonValue: { minWidth: 40, color: colours.ink, fontSize: 12, fontWeight: '700' },
  feedbackRow: { marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: colours.line, flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }, feedbackPrompt: { flexGrow: 1, color: colours.inkSoft, fontSize: 11 }, feedbackButton: { minHeight: 44, paddingHorizontal: 14, borderRadius: 11, borderColor: colours.line, borderWidth: 1, alignItems: 'center', justifyContent: 'center' }, feedbackSelected: { backgroundColor: '#E2EEE5', borderColor: colours.moss }, feedbackText: { fontSize: 11, fontWeight: '700', color: colours.moss }, evidenceButton: { paddingHorizontal: 9, minHeight: 44, justifyContent: 'center' }, feedbackError: { color: colours.coral, fontSize: 12, marginTop: 9 },
  content: { paddingHorizontal: 24, paddingTop: 32, paddingBottom: 120, width: '100%', maxWidth: 920, alignSelf: 'center' },
  eyebrow: { color: colours.coral, fontSize: 12, fontWeight: '700', letterSpacing: 1.3 },
  title: { color: colours.ink, fontSize: 36, lineHeight: 44, fontWeight: '700', letterSpacing: -0.9, marginTop: 5 },
  subtitle: { color: colours.inkSoft, fontSize: 12, lineHeight: 21, marginTop: 6, maxWidth: 620 },
  domainStrip: { gap: 7, paddingVertical: 17 },
  domainChip: { minHeight: 39, borderRadius: radius.pill, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colours.surface, borderWidth: 1, borderColor: colours.line },
  domainChipSelected: { backgroundColor: colours.ink, borderColor: colours.ink },
  domainLabel: { color: colours.inkSoft, fontSize: 12, fontWeight: '600' },
  domainLabelSelected: { color: colours.white },
  rangePicker: { flexDirection: 'row', backgroundColor: colours.surfaceMuted, borderRadius: radius.medium, padding: 4, marginBottom: 14 },
  rangeItem: { flex: 1, minHeight: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 11 },
  rangeSelected: { backgroundColor: colours.ink },
  rangeText: { color: colours.inkSoft, fontSize: 12, fontWeight: '600' },
  rangeTextSelected: { color: colours.white },
  hero: { backgroundColor: colours.ink, borderRadius: radius.large, padding: 22 },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  heroEyebrow: { color: '#90ADA3', fontSize: 10, fontWeight: '700', letterSpacing: 1.2 },
  maturityBadge: { backgroundColor: '#2D413B', paddingHorizontal: 9, paddingVertical: 5, borderRadius: radius.pill },
  maturityBadgeText: { color: '#BBD0C9', fontSize: 9, fontWeight: '700', letterSpacing: 0.8 },
  heroTitle: { color: colours.white, fontSize: 23, lineHeight: 29, fontWeight: '700', marginTop: 18 },
  heroBody: { color: '#BECBC7', fontSize: 13, lineHeight: 20, marginTop: 7, maxWidth: 650 },
  heroFootnote: { color: '#87B7A6', fontSize: 11, fontWeight: '700', marginTop: 13 },
  metricsRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 9 },
  metricCard: { flexGrow: 1, flexBasis: 150, backgroundColor: colours.surface, borderWidth: 1, borderColor: colours.line, borderRadius: radius.medium, padding: 15 },
  metricValue: { color: colours.ink, fontSize: 20, fontWeight: '700' },
  metricLabel: { color: colours.inkSoft, fontSize: 10, fontWeight: '700', marginTop: 4 },
  interactionCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#E7EFEA', borderRadius: radius.large, padding: 18, marginTop: 9 },
  interactionCopy: { flex: 1, paddingRight: 18 },
  interactionKicker: { color: colours.moss, fontSize: 9, fontWeight: '700', letterSpacing: 1.1 },
  interactionTitle: { color: colours.ink, fontSize: 17, fontWeight: '700', marginTop: 6 },
  interactionBody: { color: colours.inkSoft, fontSize: 11, lineHeight: 17, marginTop: 4 },
  interactionMeasure: { minWidth: 92, alignItems: 'center', borderLeftWidth: 1, borderLeftColor: '#C7D8CF', paddingLeft: 16 },
  interactionValue: { color: colours.moss, fontSize: 25, fontWeight: '700' },
  interactionLabel: { color: colours.inkSoft, fontSize: 9, fontWeight: '600', marginTop: 2 },
  section: { marginTop: 23 },
  sectionHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-end', marginBottom: 9 },
  sectionTitle: { color: colours.ink, fontSize: 17, fontWeight: '700' },
  sectionMeta: { color: colours.inkSoft, fontSize: 10, fontWeight: '600' },
  breakdownCard: { backgroundColor: colours.surface, borderWidth: 1, borderColor: colours.line, borderRadius: radius.large, paddingHorizontal: 16, paddingVertical: 5 },
  breakdownRow: { minHeight: 42, flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: '#EEEAE3' },
  categoryDot: { width: 8, height: 8, borderRadius: 4, marginRight: 10 },
  breakdownLabel: { flex: 1, color: colours.ink, fontSize: 13, fontWeight: '600' },
  breakdownValue: { color: colours.ink, fontSize: 13, fontWeight: '700' },
  appCard: { backgroundColor: colours.surface, borderWidth: 1, borderColor: colours.line, borderRadius: radius.large, paddingHorizontal: 16 },
  appRow: { minHeight: 72, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: '#EEEAE3', flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  appIdentity: { flex: 1, minWidth: 130 },
  appName: { color: colours.ink, fontSize: 12, fontWeight: '700' },
  appDevice: { color: colours.inkSoft, fontSize: 10, marginTop: 3 },
  appMeasure: { width: 120 },
  appDuration: { color: colours.ink, fontSize: 12, fontWeight: '700', textAlign: 'right' },
  appTrack: { height: 4, backgroundColor: colours.surfaceMuted, borderRadius: 2, marginTop: 6, overflow: 'hidden' },
  appFill: { height: 4, backgroundColor: colours.moss, borderRadius: 2 },
  ruleBadge: { color: colours.inkSoft, backgroundColor: colours.surfaceMuted, borderRadius: radius.pill, paddingHorizontal: 7, paddingVertical: 4, fontSize: 8, fontWeight: '700', overflow: 'hidden' },
  ruleBadgeUser: { color: colours.moss, backgroundColor: colours.mossSoft },
  emptyText: { color: colours.inkSoft, fontSize: 12, lineHeight: 19, paddingVertical: 16 },
  learningCard: { backgroundColor: colours.mossSoft, borderRadius: radius.large, padding: 20 },
  learningKicker: { color: colours.moss, fontSize: 10, fontWeight: '700', letterSpacing: 1.2 },
  learningTitle: { color: colours.ink, fontSize: 17, fontWeight: '700', marginTop: 8 },
  learningBody: { color: colours.inkSoft, fontSize: 12, lineHeight: 19, marginTop: 6 },
  insightCard: { backgroundColor: colours.surface, borderWidth: 1, borderColor: colours.line, borderRadius: radius.large, padding: 19, marginBottom: 9 },
  insightKicker: { color: colours.moss, fontSize: 10, fontWeight: '700', letterSpacing: 1.1 },
  insightTitle: { color: colours.ink, fontSize: 16, fontWeight: '700', lineHeight: 21, marginTop: 8 },
  insightBody: { color: colours.inkSoft, fontSize: 12, lineHeight: 19, marginTop: 6 },
  confidenceRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 14 },
  confidenceText: { color: colours.inkSoft, fontSize: 10, fontWeight: '600' },
  evidenceAction: { color: colours.moss, fontSize: 10, fontWeight: '700' },
  evidenceBox: { backgroundColor: colours.surfaceMuted, borderRadius: radius.medium, padding: 12, marginTop: 12 },
  evidenceLabel: { color: colours.ink, fontSize: 11, fontWeight: '700' },
  evidenceDetail: { color: colours.inkSoft, fontSize: 11, lineHeight: 17, marginTop: 4 },
  evidenceCount: { color: colours.moss, fontSize: 9, fontWeight: '700', marginTop: 7 },
  unavailableCard: { backgroundColor: colours.surface, borderWidth: 1, borderColor: colours.line, borderRadius: radius.large, padding: 25, marginTop: 3 },
  unavailableKicker: { color: colours.coral, fontSize: 10, fontWeight: '700', letterSpacing: 1.2 },
  unavailableTitle: { color: colours.ink, fontSize: 21, lineHeight: 27, fontWeight: '700', marginTop: 10 },
  unavailableBody: { color: colours.inkSoft, fontSize: 13, lineHeight: 21, marginTop: 7, maxWidth: 620 },
});
