import type { DeviceRecord, DiscoveryFeedbackEntry, LocationSegmentRecord, RawObservation } from '../data/contracts';
import type { DigitalActivityRule } from '../domain/types';
import type { KnownPlaceClusteringResult } from '../reconstruction/knownPlaceEngine';
import { normalizeDigitalApplication, normalizeDigitalDomain } from '../reconstruction/digitalActivityClassifier';
import { stableHash } from './utils';

export type DiscoveryMaturity = 'early_signal' | 'emerging' | 'established';
export type DiscoveryPrimitive =
  | 'place_signature'
  | 'place_behavior'
  | 'app_physiology'
  | 'universal_same_day'
  | 'universal_next_day';

export interface BottomUpDiscovery {
  id: string;
  primitive: DiscoveryPrimitive;
  maturity: DiscoveryMaturity;
  title: string;
  summary: string;
  coachingNote: string;
  domains: ('location' | 'health' | 'digital')[];
  sampleCount: number;
  daySpan: number;
  strengthScore: number;
  correlation?: number;
  fdrQValue?: number;
  comparison?: { labels: [string, string]; values: [number, number]; unit: string };
  evidence: string[];
  alternatives: string[];
  observationIds: string[];
  subjectKey: string;
}

export interface PullLearningPrompt {
  id: string;
  kind: 'name_place' | 'clarify_app' | 'verify_signal';
  priority: number;
  question: string;
  context: string;
  targetId: string;
  suggestedLabels?: string[];
}

export interface DailyFeatureMeta {
  id: string;
  label: string;
  shortLabel: string;
  domain: 'location' | 'health' | 'digital';
  unit: string;
  /** Group key used to prevent tautological part-to-whole correlations on the same day. */
  familyKey: string;
  /** Higher value wording (e.g., 'later', 'higher', 'longer'). */
  higherWord?: string;
  lowerWord?: string;
  formatValue: (v: number) => string;
}

export interface DailyFeatureRow {
  dayId: string;
  weekday: number;
  values: Record<string, number>;
  observationIds: Record<string, string[]>;
}

export interface DailyFeatureMatrix {
  features: DailyFeatureMeta[];
  rows: DailyFeatureRow[];
}

export interface BottomUpDiscoveryResult {
  discoveries: BottomUpDiscovery[];
  learningPrompts: PullLearningPrompt[];
  observedDomains: ('location' | 'health' | 'digital')[];
  featureCount: number;
  evaluatedPairCount: number;
}

interface DigitalInterval {
  id: string;
  deviceId: string;
  deviceLabel: string;
  appId: string;
  deviceAppKey: string;
  appName: string;
  startMs: number;
  endMs: number;
  durationMinutes: number;
  interactiveMinutes: number;
  measuredEngagementMinutes: number;
  source: 'desktop' | 'phone';
}

interface HeartRateSample {
  id: string;
  atMs: number;
  bpm: number;
}

interface SleepNight {
  id: string;
  nightDayId: string;
  startMs: number;
  endMs: number;
  weekday: number;
  onsetMinutesFromEvening: number; // minutes past midnight (e.g. 23:00 = 1380, 00:30 = 1470)
  durationMinutes: number;
  qualityScore?: number; // 0..100 (deep+REM share % or explicit quality)
}

interface PlaceStay {
  segmentId: string;
  placeId: string;
  placeLabel: string;
  startMs: number;
  endMs: number;
  durationMinutes: number;
  awakeMinutes: number;
}

/**
 * Layer 1 Universal Bottom-Up Discovery Engine.
 *
 * Combines:
 * 1) A general Daily Feature Matrix + All-Pairs Scanner (same-day AND next-day lag)
 *    with Spearman rank correlation, weekday matching, and Benjamini–Hochberg FDR
 *    protection — automatically cross-correlating EVERY combination of Health,
 *    Location, and Device-Qualified Digital features without hardcoded templates.
 * 2) Awake-only, device-qualified sub-day episode primitives for minute-level
 *    overlaps (Place × HR, Place × App rate, Seated App × HR).
 */
export function runBottomUpDiscovery(input: {
  observations: RawObservation[];
  locationSegments: LocationSegmentRecord[];
  knownPlaceClustering: KnownPlaceClusteringResult;
  devices: DeviceRecord[];
  rules?: DigitalActivityRule[];
  placeLabels?: Record<string, string>;
  discoveryFeedback?: Record<string, DiscoveryFeedbackEntry>;
  now?: Date;
}): BottomUpDiscoveryResult {
  const now = input.now ?? new Date();
  const nowMs = now.getTime();
  const cutoffMs = nowMs - 90 * 86_400_000;
  const rules = input.rules ?? [];
  const placeLabels = input.placeLabels ?? {};

  const eligible = input.observations.filter((obs) => {
    if (obs.payload.mocked === true) return false;
    if (!Number.isFinite(obs.quality) || obs.quality < 0.5) return false;
    const captured = Date.parse(obs.capturedAt);
    const started = Date.parse(obs.startedAt);
    return Number.isFinite(captured) && captured <= nowMs + 60_000 && Number.isFinite(started) && started >= cutoffMs;
  });

  const digital = extractDigitalIntervals(eligible, input.devices, rules);
  const heartRates = extractHeartRateSamples(eligible);
  const sleepNights = extractSleepNights(eligible);
  const stays = extractPlaceStays(input.locationSegments, input.knownPlaceClustering, sleepNights, placeLabels, cutoffMs, nowMs);

  const observedDomains: ('location' | 'health' | 'digital')[] = [];
  if (stays.length > 0 || input.locationSegments.some((s) => s.kind === 'journey' && s.origin !== 'synthetic')) observedDomains.push('location');
  if (heartRates.length > 0 || sleepNights.length > 0 || eligible.some((o) => o.source === 'health')) observedDomains.push('health');
  if (digital.length > 0) observedDomains.push('digital');

  // CRITICAL FIX: Awake baseline HR excludes overnight sleep intervals so sleeping HR
  // (~50 bpm) never drags down the daytime baseline and causes false awake elevations.
  const awakeHeartRates = heartRates.filter((hr) => !isDuringSleep(hr.atMs, sleepNights));
  const hrPool = (awakeHeartRates.length >= 10 ? awakeHeartRates : heartRates).map((s) => s.bpm).sort((a, b) => a - b);
  const seatedPool = hrPool.length >= 12 ? hrPool.slice(0, Math.ceil(hrPool.length * 0.75)) : hrPool;
  const awakeBaselineHr = median(seatedPool);
  const awakeBaselineHrMad = Math.max(3, mad(seatedPool, awakeBaselineHr));

  const discoveries: BottomUpDiscovery[] = [];
  const learningPrompts: PullLearningPrompt[] = [];

  // 1. Sub-day minute-level episode primitives (awake-only + device-qualified)
  const placeResults = discoverPlaceSignatures(stays, awakeHeartRates, digital, awakeBaselineHr, awakeBaselineHrMad);
  discoveries.push(...placeResults.discoveries);
  learningPrompts.push(...placeResults.prompts);
  discoveries.push(...discoverPlaceBehaviorShifts(stays, digital));
  discoveries.push(...discoverAppPhysiologyShifts(digital, awakeHeartRates, awakeBaselineHr, awakeBaselineHrMad));

  // 2. Universal All-Pairs Daily & Next-Day Lagged Scanner (every Feature X × every Feature Y)
  const matrix = buildDailyFeatureMatrix({
    eligible,
    digital,
    heartRates,
    awakeHeartRates,
    sleepNights,
    stays,
    locationSegments: input.locationSegments,
    awakeBaselineHr,
    cutoffMs,
    nowMs,
  });
  const universal = scanUniversalFeaturePairs(matrix);
  discoveries.push(...universal.discoveries);

  // Filter out discoveries explicitly challenged by the user (unless they want to view them separately).
  const feedback = input.discoveryFeedback ?? {};
  const activeDiscoveries = discoveries.filter((d) => feedback[d.id]?.answer !== 'does_not_fit');

  // Diversity-preserving 2-pass ranking:
  // Pass 1 guarantees the top discovery from every active primitive is represented
  // so no high-volume primitive (like universal pairs) can crowd out episode primitives.
  // Pass 2 fills remaining slots up to 12 by strength score with per-primitive caps.
  const sorted = activeDiscoveries.sort((a, b) => b.strengthScore - a.strengthScore || b.sampleCount - a.sampleCount || a.id.localeCompare(b.id));
  const ranked: BottomUpDiscovery[] = [];
  const primitiveCounts = new Map<DiscoveryPrimitive, number>();
  const seenSubjects = new Set<string>();
  const primitiveOrder: DiscoveryPrimitive[] = ['place_signature', 'place_behavior', 'app_physiology', 'universal_same_day', 'universal_next_day'];
  for (const prim of primitiveOrder) {
    const best = sorted.find((item) => item.primitive === prim && !seenSubjects.has(item.subjectKey));
    if (!best) continue;
    ranked.push(best);
    primitiveCounts.set(prim, 1);
    seenSubjects.add(best.subjectKey);
  }
  for (const item of sorted) {
    if (seenSubjects.has(item.subjectKey)) continue;
    const count = primitiveCounts.get(item.primitive) ?? 0;
    const cap = item.primitive.startsWith('universal_') ? 5 : 3;
    if (count >= cap) continue;
    ranked.push(item);
    primitiveCounts.set(item.primitive, count + 1);
    seenSubjects.add(item.subjectKey);
    if (ranked.length >= 12) break;
  }
  ranked.sort((a, b) => b.strengthScore - a.strengthScore || b.sampleCount - a.sampleCount || a.id.localeCompare(b.id));

  // Pull-based verification prompts for early signals (opt-in, never push-notified).
  for (const item of ranked.filter((d) => d.maturity === 'early_signal' && !feedback[d.id]).slice(0, 2)) {
    learningPrompts.push({
      id: `prompt:verify:${item.id}`,
      kind: 'verify_signal',
      priority: 60 + Math.min(30, Math.round(item.strengthScore * 4)),
      question: `Early signal: "${item.title}" — does this ring true?`,
      context: `${item.summary} Confirming or challenging helps ATIRA calibrate faster.`,
      targetId: item.id,
      suggestedLabels: ['Spot on', 'Off base'],
    });
  }

  return {
    discoveries: ranked,
    learningPrompts: learningPrompts.sort((a, b) => b.priority - a.priority).slice(0, 3),
    observedDomains,
    featureCount: matrix.features.length,
    evaluatedPairCount: universal.evaluatedPairCount,
  };
}

