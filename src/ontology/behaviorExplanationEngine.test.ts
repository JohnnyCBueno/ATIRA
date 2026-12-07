import { describe, expect, it } from 'vitest';
import { buildBehaviorPatterns, mergePatternFeedback, reconcileBehaviorPatterns, withExplanationFeedback } from '../analytics/behaviorPatterns';
import type { DeviceRecord, RawObservation } from '../data/contracts';
import { evaluateExplanationForecasts } from './behaviorExplanationEngine';
import { normalizeDigitalSessions, splitDigitalSessionByDay } from '../reconstruction/digitalSessionNormalizer';
import { withSyntheticDesktopCollection } from '../fixtures/desktopCollection.fixture';
import { createDesktopCollectionIndex } from '../analytics/desktopCollectionCoverage';

const now = new Date('2026-10-01T12:00:00');
const device: DeviceRecord = { id: 'work-pc', role: 'work', deviceClass: 'computer', platform: 'windows', label: 'Work laptop', createdAt: now.toISOString(), updatedAt: now.toISOString() };
const days = [7, 9, 11, 14, 16, 18, 25, 28, 30];
function item(day: number, hour: number, key: string, application = 'EXCEL', month = 8): RawObservation {
  const start = new Date(2026, month, day, hour); const end = new Date(+start + 3600000).toISOString();
  return { id: `${month}-${day}-${key}`, deviceId: device.id, source: 'desktop', kind: application === 'netflix' ? 'browser_foreground' : 'desktop_foreground', startedAt: start.toISOString(), endedAt: end, capturedAt: end, quality: 1,
    payload: { application: application === 'netflix' ? 'chrome' : application, ...(application === 'netflix' ? { browser: 'chrome', domain: 'netflix.com' } : {}), activityState: 'active', interactiveSeconds: 3600 } };
}
function trace(mode: 'expanded' | 'shifted' | 'mixed' | 'added' | 'displaced' = 'expanded') {
  return withSyntheticDesktopCollection(days.flatMap((day, i) => {
    if (i < 6) return [item(day, 9, 'start'), item(day, 15, 'end')];
    if (mode === 'shifted') return [item(day, 11, 'start'), item(day, 17, 'end')];
    if (mode === 'mixed') return [item(day, 11, 'start'), item(day, 17, 'end'), item(day, 19, 'extra')];
    if (mode === 'added') return [item(day, 9, 'start'), item(day, 15, 'end'), item(day, 11, 'leisure', 'netflix')];
    if (mode === 'displaced') return [item(day, 9, 'start'), item(day, 15, 'other', 'chrome'), item(day, 11, 'leisure', 'netflix')];
    return [item(day, 9, 'start'), item(day, 15, 'end'), item(day, 17, 'extra')];
  }));
}
function build(mode: Parameters<typeof trace>[0] = 'expanded') { return buildBehaviorPatterns(trace(mode), [device], [], [], now).find((r) => r.family === 'device_context')!; }
function sessions(raw: RawObservation[]) { return normalizeDigitalSessions(raw, [device], []).flatMap(splitDigitalSessionByDay); }
const later = (expanded = true) => withSyntheticDesktopCollection([2, 5, 7].flatMap((d) => [item(d, 9, 'start', 'EXCEL', 9), item(d, 15, 'end', 'EXCEL', 9), ...(expanded ? [item(d, 17, 'extra', 'EXCEL', 9)] : [])]));

