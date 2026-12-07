import type { DeviceRecord, RawObservation } from '../data/contracts';
import type { ActivityPurpose, DigitalActivityRule, DigitalAudit } from '../domain/types';
import { clipDigitalSession, isUnverifiedOvernightForeground, normalizeDigitalSessions, splitDigitalSessionByDay } from '../reconstruction/digitalSessionNormalizer';

export interface ReadoutFinding { id: string; deviceId: string; title: string; body: string; evidence: string; observationIds: string[] }
export interface ReadoutWarning { deviceId: string; deviceLabel: string; dayId: string; reason: string }
export interface ClarificationOpportunity { deviceId: string; applicationId: string; name: string; deviceLabel: string; seconds: number; days: number }

export function selectableDigitalDevices(observations: RawObservation[], devices: DeviceRecord[]) {
  const observed = new Set(observations.filter((o) => o.source === 'desktop' && ['desktop_foreground', 'browser_foreground'].includes(o.kind) && o.payload.mocked !== true).map((o) => o.deviceId ?? `legacy-${o.source}-device`));
  return [...devices.filter((d) => d.deviceClass === 'computer' || observed.has(d.id)), ...[...observed].filter((id) => !devices.some((d) => d.id === id)).map((id): DeviceRecord => ({ id, label: 'Unidentified computer', deviceClass: 'computer', platform: 'unknown', createdAt: '', updatedAt: '' }))];
}

/** A selected computer scopes EVERY chart, summary, finding and optional rule.
 * Devices without evidence remain selectable; a saved identity isn't live coverage. */
export function scopeDigitalObservations(observations: RawObservation[], deviceId: string | null) {
  return observations.filter((o) => o.source === 'desktop' && (!deviceId || (o.deviceId ?? `legacy-${o.source}-device`) === deviceId));
}

/** Descriptive readouts from actual foreground evidence, not whole-life or
 * productivity claims. No fabricated idle intervals and no user-history writes. */