/**
 * Builds an extensible day-by-feature table from all observed sensors.
 * Unobserved days remain `undefined` (never fabricated as zero).
 */
export function buildDailyFeatureMatrix(input: {
  eligible: RawObservation[];
  digital: DigitalInterval[];
  heartRates: HeartRateSample[];
  awakeHeartRates: HeartRateSample[];
  sleepNights: SleepNight[];
  stays: PlaceStay[];
  locationSegments: LocationSegmentRecord[];
  awakeBaselineHr: number;
  cutoffMs: number;
  nowMs: number;
}): DailyFeatureMatrix {
  const metas = new Map<string, DailyFeatureMeta>();
  const rowMap = new Map<string, DailyFeatureRow>();

  const ensureRow = (dayId: string) => {
    let row = rowMap.get(dayId);
    if (!row) {
      row = { dayId, weekday: new Date(`${dayId}T12:00:00`).getDay(), values: {}, observationIds: {} };
      rowMap.set(dayId, row);
    }
    return row;
  };
  const setVal = (dayId: string, meta: DailyFeatureMeta, value: number, obsIds: string[]) => {
    if (!Number.isFinite(value)) return;
    metas.set(meta.id, meta);
    const row = ensureRow(dayId);
    row.values[meta.id] = value;
    row.observationIds[meta.id] = [...new Set([...(row.observationIds[meta.id] ?? []), ...obsIds])];
  };

  // --- HEALTH FEATURES ---
  for (const night of input.sleepNights) {
    setVal(night.nightDayId, {
      id: 'health:sleep_duration', label: 'Sleep duration', shortLabel: 'sleep duration', domain: 'health',
      unit: 'm', familyKey: 'health:sleep', higherWord: 'longer', lowerWord: 'shorter',
      formatValue: (v) => formatMinutesShort(v),
    }, night.durationMinutes, [night.id]);

    setVal(night.nightDayId, {
      id: 'health:sleep_onset', label: 'Bedtime', shortLabel: 'bedtime', domain: 'health',
      unit: 'm', familyKey: 'health:sleep', higherWord: 'later', lowerWord: 'earlier',
      formatValue: (v) => formatEveningClock(v),
    }, night.onsetMinutesFromEvening, [night.id]);

    if (night.qualityScore !== undefined) {
      setVal(night.nightDayId, {
        id: 'health:sleep_quality', label: 'Sleep quality', shortLabel: 'sleep quality', domain: 'health',
        unit: '%', familyKey: 'health:sleep', higherWord: 'higher', lowerWord: 'lower',
        formatValue: (v) => `${Math.round(v)}%`,
      }, night.qualityScore, [night.id]);
    }
  }

  // Awake HR & Workout / Exertion HR per day
  const awakeHrByDay = groupBy(input.awakeHeartRates, (h) => localDayId(new Date(h.atMs)));
  for (const [dayId, samples] of awakeHrByDay) {
    if (samples.length < 3) continue;
    setVal(dayId, {
      id: 'health:awake_hr', label: 'Daytime heart rate', shortLabel: 'daytime heart rate', domain: 'health',
      unit: ' bpm', familyKey: 'health:hr', higherWord: 'higher', lowerWord: 'lower',
      formatValue: (v) => `${Math.round(v)} bpm`,
    }, median(samples.map((s) => s.bpm)), samples.map((s) => s.id));

    const highHr = samples.filter((s) => s.bpm >= input.awakeBaselineHr + 25);
    if (highHr.length >= 2) {
      setVal(dayId, {
        id: 'health:workout_avg_hr', label: 'Workout heart rate', shortLabel: 'workout heart rate', domain: 'health',
        unit: ' bpm', familyKey: 'health:workout', higherWord: 'higher', lowerWord: 'lower',
        formatValue: (v) => `${Math.round(v)} bpm`,
      }, median(highHr.map((s) => s.bpm)), highHr.map((s) => s.id));
    }
  }

  // Explicit health metrics: HRV, Steps, Workout sessions
  const workoutByDay = new Map<string, { minutes: number; hrSum: number; hrCount: number; ids: string[] }>();
  const hrvByDay = new Map<string, { values: number[]; ids: string[] }>();
  const stepsByDay = new Map<string, { total: number; ids: string[] }>();
  for (const obs of input.eligible) {
    if (obs.source !== 'health' || obs.kind !== 'health_sample') continue;
    const dayId = localDayId(new Date(obs.startedAt));
    const metric = typeof obs.payload.metric === 'string' ? obs.payload.metric.toLowerCase() : '';
    const rawHrv = obs.payload.hrvMs ?? obs.payload.hrv ?? (metric === 'hrv' ? obs.payload.value : undefined);
    if (typeof rawHrv === 'number' && Number.isFinite(rawHrv) && rawHrv > 5 && rawHrv < 300) {
      const entry = hrvByDay.get(dayId) ?? { values: [], ids: [] };
      entry.values.push(rawHrv); entry.ids.push(obs.id); hrvByDay.set(dayId, entry);
    }
    const rawSteps = obs.payload.steps ?? (metric === 'steps' ? obs.payload.value : undefined);
    if (typeof rawSteps === 'number' && Number.isFinite(rawSteps) && rawSteps >= 0 && rawSteps < 200_000) {
      const entry = stepsByDay.get(dayId) ?? { total: 0, ids: [] };
      entry.total += rawSteps; entry.ids.push(obs.id); stepsByDay.set(dayId, entry);
    }
    if (metric === 'workout' || obs.payload.workoutType !== undefined) {
      const startMs = Date.parse(obs.startedAt);
      const endMs = Date.parse(obs.endedAt ?? '');
      const minutes = Number.isFinite(endMs) && endMs > startMs ? (endMs - startMs) / 60_000 : Number(obs.payload.durationMinutes ?? 0);
      if (minutes > 5) {
        const entry = workoutByDay.get(dayId) ?? { minutes: 0, hrSum: 0, hrCount: 0, ids: [] };
        entry.minutes += minutes;
        entry.ids.push(obs.id);
        const avgHr = obs.payload.averageHeartRate ?? obs.payload.avgHeartRate ?? obs.payload.bpm;
        if (typeof avgHr === 'number' && Number.isFinite(avgHr) && avgHr >= 60 && avgHr <= 220) {
          entry.hrSum += avgHr; entry.hrCount += 1;
        }
        workoutByDay.set(dayId, entry);
      }
    }
  }
  for (const [dayId, entry] of hrvByDay) {
    setVal(dayId, {
      id: 'health:hrv', label: 'HRV', shortLabel: 'HRV', domain: 'health',
      unit: ' ms', familyKey: 'health:hrv', higherWord: 'higher', lowerWord: 'lower',
      formatValue: (v) => `${Math.round(v)} ms`,
    }, median(entry.values), entry.ids);
  }
  for (const [dayId, entry] of stepsByDay) {
    setVal(dayId, {
      id: 'health:steps', label: 'Daily steps', shortLabel: 'daily steps', domain: 'health',
      unit: ' steps', familyKey: 'health:movement', higherWord: 'higher', lowerWord: 'lower',
      formatValue: (v) => `${Math.round(v).toLocaleString()} steps`,
    }, entry.total, entry.ids);
  }
  for (const [dayId, entry] of workoutByDay) {
    setVal(dayId, {
      id: 'health:workout_minutes', label: 'Workout duration', shortLabel: 'workout duration', domain: 'health',
      unit: 'm', familyKey: 'health:workout', higherWord: 'longer', lowerWord: 'shorter',
      formatValue: (v) => formatMinutesShort(v),
    }, entry.minutes, entry.ids);
    if (entry.hrCount > 0) {
      setVal(dayId, {
        id: 'health:workout_avg_hr', label: 'Workout heart rate', shortLabel: 'workout heart rate', domain: 'health',
        unit: ' bpm', familyKey: 'health:workout', higherWord: 'higher', lowerWord: 'lower',
        formatValue: (v) => `${Math.round(v)} bpm`,
      }, entry.hrSum / entry.hrCount, entry.ids);
    }
  }

  // --- LOCATION FEATURES ---
  const locationObservedDays = new Set<string>();
  const movementByDay = new Map<string, { km: number; ids: string[] }>();
  for (const seg of input.locationSegments) {
    if (seg.origin === 'synthetic') continue;
    const startMs = Date.parse(seg.startedAt);
    if (!Number.isFinite(startMs) || startMs < input.cutoffMs || startMs > input.nowMs) continue;
    locationObservedDays.add(seg.dayId);
    if (seg.kind === 'journey' && seg.distanceMetres > 0) {
      const entry = movementByDay.get(seg.dayId) ?? { km: 0, ids: [] };
      entry.km += seg.distanceMetres / 1000;
      entry.ids.push(seg.id);
      movementByDay.set(seg.dayId, entry);
    }
  }
  for (const dayId of locationObservedDays) {
    const move = movementByDay.get(dayId);
    setVal(dayId, {
      id: 'location:movement_km', label: 'Daily movement distance', shortLabel: 'movement distance', domain: 'location',
      unit: ' km', familyKey: 'location:movement', higherWord: 'higher', lowerWord: 'lower',
      formatValue: (v) => `${v.toFixed(1)} km`,
    }, move?.km ?? 0, move?.ids ?? []);
  }

  const staysByPlace = groupBy(input.stays, (s) => s.placeId);
  for (const [placeId, visits] of staysByPlace) {
    if (visits.length < 4) continue;
    const placeLabel = visits[0].placeLabel;
    const byDay = new Map<string, { minutes: number; ids: string[] }>();
    for (const v of visits) {
      const d = localDayId(new Date(v.startMs));
      const cur = byDay.get(d) ?? { minutes: 0, ids: [] };
      cur.minutes += v.awakeMinutes;
      cur.ids.push(v.segmentId);
      byDay.set(d, cur);
    }
    for (const dayId of locationObservedDays) {
      const cur = byDay.get(dayId);
      setVal(dayId, {
        id: `location:place_min:${placeId}`, label: `Time at ${placeLabel}`, shortLabel: `time at ${placeLabel}`, domain: 'location',
        unit: 'm', familyKey: `location:place:${placeId}`, higherWord: 'more', lowerWord: 'less',
        formatValue: (v) => formatMinutesShort(v),
      }, cur?.minutes ?? 0, cur?.ids ?? []);
    }
  }

  // --- DIGITAL FEATURES (Device-Qualified!) ---
  const digitalByDevice = groupBy(input.digital, (d) => d.deviceId);
  for (const [deviceId, deviceSessions] of digitalByDevice) {
    const deviceLabel = deviceSessions[0].deviceLabel;
    const byDay = groupBy(deviceSessions, (s) => localDayId(new Date(s.startMs)));
    const observedDeviceDays = [...byDay.keys()];

    // Track days with explicit evening digital coverage (21:00–02:00) separately
    const eveningByDay = new Map<string, DigitalInterval[]>();
    for (const s of deviceSessions) {
      const start = new Date(s.startMs);
      const hour = start.getHours();
      let nightId: string | null = null;
      if (hour >= 21) nightId = localDayId(start);
      else if (hour < 2) { const prev = new Date(start); prev.setDate(prev.getDate() - 1); nightId = localDayId(prev); }
      if (!nightId) continue;
      const list = eveningByDay.get(nightId) ?? [];
      list.push(s);
      eveningByDay.set(nightId, list);
    }

    for (const [dayId, sessions] of byDay) {
      const totalMin = sessions.reduce((a, s) => a + s.durationMinutes, 0);
      const ids = sessions.map((s) => s.id);
      setVal(dayId, {
        id: `digital:screen:${deviceId}`, label: `${deviceLabel} screen time`, shortLabel: `${deviceLabel} time`, domain: 'digital',
        unit: 'm', familyKey: `digital:device:${deviceId}`, higherWord: 'more', lowerWord: 'less',
        formatValue: (v) => formatMinutesShort(v),
      }, totalMin, ids);

      const measured = sessions.reduce((a, s) => a + s.measuredEngagementMinutes, 0);
      const interactive = sessions.reduce((a, s) => a + s.interactiveMinutes, 0);
      if (totalMin >= 20 && measured / totalMin >= 0.7) {
        setVal(dayId, {
          id: `digital:hands_on:${deviceId}`, label: `${deviceLabel} hands-on focus`, shortLabel: `${deviceLabel} focus`, domain: 'digital',
          unit: '%', familyKey: `digital:engagement:${deviceId}`, higherWord: 'higher', lowerWord: 'lower',
          formatValue: (v) => `${Math.round(v)}%`,
        }, (interactive / measured) * 100, ids);
      }

      if (totalMin >= 30) {
        setVal(dayId, {
          id: `digital:switching:${deviceId}`, label: `${deviceLabel} app switching`, shortLabel: `${deviceLabel} switching`, domain: 'digital',
          unit: '/hr', familyKey: `digital:switching:${deviceId}`, higherWord: 'higher', lowerWord: 'lower',
          formatValue: (v) => `${v.toFixed(1)}/hr`,
        }, sessions.length / (totalMin / 60), ids);
      }
    }

    for (const [nightId, sessions] of eveningByDay) {
      const totalMin = sessions.reduce((a, s) => a + s.durationMinutes, 0);
      setVal(nightId, {
        id: `digital:evening:${deviceId}`, label: `Late ${deviceLabel} time`, shortLabel: `late ${deviceLabel} time`, domain: 'digital',
        unit: 'm', familyKey: `digital:evening:${deviceId}`, higherWord: 'more', lowerWord: 'less',
        formatValue: (v) => formatMinutesShort(v),
      }, totalMin, sessions.map((s) => s.id));
    }

    // Per-app recurring features (only on days where THIS device actually had recorded coverage!)
    const byApp = groupBy(deviceSessions, (s) => s.appId);
    for (const [appId, sessions] of byApp) {
      const appDays = new Set(sessions.map((s) => localDayId(new Date(s.startMs))));
      if (appDays.size < 4) continue;
      const appName = sessions[0].appName;
      const minsByDay = new Map<string, { min: number; ids: string[] }>();
      for (const s of sessions) {
        const d = localDayId(new Date(s.startMs));
        const cur = minsByDay.get(d) ?? { min: 0, ids: [] };
        cur.min += s.durationMinutes;
        cur.ids.push(s.id);
        minsByDay.set(d, cur);
      }
      for (const dayId of observedDeviceDays) {
        const cur = minsByDay.get(dayId);
        setVal(dayId, {
          id: `digital:app:${deviceId}:${appId}`, label: `${appName} (${deviceLabel})`, shortLabel: appName, domain: 'digital',
          unit: 'm', familyKey: `digital:device:${deviceId}`, higherWord: 'more', lowerWord: 'less',
          formatValue: (v) => formatMinutesShort(v),
        }, cur?.min ?? 0, cur?.ids ?? []);
      }

      // Late-evening app feature — populated ONLY on nights with explicit evening coverage on this device!
      const eveAppNights = new Map<string, { min: number; ids: string[] }>();
      for (const [nightId, eveSessions] of eveningByDay) {
        const matched = eveSessions.filter((s) => s.appId === appId);
        if (matched.length > 0) {
          eveAppNights.set(nightId, { min: matched.reduce((a, s) => a + s.durationMinutes, 0), ids: matched.map((s) => s.id) });
        }
      }
      if (eveAppNights.size >= 3) {
        for (const [nightId, eveSessions] of eveningByDay) {
          const cur = eveAppNights.get(nightId);
          setVal(nightId, {
            id: `digital:evening_app:${deviceId}:${appId}`, label: `Late ${appName} (${deviceLabel})`, shortLabel: `late ${appName}`, domain: 'digital',
            unit: 'm', familyKey: `digital:evening:${deviceId}`, higherWord: 'more', lowerWord: 'less',
            formatValue: (v) => formatMinutesShort(v),
          }, cur?.min ?? 0, cur?.ids ?? eveSessions.map((s) => s.id));
        }
      }
    }
  }

  return {
    features: [...metas.values()].sort((a, b) => a.id.localeCompare(b.id)),
    rows: [...rowMap.values()].sort((a, b) => a.dayId.localeCompare(b.dayId)),
  };
}

