import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { DayRecord, DigitalActivityRule, TimelineEvent } from '../domain/types';
import { clusterKnownPlaces, KnownPlaceClusteringResult } from '../reconstruction/knownPlaceEngine';
import { captureCurrentLocation, inspectLocationCollector, startBackgroundLocation } from '../collectors/locationCollector';
import { assessCollectorHealth } from '../collectors/collectorHealth';
import { describeDesktopRecording, retainDesktopImportHistory } from '../collectors/desktopRecordingStatus';
import { buildBehaviorPatterns, PatternRecord } from '../analytics/behaviorPatterns';
import type { ExplanationKind } from '../ontology/behaviorExplanationEngine';
import { BrowserIntegrationStatus, connectOrSyncHuaweiHealth, createBrowserPairingCode, deleteDesktopCollectorHistory, disconnectHuaweiHealthConnector, inspectBrowserIntegration, inspectDesktopCollectionControl, inspectDesktopCollector, inspectHuaweiHealthConnector, setDesktopCollectionPaused, setDesktopLaunchAtLogin, syncDesktopObservations, syncHuaweiHealthObservations, unpairBrowserIntegration } from '../collectors/desktopCollectorClient';
import { LocationReconstructionResult, reconstructLocationDay } from '../reconstruction/locationEngine';
import { desktopDayResultsToRecord, reconstructDesktopActivity, withoutDesktopDerivedData } from '../reconstruction/desktopActivityEngine';
import { CollectorStatus, DeviceRecord, DiscoveryFeedbackEntry, EventCorrection, LocationSegmentRecord, RawObservation, RepositoryDiagnostics, TimelineRepository } from './contracts';
import { buildNativeDeviceActivityPlan, createDefaultIosFocusConfig, IosFocusConfig } from '../focus/iosFocusModel';
import { getIosFamilyControlsBridge } from '../focus/iosFamilyControlsBridge';
import { getTimelineRepository } from './timelineRepository';
import { emptyDayRecord } from './daySelection';
import { AtiraFullDataPayload, buildGdprExportEnvelope, decryptAtiraBackup, encryptAtiraBackup } from './privacyExport';

interface UpdateEventInput {
  dayId: string;
  eventId: string;
  action: EventCorrection['action'];
  correctedTitle?: string;
}

