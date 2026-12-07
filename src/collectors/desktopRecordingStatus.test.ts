import { describe, expect, it } from 'vitest';
import type { CollectorStatus, RawObservation } from '../data/contracts';
import { describeDesktopRecording, newestDesktopCapture, retainDesktopImportHistory } from './desktopRecordingStatus';

const now = '2026-10-11T12:00:00Z';
const controls = { available: true, paused: false };
const status = (patch: Partial<CollectorStatus> = {}): CollectorStatus => ({ source: 'desktop', state: 'available_full', detail: 'Running', operationalState: 'collecting', updatedAt: '2026-10-11T11:59:55Z', expectedHeartbeatSeconds: 30, lastSyncedAt: '2026-10-11T11:59:45Z', ...patch });
const observation = (patch: Partial<RawObservation> = {}): RawObservation => ({ id: 'one', source: 'desktop', kind: 'desktop_foreground', deviceId: 'pc', startedAt: '2026-10-01T10:00:00Z', endedAt: '2026-10-01T10:05:00Z', capturedAt: '2026-10-01T10:05:00Z', quality: 1, payload: { activityState: 'active', application: 'Word' }, ...patch });
const read = (s: CollectorStatus | undefined, control = controls) => describeDesktopRecording(s, control, [observation()], now);

describe('shared desktop recording truth', () => {
  it('requires both recent verified sampling and a successful import', () => {
    expect(read(status())).toMatchObject({ state: 'collecting', healthy: true, lastHeartbeatAt: '2026-10-11T11:59:55Z', lastImportAt: '2026-10-11T11:59:45Z' });
  });
  it('keeps idle sampling live even when the latest stored activity is old', () => {
    expect(read(status())).toMatchObject({ healthy: true, latestStoredAt: '2026-10-01T10:05:00Z' });
  });
  it('does not turn process availability or available_full capability into live proof', () => {
    expect(read(undefined).healthy).toBe(false);
    expect(read(status({ operationalState: undefined })).state).toBe('unverified');
    expect(read(status({ operationalState: 'unknown' })).healthy).toBe(false);
  });
  it('separates recent sampling from delayed or missing imports', () => {
    for (const lastSyncedAt of [undefined, '2026-10-11T11:57:00Z', 'invalid', '2026-10-12T12:00:00Z']) {
      expect(read(status({ lastSyncedAt }))).toMatchObject({ state: 'import_delayed', healthy: false });
    }
  });
  it('expires health independently of recent history or imports', () => {
    expect(read(status({ updatedAt: '2026-10-11T11:58:00Z' }))).toMatchObject({ state: 'stale', healthy: false });
  });
  it('rejects invalid and future health timestamps', () => {
    for (const updatedAt of ['invalid', '2026-10-11T12:01:00Z']) expect(read(status({ updatedAt })).state).toBe('stale');
  });
  it('distinguishes a current pause from a stale paused report', () => {
    expect(read(status({ operationalState: 'paused', state: 'missing_coverage' })).state).toBe('paused');
    expect(read(status(), { available: true, paused: true }).state).toBe('paused');
    expect(read(status({ operationalState: 'paused', updatedAt: '2026-10-01T12:00:00Z' })).state).toBe('stale');
  });
  it('uses runtime-specific offline instructions without presenting history as missing', () => {
    const s = status({ operationalState: 'offline', state: 'temporarily_unavailable' });
    expect(read(s).label).toBe('Collector offline');
    expect(read(s, { available: false, paused: false }).label).toBe('Not connected here');
    expect(read(s).lastImportAt).toBe('2026-10-11T11:59:45Z');
  });
  it('preserves the last successful import during failed health checks without upgrading their state', () => {
    const offline = status({ operationalState: 'offline', lastSyncedAt: undefined, lastObservedAt: undefined });
    const retained = retainDesktopImportHistory(offline, status({ lastObservedAt: '2026-10-01T10:05:00Z' }));
    expect(retained).toMatchObject({ operationalState: 'offline', lastSyncedAt: '2026-10-11T11:59:45Z', lastObservedAt: '2026-10-01T10:05:00Z' });
    expect(read(retained).healthy).toBe(false);
    expect(retainDesktopImportHistory(status({ lastSyncedAt: now }), retained).lastSyncedAt).toBe(now);
  });
  it('does not carry metadata between unrelated sources or mutate source records', () => {
    const s = status({ lastSyncedAt: undefined });
    expect(retainDesktopImportHistory(s, status({ source: 'health' }))).toBe(s);
    retainDesktopImportHistory(s, status()); expect(s.lastSyncedAt).toBeUndefined();
  });
});

describe('latest usable desktop capture', () => {
  it('ignores mock, future, low-quality, invalid and non-desktop captures', () => {
    const records = [observation(), observation({ capturedAt: now, source: 'health' }), observation({ capturedAt: now, payload: { mocked: true } }), observation({ capturedAt: now, quality: .2 }), observation({ capturedAt: now, quality: NaN }), observation({ capturedAt: 'invalid' }), observation({ capturedAt: '2026-10-12T12:00:00Z' })];
    expect(newestDesktopCapture(records, Date.parse(now))).toBe('2026-10-01T10:05:00Z');
  });
  it('compares actual instants, not lexicographic timestamps, with optional device scope', () => {
    const records = [observation({ capturedAt: '2026-10-11T12:00:00+02:00', deviceId: 'work' }), observation({ capturedAt: '2026-10-11T11:00:00Z' })];
    expect(newestDesktopCapture(records, Date.parse(now))).toBe('2026-10-11T11:00:00Z');
    expect(newestDesktopCapture(records, Date.parse(now), 'work')).toBe('2026-10-11T12:00:00+02:00');
    expect(newestDesktopCapture(records, Date.parse(now), 'other')).toBeUndefined();
    expect(newestDesktopCapture([observation({ deviceId: undefined })], Date.parse(now), 'legacy-desktop-device')).toBeDefined();
  });
});
