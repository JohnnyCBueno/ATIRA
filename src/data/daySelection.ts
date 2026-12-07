import type { DayRecord } from '../domain/types';

/** A display placeholder, never evidence of inactivity or a repository write. */
export function emptyDayRecord(date: Date, relativeLabel = 'Today'): DayRecord {
  return {
    id: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`,
    weekday: date.toLocaleDateString([], { weekday: 'short' }),
    dayNumber: String(date.getDate()), month: date.toLocaleDateString([], { month: 'long' }),
    relativeLabel, coverage: 0, understood: '0m', work: '0m', movement: '—',
    learning: '0m', distance: '—', routePath: '', places: [], events: [], desktopUsages: [],
  };
}

export function selectTimelineDay(days: DayRecord[], selectedId: string, now: Date): DayRecord | null {
  const stored = days.find((day) => day.id === selectedId);
  if (stored) return stored;
  const today = emptyDayRecord(now);
  if (selectedId === today.id) return today;
  const date = new Date(`${selectedId}T12:00:00`);
  const placeholder = emptyDayRecord(date, 'No recorded activity');
  // Period drill-down can select a real source date that has no cached DayRecord.
  // Display that date rather than silently opening an unrelated historical day.
  if (Number.isFinite(+date) && placeholder.id === selectedId && selectedId < today.id) return placeholder;
  return days[days.length - 1] ?? null;
}

/** Today stays selectable even after switching to a recorded historical day. */
export function timelineDaysWithToday(days: DayRecord[], now: Date): DayRecord[] {
  const today = emptyDayRecord(now);
  return days.some((day) => day.id === today.id) ? days : [...days, today].sort((a, b) => a.id.localeCompare(b.id));
}
