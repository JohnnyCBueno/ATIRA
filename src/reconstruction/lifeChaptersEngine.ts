import type { DeviceRecord, LocationSegmentRecord, RawObservation } from '../data/contracts';
import type { DigitalActivityRule } from '../domain/types';
import type { KnownPlaceClusteringResult } from './knownPlaceEngine';
import { normalizeDigitalApplication, normalizeDigitalDomain } from './digitalActivityClassifier';

export type LifeChapterKind = 'sleep' | 'stay' | 'journey' | 'workout' | 'digital_block';

export interface ChapterDigitalUsage {
  deviceId: string;
  deviceLabel: string;
  source: 'desktop' | 'phone';
  appId: string;
  appName: string;
  minutes: number;
}

export interface ChapterHeartRateSummary {
  medianBpm: number;
  peakBpm: number;
  sampleCount: number;
  deltaFromAwakeBaselineBpm?: number;
}

export interface ChapterWorkoutSummary {
  workoutType: string;
  durationMinutes: number;
  averageHeartRate?: number;
}

export interface LifeChapter {
  id: string;
  kind: LifeChapterKind;
  title: string;
  startedAt: string;
  endedAt: string;
  durationMinutes: number;
  placeId?: string;
  placeLabel?: string;
  isUnnamedPlace?: boolean;
  distanceMetres?: number;
  travelMode?: string;
  digitalBreakdown: ChapterDigitalUsage[];
  totalDigitalMinutes: number;
  heartRate: ChapterHeartRateSummary | null;
  workouts: ChapterWorkoutSummary[];
  observationIds: string[];
}

export interface DaySleepSummary {
  startedAt: string;
  endedAt: string;
  durationMinutes: number;
  qualityScore?: number;
  deepMinutes?: number;
  remMinutes?: number;
}

export interface DayDeviceSummary {
  deviceId: string;
  deviceLabel: string;
  source: 'desktop' | 'phone';
  totalMinutes: number;
  handsOnShare?: number;
  topApps: { appId: string; appName: string; minutes: number }[];
}

export interface DayTimelineTracks {
  places: { startMinute: number; endMinute: number; label: string; kind: 'stay' | 'journey'; placeId?: string }[];
  digital: { startMinute: number; endMinute: number; deviceId: string; deviceLabel: string; appName: string; source: 'desktop' | 'phone' }[];
  health: { startMinute: number; endMinute: number; kind: 'sleep' | 'workout' | 'hr_sample'; label: string; value?: number }[];
}

export interface LifeDayFusion {
  dayId: string;
  observedSources: ('location' | 'health' | 'desktop' | 'phone')[];
  summary: {
    sleep: DaySleepSummary | null;
    awakeHeartRateMedianBpm: number | null;
    hrvMedianMs: number | null;
    stepsTotal: number | null;
    movementKm: number | null;
    workoutMinutes: number;
    workoutCount: number;
    digitalByDevice: DayDeviceSummary[];
  };
  chapters: LifeChapter[];
  tracks: DayTimelineTracks;
}

interface DigitalSlice {
  id: string;
  deviceId: string;
  deviceLabel: string;
  source: 'desktop' | 'phone';
  appId: string;
  appName: string;
  startMs: number;
  endMs: number;
  durationMinutes: number;
  interactiveMinutes: number;
  measuredEngagementMinutes: number;
}

interface HrPoint {
  id: string;
  atMs: number;
  bpm: number;
}

interface WorkoutSlice {
  id: string;
  workoutType: string;
  startMs: number;
  endMs: number;
  durationMinutes: number;
  averageHeartRate?: number;
}

/**
 * Pure, UI-agnostic multi-source day fusion engine.
 *
 * Combines Location stays/journeys, Health (sleep, HR, HRV, steps, workouts),
 * and device-qualified Windows/Phone digital activity for a single local day
 * into both:
 *   1) Chronological Unified "Life Chapters" (with overlapping signals nested inside)
 *   2) 24-hour multi-track ribbon blocks (0..1440 min)
 *
 * Never fabricates zero values for disconnected or missing sources.
 */
