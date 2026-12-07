// Read-only, aggregate-only companion check. No keys, domains or personal
// observation contents are printed; the alpha validation baseline is untouched.
import { collectEvidence } from './desktop-alpha-validation.mjs';

const evidence = await collectEvidence();
const days = new Map();
const seen = new Set();
let duplicateIds = 0, invalidIntervals = 0, sparseLongIntervals = 0;
for (const o of evidence.observations) {
  if (seen.has(o.id)) duplicateIds++;
  seen.add(o.id);
  if (o.source !== 'desktop' || o.kind !== 'desktop_foreground' || o.payload.mocked === true) continue;
  const start = Date.parse(o.startedAt), end = Date.parse(o.endedAt ?? o.capturedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start || end > Date.now() + 10000) { invalidIntervals++; continue; }
  const seconds = (end - start) / 1000;
  if (String(o.payload.activityState ?? 'active') !== 'active' || !o.payload.application) continue;
  if (seconds >= 21600 && Number(o.payload.sampleCount ?? 0) < Math.ceil(seconds / 30)) sparseLongIntervals++;
  // Split real intervals at local midnight; do not fill gaps with activity.
  for (let tick = start; tick < end;) {
    const d = new Date(tick), boundary = new Date(tick); boundary.setHours(24, 0, 0, 0);
    const stop = Math.min(end, +boundary);
    const id = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const key = `${o.deviceId ?? 'legacy'}:${id}`;
    const day = days.get(key) ?? { day: id, seconds: 0, intervals: [] };
    day.seconds += (stop - tick) / 1000; day.intervals.push([tick, stop]); days.set(key, day); tick = stop;
  }
}
const totals = [...days.values()].map(d => {
  let end = -Infinity, union = 0;
  for (const [a, b] of d.intervals.sort((a, b) => a[0] - b[0])) { union += Math.max(0, b - Math.max(a, end)); end = Math.max(end, b); }
  return { day: d.day, recordedHours: +(d.seconds / 3600).toFixed(2), overlappingMinutes: +((d.seconds - union / 1000) / 60).toFixed(2), records: d.intervals.length };
}).sort((a, b) => b.recordedHours - a.recordedHours);
console.log(JSON.stringify({ source: 'Installed collector raw records, not renderer repository or browser preview', version: evidence.version, checkedAt: new Date().toISOString(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, observationCount: evidence.observations.length, duplicateIds, invalidIntervals, sparseLongIntervals, largestRecordedDays: totals.slice(0, 8), interpretation: 'Totals are raw foreground evidence, not independently verified screen use. Sparse legacy intervals may already be excluded by the UI normalizer. No history or validation baseline was changed.' }, null, 2));
