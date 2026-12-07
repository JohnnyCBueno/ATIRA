import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Path, Rect, Text as SvgText } from 'react-native-svg';
import { DigitalAudit, DigitalActivityCategory } from '../domain/types';
import { colours, radius } from '../theme';

const palette: Record<DigitalActivityCategory, string> = {
  creation: colours.moss, communication: colours.coral, learning: '#596FA5', entertainment: '#A9813B',
  browser: colours.blue, ai_assistance: '#8576A5', other: '#8C9690',
};
const format = (seconds: number) => { const minutes = Math.round(seconds / 60); return minutes >= 60 ? `${Math.floor(minutes / 60)}h ${minutes % 60}m` : `${minutes}m`; };
const label = (category: string) => category.replaceAll('_', ' ').replace(/^./, (letter) => letter.toUpperCase());

export function PatternVisualizations({ audit, workOnly = false, scopeLabel = audit.devices.map((d) => d.deviceLabel).join(', ') || 'No recorded computers', flaggedDays = [] }: { audit: DigitalAudit; workOnly?: boolean; scopeLabel?: string; flaggedDays?: string[] }) {
  return <View style={styles.stack}><ActivityTrend audit={audit} workOnly={workOnly} scopeLabel={scopeLabel} flaggedDays={flaggedDays} /><View style={styles.grid}>{!workOnly && <ActivityRose audit={audit} />}<WeeklyRhythm audit={audit} workOnly={workOnly} /></View></View>;
}

