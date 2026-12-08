import { describe, expect, it } from 'vitest';
import {
  acceptDevicePairingCode,
  createDevicePairingOffer,
  decryptDeviceSnapshot,
  encryptDeviceSnapshot,
  makeMultiSourceSyncSnapshot,
} from '../../desktop/app/device-sync-protocol.mjs';
import { normalizeHealthBatch, RawHeartRateInput, RawSleepStageInput, RawWorkoutInput } from '../collectors/healthNormalizer';
import type { CollectorRecord, DeviceRecord, LocationSegmentRecord, RawObservation } from '../data/contracts';
import { mergePairedDeviceSnapshot, MultiSourceDeviceSnapshot } from '../data/deviceSync';
import { addLinkedIosAppSlot, createDefaultIosFocusConfig } from '../focus/iosFocusModel';
import { IosMonitorEvent, reconstructIosThresholdEvents } from '../reconstruction/iosThresholdEngine';
import { clusterKnownPlaces } from '../reconstruction/knownPlaceEngine';
import { buildLifeDayFusion } from '../reconstruction/lifeChaptersEngine';
import { runBottomUpDiscovery } from './bottomUpDiscoveryEngine';

const now = new Date(2026, 10, 20, 12, 0, 0);

function localIso(dayOffset: number, hour: number, minute = 0) {
  return new Date(2026, 9, 1 + dayOffset, hour, minute, 0).toISOString();
}

function makeStay(id: string, dayOffset: number, startHour: number, endHour: number, lat: number, lng: number): LocationSegmentRecord {
  const start = new Date(2026, 9, 1 + dayOffset, startHour, 0, 0);
  const end = new Date(start.getTime() + (endHour - startHour) * 3_600_000);
  return {
    id,
    dayId: `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`,
    kind: 'stay',
    startedAt: start.toISOString(),
    endedAt: end.toISOString(),
    durationMinutes: (endHour - startHour) * 60,
    distanceMetres: 0,
    confidence: 0.95,
    sampleCount: 12,
    origin: 'real',
    center: { latitude: lat, longitude: lng },
    points: [{ latitude: lat, longitude: lng, timestamp: start.toISOString() }],
  };
}

function makeJourney(id: string, dayOffset: number, startHour: number, durationMinutes: number, distanceMetres: number): LocationSegmentRecord {
  const start = new Date(2026, 9, 1 + dayOffset, startHour, 0, 0);
  const end = new Date(start.getTime() + durationMinutes * 60_000);
  return {
    id,
    dayId: `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}-${String(start.getDate()).padStart(2, '0')}`,
    kind: 'journey',
    startedAt: start.toISOString(),
    endedAt: end.toISOString(),
    durationMinutes,
    distanceMetres,
    mode: 'walking',
    confidence: 0.92,
    sampleCount: 15,
    origin: 'real',
    points: [],
  };
}

