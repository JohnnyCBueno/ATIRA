import { DayRecord, DigitalActivityRule, TimelineEvent } from '../domain/types';
import { PatternRecord, reconcileBehaviorPatterns, withPatternFeedback, withExplanationFeedback } from '../analytics/behaviorPatterns';
import type { ExplanationKind } from '../ontology/behaviorExplanationEngine';
import type { IosFocusConfig } from '../focus/iosFocusModel';
import { DeviceSyncCursor, mergePairedDeviceSnapshot, PairedDeviceImport } from './deviceSync';
import {
  CollectorRecord,
  CollectorStatus,
  DATABASE_SCHEMA_VERSION,
  DeviceRecord,
  DiscoveryFeedbackEntry,
  EventCorrection,
  initialCollectorStatuses,
  LocationSegmentRecord,
  ObservationQuery,
  RawObservation,
  RepositoryDiagnostics,
  TimelineRepository,
} from './contracts';

const STORAGE_KEY = 'atira.prototype.repository.v1';

interface WebState {
  schemaVersion: number;
  days: DayRecord[];
  observations: RawObservation[];
  corrections: EventCorrection[];
  collectorStatuses: CollectorStatus[];
  locationSegments: LocationSegmentRecord[];
  devices: DeviceRecord[];
  collectors: CollectorRecord[];
  activityRules: DigitalActivityRule[];
  patternRecords: PatternRecord[];
  deviceSyncCursors?: Record<string, DeviceSyncCursor>;
  deviceSyncSuppressedIds?: string[];
  deviceSyncDeletedObservationIds?: string[];
  placeLabels?: Record<string, string>;
  discoveryFeedback?: Record<string, DiscoveryFeedbackEntry>;
  iosFocusConfig?: IosFocusConfig;
}

let memoryState: WebState | null = null;

const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

async function readBrowserState(): Promise<WebState | null> {
  const database = await browserDatabase();
  if (database) {
    const state = await databaseState(database);
    if (state) return state;
  }
  if (typeof localStorage === 'undefined') return memoryState;
  const stored = localStorage.getItem(STORAGE_KEY);
  if (!stored) return null;
  // Preserve malformed legacy data for recovery rather than deleting it.
  const state = JSON.parse(stored) as WebState;
  if (database) {
    await databaseState(database, state);
    localStorage.removeItem(STORAGE_KEY);
  }
  return state;
}

let browserDatabasePromise: Promise<IDBDatabase> | undefined;
function browserDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  browserDatabasePromise ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('atira.local.repository', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('state');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { browserDatabasePromise = undefined; reject(request.error); };
    request.onblocked = () => { browserDatabasePromise = undefined; reject(new Error('Close other ATIRA preview tabs and try again.')); };
  });
  return browserDatabasePromise;
}

function databaseState(database: IDBDatabase, state?: WebState): Promise<WebState | null> {
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('state', state ? 'readwrite' : 'readonly');
    const request = state ? transaction.objectStore('state').put(state, 'repository') : transaction.objectStore('state').get('repository');
    transaction.oncomplete = () => resolve(state ?? request.result ?? null);
    transaction.onabort = () => reject(transaction.error ?? new Error('ATIRA could not save its browser data.'));
    transaction.onerror = () => reject(transaction.error);
  });
}

async function readState(): Promise<WebState | null> {
  if (globalThis.atiraDesktop) return globalThis.atiraDesktop.repository.read() as Promise<WebState | null>;
  return readBrowserState();
}

async function writeState(state: WebState) {
  memoryState = clone(state);
  if (globalThis.atiraDesktop) {
    await globalThis.atiraDesktop.repository.write(state);
    return;
  }
  const database = await browserDatabase();
  if (database) await databaseState(database, state);
  else if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
}

