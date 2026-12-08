import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { createElement } from 'react';
import {
  buildBodyDenominator,
  buildDigitalDenominator,
  buildLocationDenominator,
  buildSleepDenominator,
} from '../analytics/denominatorLensEngine';
import { buildDevPreviewBundle } from '../dev/devPreviewDataset';
import { ThemeProvider } from '../theme';
import { DenominatorLensView } from './DenominatorLensView';
import { TimelineBentoDashboard } from './TimelineBentoDashboard';

const { renderToStaticMarkup } = createRequire(import.meta.url)('react-dom/server') as {
  renderToStaticMarkup: (element: ReturnType<typeof createElement>) => string;
};

vi.mock('react-native', async () => {
  const { createElement } = await import('react');
  const component = (tag: string) => ({
    children,
    style: _style,
    onPress: _press,
    accessibilityRole: _role,
    accessibilityState,
    accessibilityLabel,
    placeholderTextColor: _ptc,
    onChangeText: _oct,
    onSubmitEditing: _ose,
    showsHorizontalScrollIndicator: _shsi,
    showsVerticalScrollIndicator: _svsi,
    horizontal: _h,
    contentContainerStyle: _ccs,
    numberOfLines: _nol,
    ...props
  }: any) =>
    createElement(
      tag,
      {
        ...props,
        ...(tag === 'input' ? { readOnly: true } : {}),
        'aria-label': accessibilityLabel,
        'aria-selected': accessibilityState?.selected,
      },
      children,
    );

  class AnimatedValue {
    constructor(public value: number) {}
    interpolate() { return this; }
  }

  return {
    View: component('div'),
    Text: component('span'),
    Pressable: component('button'),
    ScrollView: component('div'),
    TextInput: component('input'),
    Animated: {
      Value: AnimatedValue,
      View: component('div'),
      timing: () => ({ start: () => {} }),
      parallel: () => ({ start: () => {} }),
      spring: () => ({ start: () => {} }),
    },
    Easing: { out: () => () => 0, cubic: () => 0 },
    StyleSheet: { create: (s: unknown) => s },
    Platform: { OS: 'web', select: (s: any) => s.web ?? s.default },
  };
});

vi.mock('react-native-svg', async () => {
  const { createElement } = await import('react');
  const component = (tag: string) => ({ children, ...props }: any) => createElement(tag, props, children);
  return {
    default: component('svg'),
    Circle: component('circle'),
    Defs: component('defs'),
    G: component('g'),
    Line: component('line'),
    LinearGradient: component('linearGradient'),
    Path: component('path'),
    RadialGradient: component('radialGradient'),
    Rect: component('rect'),
    Stop: component('stop'),
    Text: component('text'),
  };
});

describe('TimelineBentoDashboard & DenominatorLensView', () => {
  const preview = buildDevPreviewBundle();
  const clustering = preview.knownPlaceClustering;
  const selectedDay = preview.days[0];

  const location = buildLocationDenominator({
    dayId: selectedDay.id,
    observations: preview.observations,
    locationSegments: preview.locationSegments,
    knownPlaceClustering: clustering,
    placeLabels: preview.placeLabels,
    devices: preview.devices,
    rules: [],
  });
  const body = buildBodyDenominator({
    dayId: selectedDay.id,
    observations: preview.observations,
    locationSegments: preview.locationSegments,
    knownPlaceClustering: clustering,
    placeLabels: preview.placeLabels,
    devices: preview.devices,
    rules: [],
  });
  const digital = buildDigitalDenominator({
    dayId: selectedDay.id,
    observations: preview.observations,
    locationSegments: preview.locationSegments,
    knownPlaceClustering: clustering,
    placeLabels: preview.placeLabels,
    devices: preview.devices,
    rules: [],
  });
  const sleep = buildSleepDenominator({
    dayId: selectedDay.id,
    observations: preview.observations,
    locationSegments: preview.locationSegments,
    knownPlaceClustering: clustering,
    placeLabels: preview.placeLabels,
    devices: preview.devices,
    rules: [],
  });

  it('renders the 3+1 Bento Dashboard cleanly in both Obsidian Dark and Alabaster Light themes', () => {
    for (const mode of ['dark', 'light'] as const) {
      const child = createElement(TimelineBentoDashboard, {
        location,
        body,
        digital,
        sleep,
        onOpenLens: vi.fn(),
      });
      const html = renderToStaticMarkup(
        createElement(ThemeProvider, { initialMode: mode, children: child }),
      );
      expect(html).toContain('Open Location Map Lens');
      expect(html).toContain('Open Body and Heart Rate Lens');
      expect(html).toContain('Open Digital Attention Lens');
      expect(html).toContain('Open Sleep Architecture Lens');
      expect(html).toContain('bpm');
      expect(html).toContain('transform="rotate(-90');
      expect(html).not.toContain('origin=');
    }
  });

  it('renders all four Denominator Lenses with cross-domain overlay controls', () => {
    const lenses = ['location', 'body', 'digital', 'sleep'] as const;
    for (const activeLens of lenses) {
      const child = createElement(DenominatorLensView, {
        activeLens,
        onChangeLens: vi.fn(),
        onClose: vi.fn(),
        days: preview.days,
        selectedDay,
        onSelectDay: vi.fn(),
        location,
        body,
        digital,
        sleep,
        onSetPlaceLabel: vi.fn(),
      });
      const html = renderToStaticMarkup(
        createElement(ThemeProvider, { initialMode: 'dark', children: child }),
      );
      expect(html).toContain('← Timeline');
      expect(html).not.toContain('Home · Home');
      if (activeLens === 'location') {
        expect(html).toContain('Exclude Home');
        expect(html).toContain('Map Heart Rate');
        expect(html).toContain('Map Digital');
      } else if (activeLens === 'body') {
        expect(html).toContain('Overlay Places');
        expect(html).toContain('Overlay Apps');
      } else if (activeLens === 'digital') {
        expect(html).toContain('Heart Rate Impact');
        expect(html).toContain('By Place');
      } else if (activeLens === 'sleep') {
        expect(html).toContain('14-Night Trend');
        expect(html).toContain('Evening Apps');
      }
    }
  });
});
