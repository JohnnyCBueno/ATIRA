import { describe, expect, it, vi } from 'vitest';
import type { LocationObject } from 'expo-location';
import { CollectorStatus, RawObservation } from '../data/contracts';
import { processAdaptiveLocationBatch } from './adaptiveLocationRuntime';
import { locationToObservation } from './locationObservations';
import type { AdaptiveLocationDecision } from './adaptiveLocationPolicy';

const now = new Date('2026-10-01T12:00:00Z');
function location(minutesAgo: number): LocationObject { return { timestamp: now.getTime() - minutesAgo * 60000,
  coords: { latitude: 51, longitude: 0, accuracy: 10, altitude: null, altitudeAccuracy: null, heading: null, speed: 0 }, mocked: false }; }
function repository() {
  const items: RawObservation[] = []; const statuses: CollectorStatus[] = [];
  return { items, statuses, appendObservations: vi.fn(async (next: RawObservation[]) => { items.push(...next.filter((item) => !items.some((existing) => existing.id === item.id))); }),
    listObservations: vi.fn(async () => items), upsertCollectorStatus: vi.fn(async (status: CollectorStatus) => { statuses.push(status); }) };
}
describe('real adaptive location batch integration', () => {
  it('persists real fixes before changing options and reports latest observed timestamp', async () => {
    const repo = repository(); const apply = vi.fn(async (_decision: AdaptiveLocationDecision) => { expect(repo.items).toHaveLength(3); return 'applied' as const; });
    await processAdaptiveLocationBatch([location(0), location(10), location(5)], { repository: repo, apply, now });
    expect(apply.mock.calls[0][0]).toMatchObject({ mode: 'resting' });
    expect(repo.statuses[0]).toMatchObject({ operationalState: 'collecting', lastObservedAt: now.toISOString() });
  });
  it('does not lose observations or claim adaptive success when native reconfiguration fails', async () => {
    const repo = repository();
    await processAdaptiveLocationBatch([location(0)], { repository: repo, apply: async () => { throw new Error('private native details'); }, now });
    expect(repo.items).toHaveLength(1); expect(repo.statuses[0].state).toBe('available_limited');
    expect(repo.statuses[0].detail).not.toContain('private');
  });
  it('does not restart a task stopped or permission-revoked between deliveries', async () => {
    const repo = repository();
    await processAdaptiveLocationBatch([location(0)], { repository: repo, apply: async () => 'stopped', now });
    expect(repo.statuses[0].operationalState).toBe('paused'); expect(repo.items).toHaveLength(1);
  });
  it('identifies repeated native delivery as one fix, not new evidence', async () => {
    const repo = repository(); const apply = async () => 'unchanged' as const;
    await processAdaptiveLocationBatch([location(0)], { repository: repo, apply, now });
    await processAdaptiveLocationBatch([location(0)], { repository: repo, apply, now });
    expect(repo.items).toHaveLength(1);
    expect(locationToObservation(location(0)).id).toBe(repo.items[0].id);
  });
  it('ignores invalid and future batch data without touching collection', async () => {
    const repo = repository(); const apply = vi.fn(async () => 'applied' as const);
    await processAdaptiveLocationBatch([location(-1), { ...location(0), coords: { ...location(0).coords, latitude: NaN } }], { repository: repo, apply, now });
    expect(apply).not.toHaveBeenCalled(); expect(repo.items).toEqual([]);
  });
});
