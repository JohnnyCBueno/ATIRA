import { RawObservation } from '../data/contracts';
import {
  EvidenceFactType,
  EvidenceModality,
  EvidenceRole,
  NormalizedEvidence,
} from './contracts';
import { DataResidency, TemporalPrecision, TransferPolicy } from '../ontology/contracts';

export function normalizeObservationEvidence(observations: RawObservation[]): NormalizedEvidence[] {
  return observations.flatMap((observation) => {
    const started = Date.parse(observation.startedAt);
    const proposedEnd = Date.parse(observation.endedAt ?? observation.capturedAt);
    if (!Number.isFinite(started)) return [];
    const ended = Number.isFinite(proposedEnd) && proposedEnd > started ? proposedEnd : started + 1_000;
    const { role, modality, factType } = classifyObservation(observation);
    const policy = classifyPolicy(observation);
    const independenceKey = observation.collectorId
      ?? `${observation.source}:${observation.deviceId ?? 'unknown-device'}`;
    return [{
      id: `evidence:${observation.id}`,
      role,
      source: observation.source,
      modality,
      factType,
      deviceId: observation.deviceId,
      collectorId: observation.collectorId,
      startedAt: new Date(started).toISOString(),
      endedAt: new Date(ended).toISOString(),
      quality: clamp(observation.quality),
      attributes: { ...observation.payload },
      observationIds: [observation.id],
      lineageSources: [observation.source],
      independenceKeys: [independenceKey],
      ...policy,
    } satisfies NormalizedEvidence];
  }).sort((left, right) => left.startedAt.localeCompare(right.startedAt));
}

function classifyPolicy(observation: RawObservation): {
  residency: DataResidency;
  transferPolicy: TransferPolicy;
  temporalPrecision: TemporalPrecision;
} {
  return {
    residency: enumValue(observation.payload.dataResidency, [
      'local_device_only', 'report_extension_only', 'e2ee_user_vault', 'provider_cloud', 'explicit_user_export',
    ], 'local_device_only'),
    transferPolicy: enumValue(observation.payload.transferPolicy, [
      'never_export', 'user_devices_e2ee', 'explicit_user_export', 'provider_defined',
    ], 'provider_defined'),
    temporalPrecision: enumValue(observation.payload.temporalPrecision, [
      'exact_transition', 'bounded_interval', 'approximate_cluster', 'hourly_aggregate', 'daily_aggregate', 'unknown',
    ], defaultTemporalPrecision(observation)),
  };
}

function defaultTemporalPrecision(observation: RawObservation): TemporalPrecision {
  if (observation.kind === 'calendar_interval') return 'bounded_interval';
  if (observation.kind === 'health_sample') return observation.endedAt ? 'bounded_interval' : 'exact_transition';
  if (observation.kind === 'location_sample') return 'exact_transition';
  if (observation.endedAt) return 'bounded_interval';
  return 'unknown';
}

function enumValue<T extends string>(value: unknown, values: readonly T[], fallback: T): T {
  return typeof value === 'string' && values.includes(value as T) ? value as T : fallback;
}

function classifyObservation(observation: RawObservation): {
  role: EvidenceRole;
  modality: EvidenceModality;
  factType: EvidenceFactType;
} {
  if (observation.kind === 'calendar_interval') {
    return { role: 'declared', modality: 'declared_intent', factType: 'declared_intent' };
  }
  if (observation.kind === 'location_sample') {
    return { role: 'observed', modality: 'location', factType: 'location_sample' };
  }
  if (observation.kind === 'motion_activity') {
    return { role: 'observed', modality: 'motion', factType: movementFactType(observation.payload.activity ?? observation.payload.type) };
  }
  if (observation.kind === 'health_sample') {
    return healthClassification(observation.payload.metric ?? observation.payload.type ?? observation.payload.kind);
  }
  if (['desktop_foreground', 'app_foreground', 'browser_foreground'].includes(observation.kind)) {
    const state = String(observation.payload.activityState ?? 'active').toLowerCase();
    if (state === 'unknown') return { role: 'observed', modality: 'device_state', factType: 'other' };
    if (state === 'idle' || state === 'away') return { role: 'observed', modality: 'device_state', factType: 'device_away' };
    if (state === 'locked') return { role: 'observed', modality: 'device_state', factType: 'device_locked' };
    return { role: 'observed', modality: 'digital_activity', factType: 'digital_active' };
  }
  return { role: 'observed', modality: 'other', factType: 'other' };
}

function movementFactType(value: unknown): EvidenceFactType {
  const activity = String(value ?? '').toLowerCase();
  return ['walking', 'running', 'cycling', 'on_foot', 'automotive', 'moving'].includes(activity) ? 'movement' : 'other';
}

function healthClassification(value: unknown): {
  role: EvidenceRole;
  modality: EvidenceModality;
  factType: EvidenceFactType;
} {
  const metric = String(value ?? '').toLowerCase().replace(/[- ]/g, '_');
  if (metric.includes('sleep')) return { role: 'observed', modality: 'physiology', factType: 'sleep' };
  if (metric.includes('heart') || metric.includes('heartrate')) return { role: 'observed', modality: 'physiology', factType: 'heart_rate' };
  if (metric.includes('step')) return { role: 'observed', modality: 'motion', factType: 'steps' };
  if (metric.includes('workout') || metric.includes('exercise') || metric.includes('activity_record')) {
    return { role: 'observed', modality: 'workout_record', factType: 'workout' };
  }
  return { role: 'observed', modality: 'physiology', factType: 'other' };
}

function clamp(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}
