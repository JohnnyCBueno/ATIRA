import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { createElement } from 'react';
import { DesktopRecordingNotice } from './DesktopRecordingNotice';
import { describeDesktopRecording } from '../collectors/desktopRecordingStatus';
const { renderToStaticMarkup } = createRequire(import.meta.url)('react-dom/server') as { renderToStaticMarkup: (element: ReturnType<typeof createElement>) => string };
vi.mock('react-native', async () => {
  const { createElement } = await import('react');
  const component = (tag: string) => ({ children, style: _style, onPress: _press, accessibilityRole: _role, accessibilityState, ...props }: any) => createElement(tag, { ...props, 'aria-expanded': accessibilityState?.expanded }, children);
  return { View: component('div'), Text: component('span'), Pressable: component('button'), StyleSheet: { create: (s: unknown) => s }, Platform: { OS: 'web', select: (s: any) => s.web ?? s.default } };
});

describe('desktop recording notice', () => {
  it('keeps the state explicit when secondary metadata is collapsed', () => {
    const recording = describeDesktopRecording(undefined, { available: false, paused: false }, []);
    const html = renderToStaticMarkup(createElement(DesktopRecordingNotice, { recording, compact: true }));
    expect(html).toContain('Recording unverified'); expect(html).toContain('Recording details');
    expect(html).toContain('aria-expanded="false"'); expect(html).not.toContain('Last successful import here:');
  });
  it('shows installation-specific offline state without claiming saved history disappeared', () => {
    const recording = describeDesktopRecording({ source: 'desktop', state: 'temporarily_unavailable', detail: 'Offline', operationalState: 'offline', updatedAt: '2026-10-11T12:00:00Z', lastSyncedAt: '2026-10-01T12:00:00Z' }, { available: false, paused: false }, [], '2026-10-11T12:00:00Z');
    const html = renderToStaticMarkup(createElement(DesktopRecordingNotice, { recording }));
    expect(html).toContain('Not connected here'); expect(html).toContain('THIS INSTALLATION');
    expect(html).toContain('Last successful import here:'); expect(html).toContain('Latest saved desktop capture across this view: none');
    expect(html).not.toContain('Collecting quietly');
  });
  it('renders sampling and import freshness separately, including delayed imports', () => {
    const recording = describeDesktopRecording({ source: 'desktop', state: 'available_full', detail: 'Running', operationalState: 'collecting', updatedAt: '2026-10-11T12:00:00Z' }, { available: true, paused: false }, [], '2026-10-11T12:00:00Z');
    const html = renderToStaticMarkup(createElement(DesktopRecordingNotice, { recording }));
    expect(html).toContain('import delayed'); expect(html).toContain('Sampling verified at:');
    expect(html).toContain('Last successful import here: not verified');
  });
});
