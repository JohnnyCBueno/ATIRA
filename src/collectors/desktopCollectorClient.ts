import { CollectorRecord, CollectorStatus, DeviceRecord, RawObservation, TimelineRepository } from '../data/contracts';
import { Linking } from 'react-native';

const DESKTOP_COMPANION_URL = 'http://127.0.0.1:43123';
const REQUEST_TIMEOUT_MS = 1800;

interface DesktopCompanionHealth {
  running: boolean;
  platform: string;
  startedAt: string;
  samplingIntervalMs: number;
  completedObservationCount: number;
  samplerRunning?: boolean;
  currentSession: { state: string; application: string | null; lastSampleAt?: string } | null;
  storage?: { lastError?: string | null; damagedRecordCount?: number };
  device: DeviceRecord;
  collector: CollectorRecord;
  privacy: {
    windowTitles: boolean;
    screenshots: boolean;
    keystrokes: boolean;
    documentContents: boolean;
    urls: boolean;
  };
}

interface HuaweiHealthStatus {
  configured: boolean;
  connected: boolean;
  requestedScopes: string[];
  routeScopeRequested: boolean;
  tokenStorage: string;
  detail: string;
  connectionState?: 'setup_required' | 'authorization_required' | 'connected';
  lastSuccessfulSyncAt?: string | null;
  lastError?: string | null;
}

export interface BrowserIntegrationStatus {
  paired: boolean;
  pairedAt: string | null;
  lastObservedAt: string | null;
  available: boolean;
  connectedBrowserCount: number;
  browsers: { browser: string; pairedAt: string; lastObservedAt: string | null }[];
}

export async function inspectDesktopCollectionControl() {
  if (!globalThis.atiraDesktop) return { available: false, paused: false, running: false, launchAtLogin: false };
  try {
    const status = await globalThis.atiraDesktop.collector.status();
    return { available: true, ...status };
  } catch { return { available: false, paused: false, running: false, launchAtLogin: false }; }
}

export async function setDesktopLaunchAtLogin(enabled: boolean) {
  if (!globalThis.atiraDesktop) throw new Error('Windows startup controls are available in the installed Windows app.');
  return globalThis.atiraDesktop.collector.setLaunchAtLogin(enabled);
}

export async function setDesktopCollectionPaused(paused: boolean) {
  if (!globalThis.atiraDesktop) throw new Error('Collector pause controls are available in the installed Windows app.');
  return globalThis.atiraDesktop.collector.setPaused(paused);
}

export async function deleteDesktopCollectorHistory(range: '7d' | '30d' | 'all') {
  if (!globalThis.atiraDesktop) throw new Error('Collector deletion controls are available in the installed Windows app.');
  return globalThis.atiraDesktop.collector.delete(range);
}

export async function inspectBrowserIntegration(): Promise<BrowserIntegrationStatus> {
  try {
    const status = await fetchJson<Partial<Omit<BrowserIntegrationStatus, 'available'>> & Pick<BrowserIntegrationStatus, 'paired' | 'pairedAt' | 'lastObservedAt'>>('/integrations/browser/status');
    const browsers = status.browsers ?? (status.paired ? [{ browser: 'chrome', pairedAt: status.pairedAt ?? new Date(0).toISOString(), lastObservedAt: status.lastObservedAt }] : []);
    return { ...status, browsers, connectedBrowserCount: status.connectedBrowserCount ?? browsers.length, available: Boolean(globalThis.atiraDesktop) };
  } catch {
    return { paired: false, pairedAt: null, lastObservedAt: null, available: false, connectedBrowserCount: 0, browsers: [] };
  }
}

export async function createBrowserPairingCode() {
  if (!globalThis.atiraDesktop) throw new Error('Browser pairing is available in the installed Windows app.');
  return globalThis.atiraDesktop.collector.createBrowserPairingCode();
}

export async function unpairBrowserIntegration() {
  if (!globalThis.atiraDesktop) throw new Error('Browser pairing is available in the installed Windows app.');
  await globalThis.atiraDesktop.collector.unpairBrowser();
  return inspectBrowserIntegration();
}

