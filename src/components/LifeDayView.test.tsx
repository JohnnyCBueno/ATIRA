import { describe, expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';
import { createElement } from 'react';
import type { LifeDayFusion } from '../reconstruction/lifeChaptersEngine';
import { LifeDayView } from './LifeDayView';

const { renderToStaticMarkup } = createRequire(import.meta.url)('react-dom/server') as {
  renderToStaticMarkup: (element: ReturnType<typeof createElement>) => string;
};

vi.mock('react-native', async () => {
  const { createElement } = await import('react');
  const component = (tag: string) => ({ children, style: _style, onPress: _press, accessibilityRole: _role, accessibilityState, placeholderTextColor: _ptc, onChangeText: _oct, onSubmitEditing: _ose, ...props }: any) =>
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

describe('LifeDayView', () => {
  it('renders the 24-hour rhythm ribbon and chronological Life Chapters cleanly', () => {
    const fusion: LifeDayFusion = {
      dayId: '2026-12-08',
      observedSources: ['location', 'health', 'desktop'],
      summary: {
        sleep: { startedAt: '2026-12-07T23:00:00Z', endedAt: '2026-12-08T06:40:00Z', durationMinutes: 460, qualityScore: 86 },
        awakeHeartRateMedianBpm: 68,
        hrvMedianMs: 54,
        stepsTotal: 8400,
        movementKm: 4.5,
        workoutMinutes: 45,
        workoutCount: 1,
        digitalByDevice: [{ deviceId: 'pc-1', deviceLabel: 'Windows laptop', source: 'desktop', totalMinutes: 210, handsOnShare: 82, topApps: [{ appId: 'vscode', appName: 'VS Code', minutes: 150 }] }],
      },
      chapters: [
        {
          id: 'ch-1',
          kind: 'stay',
          title: 'Gym',
          startedAt: '2026-12-08T18:00:00Z',
          endedAt: '2026-12-08T19:00:00Z',
          durationMinutes: 60,
          placeId: 'p-gym',
          placeLabel: 'Gym',
          isUnnamedPlace: false,
          digitalBreakdown: [],
          totalDigitalMinutes: 0,
          heartRate: { medianBpm: 126, peakBpm: 145, sampleCount: 12, deltaFromAwakeBaselineBpm: 58 },
          workouts: [{ workoutType: 'strength', durationMinutes: 45, averageHeartRate: 126 }],
          observationIds: ['w1'],
        },
      ],
      tracks: {
        places: [{ startMinute: 1080, endMinute: 1140, label: 'Gym', kind: 'stay', placeId: 'p-gym' }],
        digital: [{ startMinute: 540, endMinute: 750, deviceId: 'pc-1', deviceLabel: 'Windows laptop', appName: 'VS Code', source: 'desktop' }],
        health: [{ startMinute: 0, endMinute: 400, kind: 'sleep', label: 'Sleep', value: 460 }],
      },
    };

    const html = renderToStaticMarkup(createElement(LifeDayView, { fusion }));
    expect(html).toContain('24-hour rhythm');
    expect(html).toContain('Sleep');
    expect(html).toContain('Places');
    expect(html).toContain('Screen');
    expect(html).toContain('Exertion');
    expect(html).toContain('Chapters');
    expect(html).toContain('Gym');
    expect(html).toContain('+58');
  });
});
