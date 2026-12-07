import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { createElement } from 'react';
import { buildDayReadout } from '../analytics/dayReadout';
import type { DeviceRecord, RawObservation } from '../data/contracts';
import { DayReadoutPanel } from './DayReadoutPanel';
import { PurposeContextEditor } from './PurposeContextEditor';
const { renderToStaticMarkup } = createRequire(import.meta.url)('react-dom/server') as { renderToStaticMarkup: (element: ReturnType<typeof createElement>) => string };
vi.mock('react-native', async () => {
  const { createElement } = await import('react');
  const component = (tag: string) => ({ children, style: _style, onPress: _press, accessible: _accessible, accessibilityRole: _role, accessibilityState, accessibilityLabel, ...props }: any) => createElement(tag, { ...props, 'aria-label': accessibilityLabel, 'aria-expanded': accessibilityState?.expanded }, children);
  return { View: component('div'), Text: component('span'), Pressable: component('button'), StyleSheet: { create: (s: unknown) => s }, Platform: { OS: 'web', select: (s: any) => s.web ?? s.default } };
});
vi.mock('react-native-svg', async () => {
  const { createElement } = await import('react');
  const component = (tag: string) => ({ children, ...props }: any) => createElement(tag, props, children);
  return { default: component('svg'), Rect: component('rect'), Line: component('line'), Text: component('text') };
});
const device: DeviceRecord = { id: 'pc', label: 'Personal PC', role: 'personal', platform: 'windows', deviceClass: 'computer', createdAt: '', updatedAt: '' };
const source: RawObservation = { id: 'record', deviceId: 'pc', source: 'desktop', kind: 'desktop_foreground', startedAt: '2026-10-10T09:00:00Z', endedAt: '2026-10-10T10:00:00Z', capturedAt: '2026-10-10T10:00:00Z', quality: 1, payload: { application: 'ChatGPT', activityState: 'active', sampleCount: 720 } };
const day = buildDayReadout([source], [device], [], '2026-10-10', new Date('2026-10-11T12:00:00Z'));
describe('day readout and optional context presentation', () => {
  it('leads with a computer-qualified insight and an explicitly unknown gap', () => {
    const html = renderToStaticMarkup(createElement(DayReadoutPanel, { readout: day }));
    expect(html).toContain('AI tools dominated'); expect(html).toContain('not your whole day');
    expect(html).toContain('blank areas are unknown'); expect(html).toContain('Explore captured sessions (1)');
    expect(html).toContain('aria-expanded="false"'); expect(html).not.toContain('supporting observations.');
  });
  it('keeps optional purpose questions closed until invited', () => {
    const html = renderToStaticMarkup(createElement(PurposeContextEditor, { deviceId: 'pc', applicationId: 'chatgpt', name: 'ChatGPT', onSavePurpose: vi.fn() }));
    expect(html).toContain('Clarify usual purpose'); expect(html).toContain('optional');
    expect(html).not.toContain('What do you usually use'); expect(html).not.toContain('Mixed / varies');
  });
  it('omits the correction control without a persistence callback', () => {
    expect(renderToStaticMarkup(createElement(PurposeContextEditor, { deviceId: 'pc', applicationId: 'chatgpt', name: 'ChatGPT' }))).toBe('');
  });
  it('withholds interpretations from questionable recordings while keeping exploration', () => {
    const readout = buildDayReadout([source, { ...source, id: 'overlap', payload: { ...source.payload, application: 'chrome' } }], [device], [], '2026-10-10', new Date('2026-10-11T12:00:00Z'));
    const html = renderToStaticMarkup(createElement(DayReadoutPanel, { readout }));
    expect(html).toContain('closer look'); expect(html).toContain('Overlapping'); expect(html).toContain('Explore captured sessions (2)');
    expect(html).not.toContain('browser time has an active'); expect(html).not.toContain('dominated this computer');
  });
  it('does not present a manufactured readout for an empty day', () => {
    expect(renderToStaticMarkup(createElement(DayReadoutPanel, { readout: { ...day, devices: [] } }))).toBe('');
  });
});
