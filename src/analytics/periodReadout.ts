import type { DeviceRecord, RawObservation } from '../data/contracts';
import type { DigitalActivityCategory, DigitalActivityRule } from '../domain/types';
import { clipDigitalSession, isUnverifiedOvernightForeground } from '../reconstruction/digitalSessionNormalizer';
import { activityCategoryLabels, browserApplications, buildDayReadouts, DayDeviceReadout, DayReadout, DaySession, duration, localDayId, unionSeconds } from './dayReadout';

export type TimelinePeriod = 'week' | 'month';
export interface PeriodSlot {
  id: string; date: Date; readout: DayReadout; sessions: DaySession[];
  seconds: number; rawSeconds: number; reviewCount: number;
  status: 'recorded' | 'review' | 'unknown' | 'future';
}
export interface PeriodDeviceStory {
  deviceId: string; label: string; seconds: number; recordedDays: number;
  headline: string; body: string; timing?: string; browser?: string; purpose?: string;
  evidence: string; observationIds: string[];
}
export interface PeriodReadout {
  scale: TimelinePeriod; anchorId: string; startId: string; endId: string; label: string;
  slots: PeriodSlot[]; devices: PeriodDeviceStory[];
  totalSeconds: number; elapsedSeconds: number; recordedDays: number; elapsedDays: number;
  unknownDays: number; reviewDays: number; reviewDeviceDays: number; legacyExcluded: number;
  categories: { category: DigitalActivityCategory; seconds: number }[];
  incomplete: boolean; previousAnchor: string; nextAnchor: string; canGoNext: boolean;
}

export function periodDates(scale: TimelinePeriod, anchorId: string): Date[] {
  const anchor = new Date(`${anchorId}T12:00:00`);
  if (!Number.isFinite(+anchor) || localDayId(anchor) !== anchorId) throw new Error('Invalid period anchor.');
  const first = new Date(anchor);
  if (scale === 'week') first.setDate(first.getDate() - 6);
  else first.setDate(1);
  const count = scale === 'week' ? 7 : new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return Array.from({ length: count }, (_, n) => { const d = new Date(first); d.setDate(d.getDate() + n); return d; });
}

/** Period interpretations exclude only the affected computer/date. Review
 * totals remain inspectable through day drill-down; raw history is untouched. */
