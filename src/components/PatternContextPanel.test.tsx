import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { createElement } from 'react';
import { BrowserMeaningPanel, DeviceObservationScope, PatternReadoutPanel } from './PatternContextPanel';
import { buildDigitalAudit } from '../analytics/digitalAuditEngine';
import { buildPatternReadout } from '../analytics/patternReadout';
const { renderToStaticMarkup } = createRequire(import.meta.url)('react-dom/server') as { renderToStaticMarkup: (element: ReturnType<typeof createElement>) => string };
vi.mock('react-native', async () => {
  const { createElement } = await import('react');
  const component = (tag: string) => ({ children, style: _style, onPress: _press, accessibilityRole: _role, accessibilityState, accessibilityLabel, ...props }: any) => createElement(tag, { ...props, 'aria-label': accessibilityLabel, 'aria-pressed': accessibilityState?.selected }, children);
  return { View: component('div'), Text: component('span'), Pressable: component('button'), StyleSheet: { create: (s: unknown) => s }, Platform: { OS: 'web', select: (s: any) => s.web ?? s.default } };
});
const now = new Date('2026-10-11T12:00:00Z');
const audit = buildDigitalAudit([], [], [], '30d', now);
const readout = buildPatternReadout(audit, [], [], [], now);
describe('scope and passive-first browsing presentation', () => {
  it('renders a compact scope bar with device context and latest capture', () => {
    const device = { id: 'pc', label: 'Personal PC', role: 'personal' as const, deviceClass: 'computer' as const, platform: 'windows' as const, createdAt: '', updatedAt: '' };
    const second = { ...device, id: 'work', label: 'Work laptop', role: 'work' as const };
    const html = renderToStaticMarkup(createElement(DeviceObservationScope, { devices: [device, second], selected: 'pc', onSelect: vi.fn(), latestCapture: '2026-10-01T12:00:00Z' }));
    expect(html).toContain('Personal PC · personal'); expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('Latest data:');
  });
  it('does not expose questions by default and keeps browsing panel concise', () => {
    const html = renderToStaticMarkup(createElement(BrowserMeaningPanel, { readout, audit, rules: [], integration: { available: true, paired: true, pairedAt: null, lastObservedAt: null, connectedBrowserCount: 1, browsers: [] }, onSave: vi.fn() }));
    expect(html).toContain('optional'); expect(html).not.toContain('What is ');
    expect(html).toContain('1 browser(s) paired');
  });
  it('shows a concise recording check card without erasing raw history', () => {
    const html = renderToStaticMarkup(createElement(PatternReadoutPanel, { readout: { ...readout, warnings: [{ deviceId: 'pc', deviceLabel: 'Personal PC', dayId: '2026-10-09', reason: 'Long recording.' }] } }));
    expect(html).toContain('1 day needs a recording check'); expect(html).toContain('History is kept intact'); expect(html).toContain('held out');
    expect(html).toContain('Inspect notes'); expect(html).not.toContain('Personal PC · 2026-10-09');
  });
  it('keeps flagged raw browsing totals separate from the default interpretation', () => {
    const html = renderToStaticMarkup(createElement(BrowserMeaningPanel, { readout: { ...readout, warnings: [{ deviceId: 'pc', deviceLabel: 'Personal PC', dayId: '2026-10-09', reason: 'Long recording.' }] }, audit, rules: [] }));
    expect(html).toContain('Inspect raw website totals'); expect(html).toContain('Insights exclude flagged days');
  });
});
