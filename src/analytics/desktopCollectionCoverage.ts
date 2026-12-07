import type { RawObservation } from '../data/contracts';

export interface DesktopCollectionAssessment {
  deviceId: string;
  startedAt: string;
  endedAt: string;
  status: 'adequate' | 'partial' | 'unknown';
  expectedSeconds: number;
  activeSeconds: number;
  idleSeconds: number;
  lockedSeconds: number;
  unknownSeconds: number;
  unverifiedSeconds: number;
  missingSeconds: number;
  knownPercent: number;
  largestUncertainGapSeconds: number;
  firstUncertainAt?: string;
  observationIds: string[];
}
export interface DesktopCollectionIndex {
  assess(deviceId: string, startedAt: string, endedAt: string): DesktopCollectionAssessment;
}
type State = 'active' | 'idle' | 'locked' | 'unknown' | 'unverified';
interface Interval { id: string; start: number; end: number; state: State }

/** Primary sampler intervals only. Browser tabs, capture timestamps, heartbeat
 * freshness and the distance between first/last activity never fill a gap.
 * "Adequate" describes a named comparison window, NOT a whole day/person. */
export function createDesktopCollectionIndex(observations: RawObservation[], now = new Date()): DesktopCollectionIndex {
  const byDevice = new Map<string, Interval[]>(); const seen = new Set<string>();
  for (const item of observations) {
    if (item.source !== 'desktop' || item.kind !== 'desktop_foreground' || !item.deviceId || item.payload.mocked === true || item.payload.dataResidency === 'report_extension_only') continue;
    const start = Date.parse(item.startedAt); const end = Date.parse(item.endedAt ?? ''); const captured = Date.parse(item.capturedAt);
    if (![start, end, captured].every(Number.isFinite) || end <= start || end > +now || captured > +now || captured < end) continue;
    if (['unknown', 'hourly_aggregate', 'daily_aggregate'].includes(String(item.payload.temporalPrecision))) continue;
    const duration = (end - start) / 1000; const count = item.payload.sampleCount;
    const verified = item.payload.sampleContinuity === 'verified' && typeof count === 'number' && Number.isInteger(count) && count >= 2 && duration / count <= 30 && item.quality >= 0.5;
    const rawState = String(item.payload.activityState ?? 'unknown');
    const state: State = rawState === 'unknown' ? 'unknown' : verified && ['active', 'idle', 'locked'].includes(rawState) ? rawState as State : 'unverified';
    const key = `${item.deviceId}|${item.id}|${start}|${end}|${state}`;
    if (seen.has(key)) continue; seen.add(key);
    const intervals = byDevice.get(item.deviceId) ?? [];
    intervals.push({ id: item.id, start, end, state }); byDevice.set(item.deviceId, intervals);
  }
  return { assess(deviceId, startedAt, endedAt) {
    const from = Date.parse(startedAt); const to = Date.parse(endedAt);
    if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) throw new Error('Collection coverage needs a positive bounded interval.');
    const result: DesktopCollectionAssessment = { deviceId, startedAt, endedAt, status: 'unknown', expectedSeconds: (to - from) / 1000, activeSeconds: 0, idleSeconds: 0, lockedSeconds: 0, unknownSeconds: 0, unverifiedSeconds: 0, missingSeconds: 0, knownPercent: 0, largestUncertainGapSeconds: 0, observationIds: [] };
    const relevant = (byDevice.get(deviceId) ?? []).filter((i) => i.end > from && i.start < to);
    result.observationIds = [...new Set(relevant.map((i) => i.id))].sort();
    const events = new Map<number, Partial<Record<State, number>>>();
    const add = (time: number, state: State, count: number) => { const row = events.get(time) ?? {}; row[state] = (row[state] ?? 0) + count; events.set(time, row); };
    for (const i of relevant) { add(Math.max(from, i.start), i.state, 1); add(Math.min(to, i.end), i.state, -1); }
    const counts: Record<State, number> = { active: 0, idle: 0, locked: 0, unknown: 0, unverified: 0 };
    let last = from; let uncertainRun = 0;
    for (const time of [...new Set([...events.keys(), to])].sort((a, b) => a - b)) {
      const seconds = (time - last) / 1000;
      const knownStates = (['active', 'idle', 'locked'] as const).filter((s) => counts[s] > 0);
      const known = knownStates.length === 1 && counts.unknown === 0;
      if (known) { result[`${knownStates[0]}Seconds`] += seconds; uncertainRun = 0; }
      else {
        const key = counts.unknown > 0 || knownStates.length > 1 ? 'unknownSeconds' : counts.unverified > 0 ? 'unverifiedSeconds' : 'missingSeconds';
        result[key] += seconds; uncertainRun += seconds;
        if (seconds > 0 && !result.firstUncertainAt) result.firstUncertainAt = new Date(last).toISOString();
        result.largestUncertainGapSeconds = Math.max(result.largestUncertainGapSeconds, uncertainRun);
      }
      for (const [state, count] of Object.entries(events.get(time) ?? {})) counts[state as State] += count!;
      last = time;
    }
    const known = result.activeSeconds + result.idleSeconds + result.lockedSeconds;
    result.knownPercent = Math.round(known / result.expectedSeconds * 1000) / 10;
    result.status = known / result.expectedSeconds >= 0.9 && result.largestUncertainGapSeconds <= 300 ? 'adequate' : known > 0 ? 'partial' : 'unknown';
    return result;
  } };
}

export function assessDesktopDayWindow(index: DesktopCollectionIndex, deviceId: string, day: string, fromMinutes: number, toMinutes: number) {
  const start = new Date(`${day}T00:00:00`); start.setMinutes(fromMinutes);
  const end = new Date(`${day}T00:00:00`); end.setMinutes(toMinutes);
  return index.assess(deviceId, start.toISOString(), end.toISOString());
}