export function buildLifeDayFusion(input: {
  dayId: string;
  observations: RawObservation[];
  locationSegments: LocationSegmentRecord[];
  knownPlaceClustering: KnownPlaceClusteringResult;
  devices: DeviceRecord[];
  rules?: DigitalActivityRule[];
  placeLabels?: Record<string, string>;
}): LifeDayFusion {
  const { dayId, observations, locationSegments, knownPlaceClustering, devices } = input;
  const rules = input.rules ?? [];
  const placeLabels = input.placeLabels ?? {};

  const dayStartMs = localDayStartMs(dayId);
  const dayEndMs = dayStartMs + 86_400_000;

  const deviceLabelById = new Map(devices.map((d) => [d.id, d.label]));
  const excludedKeys = new Set(rules.filter((r) => r.excluded).map((r) => `${r.deviceId}:${r.applicationId}`));
  const aliasByKey = new Map(rules.filter((r) => r.alias).map((r) => [`${r.deviceId}:${r.applicationId}`, r.alias!]));
  const placeBySegment = new Map(knownPlaceClustering.assignments.map((a) => [a.segmentId, a.placeId]));
  const placeLabelById = new Map(knownPlaceClustering.places.map((p) => [p.id, placeLabels[p.id] ?? p.label]));

  const eligible = observations.filter((obs) => obs.payload.mocked !== true && Number.isFinite(obs.quality) && obs.quality >= 0.5);

  // 1. Extract Sleep waking up on this day (ended within dayStart..dayEnd, or started late evening of previous day)
  let sleep: DaySleepSummary | null = null;
  let sleepObsId: string | null = null;
  let sleepStartMs = 0;
  let sleepEndMs = 0;

  for (const obs of eligible) {
    if (obs.source !== 'health' || obs.kind !== 'health_sample') continue;
    const metric = typeof obs.payload.metric === 'string' ? obs.payload.metric.toLowerCase() : '';
    if (metric !== 'sleep' && metric !== 'sleep_session') continue;
    const sMs = Date.parse(obs.startedAt);
    const eMs = Date.parse(obs.endedAt ?? '');
    if (!Number.isFinite(sMs) || !Number.isFinite(eMs) || eMs <= sMs) continue;
    // Waking up on this day (e.g., ended between 03:00 and 16:00 on dayId)
    if (eMs >= dayStartMs + 2 * 3_600_000 && eMs <= dayEndMs) {
      const dur = typeof obs.payload.durationMinutes === 'number' ? obs.payload.durationMinutes : Math.round((eMs - sMs) / 60_000);
      if (!sleep || dur > sleep.durationMinutes) {
        sleep = {
          startedAt: obs.startedAt,
          endedAt: obs.endedAt!,
          durationMinutes: dur,
          ...(typeof obs.payload.sleepQuality === 'number' ? { qualityScore: obs.payload.sleepQuality } : {}),
          ...(typeof obs.payload.deepMinutes === 'number' ? { deepMinutes: obs.payload.deepMinutes } : {}),
          ...(typeof obs.payload.remMinutes === 'number' ? { remMinutes: obs.payload.remMinutes } : {}),
        };
        sleepObsId = obs.id;
        sleepStartMs = sMs;
        sleepEndMs = eMs;
      }
    }
  }

  // 2. Extract Health samples (HR, HRV, Steps, Workouts) overlapping dayId
  const hrPoints: HrPoint[] = [];
  const hrvValues: number[] = [];
  let stepsTotal: number | null = null;
  const workouts: WorkoutSlice[] = [];

  for (const obs of eligible) {
    if (obs.source !== 'health' || obs.kind !== 'health_sample') continue;
    const sMs = Date.parse(obs.startedAt);
    const eMs = Date.parse(obs.endedAt ?? obs.startedAt);
    if (!Number.isFinite(sMs) || !Number.isFinite(eMs)) continue;
    if (eMs < dayStartMs || sMs >= dayEndMs) continue;

    const metric = typeof obs.payload.metric === 'string' ? obs.payload.metric.toLowerCase() : '';
    if (metric === 'heart_rate' || typeof obs.payload.bpm === 'number') {
      const bpm = Number(obs.payload.bpm ?? obs.payload.heartRateBpm ?? obs.payload.value);
      if (Number.isFinite(bpm) && bpm >= 30 && bpm <= 220 && sMs >= dayStartMs && sMs < dayEndMs) {
        hrPoints.push({ id: obs.id, atMs: sMs, bpm });
      }
    } else if (metric === 'hrv' || typeof obs.payload.hrvMs === 'number') {
      const hrv = Number(obs.payload.hrvMs ?? obs.payload.value);
      if (Number.isFinite(hrv) && hrv > 5 && hrv < 300) hrvValues.push(hrv);
    } else if (metric === 'steps' || typeof obs.payload.steps === 'number') {
      const count = Number(obs.payload.steps ?? obs.payload.value);
      if (Number.isFinite(count) && count >= 0 && count < 200_000) {
        stepsTotal = (stepsTotal ?? 0) + count;
      }
    } else if (metric === 'workout' || obs.payload.workoutType !== undefined) {
      const dur = eMs > sMs ? (eMs - sMs) / 60_000 : Number(obs.payload.durationMinutes ?? 0);
      if (dur >= 3) {
        const avgHr = typeof obs.payload.averageHeartRate === 'number' ? obs.payload.averageHeartRate : undefined;
        workouts.push({
          id: obs.id,
          workoutType: typeof obs.payload.workoutType === 'string' ? obs.payload.workoutType : 'workout',
          startMs: Math.max(dayStartMs, sMs),
          endMs: Math.min(dayEndMs, Math.max(sMs + dur * 60_000, eMs)),
          durationMinutes: Math.round(dur),
          ...(avgHr !== undefined ? { averageHeartRate: avgHr } : {}),
        });
      }
    }
  }

  // Awake resting HR baseline excludes overnight sleep AND explicit workout bouts
  const awakeHrPoints = hrPoints.filter((p) => !(sleep && p.atMs >= sleepStartMs && p.atMs <= sleepEndMs));
  const nonWorkoutAwakeHr = awakeHrPoints.filter((p) => !workouts.some((w) => p.atMs >= w.startMs && p.atMs <= w.endMs));
  const awakeHrPool = (nonWorkoutAwakeHr.length > 0 ? nonWorkoutAwakeHr : awakeHrPoints).map((p) => p.bpm).sort((a, b) => a - b);
  const awakeHeartRateMedianBpm = awakeHrPool.length > 0 ? Math.round(median(awakeHrPool)) : null;

  // 3. Extract Device-Qualified Digital Slices clipped to dayId
  const digitalSlices: DigitalSlice[] = [];
  for (const obs of eligible) {
    if (!['desktop_foreground', 'browser_foreground', 'app_foreground'].includes(obs.kind)) continue;
    const stateStr = typeof obs.payload.activityState === 'string' ? obs.payload.activityState : '';
    if (stateStr && stateStr !== 'active' && stateStr !== 'passive') continue;
    if (obs.payload.dataResidency === 'report_extension_only') continue;

    const rawStartMs = Date.parse(obs.startedAt);
    const rawEndMs = Date.parse(obs.endedAt ?? obs.capturedAt);
    if (!Number.isFinite(rawStartMs) || !Number.isFinite(rawEndMs) || rawEndMs <= rawStartMs) continue;
    const startMs = Math.max(dayStartMs, rawStartMs);
    const endMs = Math.min(dayEndMs, rawEndMs);
    if (endMs <= startMs) continue;

    const durationMinutes = (endMs - startMs) / 60_000;
    if (durationMinutes < 0.25) continue;

    const deviceId = obs.deviceId ?? `legacy-${obs.source}-device`;
    const domain = obs.kind === 'browser_foreground' && typeof obs.payload.domain === 'string'
      ? normalizeDigitalDomain(obs.payload.domain)
      : '';
    const rawApp = typeof obs.payload.application === 'string' ? obs.payload.application.trim() : '';
    const appId = domain ? `web:${domain}` : (typeof obs.payload.appId === 'string' && obs.payload.appId ? obs.payload.appId.toLowerCase() : normalizeDigitalApplication(rawApp));
    if (!appId || ['atira', 'electron', 'explorer', 'searchhost', 'lockapp'].includes(appId)) continue;
    const deviceAppKey = `${deviceId}:${appId}`;
    if (excludedKeys.has(deviceAppKey)) continue;

    const fraction = (endMs - startMs) / (rawEndMs - rawStartMs);
    const hasExplicit = typeof obs.payload.interactiveSeconds === 'number' || typeof obs.payload.passiveSeconds === 'number';
    const interactiveMinutes = hasExplicit
      ? (Number(obs.payload.interactiveSeconds ?? 0) * fraction) / 60
      : (stateStr === 'active' ? durationMinutes : 0);
    const measuredEngagementMinutes = hasExplicit
      ? ((Number(obs.payload.interactiveSeconds ?? 0) + Number(obs.payload.passiveSeconds ?? 0)) * fraction) / 60
      : (stateStr === 'active' || stateStr === 'passive' ? durationMinutes : 0);

    digitalSlices.push({
      id: obs.id,
      deviceId,
      deviceLabel: deviceLabelById.get(deviceId) ?? (obs.source === 'phone' ? 'Phone' : 'Computer'),
      source: obs.source === 'phone' ? 'phone' : 'desktop',
      appId,
      appName: aliasByKey.get(deviceAppKey) ?? (domain || rawApp || appId),
      startMs,
      endMs,
      durationMinutes,
      interactiveMinutes,
      measuredEngagementMinutes,
    });
  }
  digitalSlices.sort((a, b) => a.startMs - b.startMs);

  // 4. Extract real Location segments overlapping dayId
  const daySegments = locationSegments
    .filter((seg) => {
      if (seg.origin === 'synthetic') return false;
      const sMs = Date.parse(seg.startedAt);
      const eMs = Date.parse(seg.endedAt);
      return Number.isFinite(sMs) && Number.isFinite(eMs) && eMs > dayStartMs && sMs < dayEndMs;
    })
    .sort((a, b) => a.startedAt.localeCompare(b.startedAt));

  const movementKm = daySegments.length > 0
    ? Math.round((daySegments.filter((s) => s.kind === 'journey').reduce((acc, s) => acc + s.distanceMetres, 0) / 1000) * 10) / 10
    : null;

  // 5. Build Unified Chronological Chapters
  const chapters: LifeChapter[] = [];
  const attachedWorkoutIds = new Set<string>();
  const coveredDigitalRanges: [number, number][] = [];

  if (sleep && sleepObsId) {
    chapters.push({
      id: `chapter:sleep:${dayId}`,
      kind: 'sleep',
      title: `Sleep · ${formatMinutesShort(sleep.durationMinutes)}`,
      startedAt: sleep.startedAt,
      endedAt: sleep.endedAt,
      durationMinutes: sleep.durationMinutes,
      digitalBreakdown: [],
      totalDigitalMinutes: 0,
      heartRate: summarizeHeartRate(hrPoints, sleepStartMs, sleepEndMs, null),
      workouts: [],
      observationIds: [sleepObsId],
    });
  }

  for (const seg of daySegments) {
    const sMs = Math.max(dayStartMs, Date.parse(seg.startedAt));
    const eMs = Math.min(dayEndMs, Date.parse(seg.endedAt));
    if (eMs <= sMs) continue;
    coveredDigitalRanges.push([sMs, eMs]);

    const placeId = seg.kind === 'stay' ? placeBySegment.get(seg.id) : undefined;
    const placeLabel = placeId ? (placeLabelById.get(placeId) ?? placeId) : undefined;
    const isUnnamedPlace = Boolean(placeLabel && /^Place ([A-Z]|\d+)$/i.test(placeLabel));

    const { breakdown, totalMinutes, obsIds: digIds } = aggregateDigitalOverlap(digitalSlices, sMs, eMs);
    const hrSummary = summarizeHeartRate(awakeHrPoints, sMs, eMs, awakeHeartRateMedianBpm);
    const overlappingWorkouts = workouts.filter((w) => overlapMinutes(sMs, eMs, w.startMs, w.endMs) >= 3);
    for (const w of overlappingWorkouts) attachedWorkoutIds.add(w.id);

    const title = seg.kind === 'stay'
      ? (placeLabel ?? 'Recorded stay')
      : seg.mode
        ? `${capitalize(seg.mode)} · ${(seg.distanceMetres / 1000).toFixed(1)} km`
        : `Journey · ${(seg.distanceMetres / 1000).toFixed(1)} km`;

    chapters.push({
      id: `chapter:loc:${seg.id}`,
      kind: seg.kind === 'stay' ? 'stay' : 'journey',
      title,
      startedAt: new Date(sMs).toISOString(),
      endedAt: new Date(eMs).toISOString(),
      durationMinutes: Math.round((eMs - sMs) / 60_000),
      ...(placeId ? { placeId } : {}),
      ...(placeLabel ? { placeLabel, isUnnamedPlace } : {}),
      ...(seg.kind === 'journey' ? { distanceMetres: seg.distanceMetres, travelMode: seg.mode } : {}),
      digitalBreakdown: breakdown,
      totalDigitalMinutes: totalMinutes,
      heartRate: hrSummary,
      workouts: overlappingWorkouts.map((w) => ({
        workoutType: w.workoutType,
        durationMinutes: w.durationMinutes,
        ...(w.averageHeartRate !== undefined ? { averageHeartRate: w.averageHeartRate } : {}),
      })),
      observationIds: [...new Set([seg.id, ...digIds, ...overlappingWorkouts.map((w) => w.id)])],
    });
  }

  // Standalone workouts not covered by a location stay/journey
  for (const w of workouts) {
    if (attachedWorkoutIds.has(w.id)) continue;
    coveredDigitalRanges.push([w.startMs, w.endMs]);
    const { breakdown, totalMinutes, obsIds: digIds } = aggregateDigitalOverlap(digitalSlices, w.startMs, w.endMs);
    chapters.push({
      id: `chapter:workout:${w.id}`,
      kind: 'workout',
      title: `${capitalize(w.workoutType)} · ${formatMinutesShort(w.durationMinutes)}`,
      startedAt: new Date(w.startMs).toISOString(),
      endedAt: new Date(w.endMs).toISOString(),
      durationMinutes: w.durationMinutes,
      digitalBreakdown: breakdown,
      totalDigitalMinutes: totalMinutes,
      heartRate: w.averageHeartRate !== undefined
        ? { medianBpm: Math.round(w.averageHeartRate), peakBpm: Math.round(w.averageHeartRate), sampleCount: 1 }
        : summarizeHeartRate(awakeHrPoints, w.startMs, w.endMs, awakeHeartRateMedianBpm),
      workouts: [{ workoutType: w.workoutType, durationMinutes: w.durationMinutes, ...(w.averageHeartRate !== undefined ? { averageHeartRate: w.averageHeartRate } : {}) }],
      observationIds: [w.id, ...digIds],
    });
  }

  // Uncovered digital slices (e.g. Windows-only days without location) grouped into contiguous chapters (<= 25m gap)
  const uncoveredDigital = digitalSlices.filter(
    (s) => !coveredDigitalRanges.some(([rs, re]) => overlapMinutes(rs, re, s.startMs, s.endMs) >= s.durationMinutes * 0.5),
  );
  const digitalBlocks: DigitalSlice[][] = [];
  for (const slice of uncoveredDigital) {
    const current = digitalBlocks.at(-1);
    if (!current) {
      digitalBlocks.push([slice]);
      continue;
    }
    const blockEnd = Math.max(...current.map((s) => s.endMs));
    if (slice.startMs - blockEnd <= 25 * 60_000) {
      current.push(slice);
    } else {
      digitalBlocks.push([slice]);
    }
  }

  for (let idx = 0; idx < digitalBlocks.length; idx++) {
    const block = digitalBlocks[idx];
    const sMs = Math.min(...block.map((b) => b.startMs));
    const eMs = Math.max(...block.map((b) => b.endMs));
    const { breakdown, totalMinutes, obsIds } = aggregateDigitalOverlap(block, sMs, eMs);
    const primary = breakdown[0];
    const deviceNames = [...new Set(breakdown.map((b) => b.deviceLabel))];
    chapters.push({
      id: `chapter:digital:${dayId}:${idx}`,
      kind: 'digital_block',
      title: primary
        ? `${primary.appName}${breakdown.length > 1 ? ` + ${breakdown.length - 1} more` : ''} · ${deviceNames.join(' & ')}`
        : deviceNames.join(' & '),
      startedAt: new Date(sMs).toISOString(),
      endedAt: new Date(eMs).toISOString(),
      durationMinutes: Math.max(1, Math.round((eMs - sMs) / 60_000)),
      digitalBreakdown: breakdown,
      totalDigitalMinutes: totalMinutes,
      heartRate: summarizeHeartRate(awakeHrPoints, sMs, eMs, awakeHeartRateMedianBpm),
      workouts: [],
      observationIds: obsIds,
    });
  }

  chapters.sort((a, b) => a.startedAt.localeCompare(b.startedAt));

  // 6. Per-device daily summary
  const byDevice = new Map<string, DigitalSlice[]>();
  for (const s of digitalSlices) {
    const list = byDevice.get(s.deviceId) ?? [];
    list.push(s);
    byDevice.set(s.deviceId, list);
  }
  const digitalByDevice: DayDeviceSummary[] = [...byDevice.entries()].map(([deviceId, slices]) => {
    const totalMinutes = Math.round(slices.reduce((a, s) => a + s.durationMinutes, 0));
    const interactive = slices.reduce((a, s) => a + s.interactiveMinutes, 0);
    const measured = slices.reduce((a, s) => a + s.measuredEngagementMinutes, 0);
    const appTotals = new Map<string, { appId: string; appName: string; minutes: number }>();
    for (const s of slices) {
      const cur = appTotals.get(s.appId) ?? { appId: s.appId, appName: s.appName, minutes: 0 };
      cur.minutes += s.durationMinutes;
      appTotals.set(s.appId, cur);
    }
    const topApps = [...appTotals.values()]
      .map((a) => ({ ...a, minutes: Math.round(a.minutes) }))
      .filter((a) => a.minutes > 0)
      .sort((a, b) => b.minutes - a.minutes)
      .slice(0, 6);
    return {
      deviceId,
      deviceLabel: slices[0].deviceLabel,
      source: slices[0].source,
      totalMinutes,
      ...(totalMinutes >= 15 && measured / Math.max(1, totalMinutes) >= 0.6 ? { handsOnShare: Math.round((interactive / measured) * 100) } : {}),
      topApps,
    };
  }).sort((a, b) => b.totalMinutes - a.totalMinutes);

  // 7. 24-hour multi-track ribbon blocks (0..1440 min)
  const toMinute = (ms: number) => Math.max(0, Math.min(1440, Math.round((ms - dayStartMs) / 60_000)));
  const tracks: DayTimelineTracks = {
    places: daySegments.map((seg) => {
      const placeId = seg.kind === 'stay' ? placeBySegment.get(seg.id) : undefined;
      const label = placeId ? (placeLabelById.get(placeId) ?? placeId) : seg.kind === 'journey' ? 'Moving' : 'Stay';
      return {
        startMinute: toMinute(Date.parse(seg.startedAt)),
        endMinute: toMinute(Date.parse(seg.endedAt)),
        label,
        kind: seg.kind === 'stay' ? 'stay' : 'journey',
        ...(placeId ? { placeId } : {}),
      };
    }),
    digital: digitalSlices.map((s) => ({
      startMinute: toMinute(s.startMs),
      endMinute: toMinute(s.endMs),
      deviceId: s.deviceId,
      deviceLabel: s.deviceLabel,
      appName: s.appName,
      source: s.source,
    })),
    health: [
      ...(sleep ? [{ startMinute: toMinute(Math.max(dayStartMs, sleepStartMs)), endMinute: toMinute(sleepEndMs), kind: 'sleep' as const, label: 'Sleep', value: sleep.durationMinutes }] : []),
      ...workouts.map((w) => ({ startMinute: toMinute(w.startMs), endMinute: toMinute(w.endMs), kind: 'workout' as const, label: capitalize(w.workoutType), value: w.averageHeartRate })),
      ...hrPoints.map((h) => ({ startMinute: toMinute(h.atMs), endMinute: Math.min(1440, toMinute(h.atMs) + 1), kind: 'hr_sample' as const, label: `${Math.round(h.bpm)} bpm`, value: h.bpm })),
    ],
  };

  const observedSources: ('location' | 'health' | 'desktop' | 'phone')[] = [];
  if (daySegments.length > 0) observedSources.push('location');
  if (sleep || hrPoints.length > 0 || hrvValues.length > 0 || stepsTotal !== null || workouts.length > 0) observedSources.push('health');
  if (digitalSlices.some((s) => s.source === 'desktop')) observedSources.push('desktop');
  if (digitalSlices.some((s) => s.source === 'phone')) observedSources.push('phone');

  return {
    dayId,
    observedSources,
    summary: {
      sleep,
      awakeHeartRateMedianBpm,
      hrvMedianMs: hrvValues.length > 0 ? Math.round(median(hrvValues)) : null,
      stepsTotal,
      movementKm,
      workoutMinutes: workouts.reduce((a, w) => a + w.durationMinutes, 0),
      workoutCount: workouts.length,
      digitalByDevice,
    },
    chapters,
    tracks,
  };
}