export async function inspectDesktopCollector(): Promise<CollectorStatus> {
  try {
    const control = await inspectDesktopCollectionControl();
    if (control.available && control.paused) {
      return {
        source: 'desktop',
        state: 'missing_coverage',
        detail: 'Windows collection is paused by you. ATIRA will preserve this as a coverage gap rather than treating it as zero activity.',
        operationalState: 'paused',
        expectedHeartbeatSeconds: 120,
        backfillState: 'complete',
        updatedAt: new Date().toISOString(),
      };
    }
    const health = await fetchJson<DesktopCompanionHealth>('/health');
    const current = health.currentSession?.application ?? health.currentSession?.state ?? 'waiting for first sample';
    const sampledAt = health.currentSession?.lastSampleAt;
    const staleAfterMs = Math.max(30_000, health.samplingIntervalMs * 4);
    const sampleAge = Date.now() - Date.parse(sampledAt ?? '');
    const fresh = Number.isFinite(sampleAge) && sampleAge >= -5000 && sampleAge <= staleAfterMs;
    const recording = health.running && health.samplerRunning !== false && fresh && !health.storage?.lastError;
    return {
      source: 'desktop',
      state: 'available_limited',
      detail: health.storage?.lastError ? 'The collector could not save recent activity. Check available disk space and restart it.' : recording
        ? `${health.device.label} is sampling locally. Current state: ${current}. Window titles are ${health.privacy.windowTitles ? 'enabled' : 'off'}.`
        : 'The companion is reachable, but its sampler has not supplied a recent heartbeat. Saved history is still available.',
      operationalState: recording ? 'collecting' : 'unknown',
      expectedHeartbeatSeconds: Math.max(30, Math.ceil(health.samplingIntervalMs / 1_000) * 4),
      backfillState: 'complete',
      updatedAt: sampledAt ?? health.startedAt,
    };
  } catch {
    return {
      source: 'desktop',
      state: 'temporarily_unavailable',
      detail: 'Windows companion is not running. Start it with: npm run desktop:collector',
      operationalState: 'offline',
      expectedHeartbeatSeconds: 120,
      backfillState: 'complete',
      updatedAt: new Date().toISOString(),
    };
  }
}

