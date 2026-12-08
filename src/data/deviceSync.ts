import type { IosFocusConfig } from '../focus/iosFocusModel';
import { CollectorRecord, DeviceRecord, LocationSegmentRecord, RawObservation } from './contracts';

export interface DesktopDeviceSnapshot {
  version: 1;
  device: DeviceRecord;
  collector: CollectorRecord;
  observations: RawObservation[];
}

export interface MultiSourceDeviceSnapshot {
  version: 2;
  device: DeviceRecord;
  collectors: CollectorRecord[];
  observations: RawObservation[];
  locationSegments?: LocationSegmentRecord[];
  placeLabels?: Record<string, string>;
  iosFocusConfig?: IosFocusConfig;
}

export type PairedDeviceSnapshot = DesktopDeviceSnapshot | MultiSourceDeviceSnapshot;
export interface PairedDeviceImport { pairId: string; sequence: number; snapshot: PairedDeviceSnapshot }
export interface DeviceSyncCursor { sequence: number; deviceId: string }

interface SyncState {
  observations: RawObservation[];
  devices: DeviceRecord[];
  collectors: CollectorRecord[];
  locationSegments?: LocationSegmentRecord[];
  placeLabels?: Record<string, string>;
  iosFocusConfig?: IosFocusConfig;
  patternRecords?: { observationIds: string[] }[];
  deviceSyncCursors?: Record<string, DeviceSyncCursor>;
  deviceSyncSuppressedIds?: string[];
  deviceSyncDeletedObservationIds?: string[];
}

/**
 * Called inside the repository mutation queue. Supports both Protocol v1
 * (Windows desktop-only) and Protocol v2 (Multi-Source: iPhone/Android/macOS/Windows
 * carrying Digital, Health, Location stays/journeys, Place labels, and Focus configs).
 *
 * A full authoritative snapshot supports sender-side deletion without treating a
 * failed/partial transfer as a tombstone.
 */