interface RawCandidatePair {
  x: DailyFeatureMeta;
  y: DailyFeatureMeta;
  lag: 0 | 1;
  n: number;
  rho: number;
  pValue: number;
  daySpan: number;
  highY: number;
  lowY: number;
  highX: number;
  lowX: number;
  weekdayMatched: boolean;
  obsIds: string[];
}

/**
 * Tests EVERY valid (Feature X, Feature Y) pair across same-day (lag 0) and
 * next-day (lag +1), applying Spearman rank correlation, weekday control, and
 * Benjamini–Hochberg False Discovery Rate (FDR) correction so pure noise stays silent.
 */
function scanUniversalFeaturePairs(matrix: DailyFeatureMatrix): { discoveries: BottomUpDiscovery[]; evaluatedPairCount: number } {
  const { features, rows } = matrix;
  if (rows.length < 6 || features.length < 2) return { discoveries: [], evaluatedPairCount: 0 };

  const rowByDay = new Map(rows.map((r) => [r.dayId, r]));
  const rawPairs: RawCandidatePair[] = [];
  let evaluatedPairCount = 0;

  for (let i = 0; i < features.length; i++) {
    for (let j = 0; j < features.length; j++) {
      if (i === j) continue;
      const x = features[i];
      const y = features[j];

      for (const lag of [0, 1] as const) {
        // For same-day (lag 0): symmetric pair (test i < j only) and skip same-family tautologies
        // (e.g., an app's minutes vs. total screen time on the exact same device & day).
        if (lag === 0) {
          if (i > j) continue;
          if (x.familyKey === y.familyKey) continue;
        }
        // For next-day (lag 1): skip autocorrelation of the identical family unless cross-domain
        // or meaningful behavioral carry-over (e.g. evening screen -> next-day focus).
        if (lag === 1 && x.id === y.id) continue;

        const paired: { dayId: string; weekday: number; xv: number; yv: number; obsIds: string[] }[] = [];
        for (const row of rows) {
          const xv = row.values[x.id];
          if (xv === undefined) continue;
          const targetDayId = lag === 0 ? row.dayId : addDays(row.dayId, 1);
          const targetRow = rowByDay.get(targetDayId);
          const yv = targetRow?.values[y.id];
          if (yv === undefined) continue;
          paired.push({
            dayId: row.dayId,
            weekday: row.weekday,
            xv,
            yv,
            obsIds: [...(row.observationIds[x.id] ?? []), ...(targetRow!.observationIds[y.id] ?? [])],
          });
        }

        if (paired.length < 6) continue;
        // Require real variation in both X and Y (at least 2 distinct values, non-trivial spread)
        const distinctX = new Set(paired.map((p) => p.xv)).size;
        const distinctY = new Set(paired.map((p) => p.yv)).size;
        if (distinctX < 2 || distinctY < 2) continue;

        // Stratify to weekdays when enough weekday pairs exist so weekend/weekday schedule
        // splits don't fabricate fake cross-domain relationships.
        const weekdayOnly = paired.filter((p) => p.weekday !== 0 && p.weekday !== 6);
        const weekdayMatched = weekdayOnly.length >= 6 && new Set(weekdayOnly.map((p) => p.xv)).size >= 2 && new Set(weekdayOnly.map((p) => p.yv)).size >= 2;
        const active = weekdayMatched ? weekdayOnly : paired;

        evaluatedPairCount += 1;
        const xs = active.map((p) => p.xv);
        const ys = active.map((p) => p.yv);
        const rho = spearmanCorrelation(xs, ys);
        if (!Number.isFinite(rho) || Math.abs(rho) < 0.58) continue;

        const pValue = spearmanPValue(rho, active.length);
        // Split active days into higher-X vs lower-X cohorts to verify a practical human-scale shift.
        const sortedByX = [...active].sort((a, b) => a.xv - b.xv);
        const split = Math.max(3, Math.floor(sortedByX.length / 2));
        const lowGroup = sortedByX.slice(0, split);
        const highGroup = sortedByX.slice(sortedByX.length - split);
        const lowY = median(lowGroup.map((p) => p.yv));
        const highY = median(highGroup.map((p) => p.yv));
        const lowX = median(lowGroup.map((p) => p.xv));
        const highX = median(highGroup.map((p) => p.xv));
        const yMad = Math.max(1e-6, mad(ys, median(ys)));
        if (Math.abs(highX - lowX) < minimumPracticalDelta(x)) continue;
        if (Math.abs(highY - lowY) < Math.max(yMad * 0.9, minimumPracticalDelta(y))) continue;

        // For lag 0, orient the explanation naturally (causes/behaviors -> physiology/outcomes)
        const shouldFlip = lag === 0 && orientationPriority(x) > orientationPriority(y);
        const first = shouldFlip ? y : x;
        const second = shouldFlip ? x : y;
        const finalSorted = shouldFlip ? [...active].sort((a, b) => a.yv - b.yv) : sortedByX;
        const fLow = finalSorted.slice(0, split);
        const fHigh = finalSorted.slice(finalSorted.length - split);

        rawPairs.push({
          x: first,
          y: second,
          lag,
          n: active.length,
          rho,
          pValue,
          daySpan: spanDays(active.map((p) => Date.parse(`${p.dayId}T12:00:00Z`))),
          highY: median(fHigh.map((p) => (shouldFlip ? p.xv : p.yv))),
          lowY: median(fLow.map((p) => (shouldFlip ? p.xv : p.yv))),
          highX: median(fHigh.map((p) => (shouldFlip ? p.yv : p.xv))),
          lowX: median(fLow.map((p) => (shouldFlip ? p.yv : p.xv))),
          weekdayMatched,
          obsIds: [...new Set(active.flatMap((p) => p.obsIds))].sort(),
        });
      }
    }
  }

  if (rawPairs.length === 0 || evaluatedPairCount === 0) return { discoveries: [], evaluatedPairCount };

  // Benjamini–Hochberg False Discovery Rate (FDR) adjustment across ALL evaluated pairs.
  // This keeps pure-noise datasets at ~0 false positives even as feature count grows!
  const sortedByP = [...rawPairs].sort((a, b) => a.pValue - b.pValue);
  const m = Math.max(evaluatedPairCount, sortedByP.length);
  const qValues = new Array<number>(sortedByP.length);
  let runningMin = 1;
  for (let idx = sortedByP.length - 1; idx >= 0; idx--) {
    const rank = idx + 1;
    const rawQ = (sortedByP[idx].pValue * m) / rank;
    runningMin = Math.min(runningMin, Math.min(1, rawQ));
    qValues[idx] = runningMin;
  }

  const discoveries: BottomUpDiscovery[] = [];
  for (let idx = 0; idx < sortedByP.length; idx++) {
    const pair = sortedByP[idx];
    const q = qValues[idx];
    // Strict FDR gate: q <= 0.08 for emerging/established, or very strong early signal (|rho| >= 0.72, q <= 0.15)
    const passes = q <= 0.08 || (pair.n >= 6 && Math.abs(pair.rho) >= 0.72 && q <= 0.15);
    if (!passes) continue;

    const positive = pair.rho > 0;
    const domains = [...new Set([pair.x.domain, pair.y.domain])] as ('location' | 'health' | 'digital')[];
    const crossDomain = domains.length > 1;
    const maturity = classifyMaturity(pair.n, pair.daySpan);
    const directionVerb = positive
      ? (pair.y.higherWord ?? 'higher')
      : (pair.y.lowerWord ?? 'lower');
    const timePhrase = pair.lag === 1 ? 'the next day' : 'on the same day';
    const title = pair.lag === 1
      ? `${capitalize(pair.x.shortLabel)} aligns with ${directionVerb} ${pair.y.shortLabel} the next day.`
      : `Higher ${pair.x.shortLabel} aligns with ${directionVerb} ${pair.y.shortLabel}.`;

    const summary = `On days with higher ${pair.x.shortLabel} (~${pair.x.formatValue(pair.highX)}), ${pair.y.shortLabel} averages ${pair.y.formatValue(pair.highY)} vs. ${pair.y.formatValue(pair.lowY)} on lower days (~${pair.x.formatValue(pair.lowX)}) ${timePhrase}.`;

    discoveries.push({
      id: `bottomup:pair:${pair.lag}:${stableHash(`${pair.x.id}|${pair.y.id}`)}`,
      primitive: pair.lag === 1 ? 'universal_next_day' : 'universal_same_day',
      maturity,
      title,
      summary,
      coachingNote: `Observed across ${pair.n} ${pair.weekdayMatched ? 'matched weekdays' : 'recorded days'} (rank correlation ${pair.rho > 0 ? '+' : ''}${pair.rho.toFixed(2)}).`,
      domains,
      sampleCount: pair.n,
      daySpan: pair.daySpan,
      strengthScore: Math.abs(pair.rho) * 4 * Math.log2(1 + pair.n) * (crossDomain ? 1.15 : 1.0),
      correlation: pair.rho,
      fdrQValue: q,
      comparison: {
        labels: [`Higher ${pair.x.shortLabel}`, `Lower ${pair.x.shortLabel}`],
        values: [Math.round(pair.highY * 10) / 10, Math.round(pair.lowY * 10) / 10],
        unit: pair.y.unit,
      },
      evidence: [
        `Spearman rank correlation ρ = ${pair.rho.toFixed(2)} across ${pair.n} ${pair.weekdayMatched ? 'matched weekdays' : 'paired recorded days'} (${Math.round(pair.daySpan)}-day span).`,
        `Passed multiple-testing False Discovery Rate control (FDR q = ${q.toFixed(3)} across ${evaluatedPairCount} tested feature pairs).`,
        'Days missing either signal were excluded rather than treated as zero.',
      ],
      alternatives: [
        'A third shared factor (like schedule changes, travel, or energy level) could move both signals together.',
        'Correlation highlights a repeatable personal link, not automatic proof of one-way cause.',
      ],
      observationIds: pair.obsIds,
      subjectKey: `pair:${pair.lag}:${[canonicalFeatureEntity(pair.x.id), canonicalFeatureEntity(pair.y.id)].sort().join('|')}`,
    });
  }

  return { discoveries, evaluatedPairCount };
}

