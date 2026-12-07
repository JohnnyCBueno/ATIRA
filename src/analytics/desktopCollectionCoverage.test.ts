import { describe, expect, it } from 'vitest';
import type { RawObservation } from '../data/contracts';
import { assessDesktopDayWindow, createDesktopCollectionIndex } from './desktopCollectionCoverage';

const origin = Date.parse('2026-10-01T09:00:00Z');
const now = new Date('2026-10-03T12:00:00Z');
const at = (minutes: number) => new Date(origin + minutes * 60000).toISOString();
function interval(from: number, to: number, state = 'active', id = `${from}-${to}-${state}`): RawObservation {
  return { id, deviceId: 'pc', source: 'desktop', kind: 'desktop_foreground', startedAt: at(from), endedAt: at(to), capturedAt: at(to), quality: 1,
    payload: { activityState: state, sampleContinuity: 'verified', sampleCount: (to - from) * 12 } };
}
const assess = (raw: RawObservation[], from = 0, to = 60) => createDesktopCollectionIndex(raw, now).assess('pc', at(from), at(to));

describe('primary desktop collection coverage', () => {
  it('separates observed active, idle and locked time without calling any of them work', () => {
    expect(assess([interval(0, 20), interval(20, 40, 'idle'), interval(40, 60, 'locked')])).toMatchObject({ status: 'adequate', knownPercent: 100, activeSeconds: 1200, idleSeconds: 1200, lockedSeconds: 1200, missingSeconds: 0 });
  });
  it('does not bridge restart, sleep or uncaptured intervals using late capture or gap metadata', () => {
    const first = interval(0, 10); first.capturedAt = at(60); first.payload.followingUnobservedSeconds = 2400;
    expect(assess([first, interval(50, 60)])).toMatchObject({ status: 'partial', missingSeconds: 2400, largestUncertainGapSeconds: 2400, firstUncertainAt: at(10) });
  });
  it('keeps explicit unknown sensor intervals unknown even when quality is zero', () => {
    const unknown = interval(20, 40, 'unknown'); unknown.quality = 0;
    expect(assess([interval(0, 20), unknown, interval(40, 60)])).toMatchObject({ unknownSeconds: 1200, missingSeconds: 0, knownPercent: 66.7 });
  });
  it('browser, calendar, another device, mocks and restricted aggregates cannot fill a sampler gap', () => {
    const base = interval(0, 60);
    const unsupported: RawObservation[] = [
      { ...base, id: 'browser', kind: 'browser_foreground' },
      { ...base, id: 'calendar', source: 'calendar', kind: 'calendar_interval' },
      { ...base, id: 'peer', deviceId: 'peer' },
      { ...base, id: 'mock', payload: { ...base.payload, mocked: true } },
      { ...base, id: 'restricted', payload: { ...base.payload, dataResidency: 'report_extension_only' } },
      ...['unknown', 'hourly_aggregate', 'daily_aggregate'].map((temporalPrecision) => ({ ...base, id: temporalPrecision, payload: { ...base.payload, temporalPrecision } })),
    ];
    expect(assess(unsupported)).toMatchObject({ status: 'unknown', missingSeconds: 3600, observationIds: [] });
  });
  it('does not assume legacy, low-quality, sparse or invalid sample continuity is verified', () => {
    const payloads: RawObservation['payload'][] = [{ activityState: 'active' }, { activityState: 'active', sampleContinuity: 'verified', sampleCount: 2 }, { activityState: 'active', sampleContinuity: 'verified', sampleCount: 1.5 }];
    for (const payload of payloads)
      expect(assess([{ ...interval(0, 60), payload }])).toMatchObject({ status: 'unknown', unverifiedSeconds: 3600, missingSeconds: 0 });
    expect(assess([{ ...interval(0, 60), quality: 0.1 }]).unverifiedSeconds).toBe(3600);
  });
  it('rejects invalid intervals, future evidence and captures preceding the interval end', () => {
    const base = interval(0, 60);
    const invalid = [{ ...base, endedAt: base.startedAt }, { ...base, startedAt: 'invalid' }, { ...base, capturedAt: at(30) }, { ...base, capturedAt: '2027-01-01T00:00:00Z' }, { ...base, endedAt: '2027-01-01T00:00:00Z' }];
    expect(assess(invalid).observationIds).toEqual([]);
  });
  it('uses interval union, clips boundaries and deduplicates lineage instead of adding overlapping durations', () => {
    const a = interval(-10, 40); const b = interval(30, 70);
    expect(assess([a, a, b])).toMatchObject({ expectedSeconds: 3600, activeSeconds: 3600, knownPercent: 100, observationIds: [a.id, b.id].sort() });
  });
  it('conflicting verified states and explicit unknown overlapping known states are uncertain', () => {
    expect(assess([interval(0, 60), interval(20, 40, 'idle')])).toMatchObject({ activeSeconds: 2400, unknownSeconds: 1200 });
    expect(assess([interval(0, 60), interval(20, 40, 'unknown')]).unknownSeconds).toBe(1200);
    const unverified = interval(20, 40, 'idle'); delete unverified.payload.sampleContinuity;
    expect(assess([interval(0, 60), unverified]).knownPercent).toBe(100);
  });
  it('requires both enough known time and a bounded continuous gap', () => {
    expect(assess([interval(0, 114)], 0, 120)).toMatchObject({ knownPercent: 95, largestUncertainGapSeconds: 360, status: 'partial' });
    expect(assess([interval(0, 54), interval(59, 60)])).toMatchObject({ status: 'adequate', largestUncertainGapSeconds: 300 });
    expect(assess([interval(0, 50), interval(55, 60)])).toMatchObject({ status: 'adequate' });
    expect(assess([interval(0, 49), interval(54, 59)])).toMatchObject({ knownPercent: 90, status: 'adequate' });
  });
  it('combines adjacent uncertain states into one gap and records the earliest uncertain point', () => {
    const unverified = interval(35, 40, 'idle'); delete unverified.payload.sampleContinuity;
    expect(assess([interval(0, 20), interval(25, 35, 'unknown'), unverified, interval(40, 60)])).toMatchObject({ missingSeconds: 300, unknownSeconds: 600, unverifiedSeconds: 300, largestUncertainGapSeconds: 1200, firstUncertainAt: at(20) });
  });
  it('uses elapsed bounded time across midnight and local day-window boundaries', () => {
    const raw = interval(0, 60); raw.startedAt = '2026-10-01T23:30:00Z'; raw.endedAt = raw.capturedAt = '2026-10-02T00:30:00Z';
    expect(createDesktopCollectionIndex([raw], now).assess('pc', raw.startedAt, raw.endedAt!)).toMatchObject({ expectedSeconds: 3600, knownPercent: 100 });
    const local = new Date('2026-10-01T00:00:00'); const end = new Date(local); end.setMinutes(1440);
    const assessment = assessDesktopDayWindow(createDesktopCollectionIndex([], now), 'pc', '2026-10-01', 0, 1440);
    expect(assessment.expectedSeconds).toBe((+end - +local) / 1000);
  });
  it('never mutates source history and rejects malformed queries', () => {
    const raw = [interval(0, 60)]; const before = JSON.stringify(raw); assess(raw);
    expect(JSON.stringify(raw)).toBe(before);
    expect(() => assess(raw, 60, 0)).toThrow(/positive bounded/);
    expect(() => createDesktopCollectionIndex(raw).assess('pc', 'invalid', at(60))).toThrow(/positive bounded/);
  });
  it('does not assume local daylight-saving days contain exactly 24 elapsed hours', () => {
    const previous = process.env.TZ;
    try {
      process.env.TZ = 'Europe/London';
      const assessment = assessDesktopDayWindow(createDesktopCollectionIndex([], new Date('2026-10-27T12:00:00Z')), 'pc', '2026-10-25', 0, 1440);
      expect(assessment.expectedSeconds).toBe(25 * 3600); expect(assessment.missingSeconds).toBe(25 * 3600);
    } finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; }
  });
});
