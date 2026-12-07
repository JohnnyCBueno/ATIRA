import { describe, expect, it } from 'vitest';
import type { DeviceRecord, RawObservation } from '../data/contracts';
import type { DigitalActivityRule } from '../domain/types';
import { buildDayReadout, buildDayReadouts, localDayId } from './dayReadout';
import { buildPeriodReadout, periodDates } from './periodReadout';
const now = new Date(2026, 9, 11, 12);
const devices: DeviceRecord[] = ['pc', 'work'].map((id) => ({ id, label: id, deviceClass: 'computer', platform: 'windows', createdAt: '', updatedAt: '' }));
function record(id: string, day = 10, hour = 19, minutes = 60, deviceId = 'pc', app = 'ChatGPT', domain?: string): RawObservation {
  const start = new Date(2026, 9, day, hour), end = new Date(+start + minutes * 60000);
  return { id, deviceId, source: 'desktop', kind: domain ? 'browser_foreground' : 'desktop_foreground', quality: 1, startedAt: start.toISOString(), endedAt: end.toISOString(), capturedAt: end.toISOString(), payload: { application: app, activityState: 'active', sampleCount: minutes * 12, ...(domain ? { domain, browser: 'chrome' } : {}) } };
}
const read = (records: RawObservation[], scale: 'week' | 'month' = 'week', anchor = '2026-10-10', rules: DigitalActivityRule[] = [], device: string | null = null) => buildPeriodReadout(records, devices, rules, scale, anchor, now, device);
describe('consistent period evidence and explanations', () => {
  it('normalizes a period once with the same results as individual day readouts', () => {
    const records = [record('one', 9), record('two', 10), record('native', 8, 9, 60, 'pc', 'chrome'), record('site', 8, 9, 30, 'pc', 'chrome', 'chatgpt.com')];
    const ids = periodDates('week', '2026-10-10').map(localDayId);
    expect(buildDayReadouts(records, devices, [], ids, now)).toEqual(ids.map((id) => buildDayReadout(records, devices, [], id, now)));
    const r = read(records); expect(r.totalSeconds).toBe(10800); expect(r.categories.reduce((n, c) => n + c.seconds, 0)).toBe(r.totalSeconds);
    expect(r.slots.reduce((n, s) => n + s.seconds, 0)).toBe(r.totalSeconds);
  });
  it('excludes a flagged computer/date without silencing a valid second computer', () => {
    const records = [record('a'), record('overlap', 10, 19, 60, 'pc', 'winword'), record('good', 10, 19, 60, 'work')];
    const r = read(records); expect(r.totalSeconds).toBe(3600); expect(r.reviewDays).toBe(1); expect(r.reviewDeviceDays).toBe(1);
    expect(r.slots.at(-1)).toMatchObject({ seconds: 3600, rawSeconds: 10800, status: 'recorded', reviewCount: 1 });
    expect(r.devices.map((d) => d.deviceId)).toEqual(['work']); expect(records).toHaveLength(3);
  });
  it('keeps genuine cross-device overlap distinct from elapsed life time', () => {
    const r = read([record('a'), record('b', 10, 19, 60, 'work')]);
    expect(r.totalSeconds).toBe(7200); expect(r.elapsedSeconds).toBe(3600); expect(r.reviewDays).toBe(0);
    const pc = read([record('a'), record('b', 10, 19, 60, 'work')], 'week', '2026-10-10', [], 'pc');
    expect(pc.totalSeconds).toBe(3600); expect(pc.devices.map((d) => d.deviceId)).toEqual(['pc']);
  });
  it('uses named destinations rather than unattributed browser remainder for the semantic readout', () => {
    const r = read([record('native', 10, 8, 180, 'pc', 'chrome'), record('site', 10, 8, 30, 'pc', 'chrome', 'chatgpt.com')]);
    expect(r.totalSeconds).toBe(10800); expect(r.devices[0].body).toContain('Among identified apps and websites, ChatGPT');
    expect(r.devices[0].body).not.toContain('Google Chrome led');
    expect(r.devices[0].browser).toContain('17%');
  });
  it('holds unusually long days out of period interpretation and preserves review totals', () => {
    const r = read([record('bad', 9, 0, 17 * 60), record('good')]);
    expect(r.totalSeconds).toBe(3600); expect(r.slots.find((s) => s.id === '2026-10-09')).toMatchObject({ status: 'review', rawSeconds: 61200, seconds: 0 });
    expect(r.devices[0].body).toContain('1 recorded day');
  });
  it('counts sparse legacy records uniquely across dates, not other records on those dates', () => {
    const bad = record('legacy', 9, 23, 8 * 60); bad.payload.sampleCount = 1;
    const r = read([bad, record('valid', 10)]);
    expect(r.legacyExcluded).toBe(1); expect(r.reviewDays).toBe(2); expect(r.totalSeconds).toBe(3600);
  });
  it('separates unobserved elapsed dates from future dates in an incomplete month', () => {
    const r = read([record('one')], 'month', '2026-10-11');
    expect(r.elapsedDays).toBe(11); expect(r.recordedDays).toBe(1); expect(r.unknownDays).toBe(10);
    expect(r.slots.filter((s) => s.status === 'future')).toHaveLength(20); expect(r.canGoNext).toBe(false); expect(r.incomplete).toBe(true);
  });
  it('clips today but excludes it from recurring timing claims', () => {
    const ongoing = record('today', 11, 11, 120); ongoing.capturedAt = now.toISOString();
    const r = read([record('a', 9), record('b', 10), ongoing], 'week', '2026-10-11');
    expect(r.totalSeconds).toBe(10800); expect(r.devices[0].timing).toBeUndefined();
    expect(r.slots.at(-1)?.readout.incomplete).toBe(true);
  });
  it('explains period-specific evening concentration only with enough completed days', () => {
    const r = read([record('a', 7), record('b', 8), record('c', 9)]);
    expect(r.devices[0].timing).toContain('3 of 3 substantial completed days');
    expect(read([record('a', 9)]).devices[0].timing).toBeUndefined();
  });
  it('preserves explicit-purpose provenance and reversible per-computer exclusions', () => {
    const rules: DigitalActivityRule[] = [{ id: 'rule', deviceId: 'pc', applicationId: 'chatgpt', purpose: 'work', excluded: false, createdAt: '', updatedAt: '' }];
    expect(read([record('a')], 'week', '2026-10-10', rules).devices[0].purpose).toContain('1h work-purpose time uses your explicit rules');
    expect(read([record('a')], 'week', '2026-10-10', [{ ...rules[0], excluded: true }]).totalSeconds).toBe(0);
  });
  it('does not create zero-use or behavioural conclusions from idle, invalid, mocked or restricted evidence', () => {
    const records = [record('idle'), record('mock'), record('quality'), record('restricted')];
    records[0].payload.activityState = 'idle'; records[1].payload.mocked = true; records[2].quality = Infinity; records[3].payload.dataResidency = 'report_extension_only';
    const r = read(records); expect(r.recordedDays).toBe(0); expect(r.unknownDays).toBe(7); expect(r.devices).toEqual([]);
  });
  it('uses calendar arithmetic across months, leap years and year boundaries', () => {
    expect(periodDates('month', '2024-02-29')).toHaveLength(29);
    expect(periodDates('week', '2027-01-02').map(localDayId)).toEqual(['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    expect(read([], 'month', '2026-03-31').nextAnchor).toBe('2026-04-01');
    expect(() => periodDates('week', '2026-02-30')).toThrow('Invalid period anchor');
  });
  it('conserves actual elapsed time through the London daylight-saving fold', () => {
    const previous = process.env.TZ;
    try {
      process.env.TZ = 'Europe/London';
      const start = new Date(2026, 9, 25, 0), end = new Date(2026, 9, 25, 4);
      const seconds = (+end - +start) / 1000;
      const source = { ...record('fold'), startedAt: start.toISOString(), endedAt: end.toISOString(), capturedAt: end.toISOString(), payload: { application: 'ChatGPT', activityState: 'active', sampleCount: seconds / 5 } };
      const r = buildPeriodReadout([source], devices, [], 'week', '2026-10-25', new Date(2026, 9, 28, 12));
      expect(seconds).toBe(18000); expect(r.totalSeconds).toBe(seconds); expect(r.elapsedSeconds).toBe(seconds);
      expect(r.slots.at(-1)?.readout.devices[0].usage.hours.reduce((n, h) => n + h.totalSeconds, 0)).toBe(seconds);
    } finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; }
  });
  it('does not mutate personal observations or interpret outside the requested period', () => {
    const records = [record('a', 1), record('b', 10)], before = structuredClone(records);
    expect(read(records).devices[0].observationIds).toEqual(['b']); expect(records).toEqual(before);
  });
});
