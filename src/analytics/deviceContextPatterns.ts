import type { BehaviorPatternCandidate } from './behaviorPatterns';
import { DeviceRecord } from '../data/contracts';
import { NormalizedDigitalSession, clipDigitalSession } from '../reconstruction/digitalSessionNormalizer';
import { buildDeviceExplanations, prepareExplanationCollection } from '../ontology/behaviorExplanationEngine';
import type { DesktopCollectionIndex } from './desktopCollectionCoverage';

type Candidate = BehaviorPatternCandidate;

/** Device purpose is a declared prior; work/entertainment remain observed,
 * device-qualified classifications. No default 9–5 or inferred home presence. */
export function findDeviceContextPatterns(sessions: NormalizedDigitalSession[], device: DeviceRecord, now: Date, collection?: DesktopCollectionIndex): Candidate[] {
  const today = dayId(now); const grouped = new Map<string, NormalizedDigitalSession[]>();
  for (const item of sessions.filter((item) => item.deviceId === device.id && item.source === 'desktop')) {
    const day = dayId(new Date(item.startedAt));
    if (day >= today || new Date(`${day}T12:00:00`).getDay() % 6 === 0) continue;
    grouped.set(day, [...(grouped.get(day) ?? []), item]);
  }
  const days = [...grouped].filter(([, items]) => {
    const ordered = [...items].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    return items.reduce((sum, item) => sum + item.durationSeconds, 0) >= 3600 && !ordered.some((item, index) => index > 0 && Date.parse(item.startedAt) < Date.parse(ordered[index - 1].endedAt));
  }).sort(([a], [b]) => a.localeCompare(b));
  if (days.length < 9) return [];
  const recent = days.slice(-3);
  if (age(recent[0][0], today) > 14 || age(recent[2][0], today) > 7) return [];
  const historical = days.slice(0, -3).flatMap(([day, items]) => {
    const work = items.filter((item) => item.purpose === 'work');
    const start = Math.min(...work.map((item) => minutes(item.startedAt, day)));
    const end = Math.max(...work.map((item) => minutes(item.endedAt, day)));
    return work.reduce((sum, item) => sum + item.durationSeconds, 0) >= 3600 && end - start >= 180
      ? [{ day, items, start, end }] : [];
  });
  if (historical.length < 6 || age(historical[0].day, recent[2][0]) < 14) return [];
  const matched = recent.map(([day]) => historical.filter((other) => weekday(other.day) === weekday(day)));
  if (matched.some((items) => items.length < 2)) return [];
  // Use only matching weekday history, with equal recent-day weighting.
  const usualStart = median(matched.map((items) => median(items.map((item) => item.start))));
  const usualEnd = median(matched.map((items) => median(items.map((item) => item.end))));
  if (usualEnd - usualStart < 180 || usualEnd >= 23 * 60) return [];
  const baseline = historical.filter((item) => recent.some(([day]) => weekday(day) === weekday(item.day)));
  const allIds = [...baseline.flatMap((day) => day.items), ...recent.flatMap(([, items]) => items)].flatMap((item) => item.observationIds);
  const evidenceDays = [...baseline.map((day) => day.day), ...recent.map(([day]) => day)].sort();
  const results: Candidate[] = [];
  const window = (day: string) => {
    const earlier = historical.filter((item) => weekday(item.day) === weekday(day));
    return { start: median(earlier.map((item) => item.start)), end: median(earlier.map((item) => item.end)) };
  };
  const covered = prepareExplanationCollection(baseline, recent.map(([day, items]) => ({ day, items, ...window(day) })), device.id, collection);
  const compare = (metric: (items: NormalizedDigitalSession[], day: string) => number) => {
    const earlier = matched.map((items) => median(items.map((day) => metric(day.items, day.day))));
    const values = recent.map(([day, items]) => metric(items, day));
    const variation = median(matched.flatMap((items, index) => items.map((day) => Math.abs(metric(day.items, day.day) - earlier[index]))));
    return { before: median(earlier), after: median(values), repeated: values.filter((value, index) => value >= 30 && value - earlier[index] >= Math.max(20, 3 * variation)).length };
  };
  const late = compare((items, day) => inWindow(items.filter((item) => item.purpose === 'work'), window(day).end + 60, 24 * 60));
  if (late.repeated >= 2 && late.after >= 30 && late.after - late.before >= 20) results.push({
    id: `pattern:spillover:${device.id}`, family: 'device_context', deviceId: device.id, claimKey: `pattern:spillover:${device.id}`,
    title: 'Work is spilling beyond your usual finishing time.',
    summary: `On ${device.label}, work-classified applications continued at least an hour beyond your own weekday-matched finishing hours on ${late.repeated} of three recent recorded weekdays. Typical observed finish across these weekdays is ${clock(usualEnd)}; late work rose from ${Math.round(late.before)} to ${Math.round(late.after)} minutes.`,
    maturity: baseline.length >= 15 ? 'established' : 'emerging', sampleDays: evidenceDays.length, observationIds: allIds, evidenceDays,
    comparison: { labels: ['Earlier matching weekdays', 'Recent recorded weekdays'], values: [Math.round(late.before), Math.round(late.after)], unit: 'minutes' },
    explanationAnalysis: buildDeviceExplanations('spillover', covered.baseline, covered.recent),
    explanationBaseline: covered.baseline,
    reasoning: [`Usual finishing time is learned from ${baseline.length} earlier matching weekdays, not a declared calendar or a fixed 17:00 rule.`, 'Historical work days require an hour of classified work spread over at least three hours. Recent days need an hour of observed device use.', 'This is a repeated change in observed work timing; workload is an explanatory hypothesis, not an observed fact.'],
    alternatives: ['Deadlines or rising workload may explain the spillover; test whether longer work days continue.', 'A shifted schedule, daytime errands or different application tasks may explain it. Location and personal presence remain unknown.'],
  });
  if (device.role === 'work') {
    const leisure = compare((items, day) => inWindow(items.filter((item) => item.category === 'entertainment'), window(day).start, window(day).end));
    if (leisure.repeated >= 2 && leisure.after >= 30 && leisure.after - leisure.before >= 20) results.push({
      id: `pattern:daytime-entertainment:${device.id}`, family: 'device_context', deviceId: device.id, claimKey: `pattern:daytime-entertainment:${device.id}:work`,
      title: 'Daytime entertainment on your work device has increased.',
      summary: `During your usual ${clock(usualStart)}–${clock(usualEnd)} work window, entertainment rose from a typical ${Math.round(leisure.before)} to ${Math.round(leisure.after)} minutes on recent recorded weekdays. This departure from your own baseline is worth examining.`,
      maturity: baseline.length >= 15 ? 'established' : 'emerging', sampleDays: evidenceDays.length, observationIds: allIds, evidenceDays,
      comparison: { labels: ['Earlier matching weekdays', 'Recent recorded weekdays'], values: [Math.round(leisure.before), Math.round(leisure.after)], unit: 'minutes' },
      explanationAnalysis: buildDeviceExplanations('entertainment', covered.baseline, covered.recent),
      explanationBaseline: covered.baseline,
      reasoning: ['You identified this device as primarily work; that declaration is context, not independent corroboration.', `Hours are learned from ${baseline.length} earlier matching weekdays. Entertainment must recur for at least 30 minutes on two recent recorded days.`, 'Application/domain classification does not establish whether work obligations were neglected.'],
      alternatives: ['Longer breaks, training content or a change in duties could explain it.', 'Avoidance or distraction is a candidate explanation if this repeatedly displaces observed work; it is not a personality verdict.'],
    });
  }
  return results;
}