class WebTimelineRepository implements TimelineRepository {
  async mergePairedDeviceSnapshot(incoming: PairedDeviceImport, options?: { restoreRemovedDevice: boolean }) {
    if (!globalThis.atiraDesktop?.deviceSync) throw new Error('Paired imports require the updated installed Windows app.');
    const state = await readState();
    if (!state) throw new Error('Repository has not been initialized.');
    if (options?.restoreRemovedDevice === true) state.deviceSyncSuppressedIds = (state.deviceSyncSuppressedIds ?? []).filter((id) => id !== incoming.snapshot.device.id);
    const result = mergePairedDeviceSnapshot(state, incoming);
    if (!result.replay) await writeState(result.state);
    return { imported: result.imported, deleted: result.deleted, replay: result.replay };
  }

  async removePairedDevice(deviceId: string) {
    const state = await readState(); if (!state) throw new Error('Repository has not been initialized.');
    if (!Object.values(state.deviceSyncCursors ?? {}).some((item) => item.deviceId === deviceId)) return;
    state.deviceSyncSuppressedIds = [...new Set([...(state.deviceSyncSuppressedIds ?? []), deviceId])];
    state.observations = state.observations.filter((item) => item.deviceId !== deviceId);
    state.devices = state.devices.filter((item) => item.id !== deviceId);
    state.collectors = state.collectors.filter((item) => item.deviceId !== deviceId);
    state.activityRules = state.activityRules.filter((item) => item.deviceId !== deviceId);
    const ids = new Set(state.observations.map((item) => item.id));
    state.patternRecords = state.patternRecords.filter((item) => item.observationIds.every((id) => ids.has(id)));
    await writeState(state);
  }
  async initialize(seedDays: DayRecord[]) {
    const encryptedExisting = await readState();
    const legacyBrowserState = globalThis.atiraDesktop && !encryptedExisting ? await readBrowserState() : null;
    const existing = encryptedExisting ?? legacyBrowserState;
    if (existing?.schemaVersion === DATABASE_SCHEMA_VERSION) {
      if (legacyBrowserState) {
        await writeState(existing);
        if (typeof localStorage !== 'undefined') localStorage.removeItem(STORAGE_KEY);
      }
      return;
    }
    if (existing && existing.schemaVersion < DATABASE_SCHEMA_VERSION) {
      const migratedObservations = existing.observations.map((observation) => ({
        ...observation,
        deviceId: observation.deviceId ?? `legacy-${observation.source}-device`,
        collectorId: observation.collectorId ?? `legacy-${observation.source}-collector`,
      }));
      const observedDayIds = new Set(migratedObservations.map((observation) => observation.startedAt.slice(0, 10)));
      const migratedDays = existing.days.map(migrateDayUsage).map(sanitizeLegacyDemoDay).filter((day) => observedDayIds.has(day.id) || Boolean(day.desktopUsages?.length));
      await writeState({
        ...existing,
        schemaVersion: DATABASE_SCHEMA_VERSION,
        days: migratedDays,
        observations: migratedObservations,
        locationSegments: existing.locationSegments ?? [],
        devices: existing.devices ?? legacyDevices(migratedObservations),
        collectors: existing.collectors ?? legacyCollectors(migratedObservations),
        activityRules: existing.activityRules ?? [],
        patternRecords: existing.patternRecords ?? [],
        placeLabels: existing.placeLabels ?? {},
        discoveryFeedback: existing.discoveryFeedback ?? {},
      });
      if (legacyBrowserState && typeof localStorage !== 'undefined') localStorage.removeItem(STORAGE_KEY);
      return;
    }
    if (existing && existing.schemaVersion > DATABASE_SCHEMA_VERSION) {
      throw new Error('This ATIRA data store was created by a newer application version.');
    }
    await writeState({
      schemaVersion: DATABASE_SCHEMA_VERSION,
      days: clone(seedDays),
      observations: [],
      corrections: [],
      collectorStatuses: clone(initialCollectorStatuses),
      locationSegments: [],
      devices: [],
      collectors: [],
      activityRules: [],
      patternRecords: [],
      placeLabels: {},
      discoveryFeedback: {},
    });
  }

  async listDays() {
    return clone((await readState())?.days ?? []);
  }

  async upsertDay(day: DayRecord, options?: { requiredDesktopObservationIds: string[] }) {
    await this.upsertDays([day], options);
  }

