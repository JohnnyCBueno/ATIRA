import type { RawObservation } from '../data/contracts';
import { stableHash } from '../ontology/utils';

export type HealthProvider = 'apple_healthkit' | 'android_health_connect';
export type SleepStageKind = 'in_bed' | 'awake' | 'light' | 'core' | 'deep' | 'rem' | 'asleep';

export interface RawHeartRateInput {
  startedAt: string;
  endedAt?: string;
  bpm: number;
  sourceName?: string;
  externalId?: string;
  mocked?: boolean;
}

export interface RawSleepStageInput {
  startedAt: string;
  endedAt: string;
  stage: SleepStageKind;
  sourceName?: string;
  externalId?: string;
  mocked?: boolean;
}

export interface RawHrvInput {
  startedAt: string;
  hrvMs: number;
  method?: 'sdnn' | 'rmssd';
  sourceName?: string;
  externalId?: string;
  mocked?: boolean;
}

export interface RawStepsInput {
  startedAt: string;
  endedAt: string;
  steps: number;
  dailyAggregate?: boolean;
  sourceName?: string;
  externalId?: string;
  mocked?: boolean;
}

export interface RawWorkoutInput {
  startedAt: string;
  endedAt: string;
  workoutType: string;
  averageHeartRate?: number;
  distanceMetres?: number;
  activeCalories?: number;
  sourceName?: string;
  externalId?: string;
  mocked?: boolean;
}

export interface HealthSyncBatchInput {
  provider: HealthProvider;
  deviceId: string;
  collectorId: string;
  heartRates?: RawHeartRateInput[];
  sleepStages?: RawSleepStageInput[];
  hrvSamples?: RawHrvInput[];
  steps?: RawStepsInput[];
  workouts?: RawWorkoutInput[];
  now?: Date;
}

export interface HealthNormalizationResult {
  observations: RawObservation[];
  discardedCount: number;
  mergedSleepNights: number;
}

const MAX_SLEEP_GAP_MS = 45 * 60_000;

/**
 * Pure TypeScript Stage-1 Health Normalizer for Apple HealthKit (iOS) and
 * Android Health Connect.
 *
 * Converts raw wearable / phone health records into ATIRA's canonical
 * RawObservation format with deterministic deduplication, sanity bounds,
 * sleep-stage merging into canonical nights (with stage-derived sleepQuality),
 * and zero fabrication of missing metrics.
 */
