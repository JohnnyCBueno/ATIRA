import type { DeviceRecord, LocationSegmentRecord, RawObservation } from '../data/contracts';
import type { DayRecord } from '../domain/types';
import { clusterKnownPlaces, KnownPlaceClusteringResult } from '../reconstruction/knownPlaceEngine';

export interface DevPreviewBundle {
  days: DayRecord[];
  devices: DeviceRecord[];
  observations: RawObservation[];
  locationSegments: LocationSegmentRecord[];
  knownPlaceClustering: KnownPlaceClusteringResult;
  placeLabels: Record<string, string>;
}

/**
 * Strictly dev-only check. Production packaged builds (Electron Forge / EAS / App Store)
 * compile with __DEV__ === false and NODE_ENV === 'production', keeping this preview
 * permanently unreachable in shipped apps.
 */
export function isDevPreviewAvailable(): boolean {
  const g = globalThis as { __DEV__?: boolean };
  if (typeof g.__DEV__ === 'boolean') return g.__DEV__;
  return typeof process !== 'undefined' && process.env?.NODE_ENV !== 'production';
}

function localDayId(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function isoAt(baseDate: Date, dayOffset: number, hour: number, minute = 0): string {
  const d = new Date(baseDate.getFullYear(), baseDate.getMonth(), baseDate.getDate() + dayOffset, hour, minute, 0, 0);
  return d.toISOString();
}

/**
 * Generates an in-memory 14-day multi-source life trace (Location, HealthKit,
 * Windows Laptop, and iPhone) ending on `today`. Never persisted to disk.
 */
export function buildDevPreviewBundle(today = new Date()): DevPreviewBundle {
  const createdAt = isoAt(today, -14, 8, 0);
  const devices: DeviceRecord[] = [
    { id: 'dev-pc', deviceClass: 'computer', platform: 'windows', label: 'Windows laptop', role: 'work', createdAt, updatedAt: createdAt },
    { id: 'dev-iphone', deviceClass: 'phone', platform: 'ios', label: 'iPhone', role: 'personal', createdAt, updatedAt: createdAt },
  ];

  // Realistic geographic spread (Home, Studio/Office, Gym, Riverside Cafe, Park)
  const coords = {
    home: { latitude: 51.502, longitude: -0.118 },
    studio: { latitude: 51.522, longitude: -0.092 },
    gym: { latitude: 51.514, longitude: -0.132 },
    cafe: { latitude: 51.511, longitude: -0.104 },
    park: { latitude: 51.529, longitude: -0.125 },
  };

  const observations: RawObservation[] = [];
  const locationSegments: LocationSegmentRecord[] = [];
  const days: DayRecord[] = [];

  const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  for (let offset = -13; offset <= 0; offset++) {
    const idx = offset + 13; // 0..13
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset, 12, 0, 0);
    const dayId = localDayId(date);
    const isWeekend = date.getDay() === 0 || date.getDay() === 6;
    const isGymDay = idx % 2 === 0;
    const isLateYoutube = idx % 3 === 0 || idx % 3 === 1;
    const isHighMove = isGymDay || isWeekend;

    days.push({
      id: dayId,
      weekday: weekdays[date.getDay()],
      dayNumber: String(date.getDate()),
      month: months[date.getMonth()],
      relativeLabel: offset === 0 ? 'Today' : offset === -1 ? 'Yesterday' : `${weekdays[date.getDay()]}, ${date.getDate()} ${months[date.getMonth()]}`,
      coverage: 96,
      understood: isWeekend ? '3h 10m' : '6h 20m',
      work: isWeekend ? '45m' : '4h 30m',
      movement: isHighMove ? '6.4 km' : '2.8 km',
      learning: '35m',
      distance: isHighMove ? '6.4 km' : '2.8 km',
      routePath: '',
      places: [],
      events: [],
    });

    // 1. Overnight Home Stay (previous night 21:30 -> 08:15)
    locationSegments.push({
      id: `dev-stay-home-am-${idx}`,
      dayId,
      kind: 'stay',
      startedAt: isoAt(today, offset, 0, 0),
      endedAt: isoAt(today, offset, 8, 15),
      durationMinutes: 495,
      distanceMetres: 0,
      confidence: 0.96,
      sampleCount: 14,
      origin: 'real',
      center: coords.home,
      points: [{ ...coords.home, timestamp: isoAt(today, offset, 7, 30) }],
    });

    // 2. Morning commute + primary daytime destination (Studio on weekdays, Park + Cafe on weekends)
    if (!isWeekend) {
      locationSegments.push({
        id: `dev-j-commute-am-${idx}`,
        dayId,
        kind: 'journey',
        startedAt: isoAt(today, offset, 8, 20),
        endedAt: isoAt(today, offset, 8, 55),
        durationMinutes: 35,
        distanceMetres: 2800 + (idx % 4) * 350,
        mode: 'walking',
        confidence: 0.94,
        sampleCount: 18,
        origin: 'real',
        points: [
          { ...coords.home, timestamp: isoAt(today, offset, 8, 20) },
          { latitude: 51.509, longitude: -0.109, timestamp: isoAt(today, offset, 8, 34) },
          { latitude: 51.516, longitude: -0.098, timestamp: isoAt(today, offset, 8, 46) },
          { ...coords.studio, timestamp: isoAt(today, offset, 8, 55) },
        ],
      });

      locationSegments.push({
        id: `dev-stay-studio-${idx}`,
        dayId,
        kind: 'stay',
        startedAt: isoAt(today, offset, 9, 0),
        endedAt: isoAt(today, offset, 17, 10),
        durationMinutes: 490,
        distanceMetres: 0,
        confidence: 0.96,
        sampleCount: 22,
        origin: 'real',
        center: coords.studio,
        points: [{ ...coords.studio, timestamp: isoAt(today, offset, 12, 0) }],
      });

      // Midday cafe stop on half the weekdays
      if (idx % 2 === 1) {
        locationSegments.push({
          id: `dev-j-cafe-${idx}`,
          dayId,
          kind: 'journey',
          startedAt: isoAt(today, offset, 12, 30),
          endedAt: isoAt(today, offset, 12, 42),
          durationMinutes: 12,
          distanceMetres: 1100,
          mode: 'walking',
          confidence: 0.91,
          sampleCount: 10,
          origin: 'real',
          points: [
            { ...coords.studio, timestamp: isoAt(today, offset, 12, 30) },
            { latitude: 51.516, longitude: -0.100, timestamp: isoAt(today, offset, 12, 36) },
            { ...coords.cafe, timestamp: isoAt(today, offset, 12, 42) },
          ],
        });
        locationSegments.push({
          id: `dev-stay-cafe-${idx}`,
          dayId,
          kind: 'stay',
          startedAt: isoAt(today, offset, 12, 42),
          endedAt: isoAt(today, offset, 13, 25),
          durationMinutes: 43,
          distanceMetres: 0,
          confidence: 0.92,
          sampleCount: 8,
          origin: 'real',
          center: coords.cafe,
          points: [{ ...coords.cafe, timestamp: isoAt(today, offset, 13, 0) }],
        });
      }
    } else {
      // Weekend morning park walk + cafe
      locationSegments.push({
        id: `dev-j-park-${idx}`,
        dayId,
        kind: 'journey',
        startedAt: isoAt(today, offset, 10, 0),
        endedAt: isoAt(today, offset, 11, 10),
        durationMinutes: 70,
        distanceMetres: 5600,
        mode: 'walking',
        confidence: 0.95,
        sampleCount: 24,
        origin: 'real',
        points: [
          { ...coords.home, timestamp: isoAt(today, offset, 10, 0) },
          { latitude: 51.516, longitude: -0.123, timestamp: isoAt(today, offset, 10, 35) },
          { ...coords.park, timestamp: isoAt(today, offset, 11, 10) },
        ],
      });
      locationSegments.push({
        id: `dev-stay-park-${idx}`,
        dayId,
        kind: 'stay',
        startedAt: isoAt(today, offset, 11, 10),
        endedAt: isoAt(today, offset, 12, 30),
        durationMinutes: 80,
        distanceMetres: 0,
        confidence: 0.93,
        sampleCount: 10,
        origin: 'real',
        center: coords.park,
        points: [{ ...coords.park, timestamp: isoAt(today, offset, 11, 45) }],
      });
      locationSegments.push({
        id: `dev-j-wk-cafe-${idx}`,
        dayId,
        kind: 'journey',
        startedAt: isoAt(today, offset, 12, 35),
        endedAt: isoAt(today, offset, 13, 0),
        durationMinutes: 25,
        distanceMetres: 2100,
        mode: 'walking',
        confidence: 0.92,
        sampleCount: 12,
        origin: 'real',
        points: [
          { ...coords.park, timestamp: isoAt(today, offset, 12, 35) },
          { ...coords.cafe, timestamp: isoAt(today, offset, 13, 0) },
        ],
      });
      locationSegments.push({
        id: `dev-stay-wk-cafe-${idx}`,
        dayId,
        kind: 'stay',
        startedAt: isoAt(today, offset, 13, 0),
        endedAt: isoAt(today, offset, 14, 15),
        durationMinutes: 75,
        distanceMetres: 0,
        confidence: 0.93,
        sampleCount: 10,
        origin: 'real',
        center: coords.cafe,
        points: [{ ...coords.cafe, timestamp: isoAt(today, offset, 13, 30) }],
      });
    }

    // 3. Evening Gym session on alternating days
    if (isGymDay) {
      const fromPt = isWeekend ? coords.cafe : coords.studio;
      locationSegments.push({
        id: `dev-j-gym-${idx}`,
        dayId,
        kind: 'journey',
        startedAt: isoAt(today, offset, 17, 25),
        endedAt: isoAt(today, offset, 17, 55),
        durationMinutes: 30,
        distanceMetres: 2900,
        mode: 'cycling',
        confidence: 0.94,
        sampleCount: 16,
        origin: 'real',
        points: [
          { ...fromPt, timestamp: isoAt(today, offset, 17, 25) },
          { latitude: 51.519, longitude: -0.114, timestamp: isoAt(today, offset, 17, 40) },
          { ...coords.gym, timestamp: isoAt(today, offset, 17, 55) },
        ],
      });
      locationSegments.push({
        id: `dev-stay-gym-${idx}`,
        dayId,
        kind: 'stay',
        startedAt: isoAt(today, offset, 18, 0),
        endedAt: isoAt(today, offset, 19, 10),
        durationMinutes: 70,
        distanceMetres: 0,
        confidence: 0.96,
        sampleCount: 14,
        origin: 'real',
        center: coords.gym,
        points: [{ ...coords.gym, timestamp: isoAt(today, offset, 18, 30) }],
      });
      locationSegments.push({
        id: `dev-j-gym-home-${idx}`,
        dayId,
        kind: 'journey',
        startedAt: isoAt(today, offset, 19, 15),
        endedAt: isoAt(today, offset, 19, 35),
        durationMinutes: 20,
        distanceMetres: 1800,
        mode: 'walking',
        confidence: 0.93,
        sampleCount: 10,
        origin: 'real',
        points: [
          { ...coords.gym, timestamp: isoAt(today, offset, 19, 15) },
          { latitude: 51.507, longitude: -0.126, timestamp: isoAt(today, offset, 19, 25) },
          { ...coords.home, timestamp: isoAt(today, offset, 19, 35) },
        ],
      });
    }

    // Evening Home stay
    locationSegments.push({
      id: `dev-stay-home-pm-${idx}`,
      dayId,
      kind: 'stay',
      startedAt: isoAt(today, offset, 19, 45),
      endedAt: isoAt(today, offset, 23, 55),
      durationMinutes: 250,
      distanceMetres: 0,
      confidence: 0.96,
      sampleCount: 12,
      origin: 'real',
      center: coords.home,
      points: [{ ...coords.home, timestamp: isoAt(today, offset, 21, 0) }],
    });

    // 4. Smooth 24-hour Heart Rate samples (every 30m) + Workouts + HRV + Steps
    const hrSchedule: [number, number, number][] = [
      [1, 0, 52], [2, 30, 50], [4, 0, 49], [5, 30, 51], [6, 45, 56],
      [7, 30, 65], [8, 30, isWeekend ? 66 : 94], [9, 30, 68], [10, 30, 69],
      [11, 15, isWeekend ? 98 : 85], [11, 40, isWeekend ? 96 : 87], // weekday Zoom call HR lift!
      [12, 30, 74], [13, 30, 68], [14, 30, 67], [15, 30, 70], [16, 30, 69],
      [17, 40, isGymDay ? 112 : 76],
      [18, 15, isGymDay ? 142 : 70], [18, 35, isGymDay ? 156 : 69], [18, 55, isGymDay ? 138 : 67],
      [19, 30, isGymDay ? 88 : 66], [20, 30, 65], [21, 30, 64], [22, 30, 62],
    ];
    for (const [h, m, baseBpm] of hrSchedule) {
      const jitter = ((idx * 7 + h * 3) % 5) - 2;
      const at = isoAt(today, offset, h, m);
      observations.push({
        id: `dev-hr-${idx}-${h}-${m}`,
        deviceId: 'dev-iphone',
        source: 'health',
        kind: 'health_sample',
        startedAt: at,
        capturedAt: at,
        quality: 0.96,
        payload: { metric: 'heart_rate', bpm: baseBpm + jitter, provider: 'apple_healthkit' },
      });
    }

    if (isGymDay) {
      observations.push({
        id: `dev-wo-${idx}`,
        deviceId: 'dev-iphone',
        source: 'health',
        kind: 'health_sample',
        startedAt: isoAt(today, offset, 18, 10),
        endedAt: isoAt(today, offset, 19, 0),
        capturedAt: isoAt(today, offset, 19, 0),
        quality: 0.96,
        payload: { metric: 'workout', workoutType: idx % 4 === 0 ? 'running' : 'strength', durationMinutes: 50, averageHeartRate: 146 + (idx % 5), provider: 'apple_healthkit' },
      });
    }

    observations.push(
      {
        id: `dev-hrv-${idx}`,
        deviceId: 'dev-iphone',
        source: 'health',
        kind: 'health_sample',
        startedAt: isoAt(today, offset, 6, 30),
        capturedAt: isoAt(today, offset, 6, 30),
        quality: 0.94,
        payload: { metric: 'hrv', hrvMs: isHighMove ? 62 + (idx % 7) : 48 + (idx % 6), provider: 'apple_healthkit' },
      },
      {
        id: `dev-steps-${idx}`,
        deviceId: 'dev-iphone',
        source: 'health',
        kind: 'health_sample',
        startedAt: isoAt(today, offset, 0, 0),
        endedAt: isoAt(today, offset, 23, 59),
        capturedAt: isoAt(today, offset, 23, 59),
        quality: 0.92,
        payload: { metric: 'steps', steps: isHighMove ? 10400 + idx * 140 : 5800 + idx * 90, temporalPrecision: 'daily_aggregate' },
      },
    );

    // 5. Sleep waking up on this morning (strong movement -> higher restorative quality; late YouTube -> later bedtime)
    const prevLateYt = ((idx - 1 + 3) % 3 === 0) || ((idx - 1 + 3) % 3 === 1);
    const prevHighMove = ((idx - 1 + 2) % 2 === 0);
    const sleepStart = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset - 1, 23, prevLateYt ? 50 : 5, 0);
    const sleepDurationMin = prevLateYt ? 415 : 475;
    const sleepEnd = new Date(sleepStart.getTime() + sleepDurationMin * 60_000);
    const deepMin = prevHighMove ? 98 : 66;
    const remMin = prevHighMove ? 104 : 74;
    const awakeMin = prevLateYt ? 22 : 12;
    const lightMin = Math.max(120, sleepDurationMin - deepMin - remMin - awakeMin);
    const sleepQuality = prevHighMove ? (prevLateYt ? 82 : 91) : (prevLateYt ? 68 : 77);

    observations.push({
      id: `dev-sleep-${idx}`,
      deviceId: 'dev-iphone',
      source: 'health',
      kind: 'health_sample',
      startedAt: sleepStart.toISOString(),
      endedAt: sleepEnd.toISOString(),
      capturedAt: sleepEnd.toISOString(),
      quality: 0.96,
      payload: {
        metric: 'sleep',
        durationMinutes: sleepDurationMin,
        deepMinutes: deepMin,
        remMinutes: remMin,
        lightMinutes: lightMin,
        awakeMinutes: awakeMin,
        sleepQuality,
        provider: 'apple_healthkit',
      },
    });

    // 6. Windows Laptop & iPhone Digital Activity
    if (!isWeekend) {
      // Deep work VS Code morning
      observations.push({
        id: `dev-pc-code1-${idx}`,
        deviceId: 'dev-pc',
        source: 'desktop',
        kind: 'desktop_foreground',
        startedAt: isoAt(today, offset, 9, 15),
        endedAt: isoAt(today, offset, 11, 0),
        capturedAt: isoAt(today, offset, 11, 0),
        quality: 1,
        payload: { application: 'VS Code', activityState: 'active', interactiveSeconds: 5800, passiveSeconds: 500 },
      });
      // Seated Zoom meeting (raises HR +17 bpm)
      observations.push({
        id: `dev-pc-zoom-${idx}`,
        deviceId: 'dev-pc',
        source: 'desktop',
        kind: 'desktop_foreground',
        startedAt: isoAt(today, offset, 11, 5),
        endedAt: isoAt(today, offset, 11, 50),
        capturedAt: isoAt(today, offset, 11, 50),
        quality: 1,
        payload: { application: 'Zoom', activityState: 'active', interactiveSeconds: 1800, passiveSeconds: 900 },
      });
      // Afternoon Figma + Chrome docs
      observations.push(
        {
          id: `dev-pc-figma-${idx}`,
          deviceId: 'dev-pc',
          source: 'desktop',
          kind: 'desktop_foreground',
          startedAt: isoAt(today, offset, 13, 45),
          endedAt: isoAt(today, offset, 15, 30),
          capturedAt: isoAt(today, offset, 15, 30),
          quality: 1,
          payload: { application: 'Figma', activityState: 'active', interactiveSeconds: 5400, passiveSeconds: 900 },
        },
        {
          id: `dev-pc-web-${idx}`,
          deviceId: 'dev-pc',
          source: 'desktop',
          kind: 'browser_foreground',
          startedAt: isoAt(today, offset, 15, 45),
          endedAt: isoAt(today, offset, 16, 40),
          capturedAt: isoAt(today, offset, 16, 40),
          quality: 1,
          payload: { application: 'Chrome', browser: 'chrome', domain: 'github.com', activityState: 'active', interactiveSeconds: 2600, passiveSeconds: 700 },
        },
      );
    } else {
      observations.push({
        id: `dev-pc-wk-${idx}`,
        deviceId: 'dev-pc',
        source: 'desktop',
        kind: 'desktop_foreground',
        startedAt: isoAt(today, offset, 15, 0),
        endedAt: isoAt(today, offset, 16, 15),
        capturedAt: isoAt(today, offset, 16, 15),
        quality: 1,
        payload: { application: 'Notion', activityState: 'active', interactiveSeconds: 3600, passiveSeconds: 900 },
      });
    }

    // iPhone apps: Instagram midday, Kindle nightly baseline, late YouTube on 2/3 evenings
    observations.push(
      {
        id: `dev-ph-ig-${idx}`,
        deviceId: 'dev-iphone',
        source: 'phone',
        kind: 'app_foreground',
        startedAt: isoAt(today, offset, 12, 50),
        endedAt: isoAt(today, offset, 13, 12),
        capturedAt: isoAt(today, offset, 13, 12),
        quality: 0.85,
        payload: { application: 'Instagram', appId: 'instagram', activityState: 'passive', durationSeconds: 1320 },
      },
      {
        id: `dev-ph-kindle-${idx}`,
        deviceId: 'dev-iphone',
        source: 'phone',
        kind: 'app_foreground',
        startedAt: isoAt(today, offset, 21, 5),
        endedAt: isoAt(today, offset, 21, 25),
        capturedAt: isoAt(today, offset, 21, 25),
        quality: 0.85,
        payload: { application: 'Kindle', appId: 'kindle', activityState: 'passive', durationSeconds: 1200 },
      },
    );

    if (isLateYoutube) {
      observations.push({
        id: `dev-ph-yt-${idx}`,
        deviceId: 'dev-iphone',
        source: 'phone',
        kind: 'app_foreground',
        startedAt: isoAt(today, offset, 21, 35),
        endedAt: isoAt(today, offset, 22, 20),
        capturedAt: isoAt(today, offset, 22, 20),
        quality: 0.85,
        payload: { application: 'YouTube', appId: 'youtube', activityState: 'passive', durationSeconds: 2700 },
      });
    }
  }

  const clustering = clusterKnownPlaces(locationSegments);
  // Label Home, Studio, Cafe, Park — leave Gym unnamed ("Place C") so the user can test naming it live!
  const placeLabels: Record<string, string> = {};
  for (const place of clustering.places) {
    const dHome = Math.hypot(place.center.latitude - coords.home.latitude, place.center.longitude - coords.home.longitude);
    const dStudio = Math.hypot(place.center.latitude - coords.studio.latitude, place.center.longitude - coords.studio.longitude);
    const dCafe = Math.hypot(place.center.latitude - coords.cafe.latitude, place.center.longitude - coords.cafe.longitude);
    const dPark = Math.hypot(place.center.latitude - coords.park.latitude, place.center.longitude - coords.park.longitude);
    if (dHome < 0.004) placeLabels[place.id] = 'Home';
    else if (dStudio < 0.004) placeLabels[place.id] = 'Studio';
    else if (dCafe < 0.004) placeLabels[place.id] = 'Riverside Cafe';
    else if (dPark < 0.004) placeLabels[place.id] = 'Hampstead Park';
  }

  const labeledClustering: KnownPlaceClusteringResult = {
    ...clustering,
    places: clustering.places.map((p) => ({ ...p, label: placeLabels[p.id] ?? p.label })),
  };

  return {
    days,
    devices,
    observations,
    locationSegments,
    knownPlaceClustering: labeledClustering,
    placeLabels,
  };
}
