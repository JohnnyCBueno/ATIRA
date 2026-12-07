import { describe, expect, it } from 'vitest';
import { derivePolicyEnvelope } from './policy';

describe('ontology evidence policy', () => {
  it('propagates the most restrictive source policy into a derived result', () => {
    const policy = derivePolicyEnvelope([
      { residency: 'e2ee_user_vault', transferPolicy: 'user_devices_e2ee', temporalPrecision: 'exact_transition' },
      { residency: 'report_extension_only', transferPolicy: 'never_export', temporalPrecision: 'hourly_aggregate' },
    ]);

    expect(policy).toEqual({
      residency: 'report_extension_only',
      transferPolicy: 'never_export',
      temporalPrecision: 'hourly_aggregate',
    });
  });
});