// Deliberate fixture gaps, not modifications to a user's sensor history.
function idleGap(raw: RawObservation[], hour: number, length: number, selected: (o: RawObservation) => boolean = () => true) {
  return raw.flatMap((o) => {
    const start = new Date(o.startedAt); start.setHours(hour, 0, 0, 0); const end = +start + length * 60000;
    if (!selected(o) || o.payload.activityState !== 'idle' || Date.parse(o.startedAt) > +start || Date.parse(o.endedAt!) < end) return [o];
    const piece = (from: number, to: number): RawObservation => ({ ...o, id: `${o.id}-${from}-${to}`, startedAt: new Date(from).toISOString(), endedAt: new Date(to).toISOString(), payload: { ...o.payload, sampleCount: Math.ceil((to - from) / 5000) } });
    return [ ...(Date.parse(o.startedAt) < +start ? [piece(Date.parse(o.startedAt), +start)] : []), ...(end < Date.parse(o.endedAt!) ? [piece(end, Date.parse(o.endedAt!))] : []) ];
  });
}
const recentObservation = (o: RawObservation) => new Date(o.startedAt).getMonth() === 8 && new Date(o.startedAt).getDate() >= 25;
function legacy(o: RawObservation): RawObservation { const payload = { ...o.payload }; delete payload.sampleContinuity; return { ...o, payload }; }

