import { NormalizedEvidence } from '../triangulation/contracts';
import { DataResidency, EvidencePolicy, TemporalPrecision, TransferPolicy } from './contracts';

const residencyRestriction: Record<DataResidency, number> = {
  e2ee_user_vault: 0,
  provider_cloud: 1,
  explicit_user_export: 2,
  local_device_only: 3,
  report_extension_only: 4,
};

const transferRestriction: Record<TransferPolicy, number> = {
  user_devices_e2ee: 0,
  explicit_user_export: 1,
  provider_defined: 2,
  never_export: 3,
};

const precisionRestriction: Record<TemporalPrecision, number> = {
  exact_transition: 0,
  bounded_interval: 1,
  approximate_cluster: 2,
  hourly_aggregate: 3,
  daily_aggregate: 4,
  unknown: 5,
};

export const defaultEvidencePolicy: EvidencePolicy = {
  residency: 'local_device_only',
  transferPolicy: 'provider_defined',
  temporalPrecision: 'unknown',
};

export function policyForEvidence(evidence: Pick<NormalizedEvidence, 'attributes'> & Partial<EvidencePolicy>): EvidencePolicy {
  return {
    residency: validResidency(evidence.residency ?? evidence.attributes.dataResidency),
    transferPolicy: validTransferPolicy(evidence.transferPolicy ?? evidence.attributes.transferPolicy),
    temporalPrecision: validPrecision(evidence.temporalPrecision ?? evidence.attributes.temporalPrecision),
  };
}

export function derivePolicyEnvelope(items: Array<Partial<EvidencePolicy> | NormalizedEvidence>): EvidencePolicy {
  if (items.length === 0) return defaultEvidencePolicy;
  const policies = items.map((item) => 'attributes' in item
    ? policyForEvidence(item as NormalizedEvidence)
    : {
      residency: validResidency(item.residency),
      transferPolicy: validTransferPolicy(item.transferPolicy),
      temporalPrecision: validPrecision(item.temporalPrecision),
    });
  return {
    residency: mostRestricted(policies.map((item) => item.residency), residencyRestriction),
    transferPolicy: mostRestricted(policies.map((item) => item.transferPolicy), transferRestriction),
    temporalPrecision: mostRestricted(policies.map((item) => item.temporalPrecision), precisionRestriction),
  };
}

export function isLocalOnly(policy: EvidencePolicy) {
  return policy.residency === 'local_device_only'
    || policy.residency === 'report_extension_only'
    || policy.transferPolicy === 'never_export'
    || policy.transferPolicy === 'provider_defined';
}

function mostRestricted<T extends string>(values: T[], ranking: Record<T, number>): T {
  return values.reduce((selected, value) => ranking[value] > ranking[selected] ? value : selected);
}

function validResidency(value: unknown): DataResidency {
  return typeof value === 'string' && value in residencyRestriction
    ? value as DataResidency
    : defaultEvidencePolicy.residency;
}

function validTransferPolicy(value: unknown): TransferPolicy {
  return typeof value === 'string' && value in transferRestriction
    ? value as TransferPolicy
    : defaultEvidencePolicy.transferPolicy;
}

function validPrecision(value: unknown): TemporalPrecision {
  return typeof value === 'string' && value in precisionRestriction
    ? value as TemporalPrecision
    : defaultEvidencePolicy.temporalPrecision;
}
