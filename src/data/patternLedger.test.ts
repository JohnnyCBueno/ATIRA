import { describe, expect, it } from 'vitest';
import { buildBehaviorPatterns } from '../analytics/behaviorPatterns';
import { RawObservation } from './contracts';
import { getTimelineRepository } from './timelineRepository.web';

describe('persisted pattern ledger', () => {
  it('survives repository reload, preserves concurrent feedback, and prunes deleted lineage', async () => {
    let stored: any = null;
    const previousBridge = globalThis.atiraDesktop;
    globalThis.atiraDesktop = { repository: {
      read: async () => stored == null ? null : structuredClone(stored),
      write: async (state: any) => { stored = structuredClone(state); },
    }} as any;
    try {
      const repository = getTimelineRepository();
      await repository.initialize([]);
      const observations: RawObservation[] = Array.from({ length: 8 }, (_, i) => {
        const start = new Date(2026, 8, 10 + i * 2, 9);
        const end = new Date(start.getTime() + 3600_000).toISOString();
        return { id: `session-${i}`, source: 'desktop', kind: 'desktop_foreground', deviceId: 'pc',
          startedAt: start.toISOString(), endedAt: end, capturedAt: end, quality: 1,
          payload: { application: 'EXCEL', activityState: 'active', interactiveSeconds: 3600, sampleCount: 720 } };
      });
      await repository.appendObservations(observations);
      const records = buildBehaviorPatterns(observations, [], [], [], new Date('2026-09-30T23:00:00'));
      expect(records).toHaveLength(1);
      await repository.replacePatternRecords(records);
      await Promise.all([
        repository.setPatternFeedback(records[0].id, 'does_not_fit'),
        repository.replacePatternRecords(records),
      ]);
      await getTimelineRepository().initialize([]);
      const reloaded = await getTimelineRepository().listPatternRecords();
      expect(reloaded[0].feedback?.answer).toBe('does_not_fit');
      expect(reloaded[0].feedback?.baseline?.claimKey).toBe(records[0].claimKey);
      expect(reloaded[0].observationIds).toHaveLength(8);
      // An eligibility refresh started before feedback must not erase the correction.
      await repository.replacePatternRecords([]);
      expect((await repository.listPatternRecords())[0].dormant).toBe(true);
      expect((await repository.listPatternRecords())[0].feedback?.answer).toBe('does_not_fit');
      const staleDormant = await repository.listPatternRecords();
      await repository.setPatternFeedback(records[0].id, null);
      expect(await repository.listPatternRecords()).toEqual([]);
      await repository.replacePatternRecords(staleDormant);
      expect(await repository.listPatternRecords()).toEqual([]);
      await repository.replacePatternRecords(records);
      expect((await repository.listPatternRecords())[0].dormant).toBeUndefined();
      expect((await repository.listPatternRecords())[0].feedback).toBeUndefined();
      await repository.deleteObservations({ deviceId: 'pc' });
      // A refresh computed before deletion cannot reinsert the removed lineage.
      await repository.replacePatternRecords(records);
      expect(await repository.listPatternRecords()).toEqual([]);
    } finally { globalThis.atiraDesktop = previousBridge; }
  });
});