/** Union time keeps simultaneous computer use separate from summed device-time. */
export function measureCrossDeviceTime(sessions: Pick<NormalizedDigitalSession, 'deviceId' | 'startedAt' | 'endedAt'>[]) {
  const union = (items: typeof sessions) => {
  const intervals = items.map((item) => [Date.parse(item.startedAt), Date.parse(item.endedAt)]).filter(([a, b]) => Number.isFinite(a) && Number.isFinite(b) && b > a).sort((a, b) => a[0] - b[0]);
  let end = -Infinity; let elapsedSeconds = 0;
  for (const [start, finish] of intervals) { elapsedSeconds += Math.max(0, finish - Math.max(start, end)) / 1000; end = Math.max(end, finish); }
  return elapsedSeconds;
  };
  const elapsedSeconds = union(sessions);
  const deviceSeconds = [...new Set(sessions.map((item) => item.deviceId))].reduce((sum, id) => sum + union(sessions.filter((item) => item.deviceId === id)), 0);
  return { deviceSeconds, elapsedSeconds, overlappingSeconds: Math.max(0, deviceSeconds - elapsedSeconds) };
}
function inWindow(items: NormalizedDigitalSession[], from: number, to: number) { return items.reduce((sum, item) => { const start = new Date(item.startedAt); start.setHours(0, from, 0, 0); const end = new Date(item.startedAt); end.setHours(0, to, 0, 0); return sum + (clipDigitalSession(item, start.getTime(), end.getTime())?.durationSeconds ?? 0) / 60; }, 0); }
function minutes(timestamp: string, day: string) { const date = new Date(timestamp); return dayId(date) !== day ? 1440 : date.getHours() * 60 + date.getMinutes(); }
function dayId(date: Date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; }
function weekday(day: string) { return new Date(`${day}T12:00:00`).getDay(); }
function age(from: string, to: string) { return (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000; }
function median(values: number[]) { const sorted = [...values].sort((a, b) => a - b); const m = Math.floor(sorted.length / 2); return sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2; }
function clock(value: number) { const rounded = Math.round(value / 15) * 15; return `${String(Math.floor(rounded / 60)).padStart(2, '0')}:${String(rounded % 60).padStart(2, '0')}`; }
