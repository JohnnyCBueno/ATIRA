import type { DeviceRecord, LocationSegmentRecord, RawObservation } from '../data/contracts';
import type { DigitalActivityRule } from '../domain/types';
import { extractCleanDigitalIntervals } from '../reconstruction/digitalIntervalExtractor';
import type { KnownPlaceClusteringResult } from '../reconstruction/knownPlaceEngine';
import { buildLifeDayFusion } from '../reconstruction/lifeChaptersEngine';

export type DenominatorKind = 'location' | 'body' | 'digital' | 'sleep';

export interface ProjectedMapPlace {
  placeId: string;
  label: string;
  x: number; // 0..100 normalized viewport coordinate (fallback canvas)
  y: number; // 0..100 normalized viewport coordinate (fallback canvas)
  lat: number; // real WGS84 latitude for MapLibre / Apple Maps
  lng: number; // real WGS84 longitude for MapLibre / Apple Maps
  isHome: boolean;
  dayMinutes: number;
  totalMinutesAcrossHistory: number;
  visitCount: number;
  medianHrBpm: number | null;
  hrDeltaBpm: number | null;
  digitalMinutes: number;
  topAppName: string | null;
  topAppMinutes: number;
}

export interface ProjectedMapTrail {
  segmentId: string;
  dayId: string;
  points: { x: number; y: number }[];
  geoPoints: [number, number][]; // [lng, lat] GeoJSON LineString coordinates
  distanceMetres: number;
  mode?: string;
  medianHrBpm: number | null;
}

export interface LocationDenominatorView {
  dayId: string;
  homePlaceId: string | null;
  dayDistanceKm: number;
  dayStopCount: number;
  places: ProjectedMapPlace[];
  dayTrails: ProjectedMapTrail[];
  recentTrails: ProjectedMapTrail[];
}

export interface HrCurvePoint {
  minute: number; // 0..1440
  bpm: number;
  zone: 'sleep' | 'calm' | 'elevated' | 'peak';
}

export interface HrPlaceBand {
  startMinute: number;
  endMinute: number;
  label: string;
  placeId?: string;
}

export interface HrAppCallout {
  minute: number;
  appName: string;
  deviceLabel: string;
  medianBpm: number;
  deltaBpm: number;
  durationMinutes: number;
}

export interface BodyDenominatorView {
  dayId: string;
  restingBpm: number | null;
  peakBpm: number | null;
  minBpm: number | null;
  hrvMs: number | null;
  points: HrCurvePoint[];
  workouts: { startMinute: number; endMinute: number; workoutType: string; durationMinutes: number; averageHeartRate?: number }[];
  placeBands: HrPlaceBand[];
  appCallouts: HrAppCallout[];
  sleepContext: { durationMinutes: number; qualityScore?: number; bedtimeLabel: string } | null;
}

export interface DigitalAppImpact {
  deviceId: string;
  deviceLabel: string;
  source: 'desktop' | 'phone';
  appId: string;
  appName: string;
  minutes: number;
  handsOnShare: number | null;
  hrDeltaBpm: number | null;
  topPlaceLabel: string | null;
  eveningMinutes: number;
}

export interface DigitalDenominatorView {
  dayId: string;
  totalMinutes: number;
  attentionScore: number | null; // 0..100 (higher = deeper hands-on focus, lower = higher passive drift)
  attentionLabel: 'Deep focus' | 'Steady' | 'Fragmented' | 'Passive drift' | 'No data';
  handsOnShare: number | null;
  switchesPerHour: number | null;
  devices: { deviceId: string; deviceLabel: string; source: 'desktop' | 'phone'; minutes: number }[];
  apps: DigitalAppImpact[];
  eveningApps: { appName: string; deviceLabel: string; minutes: number }[];
  sleepLink: { bedtimeLabel: string; durationMinutes: number; qualityScore?: number } | null;
}

export interface SleepStageSegment {
  stage: 'deep' | 'rem' | 'core' | 'awake';
  minutes: number;
  share: number; // 0..1
}

export interface SleepNightPoint {
  dayId: string;
  durationMinutes: number;
  bedtimeMinute: number; // minutes from 18:00 (e.g. 23:00 = 300, 00:30 = 390)
  bedtimeLabel: string;
  qualityScore: number | null;
  eveningScreenMinutes: number | null;
  dayMovementKm: number | null;
  nextDayFocusScore: number | null;
}