export function normalizeHealthBatch(input: HealthSyncBatchInput): HealthNormalizationResult {
  const nowMs = (input.now ?? new Date()).getTime();
  const maxAllowedMs = nowMs + 60_000;
  const byId = new Map<string, RawObservation>();
  let discardedCount = 0;

  const isValidTime = (iso: string) => {
    const ms = Date.parse(iso);
    return Number.isFinite(ms) && ms <= maxAllowedMs && ms > Date.UTC(2015, 0, 1);
  };

  // 1. Heart Rate
  for (const hr of input.heartRates ?? []) {
    if (hr.mocked || !isValidTime(hr.startedAt) || !Number.isFinite(hr.bpm) || hr.bpm < 30 || hr.bpm > 220) {
      discardedCount += 1;
      continue;
    }
    const startedAt = new Date(Date.parse(hr.startedAt)).toISOString();
    const endedAt = hr.endedAt && isValidTime(hr.endedAt) && Date.parse(hr.endedAt) > Date.parse(startedAt)
      ? new Date(Date.parse(hr.endedAt)).toISOString()
      : undefined;
    const key = hr.externalId ?? `${input.provider}|${input.deviceId}|hr|${startedAt}|${Math.round(hr.bpm)}`;
    const id = `health:hr:${stableHash(key)}`;
    byId.set(id, {
      id,
      deviceId: input.deviceId,
      collectorId: input.collectorId,
      source: 'health',
      kind: 'health_sample',
      startedAt,
      ...(endedAt ? { endedAt } : {}),
      capturedAt: endedAt ?? startedAt,
      quality: 0.95,
      payload: {
        metric: 'heart_rate',
        bpm: Math.round(hr.bpm * 10) / 10,
        provider: input.provider,
        ...(hr.sourceName ? { sourceName: hr.sourceName } : {}),
      },
    });
  }

  // 2. Sleep stages -> merged canonical sleep nights
  const validStages = (input.sleepStages ?? [])
    .filter((seg) => {
      if (seg.mocked || !isValidTime(seg.startedAt) || !isValidTime(seg.endedAt)) {
        discardedCount += 1;
        return false;
      }
      const startMs = Date.parse(seg.startedAt);
      const endMs = Date.parse(seg.endedAt);
      if (endMs <= startMs || endMs - startMs > 18 * 3_600_000) {
        discardedCount += 1;
        return false;
      }
      return true;
    })
    .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));

  // Group into contiguous sleep bouts (ignoring 'in_bed' wrapper segments if real asleep stages exist)
  const sleepClusters: RawSleepStageInput[][] = [];
  for (const seg of validStages) {
    if (seg.stage === 'in_bed') continue;
    const current = sleepClusters.at(-1);
    if (!current) {
      sleepClusters.push([seg]);
      continue;
    }
    const clusterEndMs = Math.max(...current.map((s) => Date.parse(s.endedAt)));
    if (Date.parse(seg.startedAt) - clusterEndMs <= MAX_SLEEP_GAP_MS) {
      current.push(seg);
    } else {
      sleepClusters.push([seg]);
    }
  }

  let mergedSleepNights = 0;
  for (const cluster of sleepClusters) {
    const asleepSegs = cluster.filter((s) => s.stage !== 'awake');
    if (asleepSegs.length === 0) continue;

    // Deduplicate overlapping intervals by priority (deep/rem/core/light over generic 'asleep')
    const startMs = Math.min(...asleepSegs.map((s) => Date.parse(s.startedAt)));
    const endMs = Math.max(...asleepSegs.map((s) => Date.parse(s.endedAt)));
    const spanMinutes = (endMs - startMs) / 60_000;
    if (spanMinutes < 60 || spanMinutes > 16 * 60) {
      discardedCount += 1;
      continue;
    }

    let deepMinutes = 0;
    let remMinutes = 0;
    let lightMinutes = 0;
    let genericAsleepMinutes = 0;
    let awakeMinutes = 0;

    for (const seg of cluster) {
      const mins = (Date.parse(seg.endedAt) - Date.parse(seg.startedAt)) / 60_000;
      if (seg.stage === 'deep') deepMinutes += mins;
      else if (seg.stage === 'rem') remMinutes += mins;
      else if (seg.stage === 'light' || seg.stage === 'core') lightMinutes += mins;
      else if (seg.stage === 'asleep') genericAsleepMinutes += mins;
      else if (seg.stage === 'awake') awakeMinutes += mins;
    }

    const detailedMinutes = deepMinutes + remMinutes + lightMinutes;
    const totalAsleepMinutes = detailedMinutes > 0
      ? Math.min(spanMinutes, detailedMinutes)
      : Math.min(spanMinutes, genericAsleepMinutes > 0 ? genericAsleepMinutes : spanMinutes);

    // Derive honest 0..100 sleepQuality ONLY when real stage breakdown exists.
    // Restorative share (deep + REM, healthy benchmark ~40%) + continuity (asleep / (asleep + awake)).
    let sleepQuality: number | undefined;
    if (detailedMinutes >= 60) {
      const restorativeShare = (deepMinutes + remMinutes) / detailedMinutes;
      const continuity = totalAsleepMinutes / Math.max(1, totalAsleepMinutes + awakeMinutes);
      const restorativeScore = Math.min(1, restorativeShare / 0.42);
      sleepQuality = Math.round(Math.max(20, Math.min(100, (restorativeScore * 0.6 + continuity * 0.4) * 100)));
    }

    const startedAt = new Date(startMs).toISOString();
    const endedAt = new Date(endMs).toISOString();
    const id = `health:sleep:${stableHash(`${input.provider}|${input.deviceId}|${startedAt.slice(0, 13)}|${endedAt.slice(0, 13)}`)}`;
    byId.set(id, {
      id,
      deviceId: input.deviceId,
      collectorId: input.collectorId,
      source: 'health',
      kind: 'health_sample',
      startedAt,
      endedAt,
      capturedAt: endedAt,
      quality: detailedMinutes >= 60 ? 0.95 : 0.82,
      payload: {
        metric: 'sleep',
        provider: input.provider,
        durationMinutes: Math.round(totalAsleepMinutes),
        ...(detailedMinutes >= 60 ? {
          deepMinutes: Math.round(deepMinutes),
          remMinutes: Math.round(remMinutes),
          lightMinutes: Math.round(lightMinutes),
          awakeMinutes: Math.round(awakeMinutes),
          sleepQuality,
        } : {}),
        ...(cluster[0].sourceName ? { sourceName: cluster[0].sourceName } : {}),
      },
    });
    mergedSleepNights += 1;
  }

  // 3. HRV (SDNN / RMSSD)
  for (const hrv of input.hrvSamples ?? []) {
    if (hrv.mocked || !isValidTime(hrv.startedAt) || !Number.isFinite(hrv.hrvMs) || hrv.hrvMs <= 5 || hrv.hrvMs >= 300) {
      discardedCount += 1;
      continue;
    }
    const startedAt = new Date(Date.parse(hrv.startedAt)).toISOString();
    const key = hrv.externalId ?? `${input.provider}|${input.deviceId}|hrv|${startedAt}|${Math.round(hrv.hrvMs)}`;
    const id = `health:hrv:${stableHash(key)}`;
    byId.set(id, {
      id,
      deviceId: input.deviceId,
      collectorId: input.collectorId,
      source: 'health',
      kind: 'health_sample',
      startedAt,
      capturedAt: startedAt,
      quality: 0.92,
      payload: {
        metric: 'hrv',
        hrvMs: Math.round(hrv.hrvMs * 10) / 10,
        method: hrv.method ?? (input.provider === 'apple_healthkit' ? 'sdnn' : 'rmssd'),
        provider: input.provider,
        ...(hrv.sourceName ? { sourceName: hrv.sourceName } : {}),
      },
    });
  }

  // 4. Steps
  for (const step of input.steps ?? []) {
    if (step.mocked || !isValidTime(step.startedAt) || !isValidTime(step.endedAt) || !Number.isFinite(step.steps) || step.steps < 0 || step.steps >= 200_000) {
      discardedCount += 1;
      continue;
    }
    const startMs = Date.parse(step.startedAt);
    const endMs = Date.parse(step.endedAt);
    if (endMs <= startMs) {
      discardedCount += 1;
      continue;
    }
    const startedAt = new Date(startMs).toISOString();
    const endedAt = new Date(endMs).toISOString();
    const key = step.externalId ?? `${input.provider}|${input.deviceId}|steps|${startedAt}|${endedAt}`;
    const id = `health:steps:${stableHash(key)}`;
    byId.set(id, {
      id,
      deviceId: input.deviceId,
      collectorId: input.collectorId,
      source: 'health',
      kind: 'health_sample',
      startedAt,
      endedAt,
      capturedAt: endedAt,
      quality: 0.9,
      payload: {
        metric: 'steps',
        steps: Math.round(step.steps),
        temporalPrecision: step.dailyAggregate || (endMs - startMs >= 20 * 3_600_000) ? 'daily_aggregate' : 'bounded_interval',
        provider: input.provider,
        ...(step.sourceName ? { sourceName: step.sourceName } : {}),
      },
    });
  }

  // 5. Workouts
  for (const workout of input.workouts ?? []) {
    if (workout.mocked || !isValidTime(workout.startedAt) || !isValidTime(workout.endedAt)) {
      discardedCount += 1;
      continue;
    }
    const startMs = Date.parse(workout.startedAt);
    const endMs = Date.parse(workout.endedAt);
    const durationMinutes = (endMs - startMs) / 60_000;
    if (durationMinutes < 3 || durationMinutes > 12 * 60) {
      discardedCount += 1;
      continue;
    }
    const startedAt = new Date(startMs).toISOString();
    const endedAt = new Date(endMs).toISOString();
    const avgHr = typeof workout.averageHeartRate === 'number' && Number.isFinite(workout.averageHeartRate) && workout.averageHeartRate >= 60 && workout.averageHeartRate <= 220
      ? Math.round(workout.averageHeartRate * 10) / 10
      : undefined;
    const distanceMetres = typeof workout.distanceMetres === 'number' && Number.isFinite(workout.distanceMetres) && workout.distanceMetres >= 0
      ? Math.round(workout.distanceMetres)
      : undefined;
    const activeCalories = typeof workout.activeCalories === 'number' && Number.isFinite(workout.activeCalories) && workout.activeCalories >= 0
      ? Math.round(workout.activeCalories)
      : undefined;

    const key = workout.externalId ?? `${input.provider}|${input.deviceId}|workout|${startedAt}|${endedAt}`;
    const id = `health:workout:${stableHash(key)}`;
    byId.set(id, {
      id,
      deviceId: input.deviceId,
      collectorId: input.collectorId,
      source: 'health',
      kind: 'health_sample',
      startedAt,
      endedAt,
      capturedAt: endedAt,
      quality: 0.95,
      payload: {
        metric: 'workout',
        workoutType: workout.workoutType.trim().toLowerCase() || 'other',
        durationMinutes: Math.round(durationMinutes),
        ...(avgHr !== undefined ? { averageHeartRate: avgHr } : {}),
        ...(distanceMetres !== undefined ? { distanceMetres } : {}),
        ...(activeCalories !== undefined ? { activeCalories } : {}),
        provider: input.provider,
        ...(workout.sourceName ? { sourceName: workout.sourceName } : {}),
      },
    });
  }

  return {
    observations: [...byId.values()].sort((a, b) => a.startedAt.localeCompare(b.startedAt)),
    discardedCount,
    mergedSleepNights,
  };
}
