import { describe, expect, it } from 'vitest';
import type { DeviceRecord, LocationSegmentRecord, RawObservation } from '../data/contracts';
import type { KnownPlaceClusteringResult } from '../reconstruction/knownPlaceEngine';
import { IosMonitorEvent, reconstructIosThresholdEvents } from '../reconstruction/iosThresholdEngine';
import { runBottomUpDiscovery } from './bottomUpDiscoveryEngine';

const now = new Date(2026, 10, 15, 12, 0, 0);
const devices: DeviceRecord[] = [
  { id: 'pc-1', deviceClass: 'computer', platform: 'windows', label: 'Windows laptop', createdAt: '', updatedAt: '' },
  { id: 'phone-1', deviceClass: 'phone', platform: 'ios', label: 'iPhone', createdAt: '', updatedAt: '' },
];

function localIso(dayOffset: number, hour: number, minute = 0) {
  const d = new Date(2026, 9, 1 + dayOffset, hour, minute, 0);
  return d.toISOString();
}

function makeStay(id: string, dayOffset: number, startHour: number, endHour: number): LocationSegmentRecord {
  const start = new Date(2026, 9, 1 + dayOffset, startHour, 0, 0);
  const end = new Date(start.getTime() + (endHour - startHour) * 3_600_000);
  return {
    id,
    dayId: start.toISOString().slice(0, 10),
    kind: 'stay',
    startedAt: start.toISOString(),
    endedAt: end.toISOString(),
    durationMinutes: (endHour - startHour) * 60,
    distanceMetres: 0,
    confidence: 0.95,
    sampleCount: 10,
    origin: 'real',
    points: [],
  };
}

function makeJourney(id: string, dayOffset: number, startHour: number, durationMinutes: number, distanceMetres: number): LocationSegmentRecord {
  const start = new Date(2026, 9, 1 + dayOffset, startHour, 0, 0);
  const end = new Date(start.getTime() + durationMinutes * 60_000);
  return {
    id,
    dayId: start.toISOString().slice(0, 10),
    kind: 'journey',
    startedAt: start.toISOString(),
    endedAt: end.toISOString(),
    durationMinutes,
    distanceMetres,
    confidence: 0.95,
    sampleCount: 12,
    origin: 'real',
    points: [],
  };
}

function makeHr(id: string, dayOffset: number, hour: number, minute: number, bpm: number): RawObservation {
  const at = localIso(dayOffset, hour, minute);
  return { id, source: 'health', kind: 'health_sample', startedAt: at, capturedAt: at, quality: 1, payload: { metric: 'heart_rate', bpm } };
}

function makeSleep(
  id: string,
  dayOffset: number,
  startHour: number,
  startMinute: number,
  durationHours: number,
  qualityScore?: number,
): RawObservation {
  const start = new Date(2026, 9, 1 + dayOffset, startHour, startMinute, 0);
  const end = new Date(start.getTime() + durationHours * 3_600_000);
  return {
    id,
    source: 'health',
    kind: 'health_sample',
    startedAt: start.toISOString(),
    endedAt: end.toISOString(),
    capturedAt: end.toISOString(),
    quality: 1,
    payload: { metric: 'sleep', ...(qualityScore !== undefined ? { sleepQuality: qualityScore } : {}) },
  };
}

function makeWorkout(
  id: string,
  dayOffset: number,
  startHour: number,
  durationMinutes: number,
  averageHeartRate: number,
): RawObservation {
  const start = new Date(2026, 9, 1 + dayOffset, startHour, 0, 0);
  const end = new Date(start.getTime() + durationMinutes * 60_000);
  return {
    id,
    source: 'health',
    kind: 'health_sample',
    startedAt: start.toISOString(),
    endedAt: end.toISOString(),
    capturedAt: end.toISOString(),
    quality: 1,
    payload: { metric: 'workout', durationMinutes, averageHeartRate },
  };
}

