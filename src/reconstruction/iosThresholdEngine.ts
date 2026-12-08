import type { RawObservation } from '../data/contracts';
import { stableHash } from '../ontology/utils';

export interface IosIntervalHeartbeat {
  kind: 'interval_start';
  deviceId: string;
  collectorId: string;
  windowId: string;
  windowStartAt: string;
  windowEndAt: string;
  firedAt: string;
}

export interface IosThresholdCallback {
  kind: 'threshold_reached';
  deviceId: string;
  collectorId: string;
  windowId: string;
  windowStartAt: string;
  windowEndAt: string;
  appId: string;
  appLabel: string;
  thresholdMinutes: number;
  firedAt: string;
  categoryHint?: string;
  purposeHint?: string;
}

export type IosMonitorEvent = IosIntervalHeartbeat | IosThresholdCallback;

export interface IosCollectionWindow {
  deviceId: string;
  windowId: string;
  startedAt: string;
  endedAt: string;
  status: 'verified' | 'silent_daemon_gap';
}

export interface IosThresholdReconstructionResult {
  observations: RawObservation[];
  coverageWindows: IosCollectionWindow[];
  discardedPhantomCount: number;
  silentDaemonGapCount: number;
}

const PHANTOM_GUARD_MS = 10_000;
const MAX_HEARTBEAT_GAP_MS = 6 * 3_600_000;

/**
 * Reconstructs iOS DeviceActivityMonitor callbacks into source-neutral ATIRA
 * observations while defending against known iOS Screen Time daemon quirks:
 * - discards immediate phantom fires (<10s after window start)
 * - promotes tightly spaced consecutive rungs into continuous bounded intervals
 * - keeps isolated rungs as honest cumulative floor approximations
 * - tracks 3-hour interval heartbeats so silent daemon outages stay `unknown`
 */
