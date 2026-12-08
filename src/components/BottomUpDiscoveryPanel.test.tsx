import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { createElement } from 'react';
import { BottomUpDiscoveryPanel } from './BottomUpDiscoveryPanel';
import type { BottomUpDiscoveryResult } from '../ontology/bottomUpDiscoveryEngine';

const { renderToStaticMarkup } = createRequire(import.meta.url)('react-dom/server') as {
  renderToStaticMarkup: (element: ReturnType<typeof createElement>) => string;
};

vi.mock('react-native', async () => {
  const { createElement } = await import('react');
  const component = (tag: string) => ({ children, style: _style, onPress: _press, accessibilityRole: _role, accessibilityState, ...props }: any) =>
    createElement(tag, { ...props, 'aria-expanded': accessibilityState?.expanded }, children);
  return { View: component('div'), Text: component('span'), Pressable: component('button'), StyleSheet: { create: (s: unknown) => s }, Platform: { OS: 'web', select: (s: any) => s.web ?? s.default } };
});

vi.mock('react-native-svg', async () => {
  const { createElement } = await import('react');
  const component = (tag: string) => ({ children, ...props }: any) => createElement(tag, props, children);
  return {
    default: component('svg'),
    Circle: component('circle'),
    Defs: component('defs'),
    LinearGradient: component('linearGradient'),
    Path: component('path'),
    RadialGradient: component('radialGradient'),
    Rect: component('rect'),
    Stop: component('stop'),
  };
});

describe('BottomUpDiscoveryPanel', () => {
  it('renders nothing when there are no cross-domain discoveries or prompts', () => {
    const empty: BottomUpDiscoveryResult = { discoveries: [], learningPrompts: [], observedDomains: ['digital'], featureCount: 0, evaluatedPairCount: 0 };
    expect(renderToStaticMarkup(createElement(BottomUpDiscoveryPanel, { result: empty }))).toBe('');
  });

  it('renders cross-domain discoveries with maturity badges and keeps pull-only prompts collapsed by default', () => {
    const result: BottomUpDiscoveryResult = {
      observedDomains: ['location', 'health', 'digital'],
      featureCount: 8,
      evaluatedPairCount: 24,
      discoveries: [{
        id: 'd1',
        primitive: 'place_signature',
        maturity: 'early_signal',
        title: 'Place 3 pushes your heart rate +48 bpm above baseline.',
        summary: 'Across 4 visits, heart rate averages 114 bpm vs. 66 bpm elsewhere.',
        coachingNote: 'Matches a physical exertion routine.',
        domains: ['location', 'health', 'digital'],
        sampleCount: 4,
        daySpan: 6,
        strengthScore: 12,
        evidence: ['4 of 4 visits elevated.'],
        alternatives: ['Could also be heat or caffeine.'],
        observationIds: ['h1', 'h2'],
        subjectKey: 'place:3:hr',
      }],
      learningPrompts: [{
        id: 'p1',
        kind: 'name_place',
        priority: 90,
        question: 'What is Place 3?',
        context: 'Elevated HR across 4 visits.',
        targetId: 'place-3',
        suggestedLabels: ['Gym', 'Workout spot'],
      }],
    };
    const html = renderToStaticMarkup(createElement(BottomUpDiscoveryPanel, { result }));
    expect(html).toContain('Cross-domain discoveries');
    expect(html).toContain('EARLY SIGNAL · WATCHING');
    expect(html).toContain('Place 3 pushes your heart rate +48 bpm');
    expect(html).toContain('Spot on');
    expect(html).toContain('Off base');
    expect(html).toContain('Help ATIRA learn faster (1)');
    // Pull-only prompts must remain closed until the user chooses to explore them
    expect(html).not.toContain('What is Place 3?');
  });
});