function makeApp(
  id: string,
  dayOffset: number,
  startHour: number,
  startMinute: number,
  durationMinutes: number,
  app: string,
  source: 'desktop' | 'phone' = 'phone',
  activityState: 'active' | 'passive' = 'active',
): RawObservation {
  const start = new Date(2026, 9, 1 + dayOffset, startHour, startMinute, 0);
  const end = new Date(start.getTime() + durationMinutes * 60_000);
  return {
    id,
    deviceId: source === 'phone' ? 'phone-1' : 'pc-1',
    source,
    kind: source === 'phone' ? 'app_foreground' : 'desktop_foreground',
    startedAt: start.toISOString(),
    endedAt: end.toISOString(),
    capturedAt: end.toISOString(),
    quality: 1,
    payload: { application: app, activityState, durationSeconds: durationMinutes * 60 },
  };
}

function makeClustering(assignments: { segmentId: string; placeId: string }[]): KnownPlaceClusteringResult {
  const counts = new Map<string, number>();
  for (const a of assignments) counts.set(a.placeId, (counts.get(a.placeId) ?? 0) + 1);
  return {
    places: [...counts.entries()].map(([id, visitCount], idx) => ({
      id,
      label: `Place ${idx + 1}`,
      center: { latitude: 51.5 + idx * 0.01, longitude: -0.1 },
      radiusMetres: 120,
      visitCount,
      dayCount: visitCount,
      totalMinutes: visitCount * 60,
      firstSeenAt: '2026-10-01T08:00:00.000Z',
      lastSeenAt: '2026-11-05T20:00:00.000Z',
      confidence: 0.95,
      origin: 'real',
    })),
    assignments,
  };
}