describe('collection-aware explanations and predictions', () => {
  it('lets collection limits explain an apparent change when recent capture is unverified', () => {
    const raw = trace().map((o) => recentObservation(o) ? legacy(o) : o);
    const r = buildBehaviorPatterns(raw, [device], [], [], now).find((r) => r.family === 'device_context')!;
    expect(r.explanationAnalysis?.leadingId).toBe('coverage_or_tasks');
    expect(r.explanationAnalysis?.candidates.find((c) => c.id === 'expanded_work')?.tests.every((t) => t.result === 'unresolved')).toBe(true);
    expect(withExplanationFeedback(r, 'coverage_or_tasks', 'does_not_fit', now).explanationAnalysis?.leadingId).toBeUndefined();
  });
  it('requires earlier controls to cover the same extended window, not just their own active hours', () => {
    const raw = trace().filter((o) => recentObservation(o) || o.payload.activityState === 'active');
    const r = buildBehaviorPatterns(raw, [device], [], [], now).find((r) => r.family === 'device_context')!;
    expect(r.explanationAnalysis?.leadingId).toBe('coverage_or_tasks');
    expect(r.explanationAnalysis?.collection?.recent.every((d) => d.assessment.status === 'adequate' && d.adequateHistoricalDays === 0)).toBe(true);
    expect(r.explanationAnalysis?.forecasts.every((f) => f.baseline.length === 0)).toBe(true);
  });
  it('uses sufficiently captured matches without allowing one poor recent day to veto two good ones', () => {
    const raw = trace().map((o) => new Date(o.startedAt).getDate() === 25 ? legacy(o) : o);
    const r = buildBehaviorPatterns(raw, [device], [], [], now).find((r) => r.family === 'device_context')!;
    expect(r.explanationAnalysis?.leadingId).toBe('expanded_work');
    expect(r.explanationAnalysis?.candidates.find((c) => c.id === 'coverage_or_tasks')?.tests[0].result).toBe('unresolved');
  });
  it('does not infer a shifted first work start if an earlier small gap could conceal work', () => {
    const raw = idleGap(trace('shifted'), 9, 4, recentObservation);
    const r = buildBehaviorPatterns(raw, [device], [], [], now).find((r) => r.family === 'device_context')!;
    expect(r.explanationAnalysis?.collection?.recent.every((d) => d.assessment.status === 'adequate')).toBe(true);
    expect(r.explanationAnalysis?.leadingId).toBeUndefined();
    expect(r.explanationAnalysis?.candidates.find((c) => c.id === 'shifted_schedule')?.tests[0].result).toBe('unresolved');
  });
  it('does not promote a 30-minute work increase if small historical gaps could explain the difference', () => {
    const shortened = trace().filter((o) => o.payload.activityState === 'active').map((o) => o.id.endsWith('extra') ? { ...o, endedAt: new Date(Date.parse(o.startedAt) + 1800000).toISOString(), payload: { ...o.payload, interactiveSeconds: 1800 } } : o);
    const raw = idleGap(withSyntheticDesktopCollection(shortened), 10, 4, (o) => !recentObservation(o));
    const r = buildBehaviorPatterns(raw, [device], [], [], now).find((r) => r.family === 'device_context')!;
    expect(r.explanationAnalysis?.collection?.historical.every((d) => d.status === 'adequate')).toBe(true);
    expect(r.explanationAnalysis?.candidates.find((c) => c.id === 'expanded_work')?.tests[0].result).toBe('unresolved');
    expect(r.explanationAnalysis?.leadingId).toBeUndefined();
  });
  it('counts idle/locked evidence in lineage so deleting it prevents stale explanations returning', () => {
    const r = build(); const id = r.observationIds.find((id) => id.startsWith('coverage-'))!;
    expect(id).toBeTruthy(); const retained = new Set(r.observationIds); retained.delete(id);
    expect(reconcileBehaviorPatterns([r], [r], retained)).toEqual([]);
  });
  it('skips unverified prospective days without recording success or failure, then accepts real coverage', () => {
    const forecasts = build().explanationAnalysis!.forecasts; const key = forecasts[0].classificationKey;
    const future = new Date('2026-10-08T12:00:00'); const raw = later().map(legacy);
    const skipped = evaluateExplanationForecasts(forecasts, sessions(raw), future, key, createDesktopCollectionIndex(raw, future));
    expect(skipped[0]).toMatchObject({ status: 'pending', outcomes: [] }); expect(skipped[0].skippedDays).toHaveLength(3);
    const good = evaluateExplanationForecasts(skipped, sessions(later()), future, key, createDesktopCollectionIndex(later(), future));
    expect(good[0]).toMatchObject({ status: 'supported', skippedDays: [] });
  });
  it('will not score a prospective threshold if even a small uncertainty can change its result', () => {
    const raw = idleGap(trace(), 10, 4, (o) => !recentObservation(o));
    const r = buildBehaviorPatterns(raw, [device], [], [], now).find((r) => r.family === 'device_context')!;
    expect(r.explanationAnalysis?.leadingId).toBe('expanded_work');
    const forecasts = r.explanationAnalysis!.forecasts; expect(forecasts[0].baseline.every((b) => b.uncertaintyMinutes === 4)).toBe(true);
    const prospective = withSyntheticDesktopCollection(later().filter((o) => o.payload.activityState === 'active').map((o) => o.id.endsWith('extra') ? { ...o, endedAt: new Date(Date.parse(o.startedAt) + 1800000).toISOString(), payload: { ...o.payload, interactiveSeconds: 1800 } } : o));
    const future = new Date('2026-10-08T12:00:00');
    const result = evaluateExplanationForecasts(forecasts, sessions(prospective), future, forecasts[0].classificationKey, createDesktopCollectionIndex(prospective, future));
    expect(result[0].outcomes).toEqual([]); expect(result[0].skippedDays).toHaveLength(3);
    expect(result[0].skippedDays![0].reason).toContain('change the outcome');
  });
  it('does not turn a small preceding prospective gap into a delayed-start prediction pass', () => {
    const r = build('shifted'); const forecasts = r.explanationAnalysis!.forecasts;
    const raw = idleGap(withSyntheticDesktopCollection([2, 5, 7].flatMap((d) => [item(d, 11, 'start', 'EXCEL', 9), item(d, 17, 'end', 'EXCEL', 9)])), 9, 4);
    const future = new Date('2026-10-08T12:00:00');
    const result = evaluateExplanationForecasts(forecasts, sessions(raw), future, forecasts[0].classificationKey, createDesktopCollectionIndex(raw, future));
    const shifted = result.find((f) => f.explanationId === 'shifted_schedule')!;
    expect(shifted.outcomes).toEqual([]); expect(shifted.skippedDays![0].reason).toContain('conceal the first');
  });
  it('invalidates earlier forecasts rather than retroactively declaring them collection-aware', () => {
    const forecasts = build().explanationAnalysis!.forecasts.map((f) => ({ ...f, coverageVersion: undefined, status: 'supported' as const }));
    const result = evaluateExplanationForecasts(forecasts, [], now, forecasts[0].classificationKey);
    expect(result.every((f) => f.status === 'inconclusive' && f.reason?.includes('predates collection-aware'))).toBe(true);
    expect(result[0].baseline).toEqual(forecasts[0].baseline);
  });
});