export function useTimelineStore() {
  const repository = useMemo(() => getTimelineRepository(), []);
  const [days, setDays] = useState<DayRecord[]>([]);
  const [collectorStatuses, setCollectorStatuses] = useState<CollectorStatus[]>([]);
  const [diagnostics, setDiagnostics] = useState<RepositoryDiagnostics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [locationSegments, setLocationSegments] = useState<LocationSegmentRecord[]>([]);
  const [knownPlaceClustering, setKnownPlaceClustering] = useState<KnownPlaceClusteringResult>({ places: [], assignments: [] });
  const [observations, setObservations] = useState<RawObservation[]>([]);
  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [digitalActivityRules, setDigitalActivityRules] = useState<DigitalActivityRule[]>([]);
  const [patternRecords, setPatternRecords] = useState<PatternRecord[]>([]);
  const [placeLabels, setPlaceLabels] = useState<Record<string, string>>({});
  const [discoveryFeedback, setDiscoveryFeedbackState] = useState<Record<string, DiscoveryFeedbackEntry>>({});
  const [iosFocusConfig, setIosFocusConfigState] = useState<IosFocusConfig>(() => createDefaultIosFocusConfig());
  const [desktopControl, setDesktopControl] = useState({ available: false, paused: false, running: false, launchAtLogin: false });
  const [browserIntegration, setBrowserIntegration] = useState<BrowserIntegrationStatus>({ paired: false, pairedAt: null, lastObservedAt: null, available: false, connectedBrowserCount: 0, browsers: [] });
  const desktopSyncInFlight = useRef(false);
  const [healthCheckedAt, setHealthCheckedAt] = useState(() => new Date().toISOString());
  useEffect(() => {
    const timer = setInterval(() => setHealthCheckedAt(new Date().toISOString()), 15000);
    return () => clearInterval(timer);
  }, []);
  const collectorHealth = useMemo(() => collectorStatuses.map((status) => assessCollectorHealth(status, new Date().toISOString())), [collectorStatuses, healthCheckedAt]);
  const desktopRecording = useMemo(() => describeDesktopRecording(collectorStatuses.find((s) => s.source === 'desktop'), desktopControl, observations), [collectorStatuses, desktopControl, observations, healthCheckedAt]);

  const refresh = useCallback(async () => {
    const [storedDays, statuses, repositoryDiagnostics, storedSegments, storedObservations, storedDevices, storedRules, storedPatterns, storedPlaceLabels, storedDiscoveryFeedback, storedIosFocusConfig] = await Promise.all([
      repository.listDays(),
      repository.listCollectorStatuses(),
      repository.getDiagnostics(),
      repository.listLocationSegments(),
      repository.listObservations(),
      repository.listDevices(),
      repository.listDigitalActivityRules(),
      repository.listPatternRecords(),
      repository.listPlaceLabels ? repository.listPlaceLabels() : Promise.resolve({} as Record<string, string>),
      repository.listDiscoveryFeedback ? repository.listDiscoveryFeedback() : Promise.resolve({} as Record<string, DiscoveryFeedbackEntry>),
      repository.getIosFocusConfig ? repository.getIosFocusConfig() : Promise.resolve(null),
    ]);
    const nextPatterns = buildBehaviorPatterns(storedObservations, storedDevices, storedRules, storedPatterns);
    if (JSON.stringify(nextPatterns) !== JSON.stringify(storedPatterns)) {
      await repository.replacePatternRecords(nextPatterns);
      setPatternRecords(await repository.listPatternRecords());
    } else {
      setPatternRecords(storedPatterns);
    }
    const rawClustering = clusterKnownPlaces(storedSegments);
    setDays(storedDays);
    setCollectorStatuses(statuses);
    setDiagnostics(repositoryDiagnostics);
    setLocationSegments(storedSegments);
    setPlaceLabels(storedPlaceLabels);
    setDiscoveryFeedbackState(storedDiscoveryFeedback);
    if (storedIosFocusConfig) setIosFocusConfigState(storedIosFocusConfig);
    setKnownPlaceClustering({
      ...rawClustering,
      places: rawClustering.places.map((place) => ({
        ...place,
        label: storedPlaceLabels[place.id] ?? place.label,
      })),
    });
    setObservations(storedObservations);
    setDevices(storedDevices);
    setDigitalActivityRules(storedRules);
  }, [repository]);

  const initialize = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      await repository.initialize([]);
      await reconstructStoredLocationDays(repository);
      try {
        await repository.upsertCollectorStatus(await inspectLocationCollector());
      } catch {
        await repository.upsertCollectorStatus({
          source: 'location',
          state: 'temporarily_unavailable',
          detail: 'Location capability could not be evaluated in this runtime.',
          updatedAt: new Date().toISOString(),
        });
      }
      const desktopStatus = await inspectDesktopCollector();
      await persistDesktopHealth(repository, desktopStatus);
      if (desktopStatus.state === 'available_limited') {
        try {
          await syncDesktopObservations(repository);
        } catch {
          // A companion can stop between inspection and import; existing data remains usable.
        }
      }
      await reconstructStoredDesktopDays(repository);
      if ((await repository.listDays()).length === 0) await repository.upsertDay(emptyDayRecord(new Date()));
      await repository.upsertCollectorStatus(await inspectHuaweiHealthConnector());
      setDesktopControl(await inspectDesktopCollectionControl());
      setBrowserIntegration(await inspectBrowserIntegration());
      await refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'ATIRA could not open its local data store.');
    } finally {
      setLoading(false);
    }
  }, [refresh, repository]);

  useEffect(() => {
    void initialize();
  }, [initialize]);

  useEffect(() => {
    if (loading || Platform.OS !== 'web') return undefined;
    const pollDesktop = async () => {
      if (desktopSyncInFlight.current) return;
      desktopSyncInFlight.current = true;
      try {
        await syncDesktopObservations(repository);
        await reconstructStoredDesktopDays(repository);
        const huaweiStatus = await inspectHuaweiHealthConnector();
        await persistPassiveConnectorStatus(repository, huaweiStatus);
        if (huaweiStatus.state === 'available_limited') {
          try {
            await syncHuaweiHealthObservations(repository);
          } catch {
            // Authorization can be revoked at any time; the last imported history remains intact.
          }
        }
        await refresh();
      } catch {
        // Refresh health even when import fails; stale history is not a live sensor.
        try {
          await persistDesktopHealth(repository, await inspectDesktopCollector());
          await refresh();
        } catch (cause) {
          setActionError(cause instanceof Error ? cause.message : 'The desktop recording status could not be saved.');
        }
      } finally {
        // Refresh controls and browser status on failure as well as success.
        // Cached process/extension availability is not proof of live capture.
        setDesktopControl(await inspectDesktopCollectionControl());
        setBrowserIntegration(await inspectBrowserIntegration());
        desktopSyncInFlight.current = false;
      }
    };
    const timer = setInterval(() => void pollDesktop(), 30_000);
    return () => clearInterval(timer);
  }, [loading, refresh, repository]);

  const updateEvent = useCallback(async ({ dayId, eventId, action, correctedTitle }: UpdateEventInput) => {
    const currentDay = days.find((day) => day.id === dayId);
    const currentEvent = currentDay?.events.find((event) => event.id === eventId);
    if (!currentDay || !currentEvent) throw new Error('The selected event is no longer available.');

    const updatedEvent: TimelineEvent = {
      ...currentEvent,
      title: correctedTitle ?? currentEvent.title,
      state: action === 'confirm' ? 'confirmed' : 'corrected',
      confidence: 1,
    };
    const createdAt = new Date().toISOString();
    const correction: EventCorrection = {
      id: `correction-${createdAt}-${Math.random().toString(36).slice(2, 9)}`,
      dayId,
      eventId,
      action,
      previousTitle: currentEvent.title,
      correctedTitle: updatedEvent.title,
      createdAt,
    };

    await repository.saveEvent(dayId, updatedEvent, correction);
    setDays((current) => current.map((day) => day.id === dayId
      ? { ...day, events: day.events.map((event) => event.id === eventId ? updatedEvent : event) }
      : day));
    setDiagnostics(await repository.getDiagnostics());
  }, [days, repository]);

  const captureLocation = useCallback(async () => {
    setActionError(null);
    try {
      await captureCurrentLocation(repository);
      await reconstructStoredLocationDays(repository);
      await refresh();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'ATIRA could not capture a location sample.';
      setActionError(message);
      throw cause;
    }
  }, [refresh, repository]);

  const enableBackgroundLocation = useCallback(async () => {
    setActionError(null);
    try {
      await startBackgroundLocation(repository);
      await refresh();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'ATIRA could not start background location.';
      setActionError(message);
      throw cause;
    }
  }, [refresh, repository]);

  const syncDesktopActivity = useCallback(async () => {
    setActionError(null);
    try {
      await syncDesktopObservations(repository);
      await reconstructStoredDesktopDays(repository);
      await refresh();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Desktop companion activity could not be synced.';
      setActionError(message);
      throw cause;
    }
  }, [refresh, repository]);

  const connectHuaweiHealth = useCallback(async () => {
    setActionError(null);
    try {
      await connectOrSyncHuaweiHealth(repository);
      await refresh();
    } catch (cause) {
      const message = cause instanceof Error ? `HUAWEI Health: ${cause.message}` : 'HUAWEI Health could not be connected.';
      setActionError(message);
      throw cause;
    }
  }, [refresh, repository]);

  const disconnectHuaweiHealth = useCallback(async () => {
    setActionError(null);
    try {
      await repository.upsertCollectorStatus(await disconnectHuaweiHealthConnector());
      await refresh();
    } catch (cause) {
      const message = cause instanceof Error ? `HUAWEI Health: ${cause.message}` : 'HUAWEI Health could not be disconnected.';
      setActionError(message);
      throw cause;
    }
  }, [refresh, repository]);

  const updateDeviceLabel = useCallback(async (deviceId: string, label: string) => {
    const current = devices.find((device) => device.id === deviceId);
    const trimmed = label.trim();
    if (!current || !trimmed) return;
    await repository.upsertDevice({ ...current, label: trimmed, updatedAt: new Date().toISOString() });
    await reconstructStoredDesktopDays(repository);
    await refresh();
  }, [devices, refresh, repository]);

  const updateDeviceRole = useCallback(async (deviceId: string, role: NonNullable<DeviceRecord['role']>) => {
    const current = devices.find((device) => device.id === deviceId);
    if (!current || !['unknown', 'work', 'personal', 'mixed'].includes(role)) throw new Error('Invalid device role.');
    await repository.upsertDevice({ ...current, role, updatedAt: new Date().toISOString() });
    await refresh();
  }, [devices, refresh, repository]);

  const upsertDigitalActivityRule = useCallback(async (input: Omit<DigitalActivityRule, 'id' | 'createdAt' | 'updatedAt'>) => {
    const existing = digitalActivityRules.find((rule) => rule.deviceId === input.deviceId && rule.applicationId === input.applicationId);
    const now = new Date().toISOString();
    await repository.upsertDigitalActivityRule({
      ...input,
      id: existing?.id ?? `${input.deviceId}:${input.applicationId}`,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });
    await reconstructStoredDesktopDays(repository);
    await refresh();
  }, [digitalActivityRules, refresh, repository]);

  const deleteDigitalActivityRule = useCallback(async (id: string) => {
    await repository.deleteDigitalActivityRule(id);
    await reconstructStoredDesktopDays(repository);
    await refresh();
  }, [refresh, repository]);

  const setDesktopPaused = useCallback(async (paused: boolean) => {
    setActionError(null);
    try {
      const state = await setDesktopCollectionPaused(paused);
      setDesktopControl({ available: true, ...state });
      await persistDesktopHealth(repository, await inspectDesktopCollector());
      await refresh();
    } catch (cause) {
      const message = cause instanceof Error ? `Desktop companion: ${cause.message}` : 'Desktop companion control failed.';
      setActionError(message);
      throw cause;
    }
  }, [refresh, repository]);

  const setDesktopAutoLaunch = useCallback(async (enabled: boolean) => {
    setActionError(null);
    try {
      const state = await setDesktopLaunchAtLogin(enabled);
      setDesktopControl({ available: true, ...state });
    } catch (cause) {
      const message = cause instanceof Error ? `Desktop companion: ${cause.message}` : 'Windows startup control failed.';
      setActionError(message);
      throw cause;
    }
  }, []);

  const deleteDesktopHistory = useCallback(async (range: '7d' | '30d' | 'all') => {
    setActionError(null);
    try {
      const from = range === 'all' ? undefined : new Date(Date.now() - (range === '7d' ? 7 : 30) * 86_400_000).toISOString();
      const affected = await repository.listObservations({ source: 'desktop', from });
      await deleteDesktopCollectorHistory(range);
      await repository.deleteObservations({ source: 'desktop', from });
      await clearDesktopDerivedDays(repository, new Set(affected.map((item) => item.startedAt.slice(0, 10))));
      await refresh();
    } catch (cause) {
      const message = cause instanceof Error ? `Desktop companion: ${cause.message}` : 'Desktop history could not be deleted.';
      setActionError(message);
      throw cause;
    }
  }, [refresh, repository]);

  const requestBrowserPairingCode = useCallback(async () => {
    const result = await createBrowserPairingCode();
    setBrowserIntegration(await inspectBrowserIntegration());
    return result;
  }, []);

  const disconnectBrowserIntegration = useCallback(async () => {
    setBrowserIntegration(await unpairBrowserIntegration());
  }, []);

  const setPatternFeedback = useCallback(async (id: string, answer: 'fits' | 'does_not_fit' | null) => {
    await repository.setPatternFeedback(id, answer);
    setPatternRecords(await repository.listPatternRecords());
  }, [repository]);

  const setExplanationFeedback = useCallback(async (patternId: string, explanationId: ExplanationKind, answer: 'fits' | 'does_not_fit' | null) => {
    await repository.setExplanationFeedback(patternId, explanationId, answer);
    setPatternRecords(await repository.listPatternRecords());
  }, [repository]);

  const setPlaceLabel = useCallback(async (placeId: string, label: string | null) => {
    if (repository.setPlaceLabel) await repository.setPlaceLabel(placeId, label);
    const nextLabels = repository.listPlaceLabels ? await repository.listPlaceLabels() : { ...placeLabels };
    if (!repository.listPlaceLabels) {
      const trimmed = label?.trim() ?? '';
      if (!trimmed) delete nextLabels[placeId];
      else nextLabels[placeId] = trimmed;
    }
    setPlaceLabels(nextLabels);
    const rawClustering = clusterKnownPlaces(locationSegments);
    setKnownPlaceClustering({
      ...rawClustering,
      places: rawClustering.places.map((place) => ({
        ...place,
        label: nextLabels[place.id] ?? place.label,
      })),
    });
  }, [locationSegments, placeLabels, repository]);

  const setDiscoveryFeedback = useCallback(async (discoveryId: string, answer: 'fits' | 'does_not_fit' | null) => {
    if (repository.setDiscoveryFeedback) await repository.setDiscoveryFeedback(discoveryId, answer);
    if (repository.listDiscoveryFeedback) {
      setDiscoveryFeedbackState(await repository.listDiscoveryFeedback());
    } else {
      setDiscoveryFeedbackState((current) => {
        const next = { ...current };
        if (!answer) delete next[discoveryId];
        else next[discoveryId] = { answer, createdAt: new Date().toISOString() };
        return next;
      });
    }
  }, [repository]);

  const saveIosFocusConfig = useCallback(async (config: IosFocusConfig) => {
    if (repository.saveIosFocusConfig) await repository.saveIosFocusConfig(config);
    setIosFocusConfigState(config);
    const bridge = getIosFamilyControlsBridge();
    await bridge.syncPlan(buildNativeDeviceActivityPlan(config));
    await bridge.applySession(config.activeSession);
  }, [repository]);

  const importPairedDevice = useCallback(async (restoreRemovedDevice = false) => {
    const sync = globalThis.atiraDesktop?.deviceSync;
    if (!sync || !repository.mergePairedDeviceSnapshot) throw new Error('Device pairing needs the updated Windows desktop build.');
    const incoming = await sync.importFile(); if (!incoming) return null;
    const result = await repository.mergePairedDeviceSnapshot(incoming, { restoreRemovedDevice });
    if (!result.replay) {
      // Clear all desktop summaries, then rebuild from surviving raw evidence.
      // This includes days removed by the sender, not only incoming dates.
      await clearDesktopDerivedDays(repository, new Set((await repository.listDays()).map((day) => day.id)));
      await reconstructStoredDesktopDays(repository);
      await refresh();
    }
    return result;
  }, [refresh, repository]);

  const exportPairedDevice = useCallback(async (pairId: string) => {
    const sync = globalThis.atiraDesktop?.deviceSync;
    if (!sync) throw new Error('Device pairing needs the updated Windows desktop build.');
    await syncDesktopActivity();
    return sync.exportFile(pairId);
  }, [syncDesktopActivity]);

  const removePairedDevice = useCallback(async (pairId: string) => {
    const sync = globalThis.atiraDesktop?.deviceSync;
    if (!sync || !repository.removePairedDevice) throw new Error('Device pairing needs the updated Windows desktop build.');
    const peer = (await sync.status()).peers.find((item) => item.id === pairId);
    if (!peer) throw new Error('Paired device was not found.');
    // Block imports before revoking the capability: a failed settings write
    // cannot resurrect history and the operation can safely be retried.
    await repository.removePairedDevice(peer.remoteDeviceId);
    await clearDesktopDerivedDays(repository, new Set((await repository.listDays()).map((day) => day.id)));
    await reconstructStoredDesktopDays(repository);
    await refresh();
    await sync.revoke(pairId);
  }, [refresh, repository]);

  const exportFullDataJson = useCallback(async () => {
    const [storedDays, storedDevices, storedObservations, storedSegments, storedRules, storedPlaceLabels, storedFeedback, storedFocus] = await Promise.all([
      repository.listDays(),
      repository.listDevices(),
      repository.listObservations(),
      repository.listLocationSegments(),
      repository.listDigitalActivityRules(),
      repository.listPlaceLabels ? repository.listPlaceLabels() : Promise.resolve({}),
      repository.listDiscoveryFeedback ? repository.listDiscoveryFeedback() : Promise.resolve({}),
      repository.getIosFocusConfig ? repository.getIosFocusConfig() : Promise.resolve(null),
    ]);
    const payload: AtiraFullDataPayload = {
      days: storedDays,
      devices: storedDevices,
      observations: storedObservations,
      locationSegments: storedSegments,
      placeLabels: storedPlaceLabels,
      activityRules: storedRules,
      discoveryFeedback: storedFeedback,
      iosFocusConfig: storedFocus,
    };
    return buildGdprExportEnvelope(payload);
  }, [repository]);

  const createEncryptedBackup = useCallback(async (passphrase: string) => {
    const envelope = await exportFullDataJson();
    return encryptAtiraBackup(envelope.data, passphrase);
  }, [exportFullDataJson]);

  const restoreEncryptedBackup = useCallback(async (rawArchive: string, passphrase: string) => {
    if (!repository.restoreFullBackup) throw new Error('Backup restore is not available in this runtime.');
    const decrypted = await decryptAtiraBackup(rawArchive, passphrase);
    await repository.restoreFullBackup(decrypted.data);
    await reconstructStoredLocationDays(repository);
    await reconstructStoredDesktopDays(repository);
    await refresh();
    return decrypted.summary;
  }, [refresh, repository]);

  const eraseAllLocalData = useCallback(async () => {
    if (desktopControl.available) {
      try {
        await deleteDesktopCollectorHistory('all');
      } catch {
        // Proceed with local repository erasure even if companion is stopped
      }
    }
    if (repository.eraseAllLocalData) {
      await repository.eraseAllLocalData();
    } else {
      await repository.deleteObservations({});
    }
    await refresh();
  }, [desktopControl.available, refresh, repository]);

  return {
    days,
    collectorStatuses,
    collectorHealth,
    diagnostics,
    loading,
    error,
    actionError,
    locationSegments,
    knownPlaceClustering,
    observations,
    devices,
    digitalActivityRules,
    patternRecords,
    placeLabels,
    discoveryFeedback,
    iosFocusConfig,
    setPatternFeedback,
    setExplanationFeedback,
    setPlaceLabel,
    setDiscoveryFeedback,
    saveIosFocusConfig,
    importPairedDevice,
    exportPairedDevice,
    removePairedDevice,
    desktopControl,
    desktopRecording,
    browserIntegration,
    retry: initialize,
    refresh,
    updateEvent,
    captureLocation,
    enableBackgroundLocation,
    syncDesktopActivity,
    connectHuaweiHealth,
    disconnectHuaweiHealth,
    updateDeviceLabel,
    updateDeviceRole,
    upsertDigitalActivityRule,
    deleteDigitalActivityRule,
    setDesktopPaused,
    setDesktopAutoLaunch,
    deleteDesktopHistory,
    requestBrowserPairingCode,
    disconnectBrowserIntegration,
    exportFullDataJson,
    createEncryptedBackup,
    restoreEncryptedBackup,
    eraseAllLocalData,
  };
}

