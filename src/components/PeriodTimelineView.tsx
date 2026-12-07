import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, G, Line, Path } from 'react-native-svg';
import type { DeviceRecord } from '../data/contracts';
import { activityCategoryLabels, duration } from '../analytics/dayReadout';
import type { PeriodReadout, PeriodSlot } from '../analytics/periodReadout';
import type { DigitalActivityCategory } from '../domain/types';
import { colours, radius } from '../theme';

const palette: Record<DigitalActivityCategory, string> = { creation: colours.moss, communication: colours.coral, learning: '#6B6789', entertainment: '#B85C74', browser: colours.blue, ai_assistance: colours.amber, other: '#7D8985' };
interface Props {
  readout: PeriodReadout; devices: DeviceRecord[]; selectedDeviceId: string | null;
  onDevice: (id: string | null) => void; onAnchor: (id: string) => void;
  onLatest: () => void; onDay: (id: string) => void;
}

export function PeriodTimelineView({ readout: r, devices, selectedDeviceId, onDevice, onAnchor, onLatest, onDay }: Props) {
  const [evidenceOpen, setEvidenceOpen] = useState(false);
  const scope = selectedDeviceId ? devices.find((d) => d.id === selectedDeviceId)?.label ?? 'Selected computer' : 'All recorded computers';
  return <View style={styles.root}>
    <View style={styles.navigation}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Previous ${r.scale}`} onPress={() => onAnchor(r.previousAnchor)} style={styles.button}><Text style={styles.buttonText}>← Previous</Text></Pressable>
      <Pressable accessibilityRole="button" onPress={onLatest} style={styles.button}><Text style={styles.buttonText}>{r.scale === 'week' ? 'Latest 7 days' : 'Current month'}</Text></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={`Next ${r.scale}`} disabled={!r.canGoNext} onPress={() => onAnchor(r.nextAnchor)} style={[styles.button, !r.canGoNext && styles.disabled]}><Text style={styles.buttonText}>Next →</Text></Pressable>
    </View>
    <Text style={styles.kicker}>COMPUTER SCOPE</Text>
    <View style={styles.navigation}>
      {[{ id: null, label: 'All computers' }, ...devices.map((d) => ({ id: d.id, label: d.label }))].map((d) => <Pressable key={d.id ?? 'all'} accessibilityRole="button" accessibilityState={{ selected: d.id === selectedDeviceId }} aria-pressed={d.id === selectedDeviceId} onPress={() => onDevice(d.id)} style={[styles.button, d.id === selectedDeviceId && styles.active]}><Text style={[styles.buttonText, d.id === selectedDeviceId && styles.activeText]}>{d.label}</Text></Pressable>)}
    </View>
    <View style={styles.hero}>
      <Text style={styles.kicker}>{r.label.toUpperCase()} · {r.incomplete ? 'SO FAR' : 'RECORDED HISTORY'}</Text>
      <Text style={styles.title}>{r.recordedDays ? 'The shape of your recorded time.' : r.reviewDays ? 'These recordings need review.' : 'No computer activity captured here yet.'}</Text>
      <Text style={styles.body}>{scope}. {r.recordedDays} of {r.elapsedDays} elapsed calendar dates have usable sessions. This is a reading of connected computers, not your whole life.</Text>
      <View style={styles.metrics}>
        <Metric value={r.totalSeconds > 0 ? duration(r.totalSeconds) : '—'} label="usable device-time" />
        <Metric value={r.totalSeconds > 0 ? duration(r.elapsedSeconds) : '—'} label="distinct clock footprint" />
        <Metric value={String(r.unknownDays)} label="dates without evidence" />
      </View>
      <Text style={styles.note}>Two computers used at once can add device-time, not extra hours of life. Missing dates are not counted as inactive days.</Text>
      {r.reviewDays > 0 && <Text style={styles.warning}>{r.reviewDays} {r.reviewDays === 1 ? 'date has' : 'dates have'} recordings needing review. Flagged computer/dates and sparse legacy intervals are held out; other usable records remain included. Open an amber-marked date to inspect its day records.</Text>}
    </View>
    <Text style={styles.section}>{r.scale === 'week' ? 'Captured rhythm' : 'Your recorded calendar'}</Text>
    <View style={styles.card}>
      {r.scale === 'week' ? <><WeekLine readout={r} /><View style={styles.weekDays}>{r.slots.map((slot) => <DateButton key={slot.id} slot={slot} onDay={onDay} week />)}</View></> : <MonthCalendar readout={r} onDay={onDay} />}
      <Text style={styles.note}>Green: usable time · Amber marker: review needed · Grey: no evidence · Faded: future. Today is still in progress.</Text>
    </View>
    {r.devices.length > 0 && <><Text style={styles.section}>What this period tells us</Text>{r.devices.map((d) => <View key={d.deviceId} style={styles.card}>
      <View style={styles.cardHeader}><Text style={styles.kicker}>{d.label}</Text><Text style={styles.note}>{duration(d.seconds)} · {d.recordedDays} recorded {d.recordedDays === 1 ? 'date' : 'dates'}</Text></View>
      <Text style={styles.headline}>{d.headline}</Text><Text style={styles.body}>{d.body}</Text>
      {d.timing && <Text style={styles.fact}>{d.timing}</Text>}{d.browser && <Text style={styles.fact}>{d.browser}</Text>}{d.purpose && <Text style={styles.fact}>{d.purpose}</Text>}
      {evidenceOpen && <Text style={styles.note}>{d.evidence} · {d.observationIds.length} supporting observations.</Text>}
    </View>)}
    <Pressable accessibilityRole="button" aria-expanded={evidenceOpen} accessibilityState={{ expanded: evidenceOpen }} onPress={() => setEvidenceOpen(!evidenceOpen)} style={styles.button}><Text style={styles.buttonText}>{evidenceOpen ? 'Hide period evidence' : 'Why these period insights?'}</Text></Pressable>
    <Text style={styles.section}>The tools behind the story</Text><Composition readout={r} /></>}
  </View>;
}

function Metric({ value, label }: { value: string; label: string }) { return <View style={styles.metric}><Text style={styles.metricValue}>{value}</Text><Text style={styles.note}>{label}</Text></View>; }
function DateButton({ slot, onDay, week = false, maximum = 1 }: { slot: PeriodSlot; onDay: Props['onDay']; week?: boolean; maximum?: number }) {
  const inspectable = slot.rawSeconds > 0 || slot.reviewCount > 0;
  const status = slot.status === 'future' ? 'future date' : slot.reviewCount ? `${duration(slot.seconds)} usable time; recording review needed` : slot.seconds > 0 ? `${duration(slot.seconds)} usable device-time` : 'no recorded evidence, not proven inactivity';
  const colour = slot.seconds > 0 ? `rgba(23,107,91,${Math.max(.12, Math.min(.82, slot.seconds / maximum))})` : slot.status === 'review' ? '#FFF1DF' : colours.surfaceMuted;
  return <Pressable accessibilityRole="button" accessibilityLabel={`Open ${slot.date.toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })}: ${status}${slot.readout.incomplete ? '; today is incomplete' : ''}`} disabled={!inspectable || slot.status === 'future'} onPress={() => onDay(slot.id)} style={[week ? styles.weekDay : styles.calendarCell, { backgroundColor: week ? colours.surfaceMuted : colour }, slot.status === 'future' && styles.disabled]}>
    {week && <Text style={styles.note}>{slot.date.toLocaleDateString([], { weekday: 'short' })}</Text>}
    <Text style={[styles.dateNumber, !week && slot.seconds / maximum >= .6 && styles.light]}>{slot.date.getDate()}</Text>
    {week && <Text style={styles.dateTime}>{slot.seconds ? duration(slot.seconds) : slot.reviewCount ? 'Review' : '—'}</Text>}
    {slot.reviewCount > 0 && <View style={styles.reviewDot} />}
    {slot.readout.incomplete && <View style={styles.todayMark} />}
  </Pressable>;
}
function MonthCalendar({ readout: r, onDay }: { readout: PeriodReadout; onDay: Props['onDay'] }) {
  const spacers = (r.slots[0].date.getDay() + 6) % 7, maximum = Math.max(1, ...r.slots.map((s) => s.seconds));
  return <><View style={styles.calendar}>{['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((label) => <View key={label} style={styles.calendarColumn}><Text style={styles.note}>{label}</Text></View>)}</View><View style={styles.calendar}>
    {Array.from({ length: spacers }, (_, n) => <View key={`empty-${n}`} style={styles.calendarColumn} />)}
    {r.slots.map((slot) => <View key={slot.id} style={styles.calendarColumn}><DateButton slot={slot} onDay={onDay} maximum={maximum} /></View>)}
  </View></>;
}
function WeekLine({ readout: r }: { readout: PeriodReadout }) {
  const maximum = Math.max(3600, Math.ceil(Math.max(...r.slots.map((s) => s.seconds)) / 3600) * 3600);
  const x = (n: number) => 12 + n * 96, y = (seconds: number) => 122 - seconds / maximum * 105;
  const segments: string[] = []; let path = '';
  r.slots.forEach((s, n) => { if (s.seconds > 0) path += `${path ? ' L' : 'M'}${x(n)},${y(s.seconds)}`; else if (path) { segments.push(path); path = ''; } });
  if (path) segments.push(path);
  return <View accessible accessibilityRole="image" accessibilityLabel="Usable device-time on recorded dates. Missing or review-only dates break the line; today is partial.">
    <View style={styles.axisLabels}><Text style={styles.note}>{Math.round(maximum / 3600)}h maximum scale</Text><Text style={styles.note}>0h baseline</Text></View>
    <Svg width="100%" height={145} viewBox="0 0 600 145" preserveAspectRatio="none">
      {[0, .5, 1].map((share) => <Line key={share} x1={12} x2={588} y1={y(maximum * share)} y2={y(maximum * share)} stroke={colours.line} strokeWidth={1} />)}
      {segments.map((d, i) => <Path key={i} d={d} fill="none" stroke={colours.moss} strokeWidth={2} />)}
      {r.slots.filter((s) => s.seconds > 0).map((s) => <Circle key={s.id} cx={x(r.slots.indexOf(s))} cy={y(s.seconds)} r={s.readout.incomplete ? 5 : 3} fill={s.readout.incomplete ? colours.coral : colours.moss} />)}
    </Svg>
  </View>;
}
function Composition({ readout: r }: { readout: PeriodReadout }) {
  const circumference = 2 * Math.PI * 48; let offset = 0;
  return <View style={[styles.card, styles.composition]}>
    <View accessible accessibilityRole="image" accessibilityLabel={`Captured tool composition: ${r.categories.map((c) => `${activityCategoryLabels[c.category]} ${Math.round(c.seconds / r.totalSeconds * 100)} percent`).join(', ')}`}>
      <Svg width={138} height={138} viewBox="0 0 138 138"><Circle cx={69} cy={69} r={48} fill="none" stroke={colours.surfaceMuted} strokeWidth={14} />
        <G transform="rotate(-90 69 69)">{r.categories.map((c) => { const length = c.seconds / r.totalSeconds * circumference, start = offset; offset += length; return <Circle key={c.category} cx={69} cy={69} r={48} fill="none" stroke={palette[c.category]} strokeWidth={14} strokeDasharray={`${length} ${circumference - length}`} strokeDashoffset={-start} />; })}</G>
      </Svg>
    </View>
    <View style={styles.categoryList}>{r.categories.map((c) => <View key={c.category} style={styles.categoryRow}><View style={[styles.categoryDot, { backgroundColor: palette[c.category] }]} /><Text style={styles.categoryLabel}>{activityCategoryLabels[c.category]}</Text><Text style={styles.categoryValue}>{duration(c.seconds)} · {Math.round(c.seconds / r.totalSeconds * 100)}%</Text></View>)}<Text style={styles.note}>Tool categories describe captured use, not whether it was worthwhile. Review-flagged computer/dates are excluded.</Text></View>
  </View>;
}

const styles = StyleSheet.create({
  root: { marginTop: 8 }, navigation: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  button: { minHeight: 44, paddingHorizontal: 14, paddingVertical: 8, justifyContent: 'center', borderRadius: radius.pill, backgroundColor: colours.surfaceMuted, alignSelf: 'flex-start' }, buttonText: { fontSize: 12, fontWeight: '600', color: colours.moss }, active: { backgroundColor: colours.ink }, activeText: { color: colours.white }, disabled: { opacity: .45 },
  kicker: { color: colours.moss, fontSize: 10, fontWeight: '800', letterSpacing: .6 }, hero: { padding: 22, borderRadius: radius.large, backgroundColor: colours.mossSoft, marginTop: 6 }, title: { fontSize: 25, lineHeight: 32, fontWeight: '700', color: colours.ink, marginTop: 8 }, body: { fontSize: 13, lineHeight: 21, color: colours.inkSoft, marginTop: 8 },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 24, marginVertical: 16 }, metric: { minWidth: 110 }, metricValue: { fontSize: 25, fontWeight: '700', color: colours.ink }, note: { fontSize: 11, lineHeight: 17, color: colours.inkSoft }, warning: { fontSize: 12, lineHeight: 19, color: '#85552D', marginTop: 14 }, section: { fontSize: 19, fontWeight: '700', color: colours.ink, marginTop: 24, marginBottom: 12 },
  card: { backgroundColor: colours.surface, borderRadius: radius.large, padding: 18, borderWidth: 1, borderColor: colours.line, marginBottom: 12 }, cardHeader: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8 }, headline: { fontSize: 19, lineHeight: 27, color: colours.ink, fontWeight: '700', marginTop: 10 }, fact: { fontSize: 12, lineHeight: 20, color: colours.moss, marginTop: 10 }, axisLabels: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: 3 },
  weekDays: { flexDirection: 'row', gap: 4, marginBottom: 10 }, weekDay: { flex: 1, minHeight: 74, borderRadius: 8, alignItems: 'center', paddingVertical: 5, position: 'relative' }, dateNumber: { fontSize: 14, fontWeight: '700', color: colours.ink }, dateTime: { fontSize: 10, color: colours.inkSoft, marginTop: 3 },
  calendar: { flexDirection: 'row', flexWrap: 'wrap' }, calendarColumn: { width: '14.285714%', padding: 2, alignItems: 'center' }, calendarCell: { width: '100%', height: 56, minHeight: 44, borderRadius: 8, alignItems: 'center', justifyContent: 'center', position: 'relative' }, light: { color: colours.white }, reviewDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: colours.amber, position: 'absolute', right: 4, top: 4 }, todayMark: { width: 5, height: 5, borderRadius: 3, backgroundColor: colours.coral, position: 'absolute', bottom: 4 },
  composition: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 20 }, categoryList: { flex: 1, minWidth: 200 }, categoryRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: 5 }, categoryDot: { width: 7, height: 7, borderRadius: 4 }, categoryLabel: { flex: 1, fontSize: 12, color: colours.ink }, categoryValue: { fontSize: 12, fontWeight: '600', color: colours.ink },
});
