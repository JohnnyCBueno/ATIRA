import { describe, expect, it } from 'vitest';
import { DeviceRecord, CollectorRecord, RawObservation } from './contracts';
import { getTimelineRepository } from './timelineRepository.web';
import { DesktopDeviceSnapshot, mergePairedDeviceSnapshot, MultiSourceDeviceSnapshot } from './deviceSync';
import { desktopDayResultsToRecord, reconstructDesktopActivity } from '../reconstruction/desktopActivityEngine';

const at = '2026-10-01T12:00:00Z';
const device = (id: string, role: DeviceRecord['role'] = 'work'): DeviceRecord => ({ id, role, deviceClass: 'computer', platform: 'windows', label: id, createdAt: at, updatedAt: at });
const collector = (id: string): CollectorRecord => ({ id: `collector-${id}`, deviceId: id, source: 'desktop', provider: 'atira_windows_companion', label: 'Windows', createdAt: at, updatedAt: at });
const observation = (id: string, deviceId = 'peer'): RawObservation => ({ id, deviceId, collectorId: collector(deviceId).id, source: 'desktop', kind: 'desktop_foreground', startedAt: '2026-10-01T11:00:00Z', endedAt: at, capturedAt: at, quality: 1, payload: { application: 'EXCEL', activityState: 'active' } });
function snapshot(ids = ['peer-observation']): DesktopDeviceSnapshot { return { version: 1, device: device('peer'), collector: collector('peer'), observations: ids.map((id) => observation(id)) }; }
function state() { return { devices: [device('local', 'personal')], collectors: [collector('local')], observations: [observation('local-observation', 'local')], patternRecords: [] as { observationIds: string[] }[] }; }
const incoming = (sequence = 1, data = snapshot()) => ({ pairId: 'pair', sequence, snapshot: data });

describe('authenticated device snapshot merge', () => {
  it('keeps two computers separate and is idempotent across repeated/older files', () => {
    const first = mergePairedDeviceSnapshot(state(), incoming()); expect(first.imported).toBe(1); expect(first.state.devices.map((item) => item.id)).toEqual(['local', 'peer']);
    expect(mergePairedDeviceSnapshot(first.state, incoming()).replay).toBe(true);
    const next = mergePairedDeviceSnapshot(first.state, incoming(2, snapshot(['peer-observation', 'second'])));
    expect(next.imported).toBe(1); expect(mergePairedDeviceSnapshot(next.state, incoming()).state.observations).toHaveLength(3);
  });
  it('authoritative deletion affects only the sender and prunes removed pattern lineage', () => {
    const first = mergePairedDeviceSnapshot(state(), incoming()).state;
    first.patternRecords = [{ observationIds: ['peer-observation'] }, { observationIds: ['local-observation'] }];
    const result = mergePairedDeviceSnapshot(first, incoming(2, snapshot([])));
    expect(result.deleted).toBe(1); expect(result.state.observations.map((item) => item.id)).toEqual(['local-observation']); expect(result.state.patternRecords).toEqual([{ observationIds: ['local-observation'] }]);
    expect(mergePairedDeviceSnapshot(result.state, incoming()).replay).toBe(true);
  });
  it('protects local roles, identities and collectors from remote replacement', () => {
    const first = mergePairedDeviceSnapshot(state(), incoming()).state; first.devices.find((item) => item.id === 'peer')!.role = 'mixed';
    expect(mergePairedDeviceSnapshot(first, incoming(2)).state.devices.find((item) => item.id === 'peer')?.role).toBe('mixed');
    expect(() => mergePairedDeviceSnapshot(state(), incoming(1, { ...snapshot(), device: device('local'), collector: collector('local'), observations: [] }))).toThrow(/locally registered/);
    const collision = snapshot(); collision.observations[0].id = 'local-observation'; expect(() => mergePairedDeviceSnapshot(state(), incoming(1, collision))).toThrow(/another device/);
  });
  it('rejects changed pairing identity and mixed-origin evidence', () => {
    const first = mergePairedDeviceSnapshot(state(), incoming()).state;
    expect(() => mergePairedDeviceSnapshot(first, incoming(2, { ...snapshot(), device: device('other') }))).toThrow(/identity/);
    const mixed = snapshot(); mixed.observations[0].source = 'health'; expect(() => mergePairedDeviceSnapshot(state(), incoming(1, mixed))).toThrow(/Mixed-origin/);
  });
  it('rejects rewriting immutable observations under an existing ID', () => {
    const first = mergePairedDeviceSnapshot(state(), incoming()).state;
    const changed = snapshot(); changed.observations[0].payload.application = 'NETFLIX';
    expect(() => mergePairedDeviceSnapshot(first, incoming(2, changed))).toThrow(/immutable/);
  });
  it('never resurrects recipient-deleted observations or forgotten devices', () => {
    const first = mergePairedDeviceSnapshot(state(), incoming()).state;
    const deleted = { ...first, observations: first.observations.filter((item) => item.deviceId !== 'peer'), deviceSyncDeletedObservationIds: ['peer-observation'] };
    expect(mergePairedDeviceSnapshot(deleted, incoming(2)).state.observations).toHaveLength(1);
    expect(() => mergePairedDeviceSnapshot({ ...first, deviceSyncSuppressedIds: ['peer'] }, incoming(2))).toThrow(/removed/);
  });
});

