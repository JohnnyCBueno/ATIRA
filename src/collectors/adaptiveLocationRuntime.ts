import type { LocationObject } from 'expo-location';
import { TimelineRepository } from '../data/contracts';
import { AdaptiveLocationDecision, decideAdaptiveLocation } from './adaptiveLocationPolicy';
import { locationToObservation } from './locationObservations';

interface RuntimePorts {
  repository: Pick<TimelineRepository, 'appendObservations' | 'listObservations' | 'upsertCollectorStatus'>;
  /** Only changes an already registered, still-authorized task. Never restarts a stopped task. */
  apply: (decision: AdaptiveLocationDecision) => Promise<'applied' | 'unchanged' | 'stopped'>;
  now: Date;
}

export async function processAdaptiveLocationBatch(locations: LocationObject[], { repository, apply, now }: RuntimePorts) {
  const valid = locations.filter((location) => Number.isFinite(location.timestamp) && location.timestamp <= now.getTime()
    && Number.isFinite(location.coords.latitude) && Math.abs(location.coords.latitude) <= 90
    && Number.isFinite(location.coords.longitude) && Math.abs(location.coords.longitude) <= 180);
  const observations = valid.map((location) => locationToObservation(location));
  if (!observations.length) return;
  // Persist real evidence before attempting any provider reconfiguration.
  await repository.appendObservations(observations);
  const history = await repository.listObservations({ source: 'location', from: new Date(now.getTime() - 30 * 60_000).toISOString() });
  const decision = decideAdaptiveLocation(history, now);
  let applied: Awaited<ReturnType<RuntimePorts['apply']>>;
  try { applied = await apply(decision); }
  catch {
    await repository.upsertCollectorStatus({ source: 'location', state: 'available_limited', operationalState: 'unknown',
      detail: 'Real location samples were saved, but the adaptive provider settings could not be updated.',
      lastObservedAt: observations.map((item) => item.startedAt).sort().at(-1), lastSyncedAt: now.toISOString(),
      expectedHeartbeatSeconds: 900, backfillState: 'not_supported', updatedAt: now.toISOString() });
    return;
  }
  await repository.upsertCollectorStatus({ source: 'location', state: applied === 'stopped' ? 'available_limited' : 'available_full',
    operationalState: applied === 'stopped' ? 'paused' : 'collecting',
    detail: applied === 'stopped' ? 'Final location samples were saved; background collection is no longer authorized or registered.'
      : `Adaptive location is registered in ${decision.mode} mode (${decision.reason.replaceAll('_', ' ')}). Delivery is controlled by the operating system.`,
    lastObservedAt: observations.map((item) => item.startedAt).sort().at(-1), lastSyncedAt: now.toISOString(),
    expectedHeartbeatSeconds: decision.expectedHeartbeatSeconds, backfillState: 'not_supported', updatedAt: now.toISOString() });
  return decision;
}
