import { describe, expect, it } from 'vitest';
import type { DeviceRecord, LocationSegmentRecord, RawObservation } from '../data/contracts';
import type { KnownPlaceClusteringResult } from '../reconstruction/knownPlaceEngine';
import {
  buildBodyDenominator,
  buildDigitalDenominator,
  buildLocationDenominator,
  buildSleepDenominator,
} from './denominatorLensEngine';

const devices: DeviceRecord[] = [
  { id: 'pc-1', deviceClass: 'computer', platform: 'windows', label: 'Windows laptop', createdAt: '', updatedAt: '' },
  { id: 'phone-1', deviceClass: 'phone', platform: 'ios', label: 'iPhone', createdAt: '', updatedAt: '' },
];

function localIso(day: number, hour: number, minute = 0) {
  return new Date(2026, 11, day, hour, minute, 0).toISOString();
}

describe('Denominator Lens cross-mapping engine', () => {
  const dayId = '2026-12-08';
  const segments: LocationSegmentRecord[] = [
    { id: 's-home', dayId, kind: 'stay', startedAt: localIso(7, 22, 0), endedAt: localIso(8, 8, 0), durationMinutes: 600, distanceMetres: 0, confidence: 0.95, sampleCount: 10, origin: 'real', center: { latitude: 51.500, longitude: -0.100 }, points: [] },
    { id: 'j-1', dayId, kind: 'journey', startedAt: localIso(8, 8, 10), endedAt: localIso(8, 8, 40), durationMinutes: 30, distanceMetres: 3200, mode: 'walking', confidence: 0.92, sampleCount: 14, origin: 'real', points: [{ latitude: 51.500, longitude: -0.100, timestamp: localIso(8, 8, 10) }, { latitude: 51.515, longitude: -0.120, timestamp: localIso(8, 8, 40) }] },
    { id: 's-work', dayId, kind: 'stay', startedAt: localIso(8, 9, 0), endedAt: localIso(8, 17, 0), durationMinutes: 480, distanceMetres: 0, confidence: 0.95, sampleCount: 12, origin: 'real', center: { latitude: 51.515, longitude: -0.120 }, points: [] },
    { id: 's-gym', dayId, kind: 'stay', startedAt: localIso(8, 18, 0), endedAt: localIso(8, 19, 0), durationMinutes: 60, distanceMetres: 0, confidence: 0.95, sampleCount: 8, origin: 'real', center: { latitude: 51.530, longitude: -0.140 }, points: [] },
  ];

  const clustering: KnownPlaceClusteringResult = {
    places: [
      { id: 'p-home', label: 'Place A', center: { latitude: 51.500, longitude: -0.100 }, radiusMetres: 80, visitCount: 10, dayCount: 10, totalMinutes: 6000, firstSeenAt: '', lastSeenAt: '', confidence: 0.95, origin: 'real' },
      { id: 'p-work', label: 'Place B', center: { latitude: 51.515, longitude: -0.120 }, radiusMetres: 80, visitCount: 8, dayCount: 8, totalMinutes: 3840, firstSeenAt: '', lastSeenAt: '', confidence: 0.95, origin: 'real' },
      { id: 'p-gym', label: 'Place C', center: { latitude: 51.530, longitude: -0.140 }, radiusMetres: 80, visitCount: 4, dayCount: 4, totalMinutes: 240, firstSeenAt: '', lastSeenAt: '', confidence: 0.95, origin: 'real' },
    ],
    assignments: [
      { segmentId: 's-home', placeId: 'p-home' },
      { segmentId: 's-work', placeId: 'p-work' },
      { segmentId: 's-gym', placeId: 'p-gym' },
    ],
  };

  const observations: RawObservation[] = [
    { id: 'sl-1', source: 'health', kind: 'health_sample', startedAt: localIso(7, 23, 15), endedAt: localIso(8, 7, 0), capturedAt: localIso(8, 7, 0), quality: 0.95, payload: { metric: 'sleep', durationMinutes: 465, sleepQuality: 84, deepMinutes: 95, remMinutes: 90, lightMinutes: 265, awakeMinutes: 15 } },
    { id: 'hr-sl', source: 'health', kind: 'health_sample', startedAt: localIso(8, 3, 0), capturedAt: localIso(8, 3, 0), quality: 1, payload: { metric: 'heart_rate', bpm: 51 } },
    { id: 'hr-w1', source: 'health', kind: 'health_sample', startedAt: localIso(8, 10, 0), capturedAt: localIso(8, 10, 0), quality: 1, payload: { metric: 'heart_rate', bpm: 67 } },
    { id: 'hr-w2', source: 'health', kind: 'health_sample', startedAt: localIso(8, 11, 15), capturedAt: localIso(8, 11, 15), quality: 1, payload: { metric: 'heart_rate', bpm: 86 } },
    { id: 'hr-w3', source: 'health', kind: 'health_sample', startedAt: localIso(8, 14, 0), capturedAt: localIso(8, 14, 0), quality: 1, payload: { metric: 'heart_rate', bpm: 68 } },
    { id: 'hr-g1', source: 'health', kind: 'health_sample', startedAt: localIso(8, 18, 20), capturedAt: localIso(8, 18, 20), quality: 1, payload: { metric: 'heart_rate', bpm: 136 } },
    { id: 'hr-g2', source: 'health', kind: 'health_sample', startedAt: localIso(8, 18, 45), capturedAt: localIso(8, 18, 45), quality: 1, payload: { metric: 'heart_rate', bpm: 142 } },
    { id: 'wo-1', source: 'health', kind: 'health_sample', startedAt: localIso(8, 18, 10), endedAt: localIso(8, 18, 55), capturedAt: localIso(8, 18, 55), quality: 0.95, payload: { metric: 'workout', workoutType: 'strength', durationMinutes: 45, averageHeartRate: 139 } },
    { id: 'pc-code', deviceId: 'pc-1', source: 'desktop', kind: 'desktop_foreground', startedAt: localIso(8, 9, 30), endedAt: localIso(8, 11, 0), capturedAt: localIso(8, 11, 0), quality: 1, payload: { application: 'VS Code', activityState: 'active', interactiveSeconds: 5100, passiveSeconds: 300 } },
    { id: 'pc-call', deviceId: 'pc-1', source: 'desktop', kind: 'desktop_foreground', startedAt: localIso(8, 11, 0), endedAt: localIso(8, 11, 45), capturedAt: localIso(8, 11, 45), quality: 1, payload: { application: 'Zoom', activityState: 'active', interactiveSeconds: 2000, passiveSeconds: 700 } },
    { id: 'ph-yt', deviceId: 'phone-1', source: 'phone', kind: 'app_foreground', startedAt: localIso(7, 22, 0), endedAt: localIso(7, 22, 40), capturedAt: localIso(7, 22, 40), quality: 0.85, payload: { application: 'YouTube', activityState: 'passive' } },
  ];

  const baseInput = {
    dayId,
    observations,
    locationSegments: segments,
    knownPlaceClustering: clustering,
    devices,
    placeLabels: { 'p-home': 'Home', 'p-work': 'Studio', 'p-gym': 'Gym' },
  };

  it('builds Location Denominator with auto-detected Home, HR heat, and Digital usage mapped onto places', () => {
    const loc = buildLocationDenominator(baseInput);
    expect(loc.homePlaceId).toBe('p-home');
    expect(loc.dayDistanceKm).toBe(3.2);
    expect(loc.dayTrails).toHaveLength(1);

    const gym = loc.places.find((p) => p.placeId === 'p-gym')!;
    expect(gym.label).toBe('Gym');
    expect(gym.isHome).toBe(false);
    expect(gym.medianHrBpm).toBe(139);
    expect(gym.hrDeltaBpm).toBeGreaterThan(50);

    const studio = loc.places.find((p) => p.placeId === 'p-work')!;
    expect(studio.topAppName).toBe('VS Code');
    expect(studio.digitalMinutes).toBeGreaterThanOrEqual(130);
  });

  it('builds Body/HR Denominator with 24h curve, Place bands, seated App spike callout, and Sleep context', () => {
    const body = buildBodyDenominator(baseInput);
    expect(body.restingBpm).toBe(68);
    expect(body.peakBpm).toBe(142);
    expect(body.points.some((p) => p.zone === 'sleep')).toBe(true);
    expect(body.points.some((p) => p.zone === 'peak')).toBe(true);
    expect(body.workouts).toHaveLength(1);
    expect(body.placeBands.length).toBeGreaterThanOrEqual(2);
    expect(body.appCallouts.some((c) => c.appName === 'Zoom' && c.deltaBpm >= 10)).toBe(true);
    expect(body.sleepContext?.qualityScore).toBe(84);
  });

  it('builds Digital Attention Denominator with honest Attention Score and Place/HR cross-mapping', () => {
    const digital = buildDigitalDenominator(baseInput);
    expect(digital.totalMinutes).toBe(135);
    expect(digital.attentionScore).toBeGreaterThanOrEqual(70);
    expect(digital.attentionLabel).toBe('Deep focus');
    expect(digital.apps[0].appName).toBe('VS Code');
    expect(digital.apps[0].topPlaceLabel).toBe('Studio');
  });

  it('builds Sleep Denominator with hypnogram stages and previous-evening YouTube overlay', () => {
    const sleep = buildSleepDenominator(baseInput);
    expect(sleep.night?.durationMinutes).toBe(465);
    expect(sleep.night?.qualityScore).toBe(84);
    expect(sleep.night?.stages.map((s) => s.stage)).toEqual(['deep', 'rem', 'core', 'awake']);
    expect(sleep.previousEveningApps[0]?.appName).toBe('YouTube');
    expect(sleep.previousEveningApps[0]?.minutes).toBe(40);
  });
});
