import type { DeviceRecord, RawObservation } from '../data/contracts';
import type { DigitalActivityRule, DigitalActivityCategory, DesktopUsageApplication, DesktopUsageSummary } from '../domain/types';
import { clipDigitalSession, isUnverifiedOvernightForeground, normalizeDigitalSessions } from '../reconstruction/digitalSessionNormalizer';

export const activityCategoryLabels: Record<DigitalActivityCategory, string> = { creation: 'Creation tools', communication: 'Communication tools', learning: 'Learning tools', entertainment: 'Entertainment apps', browser: 'Browsing', ai_assistance: 'AI tools', other: 'Other applications' };
export function categoryPhrase(category: DigitalActivityCategory) { return category === 'ai_assistance' ? 'AI tools' : activityCategoryLabels[category].toLowerCase(); }
export const browserApplications = new Set(['chrome', 'msedge', 'firefox', 'brave', 'opera', 'safari']);
export type DaySession = ReturnType<typeof normalizeDigitalSessions>[number];
export interface DayDeviceReadout {
  deviceId: string; label: string; role?: DeviceRecord['role']; sessions: DaySession[];
  totalSeconds: number; elapsedSeconds: number; firstAt: string; lastAt: string;
  headline: string; summary: string; evidence: string; observationIds: string[]; warning?: string;
  browserSeconds: number; attributedBrowserSeconds: number; workSeconds: number; declaredWorkSeconds: number;
  usage: DesktopUsageSummary;
}
export interface DayReadout { dayId: string; incomplete: boolean; devices: DayDeviceReadout[]; totalSeconds: number; elapsedSeconds: number; legacyExcluded: number; startAt: string; endAt: string }

/** Source-derived day descriptions. No whole-life, attention or moral verdicts;
 * no history writes. The clock bounds incomplete days and future captures. */
export function buildDayReadout(observations: RawObservation[], devices: DeviceRecord[], rules: DigitalActivityRule[], dayId: string, now = new Date()): DayReadout {
  return buildDayReadouts(observations, devices, rules, [dayId], now)[0];
}

/** Normalize once for a period, then apply exactly the same per-day boundaries
 * and recording checks used by the single-day view. */
export function buildDayReadouts(observations: RawObservation[], devices: DeviceRecord[], rules: DigitalActivityRule[], dayIds: string[], now = new Date()): DayReadout[] {
  const eligible = observations.filter((o) => o.source === 'desktop' && o.payload.mocked !== true && Number.isFinite(o.quality) && o.quality >= .5 && Date.parse(o.capturedAt) <= +now);
  const normalized = normalizeDigitalSessions(eligible, devices, rules);
  return dayIds.map((dayId) => readNormalizedDay(eligible, normalized, devices, rules, dayId, now));
}

function readNormalizedDay(eligible: RawObservation[], normalized: DaySession[], devices: DeviceRecord[], rules: DigitalActivityRule[], dayId: string, now: Date): DayReadout {
  const start = new Date(`${dayId}T00:00:00`), end = new Date(start);
  end.setDate(end.getDate() + 1);
  if (!Number.isFinite(+start) || localDayId(start) !== dayId) throw new Error('Invalid local calendar day.');
  const through = Math.min(+end, +now);
  const sessions = through > +start ? normalized.flatMap((s) => { const clipped = clipDigitalSession(s, +start, through); return clipped ? [clipped] : []; }) : [];
  const groups = new Map<string, DaySession[]>();
  for (const session of sessions) { const list = groups.get(session.deviceId) ?? []; list.push(session); groups.set(session.deviceId, list); }
  const readouts = [...groups].map(([deviceId, local]): DayDeviceReadout => {
    const device = devices.find((d) => d.id === deviceId);
    const label = device?.label ?? 'Unidentified computer';
    const totalSeconds = sum(local), elapsedSeconds = unionSeconds(local);
    const warning = totalSeconds - elapsedSeconds > 60 ? 'Overlapping foreground activity may inflate this computer’s total.' : totalSeconds >= 16 * 3600 ? 'An unusually long recording needs review before explaining this day.' : undefined;
    const categories = new Map<DigitalActivityCategory, number>();
    for (const s of local) categories.set(s.category, (categories.get(s.category) ?? 0) + s.durationSeconds);
    const leading = [...categories].sort((a, b) => b[1] - a[1])[0];
    const browser = local.filter((s) => s.applicationId.startsWith('web:') || browserApplications.has(s.applicationId));
    const browserSeconds = sum(browser), attributedBrowserSeconds = sum(browser.filter((s) => s.applicationId.startsWith('web:')));
    const workSeconds = sum(local.filter((s) => s.purpose === 'work'));
    const declaredWorkSeconds = sum(local.filter((s) => s.purpose === 'work' && rules.some((r) => r.deviceId === deviceId && r.applicationId === s.applicationId && r.purpose === 'work')));
    const firstAt = local.reduce((a, s) => s.startedAt < a ? s.startedAt : a, local[0].startedAt);
    const lastAt = local.reduce((a, s) => s.endedAt > a ? s.endedAt : a, local[0].endedAt);
    const dominated = leading[1] >= 1200 && leading[1] / totalSeconds >= .55;
    const apps = new Map<string, { name: string; seconds: number }>();
    for (const s of local) { const a = apps.get(s.applicationId) ?? { name: s.applicationName, seconds: 0 }; a.seconds += s.durationSeconds; apps.set(s.applicationId, a); }
    const top = [...apps.values()].sort((a, b) => b.seconds - a.seconds)[0];
    const headline = warning ? 'This recording needs a closer look.' : dominated ? `${activityCategoryLabels[leading[0]]} drove your day.` : 'Your time was split across tools.';
    const summary = warning ? 'Raw sessions are still below, but insights are paused until this recording looks clean.' : `${top.name} led with ${duration(top.seconds)} of ${duration(totalSeconds)}${dominated ? ` (${Math.round(leading[1] / totalSeconds * 100)}% in ${categoryPhrase(leading[0])}).` : ', with no single category taking over.'}`;
    return { deviceId, label, role: device?.role, sessions: local, totalSeconds, elapsedSeconds, firstAt, lastAt, headline, summary, warning, browserSeconds, attributedBrowserSeconds, workSeconds, declaredWorkSeconds, usage: usageForSessions(local, device),
      evidence: `Captured ${clock(firstAt)}–${clock(lastAt)} on ${label} (device scope only, not your whole day). Website domains replace matching browser-process time rather than adding to it. Categories and work tags reflect rules, not a productivity score. Blank gaps are unrecorded time, not proven inactivity.`,
      observationIds: [...new Set(local.flatMap((s) => s.observationIds))] };
  }).sort((a, b) => b.totalSeconds - a.totalSeconds);
  const legacyExcluded = eligible.filter((o) => Date.parse(o.startedAt) < through && Date.parse(o.endedAt ?? o.capturedAt) > +start && isUnverifiedOvernightForeground(o, Date.parse(o.startedAt), Date.parse(o.endedAt ?? o.capturedAt))).length;
  return { dayId, incomplete: localDayId(now) === dayId, devices: readouts, totalSeconds: sum(sessions), elapsedSeconds: unionSeconds(sessions), legacyExcluded, startAt: start.toISOString(), endAt: new Date(Math.max(+start, through)).toISOString() };
}

