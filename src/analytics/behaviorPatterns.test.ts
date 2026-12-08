import { describe, expect, it } from 'vitest';
import { RawObservation } from '../data/contracts';
import { buildBehaviorPatterns, withPatternFeedback } from './behaviorPatterns';

const now = new Date('2026-09-30T23:59:59');
function activity(id: string, day: number, hour: number, seconds = 3600, application = 'EXCEL', share = 0.9, deviceId = 'pc'): RawObservation {
  const date = new Date(2026, 8, day, hour);
  const endedAt = new Date(date.getTime() + seconds * 1000).toISOString();
  return { id, deviceId, source: 'desktop', kind: 'desktop_foreground', startedAt: date.toISOString(), endedAt, capturedAt: endedAt, quality: 1,
    payload: { application, activityState: 'active', sampleCount: seconds / 5, interactiveSeconds: seconds * share, passiveSeconds: seconds * (1 - share) } };
}

describe('desktop-native explanatory patterns', () => {
  it('makes no assertion from one day or a calendar declaration', () => {
    const items = [activity('one', 20, 9), { ...activity('calendar', 21, 9), source: 'calendar' as const, kind: 'calendar_interval' as const }];
    expect(buildBehaviorPatterns(items, [], [], [], now)).toEqual([]);
  });

  it('finds a repeated work window with explicit lineage and no fabricated probability', () => {
    const items = Array.from({ length: 8 }, (_, i) => activity(`work-${i}`, 10 + i * 2, 9));
    const record = buildBehaviorPatterns(items, [], [], [], now).find((item) => item.family === 'work_window')!;
    expect(record).toMatchObject({ sampleDays: 8, maturity: 'emerging', revision: 1, engineVersion: 6 });
    expect(record.observationIds).toHaveLength(8);
    expect(record).not.toHaveProperty('confidence');
    expect(record.reasoning).toHaveLength(3);
    expect(record.alternatives.length).toBeGreaterThan(0);
  });

  it('finds a digital rhythm without work labels or manual input', () => {
    const items = Array.from({ length: 8 }, (_, i) => activity(`browser-${i}`, 10 + i * 2, 9, 3600, 'chrome'));
    const records = buildBehaviorPatterns(items, [], [], [], now);
    expect(records).toHaveLength(1);
    expect(records[0].family).toBe('digital_window');
    expect(records[0].title).toContain('digital activity');
    expect(records[0].summary).not.toContain('recorded work');
  });

  it('compares shorter/longer measured days without calling input productivity', () => {
    const items = Array.from({ length: 8 }, (_, i) => activity(`excel-${i}`, 4 + i * 3, 9, i < 4 ? 1800 : 5400, 'EXCEL', i < 4 ? 0.9 : 0.3));
    const record = buildBehaviorPatterns(items, [], [], [], now).find((item) => item.family === 'engagement_compression')!;
    expect(record.comparison?.values).toEqual([90, 30]);
    expect(record.title).toContain('hands-on momentum');
    expect(record.alternatives.join(' ')).toContain('output quality');
  });

  it('requires interaction evidence; unknown engagement is not passivity', () => {
    const items = Array.from({ length: 8 }, (_, i) => activity(`excel-${i}`, 4 + i * 3, 9, i < 4 ? 1800 : 5400));
    for (const item of items) { delete item.payload.interactiveSeconds; delete item.payload.passiveSeconds; }
    expect(buildBehaviorPatterns(items, [], [], [], now).some((item) => item.family === 'engagement_compression')).toBe(false);
  });

  it('uses same-weekday evening/morning comparisons, never unrecorded nights', () => {
    const items: RawObservation[] = [];
    for (let day = 1; day < 30; day++) {
      const late = day < 15;
      items.push(activity(`evening-${day}`, day, 22, 3600, late ? 'League of Legends' : 'chrome'));
      items.push(activity(`morning-${day}`, day + 1, 9, 3600, 'EXCEL', late ? 0.3 : 0.9));
    }
    const record = buildBehaviorPatterns(items, [], [], [], now).find((item) => item.family === 'evening_morning')!;
    expect(record.comparison?.values).toEqual([30, 90]);
    expect(record.reasoning.join(' ')).toContain('matched weekdays');
    const noEvenings = items.filter((item) => item.id.startsWith('morning'));
    expect(buildBehaviorPatterns(noEvenings, [], [], [], now).some((item) => item.family === 'evening_morning')).toBe(false);
  });

  it('does not join evening data on one device to a morning on another', () => {
    const items = Array.from({ length: 28 }, (_, i) => [activity(`evening-${i}`, i + 1, 22, 3600, i < 14 ? 'League of Legends' : 'chrome', 0.9, 'pc'), activity(`morning-${i}`, i + 2, 9, 3600, 'EXCEL', i < 14 ? 0.3 : 0.9, 'laptop')]).flat();
    expect(buildBehaviorPatterns(items, [], [], [], now).some((item) => item.family === 'evening_morning')).toBe(false);
  });

  it('keeps stable revisions and feedback, revises when underlying evidence changes', () => {
    const items = Array.from({ length: 8 }, (_, i) => activity(`work-${i}`, 10 + i * 2, 9));
    const first = buildBehaviorPatterns(items, [], [], [], now);
    first[0] = withPatternFeedback(first[0], 'does_not_fit', now);
    const unchanged = buildBehaviorPatterns(items, [], [], first, now);
    expect(unchanged).toEqual(first);
    const revised = buildBehaviorPatterns([...items, activity('new', 29, 9)], [], [], first, now);
    expect(revised[0].revision).toBe(2);
    expect(revised[0].feedback).toEqual(first[0].feedback);
  });

  it('invalidates patterns when a classification changes or evidence is removed', () => {
    const items = Array.from({ length: 8 }, (_, i) => activity(`work-${i}`, 10 + i * 2, 9));
    const rules = [{ id: 'personal', deviceId: 'pc', applicationId: 'excel', purpose: 'personal' as const, excluded: false, createdAt: now.toISOString(), updatedAt: now.toISOString() }];
    const reclassified = buildBehaviorPatterns(items, [], rules, [], now);
    expect(reclassified.some((item) => item.family === 'work_window')).toBe(false);
    expect(reclassified[0].family).toBe('digital_window');
    expect(buildBehaviorPatterns([], [], [], buildBehaviorPatterns(items, [], [], [], now), now)).toEqual([]);
  });

  it('remembers a correction across temporary loss of eligibility, without reviving it as a new claim', () => {
    const items = Array.from({ length: 8 }, (_, i) => activity(`work-${i}`, 10 + i * 2, 9));
    const previous = buildBehaviorPatterns(items, [], [], [], now).map((record) => withPatternFeedback(record, 'does_not_fit', now));
    const excluded = [{ id: 'exclude', deviceId: 'pc', applicationId: 'excel', purpose: 'work' as const, excluded: true, createdAt: now.toISOString(), updatedAt: now.toISOString() }];
    const dormant = buildBehaviorPatterns(items, [], excluded, previous, now);
    expect(dormant).toHaveLength(1);
    expect(dormant[0].dormant).toBe(true);
    expect(dormant[0].feedback).toEqual(previous[0].feedback);
    const restored = buildBehaviorPatterns(items, [], [], dormant, now);
    expect(restored[0].dormant).toBeUndefined();
    expect(restored[0].feedback).toEqual(previous[0].feedback);
    expect(restored[0].revision).toBe(previous[0].revision);
  });
});
