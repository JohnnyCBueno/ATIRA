import type { CollectorStatus, RawObservation } from '../data/contracts';
import { assessCollectorHealth } from './collectorHealth';

export interface DesktopRecordingStatus {
  state: 'collecting' | 'import_delayed' | 'paused' | 'stale' | 'offline' | 'unverified';
  label: string;
  detail: string;
  /** Green only when sampling AND imports are recently verified. */
  healthy: boolean;
  lastHeartbeatAt?: string;
  lastImportAt?: string;
  latestStoredAt?: string;
}

export function newestDesktopCapture(observations: RawObservation[], now = Date.now(), deviceId?: string): string | undefined {
  let newest: RawObservation | undefined;
  for (const o of observations) {
    if (o.source !== 'desktop' || o.payload.mocked === true || !Number.isFinite(o.quality) || o.quality < .5 || deviceId && (o.deviceId ?? 'legacy-desktop-device') !== deviceId) continue;
    const time = Date.parse(o.capturedAt);
    if (!Number.isFinite(time) || time > now) continue;
    if (!newest || time > Date.parse(newest.capturedAt)) newest = o;
  }
  return newest?.capturedAt;
}

/** Capability, process availability, historical capture, and successful imports
 * are separate facts. A stored "available_full" report is never live proof. */
export function describeDesktopRecording(status: CollectorStatus | undefined, control: { available: boolean; paused: boolean }, observations: RawObservation[], checkedAt = new Date().toISOString()): DesktopRecordingStatus {
  const now = Date.parse(checkedAt);
  const latestStoredAt = newestDesktopCapture(observations, now);
  const metadata = { latestStoredAt, lastImportAt: validPast(status?.lastSyncedAt, now) ? status!.lastSyncedAt : undefined };
  const result = (state: DesktopRecordingStatus['state'], label: string, detail: string, healthy = false): DesktopRecordingStatus => ({ state, label, detail, healthy, ...metadata });
  if (!status) return result('unverified', 'Recording unverified', 'No current desktop health report is available. Saved history is separate from recording now.');
  const health = assessCollectorHealth(status, checkedAt);
  const reportedAt = Date.parse(status.updatedAt);
  const fresh = Number.isFinite(reportedAt) && reportedAt <= now + 5000 && now - reportedAt <= health.staleAfterSeconds * 1000;
  if (!fresh) return result('stale', 'Recording status stale', 'The last collector health report is old or invalid. ATIRA cannot verify recording now; saved history remains available.');
  if (health.state === 'paused' || control.available && control.paused) return result('paused', 'Collection paused', 'Windows collection is paused. Unrecorded time is a gap, not proof of inactivity.');
  if (health.state === 'offline') return result('offline', control.available ? 'Collector offline' : 'Not connected here', control.available ? 'The desktop collector is not reachable from this installation. Saved history remains available.' : 'This runtime cannot reach the private Windows collector. Open the installed desktop app for authenticated recording and imports.');
  if (health.state !== 'healthy' || health.operationalState !== 'collecting') return result('unverified', 'Recording unverified', 'The companion has not provided verified recent sampling. Saved sessions do not establish that it is recording now.');
  const importAge = metadata.lastImportAt ? now - Date.parse(metadata.lastImportAt) : Infinity;
  const lastHeartbeatAt = status.updatedAt;
  if (importAge > 120000) return { ...result('import_delayed', 'Recording · import delayed', 'Recent sampling is verified, but this view has no successful import within two minutes. The collector can be recording while the displayed history lags.'), lastHeartbeatAt };
  return { ...result('collecting', 'Collecting quietly', 'Recent sampling and a successful import are verified. This does not establish complete historical coverage.', true), lastHeartbeatAt };
}

function validPast(value: string | undefined, now: number) { const time = Date.parse(value ?? ''); return Number.isFinite(time) && time <= now + 5000; }

/** Failed health checks must not erase the last SUCCESSFUL import timestamp.
 * This preserves metadata only; it never upgrades operational state. */
export function retainDesktopImportHistory(status: CollectorStatus, previous?: CollectorStatus): CollectorStatus {
  if (status.source !== 'desktop' || previous?.source !== 'desktop') return status;
  return { ...status, lastSyncedAt: status.lastSyncedAt ?? previous.lastSyncedAt, lastObservedAt: status.lastObservedAt ?? previous.lastObservedAt };
}
