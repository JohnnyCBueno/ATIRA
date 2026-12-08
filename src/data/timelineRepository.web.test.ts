import { afterEach, describe, expect, it } from 'vitest';
import { CollectorRecord, DeviceRecord, RawObservation } from './contracts';
import { DayRecord } from '../domain/types';
import { getTimelineRepository } from './timelineRepository.web';

const originalDesktopBridge = globalThis.atiraDesktop;
afterEach(() => {
  globalThis.atiraDesktop = originalDesktopBridge;
});

describe('local Windows identity reconciliation', () => {
  it('moves an explicitly legacy identity into the current installed identity without losing observations or rules', async () => {
    const repository = getTimelineRepository();
    await repository.initialize([]);
    const predecessor = device('legacy-desktop-predecessor', '2026-07-21T09:00:00.000Z');
    const current = device('device-current', '2026-07-22T09:00:00.000Z');
    const predecessorCollector = collector('collector-predecessor', predecessor.id, predecessor.createdAt);
    const currentCollector = collector('collector-current', current.id, current.createdAt);
    await repository.upsertDevice(predecessor);
    await repository.upsertDevice(current);
    await repository.upsertCollector(predecessorCollector);
    await repository.upsertCollector(currentCollector);
    await repository.appendObservations([
      observation('old-session', predecessor.id, predecessorCollector.id, '2026-07-21T10:00:00.000Z'),
      observation('new-session', current.id, currentCollector.id, '2026-07-22T10:00:00.000Z'),
    ]);
    await repository.upsertDigitalActivityRule({
      id: `${predecessor.id}:chatgpt`,
      deviceId: predecessor.id,
      applicationId: 'chatgpt',
      purpose: 'work',
      excluded: false,
      createdAt: predecessor.createdAt,
      updatedAt: predecessor.createdAt,
    });

    expect(await repository.reconcileLegacyDesktopIdentity(current, currentCollector)).toBe(1);
    expect((await repository.listDevices()).map((item) => item.id)).toEqual([current.id]);
    expect((await repository.listObservations()).map((item) => [item.id, item.deviceId, item.collectorId])).toEqual([
      ['old-session', current.id, currentCollector.id],
      ['new-session', current.id, currentCollector.id],
    ]);
    expect(await repository.listDigitalActivityRules()).toEqual([
      expect.objectContaining({ id: `${current.id}:chatgpt`, deviceId: current.id, applicationId: 'chatgpt', purpose: 'work' }),
    ]);
  });
});

function device(id: string, createdAt: string): DeviceRecord {
  return { id, deviceClass: 'computer', platform: 'windows', label: 'Windows computer', createdAt, updatedAt: createdAt };
}

function collector(id: string, deviceId: string, createdAt: string): CollectorRecord {
  return { id, deviceId, source: 'desktop', provider: 'atira_windows_companion', label: 'Windows activity', createdAt, updatedAt: createdAt };
}

function observation(id: string, deviceId: string, collectorId: string, startedAt: string): RawObservation {
  const endedAt = new Date(Date.parse(startedAt) + 120_000).toISOString();
  return { id, deviceId, collectorId, source: 'desktop', kind: 'desktop_foreground', startedAt, endedAt, capturedAt: endedAt, quality: 1, payload: { application: 'ChatGPT', activityState: 'active' } };
}

function dayRecord(id: string, understood = '1h'): DayRecord {
  return {
    id,
    weekday: 'Mon',
    dayNumber: id.slice(8),
    month: 'Oct',
    relativeLabel: id,
    coverage: 100,
    understood,
    work: '0m',
    movement: '—',
    learning: '0m',
    distance: '—',
    routePath: '',
    places: [],
    events: [],
  };
}