export function localDayId(d: Date) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
export function duration(seconds: number) { if (seconds <= 0) return '0m'; const m = Math.round(seconds / 60); return m >= 60 ? `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}` : m ? `${m}m` : '<1m'; }
export function clock(at: string) { return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: false }); }
function sum(sessions: DaySession[]) { return sessions.reduce((n, s) => n + s.durationSeconds, 0); }
export function unionSeconds(sessions: DaySession[]) { let end = -Infinity, total = 0; for (const s of [...sessions].sort((a, b) => a.startedAt.localeCompare(b.startedAt))) { const a = Date.parse(s.startedAt), b = Date.parse(s.endedAt); total += Math.max(0, b - Math.max(a, end)); end = Math.max(end, b); } return total / 1000; }

/** Same clipped, eligible sessions drive the story and the detailed app list.
 * This is a display projection, not a rewrite of cached day records. */
function usageForSessions(sessions: DaySession[], device?: DeviceRecord): DesktopUsageSummary {
  const applications = new Map<string, DesktopUsageApplication>();
  const hours = Array.from({ length: 24 }, (_, hour) => ({ hour, totalSeconds: 0, categories: [] as { category: DigitalActivityCategory; durationSeconds: number }[] }));
  for (const s of sessions) {
    const app = applications.get(s.applicationId) ?? { deviceId: s.deviceId, applicationId: s.applicationId, applicationName: s.applicationName, browserId: s.browserId, category: s.category, purpose: s.purpose, classificationConfidence: s.classificationConfidence, classificationProvenance: s.classificationProvenance, durationSeconds: 0, sessions: [] };
    app.durationSeconds += s.durationSeconds;
    app.sessions.push({ ...s, id: `${s.observationId}:${s.startedAt}` }); applications.set(s.applicationId, app);
    let cursor = Date.parse(s.startedAt); const end = Date.parse(s.endedAt);
    while (cursor < end) {
      const nextHour = new Date(cursor); nextHour.setMinutes(60, 0, 0);
      const next = Math.min(end, +nextHour > cursor ? +nextHour : cursor + 3600000);
      const bucket = hours[new Date(cursor).getHours()], seconds = (next - cursor) / 1000;
      bucket.totalSeconds += seconds;
      const category = bucket.categories.find((c) => c.category === s.category);
      if (category) category.durationSeconds += seconds; else bucket.categories.push({ category: s.category, durationSeconds: seconds });
      cursor = next;
    }
  }
  return { deviceId: sessions[0].deviceId, deviceLabel: device?.label ?? 'Unidentified computer', deviceClass: device?.deviceClass ?? 'computer', platform: device?.platform ?? 'unknown', totalSeconds: sum(sessions), applications: [...applications.values()].sort((a, b) => b.durationSeconds - a.durationSeconds), hours };
}