async function reconstructStoredLocationDays(repository: TimelineRepository) {
  const observations = await repository.listObservations({ source: 'location' });
  const byDay = new Map<string, typeof observations>();
  for (const observation of observations) {
    const dayId = observation.startedAt.slice(0, 10);
    const dayObservations = byDay.get(dayId) ?? [];
    dayObservations.push(observation);
    byDay.set(dayId, dayObservations);
  }
  const results: LocationReconstructionResult[] = [];
  for (const [dayId, dayObservations] of byDay) {
    const result = reconstructLocationDay(dayId, dayObservations);
    await repository.replaceLocationSegments(dayId, result.segments);
    results.push(result);
  }
  return results;
}

async function reconstructStoredDesktopDays(repository: TimelineRepository) {
  const [observations, devices, existingDays, rules] = await Promise.all([
    repository.listObservations({ source: 'desktop' }),
    repository.listDevices(),
    repository.listDays(),
    repository.listDigitalActivityRules(),
  ]);
  const existingById = new Map(existingDays.map((day) => [day.id, day]));
  const writeGuard = { requiredDesktopObservationIds: observations.map((item) => item.id) };
  const resultsByDay = new Map<string, ReturnType<typeof reconstructDesktopActivity>>();
  const observedDesktopDayIds = new Set(observations.map((observation) => observation.startedAt.slice(0, 10)));
  for (const result of reconstructDesktopActivity(observations, devices, rules)) {
    observedDesktopDayIds.add(result.dayId);
    const dayResults = resultsByDay.get(result.dayId) ?? [];
    dayResults.push(result);
    resultsByDay.set(result.dayId, dayResults);
  }
  const changedDays: DayRecord[] = [];
  for (const dayId of observedDesktopDayIds) {
    const existing = existingById.get(dayId);
    const results = resultsByDay.get(dayId) ?? [];
    if (results.length === 0) {
      if (existing) {
        const cleared = withoutDesktopDerivedData(existing);
        if (JSON.stringify(cleared) !== JSON.stringify(existing)) changedDays.push(cleared);
      }
      continue;
    }
    const desktopRecord = desktopDayResultsToRecord(results, existing);
    const nonDesktopEvents = (existing?.events ?? []).filter((event) => !event.evidence.some((item) => item.source === 'desktop'));
    const record = existing && nonDesktopEvents.length > 0
      ? {
          ...existing,
          coverage: desktopRecord.coverage,
          understood: desktopRecord.understood,
          work: desktopRecord.work,
          learning: desktopRecord.learning,
          desktopUsages: desktopRecord.desktopUsages,
          events: [...nonDesktopEvents, ...desktopRecord.events].sort((a, b) => a.start.localeCompare(b.start)),
        }
      : desktopRecord;
    if (existing && JSON.stringify(existing) === JSON.stringify(record)) continue;
    changedDays.push(record);
  }
  if (changedDays.length === 0) return;
  if (repository.upsertDays) await repository.upsertDays(changedDays, writeGuard);
  else for (const record of changedDays) await repository.upsertDay(record, writeGuard);
}