export async function syncDesktopObservations(repository: TimelineRepository): Promise<CollectorStatus> {
  let payload: { device: unknown; collector: unknown; observations: unknown[]; nextCursor?: number | null; total?: number };
  // A peer's recent history must never advance this collector's watermark.
  const identity = await fetchJson<DesktopCompanionHealth>('/health');
  if (!isDeviceRecord(identity.device) || !isCollectorRecord(identity.collector) || identity.collector.deviceId !== identity.device.id) throw new Error('Desktop companion returned an invalid device identity.');
  const storedDesktopObservations = await repository.listObservations({ source: 'desktop', deviceId: identity.device.id });
  const latestCapturedAt = storedDesktopObservations.reduce<string | null>((latest, item) => !latest || item.capturedAt > latest ? item.capturedAt : latest, null);
  const afterCapturedAt = latestCapturedAt ? new Date(Date.parse(latestCapturedAt) - 5 * 60_000).toISOString() : null;
  const observationsFromCompanion: unknown[] = [];
  let cursor: number | null = 0;
  try {
    payload = await fetchJson<{ device: unknown; collector: unknown; observations: unknown[]; nextCursor?: number | null; total?: number }>(observationPagePath(cursor, afterCapturedAt));
    if (!isDeviceRecord(payload.device) || !isCollectorRecord(payload.collector) || payload.device.id !== identity.device.id || payload.collector.id !== identity.collector.id) throw new Error('Desktop identity changed during import.');
    observationsFromCompanion.push(...payload.observations);
    cursor = payload.nextCursor ?? null;
    let pageCount = 1;
    while (cursor != null) {
      if (pageCount >= 100) throw new Error('Desktop companion history exceeded the safe import page limit.');
      const page = await fetchJson<{ device: unknown; collector: unknown; observations: unknown[]; nextCursor?: number | null }>(observationPagePath(cursor, afterCapturedAt));
      if (!isDeviceRecord(page.device) || !isCollectorRecord(page.collector) || page.device.id !== identity.device.id || page.collector.id !== identity.collector.id) throw new Error('Desktop identity changed during pagination.');
      observationsFromCompanion.push(...page.observations);
      cursor = page.nextCursor ?? null;
      pageCount += 1;
    }
  } catch (cause) {
    throw new Error('Desktop companion is not reachable. Start it in PowerShell with: npm run desktop:collector', { cause });
  }
  if (!isDeviceRecord(payload.device) || !isCollectorRecord(payload.collector) || payload.collector.deviceId !== payload.device.id) {
    throw new Error('Desktop companion returned an invalid device identity.');
  }
  const incomingDevice = payload.device;
  const savedDevice = (await repository.listDevices()).find((item) => item.id === incomingDevice.id);
  const device = { ...incomingDevice, label: savedDevice?.label ?? incomingDevice.label, role: savedDevice?.role ?? incomingDevice.role };
  const collector = payload.collector;
  await repository.upsertDevice(device);
  await repository.upsertCollector(collector);
  await repository.reconcileLegacyDesktopIdentity(device, collector);
  const observations = observationsFromCompanion
    .filter(isDesktopObservation)
    .map((observation) => ({ ...observation, deviceId: device.id, collectorId: collector.id }));
  const before = await repository.getDiagnostics();
  await repository.appendObservations(observations);
  const after = await repository.getDiagnostics();
  const added = Math.max(0, after.observationCount - before.observationCount);
  const lastObservedAt = [...storedDesktopObservations, ...observations].reduce<string | undefined>((latest, item) => {
    const time = item.endedAt ?? item.startedAt;
    return !latest || time > latest ? time : latest;
  }, undefined);
  const liveStatus = await inspectDesktopCollector();
  const status: CollectorStatus = {
    ...liveStatus,
    source: 'desktop',
    state: 'available_full',
    detail: `${liveStatus.detail} Imported ${added} new session${added === 1 ? '' : 's'}.`,
    lastObservedAt,
    lastSyncedAt: new Date().toISOString(),
    backfillState: 'complete',
  };
  await repository.upsertCollectorStatus(status);
  return status;
}

function observationPagePath(cursor: number, after: string | null) {
  const search = new URLSearchParams({ cursor: String(cursor), limit: '1000' });
  if (after) search.set('after', after);
  return `/observations?${search.toString()}`;
}

export async function inspectHuaweiHealthConnector(): Promise<CollectorStatus> {
  try {
    const status = await fetchJson<HuaweiHealthStatus>('/integrations/huawei/status');
    return {
      source: 'health',
      state: status.connected ? 'available_limited' : 'permission_required',
      detail: `${status.detail}${status.routeScopeRequested ? ' Workout-route permission is included.' : ' Workout routes are not requested by default.'}`,
      operationalState: status.connected ? 'collecting' : 'unknown',
      expectedHeartbeatSeconds: 86_400,
      backfillState: 'supported',
      updatedAt: new Date().toISOString(),
    };
  } catch {
    return {
      source: 'health',
      state: 'temporarily_unavailable',
      detail: 'HUAWEI Health setup is available through the Windows companion when it is running.',
      operationalState: 'offline',
      expectedHeartbeatSeconds: 86_400,
      backfillState: 'supported',
      updatedAt: new Date().toISOString(),
    };
  }
}

export async function connectOrSyncHuaweiHealth(repository: TimelineRepository): Promise<CollectorStatus> {
  const status = await fetchJson<HuaweiHealthStatus>('/integrations/huawei/status');
  if (!status.connected) {
    const payload = await fetchJson<{ authorizationUrl: string }>('/integrations/huawei/connect');
    await Linking.openURL(payload.authorizationUrl);
    return {
      source: 'health',
      state: 'permission_required',
      detail: 'Complete HUAWEI ID authorization in the browser, then return to ATIRA. Health import will begin automatically.',
      operationalState: 'unknown',
      expectedHeartbeatSeconds: 86_400,
      backfillState: 'supported',
      updatedAt: new Date().toISOString(),
    };
  }
  return syncHuaweiHealthObservations(repository);
}