export function buildPatternReadout(audit: DigitalAudit, observations: RawObservation[], devices: DeviceRecord[], rules: DigitalActivityRule[], now = new Date()) {
  const eligible = observations.filter((o) => o.payload.mocked !== true && o.quality >= .5 && Date.parse(o.capturedAt) <= +now);
  const sessions = normalizeDigitalSessions(eligible, devices, rules).flatMap((s) => {
    const clipped = clipDigitalSession(s, Date.parse(audit.startedAt), +now);
    return clipped ? splitDigitalSessionByDay(clipped) : [];
  });
  const warnings: ReadoutWarning[] = [];
  const findings: ReadoutFinding[] = [];
  const browsing: ReadoutFinding[] = [];
  const opportunities: ClarificationOpportunity[] = [];
  const flaggedObservationIds = new Set<string>();
  const today = dayId(now);
  for (const device of audit.devices) {
    const local = sessions.filter((s) => s.deviceId === device.deviceId);
    const groups = new Map<string, typeof local>();
    for (const s of local) { const day = dayId(new Date(s.startedAt)); const list = groups.get(day) ?? []; list.push(s); groups.set(day, list); }
    for (const [day, items] of groups) {
      const seconds = items.reduce((n, i) => n + i.durationSeconds, 0);
      const union = unionSeconds(items.map((i) => [Date.parse(i.startedAt), Date.parse(i.endedAt)]));
      if (seconds - union > 60) warnings.push({ deviceId: device.deviceId, deviceLabel: device.deviceLabel, dayId: day, reason: 'Overlapping activity on the same computer may inflate its total.' });
      else if (seconds >= 16 * 3600) warnings.push({ deviceId: device.deviceId, deviceLabel: device.deviceLabel, dayId: day, reason: '16+ hours recorded on one computer. Inspect the sessions before interpreting this unusually long day; genuine extended use is possible.' });
      if (warnings.some((w) => w.deviceId === device.deviceId && w.dayId === day)) items.forEach((i) => i.observationIds.forEach((id) => flaggedObservationIds.add(id)));
    }
    const qualified = [...groups].filter(([day, items]) => day !== today && !warnings.some((w) => w.deviceId === device.deviceId && w.dayId === day) && items.reduce((n, i) => n + i.durationSeconds, 0) >= 1800).sort(([a], [b]) => a.localeCompare(b));
    const weekdays = qualified.filter(([day]) => new Date(`${day}T12:00:00`).getDay() % 6 !== 0);
    const weekends = qualified.filter(([day]) => new Date(`${day}T12:00:00`).getDay() % 6 === 0);
    const span = qualified.length ? (Date.parse(`${qualified.at(-1)![0]}T12:00:00Z`) - Date.parse(`${qualified[0][0]}T12:00:00Z`)) / 86400000 : 0;
    if (weekdays.length >= 4 && span >= 14) {
      const shares = weekdays.map(([day, items]) => {
        const from = new Date(`${day}T17:00:00`).getTime(); const to = new Date(`${day}T00:00:00`); to.setDate(to.getDate() + 1);
        return items.reduce((n, i) => n + (clipDigitalSession(i, from, +to)?.durationSeconds ?? 0), 0) / items.reduce((n, i) => n + i.durationSeconds, 0);
      });
      if (shares.filter((s) => s >= .65).length >= Math.ceil(weekdays.length * .7)) findings.push({ id: `evening:${device.deviceId}`, deviceId: device.deviceId, title: `${device.deviceLabel} is mainly an evening computer on weekdays.`, body: 'Its recorded weekday use concentrates after 17:00. Daytime silence on this computer does not describe what you do on other devices or away from screens.', evidence: `${Math.round(median(shares) * 100)}% median evening share across ${weekdays.length} substantial recorded weekdays; today and flagged days excluded.`, observationIds: weekdays.flatMap(([, items]) => items.flatMap((i) => i.observationIds)) });
    }
    if (weekdays.length >= 4 && weekends.length >= 2 && span >= 14) {
      const start = (cohort: typeof qualified) => median(cohort.map(([, items]) => Math.min(...items.map((i) => { const d = new Date(i.startedAt); return d.getHours() * 60 + d.getMinutes(); }))));
      const weekdayStart = start(weekdays), weekendStart = start(weekends);
      if (weekdayStart - weekendStart >= 120) findings.push({ id: `weekend:${device.deviceId}`, deviceId: device.deviceId, title: `${device.deviceLabel} comes into use earlier at weekends.`, body: 'The first captured session usually appears earlier on recorded weekend days than weekdays. This distinguishes this device’s routine, not your waking time or overall availability.', evidence: `${clock(weekendStart)} weekend vs ${clock(weekdayStart)} weekday median first captured session · ${weekends.length} weekend / ${weekdays.length} weekday days.`, observationIds: qualified.flatMap(([, items]) => items.flatMap((i) => i.observationIds)) });
    }
    // Keep suspect totals inspectable in charts, but use only unflagged days
    // for browser interpretation. One old bad day needn't silence new evidence.
    const safeLocal = local.filter((i) => !i.observationIds.some((id) => flaggedObservationIds.has(id)));
    const browser = safeLocal.filter((i) => i.applicationId.startsWith('web:') || ['chrome', 'msedge', 'firefox', 'brave', 'opera', 'safari'].includes(i.applicationId));
    const browserSeconds = browser.reduce((n, i) => n + i.durationSeconds, 0);
    const sites = audit.applications.filter((a) => a.deviceId === device.deviceId && a.applicationId.startsWith('web:')).map((a) => ({ ...a, durationSeconds: browser.filter((i) => i.applicationId === a.applicationId).reduce((n, i) => n + i.durationSeconds, 0) })).filter((a) => a.durationSeconds > 0).sort((a, b) => b.durationSeconds - a.durationSeconds);
    const siteSeconds = sites.reduce((n, a) => n + a.durationSeconds, 0);
    if (browserSeconds >= 1200) {
      const strongest = sites[0];
      const categories = new Map<string, number>();
      for (const site of sites) categories.set(site.category, (categories.get(site.category) ?? 0) + site.durationSeconds);
      const leadingType = [...categories].filter(([type]) => type !== 'browser' && type !== 'other').sort((a, b) => b[1] - a[1])[0];
      const typeContext = leadingType && leadingType[1] >= 1200 ? ` ${format(leadingType[1])} of attributed browsing is classified as ${leadingType[0].replaceAll('_', ' ')}; this describes the tools used, not productivity.` : '';
      browsing.push({ id: `browser:${device.deviceId}`, deviceId: device.deviceId, title: strongest ? `${strongest.applicationName} is your largest captured browsing destination on unflagged days.` : `Browsing on ${device.deviceLabel} has no website context yet.`, body: strongest ? `${format(strongest.durationSeconds)} on this destination, out of ${format(browserSeconds)} recorded browser time on unflagged days. Domain context explains ${Math.round(siteSeconds / browserSeconds * 100)}% of that browser time; the remainder has no site attribution.${typeContext}` : 'ATIRA can see the browser application, but cannot distinguish work, learning or leisure within it. Check extension pairing under You → Browser context.', evidence: `Scope: ${device.deviceLabel}. ${warnings.filter((w) => w.deviceId === device.deviceId).length} flagged day(s) excluded. Active domains only; no page content, URLs, titles or incognito history. Foreground domains replace matching browser-process time rather than being added again.`, observationIds: browser.flatMap((i) => i.observationIds) });
    }
    for (const a of sites.filter((a) => a.purpose === 'unknown' && a.durationSeconds >= 1200 && !rules.some((r) => r.deviceId === a.deviceId && r.applicationId === a.applicationId && r.purpose !== undefined))) {
      const days = new Set(safeLocal.filter((i) => i.applicationId === a.applicationId).map((i) => dayId(new Date(i.startedAt)))).size;
      if (days >= 2) opportunities.push({ deviceId: a.deviceId, applicationId: a.applicationId, name: a.applicationName, deviceLabel: a.deviceLabel, seconds: a.durationSeconds, days });
    }
  }
  const legacyExcluded = eligible.filter((o) => o.source === 'desktop' && Date.parse(o.startedAt) < +now && Date.parse(o.endedAt ?? o.capturedAt) > Date.parse(audit.startedAt) && isUnverifiedOvernightForeground(o, Date.parse(o.startedAt), Date.parse(o.endedAt ?? o.capturedAt))).length;
  return { findings, browsing, warnings, flaggedObservationIds: [...flaggedObservationIds], legacyExcluded, opportunities: opportunities.sort((a, b) => b.seconds - a.seconds).slice(0, 3) };
}

export function clarificationRule(opportunity: ClarificationOpportunity, purpose: ActivityPurpose, rules: DigitalActivityRule[]): Omit<DigitalActivityRule, 'id' | 'createdAt' | 'updatedAt'> {
  const existing = rules.find((r) => r.deviceId === opportunity.deviceId && r.applicationId === opportunity.applicationId);
  return { deviceId: opportunity.deviceId, applicationId: opportunity.applicationId, alias: existing?.alias, category: existing?.category, excluded: existing?.excluded ?? false, purpose };
}
function unionSeconds(intervals: number[][]) { let end = -Infinity, total = 0; for (const [a, b] of intervals.sort((x, y) => x[0] - y[0])) { total += Math.max(0, b - Math.max(a, end)); end = Math.max(end, b); } return total / 1000; }
function median(values: number[]) { const sorted = [...values].sort((a, b) => a - b), m = Math.floor(sorted.length / 2); return sorted.length % 2 ? sorted[m] : (sorted[m - 1] + sorted[m]) / 2; }
function dayId(d: Date) { return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function clock(minutes: number) { const n = Math.round(minutes); return `${String(Math.floor(n / 60)).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`; }
function format(seconds: number) { const m = Math.round(seconds / 60); return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`; }