export function mergePairedDeviceSnapshot<T extends SyncState>(
  state: T,
  incoming: PairedDeviceImport,
): {
  state: T & Partial<Pick<SyncState, 'locationSegments' | 'placeLabels' | 'iosFocusConfig'>>;
  imported: number;
  deleted: number;
  replay: boolean;
} {
  const { snapshot, pairId, sequence } = incoming;
  const deviceId = snapshot.device.id;
  if ((state.deviceSyncSuppressedIds ?? []).includes(deviceId)) throw new Error('This device was removed. Pairing again requires explicit consent.');
  const cursor = state.deviceSyncCursors?.[pairId];
  if (cursor && cursor.deviceId !== deviceId) throw new Error('A pairing cannot change its device identity.');
  if (!Number.isSafeInteger(sequence) || sequence <= 0 || (snapshot.version !== 1 && snapshot.version !== 2) || !Array.isArray(snapshot.observations)) {
    throw new Error('Invalid device import.');
  }
  if (cursor && sequence <= cursor.sequence) return { state, imported: 0, deleted: 0, replay: true };

  const incomingCollectors = snapshot.version === 1 ? [snapshot.collector] : snapshot.collectors;
  const collectorById = new Map(incomingCollectors.map((c) => [c.id, c]));
  const ids = new Set(snapshot.observations.map((item) => item.id));
  if (ids.size !== snapshot.observations.length) throw new Error('Mixed-origin snapshot.');

  if (snapshot.version === 1) {
    if (snapshot.observations.some((item) => item.deviceId !== deviceId || item.source !== 'desktop' || item.collectorId !== snapshot.collector.id)) {
      throw new Error('Mixed-origin snapshot.');
    }
  } else {
    if (incomingCollectors.some((c) => c.deviceId !== deviceId)) throw new Error('Mixed-origin snapshot.');
    if (snapshot.observations.some((item) => {
      const col = item.collectorId ? collectorById.get(item.collectorId) : undefined;
      return item.deviceId !== deviceId || !col || col.source !== item.source;
    })) {
      throw new Error('Mixed-origin snapshot.');
    }
  }

  if (state.observations.some((item) => ids.has(item.id) && item.deviceId !== deviceId)) throw new Error('An observation identity belongs to another device.');
  if (state.collectors.some((item) => collectorById.has(item.id) && item.deviceId !== deviceId)) throw new Error('A collector identity belongs to another device.');
  if (existingLocalIdentity(state, deviceId, cursor)) throw new Error('Cannot overwrite a locally registered device with paired history.');

  const deletedIds = new Set(state.deviceSyncDeletedObservationIds ?? []);
  const importedObservations = snapshot.observations.filter((item) => !deletedIds.has(item.id));
  const managedSources = snapshot.version === 1
    ? new Set<RawObservation['source']>(['desktop'])
    : new Set<RawObservation['source']>(incomingCollectors.map((c) => c.source));

  const previous = state.observations.filter((item) => item.deviceId === deviceId && managedSources.has(item.source));
  const previousById = new Map(previous.map((item) => [item.id, item]));
  for (const item of importedObservations) {
    const old = previousById.get(item.id);
    if (old && canonical(old) !== canonical(item)) throw new Error('Synchronized raw observations are immutable.');
  }

  const retained = state.observations.filter((item) => item.deviceId !== deviceId || !managedSources.has(item.source));
  const observations = [...retained, ...importedObservations];
  const retainedIds = new Set(observations.map((item) => item.id));
  const existing = state.devices.find((item) => item.id === deviceId);

  const incomingCollectorIds = new Set(incomingCollectors.map((c) => c.id));
  const mergedCollectors = [...state.collectors.filter((item) => !incomingCollectorIds.has(item.id)), ...incomingCollectors];

  // Protocol v2 multi-source extensions (Location segments, Place labels, Focus config)
  let nextLocationSegments = state.locationSegments;
  let nextPlaceLabels = state.placeLabels;
  let nextIosFocusConfig = state.iosFocusConfig;

  if (snapshot.version === 2) {
    if (snapshot.locationSegments && snapshot.locationSegments.length > 0) {
      const incomingSegIds = new Set(snapshot.locationSegments.map((s) => s.id));
      nextLocationSegments = [
        ...(state.locationSegments ?? []).filter((s) => !incomingSegIds.has(s.id)),
        ...snapshot.locationSegments,
      ].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
    }
    if (snapshot.placeLabels) {
      // Preserve explicit local place labels while filling in newly synced labels
      nextPlaceLabels = { ...snapshot.placeLabels, ...(state.placeLabels ?? {}) };
    }
    if (snapshot.iosFocusConfig) {
      const localUpdated = Date.parse(state.iosFocusConfig?.updatedAt ?? '');
      const remoteUpdated = Date.parse(snapshot.iosFocusConfig.updatedAt);
      if (!state.iosFocusConfig || !Number.isFinite(localUpdated) || (Number.isFinite(remoteUpdated) && remoteUpdated > localUpdated)) {
        nextIosFocusConfig = snapshot.iosFocusConfig;
      }
    }
  }

  const next = {
    ...state,
    observations,
    devices: [...state.devices.filter((item) => item.id !== deviceId), { ...snapshot.device, ...(existing?.role ? { role: existing.role } : {}) }],
    collectors: mergedCollectors,
    ...(nextLocationSegments !== undefined ? { locationSegments: nextLocationSegments } : {}),
    ...(nextPlaceLabels !== undefined ? { placeLabels: nextPlaceLabels } : {}),
    ...(nextIosFocusConfig !== undefined ? { iosFocusConfig: nextIosFocusConfig } : {}),
    patternRecords: (state.patternRecords ?? []).filter((item) => item.observationIds.every((id) => retainedIds.has(id))),
    deviceSyncCursors: { ...state.deviceSyncCursors, [pairId]: { deviceId, sequence } },
  } as T & Partial<Pick<SyncState, 'locationSegments' | 'placeLabels' | 'iosFocusConfig'>>;

  const previousIds = new Set(previous.map((item) => item.id));
  const incomingIds = new Set(importedObservations.map((item) => item.id));
  return {
    state: next,
    imported: importedObservations.filter((item) => !previousIds.has(item.id)).length,
    deleted: previous.filter((item) => !incomingIds.has(item.id)).length,
    replay: false,
  };
}

function existingLocalIdentity(state: SyncState, id: string, cursor: DeviceSyncCursor | undefined) {
  return !cursor && state.devices.some((item) => item.id === id) && !Object.values(state.deviceSyncCursors ?? {}).some((item) => item.deviceId === id);
}

function canonical(value: unknown): string {
  if (value && typeof value === 'object' && !Array.isArray(value)) return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`;
  return JSON.stringify(value);
}
