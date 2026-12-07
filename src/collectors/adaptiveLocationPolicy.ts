import { RawObservation } from '../data/contracts';
import { haversineMetres } from '../reconstruction/locationEngine';

export type BackgroundLocationMode = 'resting' | 'moving' | 'recovering';
export interface AdaptiveLocationDecision {
  mode: BackgroundLocationMode;
  reason: 'sustained_stationarity' | 'credible_displacement' | 'movement_hysteresis' | 'insufficient_recent_evidence';
  accuracy: 'low' | 'balanced';
  distanceInterval: number;
  timeInterval: number;
  deferredUpdatesDistance: number;
  deferredUpdatesInterval: number;
  expectedHeartbeatSeconds: number;
  /** Recommendation only: never starts high accuracy in a background task. */
  foregroundPrecisionUseful: boolean;
}

/** Power-aware background requests, not guaranteed fix/delivery schedules.
 * Recovery remains balanced, never an unbounded high-accuracy GPS loop.
 * Accuracy circles and freshness gate displacement; coarse jitter is not travel.
 */
export function decideAdaptiveLocation(history: RawObservation[], now: Date): AdaptiveLocationDecision {
  const end = now.getTime();
  const points = history.filter((item) => item.kind === 'location_sample' && item.source === 'location' && item.payload.mocked !== true && item.payload.captureMethod !== 'cached')
    .flatMap((item) => {
      const at = Date.parse(item.startedAt);
      const { latitude, longitude, accuracyMetres, speedMetresPerSecond } = item.payload;
      if (!Number.isFinite(at) || at > end || end - at > 30 * 60_000 || typeof latitude !== 'number' || !Number.isFinite(latitude) || Math.abs(latitude) > 90
        || typeof longitude !== 'number' || !Number.isFinite(longitude) || Math.abs(longitude) > 180
        || typeof accuracyMetres !== 'number' || !Number.isFinite(accuracyMetres) || accuracyMetres < 0 || accuracyMetres > 250) return [];
      return [{ at, latitude, longitude, accuracy: accuracyMetres, speed: typeof speedMetresPerSecond === 'number' && Number.isFinite(speedMetresPerSecond) && speedMetresPerSecond >= 0 ? speedMetresPerSecond : null,
        identity: item.deviceId ?? item.collectorId ?? 'legacy-local' }];
    }).sort((a, b) => a.at - b.at);
  if (new Set(points.map((point) => point.identity)).size > 1) return decision('recovering', 'insufficient_recent_evidence');
  const unique = points.filter((point, index) => index === 0 || point.at !== points[index - 1].at);
  points.splice(0, points.length, ...unique);
  if (points.length < 2 || end - points.at(-1)!.at > 5 * 60_000 || new Set(points.map((point) => point.identity)).size !== 1) return decision('recovering', 'insufficient_recent_evidence');
  const movingPairs = points.slice(1).flatMap((point, index) => {
    const before = points[index];
    const minimumDisplacement = haversineMetres(before.latitude, before.longitude, point.latitude, point.longitude) - before.accuracy - point.accuracy;
    const elapsed = point.at - before.at;
    return elapsed > 0 && elapsed <= 5 * 60_000 && minimumDisplacement > 100 && minimumDisplacement / (elapsed / 1000) <= 70 ? [point.at] : [];
  });
  const lastMovement = movingPairs.at(-1);
  if (lastMovement !== undefined && end - lastMovement < 10 * 60_000) return decision('moving', end - lastMovement <= 3 * 60_000 ? 'credible_displacement' : 'movement_hysteresis');
  // Require a dense enough stationary chain to establish a stay. Two endpoints
  // ten minutes apart cannot prove there was no excursion in between them.
  const recent = points.filter((point) => end - point.at <= 15 * 60_000);
  const stationary = recent.length >= 3 && recent.at(-1)!.at - recent[0].at >= 10 * 60_000
    && recent.every((point, index) => point.accuracy <= 100 && (point.speed === null || point.speed <= 0.5)
      && haversineMetres(recent[0].latitude, recent[0].longitude, point.latitude, point.longitude) <= 50
      && (index === 0 || point.at - recent[index - 1].at <= 5 * 60_000));
  return stationary ? decision('resting', 'sustained_stationarity') : decision('recovering', 'insufficient_recent_evidence');
}

export function initialAdaptiveLocationDecision(): AdaptiveLocationDecision { return decision('recovering', 'insufficient_recent_evidence'); }
function decision(mode: BackgroundLocationMode, reason: AdaptiveLocationDecision['reason']): AdaptiveLocationDecision {
  const resting = mode === 'resting'; const moving = mode === 'moving';
  return { mode, reason, accuracy: resting ? 'low' : 'balanced', distanceInterval: resting ? 200 : moving ? 25 : 0,
    // Expo's native consumers require BOTH deferred time and distance. A
    // nonzero distance threshold can buffer stationary fixes indefinitely.
    timeInterval: resting ? 120_000 : moving ? 15_000 : 30_000, deferredUpdatesDistance: 0,
    deferredUpdatesInterval: resting ? 300_000 : moving ? 60_000 : 120_000, expectedHeartbeatSeconds: 900,
    foregroundPrecisionUseful: mode === 'recovering' };
}