async function persistDesktopHealth(repository: TimelineRepository, status: CollectorStatus) {
  const previous = (await repository.listCollectorStatuses()).find((s) => s.source === 'desktop');
  await repository.upsertCollectorStatus(retainDesktopImportHistory(status, previous));
}

async function persistPassiveConnectorStatus(repository: TimelineRepository, status: CollectorStatus) {
  const previous = (await repository.listCollectorStatuses()).find((s) => s.source === status.source);
  if (
    previous &&
    status.state !== 'available_limited' &&
    status.state !== 'available_full' &&
    previous.state === status.state &&
    previous.detail === status.detail &&
    previous.operationalState === status.operationalState &&
    previous.expectedHeartbeatSeconds === status.expectedHeartbeatSeconds &&
    previous.backfillState === status.backfillState &&
    previous.lastObservedAt === status.lastObservedAt &&
    previous.lastSyncedAt === status.lastSyncedAt
  ) {
    return;
  }
  await repository.upsertCollectorStatus(status);
}

async function clearDesktopDerivedDays(repository: TimelineRepository, dayIds: Set<string>) {
  if (dayIds.size === 0) return;
  const days = await repository.listDays();
  const cleared = days
    .filter((item) => dayIds.has(item.id))
    .map((day) => ({ existing: day, next: withoutDesktopDerivedData(day) }))
    .filter(({ existing, next }) => JSON.stringify(existing) !== JSON.stringify(next))
    .map(({ next }) => next);
  if (cleared.length === 0) return;
  if (repository.upsertDays) await repository.upsertDays(cleared);
  else for (const day of cleared) await repository.upsertDay(day);
}
