import { CollectorRecord, DeviceRecord, RawObservation } from './contracts';

export interface DesktopDeviceSnapshot { version: 1; device: DeviceRecord; collector: CollectorRecord; observations: RawObservation[] }
export interface PairedDeviceImport { pairId: string; sequence: number; snapshot: DesktopDeviceSnapshot }
export interface DeviceSyncCursor { sequence: number; deviceId: string }
interface SyncState {
  observations: RawObservation[]; devices: DeviceRecord[]; collectors: CollectorRecord[];
  patternRecords?: { observationIds: string[] }[];
  deviceSyncCursors?: Record<string, DeviceSyncCursor>;
  deviceSyncSuppressedIds?: string[];
  deviceSyncDeletedObservationIds?: string[];
}

/** Called inside the repository mutation queue. A full authoritative snapshot
 * supports deletion without treating a failed/partial transfer as a tombstone.
 * The Electron bridge has authenticated and source-validated it first. */
export function mergePairedDeviceSnapshot<T extends SyncState>(state: T, incoming: PairedDeviceImport) {
  const { snapshot, pairId, sequence } = incoming;
  const deviceId = snapshot.device.id;
  if ((state.deviceSyncSuppressedIds ?? []).includes(deviceId)) throw new Error('This device was removed. Pairing again requires explicit consent.');
  const cursor = state.deviceSyncCursors?.[pairId];
  if (cursor && cursor.deviceId !== deviceId) throw new Error('A pairing cannot change its device identity.');
  if (!Number.isSafeInteger(sequence) || sequence <= 0 || snapshot.version !== 1 || !Array.isArray(snapshot.observations)) throw new Error('Invalid device import.');
  if (cursor && sequence <= cursor.sequence) return { state, imported: 0, deleted: 0, replay: true };
  const ids = new Set(snapshot.observations.map((item) => item.id));
  if (ids.size !== snapshot.observations.length || snapshot.observations.some((item) => item.deviceId !== deviceId || item.source !== 'desktop' || item.collectorId !== snapshot.collector.id)) throw new Error('Mixed-origin snapshot.');
  if (state.observations.some((item) => ids.has(item.id) && item.deviceId !== deviceId)) throw new Error('An observation identity belongs to another device.');
  if (state.collectors.some((item) => item.id === snapshot.collector.id && item.deviceId !== deviceId)) throw new Error('A collector identity belongs to another device.');
  if (existingLocalIdentity(state, deviceId, cursor)) throw new Error('Cannot overwrite a locally registered device with paired history.');
  const deletedIds = new Set(state.deviceSyncDeletedObservationIds ?? []);
  const importedObservations = snapshot.observations.filter((item) => !deletedIds.has(item.id));
  const previous = state.observations.filter((item) => item.deviceId === deviceId && item.source === 'desktop');
  const previousById = new Map(previous.map((item) => [item.id, item]));
  for (const item of importedObservations) {
    const old = previousById.get(item.id);
    if (old && canonical(old) !== canonical(item)) throw new Error('Synchronized raw observations are immutable.');
  }
  const retained = state.observations.filter((item) => item.deviceId !== deviceId || item.source !== 'desktop');
  const observations = [...retained, ...importedObservations];
  const retainedIds = new Set(observations.map((item) => item.id));
  const existing = state.devices.find((item) => item.id === deviceId);
  const next = { ...state, observations,
    devices: [...state.devices.filter((item) => item.id !== deviceId), { ...snapshot.device, ...(existing?.role ? { role: existing.role } : {}) }],
    collectors: [...state.collectors.filter((item) => item.id !== snapshot.collector.id), snapshot.collector],
    patternRecords: (state.patternRecords ?? []).filter((item) => item.observationIds.every((id) => retainedIds.has(id))),
    deviceSyncCursors: { ...state.deviceSyncCursors, [pairId]: { deviceId, sequence } },
  } as T;
  const previousIds = new Set(previous.map((item) => item.id));
  const incomingIds = new Set(importedObservations.map((item) => item.id));
  return { state: next, imported: importedObservations.filter((item) => !previousIds.has(item.id)).length, deleted: previous.filter((item) => !incomingIds.has(item.id)).length, replay: false };
}
function existingLocalIdentity(state: SyncState, id: string, cursor: DeviceSyncCursor | undefined) {
  return !cursor && state.devices.some((item) => item.id === id) && !Object.values(state.deviceSyncCursors ?? {}).some((item) => item.deviceId === id);
}
function canonical(value: unknown): string {
  if (value && typeof value === 'object' && !Array.isArray(value)) return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`;
  return JSON.stringify(value);
}
