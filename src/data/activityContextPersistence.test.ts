import { describe, expect, it } from 'vitest';
import { buildDayReadout } from '../analytics/dayReadout';
import type { DeviceRecord, RawObservation } from './contracts';
import { purposeContextRule } from './activityContext';
import { getTimelineRepository } from './timelineRepository.web';

describe('persisted optional usual-purpose context', () => {
  it('reloads, reinterprets one computer only, and resets without rewriting evidence', async () => {
    let stored: any = null;
    const previousBridge = globalThis.atiraDesktop;
    globalThis.atiraDesktop = { repository: { read: async () => stored == null ? null : structuredClone(stored), write: async (s: any) => { stored = structuredClone(s); } } } as any;
    try {
      const repository = getTimelineRepository(); await repository.initialize([]);
      const devices: DeviceRecord[] = ['personal', 'work'].map((id) => ({ id, label: id, platform: 'windows', deviceClass: 'computer', createdAt: '', updatedAt: '' }));
      for (const d of devices) await repository.upsertDevice(d);
      const observations: RawObservation[] = devices.map((d) => ({ id: d.id, deviceId: d.id, source: 'desktop', kind: 'browser_foreground', quality: 1, startedAt: '2026-10-10T09:00:00Z', endedAt: '2026-10-10T10:00:00Z', capturedAt: '2026-10-10T10:00:00Z', payload: { domain: 'chatgpt.com', browser: 'chrome', activityState: 'active', sampleCount: 720 } }));
      await repository.appendObservations(observations);
      const now = new Date('2026-10-11T12:00:00Z');
      const answer = purposeContextRule('personal', 'web:chatgpt.com', 'work', []);
      await repository.upsertDigitalActivityRule({ ...answer, id: 'purpose', createdAt: now.toISOString(), updatedAt: now.toISOString() });
      await getTimelineRepository().initialize([]);
      const saved = await getTimelineRepository().listDigitalActivityRules();
      const readout = buildDayReadout(await repository.listObservations(), devices, saved, '2026-10-10', now);
      expect(readout.devices.find((d) => d.deviceId === 'personal')?.declaredWorkSeconds).toBe(3600);
      expect(readout.devices.find((d) => d.deviceId === 'work')?.workSeconds).toBe(0);
      await repository.deleteDigitalActivityRule('purpose');
      expect(buildDayReadout(await repository.listObservations(), devices, await repository.listDigitalActivityRules(), '2026-10-10', now).devices.every((d) => d.workSeconds === 0)).toBe(true);
      expect(await repository.listObservations()).toEqual(observations);
    } finally { globalThis.atiraDesktop = previousBridge; }
  });
});
