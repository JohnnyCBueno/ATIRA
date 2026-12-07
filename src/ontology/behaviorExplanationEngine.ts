import type { NormalizedDigitalSession } from '../reconstruction/digitalSessionNormalizer';
import { clipDigitalSession } from '../reconstruction/digitalSessionNormalizer';
import { DesktopCollectionAssessment, DesktopCollectionIndex, assessDesktopDayWindow, createDesktopCollectionIndex } from '../analytics/desktopCollectionCoverage';

export type ExplanationKind = 'expanded_work' | 'shifted_schedule' | 'displaced_work' | 'added_break' | 'coverage_or_tasks';
type Metric = 'work_minutes' | 'work_start_minutes' | 'daytime_work_minutes';
export interface ExplanationDay { day: string; items: NormalizedDigitalSession[]; start: number; end: number; collection?: DesktopCollectionAssessment }
export interface ExplanationTest {
  id: string;
  statement: string;
  result: 'supports' | 'contradicts' | 'unresolved';
  observationIds: string[];
}
export interface BehavioralExplanation {
  id: ExplanationKind;
  title: string;
  assertion: string;
  tests: ExplanationTest[];
  status: 'supported' | 'mixed' | 'untested' | 'challenged';
  nextCheck: string;
}
export interface ExplanationForecast {
  id: string;
  explanationId: ExplanationKind;
  deviceId: string;
  createdAt: string;
  expiresAt: string;
  classificationKey: string;
  metric: Metric;
  direction: 'higher' | 'lower' | 'similar';
  margin: number;
  condition: 'any_matching_weekday' | 'entertainment_in_window';
  coverageVersion?: 1;
  // Frozen BEFORE outcomes, per weekday. Not recomputed from the rolling cohort.
  baseline: { weekday: number; value: number; start: number; end: number; captureFrom?: number; captureTo?: number; uncertaintyMinutes?: number }[];
  baselineObservationIds: string[];
  statement: string;
  outcomes: { day: string; value: number; baselineValue: number; result: 'supports' | 'contradicts'; observationIds: string[] }[];
  skippedDays?: { day: string; reason: string; assessment: DesktopCollectionAssessment }[];
  status: 'pending' | 'supported' | 'weakened' | 'inconclusive';
  reason?: string;
}
export interface BehaviorExplanationAnalysis {
  ruleVersion: 'device-explanations-1';
  candidates: BehavioralExplanation[];
  forecasts: ExplanationForecast[];
  leadingId?: ExplanationKind;
  previousLeadingId?: ExplanationKind;
  changedMind?: string;
  limitations: string[];
  collection?: { historical: DesktopCollectionAssessment[]; recent: { day: string; assessment: DesktopCollectionAssessment; adequateHistoricalDays: number }[] };
}
export type ExplanationFeedback = Partial<Record<ExplanationKind, { answer: 'fits' | 'does_not_fit'; createdAt: string }>>;

/** Competing signatures, not causal or medical probabilities. The calling rule
 * supplies completed, non-overlapping, weekday-matched cohorts. Every test keeps
 * both comparison cohorts, including contradictions, in its source lineage. */