export async function syncHuaweiHealthObservations(repository: TimelineRepository): Promise<CollectorStatus> {
  const payload = await fetchJson<{ observations: unknown[] }>('/integrations/huawei/workouts?days=7');
  const observations = payload.observations.filter(isHealthObservation);
  const before = await repository.getDiagnostics();
  await repository.appendObservations(observations);
  const after = await repository.getDiagnostics();
  const added = Math.max(0, after.observationCount - before.observationCount);
  const status: CollectorStatus = {
    source: 'health',
    state: 'available_full',
    detail: `Imported ${added} new HUAWEI Health workout${added === 1 ? '' : 's'} from the last seven days. Sleep, heart-rate, and step sample queries are the next connector slice.`,
    lastObservedAt: observations.at(-1)?.endedAt ?? observations.at(-1)?.startedAt,
    lastSyncedAt: new Date().toISOString(),
    operationalState: 'collecting',
    expectedHeartbeatSeconds: 86_400,
    backfillState: 'supported',
    updatedAt: new Date().toISOString(),
  };
  await repository.upsertCollectorStatus(status);
  return status;
}

export async function disconnectHuaweiHealthConnector(): Promise<CollectorStatus> {
  if (!globalThis.atiraDesktop) throw new Error('HUAWEI Health disconnection is available in the installed Windows app.');
  await globalThis.atiraDesktop.collector.disconnectHuaweiHealth();
  return inspectHuaweiHealthConnector();
}

async function fetchJson<T>(path: string): Promise<T> {
  if (globalThis.atiraDesktop?.collector.request) return await globalThis.atiraDesktop.collector.request(path) as T;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(`${DESKTOP_COMPANION_URL}${path}`, { signal: controller.signal });
    if (!response.ok) {
      const errorPayload = await response.json().catch(() => null) as { error?: string } | null;
      throw new Error(errorPayload?.error ?? `Desktop companion returned ${response.status}.`);
    }
    return await response.json() as T;
  } finally {
    clearTimeout(timeout);
  }
}

function isHealthObservation(value: unknown): value is RawObservation {
  if (!value || typeof value !== 'object') return false;
  const observation = value as Partial<RawObservation>;
  return observation.source === 'health' && observation.kind === 'health_sample' &&
    typeof observation.id === 'string' && typeof observation.startedAt === 'string' &&
    typeof observation.capturedAt === 'string' && typeof observation.quality === 'number' &&
    observation.payload != null && typeof observation.payload === 'object';
}

function isDesktopObservation(value: unknown): value is RawObservation {
  if (!value || typeof value !== 'object') return false;
  const observation = value as Partial<RawObservation>;
  return observation.source === 'desktop' &&
    ['desktop_foreground', 'browser_foreground'].includes(String(observation.kind)) &&
    typeof observation.id === 'string' &&
    typeof observation.startedAt === 'string' &&
    typeof observation.endedAt === 'string' &&
    typeof observation.capturedAt === 'string' &&
    typeof observation.quality === 'number' &&
    observation.payload != null && typeof observation.payload === 'object';
}

function isDeviceRecord(value: unknown): value is DeviceRecord {
  if (!value || typeof value !== 'object') return false;
  const device = value as Partial<DeviceRecord>;
  return typeof device.id === 'string' && typeof device.label === 'string' &&
    ['phone', 'tablet', 'computer', 'watch', 'band', 'other'].includes(String(device.deviceClass)) &&
    ['windows', 'macos', 'ios', 'android', 'harmonyos', 'web', 'unknown'].includes(String(device.platform)) &&
    typeof device.createdAt === 'string' && typeof device.updatedAt === 'string';
}

function isCollectorRecord(value: unknown): value is CollectorRecord {
  if (!value || typeof value !== 'object') return false;
  const collector = value as Partial<CollectorRecord>;
  return typeof collector.id === 'string' && typeof collector.deviceId === 'string' &&
    collector.source === 'desktop' && collector.provider === 'atira_windows_companion' &&
    typeof collector.label === 'string' && typeof collector.createdAt === 'string' && typeof collector.updatedAt === 'string';
}