  async upsertDays(days: DayRecord[], options?: { requiredDesktopObservationIds: string[] }) {
    if (days.length === 0) return;
    const state = await readState();
    if (!state) throw new Error('Repository has not been initialized.');
    if (options) {
      const retained = new Set(state.observations.filter((item) => item.source === 'desktop').map((item) => item.id));
      if (options.requiredDesktopObservationIds.some((id) => !retained.has(id))) return;
    }
    let changed = false;
    for (const day of days) {
      const index = state.days.findIndex((item) => item.id === day.id);
      if (index >= 0) {
        if (JSON.stringify(state.days[index]) === JSON.stringify(day)) continue;
        state.days[index] = clone(day);
        changed = true;
      } else {
        state.days.push(clone(day));
        changed = true;
      }
    }
    if (!changed) return;
    state.days.sort((a, b) => a.id.localeCompare(b.id));
    await writeState(state);
  }

  async saveEvent(dayId: string, event: TimelineEvent, correction: EventCorrection) {
    const state = await readState();
    if (!state) throw new Error('Repository has not been initialized.');
    state.days = state.days.map((day) => day.id === dayId
      ? { ...day, events: day.events.map((current) => current.id === event.id ? clone(event) : current) }
      : day);
    state.corrections.push(clone(correction));
    await writeState(state);
  }

  async appendObservations(observations: RawObservation[]) {
    if (observations.length === 0) return;
    const state = await readState();
    if (!state) throw new Error('Repository has not been initialized.');
    const incomingById = new Map(observations.map((item) => [item.id, item]));
    let changed = false;
    state.observations = state.observations.map((item) => {
      const incoming = incomingById.get(item.id);
      if (!incoming) return item;
      if (item.deviceId && incoming.deviceId && item.deviceId !== incoming.deviceId && !item.deviceId.startsWith('legacy-')) throw new Error('An observation identity belongs to another device.');
      incomingById.delete(item.id);
      const nextDeviceId = incoming.deviceId ?? item.deviceId;
      const nextCollectorId = incoming.collectorId ?? item.collectorId;
      if (nextDeviceId === item.deviceId && nextCollectorId === item.collectorId) return item;
      changed = true;
      return clone({
        ...item,
        deviceId: nextDeviceId,
        collectorId: nextCollectorId,
      });
    });
    if (incomingById.size > 0) {
      state.observations.push(...clone([...incomingById.values()]));
      changed = true;
    }
    const referencedDeviceIds = new Set(state.observations.map((item) => item.deviceId).filter((id): id is string => id != null));
    const referencedCollectorIds = new Set(state.observations.map((item) => item.collectorId).filter((id): id is string => id != null));
    const nextDevices = state.devices.filter((device) => !device.id.startsWith('legacy-') || referencedDeviceIds.has(device.id));
    const nextCollectors = state.collectors.filter((collector) => collector.provider !== 'legacy_import' || referencedCollectorIds.has(collector.id));
    if (nextDevices.length !== state.devices.length || nextCollectors.length !== state.collectors.length) {
      state.devices = nextDevices;
      state.collectors = nextCollectors;
      changed = true;
    }
    if (!changed) return;
    await writeState(state);
  }

  async listObservations(query: ObservationQuery = {}) {
    const observations = (await readState())?.observations ?? [];
    return clone(observations.filter((item) => {
      if (query.source && item.source !== query.source) return false;
      if (query.deviceId && item.deviceId !== query.deviceId) return false;
      if (query.collectorId && item.collectorId !== query.collectorId) return false;
      if (query.from && item.startedAt < query.from) return false;
      if (query.to && item.startedAt > query.to) return false;
      return true;
    }).sort((a, b) => a.startedAt.localeCompare(b.startedAt)));
  }