export function buildDeviceExplanations(kind: 'spillover' | 'entertainment', baseline: ExplanationDay[], recent: ExplanationDay[]): BehaviorExplanationAnalysis {
  const ids = [...new Set([...baseline, ...recent].flatMap((d) => [...d.items.flatMap((i) => i.observationIds), ...(d.collection?.observationIds ?? [])]))].sort();
  const delta = (metric: Metric) => recent.map((day) => {
    const matched = baseline.filter((b) => weekday(b.day) === weekday(day.day) && b.collection?.status === 'adequate' && (metric !== 'work_start_minutes' || verifiedWorkStart(b)));
    if (day.collection?.status !== 'adequate' || matched.length < 2 || metric === 'work_start_minutes' && !verifiedWorkStart(day)) return null;
    const start = median(matched.map((d) => d.start))!; const end = median(matched.map((d) => d.end))!;
    const before = median(matched.map((d) => measure(metric, d.items, d.day, start, end)));
    const beforeUpper = median(matched.map((d) => { const value = measure(metric, d.items, d.day, start, end); return value == null ? null : value + (metric === 'work_start_minutes' ? 0 : uncertaintyMinutes(d.collection!)); }));
    const after = measure(metric, day.items, day.day, start, end);
    return after == null || before == null || beforeUpper == null ? null : { lower: after - beforeUpper, upper: after + (metric === 'work_start_minutes' ? 0 : uncertaintyMinutes(day.collection!)) - before };
  });
  const totals = delta('work_minutes'); const starts = delta('work_start_minutes'); const daytime = delta('daytime_work_minutes');
  const passes = (v: { lower: number; upper: number } | null, predicate: (n: number) => boolean) => v != null && [v.lower, v.upper, ...(v.lower <= 0 && v.upper >= 0 ? [0] : [])].every(predicate);
  const test = (id: string, statement: string, values: ({ lower: number; upper: number } | null)[], supports: (n: number) => boolean, contradicts: (n: number) => boolean): ExplanationTest => ({
    id, statement: `${statement} (${values.filter((v) => passes(v, supports)).length} supporting, ${values.filter((v) => passes(v, contradicts)).length} opposing recent days; allowing for uncaptured time).`,
    result: values.filter((v) => passes(v, supports)).length >= 2 ? 'supports' : values.filter((v) => passes(v, contradicts)).length >= 2 ? 'contradicts' : 'unresolved',
    observationIds: ids,
  });
  const candidates: BehavioralExplanation[] = kind === 'spillover' ? [
    candidate('expanded_work', 'An expanded recorded work day', 'Late work is accompanied by more total recorded work, consistent with increased demand rather than just a later schedule.', [
      test('total-rise', 'Total recorded work rose by at least 30 minutes', totals, (v) => v >= 30, (v) => v <= 10),
      test('stable-start', 'Work did not simply start an hour later', starts, (v) => Math.abs(v) <= 30, (v) => v >= 60),
    ], 'Does total recorded work stay above your earlier matching weekdays?'),
    candidate('shifted_schedule', 'A later-shifted work schedule', 'Work appears to have moved later rather than expanded: a delayed start can explain the delayed finish.', [
      test('later-start', 'Work started at least an hour later', starts, (v) => v >= 60, (v) => Math.abs(v) <= 30),
      test('stable-total', 'Total recorded work stayed within 20 minutes of usual', totals, (v) => Math.abs(v) <= 20, (v) => Math.abs(v) >= 30),
    ], 'Does a later start repeat while total recorded work stays near usual?'),
  ] : [
    candidate('displaced_work', 'Entertainment alongside reduced recorded work', 'Entertainment increased while recorded work fell in the usual work window, making displacement an explanation worth testing.', [
      test('daytime-drop', 'Recorded work in the usual window fell by at least 30 minutes', daytime, (v) => v <= -30, (v) => v >= -10),
      test('total-drop', 'Total recorded work also fell by at least 30 minutes', totals, (v) => v <= -30, (v) => v >= -10),
    ], 'Do later entertainment days again have less recorded work in the usual window?'),
    candidate('added_break', 'Entertainment added without a work-time drop', 'Entertainment looks more like added leisure or a break than displaced recorded work: work time in the usual window stayed near its baseline.', [
      test('daytime-stable', 'Recorded work in the usual window stayed within 20 minutes of usual', daytime, (v) => Math.abs(v) <= 20, (v) => v <= -30),
      test('total-not-down', 'Total recorded work did not fall substantially', totals, (v) => v >= -20, (v) => v <= -30),
    ], 'Does recorded work remain near usual on later entertainment days?'),
  ];
  const collectionDays = recent.map((d) => ({ day: d.day, assessment: d.collection!, adequateHistoricalDays: baseline.filter((b) => weekday(b.day) === weekday(d.day) && b.collection?.status === 'adequate').length }));
  const unavailable = collectionDays.filter((d) => d.assessment?.status !== 'adequate' || d.adequateHistoricalDays < 2).length;
  candidates.push(candidate('coverage_or_tasks', 'Collection limits this comparison', 'Collection is incomplete or unverified within the comparison windows. The apparent change cannot yet be separated from a change in what ATIRA captured.', [{ id: 'collection-comparison', statement: `${unavailable} of three recent days lack adequate capture or two adequately captured earlier weekday controls.`, result: unavailable >= 2 ? 'supports' : unavailable === 0 ? 'contradicts' : 'unresolved', observationIds: ids }], 'Wait for adequately captured matching days. Different application tasks still need a separate test.'));
  return rankExplanationAnalysis({ ruleVersion: 'device-explanations-1', candidates, forecasts: [], collection: { historical: baseline.flatMap((d) => d.collection ? [d.collection] : []), recent: collectionDays.filter((d) => d.assessment) }, limitations: [
    'These tests concern observed application time on this device. They do not establish actual workload, neglected obligations or productivity.',
    'Collection is checked only inside the named comparison windows. Unrecorded activity is not zero activity; adequate capture is not proof of a complete day.',
    'Work labels are classification context; location, personal presence, sleep and health are not inferred from them.',
  ] });
}

