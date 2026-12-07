import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('react-native', () => ({ Linking: { openURL: vi.fn() } }));
import { inspectDesktopCollectionControl, inspectDesktopCollector, syncDesktopObservations } from './desktopCollectorClient';
import { TimelineRepository } from '../data/contracts';

const original = globalThis.atiraDesktop;
afterEach(() => { globalThis.atiraDesktop = original; });

function bridge(lastSampleAt: string, lastError: string | null = null, samplerRunning = true) {
  globalThis.atiraDesktop = { collector: {
    status: async () => ({ paused: false, running: true, launchAtLogin: false }),
    request: async () => ({ running: true, samplerRunning, samplingIntervalMs: 5000, startedAt: '2026-01-01T00:00:00Z',
      currentSession: { application: 'EXCEL', state: 'active', lastSampleAt }, storage: { lastError },
      device: { label: 'Test PC' }, privacy: { windowTitles: false } }),
  }} as any;
}

describe('collector heartbeat truthfulness', () => {
  it('handles unavailable controls and rejects future or missing sample times', async () => {
    for (const at of ['', 'invalid', new Date(Date.now() + 60000).toISOString()]) {
      bridge(at); expect((await inspectDesktopCollector()).operationalState).toBe('unknown');
    }
    bridge(new Date().toISOString());
    globalThis.atiraDesktop!.collector.status = async () => { throw new Error('IPC disconnected'); };
    expect(await inspectDesktopCollectionControl()).toMatchObject({ available: false, running: false });
  });
  it('a reachable server with stale sampling is not collecting', async () => {
    bridge('2026-01-01T00:00:00Z');
    const status = await inspectDesktopCollector();
    expect(status.operationalState).toBe('unknown');
    expect(status.updatedAt).toBe('2026-01-01T00:00:00Z');
  });
  it('recent samples are live only if the sampler runs and storage succeeds', async () => {
    bridge(new Date().toISOString());
    expect((await inspectDesktopCollector()).operationalState).toBe('collecting');
    bridge(new Date().toISOString(), 'disk full');
    expect((await inspectDesktopCollector()).operationalState).toBe('unknown');
    bridge(new Date().toISOString(), null, false);
    expect((await inspectDesktopCollector()).operationalState).toBe('unknown');
  });
});

describe('per-device collector import', () => {
  it('uses only the local watermark and preserves declared label and role', async () => {
    const at = new Date().toISOString(); const device = { id: 'local', deviceClass: 'computer', platform: 'windows', label: 'Windows', createdAt: at, updatedAt: at };
    const collector = { id: 'local-collector', deviceId: 'local', source: 'desktop', provider: 'atira_windows_companion', label: 'Windows', createdAt: at, updatedAt: at };
    const paths: string[] = []; const queries: any[] = []; const upsert = vi.fn();
    globalThis.atiraDesktop = { collector: { status: async () => ({ paused: false, running: true, launchAtLogin: false }), request: async (path: string) => {
      paths.push(path); return path === '/health' ? { device, collector, running: true, samplingIntervalMs: 5000, privacy: { windowTitles: false }, currentSession: { lastSampleAt: at } } : { device, collector, observations: [], nextCursor: null };
    } } } as any;
    const repository = { listObservations: async (query: any) => { queries.push(query); return query.deviceId === 'local' ? [{ capturedAt: '2026-09-01T10:00:00Z', startedAt: '2026-09-01T09:00:00Z' }] : [{ capturedAt: '2026-10-01T20:00:00Z' }]; }, listDevices: async () => [{ ...device, label: 'Personal laptop', role: 'personal' }], upsertDevice: upsert, upsertCollector: vi.fn(), reconcileLegacyDesktopIdentity: vi.fn(), getDiagnostics: async () => ({ observationCount: 1 }), appendObservations: vi.fn(), upsertCollectorStatus: vi.fn() } as unknown as TimelineRepository;
    await syncDesktopObservations(repository);
    expect(queries[0]).toEqual({ source: 'desktop', deviceId: 'local' });
    expect(paths.find((path) => path.startsWith('/observations'))).toContain('2026-09-01T09%3A55%3A00.000Z');
    expect(upsert).toHaveBeenCalledWith(expect.objectContaining({ label: 'Personal laptop', role: 'personal' }));
  });
});
