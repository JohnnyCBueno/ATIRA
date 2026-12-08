import { describe, expect, it } from 'vitest';
import type { DeviceRecord, LocationSegmentRecord, RawObservation } from '../data/contracts';
import type { KnownPlaceClusteringResult } from './knownPlaceEngine';
import { buildLifeDayFusion } from './lifeChaptersEngine';

const devices: DeviceRecord[] = [
  { id: 'pc-1', deviceClass: 'computer', platform: 'windows', label: 'Windows laptop', createdAt: '', updatedAt: '' },
  { id: 'phone-1', deviceClass: 'phone', platform: 'ios', label: 'iPhone', createdAt: '', updatedAt: '' },
];

function localIso(year: number, month: number, day: number, hour: number, minute = 0) {
  return new Date(year, month - 1, day, hour, minute, 0).toISOString();
}

describe('Unified Life Chapters day fusion engine', () => {
  it('fuses Sleep, Location stays/journeys, custom place labels, Health HR/workouts, and Phone/Laptop usage into chapters and 24h tracks', () => {
    const dayId = '2026-12-08';
    const segments: LocationSegmentRecord[] = [
      {
        id: 'seg-office',
        dayId,
        kind: 'stay',
        startedAt: localIso(2026, 12, 8, 9, 0),
        endedAt: localIso(2026, 12, 8, 17, 0),
        durationMinutes: 480,
        distanceMetres: 0,
        confidence: 0.95,
        sampleCount: 15,
        origin: 'real',
        points: [],
      },
      {
        id: 'seg-commute',
        dayId,
        kind: 'journey',
        startedAt: localIso(2026, 12, 8, 17, 5),
        endedAt: localIso(2026, 12, 8, 17, 35),
        durationMinutes: 30,
        distanceMetres: 4200,
        mode: 'walking',
        confidence: 0.92,
        sampleCount: 20,
        origin: 'real',
        points: [],
      },
      {
        id: 'seg-gym',
        dayId,
        kind: 'stay',
        startedAt: localIso(2026, 12, 8, 18, 0),
        endedAt: localIso(2026, 12, 8, 19, 0),
        durationMinutes: 60,
        distanceMetres: 0,
        confidence: 0.95,
        sampleCount: 8,
        origin: 'real',
        points: [],
      },
    ];

    const clustering: KnownPlaceClusteringResult = {
      places: [
        { id: 'place-office', label: 'Place 2', center: { latitude: 51.5, longitude: -0.1 }, radiusMetres: 100, visitCount: 10, dayCount: 10, totalMinutes: 4800, firstSeenAt: '', lastSeenAt: '', confidence: 0.95, origin: 'real' },
        { id: 'place-gym', label: 'Place 3', center: { latitude: 51.52, longitude: -0.11 }, radiusMetres: 100, visitCount: 5, dayCount: 5, totalMinutes: 300, firstSeenAt: '', lastSeenAt: '', confidence: 0.95, origin: 'real' },
      ],
      assignments: [
        { segmentId: 'seg-office', placeId: 'place-office' },
        { segmentId: 'seg-gym', placeId: 'place-gym' },
      ],
    };

    const observations: RawObservation[] = [
      // Sleep waking up on 2026-12-08
      { id: 'sleep-1', source: 'health', kind: 'health_sample', startedAt: localIso(2026, 12, 7, 23, 0), endedAt: localIso(2026, 12, 8, 7, 0), capturedAt: localIso(2026, 12, 8, 7, 0), quality: 0.95, payload: { metric: 'sleep', durationMinutes: 480, sleepQuality: 88, deepMinutes: 100, remMinutes: 95 } },
      // Overnight sleep HR (52 bpm) — must NOT drag down awake HR baseline!
      { id: 'hr-sl', source: 'health', kind: 'health_sample', startedAt: localIso(2026, 12, 8, 3, 0), capturedAt: localIso(2026, 12, 8, 3, 0), quality: 1, payload: { metric: 'heart_rate', bpm: 52 } },
      // Awake office HR (~68 bpm) + Gym HR (~132 bpm) + Workout inside Gym
      { id: 'hr-off1', source: 'health', kind: 'health_sample', startedAt: localIso(2026, 12, 8, 10, 0), capturedAt: localIso(2026, 12, 8, 10, 0), quality: 1, payload: { metric: 'heart_rate', bpm: 68 } },
      { id: 'hr-off2', source: 'health', kind: 'health_sample', startedAt: localIso(2026, 12, 8, 14, 0), capturedAt: localIso(2026, 12, 8, 14, 0), quality: 1, payload: { metric: 'heart_rate', bpm: 70 } },
      { id: 'hr-gym', source: 'health', kind: 'health_sample', startedAt: localIso(2026, 12, 8, 18, 25), capturedAt: localIso(2026, 12, 8, 18, 25), quality: 1, payload: { metric: 'heart_rate', bpm: 132 } },
      { id: 'wo-1', source: 'health', kind: 'health_sample', startedAt: localIso(2026, 12, 8, 18, 10), endedAt: localIso(2026, 12, 8, 18, 55), capturedAt: localIso(2026, 12, 8, 18, 55), quality: 0.95, payload: { metric: 'workout', workoutType: 'strength', durationMinutes: 45, averageHeartRate: 132 } },
      // Laptop & iPhone activity inside Office
      { id: 'pc-code', deviceId: 'pc-1', source: 'desktop', kind: 'desktop_foreground', startedAt: localIso(2026, 12, 8, 9, 30), endedAt: localIso(2026, 12, 8, 11, 30), capturedAt: localIso(2026, 12, 8, 11, 30), quality: 1, payload: { application: 'VS Code', activityState: 'active', interactiveSeconds: 6600, passiveSeconds: 600 } },
      { id: 'ph-ig', deviceId: 'phone-1', source: 'phone', kind: 'app_foreground', startedAt: localIso(2026, 12, 8, 12, 15), endedAt: localIso(2026, 12, 8, 12, 30), capturedAt: localIso(2026, 12, 8, 12, 30), quality: 0.85, payload: { application: 'Instagram', activityState: 'active' } },
    ];

    const fusion = buildLifeDayFusion({
      dayId,
      observations,
      locationSegments: segments,
      knownPlaceClustering: clustering,
      devices,
      placeLabels: { 'place-gym': 'Gym' },
    });

    expect(fusion.observedSources).toEqual(['location', 'health', 'desktop', 'phone']);
    expect(fusion.summary.sleep?.durationMinutes).toBe(480);
    expect(fusion.summary.sleep?.qualityScore).toBe(88);
    expect(fusion.summary.awakeHeartRateMedianBpm).toBe(69); // sleep 52 bpm & workout 132 bpm excluded
    expect(fusion.summary.movementKm).toBe(4.2);
    expect(fusion.summary.workoutCount).toBe(1);
    expect(fusion.summary.digitalByDevice).toHaveLength(2);

    // 4 chapters: Sleep -> Place 2 (unnamed!) -> Walk -> Gym (custom named, with workout nested inside!)
    expect(fusion.chapters.map((c) => c.kind)).toEqual(['sleep', 'stay', 'journey', 'stay']);
    const officeChapter = fusion.chapters[1];
    expect(officeChapter.title).toBe('Place 2');
    expect(officeChapter.isUnnamedPlace).toBe(true);
    expect(officeChapter.digitalBreakdown.map((d) => d.appName)).toEqual(['VS Code', 'Instagram']);

    const gymChapter = fusion.chapters[3];
    expect(gymChapter.title).toBe('Gym');
    expect(gymChapter.isUnnamedPlace).toBe(false);
    expect(gymChapter.workouts).toHaveLength(1);
    expect(gymChapter.heartRate?.medianBpm).toBe(132);
    expect(gymChapter.heartRate?.deltaFromAwakeBaselineBpm).toBe(63);

    // 24-hour tracks also populated
    expect(fusion.tracks.places).toHaveLength(3);
    expect(fusion.tracks.digital).toHaveLength(2);
    expect(fusion.tracks.health.some((h) => h.kind === 'sleep')).toBe(true);
    expect(fusion.tracks.health.some((h) => h.kind === 'workout')).toBe(true);
  });

  it('builds honest digital_block chapters on Windows-only days without fabricating location or health', () => {
    const dayId = '2026-12-08';
    const observations: RawObservation[] = [
      { id: 'pc-1', deviceId: 'pc-1', source: 'desktop', kind: 'desktop_foreground', startedAt: localIso(2026, 12, 8, 9, 0), endedAt: localIso(2026, 12, 8, 10, 0), capturedAt: localIso(2026, 12, 8, 10, 0), quality: 1, payload: { application: 'VS Code', activityState: 'active' } },
      { id: 'pc-2', deviceId: 'pc-1', source: 'desktop', kind: 'desktop_foreground', startedAt: localIso(2026, 12, 8, 10, 10), endedAt: localIso(2026, 12, 8, 10, 40), capturedAt: localIso(2026, 12, 8, 10, 40), quality: 1, payload: { application: 'Chrome', activityState: 'active' } },
    ];

    const fusion = buildLifeDayFusion({
      dayId,
      observations,
      locationSegments: [],
      knownPlaceClustering: { places: [], assignments: [] },
      devices,
    });

    expect(fusion.observedSources).toEqual(['desktop']);
    expect(fusion.summary.sleep).toBeNull();
    expect(fusion.summary.movementKm).toBeNull();
    expect(fusion.summary.awakeHeartRateMedianBpm).toBeNull();
    expect(fusion.chapters).toHaveLength(1);
    expect(fusion.chapters[0].kind).toBe('digital_block');
    expect(fusion.chapters[0].totalDigitalMinutes).toBe(90);
  });
});
