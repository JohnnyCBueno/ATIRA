import { describe, expect, it } from 'vitest';
import { emptyDayRecord, selectTimelineDay, timelineDaysWithToday } from './daySelection';

const now = new Date(2026, 9, 11, 12);
const old = emptyDayRecord(new Date(2026, 9, 1, 12));

describe('honest day selection', () => {
  it('keeps an unrecorded today selectable after historical selection without persisting it', () => {
    const days = [old]; const visible = timelineDaysWithToday(days, now);
    expect(visible.map((day) => day.id)).toEqual(['2026-10-01', '2026-10-11']);
    expect(selectTimelineDay(days, old.id, now)).toBe(old);
    expect(selectTimelineDay(days, visible[1].id, now)?.id).toBe('2026-10-11');
    expect(days).toEqual([old]); expect(visible[0]).toBe(old);
    expect(timelineDaysWithToday(visible, now)).toBe(visible);
  });
  it('shows an empty today rather than silently substituting saved history', () => {
    const days = [old]; const before = structuredClone(days);
    expect(selectTimelineDay(days, '2026-10-11', now)).toMatchObject({ id: '2026-10-11', coverage: 0, events: [], desktopUsages: [] });
    expect(days).toEqual(before);
  });
  it('preserves recorded dates and returns their exact records', () => {
    expect(selectTimelineDay([old], old.id, now)).toBe(old);
    const today = emptyDayRecord(now);
    expect(selectTimelineDay([old, today], today.id, now)).toBe(today);
  });
  it('handles no records and a vanished historical selection without mutation', () => {
    expect(selectTimelineDay([], '2026-10-11', now)?.id).toBe('2026-10-11');
    expect(selectTimelineDay([], old.id, now)).toMatchObject({ id: old.id, events: [], desktopUsages: [] });
    expect(selectTimelineDay([old], '2026-10-04', now)).toMatchObject({ id: '2026-10-04', relativeLabel: 'No recorded activity', events: [], desktopUsages: [] });
    expect(selectTimelineDay([old], '2026-02-30', now)).toBe(old);
    expect(selectTimelineDay([], '2026-10-12', now)).toBeNull();
  });
  it('uses local calendar dates and creates no fabricated events, routes or usage', () => {
    expect(emptyDayRecord(new Date(2026, 9, 11, 0, 1))).toMatchObject({ id: '2026-10-11', events: [], places: [], routePath: '', desktopUsages: [], movement: '—' });
  });
});