describe('Windows repository preparation', () => {
  it('preserves paired identities through collector refresh, schema migration and local deletion', async () => {
    const previous = globalThis.atiraDesktop; let stored: any = null;
    globalThis.atiraDesktop = { deviceSync: {}, repository: { read: async () => stored ? structuredClone(stored) : null, write: async (value: any) => { stored = structuredClone(value); } } } as any;
    try {
      const repository = getTimelineRepository(); await repository.initialize([]);
      await repository.upsertDevice(device('local', 'personal')); await repository.upsertCollector(collector('local')); await repository.appendObservations([observation('local-observation', 'local')]);
      await repository.mergePairedDeviceSnapshot!(incoming());
      const staleDay = desktopDayResultsToRecord(reconstructDesktopActivity(await repository.listObservations(), await repository.listDevices()));
      await repository.upsertDevice({ ...device('local'), role: undefined });
      // Undefined incoming role cannot erase explicit user context.
      expect((await repository.listDevices()).find((item) => item.id === 'local')?.role).toBe('personal');
      expect(await repository.reconcileLegacyDesktopIdentity(device('local'), collector('local'))).toBe(0);
      expect((await repository.listObservations({ deviceId: 'peer' }))).toHaveLength(1);
      stored.schemaVersion = 8; await repository.initialize([]); expect(stored.schemaVersion).toBe(10);
      expect(stored.deviceSyncCursors.pair.sequence).toBe(1);
      await repository.deleteObservations({ deviceId: 'peer' }); await repository.mergePairedDeviceSnapshot!(incoming(2)); expect(await repository.listObservations({ deviceId: 'peer' })).toEqual([]);
      // A poll that started before deletion cannot reinsert old derived totals.
      await repository.upsertDay(staleDay, { requiredDesktopObservationIds: ['local-observation', 'peer-observation'] });
      expect(await repository.listDays()).toEqual([]);
      await repository.removePairedDevice!('local'); expect(await repository.listObservations({ deviceId: 'local' })).toHaveLength(1);
      await repository.removePairedDevice!('peer'); await expect(repository.mergePairedDeviceSnapshot!(incoming(3))).rejects.toThrow(/removed/);
      expect((await repository.listDevices()).map((item) => item.id)).toContain('local');
      // Only fresh pairing + explicit restore consent allows this device back;
      // individually deleted observations stay deleted even then.
      const newPair = { ...incoming(1, snapshot(['peer-observation', 'fresh-observation'])), pairId: 'new-pair' };
      await repository.mergePairedDeviceSnapshot!(newPair, { restoreRemovedDevice: true });
      expect((await repository.listObservations({ deviceId: 'peer' })).map((item) => item.id)).toEqual(['fresh-observation']);
    } finally { globalThis.atiraDesktop = previous; }
  });
  it('still migrates only explicitly legacy Windows observations', async () => {
    const previous = globalThis.atiraDesktop; let stored: any = { schemaVersion: 9, days: [], observations: [], corrections: [], collectorStatuses: [], locationSegments: [], devices: [], collectors: [], activityRules: [], patternRecords: [] };
    globalThis.atiraDesktop = { repository: { read: async () => stored ? structuredClone(stored) : null, write: async (value: any) => { stored = structuredClone(value); } } } as any;
    try {
      const repository = getTimelineRepository(); await repository.initialize([]);
      await repository.upsertDevice(device('legacy-desktop-device')); await repository.upsertDevice(device('peer'));
      await repository.upsertCollector(collector('peer')); await repository.appendObservations([observation('legacy', 'legacy-desktop-device'), observation('peer-observation')]);
      expect(await repository.reconcileLegacyDesktopIdentity(device('local'), collector('local'))).toBe(1);
      expect((await repository.listObservations({ deviceId: 'peer' }))).toHaveLength(1);
      expect((await repository.listObservations({ deviceId: 'local' }))).toHaveLength(1);
    } finally { globalThis.atiraDesktop = previous; }
  });

  it('merges Protocol v2 multi-source phone snapshots (Health, Location stays, Mobile apps, Place labels, Focus config) cleanly into desktop state', () => {
    const iphone: DeviceRecord = { id: 'iphone-1', deviceClass: 'phone', platform: 'ios', label: 'iPhone', role: 'personal', createdAt: at, updatedAt: at };
    const collectors: CollectorRecord[] = [
      { id: 'ios-apps', deviceId: iphone.id, source: 'phone', provider: 'ios_device_activity_monitor', label: 'iPhone apps', createdAt: at, updatedAt: at },
      { id: 'ios-hk', deviceId: iphone.id, source: 'health', provider: 'apple_healthkit', label: 'Apple Health', createdAt: at, updatedAt: at },
    ];
    const v2: MultiSourceDeviceSnapshot = {
      version: 2,
      device: iphone,
      collectors,
      observations: [
        { id: 'ph-1', deviceId: iphone.id, collectorId: 'ios-apps', source: 'phone', kind: 'app_foreground', startedAt: '2026-10-01T10:00:00Z', endedAt: '2026-10-01T10:25:00Z', capturedAt: '2026-10-01T10:25:00Z', quality: 0.85, payload: { application: 'Instagram', activityState: 'active' } },
        { id: 'hk-1', deviceId: iphone.id, collectorId: 'ios-hk', source: 'health', kind: 'health_sample', startedAt: '2026-10-01T10:10:00Z', capturedAt: '2026-10-01T10:10:00Z', quality: 0.95, payload: { metric: 'heart_rate', bpm: 71 } },
      ],
      locationSegments: [
        { id: 'seg-1', dayId: '2026-10-01', kind: 'stay', startedAt: '2026-10-01T09:00:00Z', endedAt: '2026-10-01T11:00:00Z', durationMinutes: 120, distanceMetres: 0, confidence: 0.95, sampleCount: 10, origin: 'real', points: [] },
      ],
      placeLabels: { 'place-1': 'Home', 'place-3': 'Gym' },
      iosFocusConfig: { authorizationState: 'approved', linkedSlots: [], schedules: [], activeSession: null, updatedAt: '2026-10-01T13:00:00Z' },
    };

    const initial = { ...state(), locationSegments: [], placeLabels: { 'place-1': 'My Flat' } };
    const merged = mergePairedDeviceSnapshot(initial, { pairId: 'pair-ios', sequence: 1, snapshot: v2 });
    expect(merged.imported).toBe(2);
    expect(merged.state.observations).toHaveLength(3); // 1 local Windows + 2 iPhone
    expect(merged.state.locationSegments).toHaveLength(1);
    // Local place label override ('My Flat') preserved while new label ('Gym') added!
    expect(merged.state.placeLabels).toEqual({ 'place-1': 'My Flat', 'place-3': 'Gym' });
    expect(merged.state.iosFocusConfig?.authorizationState).toBe('approved');
  });
});