export interface SleepDenominatorView {
  dayId: string;
  night: {
    startedAt: string;
    endedAt: string;
    bedtimeLabel: string;
    wakeLabel: string;
    durationMinutes: number;
    qualityScore: number | null;
    bedtimeDeltaMinutes: number | null; // vs personal median bedtime
    stages: SleepStageSegment[];
  } | null;
  recentNights: SleepNightPoint[];
  previousEveningApps: { appName: string; deviceLabel: string; minutes: number }[];
  dayMovementKm: number | null;
  nextDayFocusShare: number | null;
}

export interface DenominatorInput {
  dayId: string;
  observations: RawObservation[];
  locationSegments: LocationSegmentRecord[];
  knownPlaceClustering: KnownPlaceClusteringResult;
  devices: DeviceRecord[];
  rules?: DigitalActivityRule[];
  placeLabels?: Record<string, string>;
}

/**
 * Location as the Denominator: projects recurring places & daily trails into a
 * normalized 0..100 map viewport, identifies Home (highest overnight stay overlap),
 * and maps Heart Rate & Digital Attention directly onto every place and trail.
 */
export function buildLocationDenominator(input: DenominatorInput): LocationDenominatorView {
  const { dayId, observations, locationSegments, knownPlaceClustering, devices } = input;
  const rules = input.rules ?? [];
  const placeLabels = input.placeLabels ?? {};

  const realSegments = locationSegments.filter((s) => s.origin !== 'synthetic');
  const assignmentBySeg = new Map(knownPlaceClustering.assignments.map((a) => [a.segmentId, a.placeId]));

  // Compute bounding box across all real places + points for stable day-to-day morphing
  const allCoords: { lat: number; lng: number }[] = [];
  for (const place of knownPlaceClustering.places) {
    allCoords.push({ lat: place.center.latitude, lng: place.center.longitude });
  }
  for (const seg of realSegments) {
    if (seg.center) allCoords.push({ lat: seg.center.latitude, lng: seg.center.longitude });
    for (const p of seg.points) allCoords.push({ lat: p.latitude, lng: p.longitude });
  }

  const project = buildCoordProjector(allCoords);

  // Extract sleep nights & HR samples & digital intervals across history for overlays
  const eligible = observations.filter((o) => o.payload.mocked !== true && Number.isFinite(o.quality) && o.quality >= 0.5);
  const sleepNights = extractSleepRanges(eligible);
  const hrSamples = extractHrSamples(eligible);
  const awakeHr = hrSamples.filter((h) => !sleepNights.some((s) => h.atMs >= s.startMs && h.atMs <= s.endMs));
  const awakeBaselineHr = awakeHr.length >= 3 ? median(awakeHr.map((h) => h.bpm)) : null;
  const digitalIntervals = extractDigitalIntervals(eligible, devices, rules);

  // Identify "Home" automatically: place with the most overnight/sleep stay overlap (or highest total stay duration)
  const overnightByPlace = new Map<string, number>();
  for (const seg of realSegments) {
    if (seg.kind !== 'stay') continue;
    const pid = assignmentBySeg.get(seg.id);
    if (!pid) continue;
    const sMs = Date.parse(seg.startedAt);
    const eMs = Date.parse(seg.endedAt);
    const sleepOv = sleepNights.reduce((acc, n) => acc + overlapMinutes(sMs, eMs, n.startMs, n.endMs), 0);
    const startHour = new Date(sMs).getHours();
    const lateBonus = startHour >= 21 || startHour <= 5 ? seg.durationMinutes * 0.4 : 0;
    overnightByPlace.set(pid, (overnightByPlace.get(pid) ?? 0) + sleepOv + lateBonus);
  }
  let homePlaceId: string | null = null;
  let maxOvernight = 0;
  for (const [pid, score] of overnightByPlace) {
    if (score > maxOvernight) { maxOvernight = score; homePlaceId = pid; }
  }
  if (!homePlaceId && knownPlaceClustering.places.length > 0) {
    homePlaceId = [...knownPlaceClustering.places].sort((a, b) => b.totalMinutes - a.totalMinutes)[0].id;
  }

  const places: ProjectedMapPlace[] = knownPlaceClustering.places.map((place) => {
    const { x, y } = project(place.center.latitude, place.center.longitude);
    const placeSegs = realSegments.filter((s) => s.kind === 'stay' && assignmentBySeg.get(s.id) === place.id);
    const daySegs = placeSegs.filter((s) => s.dayId === dayId);
    const dayMinutes = Math.round(daySegs.reduce((acc, s) => acc + s.durationMinutes, 0));

    // HR overlay at this place (awake only)
    const hrInPlace: number[] = [];
    for (const seg of placeSegs) {
      const sMs = Date.parse(seg.startedAt);
      const eMs = Date.parse(seg.endedAt);
      for (const h of awakeHr) {
        if (h.atMs >= sMs && h.atMs <= eMs) hrInPlace.push(h.bpm);
      }
    }
    const medianHrBpm = hrInPlace.length >= 2 ? Math.round(median(hrInPlace)) : null;
    const hrDeltaBpm = medianHrBpm !== null && awakeBaselineHr !== null ? Math.round(medianHrBpm - awakeBaselineHr) : null;

    // Digital overlay at this place
    let digitalMinutes = 0;
    const appTotals = new Map<string, { name: string; minutes: number }>();
    for (const seg of placeSegs) {
      const sMs = Date.parse(seg.startedAt);
      const eMs = Date.parse(seg.endedAt);
      for (const dig of digitalIntervals) {
        const ov = overlapMinutes(sMs, eMs, dig.startMs, dig.endMs);
        if (ov < 0.25) continue;
        digitalMinutes += ov;
        const cur = appTotals.get(dig.appId) ?? { name: dig.appName, minutes: 0 };
        cur.minutes += ov;
        appTotals.set(dig.appId, cur);
      }
    }
    const topApp = [...appTotals.values()].sort((a, b) => b.minutes - a.minutes)[0] ?? null;

    return {
      placeId: place.id,
      label: placeLabels[place.id] ?? place.label,
      x,
      y,
      lat: place.center.latitude,
      lng: place.center.longitude,
      isHome: place.id === homePlaceId,
      dayMinutes,
      totalMinutesAcrossHistory: place.totalMinutes,
      visitCount: place.visitCount,
      medianHrBpm,
      hrDeltaBpm,
      digitalMinutes: Math.round(digitalMinutes),
      topAppName: topApp ? topApp.name : null,
      topAppMinutes: topApp ? Math.round(topApp.minutes) : 0,
    };
  });

  const buildTrail = (seg: LocationSegmentRecord): ProjectedMapTrail | null => {
    const rawPts = seg.points.length >= 2
      ? seg.points.map((p) => project(p.latitude, p.longitude))
      : [];
    let geoPts: [number, number][] = seg.points.length >= 2
      ? seg.points.map((p) => [p.longitude, p.latitude])
      : [];
    // If a journey has <2 raw points, connect consecutive stays on that day so the trail is always smooth
    let pts = rawPts;
    if (pts.length < 2) {
      const dayStays = realSegments
        .filter((s) => s.dayId === seg.dayId && s.kind === 'stay' && s.center)
        .sort((a, b) => a.startedAt.localeCompare(b.startedAt));
      const before = [...dayStays].reverse().find((s) => s.endedAt <= seg.startedAt);
      const after = dayStays.find((s) => s.startedAt >= seg.endedAt);
      if (before?.center && after?.center) {
        const p1 = project(before.center.latitude, before.center.longitude);
        const p2 = project(after.center.latitude, after.center.longitude);
        pts = [p1, { x: (p1.x + p2.x) / 2 + 2.5, y: (p1.y + p2.y) / 2 - 2.5 }, p2];
        const midLng = (before.center.longitude + after.center.longitude) / 2;
        const midLat = (before.center.latitude + after.center.latitude) / 2;
        geoPts = [
          [before.center.longitude, before.center.latitude],
          [midLng + 0.0012, midLat + 0.0008],
          [after.center.longitude, after.center.latitude],
        ];
      }
    }
    if (pts.length < 2) return null;
    const sMs = Date.parse(seg.startedAt);
    const eMs = Date.parse(seg.endedAt);
    const segHr = awakeHr.filter((h) => h.atMs >= sMs && h.atMs <= eMs).map((h) => h.bpm);
    return {
      segmentId: seg.id,
      dayId: seg.dayId,
      points: pts,
      geoPoints: geoPts,
      distanceMetres: seg.distanceMetres,
      mode: seg.mode,
      medianHrBpm: segHr.length > 0 ? Math.round(median(segHr)) : null,
    };
  };

  const allJourneys = realSegments.filter((s) => s.kind === 'journey');
  const dayTrails = allJourneys.filter((s) => s.dayId === dayId).map(buildTrail).filter((t): t is ProjectedMapTrail => t !== null);
  const recentTrails = allJourneys.filter((s) => s.dayId !== dayId).slice(-16).map(buildTrail).filter((t): t is ProjectedMapTrail => t !== null);
  const dayDistanceKm = Math.round((allJourneys.filter((s) => s.dayId === dayId).reduce((acc, s) => acc + s.distanceMetres, 0) / 1000) * 10) / 10;
  const dayStopCount = new Set(realSegments.filter((s) => s.dayId === dayId && s.kind === 'stay').map((s) => assignmentBySeg.get(s.id) ?? s.id)).size;

  return { dayId, homePlaceId, dayDistanceKm, dayStopCount, places, dayTrails, recentTrails };
}