function discoverPlaceSignatures(
  stays: PlaceStay[],
  awakeHeartRates: HeartRateSample[],
  digital: DigitalInterval[],
  awakeBaselineHr: number,
  awakeBaselineHrMad: number,
): { discoveries: BottomUpDiscovery[]; prompts: PullLearningPrompt[] } {
  const discoveries: BottomUpDiscovery[] = [];
  const prompts: PullLearningPrompt[] = [];
  if (stays.length === 0 || awakeHeartRates.length < 10) return { discoveries, prompts };

  const byPlace = groupBy(stays, (s) => s.placeId);
  for (const [placeId, visits] of byPlace) {
    if (visits.length < 3) continue;
    const visitMetrics = visits.map((visit) => {
      const hrSamples = awakeHeartRates.filter((h) => h.atMs >= visit.startMs && h.atMs <= visit.endMs);
      const screenMinutes = digital
        .map((d) => overlapMinutes(visit.startMs, visit.endMs, d.startMs, d.endMs))
        .reduce((a, b) => a + b, 0);
      return {
        visit,
        hrSamples,
        medianHr: hrSamples.length >= 2 ? median(hrSamples.map((h) => h.bpm)) : null,
        screenShare: visit.awakeMinutes > 0 ? Math.min(1, screenMinutes / visit.awakeMinutes) : 0,
      };
    }).filter((m) => m.medianHr !== null);

    if (visitMetrics.length < 3) continue;
    const placeHr = median(visitMetrics.map((m) => m.medianHr!));
    const deltaBpm = placeHr - awakeBaselineHr;
    const zScore = deltaBpm / (awakeBaselineHrMad * 1.4826);
    const elevatedVisits = visitMetrics.filter((m) => m.medianHr! - awakeBaselineHr >= 16).length;
    if (deltaBpm < 18 || zScore < 2.2 || elevatedVisits < Math.ceil(visitMetrics.length * 0.7)) continue;

    const avgScreenShare = median(visitMetrics.map((m) => m.screenShare));
    const lowScreen = avgScreenShare <= 0.25;
    const label = visits[0].placeLabel;
    const span = spanDays(visitMetrics.map((m) => m.visit.startMs));
    const maturity = classifyMaturity(visitMetrics.length, span);
    const obsIds = visitMetrics.flatMap((m) => m.hrSamples.map((h) => h.id));
    const typicalDuration = Math.round(median(visitMetrics.map((m) => m.visit.awakeMinutes)));

    discoveries.push({
      id: `bottomup:place-hr:${stableHash(placeId)}`,
      primitive: 'place_signature',
      maturity,
      title: `${label} pushes your heart rate +${Math.round(deltaBpm)} bpm above awake baseline.`,
      summary: `Across ${visitMetrics.length} visits (~${typicalDuration}m typical), your heart rate averages ${Math.round(placeHr)} bpm vs. ${Math.round(awakeBaselineHr)} bpm awake elsewhere${lowScreen ? ', with minimal screen use' : ''}.`,
      coachingNote: lowScreen
        ? 'Sustained elevated heart rate with low screen time matches a physical exertion routine.'
        : 'Your physiology shifts consistently at this location.',
      domains: lowScreen ? ['location', 'health', 'digital'] : ['location', 'health'],
      sampleCount: visitMetrics.length,
      daySpan: span,
      strengthScore: zScore * Math.log2(1 + visitMetrics.length) * 1.4,
      comparison: {
        labels: [`At ${label}`, 'Awake baseline'],
        values: [Math.round(placeHr), Math.round(awakeBaselineHr)],
        unit: ' bpm',
      },
      evidence: [
        `${elevatedVisits} of ${visitMetrics.length} visits at ${label} stayed at least 16 bpm above your awake resting median (${Math.round(awakeBaselineHr)} bpm, MAD ±${Math.round(awakeBaselineHrMad)}; overnight sleep HR excluded).`,
        `Typical awake stay: ${typicalDuration} min; median screen share: ${Math.round(avgScreenShare * 100)}%.`,
      ],
      alternatives: [
        'Elevated heart rate can come from exercise, physical work, heat, caffeine, or high-stress environments.',
        'Naming this place is optional and only clarifies how ATIRA labels future insights.',
      ],
      observationIds: [...new Set(obsIds)].sort(),
      subjectKey: `place:${placeId}:hr`,
    });

    if (/^Place ([A-Z]|\d+)$/i.test(label)) {
      prompts.push({
        id: `prompt:name-place:${placeId}`,
        kind: 'name_place',
        priority: 90,
        question: `What is ${label}?`,
        context: `You spent ~${typicalDuration}m here across ${visitMetrics.length} visits with heart rate +${Math.round(deltaBpm)} bpm above your awake baseline.`,
        targetId: placeId,
        suggestedLabels: lowScreen ? ['Gym', 'Workout spot', 'Sports club', 'Workplace'] : ['Workplace', 'Gym', 'Social spot'],
      });
    }
  }
  return { discoveries, prompts };
}

