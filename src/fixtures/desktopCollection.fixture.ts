import type { RawObservation } from '../data/contracts';

/** SYNTHETIC TEST SUPPORT: fills a deliberately observed sampler day with idle
 * intervals. Never call this on personal history or in a live collector. */
export function withSyntheticDesktopCollection(items: RawObservation[], fromHour = 8, toHour = 21): RawObservation[] {
  const result = items.map((o) => o.kind === 'desktop_foreground' ? { ...o, payload: { ...o.payload, sampleContinuity: 'verified', sampleCount: Math.ceil((Date.parse(o.endedAt!) - Date.parse(o.startedAt)) / 5000) } } : o);
  for (const browser of items.filter((o) => o.kind === 'browser_foreground')) {
    if (items.some((o) => o.kind === 'desktop_foreground' && o.deviceId === browser.deviceId && o.startedAt <= browser.startedAt && o.endedAt! >= browser.endedAt!)) continue;
    result.push({ ...browser, id: `sampler-${browser.id}`, kind: 'desktop_foreground', payload: { application: 'chrome', activityState: 'active', sampleContinuity: 'verified', sampleCount: Math.ceil((Date.parse(browser.endedAt!) - Date.parse(browser.startedAt)) / 5000) } });
  }
  const grouped = new Map<string, RawObservation[]>();
  for (const o of result.filter((o) => o.kind === 'desktop_foreground')) {
    const d = new Date(o.startedAt); const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const key = `${o.deviceId}|${day}`; const list = grouped.get(key) ?? []; list.push(o); grouped.set(key, list);
  }
  for (const group of grouped.values()) {
    const first = group[0]; const from = new Date(first.startedAt); from.setHours(fromHour, 0, 0, 0); const to = new Date(from); to.setHours(toHour);
    let cursor = +from;
    const gap = (end: number) => {
      if (end <= cursor) return;
      result.push({ id: `coverage-${first.deviceId}-${cursor}-${end}`, deviceId: first.deviceId, source: 'desktop', kind: 'desktop_foreground', startedAt: new Date(cursor).toISOString(), endedAt: new Date(end).toISOString(), capturedAt: new Date(end).toISOString(), quality: 1, payload: { activityState: 'idle', sampleContinuity: 'verified', sampleCount: Math.ceil((end - cursor) / 5000) } });
    };
    for (const o of [...group].sort((a, b) => a.startedAt.localeCompare(b.startedAt))) { gap(Date.parse(o.startedAt)); cursor = Math.max(cursor, Date.parse(o.endedAt!)); }
    gap(+to);
  }
  return result;
}
