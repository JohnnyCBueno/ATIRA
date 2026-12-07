import { describe, expect, it } from 'vitest';
import { DeviceRecord, RawObservation } from '../data/contracts';
import { normalizeDigitalSessions, splitDigitalSessionByDay } from '../reconstruction/digitalSessionNormalizer';
import { buildBehaviorPatterns } from './behaviorPatterns';
import { findDeviceContextPatterns, measureCrossDeviceTime } from './deviceContextPatterns';

const now = new Date('2026-10-01T12:00:00');
const device: DeviceRecord = { id: 'work-pc', deviceClass: 'computer', platform: 'windows', label: 'Work laptop', role: 'work', createdAt: now.toISOString(), updatedAt: now.toISOString() };
const days = [7, 9, 11, 14, 16, 18, 25, 28, 30];
function trace({ late = true, leisure = true, start = 9, finish = 16 } = {}): RawObservation[] {
  const record = (day: number, hour: number, application: string, key: string): RawObservation => {
    const start = new Date(2026, 8, day, hour); const end = new Date(+start + 3600000).toISOString();
    return { id: `${key}-${day}`, deviceId: device.id, source: 'desktop', kind: key === 'leisure' ? 'browser_foreground' : 'desktop_foreground', startedAt: start.toISOString(), endedAt: end, capturedAt: end, quality: 1, payload: { application: key === 'leisure' ? 'chrome' : application, ...(key === 'leisure' ? { domain: 'netflix.com', browser: 'chrome' } : {}), interactiveSeconds: 3600, activityState: 'active' } };
  };
  return days.flatMap((day, index) => [record(day, start, 'EXCEL', 'start'), record(day, finish - 1, 'WINWORD', 'finish'), ...(index >= 6 && late ? [record(day, finish + 1, 'EXCEL', 'late')] : []), ...(index >= 6 && leisure ? [record(day, start + 2, 'netflix', 'leisure')] : [])]);
}
function patterns(items = trace(), subject = device, at = now) { return findDeviceContextPatterns(normalizeDigitalSessions(items, [subject], []).flatMap(splitDigitalSessionByDay), subject, at); }
describe('device-context comparisons', () => {
  it('learns finishing hours, detects repeated spillover and retains complete source lineage', () => {
    const result = patterns().find((item) => item.id.includes('spillover'))!;
    expect(result.summary).toContain('16:00'); expect(result.comparison?.values).toEqual([0, 60]); expect(result.evidenceDays).toHaveLength(9);
    expect(new Set(result.observationIds).size).toBe(trace().length); expect(result.reasoning.join(' ')).toContain('not an observed fact');
  });
  it('uses personal hours instead of a universal five o’clock cutoff', () => { const items = trace({ start: 12, finish: 20 }); expect(patterns(items).find((item) => item.id.includes('spillover'))?.summary).toContain('20:00'); });
  it('matches each weekday’s own ending time instead of mistaking an uneven schedule for spillover', () => {
    const items = trace({ late: false, leisure: false }).map((item) => {
      if (!item.id.startsWith('finish-')) return item;
      const start = new Date(item.startedAt);
      if (start.getDay() === 3 || start.getDay() === 5) start.setHours(20);
      const end = new Date(+start + 3600000).toISOString();
      return { ...item, startedAt: start.toISOString(), endedAt: end, capturedAt: end };
    });
    expect(patterns(items)).toEqual([]);
  });
  it('only interprets daytime entertainment in the declared work-device context', () => {
    expect(patterns().some((item) => item.id.includes('entertainment'))).toBe(true);
    for (const role of ['personal', 'unknown', 'mixed'] as const) expect(patterns(trace(), { ...device, role }).some((item) => item.id.includes('entertainment'))).toBe(false);
  });
  it('does not pool computers, missing weekdays, today or stale cohorts', () => {
    const foreign = trace().map((item) => ({ ...item, deviceId: 'personal-pc' })); expect(patterns(foreign)).toEqual([]);
    expect(patterns(trace().filter((item) => !item.id.endsWith('-7')))).toEqual([]);
    expect(patterns(trace(), device, new Date('2026-09-30T23:00:00'))).toEqual([]);
    expect(patterns(trace(), device, new Date('2026-11-01T12:00:00'))).toEqual([]);
  });
  it('rejects overlapping evidence and single-day deviations', () => {
    const items = trace(); expect(patterns([...items, { ...items[0], id: 'overlap' }])).toEqual([]);
    const oneDay = trace().filter((item) => !item.id.startsWith('late-') && !item.id.startsWith('leisure-') || item.id.endsWith('-30')); expect(patterns(oneDay)).toEqual([]);
  });
  it('does not imply person-at-home, laziness or a location for either device', () => { const results = patterns(); expect(results.map((item) => item.title).join(' ')).not.toMatch(/lazy|slacking|at home/i); expect(results[0].alternatives.join(' ')).toContain('presence remain unknown'); });
  it('feeds the live discovery ledger rather than a disconnected demonstration', () => { const result = buildBehaviorPatterns(trace(), [device], [], [], now).filter((item) => item.family === 'device_context'); expect(result).toHaveLength(2); expect(result[0].engineVersion).toBe(6); });
});
describe('simultaneous device use', () => {
  const a = { deviceId: 'a', startedAt: '2026-10-01T09:00:00Z', endedAt: '2026-10-01T10:00:00Z' };
  const b = { deviceId: 'b', startedAt: '2026-10-01T09:30:00Z', endedAt: '2026-10-01T10:30:00Z' };
  it('separates summed device-time from elapsed observed time', () => { expect(measureCrossDeviceTime([a, b])).toEqual({ deviceSeconds: 7200, elapsedSeconds: 5400, overlappingSeconds: 1800 }); });
  it('does not count duplicate same-device intervals as cross-device overlap', () => { expect(measureCrossDeviceTime([a, a])).toEqual({ deviceSeconds: 3600, elapsedSeconds: 3600, overlappingSeconds: 0 }); });
});