function discoverPlaceBehaviorShifts(stays: PlaceStay[], digital: DigitalInterval[]): BottomUpDiscovery[] {
  const discoveries: BottomUpDiscovery[] = [];
  if (stays.length < 4 || digital.length < 6) return discoveries;

  // CRITICAL FIX: Normalize by AWAKE stay hours (sleep hours subtracted!) so overnight
  // stays at Home never dilute "elsewhere" rates and falsely inflate daytime apps.
  const totalAwakeHours = stays.reduce((acc, s) => acc + s.awakeMinutes / 60, 0);
  if (totalAwakeHours < 4) return discoveries;

  const byPlace = groupBy(stays, (s) => s.placeId);
  // Device-qualified key: Phone YouTube and Laptop YouTube remain separate!
  const byDeviceApp = groupBy(digital, (d) => d.deviceAppKey);

  for (const [placeId, visits] of byPlace) {
    const placeAwakeHours = visits.reduce((acc, v) => acc + v.awakeMinutes / 60, 0);
    const outsideAwakeHours = totalAwakeHours - placeAwakeHours;
    if (visits.length < 3 || placeAwakeHours < 1.5 || outsideAwakeHours < 2) continue;

    for (const [deviceAppKey, sessions] of byDeviceApp) {
      let inPlaceMinutes = 0;
      let outsidePlaceMinutes = 0;
      const matchedVisits = new Set<string>();
      const matchedObsIds = new Set<string>();
      const matchedStarts: number[] = [];

      for (const session of sessions) {
        for (const stay of stays) {
          const overlap = overlapMinutes(stay.startMs, stay.endMs, session.startMs, session.endMs);
          if (overlap <= 0) continue;
          if (stay.placeId === placeId) {
            inPlaceMinutes += overlap;
            matchedVisits.add(stay.segmentId);
            matchedObsIds.add(session.id);
            matchedStarts.push(stay.startMs);
          } else {
            outsidePlaceMinutes += overlap;
          }
        }
      }

      if (matchedVisits.size < 3 || inPlaceMinutes < 25) continue;
      const visitShare = matchedVisits.size / visits.length;
      const rateInPlace = inPlaceMinutes / placeAwakeHours;
      const rateOutside = outsidePlaceMinutes / outsideAwakeHours;
      const rateRatio = rateInPlace / Math.max(0.5, rateOutside);
      const typicalPerMatchedVisit = inPlaceMinutes / matchedVisits.size;

      if (visitShare < 0.5 || rateRatio < 2.3 || typicalPerMatchedVisit < 7) continue;

      const label = visits[0].placeLabel;
      const appName = sessions[0].appName;
      const deviceLabel = sessions[0].deviceLabel;
      const span = spanDays(matchedStarts);
      const maturity = classifyMaturity(matchedVisits.size, span);

      discoveries.push({
        id: `bottomup:place-app:${stableHash(`${placeId}|${deviceAppKey}`)}`,
        primitive: 'place_behavior',
        maturity,
        title: `${appName} on ${deviceLabel} spikes when you're at ${label}.`,
        summary: `You average ${Math.round(rateInPlace)}m/awake-hr on ${appName} at ${label} vs. ${Math.round(rateOutside)}m/awake-hr elsewhere — showing up on ${matchedVisits.size} of ${visits.length} visits.`,
        coachingNote: `Across those visits, ${appName} adds up to ~${Math.round(typicalPerMatchedVisit)}m per stay.`,
        domains: ['location', 'digital'],
        sampleCount: matchedVisits.size,
        daySpan: span,
        strengthScore: Math.min(6, rateRatio) * Math.log2(1 + matchedVisits.size) * 1.35,
        comparison: {
          labels: [`At ${label}`, 'Awake elsewhere'],
          values: [Math.round(rateInPlace), Math.round(rateOutside)],
          unit: 'm/hr',
        },
        evidence: [
          `Normalized by awake observed hours at ${label} (${placeAwakeHours.toFixed(1)}h) vs. awake hours at other places (${outsideAwakeHours.toFixed(1)}h; sleep intervals excluded).`,
          `${Math.round(inPlaceMinutes)} total minutes of ${appName} on ${deviceLabel} across ${matchedVisits.size} of ${visits.length} visits.`,
        ],
        alternatives: [
          'The time of day you usually visit this place may also contribute to this app pattern.',
          'Device-qualified usage reflects habit context, not automatically whether it was intentional.',
        ],
        observationIds: [...matchedObsIds].sort(),
        subjectKey: `place:${placeId}:app:${deviceAppKey}`,
      });
    }
  }

  return discoveries;
}