function candidate(id: ExplanationKind, title: string, assertion: string, tests: ExplanationTest[], nextCheck: string): BehavioralExplanation {
  return { id, title, assertion, tests, status: 'untested', nextCheck };
}

/** Feedback never changes a sensor measurement or makes a probability 90%.
 * A rejected explanation stays rejected until the user explicitly undoes it. */
export function rankExplanationAnalysis(analysis: BehaviorExplanationAnalysis, feedback: ExplanationFeedback = {}): BehaviorExplanationAnalysis {
  const candidates = analysis.candidates.map((c): BehavioralExplanation => {
    const forecast = analysis.forecasts.find((f) => f.explanationId === c.id);
    const support = c.tests.filter((t) => t.result === 'supports').length;
    const opposing = c.tests.some((t) => t.result === 'contradicts') || forecast?.status === 'weakened';
    return { ...c, status: feedback[c.id]?.answer === 'does_not_fit' ? 'challenged' : !c.tests.length ? 'untested' : support === c.tests.length && !opposing ? 'supported' : support || opposing ? 'mixed' : 'untested' };
  });
  const leading = candidates.filter((c) => c.status === 'supported').sort((a, b) => {
    const score = (c: BehavioralExplanation) => Number(analysis.forecasts.some((f) => f.explanationId === c.id && f.status === 'supported'));
    return score(b) - score(a) || a.id.localeCompare(b.id);
  });
  // Don't manufacture a winning explanation if all candidates remain mixed.
  return { ...analysis, candidates, leadingId: leading[0]?.id };
}

export function createExplanationForecasts(analysis: BehaviorExplanationAnalysis, baseline: ExplanationDay[], deviceId: string, now: Date, classificationKey: string): ExplanationForecast[] {
  return analysis.candidates.filter((c) => c.id !== 'coverage_or_tasks').map((c) => {
    const metric: Metric = c.id === 'expanded_work' ? 'work_minutes' : c.id === 'shifted_schedule' ? 'work_start_minutes' : 'daytime_work_minutes';
    const direction = c.id === 'expanded_work' || c.id === 'shifted_schedule' ? 'higher' : c.id === 'displaced_work' ? 'lower' : 'similar';
    const margin = c.id === 'shifted_schedule' ? 60 : c.id === 'added_break' ? 20 : 30;
    const condition = c.id === 'displaced_work' || c.id === 'added_break' ? 'entertainment_in_window' : 'any_matching_weekday';
    return { id: `${deviceId}:${c.id}:${now.toISOString()}`, explanationId: c.id, deviceId, createdAt: now.toISOString(), expiresAt: new Date(+now + 14 * 86400000).toISOString(), classificationKey, metric, direction, margin, condition, coverageVersion: 1,
      baseline: [...new Set(baseline.map((d) => weekday(d.day)))].sort().flatMap((w) => {
        const days = baseline.filter((d) => weekday(d.day) === w && d.collection?.status === 'adequate' && (metric !== 'work_start_minutes' || verifiedWorkStart(d)));
        if (days.length < 2) return [];
        const start = median(days.map((d) => d.start))!; const end = median(days.map((d) => d.end))!;
        const value = median(days.map((d) => measure(metric, d.items, d.day, start, end)))!;
        const upper = median(days.map((d) => measure(metric, d.items, d.day, start, end)! + (metric === 'work_start_minutes' ? 0 : uncertaintyMinutes(d.collection!))))!;
        return [{ weekday: w, value, uncertaintyMinutes: upper - value, start, end, captureFrom: localMinutes(days[0].collection!.startedAt), captureTo: localMinutes(days[0].collection!.endedAt, days[0].day) }];
      }), baselineObservationIds: [...new Set(baseline.flatMap((d) => [...d.items.flatMap((i) => i.observationIds), ...(d.collection?.observationIds ?? [])]))].sort(),
      statement: `On the next three eligible matching weekdays${condition === 'entertainment_in_window' ? ' with 30+ minutes of entertainment in the usual work window' : ''}, ${metric === 'work_start_minutes' ? `the first recorded work should start at least ${margin} minutes later than usual` : `${metric === 'work_minutes' ? 'total recorded work' : 'recorded work in the usual window'} should be ${direction === 'similar' ? `within ${margin} minutes of` : `at least ${margin} minutes ${direction} than`} the frozen earlier weekday baseline`}.`, outcomes: [], status: 'pending' };
  });
}

