import { describe, expect, it } from 'vitest';
import { buildBehaviorPatterns } from '../analytics/behaviorPatterns';
import { getTimelineRepository } from './timelineRepository.web';
import type { DeviceRecord, RawObservation } from './contracts';
import { withSyntheticDesktopCollection } from '../fixtures/desktopCollection.fixture';

describe('durable explanation decisions', () => {
  it('persists explanation-only corrections, protects them against stale refresh and undo races, and prunes deleted prediction lineage', async () => {
    let stored: any = null; const oldBridge = globalThis.atiraDesktop;
    globalThis.atiraDesktop = { repository: { read: async () => stored == null ? null : structuredClone(stored), write: async (s: any) => { stored = structuredClone(s); } } } as any;
    try {
      const repository = getTimelineRepository(); await repository.initialize([]);
      const at = new Date('2026-10-01T12:00:00');
      const device: DeviceRecord = { id: 'work', label: 'Work', role: 'work', deviceClass: 'computer', platform: 'windows', createdAt: at.toISOString(), updatedAt: at.toISOString() };
      const observations: RawObservation[] = withSyntheticDesktopCollection([7, 9, 11, 14, 16, 18, 25, 28, 30].flatMap((day, index) => [9, 15, ...(index >= 6 ? [17] : [])].map((hour) => {
        const start = new Date(2026, 8, day, hour); const end = new Date(+start + 3600000).toISOString();
        return { id: `${day}-${hour}`, source: 'desktop', kind: 'desktop_foreground', deviceId: 'work', startedAt: start.toISOString(), endedAt: end, capturedAt: end, quality: 1, payload: { application: 'EXCEL', activityState: 'active', interactiveSeconds: 3600 } };
      })));
      await repository.upsertDevice(device); await repository.appendObservations(observations);
      const records = buildBehaviorPatterns(observations, [device], [], [], at); const r = records.find((r) => r.family === 'device_context')!;
      await repository.replacePatternRecords(records);
      await Promise.all([repository.setExplanationFeedback(r.id, 'expanded_work', 'does_not_fit'), repository.replacePatternRecords(records)]);
      await repository.initialize([]);
      const reloaded = (await repository.listPatternRecords()).find((r) => r.family === 'device_context')!;
      expect(reloaded.feedback).toBeUndefined(); expect(reloaded.explanationFeedback?.expanded_work?.answer).toBe('does_not_fit');
      expect(reloaded.explanationAnalysis?.leadingId).toBeUndefined();
      expect(reloaded.explanationAnalysis?.changedMind).toContain('no longer leads');
      const rawStored = stored.observations;
      expect(rawStored).toHaveLength(observations.length);
      await repository.replacePatternRecords([]);
      expect((await repository.listPatternRecords()).find((r) => r.id === reloaded.id)?.dormant).toBe(true);
      // Restore eligibility, then undo. An earlier computation may not reapply a correction.
      await repository.replacePatternRecords(records);
      await Promise.all([repository.setExplanationFeedback(r.id, 'expanded_work', null), repository.replacePatternRecords([reloaded])]);
      const undone = (await repository.listPatternRecords()).find((candidate) => candidate.id === r.id)!;
      expect(undone.explanationFeedback?.expanded_work).toBeUndefined();
      expect(undone.explanationAnalysis?.leadingId).toBe('expanded_work');
      await expect(repository.setExplanationFeedback(r.id, 'displaced_work', 'fits')).rejects.toThrow('no longer available');
      await repository.deleteObservations({ deviceId: 'work' });
      await repository.replacePatternRecords([reloaded]);
      expect(await repository.listPatternRecords()).toEqual([]);
    } finally { globalThis.atiraDesktop = oldBridge; }
  });
});
