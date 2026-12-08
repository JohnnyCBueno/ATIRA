import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { DeviceRecord } from '../data/contracts';
import type { ActivityPurpose, DigitalActivityRule, DigitalAudit } from '../domain/types';
import type { BrowserIntegrationStatus } from '../collectors/desktopCollectorClient';
import { buildPatternReadout, clarificationRule, ReadoutFinding } from '../analytics/patternReadout';
import { colours, radius, useTheme } from '../theme';

type Readout = ReturnType<typeof buildPatternReadout>;
export function DeviceObservationScope({ devices, selected, onSelect, latestCapture }: { devices: DeviceRecord[]; selected: string | null; onSelect: (id: string | null) => void; latestCapture?: string | null }) {
  const included = selected ? devices.filter((d) => d.id === selected) : devices;
  const activeLabel = included.length === 1
    ? `${included[0].label}${included[0].role && included[0].role !== 'unknown' ? ` · ${included[0].role}` : ''}`
    : included.length ? `${included.length} computers` : 'No computer connected';
  return <View style={styles.scope}>
    <View style={styles.scopeHeader}>
      <Text style={styles.scopeTitle}>{activeLabel}</Text>
      <Text style={styles.scopeMeta}>{latestCapture ? `Latest data: ${new Date(latestCapture).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}` : 'No stored data yet'}</Text>
    </View>
    {devices.length > 1 && <View style={styles.actions}>
      <Choice label="All computers" selected={!selected} onPress={() => onSelect(null)} />
      {devices.map((d) => <Choice key={d.id} label={`${d.label}${d.role && d.role !== 'unknown' ? ` · ${d.role}` : ''}`} selected={selected === d.id} onPress={() => onSelect(d.id)} />)}
    </View>}
  </View>;
}

export function PatternReadoutPanel({ readout }: { readout: Readout }) {
  const [reviewOpen, setReviewOpen] = useState(false);
  const flaggedDayCount = new Set(readout.warnings.map((w) => w.dayId)).size;
  return <>
    {readout.findings.map((f) => <Finding key={f.id} finding={f} />)}
    {readout.warnings.length > 0 && <View style={styles.warning}>
      <View style={styles.scopeHeader}>
        <Text style={styles.warningTitle}>{flaggedDayCount} {flaggedDayCount === 1 ? 'day needs' : 'days need'} a recording check</Text>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: reviewOpen }} onPress={() => setReviewOpen(!reviewOpen)} style={styles.compactLink}><Text style={styles.linkText}>{reviewOpen ? 'Hide notes' : 'Inspect notes'}</Text></Pressable>
      </View>
      <Text style={styles.detail}>History is kept intact; affected days are held out of routine insights until reviewed.</Text>
      {reviewOpen && <>{readout.warnings.map((w) => <Text key={`${w.deviceId}:${w.dayId}`} style={styles.body}>{w.deviceLabel} · {w.dayId}: {w.reason}</Text>)}<Text style={styles.detail}>Open these dates in Timeline to inspect their raw sessions.</Text></>}
    </View>}
    {readout.legacyExcluded > 0 && <Text style={styles.detail}>{readout.legacyExcluded} sparse legacy {readout.legacyExcluded === 1 ? 'interval' : 'intervals'} excluded from insights (raw history preserved).</Text>}
  </>;
}