/**
 * Body & Heart Rate as the Denominator: builds the 24h HR curve, workout zones,
 * overlapping Place bands, seated App HR spike callouts, and Sleep context.
 */
export function buildBodyDenominator(input: DenominatorInput): BodyDenominatorView {
  const { dayId, observations, locationSegments, knownPlaceClustering, devices } = input;
  const rules = input.rules ?? [];
  const placeLabels = input.placeLabels ?? {};

  const fusion = buildLifeDayFusion({ dayId, observations, locationSegments, knownPlaceClustering, devices, rules, placeLabels });
  const dayStartMs = localDayStartMs(dayId);
  const dayEndMs = dayStartMs + 86_400_000;
  const eligible = observations.filter((o) => o.payload.mocked !== true && Number.isFinite(o.quality) && o.quality >= 0.5);

  const sleepStartMs = fusion.summary.sleep ? Date.parse(fusion.summary.sleep.startedAt) : 0;
  const sleepEndMs = fusion.summary.sleep ? Date.parse(fusion.summary.sleep.endedAt) : 0;
  const restingBpm = fusion.summary.awakeHeartRateMedianBpm;

  const dayHr = extractHrSamples(eligible)
    .filter((h) => h.atMs >= dayStartMs && h.atMs < dayEndMs)
    .sort((a, b) => a.atMs - b.atMs);

  const points: HrCurvePoint[] = dayHr.map((h) => {
    const minute = Math.max(0, Math.min(1440, Math.round((h.atMs - dayStartMs) / 60_000)));
    const inSleep = Boolean(fusion.summary.sleep && h.atMs >= sleepStartMs && h.atMs <= sleepEndMs);
    const delta = restingBpm !== null ? h.bpm - restingBpm : 0;
    const zone: HrCurvePoint['zone'] = inSleep
      ? 'sleep'
      : delta >= 35 || h.bpm >= 115
        ? 'peak'
        : delta >= 12
          ? 'elevated'
          : 'calm';
    return { minute, bpm: Math.round(h.bpm), zone };
  });

  const workouts = fusion.tracks.health
    .filter((h) => h.kind === 'workout')
    .map((w) => ({
      startMinute: w.startMinute,
      endMinute: w.endMinute,
      workoutType: w.label,
      durationMinutes: Math.max(1, w.endMinute - w.startMinute),
      averageHeartRate: w.value,
    }));

  const placeBands: HrPlaceBand[] = fusion.tracks.places
    .filter((p) => p.kind === 'stay')
    .map((p) => ({ startMinute: p.startMinute, endMinute: p.endMinute, label: p.label, placeId: p.placeId }));

  // Seated App HR spikes on this day
  const digitalIntervals = extractDigitalIntervals(eligible, devices, rules).filter((d) => d.endMs > dayStartMs && d.startMs < dayEndMs);
  const appCallouts: HrAppCallout[] = [];
  if (restingBpm !== null) {
    for (const dig of digitalIntervals) {
      if (dig.durationMinutes < 10) continue;
      const samples = dayHr.filter((h) => h.atMs >= dig.startMs && h.atMs <= dig.endMs);
      if (samples.length === 0) continue;
      const med = Math.round(median(samples.map((s) => s.bpm)));
      const delta = med - restingBpm;
      if (delta >= 8 && delta < 40) {
        appCallouts.push({
          minute: Math.max(0, Math.min(1440, Math.round(((dig.startMs + dig.endMs) / 2 - dayStartMs) / 60_000))),
          appName: dig.appName,
          deviceLabel: dig.deviceLabel,
          medianBpm: med,
          deltaBpm: delta,
          durationMinutes: Math.round(dig.durationMinutes),
        });
      }
    }
  }
  appCallouts.sort((a, b) => b.deltaBpm - a.deltaBpm);

  return {
    dayId,
    restingBpm,
    peakBpm: points.length > 0 ? Math.max(...points.map((p) => p.bpm)) : null,
    minBpm: points.length > 0 ? Math.min(...points.map((p) => p.bpm)) : null,
    hrvMs: fusion.summary.hrvMedianMs,
    points,
    workouts,
    placeBands,
    appCallouts: appCallouts.slice(0, 5),
    sleepContext: fusion.summary.sleep
      ? {
          durationMinutes: fusion.summary.sleep.durationMinutes,
          qualityScore: fusion.summary.sleep.qualityScore,
          bedtimeLabel: formatClock(fusion.summary.sleep.startedAt),
        }
      : null,
  };
}