describe('live competing explanations', () => {
  it('distinguishes a longer observed work day from a shifted schedule, with complete comparison lineage', () => {
    const expanded = build(); const shifted = build('shifted');
    expect(expanded.explanationAnalysis?.leadingId).toBe('expanded_work');
    expect(shifted.explanationAnalysis?.leadingId).toBe('shifted_schedule');
    expect(expanded.explanationAnalysis?.candidates.find((c) => c.id === 'shifted_schedule')?.status).toBe('mixed');
    const rawIds = new Set(trace().map((o) => o.id));
    for (const c of expanded.explanationAnalysis!.candidates) for (const t of c.tests) expect(t.observationIds.every((id) => rawIds.has(id))).toBe(true);
    expect(expanded).not.toHaveProperty('explanationBaseline');
    expect(expanded.explanationAnalysis?.limitations.join(' ')).toContain('not zero');
  });
  it('distinguishes displaced recorded work from additive entertainment without judging laziness', () => {
    expect(build('added').explanationAnalysis?.leadingId).toBe('added_break');
    expect(build('displaced').explanationAnalysis?.leadingId).toBe('displaced_work');
    expect(JSON.stringify(build('displaced').explanationAnalysis)).not.toMatch(/lazy|slacking|you are at home/i);
  });
  it('leaves conflicting signatures unresolved instead of forcing a winning story', () => {
    const analysis = build('mixed').explanationAnalysis!;
    expect(analysis.leadingId).toBeUndefined();
    expect(analysis.candidates.filter((c) => c.id !== 'coverage_or_tasks').every((c) => c.status === 'mixed')).toBe(true);
    expect(analysis.candidates.find((c) => c.id === 'coverage_or_tasks')?.tests[0].result).toBe('contradicts');
  });
  it('rejects simulated, future-captured, low-quality, calendar and peer evidence', () => {
    for (const mutate of [
      (o: RawObservation) => ({ ...o, payload: { ...o.payload, mocked: true } }),
      (o: RawObservation) => ({ ...o, quality: 0.1 }),
      (o: RawObservation) => ({ ...o, capturedAt: new Date(+now + 1000).toISOString() }),
      (o: RawObservation) => ({ ...o, source: 'calendar' as const, kind: 'calendar_interval' as const }),
      (o: RawObservation) => ({ ...o, deviceId: 'peer' }),
    ]) expect(buildBehaviorPatterns(trace().map(mutate), [device], [], [], now).filter((r) => r.family === 'device_context')).toEqual([]);
  });
  it('rejects one-off, missing and overlapping comparable days', () => {
    const raw = trace();
    for (const invalid of [raw.filter((o) => !o.id.startsWith('8-7-')), [...raw, { ...raw[0], id: 'overlap' }], raw.filter((o) => !o.id.endsWith('extra') || o.id.startsWith('8-30-'))])
      expect(buildBehaviorPatterns(invalid, [device], [], [], now).some((r) => r.family === 'device_context')).toBe(false);
  });
});