function discoverAppPhysiologyShifts(
  digital: DigitalInterval[],
  awakeHeartRates: HeartRateSample[],
  awakeBaselineHr: number,
  awakeBaselineHrMad: number,
): BottomUpDiscovery[] {
  const discoveries: BottomUpDiscovery[] = [];
  if (digital.length < 4 || awakeHeartRates.length < 12) return discoveries;

  const byDeviceApp = groupBy(digital, (d) => d.deviceAppKey);
  for (const [deviceAppKey, sessions] of byDeviceApp) {
    const qualifying = sessions
      .filter((s) => s.durationMinutes >= 15)
      .map((session) => {
        const samples = awakeHeartRates.filter((h) => h.atMs >= session.startMs && h.atMs <= session.endMs);
        const sessionHr = samples.length >= 2 ? median(samples.map((s) => s.bpm)) : null;
        return { session, samples, sessionHr };
      })
      .filter((item) => item.sessionHr !== null && item.sessionHr! - awakeBaselineHr < 35);

    if (qualifying.length < 3) continue;
    const appHr = median(qualifying.map((q) => q.sessionHr!));
    const deltaBpm = appHr - awakeBaselineHr;
    const zScore = deltaBpm / (awakeBaselineHrMad * 1.4826);
    const elevatedCount = qualifying.filter((q) => q.sessionHr! - awakeBaselineHr >= 9).length;

    if (deltaBpm < 10 || zScore < 2.0 || elevatedCount < Math.ceil(qualifying.length * 0.7)) continue;

    const appName = sessions[0].appName;
    const deviceLabel = sessions[0].deviceLabel;
    const span = spanDays(qualifying.map((q) => q.session.startMs));
    const maturity = classifyMaturity(qualifying.length, span);
    const obsIds = qualifying.flatMap((q) => [q.session.id, ...q.samples.map((s) => s.id)]);

    discoveries.push({
      id: `bottomup:app-hr:${stableHash(deviceAppKey)}`,
      primitive: 'app_physiology',
      maturity,
      title: `Your heart rate runs +${Math.round(deltaBpm)} bpm higher during ${appName} on ${deviceLabel}.`,
      summary: `Across ${qualifying.length} sessions, your heart rate sits around ${Math.round(appHr)} bpm during ${appName} vs. your ${Math.round(awakeBaselineHr)} bpm awake baseline.`,
      coachingNote: `${elevatedCount} of ${qualifying.length} sessions showed a clear physiological lift.`,
      domains: ['digital', 'health'],
      sampleCount: qualifying.length,
      daySpan: span,
      strengthScore: zScore * Math.log2(1 + qualifying.length) * 1.35,
      comparison: {
        labels: [`During ${appName}`, 'Awake baseline'],
        values: [Math.round(appHr), Math.round(awakeBaselineHr)],
        unit: ' bpm',
      },
      evidence: [
        `${elevatedCount} of ${qualifying.length} sessions (15m+ each on ${deviceLabel}) averaged at least 9 bpm above your awake baseline (${Math.round(awakeBaselineHr)} bpm, MAD ±${Math.round(awakeBaselineHrMad)}; sleep HR excluded).`,
        'Workout-intensity intervals (+35 bpm) are filtered out to reduce exercise confounding.',
      ],
      alternatives: [
        'Recent movement, caffeine, standing up, or time-of-day rhythm could also raise heart rate around these sessions.',
        'Heart-rate elevation reflects physiological arousal (engagement, urgency, or stress), not a clinical state.',
      ],
      observationIds: [...new Set(obsIds)].sort(),
      subjectKey: `app:${deviceAppKey}:hr`,
    });
  }

  return discoveries;
}