  async deleteObservations(query: ObservationQuery = {}) {
    const state = await readState();
    if (!state) throw new Error('Repository has not been initialized.');
    const before = state.observations.length;
    const remoteIds = new Set(Object.values(state.deviceSyncCursors ?? {}).map((item) => item.deviceId));
    state.deviceSyncDeletedObservationIds = [...new Set([...(state.deviceSyncDeletedObservationIds ?? []), ...state.observations.filter((item) => item.deviceId && remoteIds.has(item.deviceId) && observationMatches(item, query)).map((item) => item.id)])];
    state.observations = state.observations.filter((item) => !observationMatches(item, query));
    const retainedIds = new Set(state.observations.map((item) => item.id));
    state.patternRecords = (state.patternRecords ?? []).filter((record) => record.observationIds.every((id) => retainedIds.has(id)));
    await writeState(state);
    return before - state.observations.length;
  }

  async listDevices() {
    return clone((await readState())?.devices ?? []);
  }

  async upsertDevice(device: DeviceRecord) {
    const state = await readState();
    if (!state) throw new Error('Repository has not been initialized.');
    const index = state.devices.findIndex((item) => item.id === device.id);
    if (index >= 0) {
      const next = clone({ ...state.devices[index], ...device, role: device.role ?? state.devices[index].role });
      if (JSON.stringify(state.devices[index]) === JSON.stringify(next)) return;
      state.devices[index] = next;
    } else {
      state.devices.push(clone(device));
    }
    await writeState(state);
  }

  async reconcileLegacyDesktopIdentity(device: DeviceRecord, collector: CollectorRecord) {
    const state = await readState();
    if (!state) throw new Error('Repository has not been initialized.');
    if (device.id.startsWith('legacy-') || device.deviceClass !== 'computer' || device.platform !== 'windows') return 0;
    // Only explicit legacy identities are aliases. Another real Windows
    // companion is a separate computer, even when its provider is identical.
    const legacyDeviceIds = new Set(state.devices
      .filter((item) => item.id !== device.id && item.deviceClass === 'computer' && item.platform === 'windows' && item.id.startsWith('legacy-desktop-'))
      .map((item) => item.id));
    legacyDeviceIds.add('legacy-desktop-device');
    let reconciled = 0;
    state.observations = state.observations.map((observation) => {
      if (observation.source !== 'desktop' || !observation.deviceId || !legacyDeviceIds.has(observation.deviceId)) return observation;
      reconciled += 1;
      return { ...observation, deviceId: device.id, collectorId: collector.id };
    });
    const currentRules = new Map(state.activityRules
      .filter((rule) => rule.deviceId === device.id)
      .map((rule) => [rule.applicationId, rule]));
    let rulesChanged = false;
    const movedRules = state.activityRules.flatMap((rule): DigitalActivityRule[] => {
      if (!legacyDeviceIds.has(rule.deviceId)) return [rule];
      rulesChanged = true;
      if (currentRules.has(rule.applicationId)) return [];
      const moved = { ...rule, id: `${device.id}:${rule.applicationId}`, deviceId: device.id, updatedAt: new Date().toISOString() };
      currentRules.set(rule.applicationId, moved);
      return [moved];
    });
    state.activityRules = movedRules;
    const referencedDevices = new Set(state.observations.map((item) => item.deviceId));
    const referencedCollectors = new Set(state.observations.map((item) => item.collectorId));
    const nextDevices = state.devices.filter((item) => !legacyDeviceIds.has(item.id) || referencedDevices.has(item.id));
    const nextCollectors = state.collectors.filter((item) => !legacyDeviceIds.has(item.deviceId) || referencedCollectors.has(item.id));
    const pruned = nextDevices.length !== state.devices.length || nextCollectors.length !== state.collectors.length;
    if (reconciled === 0 && !rulesChanged && !pruned) return 0;
    state.devices = nextDevices;
    state.collectors = nextCollectors;
    await writeState(state);
    return reconciled;
  }

  async listDigitalActivityRules() {
    return clone((await readState())?.activityRules ?? []);
  }

  async upsertDigitalActivityRule(rule: DigitalActivityRule) {
    const state = await readState();
    if (!state) throw new Error('Repository has not been initialized.');
    state.activityRules ??= [];
    const index = state.activityRules.findIndex((item) => item.id === rule.id);
    if (index >= 0) state.activityRules[index] = clone({ ...state.activityRules[index], ...rule });
    else state.activityRules.push(clone(rule));
    await writeState(state);
  }

