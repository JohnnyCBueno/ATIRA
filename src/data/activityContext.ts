import type { ActivityPurpose, DigitalActivityRule } from '../domain/types';
export type PurposeRuleInput = Omit<DigitalActivityRule, 'id' | 'createdAt' | 'updatedAt'>;

/** Quick purpose answers must not discard a custom name, category or exclusion. */
export function purposeContextRule(deviceId: string, applicationId: string, purpose: ActivityPurpose, rules: DigitalActivityRule[]): PurposeRuleInput {
  const existing = rules.find((r) => r.deviceId === deviceId && r.applicationId === applicationId);
  return { deviceId, applicationId, purpose, alias: existing?.alias, category: existing?.category, excluded: existing?.excluded ?? false };
}

export function filterContextApplications<T extends { applicationId: string; classification: { applicationName: string; purpose: ActivityPurpose; provenance: string } }>(applications: T[], search: string, filter: 'all' | 'unresolved' | 'custom') {
  const needle = search.trim().toLocaleLowerCase();
  return applications.filter((a) => (!needle || `${a.applicationId} ${a.classification.applicationName}`.toLocaleLowerCase().includes(needle)) && (filter === 'all' || filter === 'unresolved' && a.classification.purpose === 'unknown' || filter === 'custom' && a.classification.provenance === 'user_rule'));
}