export function buildPeriodReadout(observations: RawObservation[], devices: DeviceRecord[], rules: DigitalActivityRule[], scale: TimelinePeriod, anchorId: string, now = new Date(), deviceId: string | null = null): PeriodReadout {
  const dates = periodDates(scale, anchorId), today = localDayId(now);
  const scoped = deviceId ? observations.filter((o) => (o.deviceId ?? `legacy-${o.source}-device`) === deviceId) : observations;
  const days = buildDayReadouts(scoped, devices, rules, dates.map(localDayId), now);
  const slots = dates.map((date, i): PeriodSlot => {
    const readout = days[i], sessions = readout.devices.filter((d) => !d.warning).flatMap((d) => d.sessions);
    const seconds = sum(sessions), reviewCount = readout.devices.filter((d) => d.warning).length + (readout.legacyExcluded > 0 ? 1 : 0);
    return { id: readout.dayId, date, readout, sessions, seconds, rawSeconds: readout.totalSeconds, reviewCount,
      status: readout.dayId > today ? 'future' : seconds > 0 ? 'recorded' : reviewCount ? 'review' : 'unknown' };
  });
  const groups = new Map<string, { slot: PeriodSlot; day: DayDeviceReadout }[]>();
  for (const slot of slots) for (const day of slot.readout.devices.filter((d) => !d.warning)) {
    const items = groups.get(day.deviceId) ?? []; items.push({ slot, day }); groups.set(day.deviceId, items);
  }
  const stories = [...groups].map(([id, entries]): PeriodDeviceStory => {
    const sessions = entries.flatMap((e) => e.day.sessions), seconds = sum(sessions);
    const categories = categoryTotals(sessions), top = categories[0];
    const apps = new Map<string, { name: string; seconds: number; dates: Set<string> }>();
    for (const { slot, day } of entries) for (const s of day.sessions) {
      const app = apps.get(s.applicationId) ?? { name: s.applicationName, seconds: 0, dates: new Set() };
      app.seconds += s.durationSeconds; app.dates.add(slot.id); apps.set(s.applicationId, app);
    }
    const hasWebsiteContext = [...apps.keys()].some((id) => id.startsWith('web:'));
    // Don't elevate unattributed browser-process remainder into a semantic
    // destination. Its duration still contributes to the browser/period facts.
    const strongest = [...apps].filter(([id]) => !hasWebsiteContext || !browserApplications.has(id)).map(([, app]) => app).sort((a, b) => b.seconds - a.seconds)[0];
    const dominant = top.seconds >= 1200 && top.seconds / seconds >= .55;
    const substantial = entries.filter((e) => !e.slot.readout.incomplete && e.day.totalSeconds >= 1800);
    const eveningDays = substantial.filter(({ slot, day }) => {
      const from = new Date(`${slot.id}T17:00:00`), to = new Date(from); to.setHours(24, 0, 0, 0);
      return day.sessions.reduce((n, s) => n + (clipDigitalSession(s, +from, +to)?.durationSeconds ?? 0), 0) / day.totalSeconds >= .65;
    }).length;
    const browserSeconds = entries.reduce((n, e) => n + e.day.browserSeconds, 0), attributed = entries.reduce((n, e) => n + e.day.attributedBrowserSeconds, 0);
    const work = entries.reduce((n, e) => n + e.day.workSeconds, 0), declared = entries.reduce((n, e) => n + e.day.declaredWorkSeconds, 0);
    const flagged = slots.filter((s) => s.readout.devices.some((d) => d.deviceId === id && d.warning)).length;
    return { deviceId: id, label: entries[0].day.label, seconds, recordedDays: entries.length,
      headline: dominant ? `${activityCategoryLabels[top.category]} led this computer’s captured use.` : 'This computer’s recorded use was mixed.',
      body: `${hasWebsiteContext ? 'Among identified apps and websites, ' : ''}${strongest.name} led with ${duration(strongest.seconds)} across ${strongest.dates.size} recorded ${strongest.dates.size === 1 ? 'day' : 'days'}. ${dominant ? `${Math.round(top.seconds / seconds * 100)}% of recorded time used ${activityCategoryLabels[top.category].toLowerCase()}.` : 'No tool category accounted for a clear majority.'}`,
      timing: substantial.length >= 3 && eveningDays >= Math.ceil(substantial.length * .7) ? `Use concentrated after 17:00 on ${eveningDays} of ${substantial.length} substantial completed days in this period.` : undefined,
      browser: browserSeconds >= 1200 ? `${Math.round(attributed / browserSeconds * 100)}% of ${duration(browserSeconds)} browser time has an active website destination. The remainder stays unattributed.` : undefined,
      purpose: work >= 60 ? `${duration(declared)} work-purpose time uses your explicit rules${work - declared >= 60 ? `; ${duration(work - declared)} more uses app defaults` : ''}. Tool use is not a productivity score.` : undefined,
      evidence: `${entries.length} ${entries.length === 1 ? 'date' : 'dates'} with usable foreground sessions on ${entries[0].day.label}; ${flagged} flagged computer-days excluded. Today contributes captured time but not the recurring timing comparison. Missing dates do not establish inactivity. Browser destinations replace matching browser-process time.`,
      observationIds: [...new Set(sessions.flatMap((s) => s.observationIds))] };
  }).sort((a, b) => b.seconds - a.seconds);
  const previous = new Date(`${anchorId}T12:00:00`), next = new Date(previous);
  if (scale === 'week') { previous.setDate(previous.getDate() - 7); next.setDate(next.getDate() + 7); }
  else { previous.setDate(1); next.setDate(1); previous.setMonth(previous.getMonth() - 1); next.setMonth(next.getMonth() + 1); }
  const label = scale === 'week' ? `${short(dates[0])}–${short(dates.at(-1)!)} ${dates.at(-1)!.getFullYear()}` : dates[0].toLocaleDateString([], { month: 'long', year: 'numeric' });
  const all = slots.flatMap((s) => s.sessions);
  return { scale, anchorId, startId: localDayId(dates[0]), endId: localDayId(dates.at(-1)!), label, slots, devices: stories,
    totalSeconds: sum(all), elapsedSeconds: unionSeconds(all), recordedDays: slots.filter((s) => s.seconds > 0).length,
    elapsedDays: slots.filter((s) => s.id <= today).length, unknownDays: slots.filter((s) => s.status === 'unknown').length,
    reviewDays: slots.filter((s) => s.reviewCount > 0).length, reviewDeviceDays: slots.reduce((n, s) => n + s.readout.devices.filter((d) => d.warning).length, 0),
    legacyExcluded: [...new Set(scoped.filter((o) => o.source === 'desktop' && o.payload.mocked !== true && Number.isFinite(o.quality) && o.quality >= .5 && Date.parse(o.capturedAt) <= +now && isUnverifiedOvernightForeground(o, Date.parse(o.startedAt), Date.parse(o.endedAt ?? o.capturedAt)) && slots.some((s) => s.readout.legacyExcluded > 0 && Date.parse(o.startedAt) < Date.parse(s.readout.endAt) && Date.parse(o.endedAt ?? o.capturedAt) > Date.parse(s.readout.startAt))).map((o) => o.id))].length,
    categories: categoryTotals(all), incomplete: localDayId(dates.at(-1)!) >= today,
    previousAnchor: localDayId(previous), nextAnchor: localDayId(next), canGoNext: scale === 'week' ? localDayId(next) <= today : localDayId(next).slice(0, 7) <= today.slice(0, 7) };
}

function sum(sessions: DaySession[]) { return sessions.reduce((n, s) => n + s.durationSeconds, 0); }
function short(date: Date) { return date.toLocaleDateString([], { day: 'numeric', month: 'short' }); }
function categoryTotals(sessions: DaySession[]) {
  const totals = new Map<DigitalActivityCategory, number>();
  for (const s of sessions) totals.set(s.category, (totals.get(s.category) ?? 0) + s.durationSeconds);
  return [...totals].map(([category, seconds]) => ({ category, seconds })).sort((a, b) => b.seconds - a.seconds);
}
