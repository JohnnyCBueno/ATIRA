import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { DeviceRecord } from '../data/contracts';
import type { ActivityPurpose, DigitalActivityRule, DigitalAudit } from '../domain/types';
import type { BrowserIntegrationStatus } from '../collectors/desktopCollectorClient';
import { buildPatternReadout, clarificationRule, ReadoutFinding } from '../analytics/patternReadout';
import { colours, radius } from '../theme';

type Readout = ReturnType<typeof buildPatternReadout>;
export function DeviceObservationScope({ devices, selected, onSelect, latestCapture }: { devices: DeviceRecord[]; selected: string | null; onSelect: (id: string | null) => void; latestCapture?: string | null }) {
  const included = selected ? devices.filter((d) => d.id === selected) : devices;
  return <View style={styles.scope}>
    <Text style={styles.kicker}>WHAT ATIRA CAN SEE HERE</Text>
    <Text style={styles.title}>{included.length === 1 ? included[0].label : included.length ? `${included.length} computers in this view` : 'No computer history connected'}</Text>
    <Text style={styles.body}>{included.length === 1 ? 'One computer—not your entire day. Other devices and time away from this screen are outside this view.' : 'Recorded computer activity only. Gaps do not establish that you were away from every screen.'}</Text>
    <View style={styles.actions}>
      <Choice label="All computers" selected={!selected} onPress={() => onSelect(null)} />
      {devices.map((d) => <Choice key={d.id} label={`${d.label}${d.role && d.role !== 'unknown' ? ` · ${d.role}` : ''}`} selected={selected === d.id} onPress={() => onSelect(d.id)} />)}
    </View>
    <Text style={styles.detail}>{latestCapture ? `Latest stored capture here: ${new Date(latestCapture).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}. This does not prove current collection.` : 'No usable stored capture from these computers yet.'}</Text>
  </View>;
}

export function PatternReadoutPanel({ readout }: { readout: Readout }) {
  const [reviewOpen, setReviewOpen] = useState(false);
  const flaggedDayCount = new Set(readout.warnings.map((w) => w.dayId)).size;
  return <>
    {readout.warnings.length > 0 && <View style={styles.warning}>
      <Text style={styles.kicker}>RECORDING NEEDS REVIEW</Text>
      <Text style={styles.title}>{flaggedDayCount} {flaggedDayCount === 1 ? 'day needs' : 'days need'} a recording check.</Text>
      <Text style={styles.detail}>The history is preserved. Affected days are excluded from routine readouts; interpretations relying on them are held back.</Text>
      <Pressable accessibilityRole="button" accessibilityState={{ expanded: reviewOpen }} onPress={() => setReviewOpen(!reviewOpen)} style={styles.link}><Text style={styles.linkText}>{reviewOpen ? 'Hide recording notes' : 'Inspect recording notes'}</Text></Pressable>
      {reviewOpen && <>{readout.warnings.map((w) => <Text key={`${w.deviceId}:${w.dayId}`} style={styles.body}>{w.deviceLabel} · {w.dayId}: {w.reason}</Text>)}<Text style={styles.detail}>Inspect these dates in Timeline before relying on their totals.</Text></>}
    </View>}
    {readout.legacyExcluded > 0 && <Text style={styles.detail}>{readout.legacyExcluded} sparse legacy long {readout.legacyExcluded === 1 ? 'interval' : 'intervals'} excluded from this audit—not erased from raw history.</Text>}
    {readout.findings.map((f) => <Finding key={f.id} finding={f} />)}
  </>;
}