function ActivityTrend({ audit, workOnly, scopeLabel, flaggedDays }: { audit: DigitalAudit; workOnly: boolean; scopeLabel: string; flaggedDays: string[] }) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [chartWidth, setChartWidth] = useState(720);
  const selected = Math.max(0, audit.days.findIndex((day) => day.dayId === selectedId));
  const selectedIndex = selectedId == null ? audit.days.length - 1 : selected;
  const points = audit.days.map((day) => ({ ...day, value: workOnly ? day.purposes.find((item) => item.purpose === 'work')?.durationSeconds ?? 0 : day.totalSeconds }));
  const maximum = Math.max(3600, Math.ceil(Math.max(...points.map((point) => point.value), 0) / 3600) * 3600);
  const x = (index: number) => 40 + index / Math.max(1, points.length - 1) * (chartWidth - 64);
  const y = (seconds: number) => 178 - seconds / maximum * 138;
  const path = (handsOn = false) => {
    let connected = false;
    return points.map((point, index) => {
      // No line through missing days, or through unmeasured interaction data.
      const known = point.interactiveSeconds + point.passiveSeconds;
      if (!point.observed || handsOn && (workOnly || known / Math.max(point.totalSeconds, 1) < 0.8)) { connected = false; return ''; }
      const command = connected ? 'L' : 'M'; connected = true;
      return `${command}${x(index).toFixed(2)},${y(handsOn ? point.interactiveSeconds : point.value).toFixed(2)}`;
    }).join(' ');
  };
  const chosen = points[selectedIndex];
  const description = `${scopeLabel}. ${audit.observedDayCount} days containing records, not complete-day coverage. Selected ${chosen?.dayId}: ${chosen?.observed ? format(chosen.value) : 'no evidence'}.`;
  return <View style={styles.card}>
    <View style={styles.heading}><View style={{ flex: 1 }}><Text style={styles.kicker}>RECORDED EVIDENCE · {scopeLabel}</Text><Text style={styles.title}>{workOnly ? 'Classified work time by day' : 'Computer activity by day'}</Text></View><Text style={styles.pill}>{audit.observedDayCount}/{audit.expectedDayCount} days with records</Text></View>
    <Text style={styles.detail}>Green: recorded foreground activity{workOnly ? ' classified as work' : '. Orange: activity with recent keyboard/mouse input, when measured'}. Neither measures attention or productivity.</Text>
    <View accessible accessibilityRole="image" accessibilityLabel={description} onLayout={(event) => setChartWidth(Math.max(260, event.nativeEvent.layout.width))}>
      <Svg width="100%" height={220} viewBox={`0 0 ${chartWidth} 220`}>
        {[0, 0.5, 1].map((fraction) => <ViewlessGrid key={fraction} value={fraction * maximum} y={y(fraction * maximum)} right={chartWidth - 24} />)}
        {points.filter((point) => !point.observed).map((point) => { const index = points.indexOf(point); return <Rect key={point.dayId} x={x(index) - 2} y={175} width={4} height={4} fill="#C8C4BB" />; })}
        <Path d={path()} stroke={colours.moss} strokeWidth={3} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        {!workOnly && <Path d={path(true)} stroke={colours.coral} strokeWidth={2} strokeDasharray="5 4" fill="none" />}
        {points.filter((p) => flaggedDays.includes(p.dayId)).map((p) => <Circle key={p.dayId} cx={x(points.indexOf(p))} cy={y(p.value)} r={6} fill={colours.surface} stroke={colours.coral} strokeWidth={2} />)}
        {chosen?.observed && <><Line x1={x(selectedIndex)} x2={x(selectedIndex)} y1={28} y2={182} stroke="#B9C8C0" strokeDasharray="3 4" /><Circle cx={x(selectedIndex)} cy={y(chosen.value)} r={5} fill={colours.moss} stroke={colours.surface} strokeWidth={2} /></>}
        {points.map((point, index) => index % Math.max(1, Math.ceil(points.length / (chartWidth < 400 ? 3 : 6))) === 0 || index === points.length - 1 ? <SvgText key={point.dayId} x={x(index)} y={206} fontSize={11} fill={colours.inkSoft} textAnchor="middle">{point.dayId.slice(5).replace('-', '/')}</SvgText> : null)}
      </Svg>
    </View>
    <View style={styles.selection}>
      <Pressable accessibilityRole="button" accessibilityLabel="Previous day" disabled={selectedIndex === 0} onPress={() => setSelectedId(points[selectedIndex - 1].dayId)} style={[styles.arrow, selectedIndex === 0 && styles.disabled]}><Text style={styles.arrowText}>‹</Text></Pressable>
      <View style={styles.selectionCopy}><Text style={styles.selectionTitle}>{chosen?.dayId === localToday() ? 'Today · incomplete day' : chosen?.dayId}{chosen && flaggedDays.includes(chosen.dayId) ? ' · recording needs review' : ''}</Text><Text style={styles.detail}>{chosen?.observed ? `${format(chosen.value)} ${workOnly ? 'classified work' : 'recorded device-time'}${!workOnly && chosen.interactiveSeconds + chosen.passiveSeconds >= chosen.totalSeconds * 0.8 ? ` · ${format(chosen.interactiveSeconds)} with recent input` : ''}` : 'No recorded evidence on these computers — other activity unknown'}</Text></View>
      <Pressable accessibilityRole="button" accessibilityLabel="Next day" disabled={selectedIndex >= points.length - 1} onPress={() => setSelectedId(points[selectedIndex + 1].dayId)} style={[styles.arrow, selectedIndex >= points.length - 1 && styles.disabled]}><Text style={styles.arrowText}>›</Text></Pressable>
    </View>
    <View style={styles.legend}><Text style={[styles.legendText, { color: colours.moss }]}>━ Foreground time</Text>{!workOnly && <Text style={[styles.legendText, { color: colours.coral }]}>┄ Recent input, when measured</Text>}{flaggedDays.length > 0 && <Text style={[styles.legendText, { color: colours.coral }]}>○ Recording needs review</Text>}</View>
    <Text style={styles.note}>Missing days break the line. Device-time can overlap across devices; it is not elapsed life-time or a productivity score.</Text>
  </View>;
}

function ViewlessGrid({ value, y, right }: { value: number; y: number; right: number }) {
  return <><Line x1={40} x2={right} y1={y} y2={y} stroke="#E8E6DF" /><SvgText x={29} y={y + 4} textAnchor="end" fill={colours.inkSoft} fontSize={11}>{(value / 3600).toLocaleString(undefined, { maximumFractionDigits: 1 })}h</SvgText></>;
}