/** Evaluate ONLY completed days that began after creation. Re-evaluate from
 * immutable sources so repeated refreshes cannot count the same day twice. */
export function evaluateExplanationForecasts(forecasts: ExplanationForecast[], sessions: NormalizedDigitalSession[], now: Date, classificationKey: string, collection: DesktopCollectionIndex = createDesktopCollectionIndex([])): ExplanationForecast[] {
  return forecasts.map((f) => {
    if (f.coverageVersion !== 1) return { ...f, status: 'inconclusive', reason: 'This forecast predates collection-aware comparison; its earlier outcomes cannot validate this rule.' };
    if (f.classificationKey !== classificationKey) return { ...f, status: 'inconclusive', reason: 'Application rules changed or device role changed; the frozen comparison is no longer equivalent.' };
    // Never resume a forecast after its measurement definition was invalidated.
    if (f.reason) return f;
    if (f.status === 'supported' || f.status === 'weakened') return f;
    const days = new Map<string, NormalizedDigitalSession[]>();
    for (const item of sessions.filter((s) => s.deviceId === f.deviceId && s.source === 'desktop')) {
      const d = dayId(item.startedAt); const end = new Date(`${d}T00:00:00`); end.setDate(end.getDate() + 1);
      if (Date.parse(`${d}T00:00:00`) <= Date.parse(f.createdAt) || +end > +now || +end > Date.parse(f.expiresAt)) continue;
      days.set(d, [...(days.get(d) ?? []), item]);
    }
    const skippedDays: NonNullable<ExplanationForecast['skippedDays']> = [];
    const outcomes: ExplanationForecast['outcomes'] = [...days].sort(([a], [b]) => a.localeCompare(b)).flatMap(([day, items]) => {
      const b = f.baseline.find((b) => b.weekday === weekday(day));
      const ordered = [...items].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
      if (!b || items.reduce((n, i) => n + i.durationSeconds, 0) < 3600 || ordered.some((i, index) => index > 0 && Date.parse(i.startedAt) < Date.parse(ordered[index - 1].endedAt))) return [];
      if (f.condition === 'entertainment_in_window') {
        const from = new Date(`${day}T00:00:00`); from.setMinutes(b.start); const to = new Date(`${day}T00:00:00`); to.setMinutes(b.end);
        const minutes = items.filter((i) => i.category === 'entertainment').reduce((n, i) => n + (clipDigitalSession(i, +from, +to)?.durationSeconds ?? 0) / 60, 0);
        if (minutes < 30) return [];
      }
      const assessment = assessDesktopDayWindow(collection, f.deviceId, day, b.captureFrom ?? b.start, b.captureTo ?? b.end);
      const outside = items.filter((i) => i.purpose === 'work').some((i) => Date.parse(i.startedAt) < Date.parse(assessment.startedAt) || Date.parse(i.endedAt) > Date.parse(assessment.endedAt));
      if (assessment.status !== 'adequate' || outside) {
        skippedDays.push({ day, reason: outside ? 'Recorded work extends outside the frozen comparison window.' : 'Collection in the frozen comparison window is incomplete or unverified.', assessment }); return [];
      }
      const value = measure(f.metric, items, day, b.start, b.end);
      if (value == null) return []; // no observed work start is not an infinitely late start
      if (f.metric === 'work_start_minutes' && assessment.firstUncertainAt && Date.parse(assessment.firstUncertainAt) < Date.parse(items.filter((i) => i.purpose === 'work').sort((a, b) => a.startedAt.localeCompare(b.startedAt))[0].startedAt)) {
        skippedDays.push({ day, reason: 'An earlier collection gap could conceal the first work session.', assessment }); return [];
      }
      const lower = value - b.value - (b.uncertaintyMinutes ?? 0);
      const upper = value + (f.metric === 'work_start_minutes' ? 0 : uncertaintyMinutes(assessment)) - b.value;
      const supports = f.direction === 'higher' ? lower >= f.margin : f.direction === 'lower' ? upper <= -f.margin : lower >= -f.margin && upper <= f.margin;
      const contradicts = f.direction === 'higher' ? upper < f.margin : f.direction === 'lower' ? lower > -f.margin : upper < -f.margin || lower > f.margin;
      if (!supports && !contradicts) { skippedDays.push({ day, reason: 'Uncaptured time is large enough to change the outcome of this test.', assessment }); return []; }
      return [{ day, value, baselineValue: b.value, result: supports ? 'supports' as const : 'contradicts' as const, observationIds: [...new Set([...items.flatMap((i) => i.observationIds), ...assessment.observationIds])].sort() }];
    }).slice(0, 3);
    const status = outcomes.length < 3 ? +now >= Date.parse(f.expiresAt) ? 'inconclusive' : 'pending' : outcomes.filter((o) => o.result === 'supports').length >= 2 ? 'supported' : 'weakened';
    return { ...f, outcomes, skippedDays: skippedDays.filter((d) => outcomes.length < 3 || d.day < outcomes[2].day), status };
  });
}