describe('ATIRA Full Under-the-Hood End-to-End Multi-Source Pipeline', () => {
  it('runs raw iPhone (HealthKit + DeviceActivityMonitor + Location) -> E2EE Sync v2 -> Merge with Windows PC -> Life Chapters Fusion -> Universal All-Pairs Discovery', () => {
    const createdAt = localIso(0, 8, 0);
    const windowsDevice: DeviceRecord = { id: 'win-pc-1', deviceClass: 'computer', platform: 'windows', label: 'Windows laptop', role: 'work', createdAt, updatedAt: createdAt };
    const windowsCollector: CollectorRecord = { id: 'win-col-1', deviceId: windowsDevice.id, source: 'desktop', provider: 'atira_windows_companion', label: 'Windows activity', createdAt, updatedAt: createdAt };

    const iphoneDevice: DeviceRecord = { id: 'iphone-1', deviceClass: 'phone', platform: 'ios', label: 'iPhone', role: 'personal', createdAt, updatedAt: createdAt };
    const iphoneCollectors: CollectorRecord[] = [
      { id: 'ios-apps', deviceId: iphoneDevice.id, source: 'phone', provider: 'ios_device_activity_monitor', label: 'iPhone apps', createdAt, updatedAt: createdAt },
      { id: 'ios-hk', deviceId: iphoneDevice.id, source: 'health', provider: 'apple_healthkit', label: 'Apple Health', createdAt, updatedAt: createdAt },
      { id: 'ios-loc', deviceId: iphoneDevice.id, source: 'location', provider: 'background_geolocation', label: 'iPhone location', createdAt, updatedAt: createdAt },
    ];

    const windowsObservations: RawObservation[] = [];
    const iosMonitorEvents: IosMonitorEvent[] = [];
    const rawHeartRates: RawHeartRateInput[] = [];
    const rawSleepStages: RawSleepStageInput[] = [];
    const rawWorkouts: RawWorkoutInput[] = [];
    const locationSegments: LocationSegmentRecord[] = [];

    // Generate 21 realistic multi-source days
    for (let day = 0; day < 21; day++) {
      // 1. Phone Location: Home (51.500, -0.100), Office (51.520, -0.120), Gym spot (51.540, -0.140)
      locationSegments.push(makeStay(`home-pm-${day}`, day, 20, 23, 51.500, -0.100));
      locationSegments.push(makeStay(`office-${day}`, day, 9, 17, 51.520, -0.120));

      // Varying daily walk distance (1 km to 9 km) lifts same-day sleep quality (deep + REM share)
      const km = 1 + ((day * 5) % 9);
      locationSegments.push(makeJourney(`walk-${day}`, day, 12, 35, km * 1000));

      // Calm daytime HR (~66 bpm)
      rawHeartRates.push(
        { startedAt: localIso(day, 10, 0), bpm: 65 },
        { startedAt: localIso(day, 14, 0), bpm: 67 },
        { startedAt: localIso(day, 20, 30), bpm: 64 },
      );

      // Windows PC coding work inside Office
      windowsObservations.push({
        id: `win-code-${day}`,
        deviceId: windowsDevice.id,
        collectorId: windowsCollector.id,
        source: 'desktop',
        kind: 'desktop_foreground',
        startedAt: localIso(day, 9, 30),
        endedAt: localIso(day, 11, 30),
        capturedAt: localIso(day, 11, 30),
        quality: 1,
        payload: { application: 'VS Code', activityState: 'active', interactiveSeconds: 6800, passiveSeconds: 400 },
      });

      // Every 3rd day: visit anonymous Gym spot (18:00-19:00) with +54 bpm HR & workout
      if (day % 3 === 0) {
        locationSegments.push(makeStay(`gym-${day}`, day, 18, 19, 51.540, -0.140));
        rawHeartRates.push(
          { startedAt: localIso(day, 18, 15), bpm: 120 },
          { startedAt: localIso(day, 18, 35), bpm: 124 },
          { startedAt: localIso(day, 18, 50), bpm: 118 },
        );
        rawWorkouts.push({
          startedAt: localIso(day, 18, 10),
          endedAt: localIso(day, 18, 55),
          workoutType: 'strength',
          averageHeartRate: 121,
        });
      }

      // iPhone DeviceActivityMonitor 21:00–24:00 window:
      // Nightly reading baseline + late ScrollFeed on half the nights shifts bedtime +50m
      const winStart = localIso(day, 21, 0);
      const winEnd = localIso(day + 1, 0, 0);
      iosMonitorEvents.push({ kind: 'interval_start', deviceId: iphoneDevice.id, collectorId: 'ios-apps', windowId: 'win-21', windowStartAt: winStart, windowEndAt: winEnd, firedAt: winStart });
      iosMonitorEvents.push(
        { kind: 'threshold_reached', deviceId: iphoneDevice.id, collectorId: 'ios-apps', windowId: 'win-21', windowStartAt: winStart, windowEndAt: winEnd, appId: 'reader', appLabel: 'Reader', thresholdMinutes: 5, firedAt: localIso(day, 21, 10) },
        { kind: 'threshold_reached', deviceId: iphoneDevice.id, collectorId: 'ios-apps', windowId: 'win-21', windowStartAt: winStart, windowEndAt: winEnd, appId: 'reader', appLabel: 'Reader', thresholdMinutes: 20, firedAt: localIso(day, 21, 25) },
      );

      const lateScroll = (day % 4 === 0) || (day % 4 === 1);
      if (lateScroll) {
        iosMonitorEvents.push(
          { kind: 'threshold_reached', deviceId: iphoneDevice.id, collectorId: 'ios-apps', windowId: 'win-21', windowStartAt: winStart, windowEndAt: winEnd, appId: 'scrollfeed', appLabel: 'ScrollFeed', thresholdMinutes: 5, firedAt: localIso(day, 21, 35) },
          { kind: 'threshold_reached', deviceId: iphoneDevice.id, collectorId: 'ios-apps', windowId: 'win-21', windowStartAt: winStart, windowEndAt: winEnd, appId: 'scrollfeed', appLabel: 'ScrollFeed', thresholdMinutes: 20, firedAt: localIso(day, 21, 50) },
          { kind: 'threshold_reached', deviceId: iphoneDevice.id, collectorId: 'ios-apps', windowId: 'win-21', windowStartAt: winStart, windowEndAt: winEnd, appId: 'scrollfeed', appLabel: 'ScrollFeed', thresholdMinutes: 35, firedAt: localIso(day, 22, 5) },
        );
      }

      // Apple HealthKit sleep stages: realistic 7h night where restorative deep+REM share (12%..38%) tracks daily km
      const sleepStart = new Date(2026, 9, 1 + day, 23, lateScroll ? 50 : 0, 0);
      const deepMin = Math.round(15 + km * 6);
      const remMin = Math.round(25 + km * 8);
      const coreMin = Math.round(420 - deepMin - remMin);
      const t1 = new Date(sleepStart.getTime() + coreMin * 60_000);
      const t2 = new Date(t1.getTime() + deepMin * 60_000);
      const t3 = new Date(t2.getTime() + remMin * 60_000);
      rawSleepStages.push(
        { startedAt: sleepStart.toISOString(), endedAt: t1.toISOString(), stage: 'core', sourceName: 'Apple Watch' },
        { startedAt: t1.toISOString(), endedAt: t2.toISOString(), stage: 'deep', sourceName: 'Apple Watch' },
        { startedAt: t2.toISOString(), endedAt: t3.toISOString(), stage: 'rem', sourceName: 'Apple Watch' },
      );
      // Sleeping HR ~50 bpm (must be excluded from awake baseline!)
      rawHeartRates.push({ startedAt: new Date(sleepStart.getTime() + 120 * 60_000).toISOString(), bpm: 50 });
    }

    // Step A: Reconstruct iOS threshold callbacks & normalize Apple HealthKit batch
    const iosDigital = reconstructIosThresholdEvents(iosMonitorEvents, now);
    const health = normalizeHealthBatch({
      provider: 'apple_healthkit',
      deviceId: iphoneDevice.id,
      collectorId: 'ios-hk',
      heartRates: rawHeartRates,
      sleepStages: rawSleepStages,
      workouts: rawWorkouts,
      now,
    });
    expect(health.mergedSleepNights).toBe(21);

    // Step B: Pack & AES-256-GCM Encrypt iPhone Multi-Source Snapshot (Protocol v2) -> Decrypt & Merge into Windows PC!
    let focusCfg = createDefaultIosFocusConfig(now);
    focusCfg = addLinkedIosAppSlot(focusCfg, { label: 'ScrollFeed', intent: 'wind_down', pickerBound: true }, now).config;

    const iphoneExport = makeMultiSourceSyncSnapshot(
      {
        devices: [iphoneDevice],
        collectors: iphoneCollectors,
        observations: [...iosDigital.observations, ...health.observations],
        locationSegments,
        iosFocusConfig: focusCfg,
      },
      { device: iphoneDevice, collectors: iphoneCollectors },
    );

    const syncNow = now.getTime();
    const { offer, code } = createDevicePairingOffer(windowsDevice.id, syncNow);
    const iphonePeer = acceptDevicePairingCode(code, iphoneDevice.id, syncNow);
    const encrypted = encryptDeviceSnapshot(iphonePeer, iphoneExport, syncNow);
    const decrypted = decryptDeviceSnapshot(encrypted.file, { offers: [offer], peers: [], revokedPairIds: [] }, windowsDevice.id, syncNow);

    const windowsLocalState = {
      devices: [windowsDevice],
      collectors: [windowsCollector],
      observations: windowsObservations,
      locationSegments: [] as LocationSegmentRecord[],
      placeLabels: {} as Record<string, string>,
    };
    const merged = mergePairedDeviceSnapshot(windowsLocalState, {
      pairId: decrypted.pairId,
      sequence: decrypted.sequence,
      snapshot: decrypted.snapshot as MultiSourceDeviceSnapshot,
    });

    expect(merged.state.devices).toHaveLength(2);
    expect(merged.state.locationSegments).toHaveLength(locationSegments.length);
    expect(merged.state.iosFocusConfig?.linkedSlots[0].label).toBe('ScrollFeed');

    // Step C: Cluster Known Places & Run Unified Life Chapters Fusion on Day 3 (a Gym day!)
    const clustering = clusterKnownPlaces(merged.state.locationSegments);
    expect(clustering.places).toHaveLength(3);

    const day3Id = localIso(3, 12, 0).slice(0, 10);
    const dayFusion = buildLifeDayFusion({
      dayId: day3Id,
      observations: merged.state.observations,
      locationSegments: merged.state.locationSegments,
      knownPlaceClustering: clustering,
      devices: merged.state.devices,
    });
    expect(dayFusion.observedSources).toEqual(['location', 'health', 'desktop', 'phone']);
    expect(dayFusion.summary.sleep?.qualityScore).toBeGreaterThan(50);
    expect(dayFusion.summary.workoutCount).toBe(1);
    expect(dayFusion.chapters.some((c) => c.kind === 'stay' && c.workouts.length === 1 && (c.heartRate?.deltaFromAwakeBaselineBpm ?? 0) > 40)).toBe(true);
    expect(dayFusion.chapters.some((c) => c.kind === 'stay' && c.digitalBreakdown.some((d) => d.appName === 'VS Code'))).toBe(true);

    // Step D: Run Layer 1 Universal All-Pairs Discovery Engine across the fused multi-device dataset!
    const discovery = runBottomUpDiscovery({
      observations: merged.state.observations,
      locationSegments: merged.state.locationSegments,
      knownPlaceClustering: clustering,
      devices: merged.state.devices,
      now,
    });

    expect(discovery.observedDomains).toEqual(['location', 'health', 'digital']);
    // 1. Discovered the anonymous Gym spot via elevated HR + low screen share
    const gymSig = discovery.discoveries.find((d) => d.primitive === 'place_signature');
    expect(gymSig).toBeDefined();
    // 2. Discovered Movement Distance <-> Sleep Quality via Universal All-Pairs FDR
    const moveSleep = discovery.discoveries.find(
      (d) => d.primitive === 'universal_same_day'
        && d.title.toLowerCase().includes('movement distance')
        && d.title.toLowerCase().includes('sleep quality'),
    );
    expect(moveSleep).toBeDefined();
    // 3. Discovered iPhone ScrollFeed -> Later Bedtime via Universal All-Pairs FDR
    const scrollSleep = discovery.discoveries.find(
      (d) => d.primitive === 'universal_same_day'
        && d.title.includes('ScrollFeed')
        && d.title.toLowerCase().includes('bedtime'),
    );
    expect(scrollSleep).toBeDefined();
    // 4. Pull-only learning prompt invites naming the high-HR place (without forcing it)
    const namePrompt = discovery.learningPrompts.find((p) => p.kind === 'name_place');
    expect(namePrompt).toBeDefined();

    // Step E: Naming the place updates BOTH Life Chapters and Discovery immediately!
    const labeledFusion = buildLifeDayFusion({
      dayId: day3Id,
      observations: merged.state.observations,
      locationSegments: merged.state.locationSegments,
      knownPlaceClustering: clustering,
      devices: merged.state.devices,
      placeLabels: { [namePrompt!.targetId]: 'Gym' },
    });
    expect(labeledFusion.chapters.some((c) => c.title === 'Gym' && c.isUnnamedPlace === false)).toBe(true);
  });
});