export function reconstructIosThresholdEvents(
  events: IosMonitorEvent[],
  now = new Date(),
): IosThresholdReconstructionResult {
  const nowMs = now.getTime();
  const validEvents = events.filter((event) => {
    const fired = Date.parse(event.firedAt);
    const start = Date.parse(event.windowStartAt);
    const end = Date.parse(event.windowEndAt);
    return Number.isFinite(fired) && Number.isFinite(start) && Number.isFinite(end) && end > start && fired <= nowMs + 60_000;
  });

  // 1. Build explicit verified vs. silent-daemon coverage windows from heartbeats.
  const heartbeatsByDevice = new Map<string, IosIntervalHeartbeat[]>();
  for (const event of validEvents) {
    if (event.kind !== 'interval_start') continue;
    const list = heartbeatsByDevice.get(event.deviceId) ?? [];
    list.push(event);
    heartbeatsByDevice.set(event.deviceId, list);
  }

  const coverageWindows: IosCollectionWindow[] = [];
  let silentDaemonGapCount = 0;
  for (const [deviceId, heartbeats] of heartbeatsByDevice) {
    const deduped = [...new Map(heartbeats.map((hb) => [`${hb.windowId}:${hb.windowStartAt}`, hb])).values()]
      .sort((a, b) => Date.parse(a.windowStartAt) - Date.parse(b.windowStartAt));
    for (let i = 0; i < deduped.length; i++) {
      const hb = deduped[i];
      if (i > 0) {
        const prevEnd = Date.parse(deduped[i - 1].windowEndAt);
        const currStart = Date.parse(hb.windowStartAt);
        if (currStart - prevEnd >= MAX_HEARTBEAT_GAP_MS) {
          silentDaemonGapCount += 1;
          coverageWindows.push({
            deviceId,
            windowId: `gap:${deduped[i - 1].windowEndAt}:${hb.windowStartAt}`,
            startedAt: deduped[i - 1].windowEndAt,
            endedAt: hb.windowStartAt,
            status: 'silent_daemon_gap',
          });
        }
      }
      coverageWindows.push({
        deviceId,
        windowId: hb.windowId,
        startedAt: hb.windowStartAt,
        endedAt: hb.windowEndAt,
        status: 'verified',
      });
    }
  }

  // 2. Group threshold callbacks by (deviceId, windowId, windowStartAt, appId),
  // filtering phantom triggers and deduplicating retried rungs.
  let discardedPhantomCount = 0;
  const groups = new Map<string, IosThresholdCallback[]>();
  for (const event of validEvents) {
    if (event.kind !== 'threshold_reached') continue;
    if (!Number.isFinite(event.thresholdMinutes) || event.thresholdMinutes <= 0) continue;
    const windowStart = Date.parse(event.windowStartAt);
    const fired = Date.parse(event.firedAt);
    if (fired - windowStart < PHANTOM_GUARD_MS) {
      discardedPhantomCount += 1;
      continue;
    }
    const key = `${event.deviceId}|${event.windowId}|${event.windowStartAt}|${event.appId}`;
    const list = groups.get(key) ?? [];
    list.push(event);
    groups.set(key, list);
  }

  // 3. Reconstruct each (window, app) rung sequence into continuous chains or
  // honest cumulative approximations.
  const observations: RawObservation[] = [];
  for (const rawList of groups.values()) {
    const byThreshold = new Map<number, IosThresholdCallback>();
    for (const item of rawList) {
      const existing = byThreshold.get(item.thresholdMinutes);
      if (!existing || Date.parse(item.firedAt) < Date.parse(existing.firedAt)) {
        byThreshold.set(item.thresholdMinutes, item);
      }
    }
    const rungs = [...byThreshold.values()].sort((a, b) => a.thresholdMinutes - b.thresholdMinutes);
    if (rungs.length === 0) continue;

    // Partition rungs into chains where consecutive rungs fired close to their
    // expected duration delta (indicating sustained continuous foreground use).
    const chains: IosThresholdCallback[][] = [];
    for (const rung of rungs) {
      const currentChain = chains.at(-1);
      if (!currentChain) {
        chains.push([rung]);
        continue;
      }
      const prev = currentChain.at(-1)!;
      const expectedMs = (rung.thresholdMinutes - prev.thresholdMinutes) * 60_000;
      const actualMs = Date.parse(rung.firedAt) - Date.parse(prev.firedAt);
      const minExpected = Math.max(30_000, expectedMs * 0.75 - 60_000);
      const maxExpected = expectedMs * 1.35 + 90_000;
      if (actualMs >= minExpected && actualMs <= maxExpected) {
        currentChain.push(rung);
      } else {
        chains.push([rung]);
      }
    }

    let previousMaxMinutes = 0;
    for (const chain of chains) {
      const first = chain[0];
      const last = chain.at(-1)!;
      const deltaMinutes = Math.max(1, last.thresholdMinutes - previousMaxMinutes);
      previousMaxMinutes = last.thresholdMinutes;
      const continuous = chain.length >= 2;
      const endedMs = Date.parse(last.firedAt);
      const windowStartMs = Date.parse(first.windowStartAt);
      const durationSeconds = deltaMinutes * 60;
      const startedMs = Math.max(windowStartMs, endedMs - durationSeconds * 1000);
      const precision = continuous ? 'bounded_interval' : 'approximate_cluster';
      const id = `ios-threshold-${stableHash(`${first.deviceId}|${first.windowId}|${first.windowStartAt}|${first.appId}|${first.thresholdMinutes}|${last.thresholdMinutes}`)}`;
      observations.push({
        id,
        deviceId: first.deviceId,
        collectorId: first.collectorId,
        source: 'phone',
        kind: 'app_foreground',
        startedAt: new Date(startedMs).toISOString(),
        endedAt: new Date(endedMs).toISOString(),
        capturedAt: last.firedAt,
        quality: continuous ? 0.85 : 0.68,
        payload: {
          application: first.appLabel,
          appId: first.appId,
          activityState: 'active',
          durationSeconds,
          thresholdRungs: chain.length,
          maxThresholdMinutes: last.thresholdMinutes,
          temporalPrecision: precision,
          windowId: first.windowId,
          ...(first.categoryHint ? { categoryHint: first.categoryHint } : {}),
          ...(first.purposeHint ? { purposeHint: first.purposeHint } : {}),
        },
      });
    }
  }

  observations.sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  return { observations, coverageWindows, discardedPhantomCount, silentDaemonGapCount };
}