function measure(metric: Metric, items: NormalizedDigitalSession[], day: string, start: number, end: number): number | null {
  const work = items.filter((i) => i.purpose === 'work');
  if (metric === 'work_start_minutes') return work.length ? Math.min(...work.map((i) => (+new Date(i.startedAt) - +new Date(`${day}T00:00:00`)) / 60000)) : null;
  if (metric === 'work_minutes') return work.reduce((n, i) => n + i.durationSeconds / 60, 0);
  const from = new Date(`${day}T00:00:00`); from.setMinutes(start); const to = new Date(`${day}T00:00:00`); to.setMinutes(end);
  return work.reduce((n, i) => n + (clipDigitalSession(i, +from, +to)?.durationSeconds ?? 0) / 60, 0);
}
function dayId(at: string) { const d = new Date(at); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function weekday(day: string) { return new Date(`${day}T12:00:00`).getDay(); }
function median(values: (number | null)[]) { const sorted = values.filter((v): v is number => v != null && Number.isFinite(v)).sort((a, b) => a - b); const m = Math.floor(sorted.length / 2); return sorted.length ? sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2 : null; }
function localMinutes(at: string, day?: string) { const d = new Date(at); return day && dayId(at) !== day ? 1440 : d.getHours() * 60 + d.getMinutes(); }
function uncertaintyMinutes(a: DesktopCollectionAssessment) { return (a.unknownSeconds + a.unverifiedSeconds + a.missingSeconds) / 60; }
function verifiedWorkStart(day: ExplanationDay) {
  const start = day.items.filter((i) => i.purpose === 'work').sort((a, b) => a.startedAt.localeCompare(b.startedAt))[0]?.startedAt;
  return Boolean(start && day.collection && (!day.collection.firstUncertainAt || Date.parse(day.collection.firstUncertainAt) >= Date.parse(start)));
}

export function prepareExplanationCollection(baseline: ExplanationDay[], recent: ExplanationDay[], deviceId: string, index: DesktopCollectionIndex = createDesktopCollectionIndex([])) {
  const windows = new Map<number, { from: number; to: number }>();
  for (const w of new Set(recent.map((d) => weekday(d.day)))) {
    const days = [...baseline, ...recent].filter((d) => weekday(d.day) === w);
    const work = days.flatMap((d) => d.items.filter((i) => i.purpose === 'work').map((i) => ({ from: localMinutes(i.startedAt), to: localMinutes(i.endedAt, d.day) })));
    windows.set(w, { from: Math.min(...days.map((d) => d.start), ...work.map((i) => i.from)), to: Math.max(...days.map((d) => d.end), ...work.map((i) => i.to)) });
  }
  const annotate = (d: ExplanationDay): ExplanationDay => { const w = windows.get(weekday(d.day))!; return { ...d, collection: assessDesktopDayWindow(index, deviceId, d.day, w.from, w.to) }; };
  return { baseline: baseline.map(annotate), recent: recent.map(annotate) };
}