  async deleteDigitalActivityRule(id: string) {
    const state = await readState();
    if (!state) throw new Error('Repository has not been initialized.');
    state.activityRules = (state.activityRules ?? []).filter((item) => item.id !== id);
    await writeState(state);
  }

  async listCollectors() {
    return clone((await readState())?.collectors ?? []);
  }

  async upsertCollector(collector: CollectorRecord) {
    const state = await readState();
    if (!state) throw new Error('Repository has not been initialized.');
    const index = state.collectors.findIndex((item) => item.id === collector.id);
    if (index >= 0) {
      const next = clone({ ...state.collectors[index], ...collector });
      if (JSON.stringify(state.collectors[index]) === JSON.stringify(next)) return;
      state.collectors[index] = next;
    } else {
      state.collectors.push(clone(collector));
    }
    await writeState(state);
  }

  async replaceLocationSegments(dayId: string, segments: LocationSegmentRecord[]) {
    const state = await readState();
    if (!state) throw new Error('Repository has not been initialized.');
    state.locationSegments = [
      ...(state.locationSegments ?? []).filter((item) => item.dayId !== dayId),
      ...clone(segments),
    ];
    await writeState(state);
  }

  async listLocationSegments(dayId?: string) {
    const segments = (await readState())?.locationSegments ?? [];
    return clone(segments.filter((item) => !dayId || item.dayId === dayId).sort((a, b) => a.startedAt.localeCompare(b.startedAt)));
  }

  async listCollectorStatuses() {
    return clone((await readState())?.collectorStatuses ?? []);
  }

  async upsertCollectorStatus(status: CollectorStatus) {
    const state = await readState();
    if (!state) throw new Error('Repository has not been initialized.');
    const index = state.collectorStatuses.findIndex((item) => item.source === status.source);
    if (index >= 0) {
      if (JSON.stringify(state.collectorStatuses[index]) === JSON.stringify(status)) return;
      state.collectorStatuses[index] = clone(status);
    } else {
      state.collectorStatuses.push(clone(status));
    }
    await writeState(state);
  }

  async getDiagnostics(): Promise<RepositoryDiagnostics> {
    const state = await readState();
    return {
      adapter: globalThis.atiraDesktop ? 'desktop-encrypted' : 'web-storage',
      schemaVersion: state?.schemaVersion ?? 0,
      dayCount: state?.days.length ?? 0,
      observationCount: state?.observations.length ?? 0,
      correctionCount: state?.corrections.length ?? 0,
      segmentCount: state?.locationSegments?.length ?? 0,
      deviceCount: state?.devices?.length ?? 0,
      collectorCount: state?.collectors?.length ?? 0,
      activityRuleCount: state?.activityRules?.length ?? 0,
    };
  }

  async listPatternRecords() { return clone((await readState())?.patternRecords ?? []); }

  async replacePatternRecords(records: PatternRecord[]) {
    const state = await readState();
    if (!state) throw new Error('Repository has not been initialized.');
    const next = clone(reconcileBehaviorPatterns(records, state.patternRecords ?? [], new Set(state.observations.map((item) => item.id))));
    if (JSON.stringify(state.patternRecords ?? []) === JSON.stringify(next)) return;
    state.patternRecords = next;
    await writeState(state);
  }

  async setPatternFeedback(id: string, answer: 'fits' | 'does_not_fit' | null) {
    const state = await readState();
    const record = state?.patternRecords?.find((item) => item.id === id);
    if (!state || !record) throw new Error('This pattern is no longer available.');
    if (!answer && record.dormant && !record.explanationAnalysis) state.patternRecords = state.patternRecords.filter((item) => item.id !== id);
    else {
      Object.assign(record, withPatternFeedback(record, answer));
      if (!answer) delete record.feedback;
    }
    await writeState(state);
  }

  async setExplanationFeedback(patternId: string, explanationId: ExplanationKind, answer: 'fits' | 'does_not_fit' | null) {
    const state = await readState();
    const record = state?.patternRecords?.find((item) => item.id === patternId);
    if (!state || !record) throw new Error('This pattern is no longer available.');
    Object.assign(record, withExplanationFeedback(record, explanationId, answer));
    await writeState(state);
  }