export function BrowserMeaningPanel({ readout, audit, rules, integration, onSave }: { readout: Readout; audit: DigitalAudit; rules: DigitalActivityRule[]; integration?: BrowserIntegrationStatus; onSave?: (rule: Omit<DigitalActivityRule, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void> }) {
  const [expanded, setExpanded] = useState(false);
  const [recordedTotalsOpen, setRecordedTotalsOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [dismissed, setDismissed] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const opportunities = readout.opportunities.filter((o) => !dismissed.includes(`${o.deviceId}:${o.applicationId}`));
  const sites = audit.applications.filter((a) => a.applicationId.startsWith('web:'));
  const save = async (o: Readout['opportunities'][number], purpose: ActivityPurpose) => {
    if (!onSave) return;
    setBusy(`${o.deviceId}:${o.applicationId}`); setMessage(null);
    try { await onSave(clarificationRule(o, purpose, rules)); setMessage(purpose === 'unknown' ? 'Mixed use remembered. ATIRA will keep this site’s purpose unresolved rather than keep asking. Manage it under You → Application context.' : 'Context saved for this site on this device. It will apply to recorded and future sessions; it is your classification, not independently verified work. Change or remove it under You → Application context.'); }
    catch { setMessage('Could not save that context. Nothing needs to be answered; you can try again later.'); }
    finally { setBusy(null); }
  };
  return <View style={styles.browser}>
    <Text style={styles.kicker}>UNDERSTANDING YOUR BROWSING</Text>
    <Text style={styles.title}>More than “time in Chrome”</Text>
    <Text style={styles.detail}>{sites.length ? `${sites.length} device-qualified website entries in this period.` : 'No active website domains recorded in this period.'} {integration?.available ? `This installation’s extension: ${integration.paired ? `paired with ${integration.connectedBrowserCount} browser(s)` : 'not paired'}. Pairing alone does not prove current capture.` : 'Live extension status cannot be verified in this preview. Use You → Browser context in the desktop app to inspect pairing.'}</Text>
    {readout.browsing.map((f) => <Finding key={f.id} finding={f} compact />)}
    {readout.warnings.length > 0 && <><Text style={styles.detail}>Interpretations and optional questions exclude flagged days. Raw website totals include the days awaiting review.</Text><Choice label={recordedTotalsOpen ? 'Hide raw website totals' : 'Inspect raw website totals · includes flagged days'} selected={recordedTotalsOpen} onPress={() => setRecordedTotalsOpen(!recordedTotalsOpen)} /></>}
    {!readout.browsing.length && <Text style={styles.body}>{readout.warnings.length ? 'Browser interpretation is held back where it depends on recording that needs review. Website totals below remain raw recorded evidence, not validated conclusions.' : 'No substantial browser activity to interpret in this view yet.'}</Text>}
    {(readout.warnings.length === 0 || recordedTotalsOpen) && sites.slice(0, 5).map((a) => <View key={`${a.deviceId}:${a.applicationId}`} style={styles.site}>
      <Text style={styles.siteName}>{a.applicationName}</Text><Text style={styles.detail}>{a.deviceLabel} · {Math.round(a.durationSeconds / 60)} min · purpose: {a.purpose === 'unknown' ? 'unresolved' : a.purpose} · {a.classificationProvenance === 'user_rule' ? 'your context' : 'domain-based interpretation'}</Text>
    </View>)}
    <Text style={styles.body}>Domains reveal destinations, not exactly what you read or watched. Work, learning and personal use describe purpose—not whether the time was worthwhile.</Text>
    {onSave && <Choice label={expanded ? 'Close optional clarification' : `Help ATIRA understand · optional${opportunities.length ? ` (${opportunities.length})` : ''}`} selected={expanded} onPress={() => setExpanded(!expanded)} />}
    {expanded && <>
      <Text style={styles.detail}>No logging or answers required. Clarify a site only if you want to. These are usual-purpose rules for this device—not labels for every individual visit.</Text>
      {opportunities.length === 0 && <Text style={styles.body}>No recurring ambiguous site needs clarification here. You can edit any application or site under You → Application context.</Text>}
      {opportunities.map((o) => <View key={`${o.deviceId}:${o.applicationId}`} style={styles.question}>
        <Text style={styles.siteName}>What do you usually use {o.name} for on {o.deviceLabel}?</Text>
        <Text style={styles.detail}>{Math.round(o.seconds / 60)} min across {o.days} recorded days. Mixed use is a valid answer.</Text>
        <View style={styles.actions}>{(['work', 'learning', 'personal', 'unknown'] as const).map((purpose) => <Choice key={purpose} label={purpose === 'unknown' ? 'Mixed / varies' : purpose === 'work' ? 'Work' : purpose === 'learning' ? 'Learning' : 'Personal'} accessibilityLabel={`${purpose === 'unknown' ? 'Mixed / varies' : purpose} for ${o.name} on ${o.deviceLabel}`} disabled={busy !== null} onPress={() => void save(o, purpose)} />)}<Choice label="Skip for now" accessibilityLabel={`Skip for now: ${o.name} on ${o.deviceLabel}`} disabled={busy !== null} onPress={() => setDismissed([...dismissed, `${o.deviceId}:${o.applicationId}`])} /></View>
      </View>)}
    </>}
    {message && <Text accessibilityRole="alert" style={styles.body}>{message}</Text>}
  </View>;
}

function Finding({ finding: f, compact = false }: { finding: ReadoutFinding; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  return <View style={compact ? styles.compact : styles.finding}><Text style={styles.kicker}>OBSERVED DEVICE PATTERN</Text><Text style={styles.title}>{f.title}</Text><Text style={styles.body}>{f.body}</Text><Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={styles.link}><Text style={styles.linkText}>{open ? 'Hide supporting evidence' : 'Why this?'}</Text></Pressable>{open && <Text style={styles.detail}>{f.evidence} · {new Set(f.observationIds).size} supporting observations.</Text>}</View>;
}
function Choice({ label, accessibilityLabel, selected = false, disabled = false, onPress }: { label: string; accessibilityLabel?: string; selected?: boolean; disabled?: boolean; onPress: () => void }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ selected, disabled }} accessibilityLabel={accessibilityLabel ?? label} disabled={disabled} onPress={onPress} style={[styles.choice, selected && styles.selected, disabled && { opacity: .5 }]}><Text style={styles.choiceText}>{label}</Text></Pressable>;
}
const styles = StyleSheet.create({
  scope: { marginTop: 18, padding: 18, borderRadius: radius.large, backgroundColor: colours.mossSoft, borderColor: colours.line, borderWidth: 1 },
  kicker: { fontSize: 9, fontWeight: '800', letterSpacing: 1, color: colours.moss }, title: { fontSize: 18, fontWeight: '700', color: colours.ink, lineHeight: 25, marginTop: 7 },
  body: { fontSize: 13, lineHeight: 20, color: colours.inkSoft, marginTop: 8 }, detail: { fontSize: 11, lineHeight: 17, color: colours.inkSoft, marginTop: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }, choice: { borderWidth: 1, borderColor: colours.line, borderRadius: radius.small, paddingHorizontal: 12, minHeight: 44, justifyContent: 'center', backgroundColor: colours.surface, marginTop: 8 },
  selected: { borderColor: colours.moss, backgroundColor: '#DDEDE5' }, choiceText: { fontSize: 12, fontWeight: '600', color: colours.ink },
  finding: { marginTop: 14, borderRadius: radius.large, borderWidth: 1, borderColor: colours.line, padding: 18, backgroundColor: colours.surface }, compact: { marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: colours.line },
  warning: { marginTop: 16, padding: 18, backgroundColor: '#FFF0E8', borderRadius: radius.medium, borderWidth: 1, borderColor: '#ECD2C0' },
  browser: { marginTop: 20, padding: 18, borderRadius: radius.large, backgroundColor: colours.surface, borderWidth: 1, borderColor: colours.line }, site: { marginTop: 12, paddingTop: 8, borderTopWidth: 1, borderTopColor: colours.line },
  siteName: { fontSize: 13, fontWeight: '700', color: colours.ink, lineHeight: 20 }, question: { marginTop: 15, paddingTop: 12, borderTopWidth: 1, borderTopColor: colours.line },
  link: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', marginTop: 4 }, linkText: { fontSize: 12, fontWeight: '700', color: colours.moss },
});