/**
 * Digital Attention as the Denominator: computes honest Attention Score (0..100)
 * from hands-on engagement + switching rhythm (never guessing unmeasured time),
 * plus HR lift, Place concentration, and Evening-to-Sleep overlays per app.
 */
export function buildDigitalDenominator(input: DenominatorInput): DigitalDenominatorView {
  const { dayId, observations, locationSegments, knownPlaceClustering, devices } = input;
  const rules = input.rules ?? [];
  const placeLabels = input.placeLabels ?? {};

  const dayStartMs = localDayStartMs(dayId);
  const dayEndMs = dayStartMs + 86_400_000;
  const eligible = observations.filter((o) => o.payload.mocked !== true && Number.isFinite(o.quality) && o.quality >= 0.5);

  const dayDigital = extractDigitalIntervals(eligible, devices, rules)
    .map((d) => {
      const s = Math.max(dayStartMs, d.startMs);
      const e = Math.min(dayEndMs, d.endMs);
      if (e <= s) return null;
      const frac = (e - s) / Math.max(1, d.endMs - d.startMs);
      return {
        ...d,
        startMs: s,
        endMs: e,
        durationMinutes: (e - s) / 60_000,
        interactiveMinutes: d.interactiveMinutes * frac,
        measuredMinutes: d.measuredMinutes * frac,
      };
    })
    .filter((d): d is NonNullable<typeof d> => d !== null && d.durationMinutes >= 0.25);

  const totalMinutes = Math.round(dayDigital.reduce((acc, d) => acc + d.durationMinutes, 0));
  const interactiveSum = dayDigital.reduce((acc, d) => acc + d.interactiveMinutes, 0);
  const measuredSum = dayDigital.reduce((acc, d) => acc + d.measuredMinutes, 0);
  const handsOnShare = totalMinutes >= 10 && measuredSum / Math.max(1, totalMinutes) >= 0.5
    ? Math.round((interactiveSum / Math.max(0.1, measuredSum)) * 100)
    : null;
  const switchesPerHour = totalMinutes >= 15
    ? Math.round((dayDigital.length / (totalMinutes / 60)) * 10) / 10
    : null;

  // Honest Attention Score (0..100): combines hands-on share (70%) + sustained focus rhythm (30%)
  let attentionScore: number | null = null;
  let attentionLabel: DigitalDenominatorView['attentionLabel'] = 'No data';
  if (totalMinutes >= 15) {
    const focusComponent = handsOnShare !== null ? handsOnShare : 65;
    const switchPenalty = switchesPerHour !== null ? Math.min(100, Math.max(0, 100 - Math.max(0, switchesPerHour - 3) * 8)) : 70;
    attentionScore = Math.round(Math.max(10, Math.min(100, focusComponent * 0.7 + switchPenalty * 0.3)));
    attentionLabel = attentionScore >= 75 ? 'Deep focus' : attentionScore >= 55 ? 'Steady' : attentionScore >= 38 ? 'Fragmented' : 'Passive drift';
  }

  // Per-device totals
  const deviceMap = new Map<string, { deviceId: string; deviceLabel: string; source: 'desktop' | 'phone'; minutes: number }>();
  for (const d of dayDigital) {
    const cur = deviceMap.get(d.deviceId) ?? { deviceId: d.deviceId, deviceLabel: d.deviceLabel, source: d.source, minutes: 0 };
    cur.minutes += d.durationMinutes;
    deviceMap.set(d.deviceId, cur);
  }

  // HR & Place lookup for per-app cross-mapping
  const sleepNights = extractSleepRanges(eligible);
  const awakeHr = extractHrSamples(eligible).filter((h) => !sleepNights.some((s) => h.atMs >= s.startMs && h.atMs <= s.endMs));
  const baselineHr = awakeHr.length >= 3 ? median(awakeHr.map((h) => h.bpm)) : null;
  const assignmentBySeg = new Map(knownPlaceClustering.assignments.map((a) => [a.segmentId, a.placeId]));
  const placeNameById = new Map(knownPlaceClustering.places.map((p) => [p.id, placeLabels[p.id] ?? p.label]));
  const dayStays = locationSegments.filter((s) => s.origin !== 'synthetic' && s.kind === 'stay' && Date.parse(s.endedAt) > dayStartMs && Date.parse(s.startedAt) < dayEndMs);

  const byDeviceApp = new Map<string, typeof dayDigital>();
  for (const d of dayDigital) {
    const key = `${d.deviceId}:${d.appId}`;
    const list = byDeviceApp.get(key) ?? [];
    list.push(d);
    byDeviceApp.set(key, list);
  }

  const apps: DigitalAppImpact[] = [...byDeviceApp.values()].map((sessions) => {
    const mins = sessions.reduce((a, s) => a + s.durationMinutes, 0);
    const inter = sessions.reduce((a, s) => a + s.interactiveMinutes, 0);
    const meas = sessions.reduce((a, s) => a + s.measuredMinutes, 0);
    const eveningMin = sessions.filter((s) => new Date(s.startMs).getHours() >= 21).reduce((a, s) => a + s.durationMinutes, 0);

    const hrVals: number[] = [];
    for (const s of sessions) {
      for (const h of awakeHr) {
        if (h.atMs >= s.startMs && h.atMs <= s.endMs) hrVals.push(h.bpm);
      }
    }
    const hrDeltaBpm = hrVals.length >= 2 && baselineHr !== null ? Math.round(median(hrVals) - baselineHr) : null;

    const placeMins = new Map<string, number>();
    for (const s of sessions) {
      for (const stay of dayStays) {
        const ov = overlapMinutes(s.startMs, s.endMs, Date.parse(stay.startedAt), Date.parse(stay.endedAt));
        if (ov < 0.25) continue;
        const pid = assignmentBySeg.get(stay.id);
        const label = pid ? (placeNameById.get(pid) ?? pid) : 'Stay';
        placeMins.set(label, (placeMins.get(label) ?? 0) + ov);
      }
    }
    const topPlace = [...placeMins.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

    return {
      deviceId: sessions[0].deviceId,
      deviceLabel: sessions[0].deviceLabel,
      source: sessions[0].source,
      appId: sessions[0].appId,
      appName: sessions[0].appName,
      minutes: Math.round(mins),
      handsOnShare: meas >= 2 ? Math.round((inter / meas) * 100) : null,
      hrDeltaBpm,
      topPlaceLabel: topPlace,
      eveningMinutes: Math.round(eveningMin),
    };
  }).filter((a) => a.minutes > 0).sort((a, b) => b.minutes - a.minutes);

  const eveningApps = apps
    .filter((a) => a.eveningMinutes > 0)
    .sort((a, b) => b.eveningMinutes - a.eveningMinutes)
    .slice(0, 5)
    .map((a) => ({ appName: a.appName, deviceLabel: a.deviceLabel, minutes: a.eveningMinutes }));

  // Same-evening sleep night (started on dayId evening or early next morning)
  const nightStartingToday = sleepNights.find((n) => n.nightDayId === dayId) ?? null;

  return {
    dayId,
    totalMinutes,
    attentionScore,
    attentionLabel,
    handsOnShare,
    switchesPerHour,
    devices: [...deviceMap.values()].map((d) => ({ ...d, minutes: Math.round(d.minutes) })).sort((a, b) => b.minutes - a.minutes),
    apps: apps.slice(0, 10),
    eveningApps,
    sleepLink: nightStartingToday
      ? {
          bedtimeLabel: formatClock(new Date(nightStartingToday.startMs).toISOString()),
          durationMinutes: nightStartingToday.durationMinutes,
          qualityScore: nightStartingToday.qualityScore,
        }
      : null,
  };
}

/**
 * Sleep as the Denominator: builds the nocturnal hypnogram stage breakdown,
 * multi-night bedtime & quality trend, and overlays Previous Evening Apps,
 * Daytime Movement, and Next-Day Focus Share.
 */
export function buildSleepDenominator(input: DenominatorInput): SleepDenominatorView {
  const { dayId, observations, locationSegments, devices } = input;
  const rules = input.rules ?? [];

  const eligible = observations.filter((o) => o.payload.mocked !== true && Number.isFinite(o.quality) && o.quality >= 0.5);
  const sleepNights = extractSleepRanges(eligible).sort((a, b) => a.wakeDayId.localeCompare(b.wakeDayId));
  const digitalIntervals = extractDigitalIntervals(eligible, devices, rules);

  const selectedNight = sleepNights.find((n) => n.wakeDayId === dayId) ?? sleepNights.find((n) => n.nightDayId === dayId) ?? null;
  const allBedtimes = sleepNights.map((n) => n.bedtimeFrom18);
  const medianBedtime = allBedtimes.length >= 3 ? median(allBedtimes) : null;

  const nightStages = (n: SleepRange): SleepStageSegment[] => {
    const raw: { stage: SleepStageSegment['stage']; minutes: number }[] = [];
    if (n.deepMinutes) raw.push({ stage: 'deep', minutes: n.deepMinutes });
    if (n.remMinutes) raw.push({ stage: 'rem', minutes: n.remMinutes });
    if (n.lightMinutes) raw.push({ stage: 'core', minutes: n.lightMinutes });
    if (n.awakeMinutes) raw.push({ stage: 'awake', minutes: n.awakeMinutes });
    const total = raw.reduce((acc, s) => acc + s.minutes, 0);
    if (total <= 0) return [{ stage: 'core', minutes: n.durationMinutes, share: 1 }];
    return raw.map((s) => ({ ...s, share: s.minutes / total }));
  };

  // Previous evening apps (21:00..02:00 before this sleep night)
  const eveDayId = selectedNight ? selectedNight.nightDayId : addDays(dayId, -1);
  const eveAppsMap = new Map<string, { appName: string; deviceLabel: string; minutes: number }>();
  for (const d of digitalIntervals) {
    const start = new Date(d.startMs);
    const hr = start.getHours();
    const dId = hr >= 21 ? localDayId(start) : hr < 2 ? addDays(localDayId(start), -1) : null;
    if (dId !== eveDayId) continue;
    const key = `${d.deviceId}:${d.appId}`;
    const cur = eveAppsMap.get(key) ?? { appName: d.appName, deviceLabel: d.deviceLabel, minutes: 0 };
    cur.minutes += d.durationMinutes;
    eveAppsMap.set(key, cur);
  }
  const previousEveningApps = [...eveAppsMap.values()]
    .map((a) => ({ ...a, minutes: Math.round(a.minutes) }))
    .filter((a) => a.minutes > 0)
    .sort((a, b) => b.minutes - a.minutes)
    .slice(0, 5);

  // Movement on the evening day (before sleep)
  const moveKmForDay = (dId: string): number | null => {
    const segs = locationSegments.filter((s) => s.origin !== 'synthetic' && s.dayId === dId);
    if (segs.length === 0) return null;
    return Math.round((segs.filter((s) => s.kind === 'journey').reduce((acc, s) => acc + s.distanceMetres, 0) / 1000) * 10) / 10;
  };

  const focusShareForDay = (dId: string): number | null => {
    const dStart = localDayStartMs(dId);
    const dEnd = dStart + 86_400_000;
    const slices = digitalIntervals.filter((d) => d.endMs > dStart && d.startMs < dEnd);
    const inter = slices.reduce((a, s) => a + s.interactiveMinutes, 0);
    const meas = slices.reduce((a, s) => a + s.measuredMinutes, 0);
    return meas >= 15 ? Math.round((inter / meas) * 100) : null;
  };

  const eveningScreenForDay = (dId: string): number | null => {
    const slices = digitalIntervals.filter((d) => {
      const s = new Date(d.startMs);
      const hr = s.getHours();
      const nightId = hr >= 21 ? localDayId(s) : hr < 2 ? addDays(localDayId(s), -1) : null;
      return nightId === dId;
    });
    return slices.length > 0 ? Math.round(slices.reduce((a, s) => a + s.durationMinutes, 0)) : null;
  };

  const recentNights: SleepNightPoint[] = sleepNights.slice(-14).map((n) => ({
    dayId: n.wakeDayId,
    durationMinutes: n.durationMinutes,
    bedtimeMinute: n.bedtimeFrom18,
    bedtimeLabel: formatClock(new Date(n.startMs).toISOString()),
    qualityScore: n.qualityScore ?? null,
    eveningScreenMinutes: eveningScreenForDay(n.nightDayId),
    dayMovementKm: moveKmForDay(n.nightDayId),
    nextDayFocusScore: focusShareForDay(n.wakeDayId),
  }));

  return {
    dayId,
    night: selectedNight
      ? {
          startedAt: new Date(selectedNight.startMs).toISOString(),
          endedAt: new Date(selectedNight.endMs).toISOString(),
          bedtimeLabel: formatClock(new Date(selectedNight.startMs).toISOString()),
          wakeLabel: formatClock(new Date(selectedNight.endMs).toISOString()),
          durationMinutes: selectedNight.durationMinutes,
          qualityScore: selectedNight.qualityScore ?? null,
          bedtimeDeltaMinutes: medianBedtime !== null ? Math.round(selectedNight.bedtimeFrom18 - medianBedtime) : null,
          stages: nightStages(selectedNight),
        }
      : null,
    recentNights,
    previousEveningApps,
    dayMovementKm: moveKmForDay(eveDayId),
    nextDayFocusShare: focusShareForDay(selectedNight?.wakeDayId ?? dayId),
  };
}

// --- Pure internal helpers ---

interface SleepRange {
  nightDayId: string;
  wakeDayId: string;
  startMs: number;
  endMs: number;
  durationMinutes: number;
  bedtimeFrom18: number;
  qualityScore?: number;
  deepMinutes?: number;
  remMinutes?: number;
  lightMinutes?: number;
  awakeMinutes?: number;
}

function extractSleepRanges(observations: RawObservation[]): SleepRange[] {
  const results: SleepRange[] = [];
  for (const obs of observations) {
    if (obs.source !== 'health' || obs.kind !== 'health_sample') continue;
    const metric = typeof obs.payload.metric === 'string' ? obs.payload.metric.toLowerCase() : '';
    if (metric !== 'sleep' && metric !== 'sleep_session') continue;
    const startMs = Date.parse(obs.startedAt);
    const endMs = Date.parse(obs.endedAt ?? '');
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) continue;
    const durationMinutes = typeof obs.payload.durationMinutes === 'number'
      ? obs.payload.durationMinutes
      : Math.round((endMs - startMs) / 60_000);
    if (durationMinutes < 120 || durationMinutes > 16 * 60) continue;

    const start = new Date(startMs);
    const end = new Date(endMs);
    const startHr = start.getHours();
    const nightDate = new Date(start);
    if (startHr < 12) nightDate.setDate(nightDate.getDate() - 1);
    const bedtimeFrom18 = startHr >= 18
      ? (startHr - 18) * 60 + start.getMinutes()
      : (startHr + 6) * 60 + start.getMinutes();

    results.push({
      nightDayId: localDayId(nightDate),
      wakeDayId: localDayId(end),
      startMs,
      endMs,
      durationMinutes,
      bedtimeFrom18,
      ...(typeof obs.payload.sleepQuality === 'number' ? { qualityScore: obs.payload.sleepQuality } : {}),
      ...(typeof obs.payload.deepMinutes === 'number' ? { deepMinutes: obs.payload.deepMinutes } : {}),
      ...(typeof obs.payload.remMinutes === 'number' ? { remMinutes: obs.payload.remMinutes } : {}),
      ...(typeof obs.payload.lightMinutes === 'number' ? { lightMinutes: obs.payload.lightMinutes } : {}),
      ...(typeof obs.payload.awakeMinutes === 'number' ? { awakeMinutes: obs.payload.awakeMinutes } : {}),
    });
  }
  return results;
}

