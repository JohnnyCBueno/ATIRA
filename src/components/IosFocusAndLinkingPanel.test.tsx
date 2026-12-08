import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { createElement } from 'react';
import { addLinkedIosAppSlot, createDefaultIosFocusConfig, startQuickFocusSession, upsertFocusSchedule } from '../focus/iosFocusModel';
import { IosFocusAndLinkingPanel } from './IosFocusAndLinkingPanel';

const { renderToStaticMarkup } = createRequire(import.meta.url)('react-dom/server') as {
  renderToStaticMarkup: (element: ReturnType<typeof createElement>) => string;
};

vi.mock('react-native', async () => {
  const { createElement } = await import('react');
  const component = (tag: string) => ({ children, style: _style, onPress: _press, accessibilityRole: _role, accessibilityLabel: _label, accessibilityState, placeholderTextColor: _ptc, onChangeText: _oct, onSubmitEditing: _ose, ...props }: any) =>
    createElement(tag, { ...props, ...(tag === 'input' ? { readOnly: true } : {}), 'aria-expanded': accessibilityState?.expanded }, children);
  return {
    View: component('div'),
    Text: component('span'),
    Pressable: component('button'),
    TextInput: component('input'),
    StyleSheet: { create: (s: unknown) => s },
    Platform: { OS: 'web', select: (s: any) => s.web ?? s.default },
  };
});

describe('IosFocusAndLinkingPanel', () => {
  it('renders the 20-schedule Apple budget, starter app picker, and quick Focus options honestly on desktop', () => {
    const config = createDefaultIosFocusConfig(new Date('2026-12-07T10:00:00.000Z'));
    const html = renderToStaticMarkup(createElement(IosFocusAndLinkingPanel, { config, onSaveConfig: () => {} }));
    expect(html).toContain('PLANNING MODE · SYNCS TO IPHONE');
    expect(html).toContain('8 / 20 slots used · 12 free');
    expect(html).toContain('Pick your top 8–12 habit-shaping apps');
    expect(html).toContain('Instagram');
    expect(html).toContain('Zero Shortcuts');
    expect(html).toContain('Deep work');
    expect(html).toContain('Evening wind-down');
  });

  it('renders linked app ladders, updated schedule budget, and active Focus session banner', () => {
    const now = new Date();
    let config = createDefaultIosFocusConfig(now);
    config = addLinkedIosAppSlot(config, { label: 'YouTube', intent: 'wind_down' }, now).config;
    const ytId = config.linkedSlots[0].id;
    config = upsertFocusSchedule(config, { ...config.schedules[0], enabled: true, targetSlotIds: [ytId] }, now).config;
    config = startQuickFocusSession(config, { label: 'Flow block', durationMinutes: 45, mode: 'shield_block', targetSlotIds: [ytId] }, now);

    const html = renderToStaticMarkup(createElement(IosFocusAndLinkingPanel, { config, onSaveConfig: () => {} }));
    expect(html).toContain('9 / 20 slots used · 11 free');
    expect(html).toContain('1 / 12');
    expect(html).toContain('SHIELD ACTIVE');
    expect(html).toContain('Flow block');
    expect(html).toContain('5m · 10m · 20m · 35m · 60m · 90m · 120m');
    expect(html).toContain('End early');
  });
});