describe('batched day persistence and no-op write avoidance', () => {
  it('batches multiple changed days into one desktop write, skips unchanged writes, and respects the deletion guard', async () => {
    let stored: unknown = null;
    let writes = 0;
    globalThis.atiraDesktop = {
      repository: {
        read: async () => (stored == null ? null : JSON.parse(JSON.stringify(stored))),
        write: async (state: unknown) => {
          writes += 1;
          stored = JSON.parse(JSON.stringify(state));
        },
      },
    } as any;

    const repository = getTimelineRepository();
    await repository.initialize([]);
    const current = device('device-current', '2026-10-01T09:00:00.000Z');
    const currentCollector = collector('collector-current', current.id, current.createdAt);
    const firstObs = observation('obs-1', current.id, currentCollector.id, '2026-10-01T10:00:00.000Z');
    await repository.upsertDevice(current);
    await repository.upsertCollector(currentCollector);
    await repository.appendObservations([firstObs]);

    // Repeating identical sync writes must perform zero disk writes.
    const writesAfterSetup = writes;
    await repository.upsertDevice(current);
    await repository.upsertCollector(currentCollector);
    expect(await repository.reconcileLegacyDesktopIdentity(current, currentCollector)).toBe(0);
    await repository.appendObservations([firstObs]);
    expect(writes).toBe(writesAfterSetup);

    // Batching 3 new days performs exactly 1 write instead of 3.
    const days = [dayRecord('2026-10-01', '30m'), dayRecord('2026-10-02', '45m'), dayRecord('2026-10-03', '1h')];
    await repository.upsertDays!(days, { requiredDesktopObservationIds: [firstObs.id] });
    expect(writes).toBe(writesAfterSetup + 1);
    expect((await repository.listDays()).map((item) => item.id)).toEqual(['2026-10-01', '2026-10-02', '2026-10-03']);

    // Re-upserting identical days performs 0 writes.
    await repository.upsertDays!(days, { requiredDesktopObservationIds: [firstObs.id] });
    await repository.upsertDay(days[0], { requiredDesktopObservationIds: [firstObs.id] });
    expect(writes).toBe(writesAfterSetup + 1);

    // Deletion guard aborts stale batched day writes if a required observation is gone.
    await repository.deleteObservations({ source: 'desktop' });
    const writesAfterDelete = writes;
    await repository.upsertDays!([dayRecord('2026-10-01', '99m')], { requiredDesktopObservationIds: [firstObs.id] });
    expect(writes).toBe(writesAfterDelete);
    expect((await repository.listDays()).find((item) => item.id === '2026-10-01')?.understood).toBe('30m');
  });

  it('persists custom place labels and discovery feedback cleanly and skips no-op writes', async () => {
    let stored: unknown = null;
    let writes = 0;
    globalThis.atiraDesktop = {
      repository: {
        read: async () => (stored == null ? null : JSON.parse(JSON.stringify(stored))),
        write: async (state: unknown) => {
          writes += 1;
          stored = JSON.parse(JSON.stringify(state));
        },
      },
    } as any;

    const repository = getTimelineRepository();
    await repository.initialize([]);
    const baselineWrites = writes;

    await repository.setPlaceLabel!('place-3', 'Gym');
    expect(await repository.listPlaceLabels!()).toEqual({ 'place-3': 'Gym' });
    expect(writes).toBe(baselineWrites + 1);

    // Identical label is a no-op write
    await repository.setPlaceLabel!('place-3', 'Gym');
    expect(writes).toBe(baselineWrites + 1);

    // Clearing removes the label
    await repository.setPlaceLabel!('place-3', null);
    expect(await repository.listPlaceLabels!()).toEqual({});
    expect(writes).toBe(baselineWrites + 2);

    // Discovery feedback persists and skips identical writes
    await repository.setDiscoveryFeedback!('disc-1', 'fits');
    expect((await repository.listDiscoveryFeedback!())['disc-1']?.answer).toBe('fits');
    expect(writes).toBe(baselineWrites + 3);

    await repository.setDiscoveryFeedback!('disc-1', 'fits');
    expect(writes).toBe(baselineWrites + 3);

    await repository.setDiscoveryFeedback!('disc-1', null);
    expect(await repository.listDiscoveryFeedback!()).toEqual({});
    expect(writes).toBe(baselineWrites + 4);

    // iOS Focus & App-Linking config persists and skips identical writes
    const focusCfg = {
      authorizationState: 'not_determined' as const,
      linkedSlots: [{ id: 'ios-slot:youtube', label: 'YouTube', kind: 'app' as const, intent: 'wind_down' as const, pickerBound: false, thresholdLadderMinutes: [5, 10, 20], createdAt: '2026-12-07T10:00:00.000Z' }],
      schedules: [],
      activeSession: null,
      updatedAt: '2026-12-07T10:00:00.000Z',
    };
    await repository.saveIosFocusConfig!(focusCfg);
    expect((await repository.getIosFocusConfig!())?.linkedSlots).toHaveLength(1);
    expect(writes).toBe(baselineWrites + 5);

    await repository.saveIosFocusConfig!(focusCfg);
    expect(writes).toBe(baselineWrites + 5);
  });
});