function ActivityRose({ audit }: { audit: DigitalAudit }) {
  const [selected, setSelected] = useState<DigitalActivityCategory | null>(null);
  const categories = audit.categories;
  const max = Math.max(1, ...categories.map((item) => item.durationSeconds));
  const chosen = categories.find((item) => item.category === selected) ?? categories.filter((item) => item.durationSeconds > 0).sort((a, b) => b.durationSeconds - a.durationSeconds)[0];
  const polar = (angle: number, distance: number) => [150 + Math.cos(angle) * distance, 132 + Math.sin(angle) * distance];
  const petal = (index: number, seconds: number) => {
    const angle = index * Math.PI * 2 / categories.length - Math.PI / 2;
    const half = Math.PI / categories.length * 0.8;
    // Area (radius squared), not radius, is proportional to recorded time.
    const r = Math.sqrt(37 ** 2 + (106 ** 2 - 37 ** 2) * seconds / max);
    const a = polar(angle - half, r), b = polar(angle + half, r);
    return `M150,132 L${a[0]},${a[1]} A${r},${r} 0 0 1 ${b[0]},${b[1]} Z`;
  };
  return <View style={[styles.card, styles.half]}>
    <Text style={styles.kicker}>THE SHAPE OF YOUR DIGITAL LIFE</Text><Text style={styles.title}>Activity petals</Text>
    <View accessible accessibilityRole="image" accessibilityLabel={`Recorded category time. ${categories.map((item) => `${label(item.category)} ${format(item.durationSeconds)}`).join(', ')}`}>
      <Svg width="100%" height={245} viewBox="0 0 300 270">
        {[35, 70, 106].map((r) => <Circle key={r} cx={150} cy={132} r={r} fill="none" stroke="#E4E5DE" />)}
        {categories.map((item, index) => item.durationSeconds > 0 ? <Path key={item.category} d={petal(index, item.durationSeconds)} fill={palette[item.category]} fillOpacity={!selected || chosen?.category === item.category ? 0.85 : 0.25} stroke={colours.surface} strokeWidth={2} /> : null)}
        <Circle cx={150} cy={132} r={37} fill={colours.surface} />
        <SvgText x={150} y={130} textAnchor="middle" fill={colours.ink} fontWeight="700" fontSize={15}>{audit.totalSeconds ? format(audit.totalSeconds) : '—'}</SvgText>
        <SvgText x={150} y={146} textAnchor="middle" fill={colours.inkSoft} fontSize={10}>recorded</SvgText>
      </Svg>
    </View>
    <View style={styles.categoryLegend}>{categories.map((item) => <Pressable key={item.category} accessibilityRole="button" accessibilityState={{ selected: item.category === chosen?.category }} accessibilityLabel={`${label(item.category)}, ${format(item.durationSeconds)}`} onPress={() => setSelected(item.category)} style={styles.category}><View style={[styles.dot, { backgroundColor: palette[item.category] }]} /><Text style={[styles.legendText, item.category === chosen?.category && styles.bold]}>{label(item.category)}</Text></Pressable>)}</View>
    <Text style={styles.selectionTitle}>{chosen ? `${label(chosen.category)} · ${format(chosen.durationSeconds)}` : 'Waiting for recorded activity'}</Text>
    <Text style={styles.note}>Petal area represents time, not achievement or personality. Colours identify activity types.</Text>
  </View>;
}

