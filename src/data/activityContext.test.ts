import { describe, expect, it } from 'vitest';
import { filterContextApplications, purposeContextRule } from './activityContext';
import type { DigitalActivityRule } from '../domain/types';
const rules: DigitalActivityRule[] = [{ id: 'context', deviceId: 'pc', applicationId: 'web:youtube.com', alias: 'Tutorials', category: 'learning', purpose: 'learning', excluded: true, createdAt: '', updatedAt: '' }];
describe('optional purpose context', () => {
  it('preserves independent classification, alias and exclusion choices', () => {
    const before = structuredClone(rules);
    expect(purposeContextRule('pc', 'web:youtube.com', 'unknown', rules)).toEqual({ deviceId: 'pc', applicationId: 'web:youtube.com', alias: 'Tutorials', category: 'learning', excluded: true, purpose: 'unknown' });
    expect(rules).toEqual(before);
  });
  it('never carries another computer’s context into a new rule', () => {
    expect(purposeContextRule('work', 'web:youtube.com', 'personal', rules)).toMatchObject({ purpose: 'personal', alias: undefined, category: undefined, excluded: false });
  });
  it('searches every entry, including entries beyond the old 25-item cutoff', () => {
    const apps = Array.from({ length: 60 }, (_, n) => ({ applicationId: `web:site${n}.com`, classification: { applicationName: `Site ${n}`, purpose: 'unknown' as const, provenance: n === 59 ? 'user_rule' : 'unclassified' } }));
    expect(filterContextApplications(apps, ' SITE59.COM ', 'all')).toEqual([apps[59]]);
    expect(filterContextApplications(apps, '', 'custom')).toEqual([apps[59]]);
    expect(filterContextApplications(apps, '', 'unresolved')).toHaveLength(60);
    expect(filterContextApplications(apps, 'no-match', 'all')).toEqual([]);
  });
});