function aggregateDigitalOverlap(slices: DigitalSlice[], startMs: number, endMs: number) {
  const byKey = new Map<string, ChapterDigitalUsage>();
  const obsIds: string[] = [];
  let totalMinutes = 0;

  for (const s of slices) {
    const mins = overlapMinutes(startMs, endMs, s.startMs, s.endMs);
    if (mins < 0.25) continue;
    totalMinutes += mins;
    obsIds.push(s.id);
    const key = `${s.deviceId}:${s.appId}`;
    const cur = byKey.get(key) ?? {
      deviceId: s.deviceId,
      deviceLabel: s.deviceLabel,
      source: s.source,
      appId: s.appId,
      appName: s.appName,
      minutes: 0,
    };
    cur.minutes += mins;
    byKey.set(key, cur);
  }

  const breakdown = [...byKey.values()]
    .map((item) => ({ ...item, minutes: Math.round(item.minutes) }))
    .filter((item) => item.minutes > 0)
    .sort((a, b) => b.minutes - a.minutes);

  return { breakdown, totalMinutes: Math.round(totalMinutes), obsIds };
}

function summarizeHeartRate(
  points: HrPoint[],
  startMs: number,
  endMs: number,
  awakeBaselineBpm: number | null,
): ChapterHeartRateSummary | null {
  const inside = points.filter((p) => p.atMs >= startMs && p.atMs <= endMs);
  if (inside.length === 0) return null;
  const bpms = inside.map((p) => p.bpm);
  const med = Math.round(median(bpms));
  const peak = Math.round(Math.max(...bpms));
  return {
    medianBpm: med,
    peakBpm: peak,
    sampleCount: inside.length,
    ...(awakeBaselineBpm !== null ? { deltaFromAwakeBaselineBpm: med - awakeBaselineBpm } : {}),
  };
}

function localDayStartMs(dayId: string): number {
  const [y, m, d] = dayId.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0).getTime();
}

function overlapMinutes(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  const s = Math.max(aStart, bStart);
  const e = Math.min(aEnd, bEnd);
  return e > s ? (e - s) / 60_000 : 0;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function formatMinutesShort(minutes: number): string {
  const m = Math.round(minutes);
  if (m >= 60) return `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`;
  return `${m}m`;
}

function capitalize(value: string): string {
  return value ? value[0].toUpperCase() + value.slice(1) : value;
}