function WeeklyRhythm({ audit, workOnly }: { audit: DigitalAudit; workOnly: boolean }) {
  const [selected, setSelected] = useState<{ weekday: number; hour: number } | null>(null);
  const weekdays = [1, 2, 3, 4, 5, 6, 0];
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const cells = weekdays.flatMap((weekday) => Array.from({ length: 12 }, (_, column) => {
    const hour = column * 2;
    const matches = audit.dayHours.filter((item) => item.weekday === weekday && item.hour >= hour && item.hour < hour + 2);
    const observedDays = audit.days.filter((day) => day.observed && new Date(`${day.dayId}T12:00:00`).getDay() === weekday).length;
    const seconds = matches.reduce((sum, item) => sum + (workOnly ? item.workSeconds : item.totalSeconds), 0);
    return { weekday, hour, observedDays, seconds: observedDays ? seconds / observedDays : null };
  }));
  const maximum = Math.max(1, ...cells.map((cell) => cell.seconds ?? 0));
  const chosen = cells.find((cell) => cell.weekday === selected?.weekday && cell.hour === selected?.hour);
  return <View style={[styles.card, styles.half]}>
    <Text style={styles.kicker}>WHEN ACTIVITY SHOWS UP</Text><Text style={styles.title}>Weekly rhythm</Text>
    <Text style={styles.detail}>Average recorded time per observed day · local time</Text>
    <View style={styles.heatmap}>
      {weekdays.map((weekday) => <View key={weekday} style={styles.heatRow}><Text style={styles.weekday}>{names[weekday]}</Text>{cells.filter((cell) => cell.weekday === weekday).map((cell) => <Pressable key={cell.hour} accessibilityRole="button" accessibilityLabel={`${names[weekday]}, ${cell.hour}:00 to ${cell.hour + 2}:00, ${cell.seconds == null ? 'no recorded days' : format(cell.seconds) + ' average recorded time'}`} onPress={() => setSelected({ weekday, hour: cell.hour })} style={[styles.heatCell, { backgroundColor: cell.seconds == null ? '#E5E1D8' : `rgba(42, 111, 91, ${0.08 + (cell.seconds / maximum) * 0.86})` }, selected?.weekday === weekday && selected.hour === cell.hour && styles.heatSelected]} />)}</View>)}
      <View style={styles.heatRow}><Text style={styles.weekday} />{Array.from({ length: 12 }, (_, i) => <Text key={i} style={styles.hour}>{i % 3 === 0 ? String(i * 2).padStart(2, '0') : ''}</Text>)}</View>
    </View>
    <Text style={styles.selectionTitle}>{chosen ? `${names[chosen.weekday]} ${String(chosen.hour).padStart(2, '0')}:00–${String(chosen.hour + 2).padStart(2, '0')}:00` : 'Select a window to inspect'}</Text>
    <Text style={styles.detail}>{chosen ? chosen.seconds == null ? 'No observed days for this weekday.' : `${format(chosen.seconds)} average · ${chosen.observedDays} recorded day${chosen.observedDays === 1 ? '' : 's'}` : 'Darker cells indicate more recorded activity.'}</Text>
    <Text style={styles.note}>Pale cells within recorded days mean no activity was captured in that window, not proven inactivity. Grey rows mean no recorded days.</Text>
  </View>;
}

function localToday() { const date = new Date(); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; }

const styles = StyleSheet.create({
  stack: { gap: 14, marginTop: 20 }, grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  card: { padding: 20, backgroundColor: colours.surface, borderColor: colours.line, borderWidth: 1, borderRadius: radius.large, minWidth: 0 },
  half: { flexBasis: 300, flexGrow: 1, flexShrink: 1 }, heading: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  kicker: { color: colours.moss, fontSize: 9, fontWeight: '700', letterSpacing: 1.2 }, title: { color: colours.ink, fontSize: 20, fontWeight: '700', marginTop: 6, marginBottom: 9 },
  pill: { color: colours.moss, backgroundColor: '#E5EEE8', padding: 8, borderRadius: 20, fontSize: 11, fontWeight: '600' },
  selection: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 11, borderTopColor: colours.line, borderTopWidth: 1 }, selectionCopy: { flex: 1 },
  selectionTitle: { color: colours.ink, fontSize: 12, fontWeight: '700', marginTop: 7 }, detail: { color: colours.inkSoft, fontSize: 11, lineHeight: 17, marginTop: 3 },
  arrow: { minWidth: 44, minHeight: 44, borderRadius: 12, backgroundColor: '#ECEFE7', alignItems: 'center', justifyContent: 'center' }, arrowText: { color: colours.moss, fontSize: 23 }, disabled: { opacity: 0.35 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 }, legendText: { color: colours.inkSoft, fontSize: 11 }, bold: { color: colours.ink, fontWeight: '700' },
  note: { color: colours.inkSoft, fontSize: 10, lineHeight: 16, marginTop: 12 }, categoryLegend: { flexDirection: 'row', flexWrap: 'wrap', gap: 3 },
  category: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 36, paddingHorizontal: 6 }, dot: { width: 7, height: 7, borderRadius: 4 },
  heatmap: { marginTop: 24, marginBottom: 30, gap: 5 }, heatRow: { flexDirection: 'row', alignItems: 'center', gap: 3 }, weekday: { width: 28, fontSize: 9, fontWeight: '600', color: colours.inkSoft },
  heatCell: { flex: 1, aspectRatio: 1, maxHeight: 26, borderRadius: 3, borderWidth: 1, borderColor: 'transparent' }, heatSelected: { borderColor: colours.ink, borderWidth: 2 }, hour: { flex: 1, textAlign: 'center', color: colours.inkSoft, fontSize: 9 },
});
