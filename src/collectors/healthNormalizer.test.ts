import { describe, expect, it } from 'vitest';
import { normalizeHealthBatch } from './healthNormalizer';

const now = new Date('2026-12-08T10:00:00.000Z');

describe('Stage-1 HealthKit & Health Connect normalizer', () => {
  it('merges Apple HealthKit sleep stages into a single canonical night with stage-derived sleepQuality', () => {
    const result = normalizeHealthBatch({
      provider: 'apple_healthkit',
      deviceId: 'iphone-1',
      collectorId: 'hk-1',
      now,
      sleepStages: [
        { startedAt: '2026-12-07T23:00:00.000Z', endedAt: '2026-12-08T07:00:00.000Z', stage: 'in_bed', sourceName: 'Apple Watch' },
        { startedAt: '2026-12-07T23:10:00.000Z', endedAt: '2026-12-08T01:10:00.000Z', stage: 'core', sourceName: 'Apple Watch' },
        { startedAt: '2026-12-08T01:10:00.000Z', endedAt: '2026-12-08T02:40:00.000Z', stage: 'deep', sourceName: 'Apple Watch' },
        { startedAt: '2026-12-08T02:40:00.000Z', endedAt: '2026-12-08T02:50:00.000Z', stage: 'awake', sourceName: 'Apple Watch' },
        { startedAt: '2026-12-08T02:50:00.000Z', endedAt: '2026-12-08T04:50:00.000Z', stage: 'core', sourceName: 'Apple Watch' },
        { startedAt: '2026-12-08T04:50:00.000Z', endedAt: '2026-12-08T06:20:00.000Z', stage: 'rem', sourceName: 'Apple Watch' },
      ],
    });

    expect(result.mergedSleepNights).toBe(1);
    expect(result.observations).toHaveLength(1);
    const night = result.observations[0];
    expect(night.payload.metric).toBe('sleep');
    expect(night.payload.deepMinutes).toBe(90);
    expect(night.payload.remMinutes).toBe(90);
    expect(night.payload.lightMinutes).toBe(240);
    expect(night.payload.awakeMinutes).toBe(10);
    expect(night.payload.durationMinutes).toBe(420);
    expect(typeof night.payload.sleepQuality).toBe('number');
    expect(Number(night.payload.sleepQuality)).toBeGreaterThanOrEqual(85);
  });

  it('never fabricates sleepQuality when only generic asleep duration exists', () => {
    const result = normalizeHealthBatch({
      provider: 'android_health_connect',
      deviceId: 'pixel-1',
      collectorId: 'hc-1',
      now,
      sleepStages: [
        { startedAt: '2026-12-07T23:00:00.000Z', endedAt: '2026-12-08T06:30:00.000Z', stage: 'asleep' },
      ],
    });

    expect(result.observations).toHaveLength(1);
    expect(result.observations[0].payload.durationMinutes).toBe(450);
    expect(result.observations[0].payload.sleepQuality).toBeUndefined();
  });

  it('normalizes HR, HRV, Steps, and Workouts while rejecting impossible, future, and mocked samples', () => {
    const result = normalizeHealthBatch({
      provider: 'apple_healthkit',
      deviceId: 'iphone-1',
      collectorId: 'hk-1',
      now,
      heartRates: [
        { startedAt: '2026-12-08T08:00:00.000Z', bpm: 64 },
        { startedAt: '2026-12-08T08:00:00.000Z', bpm: 64 }, // exact duplicate deduplicated
        { startedAt: '2026-12-08T08:05:00.000Z', bpm: 310 }, // impossible HR
        { startedAt: '2026-12-09T08:00:00.000Z', bpm: 70 }, // future
        { startedAt: '2026-12-08T08:10:00.000Z', bpm: 70, mocked: true }, // mocked
      ],
      hrvSamples: [
        { startedAt: '2026-12-08T06:00:00.000Z', hrvMs: 58 },
        { startedAt: '2026-12-08T06:05:00.000Z', hrvMs: 2 }, // invalid
      ],
      steps: [
        { startedAt: '2026-12-07T00:00:00.000Z', endedAt: '2026-12-08T00:00:00.000Z', steps: 9420, dailyAggregate: true },
      ],
      workouts: [
        { startedAt: '2026-12-08T07:00:00.000Z', endedAt: '2026-12-08T07:45:00.000Z', workoutType: 'Running', averageHeartRate: 152, distanceMetres: 7200 },
        { startedAt: '2026-12-08T08:00:00.000Z', endedAt: '2026-12-08T08:01:00.000Z', workoutType: 'Walking' }, // < 3m noise
      ],
    });

    expect(result.discardedCount).toBe(5);
    expect(result.observations.map((o) => o.payload.metric)).toEqual(['steps', 'hrv', 'workout', 'heart_rate']);
    const workout = result.observations.find((o) => o.payload.metric === 'workout')!;
    expect(workout.payload.averageHeartRate).toBe(152);
    expect(workout.payload.distanceMetres).toBe(7200);
    const steps = result.observations.find((o) => o.payload.metric === 'steps')!;
    expect(steps.payload.temporalPrecision).toBe('daily_aggregate');
  });
});