describe('genuine prospective checks', () => {
  it('freezes baselines before outcomes, excludes training/today, then scores distinct later days exactly once', () => {
    const record = build(); const forecasts = record.explanationAnalysis!.forecasts; const key = forecasts[0].classificationKey;
    expect(forecasts.every((f) => f.outcomes.length === 0 && f.status === 'pending')).toBe(true);
    const raw = [...trace(), ...later()];
    const first = evaluateExplanationForecasts(forecasts, sessions(raw), new Date('2026-10-02T23:00:00'), key, createDesktopCollectionIndex(raw, new Date('2026-10-02T23:00:00')));
    expect(first.every((f) => f.outcomes.length === 0)).toBe(true);
    const done = evaluateExplanationForecasts(first, sessions(raw), new Date('2026-10-08T12:00:00'), key, createDesktopCollectionIndex(raw, new Date('2026-10-08T12:00:00')));
    expect(done.find((f) => f.explanationId === 'expanded_work')).toMatchObject({ status: 'supported', outcomes: expect.any(Array) });
    expect(done[0].outcomes).toHaveLength(3);
    expect(done.find((f) => f.explanationId === 'shifted_schedule')?.status).toBe('weakened');
    expect(done[0].baseline).toEqual(forecasts[0].baseline);
    expect(evaluateExplanationForecasts(done, [], new Date('2027-01-01T12:00:00'), key)).toEqual(done);
    const next = buildBehaviorPatterns(raw, [device], [], [record], new Date('2026-10-08T12:00:00')).find((r) => r.id === record.id)!;
    expect(next.explanationAnalysis?.forecasts[0].id).toBe(forecasts[0].id);
    expect(next.observationIds).toEqual(expect.arrayContaining(later().filter((o) => o.payload.activityState === 'active').map((o) => o.id)));
    const again = buildBehaviorPatterns(raw, [device], [], [next], new Date('2026-10-08T12:30:00')).find((r) => r.id === record.id)!;
    expect(again.explanationAnalysis?.forecasts).toEqual(next.explanationAnalysis?.forecasts);
  });
  it('weakens a failed prediction even when the original pattern is now dormant', () => {
    const r = build(); const raw = [...trace(), ...later(false)];
    const next = buildBehaviorPatterns(raw, [device], [], [r], new Date('2026-10-08T12:00:00')).find((n) => n.id === r.id)!;
    expect(next.dormant).toBe(true);
    expect(next.explanationAnalysis?.forecasts.find((f) => f.explanationId === 'expanded_work')?.status).toBe('weakened');
    expect(next.explanationAnalysis?.leadingId).toBeUndefined();
    expect(next.explanationAnalysis?.changedMind).toContain('no longer leads');
    const again = buildBehaviorPatterns(raw, [device], [], [next], new Date('2026-10-08T12:30:00')).find((n) => n.id === r.id)!;
    expect(again.revision).toBe(next.revision); expect(again.fingerprint).toBe(next.fingerprint);
  });
  it('does not score missing days, short intervals, weekends, foreign devices or overlap; expires inconclusive', () => {
    const r = build(); const f = r.explanationAnalysis!.forecasts; const key = f[0].classificationKey;
    const raw = later();
    const foreign = raw.map((o) => ({ ...o, deviceId: 'foreign' }));
    expect(evaluateExplanationForecasts(f, sessions(foreign), new Date('2026-10-16T12:00:00'), key)[0]).toMatchObject({ status: 'inconclusive', outcomes: [] });
    const duplicates = raw.flatMap((o) => [o, { ...o, id: `${o.id}-duplicate` }]);
    expect(evaluateExplanationForecasts(f, sessions(duplicates), new Date('2026-10-16T12:00:00'), key)[0].outcomes).toEqual([]);
    const weekend = [item(3, 9, 'weekend', 'EXCEL', 9)];
    expect(evaluateExplanationForecasts(f, sessions(weekend), new Date('2026-10-16T12:00:00'), key)[0].outcomes).toEqual([]);
    const short = sessions([raw[0]]).map((s) => ({ ...s, durationSeconds: 300, endedAt: new Date(Date.parse(s.startedAt) + 300000).toISOString() }));
    expect(evaluateExplanationForecasts(f, short, new Date('2026-10-16T12:00:00'), key)[0].outcomes).toEqual([]);
  });
  it('entertainment predictions require later entertainment, not missing or non-entertainment days', () => {
    const r = build('added'); const f = r.explanationAnalysis!.forecasts; const key = f[0].classificationKey;
    const plain = later(false);
    expect(evaluateExplanationForecasts(f, sessions(plain), new Date('2026-10-08T12:00:00'), key)[0].outcomes).toEqual([]);
    const leisure = [2, 5, 7].map((d) => item(d, 11, 'leisure', 'netflix', 9));
    const raw = withSyntheticDesktopCollection([...plain.filter((o) => o.payload.activityState === 'active'), ...leisure]);
    const result = evaluateExplanationForecasts(f, sessions(raw), new Date('2026-10-08T12:00:00'), key, createDesktopCollectionIndex(raw, new Date('2026-10-08T12:00:00')));
    expect(result.find((f) => f.explanationId === 'added_break')?.status).toBe('supported');
    expect(result.find((f) => f.explanationId === 'displaced_work')?.status).toBe('weakened');
  });
  it('invalidates a forecast on changed classification and never restarts it with the old key', () => {
    const f = build().explanationAnalysis!.forecasts;
    const invalid = evaluateExplanationForecasts(f, sessions(later()), new Date('2026-10-08T12:00:00'), 'changed-rules');
    expect(invalid[0].status).toBe('inconclusive'); expect(invalid[0].reason).toContain('rules changed');
    expect(evaluateExplanationForecasts(invalid, sessions(later()), new Date('2026-10-08T12:00:00'), f[0].classificationKey)).toEqual(invalid);
  });
});