function extractHrSamples(observations: RawObservation[]) {
  const samples: { atMs: number; bpm: number }[] = [];
  for (const obs of observations) {
    if (obs.source !== 'health' || obs.kind !== 'health_sample') continue;
    const metric = typeof obs.payload.metric === 'string' ? obs.payload.metric.toLowerCase() : '';
    const bpm = Number(obs.payload.bpm ?? obs.payload.heartRateBpm ?? (metric === 'heart_rate' ? obs.payload.value : NaN));
    const atMs = Date.parse(obs.startedAt);
    if (Number.isFinite(bpm) && bpm >= 30 && bpm <= 220 && Number.isFinite(atMs)) {
      samples.push({ atMs, bpm });
    }
  }
  return samples;
}

function extractDigitalIntervals(observations: RawObservation[], devices: DeviceRecord[], rules: DigitalActivityRule[]) {
  return extractCleanDigitalIntervals(observations, devices, rules, { minDurationMinutes: 0.25 });
}

function buildCoordProjector(coords: { lat: number; lng: number }[]) {
  if (coords.length === 0) return () => ({ x: 50, y: 50 });
  const lats = coords.map((c) => c.lat);
  const lngs = coords.map((c) => c.lng);
  const minLat = Math.min(...lats), maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs), maxLng = Math.max(...lngs);
  const spanLat = Math.max(0.004, maxLat - minLat);
  const spanLng = Math.max(0.004, maxLng - minLng);
  return (lat: number, lng: number) => ({
    x: Math.round((14 + ((lng - minLng) / spanLng) * 72) * 10) / 10,
    y: Math.round((16 + (1 - (lat - minLat) / spanLat) * 68) * 10) / 10,
  });
}

function localDayStartMs(dayId: string): number {
  const [y, m, d] = dayId.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0).getTime();
}

function localDayId(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function addDays(dayId: string, offset: number): string {
  const d = new Date(`${dayId}T12:00:00`);
  d.setDate(d.getDate() + offset);
  return localDayId(d);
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

function formatClock(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}