export function BrowserMeaningPanel({ readout, audit, rules, integration, onSave }: { readout: Readout; audit: DigitalAudit; rules: DigitalActivityRule[]; integration?: BrowserIntegrationStatus; onSave?: (rule: Omit<DigitalActivityRule, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void> }) {
  const { palette } = useTheme();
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
  return <View style={[styles.browser, { backgroundColor: palette.surface, borderColor: palette.line }]}>
    <Text style={[styles.kicker, { color: palette.moss }]}>BROWSING BREAKDOWN</Text>
    <Text style={[styles.title, { color: palette.ink }]}>Where your browser time goes.</Text>
    <Text style={[styles.detail, { color: palette.inkSoft }]}>{sites.length ? `${sites.length} sites tracked in this window` : 'No active sites captured yet'}{integration?.available ? ` · ${integration.paired ? `${integration.connectedBrowserCount} browser(s) paired` : 'extension not paired'}` : ''}</Text>
    {readout.browsing.map((f) => <Finding key={f.id} finding={f} compact />)}
    {readout.warnings.length > 0 && <><Text style={[styles.detail, { color: palette.inkSoft }]}>Insights exclude flagged days; raw site totals include them.</Text><Choice label={recordedTotalsOpen ? 'Hide raw website totals' : 'Inspect raw website totals · includes flagged days'} selected={recordedTotalsOpen} onPress={() => setRecordedTotalsOpen(!recordedTotalsOpen)} /></>}
    {!readout.browsing.length && <Text style={[styles.body, { color: palette.inkSoft }]}>{readout.warnings.length ? 'Browser insights are paused on days that need a recording check.' : 'Not enough browser time here yet.'}</Text>}
    {(readout.warnings.length === 0 || recordedTotalsOpen) && sites.slice(0, 5).map((a) => <View key={`${a.deviceId}:${a.applicationId}`} style={[styles.site, { borderTopColor: palette.line }]}>
      <Text style={[styles.siteName, { color: palette.ink }]}>{a.applicationName}</Text><Text style={[styles.detail, { color: palette.inkSoft }]}>{a.deviceLabel} · {Math.round(a.durationSeconds / 60)} min · {a.purpose === 'unknown' ? 'purpose unset' : a.purpose}</Text>
    </View>)}
    {onSave && <Choice label={expanded ? 'Close site tagging' : `Tag a site’s purpose · optional${opportunities.length ? ` (${opportunities.length})` : ''}`} selected={expanded} onPress={() => setExpanded(!expanded)} />}
    {expanded && <>
      <Text style={[styles.detail, { color: palette.inkSoft }]}>Optional — tell ATIRA how you usually use a recurring site so future insights get sharper.</Text>
      {opportunities.length === 0 && <Text style={[styles.body, { color: palette.inkSoft }]}>All recurring sites look clear. You can tweak any app or site under You → Devices & context.</Text>}
      {opportunities.map((o) => <View key={`${o.deviceId}:${o.applicationId}`} style={[styles.question, { borderTopColor: palette.line }]}>
        <Text style={[styles.siteName, { color: palette.ink }]}>What is {o.name} usually for on {o.deviceLabel}?</Text>
        <Text style={[styles.detail, { color: palette.inkSoft }]}>{Math.round(o.seconds / 60)} min across {o.days} days.</Text>
        <View style={styles.actions}>{(['work', 'learning', 'personal', 'unknown'] as const).map((purpose) => <Choice key={purpose} label={purpose === 'unknown' ? 'Mixed / varies' : purpose === 'work' ? 'Work' : purpose === 'learning' ? 'Learning' : 'Personal'} accessibilityLabel={`${purpose === 'unknown' ? 'Mixed / varies' : purpose} for ${o.name} on ${o.deviceLabel}`} disabled={busy !== null} onPress={() => void save(o, purpose)} />)}<Choice label="Skip for now" accessibilityLabel={`Skip for now: ${o.name} on ${o.deviceLabel}`} disabled={busy !== null} onPress={() => setDismissed([...dismissed, `${o.deviceId}:${o.applicationId}`])} /></View>
      </View>)}
    </>}
    {message && <Text accessibilityRole="alert" style={[styles.body, { color: palette.inkSoft }]}>{message}</Text>}
  </View>;
}

function Finding({ finding: f, compact = false }: { finding: ReadoutFinding; compact?: boolean }) {
  const { palette } = useTheme();
  const [open, setOpen] = useState(false);
  return <View style={[compact ? styles.compact : styles.finding, compact ? { borderTopColor: palette.line } : { backgroundColor: palette.surface, borderColor: palette.line }]}><Text style={[styles.kicker, { color: palette.moss }]}>KEY PATTERN</Text><Text style={[styles.title, { color: palette.ink }]}>{f.title}</Text><Text style={[styles.body, { color: palette.inkSoft }]}>{f.body}</Text><Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={styles.link}><Text style={[styles.linkText, { color: palette.moss }]}>{open ? 'Hide evidence' : 'Why this?'}</Text></Pressable>{open && <Text style={[styles.detail, { color: palette.inkSoft }]}>{f.evidence} · {new Set(f.observationIds).size} observations.</Text>}</View>;
}
function Choice({ label, accessibilityLabel, selected = false, disabled = false, onPress }: { label: string; accessibilityLabel?: string; selected?: boolean; disabled?: boolean; onPress: () => void }) {
  const { palette } = useTheme();
  return <Pressable accessibilityRole="button" accessibilityState={{ selected, disabled }} accessibilityLabel={accessibilityLabel ?? label} disabled={disabled} onPress={onPress} style={[styles.choice, { borderColor: selected ? palette.moss : palette.line, backgroundColor: selected ? palette.mossSoft : palette.surfaceElevated }, disabled && { opacity: .5 }]}><Text style={[styles.choiceText, { color: selected ? palette.moss : palette.ink }]}>{label}</Text></Pressable>;
}
const styles = StyleSheet.create({
  scope: { marginTop: 14, paddingHorizontal: 14, paddingVertical: 12, borderRadius: radius.medium, backgroundColor: colours.mossSoft, borderColor: colours.line, borderWidth: 1 },
  scopeHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  scopeTitle: { fontSize: 13, fontWeight: '700', color: colours.ink },
  scopeMeta: { fontSize: 11, color: colours.inkSoft },
  kicker: { fontSize: 9, fontWeight: '800', letterSpacing: 1, color: colours.moss }, title: { fontSize: 18, fontWeight: '700', color: colours.ink, lineHeight: 25, marginTop: 7 },
  warningTitle: { fontSize: 14, fontWeight: '700', color: colours.ink },
  compactLink: { minHeight: 36, justifyContent: 'center' },
  body: { fontSize: 13, lineHeight: 20, color: colours.inkSoft, marginTop: 8 }, detail: { fontSize: 11, lineHeight: 17, color: colours.inkSoft, marginTop: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }, choice: { borderWidth: 1, borderColor: colours.line, borderRadius: radius.small, paddingHorizontal: 12, minHeight: 44, justifyContent: 'center', backgroundColor: colours.surface, marginTop: 8 },
  selected: { borderColor: colours.moss, backgroundColor: '#DDEDE5' }, choiceText: { fontSize: 12, fontWeight: '600', color: colours.ink },
  finding: { marginTop: 14, borderRadius: radius.large, borderWidth: 1, borderColor: colours.line, padding: 18, backgroundColor: colours.surface }, compact: { marginTop: 14, paddingTop: 12, borderTopWidth: 1, borderTopColor: colours.line },
  warning: { marginTop: 14, padding: 14, backgroundColor: '#FFF0E8', borderRadius: radius.medium, borderWidth: 1, borderColor: '#ECD2C0' },
  browser: { marginTop: 20, padding: 18, borderRadius: radius.large, backgroundColor: colours.surface, borderWidth: 1, borderColor: colours.line }, site: { marginTop: 12, paddingTop: 8, borderTopWidth: 1, borderTopColor: colours.line },
  siteName: { fontSize: 13, fontWeight: '700', color: colours.ink, lineHeight: 20 }, question: { marginTop: 15, paddingTop: 12, borderTopWidth: 1, borderTopColor: colours.line },
  link: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', marginTop: 4 }, linkText: { fontSize: 12, fontWeight: '700', color: colours.moss },
});
