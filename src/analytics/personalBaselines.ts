import { NormalizedDigitalSession } from '../reconstruction/digitalSessionNormalizer';

export interface PersonalEngagementChange {
  applicationId: string;
  applicationName: string;
  direction: 'more' | 'less';
  usualShare: number;
  recentShare: number;
  baselineDays: string[];
  recentDays: string[];
  observationIds: string[];
  typicalVariation: number;
}

interface DayMeasure {
  day: string;
  weekday: number;
  share: number;
  items: NormalizedDigitalSession[];
}

/** A held-out comparison, not a population norm or a productivity score.
 * Compare an application against itself on the same device and weekdays.
 * Unknown engagement, incomplete calendar days and absent days are ineligible.
 */
export function findPersonalEngagementChanges(sessions: NormalizedDigitalSession[], now: Date): PersonalEngagementChange[] {
  if (new Set(sessions.map((item) => item.deviceId)).size > 1) return [];
  const today = dayId(now);
  const results: PersonalEngagementChange[] = [];
  for (const applicationId of [...new Set(sessions.map((item) => item.applicationId))].sort()) {
    const days = new Map<string, NormalizedDigitalSession[]>();
    for (const item of sessions.filter((item) => item.applicationId === applicationId)) {
      const day = dayId(new Date(item.startedAt));
      if (day >= today || Date.parse(item.endedAt) > now.getTime()) continue;
      days.set(day, [...(days.get(day) ?? []), item]);
    }
    const eligible: DayMeasure[] = [...days].flatMap(([day, items]) => {
      const total = items.reduce((sum, item) => sum + item.durationSeconds, 0);
      const input = items.reduce((sum, item) => sum + item.interactiveSeconds, 0);
      const known = input + items.reduce((sum, item) => sum + item.passiveSeconds, 0);
      // Reject overlapping source intervals rather than double-weight them.
      const ordered = [...items].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
      const overlap = ordered.some((item, index) => index > 0 && Date.parse(item.startedAt) < Date.parse(ordered[index - 1].endedAt));
      return total >= 1800 && known / total >= 0.8 && !overlap
        ? [{ day, weekday: new Date(`${day}T12:00:00`).getDay(), share: input / known, items }] : [];
    }).sort((a, b) => a.day.localeCompare(b.day));
    if (eligible.length < 9) continue;
    const recent = eligible.slice(-3);
    // Three recent measured days must actually be recent, not three dates from
    // months ago. A missing day is neither a zero nor evidence of a recovery.
    if (calendarAge(recent[0].day, today) > 14 || calendarAge(recent[2].day, today) > 7) continue;
    const history = eligible.slice(0, -3);
    const matched = recent.map((day) => ({ day, earlier: history.filter((item) => item.weekday === day.weekday) }));
    if (matched.some((pair) => pair.earlier.length < 2)) continue;
    const baseline = history.filter((day) => recent.some((item) => item.weekday === day.weekday));
    if (baseline.length < 6 || calendarAge(baseline[0].day, recent[2].day) < 21) continue;
    const usualShares = matched.map((pair) => median(pair.earlier.map((day) => day.share)));
    const deltas = matched.map((pair, index) => pair.day.share - usualShares[index]);
    const delta = median(deltas);
    // Robust variability within each weekday. A variable person gets a wider
    // gate; one odd day cannot move the median of the three held-out days.
    const variation = median(matched.flatMap((pair, index) => pair.earlier.map((day) => Math.abs(day.share - usualShares[index]))));
    const threshold = Math.max(0.15, 3 * variation);
    if (Math.abs(delta) + 1e-9 < threshold || deltas.filter((value) => Math.sign(value) === Math.sign(delta) && Math.abs(value) >= 0.10).length < 2) continue;
    const usualShare = median(usualShares);
    const recentShare = median(recent.map((day) => day.share));
    // The displayed cohort medians must agree with the paired weekday effect.
    // Otherwise a heterogeneous weekday mix could produce a misleading chart.
    if ((recentShare - usualShare) * delta <= 0 || Math.abs(recentShare - usualShare) + 1e-9 < 0.15) continue;
    results.push({ applicationId, applicationName: recent[2].items[0].applicationName,
      direction: delta > 0 ? 'more' : 'less', usualShare, recentShare,
      typicalVariation: variation, baselineDays: baseline.map((day) => day.day), recentDays: recent.map((day) => day.day),
      observationIds: [...new Set([...baseline, ...recent].flatMap((day) => day.items.flatMap((item) => item.observationIds)))].sort(),
    });
  }
  return results;
}

function median(values: number[]) { const sorted = [...values].sort((a, b) => a - b); const middle = Math.floor(sorted.length / 2); return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2; }
function dayId(date: Date) { return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`; }
// UTC calendar arithmetic avoids 23/25-hour DST days changing eligibility.
function calendarAge(from: string, to: string) { return (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000; }
