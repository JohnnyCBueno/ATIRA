import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { createElement } from 'react';
import type { PatternRecord } from '../analytics/behaviorPatterns';
import { ExplanationReview } from './ExplanationReview';
// React DOM is already a runtime dependency; use its narrow test-only surface
// without introducing a production dependency just for server-render QA.
const { renderToStaticMarkup } = createRequire(import.meta.url)('react-dom/server') as { renderToStaticMarkup: (element: ReturnType<typeof createElement>) => string };

vi.mock('react-native', async () => {
  const { createElement } = await import('react');
  const component = (tag: string) => ({ children, style: _style, onPress: _onPress, accessibilityRole: _role, accessibilityState, accessibilityLabel, ...props }: any) => createElement(tag, { ...props, 'aria-label': accessibilityLabel, 'aria-pressed': accessibilityState?.selected }, children);
  return { View: component('div'), Text: component('span'), Pressable: component('button'), StyleSheet: { create: (s: unknown) => s }, Platform: { OS: 'web', select: (s: any) => s.web ?? s.default } };
});
const record: PatternRecord = {
  id: 'r', family: 'device_context', deviceId: 'pc', engineVersion: 5, revision: 1, fingerprint: 'f', title: 'Late work', summary: 'Recorded pattern', maturity: 'emerging', sampleDays: 9, firstSeenAt: '2026-10-01T12:00:00Z', updatedAt: '2026-10-01T12:00:00Z', observationIds: ['a'], reasoning: [], alternatives: [],
  explanationAnalysis: { ruleVersion: 'device-explanations-1', leadingId: 'shifted_schedule', limitations: ['No claim of home presence.'], candidates: [{ id: 'shifted_schedule', title: 'Later schedule', assertion: 'Work moved later rather than expanded.', status: 'supported', nextCheck: 'Watch later starts.', tests: [{ id: 'one', statement: 'A later start repeated.', result: 'supports', observationIds: ['a'] }] }], forecasts: [{ id: 'forecast', explanationId: 'shifted_schedule', deviceId: 'pc', createdAt: '2026-10-01T12:00:00Z', expiresAt: '2026-10-15T12:00:00Z', classificationKey: 'key', metric: 'work_start_minutes', direction: 'higher', margin: 60, condition: 'any_matching_weekday', baseline: [], baselineObservationIds: ['a'], statement: 'Work should start later.', outcomes: [{ day: '2026-10-02', value: 660, baselineValue: 540, result: 'supports', observationIds: ['a'] }], status: 'pending' }] },
};
describe('explanation review rendering', () => {
  it('shows collection windows and why a later day was skipped without labelling gaps as idle', () => {
    const assessment = { deviceId: 'pc', startedAt: '2026-10-02T09:00:00Z', endedAt: '2026-10-02T18:00:00Z', status: 'partial' as const, expectedSeconds: 32400, activeSeconds: 7200, idleSeconds: 3600, lockedSeconds: 3600, unknownSeconds: 0, unverifiedSeconds: 0, missingSeconds: 18000, knownPercent: 44.4, largestUncertainGapSeconds: 18000, observationIds: ['a'] };
    const limited: PatternRecord = { ...record, explanationAnalysis: { ...record.explanationAnalysis!, leadingId: 'coverage_or_tasks', candidates: [{ id: 'coverage_or_tasks', title: 'Collection limits this comparison', assertion: 'Collection is incomplete.', status: 'supported', tests: [], nextCheck: 'Wait for captured matching days.' }, ...record.explanationAnalysis!.candidates], collection: { historical: [assessment], recent: [{ day: '2026-10-02', assessment, adequateHistoricalDays: 0 }] }, forecasts: [{ ...record.explanationAnalysis!.forecasts[0], skippedDays: [{ day: '2026-10-02', reason: 'Incomplete collection.', assessment }] }] } };
    const html = renderToStaticMarkup(createElement(ExplanationReview, { record: limited, expanded: true, busy: false, onFeedback: vi.fn() }));
    expect(html).toContain('COLLECTION-LIMITED COMPARISON'); expect(html).toContain('comparison windows only');
    expect(html).toContain('120 min idle/locked'); expect(html).toContain('300 min missing');
    expect(html).toContain('Not scored as success or failure'); expect(html).toContain('0 usable earlier weekday matches');
  });
  it('shows the direct leader without exposing all technical detail until expanded', () => {
    const html = renderToStaticMarkup(createElement(ExplanationReview, { record, expanded: false, busy: false, onFeedback: vi.fn() }));
    expect(html).toContain('WORKING EXPLANATION'); expect(html).toContain('Work moved later'); expect(html).not.toContain('Later-data check');
  });
  it('shows evidence, a readable predicted start time, accessible correction labels and busy controls', () => {
    const html = renderToStaticMarkup(createElement(ExplanationReview, { record, expanded: true, busy: true, onFeedback: vi.fn() }));
    expect(html).toContain('11:00 vs 09:00 baseline'); expect(html).toContain('A later start repeated'); expect(html).toContain('1/3 days');
    expect(html).toContain('aria-label="Does not fit: Later schedule"'); expect(html).toContain('disabled=""'); expect(html).toContain('not proof of its cause');
  });
});
