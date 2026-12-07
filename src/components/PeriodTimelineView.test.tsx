import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { createElement } from 'react';
import { buildPeriodReadout } from '../analytics/periodReadout';
import type { DeviceRecord, RawObservation } from '../data/contracts';
import { PeriodTimelineView } from './PeriodTimelineView';
const { renderToStaticMarkup } = createRequire(import.meta.url)('react-dom/server') as { renderToStaticMarkup: (element: ReturnType<typeof createElement>) => string };
vi.mock('react-native', async () => {
  const { createElement } = await import('react');
  const component = (tag: string) => ({ children, style: _style, onPress: _press, accessible: _accessible, accessibilityRole: _role, accessibilityState, accessibilityLabel, ...props }: any) => createElement(tag, { ...props, 'aria-label': accessibilityLabel, 'aria-selected': accessibilityState?.selected }, children);
  return { View: component('div'), Text: component('span'), Pressable: component('button'), StyleSheet: { create: (s: unknown) => s }, Platform: { OS: 'web', select: (s: any) => s.web ?? s.default } };
});
vi.mock('react-native-svg', async () => {
  const { createElement } = await import('react');
  const component = (tag: string) => ({ children, ...props }: any) => createElement(tag, props, children);
  return { default: component('svg'), Circle: component('circle'), G: component('g'), Line: component('line'), Path: component('path') };
});
const device: DeviceRecord = { id: 'pc', label: 'Personal PC', platform: 'windows', deviceClass: 'computer', createdAt: '', updatedAt: '' };
const source: RawObservation = { id: 'record', deviceId: 'pc', source: 'desktop', kind: 'desktop_foreground', startedAt: '2026-10-10T09:00:00Z', endedAt: '2026-10-10T10:00:00Z', capturedAt: '2026-10-10T10:00:00Z', quality: 1, payload: { application: 'ChatGPT', activityState: 'active', sampleCount: 720 } };
const now = new Date('2026-10-11T12:00:00Z');
function html(records: RawObservation[], scale: 'week' | 'month' = 'week') {
  return renderToStaticMarkup(createElement(PeriodTimelineView, { readout: buildPeriodReadout(records, [device], [], scale, '2026-10-11', now), devices: [device], selectedDeviceId: null, onAnchor: vi.fn(), onLatest: vi.fn(), onDay: vi.fn(), onDevice: vi.fn() }));
}
describe('period presentation', () => {
  it('qualifies the scope and keeps evidence collapsed and missing dates explicit', () => {
    const output = html([source]);
    expect(output).toContain('All recorded computers'); expect(output).toContain('1 of 7 elapsed calendar dates');
    expect(output).toContain('not your whole life'); expect(output).toContain('no recorded evidence, not proven inactivity');
    expect(output).toContain('AI tools led'); expect(output).toContain('aria-expanded="false"'); expect(output).not.toContain('supporting observations.');
  });
  it('marks review dates without allowing suspect records to drive the narrative', () => {
    const output = html([source, { ...source, id: 'overlap', payload: { ...source.payload, application: 'winword' } }]);
    expect(output).toContain('These recordings need review'); expect(output).toContain('recording review needed');
    expect(output).not.toContain('AI tools led'); expect(output).not.toContain('The tools behind the story');
  });
  it('renders a real calendar with future dates and no manufactured zero activity score', () => {
    const output = html([], 'month'); expect(output).toContain('Current month'); expect(output).toContain('future date');
    expect(output).toContain('No computer activity captured here yet'); expect(output).not.toContain('forced stories');
    expect(output).not.toContain('0m</span>');
  });
  it('includes accessible composition labels alongside numeric durations', () => {
    const output = html([source]); expect(output).toContain('Captured tool composition: AI tools 100 percent');
    expect(output).toContain('1h · 100%'); expect(output).toContain('Why these period insights?');
    expect(output).toContain('transform="rotate(-90 69 69)"'); expect(output).not.toContain('transform-origin');
  });
});