describe('explanation correction and provenance', () => {
  it('rejects only the explanation, keeps observations/tests/forecasts unchanged, remembers through refresh and allows undo', () => {
    const r = build(); const corrected = withExplanationFeedback(r, 'expanded_work', 'does_not_fit', now);
    expect(corrected.observationIds).toEqual(r.observationIds); expect(corrected.feedback).toBeUndefined();
    expect(corrected.explanationAnalysis?.candidates[0].tests).toEqual(r.explanationAnalysis?.candidates[0].tests);
    expect(corrected.explanationAnalysis?.forecasts).toEqual(r.explanationAnalysis?.forecasts);
    expect(corrected.explanationAnalysis?.leadingId).toBeUndefined();
    const refreshed = buildBehaviorPatterns(trace(), [device], [], [corrected], now).find((n) => n.id === r.id)!;
    expect(refreshed.explanationAnalysis?.candidates.find((c) => c.id === 'expanded_work')?.status).toBe('challenged');
    expect(withExplanationFeedback(refreshed, 'expanded_work', null, now).explanationAnalysis?.leadingId).toBe('expanded_work');
    const acceptedUntested = withExplanationFeedback(r, 'coverage_or_tasks', 'fits', now);
    expect(acceptedUntested.explanationAnalysis?.candidates.find((c) => c.id === 'coverage_or_tasks')?.status).toBe('mixed');
  });
  it('preserves current corrections and frozen forecasts against a stale refresh, but never resurrects deleted evidence', () => {
    const r = build(); const corrected = withExplanationFeedback(r, 'expanded_work', 'does_not_fit', now);
    const stale = build(); stale.explanationAnalysis!.forecasts[0].baseline[0].value = 999;
    const merged = mergePatternFeedback(stale, corrected);
    expect(merged.explanationFeedback).toEqual(corrected.explanationFeedback);
    expect(merged.explanationAnalysis?.forecasts[0].baseline).toEqual(corrected.explanationAnalysis?.forecasts[0].baseline);
    const retained = new Set(r.observationIds);
    expect(reconcileBehaviorPatterns([], [corrected], retained)[0].dormant).toBe(true);
    retained.delete(r.observationIds[0]);
    expect(reconcileBehaviorPatterns([r], [corrected], retained)).toEqual([]);
  });
});