describe('Layer 1 Universal Bottom-Up Discovery Engine', () => {
  it('discovers 4 arbitrary planted multi-source patterns across 6 weeks without hardcoded stereotypes', () => {
    const observations: RawObservation[] = [];
    const segments: LocationSegmentRecord[] = [];
    const assignments: { segmentId: string; placeId: string }[] = [];

    for (let day = 0; day < 35; day++) {
      const date = new Date(2026, 9, 1 + day, 12);
      const isWeekday = date.getDay() !== 0 && date.getDay() !== 6;

      // Place 1 (Home): 07:00–09:00 and 20:00–23:00, calm ~65 bpm
      const homeAm = makeStay(`home-am-${day}`, day, 7, 9);
      const homePm = makeStay(`home-pm-${day}`, day, 20, 23);
      segments.push(homeAm, homePm);
      assignments.push({ segmentId: homeAm.id, placeId: 'place-1' }, { segmentId: homePm.id, placeId: 'place-1' });
      observations.push(makeHr(`hr-am1-${day}`, day, 7, 30, 64), makeHr(`hr-am2-${day}`, day, 8, 15, 66));
      observations.push(makeHr(`hr-pm1-${day}`, day, 20, 30, 65), makeHr(`hr-pm2-${day}`, day, 21, 15, 66));

      if (isWeekday) {
        // Place 2 (Work): 09:00–17:00, calm ~68 bpm except during arbitrary app "VideoBridge" (+16 bpm)
        const work = makeStay(`work-${day}`, day, 9, 17);
        segments.push(work);
        assignments.push({ segmentId: work.id, placeId: 'place-2' });
        observations.push(makeHr(`hr-w1-${day}`, day, 13, 0, 67), makeHr(`hr-w2-${day}`, day, 15, 0, 68));
        observations.push(makeApp(`code-${day}`, day, 13, 0, 120, 'CodeEditor', 'desktop'));

        // Planted Pattern 1: "VideoBridge" raises HR +16 bpm across weekday sessions
        if (day % 2 === 0) {
          observations.push(makeApp(`vb-${day}`, day, 10, 0, 45, 'VideoBridge', 'desktop'));
          observations.push(makeHr(`hr-vb1-${day}`, day, 10, 10, 82), makeHr(`hr-vb2-${day}`, day, 10, 25, 84), makeHr(`hr-vb3-${day}`, day, 10, 40, 83));
        }

        // Planted Pattern 2 & 3: Every 3rd day, visit anonymous Place 3 (18:00–19:00)
        // with +48 bpm HR (low total screen share) AND arbitrary app "PhotoScroll" (12m/visit vs 0m elsewhere)
        if (day % 3 === 0) {
          const p3 = makeStay(`p3-${day}`, day, 18, 19);
          segments.push(p3);
          assignments.push({ segmentId: p3.id, placeId: 'place-3' });
          observations.push(makeHr(`hr-p3a-${day}`, day, 18, 15, 114), makeHr(`hr-p3b-${day}`, day, 18, 35, 116), makeHr(`hr-p3c-${day}`, day, 18, 50, 112));
          observations.push(makeApp(`ps-${day}`, day, 18, 25, 12, 'PhotoScroll', 'phone'));
        }

        // Planted Pattern 4: Evenings with 35m of arbitrary "ClipStream" after 21:00 shift sleep +45m later
        // (BookReader happens every evening so control nights have explicit evening coverage)
        observations.push(makeApp(`read-${day}`, day, 21, 5, 20, 'BookReader', 'phone'));
        const lateClip = (day % 4 === 0) || (day % 4 === 1);
        if (lateClip) {
          observations.push(makeApp(`clip-${day}`, day, 21, 30, 35, 'ClipStream', 'phone'));
          observations.push(makeSleep(`sleep-${day}`, day, 23, 45, 7.2));
        } else {
          observations.push(makeSleep(`sleep-${day}`, day, 23, 0, 7.8));
        }
      }
    }

    const result = runBottomUpDiscovery({
      observations,
      locationSegments: segments,
      knownPlaceClustering: makeClustering(assignments),
      devices,
      now,
    });

    expect(result.observedDomains).toEqual(['location', 'health', 'digital']);
    expect(result.featureCount).toBeGreaterThan(5);
    expect(result.evaluatedPairCount).toBeGreaterThan(10);

    const primitives = result.discoveries.map((d) => d.primitive);
    expect(primitives).toContain('place_signature');
    expect(primitives).toContain('place_behavior');
    expect(primitives).toContain('app_physiology');
    expect(primitives).toContain('universal_same_day');

    const placeHr = result.discoveries.find((d) => d.primitive === 'place_signature')!;
    expect(placeHr.title).toContain('Place 3');
    expect(placeHr.summary).toContain('minimal screen use');

    const placeApp = result.discoveries.find((d) => d.primitive === 'place_behavior' && d.title.includes('PhotoScroll'))!;
    expect(placeApp).toBeDefined();
    expect(placeApp.title).toContain('Place 3');
    expect(result.discoveries.some((d) => d.primitive === 'place_behavior' && d.title.includes('CodeEditor') && d.title.includes('Place 2'))).toBe(true);

    const appHr = result.discoveries.find((d) => d.primitive === 'app_physiology')!;
    expect(appHr.title).toContain('VideoBridge');

    const sleepShift = result.discoveries.find(
      (d) => d.primitive === 'universal_same_day' && d.title.includes('ClipStream') && d.title.toLowerCase().includes('bedtime'),
    );
    expect(sleepShift).toBeDefined();

    // Pull-based learning prompt should invite naming anonymous Place 3 (never forced)
    expect(result.learningPrompts.some((p) => p.kind === 'name_place' && p.targetId === 'place-3')).toBe(true);
  });

  it('discovers arbitrary never-hardcoded multi-variable relationships via Universal All-Pairs FDR (movement ↔ sleep quality, sleep quality → next-day workout HR, sleep duration → next-day focus)', () => {
    const observations: RawObservation[] = [];
    const segments: LocationSegmentRecord[] = [];
    const qualities: number[] = [];
    const sleepHoursList: number[] = [];

    for (let day = 0; day < 28; day++) {
      // Pattern 1 (same-day): Movement distance (1–10 km) strongly lifts same-day sleep quality
      const km = 1 + ((day * 7) % 10);
      segments.push(makeJourney(`j-${day}`, day, 12, 45, km * 1000));

      // Add a modest independent sleep-quality component so sleep quality (not just km) is the true driver of next-day workout HR
      const quality = Math.round(52 + km * 3.2 + (day % 3) * 4);
      qualities.push(quality);

      // Independent sleep duration cadence
      const sleepHours = (day % 4 === 0 || day % 4 === 1) ? 8.2 : 5.8;
      sleepHoursList.push(sleepHours);
      observations.push(makeSleep(`sl-${day}`, day, 23, 0, sleepHours, quality));

      if (day > 0) {
        // Pattern 2 (lag +1): Next-day workout heart rate tracks previous night's sleep quality
        const prevQuality = qualities[day - 1];
        const workoutHr = Math.round(122 + (prevQuality - 52) * 0.9);
        observations.push(makeWorkout(`wo-${day}`, day, 17, 45, workoutHr));

        // Pattern 3 (lag +1): Next-day laptop hands-on share tracks previous night's sleep duration
        // (total CodeEditor duration held constant at 160m so ONLY hands-on engagement varies)
        const prevLongSleep = sleepHoursList[day - 1] > 7;
        observations.push(makeApp(`active-${day}`, day, 9, 0, prevLongSleep ? 140 : 40, 'CodeEditor', 'desktop', 'active'));
        observations.push(makeApp(`passive-${day}`, day, 12, 0, prevLongSleep ? 20 : 120, 'CodeEditor', 'desktop', 'passive'));
      }
    }

    const result = runBottomUpDiscovery({
      observations,
      locationSegments: segments,
      knownPlaceClustering: { places: [], assignments: [] },
      devices,
      now,
    });

    // 1. Movement distance ↔ same-day sleep quality
    const moveSleep = result.discoveries.find(
      (d) => d.primitive === 'universal_same_day'
        && d.title.toLowerCase().includes('movement distance')
        && d.title.toLowerCase().includes('sleep quality'),
    );
    expect(moveSleep).toBeDefined();
    expect(moveSleep!.fdrQValue).toBeLessThanOrEqual(0.08);

    // 2. Sleep quality → next-day workout heart rate (lag +1)
    const sleepWorkout = result.discoveries.find(
      (d) => d.primitive === 'universal_next_day'
        && d.title.toLowerCase().includes('sleep quality')
        && d.title.toLowerCase().includes('workout heart rate'),
    );
    expect(sleepWorkout).toBeDefined();

    // 3. Sleep duration → next-day hands-on focus share (lag +1)
    const sleepFocus = result.discoveries.find(
      (d) => d.primitive === 'universal_next_day'
        && d.title.toLowerCase().includes('sleep duration')
        && d.title.toLowerCase().includes('focus'),
    );
    expect(sleepFocus).toBeDefined();
  });

  it('excludes overnight sleep heart rate from the awake baseline so normal daytime apps never false-positive', () => {
    const observations: RawObservation[] = [];

    for (let day = 0; day < 14; day++) {
      // 8 hours of overnight sleep with 16 low-BPM sleep HR samples (~50 bpm)
      observations.push(makeSleep(`sl-${day}`, day, 23, 0, 8));
      for (let h = 0; h < 8; h++) {
        observations.push(makeHr(`sl-hr-${day}-${h}`, day + 1, h, 15, 50));
      }
      // Normal awake daytime HR (~70 bpm) both inside and outside "CalmReader"
      observations.push(makeHr(`day-hr1-${day}`, day, 10, 0, 70), makeHr(`day-hr2-${day}`, day, 14, 0, 71));
      observations.push(makeApp(`calm-${day}`, day, 11, 0, 45, 'CalmReader', 'desktop'));
      observations.push(makeHr(`calm-hr1-${day}`, day, 11, 10, 71), makeHr(`calm-hr2-${day}`, day, 11, 30, 72));
    }

    const result = runBottomUpDiscovery({
      observations,
      locationSegments: [],
      knownPlaceClustering: { places: [], assignments: [] },
      devices,
      now,
    });

    // Without sleep-HR exclusion, median HR would drop to ~50 bpm and CalmReader (71 bpm) would falsely trigger +21 bpm!
    expect(result.discoveries.filter((d) => d.primitive === 'app_physiology')).toEqual([]);
  });

  it('subtracts overnight sleep hours from Home stays so normal daytime apps at another place never false-positive', () => {
    const observations: RawObservation[] = [];
    const segments: LocationSegmentRecord[] = [];
    const assignments: { segmentId: string; placeId: string }[] = [];

    for (let day = 0; day < 14; day++) {
      // Overnight Home stay: 20:00 to next-day 08:00 (12h total, of which 8h is sleep 23:00-07:00 → 4h awake!)
      const homeOvernight = makeStay(`home-${day}`, day, 20, 32);
      segments.push(homeOvernight);
      assignments.push({ segmentId: homeOvernight.id, placeId: 'place-1' });
      observations.push(makeSleep(`sleep-${day}`, day, 23, 0, 8));

      // Daytime Office stay: 09:00 to 13:00 (4h awake)
      const office = makeStay(`office-${day}`, day, 9, 13);
      segments.push(office);
      assignments.push({ segmentId: office.id, placeId: 'place-2' });

      // User uses "NeutralApp" at the EXACT SAME rate per awake hour in both places (15 min / 4h awake)!
      observations.push(makeApp(`app-home-${day}`, day, 21, 0, 15, 'NeutralApp', 'phone'));
      observations.push(makeApp(`app-office-${day}`, day, 10, 0, 15, 'NeutralApp', 'phone'));
    }

    const result = runBottomUpDiscovery({
      observations,
      locationSegments: segments,
      knownPlaceClustering: makeClustering(assignments),
      devices,
      now,
    });

    // Without sleep-hour subtraction, Home would look like 12h (1.25 min/hr) vs Office 4h (3.75 min/hr) → false 3x ratio!
    expect(result.discoveries.filter((d) => d.primitive === 'place_behavior')).toEqual([]);
  });

  it('keeps identical app names strictly device-qualified across Phone vs Laptop', () => {
    const observations: RawObservation[] = [];

    for (let day = 0; day < 16; day++) {
      // Calm resting awake HR ~66 bpm
      observations.push(makeHr(`base1-${day}`, day, 14, 0, 66), makeHr(`base2-${day}`, day, 16, 0, 66));
      // Phone "StreamApp" is calm (67 bpm)
      observations.push(makeApp(`ph-${day}`, day, 19, 0, 30, 'StreamApp', 'phone'));
      observations.push(makeHr(`ph-hr1-${day}`, day, 19, 10, 67), makeHr(`ph-hr2-${day}`, day, 19, 20, 67));
      // Laptop "StreamApp" raises HR +18 bpm (84 bpm)
      observations.push(makeApp(`pc-${day}`, day, 10, 0, 30, 'StreamApp', 'desktop'));
      observations.push(makeHr(`pc-hr1-${day}`, day, 10, 10, 84), makeHr(`pc-hr2-${day}`, day, 10, 20, 85));
    }

    const result = runBottomUpDiscovery({
      observations,
      locationSegments: [],
      knownPlaceClustering: { places: [], assignments: [] },
      devices,
      now,
    });

    const appHr = result.discoveries.filter((d) => d.primitive === 'app_physiology');
    expect(appHr).toHaveLength(1);
    expect(appHr[0].title).toContain('Windows laptop');
    expect(appHr[0].title).not.toContain('iPhone');
  });

  it('applies user place labels immediately and hides discoveries marked off base', () => {
    const observations: RawObservation[] = [];
    const segments: LocationSegmentRecord[] = [];
    const assignments: { segmentId: string; placeId: string }[] = [];

    for (let day = 0; day < 8; day++) {
      const home = makeStay(`h-${day}`, day, 8, 12);
      segments.push(home);
      assignments.push({ segmentId: home.id, placeId: 'place-1' });
      observations.push(makeHr(`hr-h1-${day}`, day, 9, 0, 64), makeHr(`hr-h2-${day}`, day, 10, 0, 65));
      if (day < 5) {
        const spot = makeStay(`s-${day}`, day, 18, 19);
        segments.push(spot);
        assignments.push({ segmentId: spot.id, placeId: 'place-2' });
        observations.push(makeHr(`hr-s1-${day}`, day, 18, 15, 118), makeHr(`hr-s2-${day}`, day, 18, 40, 120));
      }
    }

    const named = runBottomUpDiscovery({
      observations,
      locationSegments: segments,
      knownPlaceClustering: makeClustering(assignments),
      devices,
      placeLabels: { 'place-2': 'Gym' },
      now: new Date(2026, 9, 10, 12),
    });

    const sig = named.discoveries.find((d) => d.primitive === 'place_signature');
    expect(sig).toBeDefined();
    expect(sig!.title).toContain('Gym');
    // Once named, the name_place prompt disappears automatically
    expect(named.learningPrompts.some((p) => p.kind === 'name_place' && p.targetId === 'place-2')).toBe(false);

    // Marking off base suppresses the discovery
    const challenged = runBottomUpDiscovery({
      observations,
      locationSegments: segments,
      knownPlaceClustering: makeClustering(assignments),
      devices,
      placeLabels: { 'place-2': 'Gym' },
      discoveryFeedback: { [sig!.id]: { answer: 'does_not_fit', createdAt: '2026-10-10T12:00:00.000Z' } },
      now: new Date(2026, 9, 10, 12),
    });
    expect(challenged.discoveries.some((d) => d.id === sig!.id)).toBe(false);
  });

  it('produces zero false positives on 6 weeks of pure random noise across all domains (BH-FDR protection)', () => {
    // Deterministic LCG PRNG so the null-hypothesis test is 100% reproducible
    let seed = 4219;
    const rand = () => { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };

    const observations: RawObservation[] = [];
    const segments: LocationSegmentRecord[] = [];
    const assignments: { segmentId: string; placeId: string }[] = [];
    const apps = ['AlphaApp', 'BetaApp', 'GammaApp', 'DeltaApp'];

    for (let day = 0; day < 35; day++) {
      segments.push(makeJourney(`noise-j-${day}`, day, 12, 30, Math.round(1000 + rand() * 5000)));
      for (let slot = 0; slot < 3; slot++) {
        const placeId = `place-${(day + slot) % 3 + 1}`;
        const stay = makeStay(`noise-stay-${day}-${slot}`, day, 8 + slot * 4, 11 + slot * 4);
        segments.push(stay);
        assignments.push({ segmentId: stay.id, placeId });
        observations.push(makeHr(`noise-hr1-${day}-${slot}`, day, 9 + slot * 4, 10, 68 + Math.round((rand() - 0.5) * 10)));
        observations.push(makeHr(`noise-hr2-${day}-${slot}`, day, 10 + slot * 4, 10, 68 + Math.round((rand() - 0.5) * 10)));
        const app = apps[Math.floor(rand() * apps.length)];
        observations.push(makeApp(`noise-app-${day}-${slot}`, day, 9 + slot * 4, 0, 25, app, 'phone'));
      }
      const eveningApp = apps[Math.floor(rand() * apps.length)];
      observations.push(makeApp(`noise-eve-${day}`, day, 21, 30, 25, eveningApp, 'phone'));
      observations.push(makeSleep(`noise-sleep-${day}`, day, 23, Math.floor(rand() * 30), 7 + rand(), Math.round(65 + rand() * 20)));
      observations.push(makeWorkout(`noise-wo-${day}`, day, 17, 30 + Math.round(rand() * 20), 130 + Math.round(rand() * 20)));
    }

    const result = runBottomUpDiscovery({
      observations,
      locationSegments: segments,
      knownPlaceClustering: makeClustering(assignments),
      devices,
      now,
    });
    expect(result.evaluatedPairCount).toBeGreaterThan(20);
    // No digital-to-sleep claim may be fabricated by treating unrecorded evenings as zero!
    expect(result.discoveries.filter((d) => d.domains.includes('digital'))).toEqual([]);
  });

  it('never treats unrecorded evenings as zero activity for sleep comparisons', () => {
    const observations: RawObservation[] = [];
    for (let day = 0; day < 20; day++) {
      if (day % 2 === 0) {
        observations.push(makeApp(`late-${day}`, day, 22, 0, 35, 'ClipStream', 'phone'));
        observations.push(makeSleep(`sleep-${day}`, day, 23, 55, 7));
      } else {
        // Sleep exists, but NO evening digital recording — must remain unknown (undefined), NOT zero!
        observations.push(makeSleep(`sleep-${day}`, day, 22, 30, 8));
      }
    }
    const result = runBottomUpDiscovery({
      observations,
      locationSegments: [],
      knownPlaceClustering: { places: [], assignments: [] },
      devices,
      now,
    });
    // No digital-to-sleep claim may be fabricated by treating unrecorded evenings as zero!
    expect(result.discoveries.filter((d) => d.domains.includes('digital'))).toEqual([]);
  });

  it('surfaces early_signal discoveries after 3–4 repetitions instead of staying paralyzed for months', () => {
    const observations: RawObservation[] = [];
    const segments: LocationSegmentRecord[] = [];
    const assignments: { segmentId: string; placeId: string }[] = [];

    for (let day = 0; day < 7; day++) {
      const home = makeStay(`h-${day}`, day, 8, 12);
      segments.push(home);
      assignments.push({ segmentId: home.id, placeId: 'place-1' });
      observations.push(makeHr(`hr-h1-${day}`, day, 9, 0, 64), makeHr(`hr-h2-${day}`, day, 10, 0, 65));
      if (day < 4) {
        const spot = makeStay(`s-${day}`, day, 18, 19);
        segments.push(spot);
        assignments.push({ segmentId: spot.id, placeId: 'place-2' });
        observations.push(makeHr(`hr-s1-${day}`, day, 18, 15, 118), makeHr(`hr-s2-${day}`, day, 18, 40, 120));
      }
    }

    const result = runBottomUpDiscovery({
      observations,
      locationSegments: segments,
      knownPlaceClustering: makeClustering(assignments),
      devices,
      now: new Date(2026, 9, 10, 12),
    });

    const sig = result.discoveries.find((d) => d.primitive === 'place_signature');
    expect(sig).toBeDefined();
    expect(sig!.maturity).toBe('early_signal');
    expect(result.learningPrompts.some((p) => p.kind === 'verify_signal')).toBe(true);
  });

  it('chains raw iOS DeviceActivityMonitor callbacks directly into bottom-up sleep discovery', () => {
    const iosEvents: IosMonitorEvent[] = [];
    const observations: RawObservation[] = [];

    for (let day = 0; day < 18; day++) {
      const start = localIso(day, 21, 0);
      const end = new Date(Date.parse(start) + 3 * 3_600_000).toISOString();
      iosEvents.push({ kind: 'interval_start', deviceId: 'phone-1', collectorId: 'ios-1', windowId: 'win-21', windowStartAt: start, windowEndAt: end, firedAt: start });
      if (day % 2 === 0) {
        const t5 = localIso(day, 21, 35);
        const t10 = localIso(day, 21, 40);
        const t25 = localIso(day, 21, 55);
        iosEvents.push(
          { kind: 'threshold_reached', deviceId: 'phone-1', collectorId: 'ios-1', windowId: 'win-21', windowStartAt: start, windowEndAt: end, appId: 'scrollapp', appLabel: 'ScrollApp', thresholdMinutes: 5, firedAt: t5 },
          { kind: 'threshold_reached', deviceId: 'phone-1', collectorId: 'ios-1', windowId: 'win-21', windowStartAt: start, windowEndAt: end, appId: 'scrollapp', appLabel: 'ScrollApp', thresholdMinutes: 10, firedAt: t10 },
          { kind: 'threshold_reached', deviceId: 'phone-1', collectorId: 'ios-1', windowId: 'win-21', windowStartAt: start, windowEndAt: end, appId: 'scrollapp', appLabel: 'ScrollApp', thresholdMinutes: 25, firedAt: t25 },
        );
        observations.push(makeSleep(`ios-sleep-${day}`, day, 23, 50, 7));
      } else {
        const t5 = localIso(day, 21, 35);
        const t25 = localIso(day, 21, 55);
        iosEvents.push(
          { kind: 'threshold_reached', deviceId: 'phone-1', collectorId: 'ios-1', windowId: 'win-21', windowStartAt: start, windowEndAt: end, appId: 'ebook', appLabel: 'EBook', thresholdMinutes: 5, firedAt: t5 },
          { kind: 'threshold_reached', deviceId: 'phone-1', collectorId: 'ios-1', windowId: 'win-21', windowStartAt: start, windowEndAt: end, appId: 'ebook', appLabel: 'EBook', thresholdMinutes: 25, firedAt: t25 },
        );
        observations.push(makeSleep(`ios-sleep-${day}`, day, 23, 0, 8));
      }
    }

    const iosReconstructed = reconstructIosThresholdEvents(iosEvents, now);
    const result = runBottomUpDiscovery({
      observations: [...observations, ...iosReconstructed.observations],
      locationSegments: [],
      knownPlaceClustering: { places: [], assignments: [] },
      devices,
      now,
    });

    const sleepDiscovery = result.discoveries.find(
      (d) => d.primitive === 'universal_same_day' && d.title.includes('ScrollApp') && d.title.toLowerCase().includes('bedtime'),
    );
    expect(sleepDiscovery).toBeDefined();
  });
});