  async listPlaceLabels() {
    return clone((await readState())?.placeLabels ?? {});
  }

  async setPlaceLabel(placeId: string, label: string | null) {
    const state = await readState();
    if (!state) throw new Error('Repository has not been initialized.');
    state.placeLabels ??= {};
    const trimmed = label?.trim() ?? '';
    if (!trimmed) {
      if (!(placeId in state.placeLabels)) return;
      delete state.placeLabels[placeId];
    } else {
      if (state.placeLabels[placeId] === trimmed) return;
      state.placeLabels[placeId] = trimmed;
    }
    await writeState(state);
  }

  async listDiscoveryFeedback() {
    return clone((await readState())?.discoveryFeedback ?? {});
  }

  async setDiscoveryFeedback(discoveryId: string, answer: 'fits' | 'does_not_fit' | null) {
    const state = await readState();
    if (!state) throw new Error('Repository has not been initialized.');
    state.discoveryFeedback ??= {};
    if (!answer) {
      if (!(discoveryId in state.discoveryFeedback)) return;
      delete state.discoveryFeedback[discoveryId];
    } else {
      if (state.discoveryFeedback[discoveryId]?.answer === answer) return;
      state.discoveryFeedback[discoveryId] = { answer, createdAt: new Date().toISOString() };
    }
    await writeState(state);
  }

  async getIosFocusConfig(): Promise<IosFocusConfig | null> {
    const config = (await readState())?.iosFocusConfig;
    return config ? clone(config) : null;
  }

  async saveIosFocusConfig(config: IosFocusConfig) {
    const state = await readState();
    if (!state) throw new Error('Repository has not been initialized.');
    const next = clone(config);
    if (state.iosFocusConfig && JSON.stringify(state.iosFocusConfig) === JSON.stringify(next)) return;
    state.iosFocusConfig = next;
    await writeState(state);
  }

  async restoreFullBackup(payload: {
    days: DayRecord[];
    devices: DeviceRecord[];
    observations: RawObservation[];
    locationSegments: LocationSegmentRecord[];
    placeLabels: Record<string, string>;
    activityRules: DigitalActivityRule[];
    discoveryFeedback: Record<string, DiscoveryFeedbackEntry>;
    iosFocusConfig: IosFocusConfig | null;
  }) {
    const state = await readState();
    const next: WebState = {
      schemaVersion: DATABASE_SCHEMA_VERSION,
      days: clone(payload.days),
      observations: clone(payload.observations),
      corrections: state?.corrections ?? [],
      collectorStatuses: state?.collectorStatuses ?? clone(initialCollectorStatuses),
      locationSegments: clone(payload.locationSegments),
      devices: clone(payload.devices),
      collectors: state?.collectors ?? [],
      activityRules: clone(payload.activityRules),
      patternRecords: [],
      deviceSyncCursors: state?.deviceSyncCursors ?? {},
      deviceSyncSuppressedIds: state?.deviceSyncSuppressedIds ?? [],
      deviceSyncDeletedObservationIds: state?.deviceSyncDeletedObservationIds ?? [],
      placeLabels: clone(payload.placeLabels),
      discoveryFeedback: clone(payload.discoveryFeedback),
      ...(payload.iosFocusConfig ? { iosFocusConfig: clone(payload.iosFocusConfig) } : {}),
    };
    await writeState(next);
  }

  async eraseAllLocalData() {
    const empty: WebState = {
      schemaVersion: DATABASE_SCHEMA_VERSION,
      days: [],
      observations: [],
      corrections: [],
      collectorStatuses: clone(initialCollectorStatuses),
      locationSegments: [],
      devices: [],
      collectors: [],
      activityRules: [],
      patternRecords: [],
      deviceSyncCursors: {},
      deviceSyncSuppressedIds: [],
      deviceSyncDeletedObservationIds: [],
      placeLabels: {},
      discoveryFeedback: {},
    };
    await writeState(empty);
  }
}

