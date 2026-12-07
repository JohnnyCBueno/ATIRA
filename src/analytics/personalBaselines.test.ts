import { describe, expect, it } from 'vitest';
import { RawObservation } from '../data/contracts';
import { normalizeDigitalSessions, splitDigitalSessionByDay } from '../reconstruction/digitalSessionNormalizer';
import { buildBehaviorPatterns, withPatternFeedback, reviewBehaviorPattern } from './behaviorPatterns';
import { findPersonalEngagementChanges } from './personalBaselines';

const now = new Date('2026-10-01T12:00:00');
const dates = [7, 9, 11, 14, 16, 18, 25, 28, 30];
function observations(shares = [0.8, 0.8, 0.8, 0.8, 0.8, 0.8, 0.3, 0.3, 0.3]): RawObservation[] {
  return dates.map((day, index) => {
    const start = new Date(2026, 8, day, 9); const end = new Date(start.getTime() + 3600000).toISOString();
    return { id: `day-${day}`, deviceId: 'pc', source: 'desktop', kind: 'desktop_foreground', startedAt: start.toISOString(), endedAt: end, capturedAt: end, quality: 1,
      payload: { application: 'EXCEL', sampleCount: 720, interactiveSeconds: 3600 * shares[index], passiveSeconds: 3600 * (1 - shares[index]) } };
  });
}
function changes(items = observations(), at = now) {
  return findPersonalEngagementChanges(normalizeDigitalSessions(items, [], []).flatMap(splitDigitalSessionByDay), at);
}

describe('held-out personal baselines', () => {
  it('compares the last three eligible days against earlier matching weekdays with complete lineage', () => {
    expect(changes()[0]).toMatchObject({ direction: 'less', usualShare: 0.8, recentShare: 0.3, typicalVariation: 0,
      baselineDays: ['2026-09-07', '2026-09-09', '2026-09-11', '2026-09-14', '2026-09-16', '2026-09-18'], recentDays: ['2026-09-25', '2026-09-28', '2026-09-30'] });
    expect(changes()[0].observationIds).toHaveLength(9);
  });
  it('does not turn unknown engagement or missing dates into passivity', () => {
    const items = observations(); delete items[8].payload.interactiveSeconds; delete items[8].payload.passiveSeconds;
    expect(changes(items)).toEqual([]);
    expect(changes(observations().slice(1))).toEqual([]);
  });
  it('excludes today, future samples and stale recent cohorts', () => {
    expect(changes(observations(), new Date('2026-09-30T23:59:00'))).toEqual([]);
    expect(changes(observations(), new Date('2026-11-01T12:00:00'))).toEqual([]);
  });
  it('does not infer a trend from a single unusual day or small fluctuations', () => {
    expect(changes(observations([.8, .8, .8, .8, .8, .8, .8, .8, .1]))).toEqual([]);
    expect(changes(observations([.8, .8, .8, .8, .8, .8, .7, .7, .7]))).toEqual([]);
  });
  it('widens the change threshold for a variable historical baseline', () => {
    expect(changes(observations([.3, .3, .3, .9, .9, .9, .4, .4, .4]))).toEqual([]);
  });
  it('does not display cohort medians that reverse the matched weekday effect', () => {
    // Monday 0%, Wednesday 50%, Friday 90%; recent matched effects are
    // +20, +20, -80 points, but their raw medians point the other way.
    expect(changes(observations([0, .5, .9, 0, .5, .9, .1, .2, .7]))).toEqual([]);
  });
  it('requires weekday matches, not a weekend/weekday comparison', () => {
    const items = observations(); items[0].startedAt = new Date(2026, 8, 6, 9).toISOString(); items[0].endedAt = new Date(2026, 8, 6, 10).toISOString();
    expect(changes(items)).toEqual([]);
  });
  it('rejects overlapping samples and never pools devices', () => {
    const duplicate = { ...observations()[0], id: 'duplicate' };
    expect(changes([...observations(), duplicate])).toEqual([]);
    const items = observations(); items[0].deviceId = 'other'; expect(changes(items)).toEqual([]);
  });
  it('detects increases symmetrically without changing the metric to productivity', () => {
    expect(changes(observations([.3, .3, .3, .3, .3, .3, .8, .8, .8]))[0].direction).toBe('more');
  });
  it('flows through the live pattern ledger and preserves a rejected claim', () => {
    const records = buildBehaviorPatterns(observations(), [], [], [], now);
    const record = records.find((item) => item.family === 'personal_change')!;
    expect(record.comparison?.values).toEqual([80, 30]);
    expect(record.personalBaseline?.historicalDays).toHaveLength(6);
    expect(record).not.toHaveProperty('confidence');
    const rejected = withPatternFeedback(record, 'does_not_fit', now);
    const recomputed = buildBehaviorPatterns(observations(), [], [], [rejected], now).find((item) => item.id === record.id)!;
    expect(reviewBehaviorPattern(recomputed).status).toBe('challenged');
    expect(recomputed.revision).toBe(record.revision);
  });
});
