import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Rect, Line } from 'react-native-svg';
import type { DayDeviceReadout, DayReadout } from '../analytics/dayReadout';
import { activityCategoryLabels, clock, duration } from '../analytics/dayReadout';
import type { DigitalActivityCategory } from '../domain/types';
import { colours, radius } from '../theme';
import { PurposeContextEditor, PurposeContextProps } from './PurposeContextEditor';

const palette: Record<DigitalActivityCategory, string> = { creation: colours.moss, communication: colours.coral, learning: '#6B6789', entertainment: '#B85C74', browser: colours.blue, ai_assistance: colours.amber, other: '#7D8985' };
export function DayReadoutPanel({ readout, rules, onSavePurpose }: { readout: DayReadout } & PurposeContextProps) {
  if (!readout.devices.length && !readout.legacyExcluded) return null;
  return <View style={styles.root}>
    <Text style={styles.kicker}>THIS DAY, EXPLAINED · {readout.incomplete ? 'SO FAR' : 'RECORDED HISTORY'}</Text>
    <Text style={styles.title}>What these computers tell us.</Text>
    <Text style={styles.body}>{readout.devices.length === 0 ? 'No usable foreground sessions remain in this readout.' : readout.devices.length === 1 ? `A device-level reading of ${readout.devices[0].label}, not your whole day.` : `${readout.devices.length} computers in this day’s records. ${duration(readout.totalSeconds)} summed device-time spans ${duration(readout.elapsedSeconds)} of distinct clock time. Overlapping devices do not create extra hours of life.`}</Text>
    {readout.legacyExcluded > 0 && <Text style={styles.warning}>{readout.legacyExcluded} sparse long {readout.legacyExcluded === 1 ? 'recording' : 'recordings'} held out of this readout. Raw history is unchanged.</Text>}
    {readout.devices.map((device) => <DeviceDay key={`${readout.dayId}:${device.deviceId}`} device={device} startAt={readout.startAt} rules={rules} onSavePurpose={onSavePurpose} />)}
  </View>;
}
function DeviceDay({ device: d, startAt, rules, onSavePurpose }: { device: DayDeviceReadout; startAt: string } & PurposeContextProps) {
  const [whyOpen, setWhyOpen] = useState(false), [sessionsOpen, setSessionsOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [visibleCount, setVisibleCount] = useState(20);
  const selected = d.sessions.find((s) => `${s.observationId}:${s.startedAt}` === selectedId);
  return <View style={[styles.device, d.warning && styles.attention]}>
    <View style={styles.row}><Text style={styles.deviceName}>{d.label}{d.role && d.role !== 'unknown' ? ` · ${d.role}` : ''}</Text><Text style={styles.pill}>{duration(d.totalSeconds)}</Text></View>
    <Text style={styles.headline}>{d.headline}</Text><Text style={styles.body}>{d.summary}</Text>
    {d.warning ? <Text style={styles.warning}>{d.warning}</Text> : <>
      {d.browserSeconds >= 600 && <Text style={styles.fact}>{Math.round(d.attributedBrowserSeconds / d.browserSeconds * 100)}% of {duration(d.browserSeconds)} browser time has an active website destination. Unattributed time remains browser use—not guessed work or leisure.</Text>}
      {d.workSeconds >= 60 && <Text style={styles.fact}>{duration(d.declaredWorkSeconds)} work-purpose time comes from your explicit rules{d.workSeconds - d.declaredWorkSeconds >= 60 ? `; ${duration(d.workSeconds - d.declaredWorkSeconds)} more comes from application defaults` : ''}. This is classified purpose, not a productivity score.</Text>}
    </>}
    <SessionRibbon device={d} startAt={startAt} />
    <View style={styles.actions}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Why this day reading for ${d.label}`} accessibilityState={{ expanded: whyOpen }} aria-expanded={whyOpen} onPress={() => setWhyOpen(!whyOpen)} style={styles.link}><Text style={styles.linkText}>{whyOpen ? 'Hide evidence' : 'Why this?'}</Text></Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={`Explore sessions on ${d.label}`} accessibilityState={{ expanded: sessionsOpen }} aria-expanded={sessionsOpen} onPress={() => setSessionsOpen(!sessionsOpen)} style={styles.link}><Text style={styles.linkText}>{sessionsOpen ? 'Close sessions' : `Explore captured sessions (${d.sessions.length})`}</Text></Pressable>
    </View>
    {whyOpen && <Text style={styles.fact}>{d.evidence} · {d.observationIds.length} supporting observations.</Text>}
    {sessionsOpen && <><Text style={styles.fact}>Choose a session to inspect its tool, timing and optional purpose context. No answers are required.</Text><View style={styles.sessionChoices}>{d.sessions.slice(0, visibleCount).map((s) => { const id = `${s.observationId}:${s.startedAt}`; return <Pressable key={id} accessibilityRole="button" accessibilityLabel={`${s.applicationName}, ${clock(s.startedAt)} to ${clock(s.endedAt)}, ${duration(s.durationSeconds)} on ${d.label}`} accessibilityState={{ selected: selectedId === id }} onPress={() => setSelectedId(selectedId === id ? null : id)} style={[styles.session, selectedId === id && styles.selected]}><View style={[styles.dot, { backgroundColor: palette[s.category] }]} /><View style={styles.sessionCopy}><Text style={styles.sessionName}>{s.applicationName}</Text><Text style={styles.fact}>{clock(s.startedAt)}–{clock(s.endedAt)} · {duration(s.durationSeconds)} · {s.purpose === 'unknown' ? 'purpose unresolved' : `${s.purpose} purpose`}</Text></View></Pressable>; })}</View>
      {visibleCount < d.sessions.length && <Pressable accessibilityRole="button" onPress={() => setVisibleCount(visibleCount + 20)} style={styles.link}><Text style={styles.linkText}>Show more sessions · {d.sessions.length - visibleCount} remaining</Text></Pressable>}
      {selected && <View style={styles.sessionDetail}><Text style={styles.fact}>Category: {selected.category.replaceAll('_', ' ')} · {selected.classificationProvenance === 'user_rule' ? 'uses your context rule' : 'application/domain interpretation'}. Foreground presence does not establish attention.</Text><PurposeContextEditor key={`${d.deviceId}:${selected.applicationId}`} deviceId={d.deviceId} applicationId={selected.applicationId} name={selected.applicationName} rules={rules} onSavePurpose={onSavePurpose} /></View>}
    </>}
  </View>;
}
function SessionRibbon({ device, startAt }: { device: DayDeviceReadout; startAt: string }) {
  const from = Date.parse(startAt), until = new Date(from); until.setDate(until.getDate() + 1);
  const x = (at: number) => 12 + (at - from) / (+until - from) * 696;
  return <View style={styles.ribbon} accessible accessibilityRole="image" accessibilityLabel={`${device.label}: ${duration(device.totalSeconds)} captured foreground time between ${clock(device.firstAt)} and ${clock(device.lastAt)}. Blank areas are not proven inactivity.`}>
    <Text style={styles.note}>Captured sessions · {clock(device.firstAt)}–{clock(device.lastAt)}</Text>
    <Svg width="100%" height={40} viewBox="0 0 720 40" preserveAspectRatio="none">
      <Rect x={12} y={8} width={696} height={20} rx={6} fill={colours.surfaceMuted} />
      {device.sessions.map((s) => <Rect key={`${s.observationId}:${s.startedAt}`} x={x(Date.parse(s.startedAt))} y={8} width={Math.max(1, x(Date.parse(s.endedAt)) - x(Date.parse(s.startedAt)))} height={20} rx={2} fill={palette[s.category]} />)}
      {[0, 6, 12, 18, 24].map((h) => { const at = new Date(from); at.setHours(h, 0, 0, 0); const position = x(+at); return <Line key={h} x1={position} x2={position} y1={30} y2={35} stroke={colours.line} />; })}
    </Svg><View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 }}>{[0, 6, 12, 18, 24].map((h) => <Text key={h} style={styles.note}>{String(h).padStart(2, '0')}</Text>)}</View><View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>{[...new Set(device.sessions.map((s) => s.category))].map((category) => <View key={category} style={{ flexDirection: 'row', alignItems: 'center' }}><View style={[styles.dot, { backgroundColor: palette[category] }]} /><Text style={styles.note}>{activityCategoryLabels[category]}</Text></View>)}</View><Text style={styles.note}>A day of captured sessions · blank areas are unknown, not proven inactivity.</Text>
  </View>;
}
const styles = StyleSheet.create({ root: { marginTop: 18 }, kicker: { fontSize: 9, letterSpacing: 1, fontWeight: '800', color: colours.moss }, title: { fontSize: 22, fontWeight: '700', color: colours.ink, marginTop: 8 }, body: { fontSize: 13, lineHeight: 20, color: colours.inkSoft, marginTop: 8 }, device: { marginTop: 14, padding: 18, backgroundColor: colours.surface, borderRadius: radius.large, borderColor: colours.line, borderWidth: 1 }, attention: { borderColor: '#ECD2C0', backgroundColor: '#FFF4EA' }, row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between', alignItems: 'center' }, deviceName: { fontSize: 12, fontWeight: '700', color: colours.moss }, pill: { fontSize: 11, color: colours.inkSoft, backgroundColor: colours.surfaceMuted, borderRadius: radius.pill, paddingVertical: 5, paddingHorizontal: 10 }, headline: { fontSize: 18, lineHeight: 25, color: colours.ink, fontWeight: '700', marginTop: 12 }, fact: { fontSize: 11, lineHeight: 17, color: colours.inkSoft, marginTop: 5 }, warning: { fontSize: 12, lineHeight: 18, color: '#8B542C', marginTop: 10 }, ribbon: { marginTop: 16 }, note: { fontSize: 10, lineHeight: 16, color: colours.inkSoft }, actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 18 }, link: { minHeight: 44, justifyContent: 'center' }, linkText: { fontSize: 11, fontWeight: '700', color: colours.moss }, sessionChoices: { marginTop: 8, gap: 6 }, session: { minHeight: 54, padding: 10, borderWidth: 1, borderColor: colours.line, borderRadius: radius.small, flexDirection: 'row', alignItems: 'center' }, selected: { backgroundColor: colours.mossSoft, borderColor: colours.moss }, dot: { width: 7, height: 7, borderRadius: 4, marginRight: 10 }, sessionCopy: { flex: 1 }, sessionName: { fontSize: 12, fontWeight: '700', color: colours.ink }, sessionDetail: { marginTop: 10, padding: 12, borderRadius: radius.small, backgroundColor: colours.surfaceMuted } });