function migrateDayUsage(day: DayRecord): DayRecord {
  const legacy = day as DayRecord & { desktopUsage?: DayRecord['desktopUsages'] extends (infer T)[] | undefined ? T : never };
  if (!legacy.desktopUsage || legacy.desktopUsages) return day;
  const { desktopUsage, ...rest } = legacy;
  return { ...rest, desktopUsages: [desktopUsage] };
}

function sanitizeLegacyDemoDay(day: DayRecord): DayRecord {
  if (!['2026-07-14', '2026-07-15', '2026-07-16', '2026-07-17', '2026-07-18', '2026-07-19', '2026-07-20'].includes(day.id)) return day;
  const desktopEvents = day.events.filter((event) => event.evidence.some((evidence) => evidence.source === 'desktop'));
  return {
    ...day,
    coverage: day.desktopUsages?.length ? day.coverage : 0,
    understood: day.desktopUsages?.length ? day.understood : '0m',
    work: day.desktopUsages?.length ? day.work : '0m',
    movement: '—',
    learning: day.desktopUsages?.length ? day.learning : '0m',
    distance: '—',
    routePath: '',
    inferredRoutePath: undefined,
    places: [],
    events: desktopEvents,
  };
}

function legacyDevices(observations: RawObservation[]): DeviceRecord[] {
  const sources = [...new Set(observations.map((item) => item.source))];
  return sources.map((source) => ({
    id: `legacy-${source}-device`,
    deviceClass: source === 'desktop' ? 'computer' : 'other',
    platform: source === 'desktop' ? 'windows' : 'unknown',
    label: source === 'desktop' ? 'Legacy Windows computer' : `Legacy ${source} source`,
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
  }));
}

function observationMatches(item: RawObservation, query: ObservationQuery) {
  if (query.source && item.source !== query.source) return false;
  if (query.deviceId && item.deviceId !== query.deviceId) return false;
  if (query.collectorId && item.collectorId !== query.collectorId) return false;
  if (query.from && item.startedAt < query.from) return false;
  if (query.to && item.startedAt > query.to) return false;
  return true;
}

function legacyCollectors(observations: RawObservation[]): CollectorRecord[] {
  const sources = [...new Set(observations.map((item) => item.source))];
  return sources.map((source) => ({
    id: `legacy-${source}-collector`,
    deviceId: `legacy-${source}-device`,
    source,
    provider: 'legacy_import',
    label: `Legacy ${source} collector`,
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
  }));
}

// Serialize the entire read-modify-write transaction, not just the final disk write.
// IPC reads return independent snapshots; without this, concurrent imports/settings
// silently overwrite each other's observations, devices or corrections.
let mutationQueue: Promise<unknown> = Promise.resolve();
const mutationMethods = new Set<PropertyKey>([
  'initialize', 'upsertDay', 'upsertDays', 'saveEvent', 'appendObservations', 'deleteObservations',
  'upsertDevice', 'reconcileLegacyDesktopIdentity', 'upsertDigitalActivityRule',
  'deleteDigitalActivityRule', 'upsertCollector', 'replaceLocationSegments', 'upsertCollectorStatus',
  'replacePatternRecords', 'setPatternFeedback', 'setExplanationFeedback',
  'setPlaceLabel', 'setDiscoveryFeedback', 'saveIosFocusConfig',
  'restoreFullBackup', 'eraseAllLocalData',
  'mergePairedDeviceSnapshot', 'removePairedDevice',
]);
const repository = new Proxy(new WebTimelineRepository(), {
  get(target, property, receiver) {
    const value = Reflect.get(target, property, receiver);
    if (typeof value !== 'function') return value;
    return (...args: unknown[]) => {
      if (!mutationMethods.has(property)) return mutationQueue.then(() => value.apply(target, args));
      const operation = mutationQueue.then(() => value.apply(target, args));
      // A failed operation must reject its caller without poisoning later work.
      mutationQueue = operation.catch(() => undefined);
      return operation;
    };
  },
});

export function getTimelineRepository(): TimelineRepository {
  return repository;
}