function extractDigitalIntervals(observations: RawObservation[], devices: DeviceRecord[], rules: DigitalActivityRule[]): DigitalInterval[] {
  const deviceLabelById = new Map(devices.map((d) => [d.id, d.label]));
  const excludedKeys = new Set(rules.filter((r) => r.excluded).map((r) => `${r.deviceId}:${r.applicationId}`));
  const aliasByKey = new Map(rules.filter((r) => r.alias).map((r) => [`${r.deviceId}:${r.applicationId}`, r.alias!]));
  const intervals: DigitalInterval[] = [];

  for (const obs of observations) {
    if (!['desktop_foreground', 'browser_foreground', 'app_foreground'].includes(obs.kind)) continue;
    const stateStr = typeof obs.payload.activityState === 'string' ? obs.payload.activityState : '';
    if (stateStr && stateStr !== 'active' && stateStr !== 'passive') continue;
    if (obs.payload.dataResidency === 'report_extension_only') continue;
    const startMs = Date.parse(obs.startedAt);
    const endMs = Date.parse(obs.endedAt ?? obs.capturedAt);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) continue;
    const durationMinutes = (endMs - startMs) / 60_000;
    if (durationMinutes < 0.5 || durationMinutes > 16 * 60) continue;

    const deviceId = obs.deviceId ?? `legacy-${obs.source}-device`;
    const domain = obs.kind === 'browser_foreground' && typeof obs.payload.domain === 'string'
      ? normalizeDigitalDomain(obs.payload.domain)
      : '';
    const rawApp = typeof obs.payload.application === 'string' ? obs.payload.application.trim() : '';
    const appId = domain ? `web:${domain}` : (typeof obs.payload.appId === 'string' && obs.payload.appId ? obs.payload.appId.toLowerCase() : normalizeDigitalApplication(rawApp));
    if (!appId || ['atira', 'electron', 'explorer', 'searchhost', 'lockapp'].includes(appId)) continue;
    const deviceAppKey = `${deviceId}:${appId}`;
    if (excludedKeys.has(deviceAppKey)) continue;

    const hasExplicitEngagement = typeof obs.payload.interactiveSeconds === 'number' || typeof obs.payload.passiveSeconds === 'number';
    const interactiveSec = typeof obs.payload.interactiveSeconds === 'number' && Number.isFinite(obs.payload.interactiveSeconds) ? obs.payload.interactiveSeconds : 0;
    const passiveSec = typeof obs.payload.passiveSeconds === 'number' && Number.isFinite(obs.payload.passiveSeconds) ? obs.payload.passiveSeconds : 0;
    const interactiveMinutes = hasExplicitEngagement ? interactiveSec / 60 : (stateStr === 'active' ? durationMinutes : 0);
    const measuredEngagementMinutes = hasExplicitEngagement ? (interactiveSec + passiveSec) / 60 : (stateStr === 'active' || stateStr === 'passive' ? durationMinutes : 0);
    const appName = aliasByKey.get(deviceAppKey) ?? (domain || rawApp || appId);
    intervals.push({
      id: obs.id,
      deviceId,
      deviceLabel: deviceLabelById.get(deviceId) ?? (obs.source === 'phone' ? 'Phone' : 'Computer'),
      appId,
      deviceAppKey,
      appName,
      startMs,
      endMs,
      durationMinutes,
      interactiveMinutes,
      measuredEngagementMinutes,
      source: obs.source === 'phone' ? 'phone' : 'desktop',
    });
  }
  return intervals;
}

function extractHeartRateSamples(observations: RawObservation[]): HeartRateSample[] {
  const samples: HeartRateSample[] = [];
  for (const obs of observations) {
    if (obs.source !== 'health' || obs.kind !== 'health_sample') continue;
    const metric = typeof obs.payload.metric === 'string' ? obs.payload.metric.toLowerCase() : '';
    const rawBpm = obs.payload.bpm ?? obs.payload.heartRateBpm ?? obs.payload.heartRate ?? (metric === 'heart_rate' ? obs.payload.value : undefined);
    if (typeof rawBpm !== 'number' || !Number.isFinite(rawBpm) || rawBpm < 30 || rawBpm > 220) continue;
    const atMs = Date.parse(obs.startedAt);
    if (!Number.isFinite(atMs)) continue;
    samples.push({ id: obs.id, atMs, bpm: rawBpm });
  }
  return samples;
}

function extractSleepNights(observations: RawObservation[]): SleepNight[] {
  const nights: SleepNight[] = [];
  for (const obs of observations) {
    if (obs.source !== 'health' || obs.kind !== 'health_sample') continue;
    const metric = typeof obs.payload.metric === 'string' ? obs.payload.metric.toLowerCase() : '';
    const isSleep = metric === 'sleep' || metric === 'sleep_session' || obs.payload.sleepStage !== undefined;
    if (!isSleep || obs.payload.sleepStage === 'awake') continue;
    const startMs = Date.parse(obs.startedAt);
    const endMs = Date.parse(obs.endedAt ?? '');
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) continue;
    const durationMinutes = (endMs - startMs) / 60_000;
    if (durationMinutes < 180 || durationMinutes > 16 * 60) continue;

    const start = new Date(startMs);
    const hour = start.getHours();
    const minute = start.getMinutes();
    const nightDate = new Date(start);
    let onsetMinutesFromEvening: number;
    if (hour >= 18) {
      onsetMinutesFromEvening = hour * 60 + minute;
    } else if (hour < 10) {
      nightDate.setDate(nightDate.getDate() - 1);
      onsetMinutesFromEvening = (24 + hour) * 60 + minute;
    } else {
      continue;
    }

    let qualityScore: number | undefined;
    const rawQuality = obs.payload.sleepQualityScore ?? obs.payload.sleepQuality ?? obs.payload.restorativeSharePct;
    if (typeof rawQuality === 'number' && Number.isFinite(rawQuality) && rawQuality >= 0 && rawQuality <= 100) {
      qualityScore = rawQuality;
    } else {
      const deep = typeof obs.payload.deepMinutes === 'number' ? obs.payload.deepMinutes : 0;
      const rem = typeof obs.payload.remMinutes === 'number' ? obs.payload.remMinutes : 0;
      if (deep + rem > 0) qualityScore = Math.min(100, ((deep + rem) / durationMinutes) * 100);
    }

    nights.push({
      id: obs.id,
      nightDayId: localDayId(nightDate),
      startMs,
      endMs,
      weekday: nightDate.getDay(),
      onsetMinutesFromEvening,
      durationMinutes,
      qualityScore,
    });
  }
  const byNight = new Map<string, SleepNight>();
  for (const night of nights) {
    const existing = byNight.get(night.nightDayId);
    if (!existing || night.durationMinutes > existing.durationMinutes) byNight.set(night.nightDayId, night);
  }
  return [...byNight.values()];
}

function extractPlaceStays(
  segments: LocationSegmentRecord[],
  clustering: KnownPlaceClusteringResult,
  sleepNights: SleepNight[],
  placeLabels: Record<string, string>,
  cutoffMs: number,
  nowMs: number,
): PlaceStay[] {
  const placeBySegment = new Map(clustering.assignments.map((a) => [a.segmentId, a.placeId]));
  const placeLabelById = new Map(clustering.places.map((p) => [p.id, placeLabels[p.id] ?? p.label]));
  const stays: PlaceStay[] = [];
  for (const seg of segments) {
    if (seg.kind !== 'stay' || seg.origin === 'synthetic') continue;
    const placeId = placeBySegment.get(seg.id);
    if (!placeId) continue;
    const startMs = Date.parse(seg.startedAt);
    const endMs = Date.parse(seg.endedAt);
    if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs || startMs < cutoffMs || startMs > nowMs) continue;
    const durationMinutes = (endMs - startMs) / 60_000;
    const sleepOverlap = sleepNights.reduce((acc, s) => acc + overlapMinutes(startMs, endMs, s.startMs, s.endMs), 0);
    const awakeMinutes = Math.max(0, durationMinutes - sleepOverlap);
    stays.push({
      segmentId: seg.id,
      placeId,
      placeLabel: placeLabelById.get(placeId) ?? placeId,
      startMs,
      endMs,
      durationMinutes,
      awakeMinutes,
    });
  }
  return stays;
}

function isDuringSleep(atMs: number, sleepNights: SleepNight[]) {
  return sleepNights.some((s) => atMs >= s.startMs && atMs <= s.endMs);
}

function minimumPracticalDelta(meta: DailyFeatureMeta) {
  if (meta.id === 'health:sleep_onset' || meta.id === 'health:sleep_duration') return 20;
  if (meta.unit === '%') return 8;
  if (meta.unit === ' bpm') return 6;
  if (meta.unit === ' km') return 1.5;
  if (meta.unit === ' ms') return 6;
  if (meta.unit === 'm') return 12;
  return 1;
}

function orientationPriority(meta: DailyFeatureMeta) {
  if (meta.id.startsWith('digital:evening')) return 1;
  if (meta.id.startsWith('location:')) return 2;
  if (meta.id === 'health:workout_minutes' || meta.id === 'health:steps') return 2;
  if (meta.id.startsWith('digital:')) return 3;
  if (meta.id.startsWith('health:sleep')) return 5;
  return 4;
}

function spearmanCorrelation(xs: number[], ys: number[]) {
  const rx = averageRanks(xs);
  const ry = averageRanks(ys);
  const mx = rx.reduce((a, b) => a + b, 0) / rx.length;
  const my = ry.reduce((a, b) => a + b, 0) / ry.length;
  let num = 0, dx = 0, dy = 0;
  for (let i = 0; i < rx.length; i++) {
    const vx = rx[i] - mx;
    const vy = ry[i] - my;
    num += vx * vy;
    dx += vx * vx;
    dy += vy * vy;
  }
  return dx > 0 && dy > 0 ? num / Math.sqrt(dx * dy) : 0;
}

function averageRanks(values: number[]) {
  const indexed = values.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value);
  const ranks = new Array<number>(values.length);
  for (let i = 0; i < indexed.length;) {
    let j = i;
    while (j + 1 < indexed.length && indexed[j + 1].value === indexed[i].value) j += 1;
    const avg = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) ranks[indexed[k].index] = avg;
    i = j + 1;
  }
  return ranks;
}

/** Two-tailed p-value for Spearman rho using Student's t transformation (accurate for n >= 6). */
function spearmanPValue(rho: number, n: number) {
  if (n <= 2) return 1;
  const absR = Math.min(0.999999, Math.abs(rho));
  const df = n - 2;
  const t = absR * Math.sqrt(df / (1 - absR * absR));
  return studentTTwoTailedP(t, df);
}

function studentTTwoTailedP(t: number, df: number) {
  const x = df / (df + t * t);
  return Math.min(1, Math.max(0, regularizedIncompleteBeta(x, df / 2, 0.5)));
}

function regularizedIncompleteBeta(x: number, a: number, b: number) {
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const bt = Math.exp(logGamma(a + b) - logGamma(a) - logGamma(b) + a * Math.log(x) + b * Math.log(1 - x));
  if (x < (a + 1) / (a + b + 2)) return (bt * betaContinuedFraction(x, a, b)) / a;
  return 1 - (bt * betaContinuedFraction(1 - x, b, a)) / b;
}

function betaContinuedFraction(x: number, a: number, b: number) {
  const maxIter = 100;
  const eps = 3e-7;
  const fpMin = 1e-30;
  let c = 1;
  let d = 1 - ((a + b) * x) / (a + 1);
  if (Math.abs(d) < fpMin) d = fpMin;
  d = 1 / d;
  let h = d;
  for (let m = 1; m <= maxIter; m++) {
    const m2 = 2 * m;
    let aa = (m * (b - m) * x) / ((a - 1 + m2) * (a + m2));
    d = 1 + aa * d; if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c; if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d; h *= d * c;
    aa = (-(a + m) * (a + b + m) * x) / ((a + m2) * (a + 1 + m2));
    d = 1 + aa * d; if (Math.abs(d) < fpMin) d = fpMin;
    c = 1 + aa / c; if (Math.abs(c) < fpMin) c = fpMin;
    d = 1 / d;
    const del = d * c;
    h *= del;
    if (Math.abs(del - 1) < eps) break;
  }
  return h;
}

function logGamma(z: number) {
  const cof = [76.18009172947146, -86.50532032941677, 24.01409824083091, -1.231739572450155, 0.1208650973866179e-2, -0.5395239384953e-5];
  let x = z, y = z;
  let tmp = x + 5.5;
  tmp -= (x + 0.5) * Math.log(tmp);
  let ser = 1.000000000190015;
  for (let j = 0; j < cof.length; j++) ser += cof[j] / ++y;
  return -tmp + Math.log((2.5066282746310005 * ser) / x);
}

function classifyMaturity(sampleCount: number, daySpan: number): DiscoveryMaturity {
  if (sampleCount >= 9 && daySpan >= 21) return 'established';
  if (sampleCount >= 5 && daySpan >= 10) return 'emerging';
  return 'early_signal';
}

function overlapMinutes(aStart: number, aEnd: number, bStart: number, bEnd: number) {
  return Math.max(0, Math.min(aEnd, bEnd) - Math.max(aStart, bStart)) / 60_000;
}

function spanDays(timestamps: number[]) {
  if (timestamps.length < 2) return 0;
  return (Math.max(...timestamps) - Math.min(...timestamps)) / 86_400_000;
}

function median(values: number[]) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function mad(values: number[], center = median(values)) {
  if (values.length === 0) return 0;
  return median(values.map((v) => Math.abs(v - center)));
}

function groupBy<T>(items: T[], keyFn: (item: T) => string) {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const key = keyFn(item);
    const list = map.get(key) ?? [];
    list.push(item);
    map.set(key, list);
  }
  return map;
}

function localDayId(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function addDays(dayId: string, offset: number) {
  const d = new Date(`${dayId}T12:00:00`);
  d.setDate(d.getDate() + offset);
  return localDayId(d);
}

function formatEveningClock(minutesFromMidnight: number) {
  const normalized = ((Math.round(minutesFromMidnight) % 1440) + 1440) % 1440;
  return `${String(Math.floor(normalized / 60)).padStart(2, '0')}:${String(normalized % 60).padStart(2, '0')}`;
}

function formatMinutesShort(minutes: number) {
  const m = Math.round(minutes);
  if (m >= 60) return `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`;
  return `${m}m`;
}

function canonicalFeatureEntity(featureId: string): string {
  // Collapse evening_app and full-day app for the same device+app when deduplicating
  // overlapping universal cards paired with the exact same target feature.
  if (featureId.startsWith('digital:evening_app:')) return `digital:app:${featureId.slice('digital:evening_app:'.length)}`;
  return featureId;
}

function capitalize(value: string) {
  return value ? value[0].toUpperCase() + value.slice(1) : value;
}
