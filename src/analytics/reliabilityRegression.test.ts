// Regression guards for the six defects independently reproduced in the audit.
// Uses synthetic data and a fake repository bridge; never reads or writes the user's store.
import { describe, expect, it } from 'vitest';
import { DesktopSessionizer } from '../../desktop/collector/sessionizer.mjs';
import { buildDigitalAudit } from './digitalAuditEngine';
import { normalizeDigitalSessions } from '../reconstruction/digitalSessionNormalizer';
import { getTimelineRepository } from '../data/timelineRepository.web';
import type { RawObservation } from '../data/contracts';

function observation(id: string, start: string, seconds: number, application = 'Code'): RawObservation {
  const startedAt = new Date(start).toISOString();
  const endedAt = new Date(Date.parse(startedAt) + seconds * 1000).toISOString();
  return { id, source: 'desktop', deviceId: 'audit-pc', kind: 'desktop_foreground', startedAt, endedAt, capturedAt: endedAt,
    quality: 1, payload: { application, activityState: 'active', interactiveSeconds: seconds, sampleCount: seconds / 5 } };
}

describe('2026-09-30 reliability regressions', () => {
  it('A1: excludes a twelve-hour sample outage from interactive foreground time', () => {
    const sessionizer = new DesktopSessionizer();
    const sample = (capturedAt: string, processName = 'Code') => ({ capturedAt, processName, state: 'active', idleSeconds: 0 });
    sessionizer.push(sample('2026-09-20T08:00:00Z'));
    sessionizer.push(sample('2026-09-20T08:00:05Z'));
    const beforeGap = sessionizer.push(sample('2026-09-20T20:00:00Z'))!;
    const result = sessionizer.push(sample('2026-09-20T20:00:05Z', 'Teams'))!;
    expect(beforeGap.payload.durationSeconds).toBe(5);
    expect(beforeGap.payload.followingUnobservedSeconds).toBe(43195);
    expect(result.payload.durationSeconds).toBe(5);
    expect(result.payload.interactiveSeconds).toBe(5);
  });

  it('A2: preserves a densely sampled seven-hour game', () => {
    const game = observation('game', '2026-09-20T22:00:00', 7 * 3600, 'League of Legends');
    expect(normalizeDigitalSessions([game], [], [])[0].durationSeconds).toBe(25200);
  });

  it('A3: splits a session across both local calendar days', () => {
    const audit = buildDigitalAudit([observation('midnight', '2026-09-20T23:30:00', 3600)], [], [], '7d', new Date('2026-09-21T12:00:00'));
    expect(audit.days.find(day => day.dayId === '2026-09-20')?.totalSeconds).toBe(1800);
    expect(audit.days.find(day => day.dayId === '2026-09-21')?.totalSeconds).toBe(1800);
  });

  it('A4: splits a session across both hourly buckets', () => {
    const audit = buildDigitalAudit([observation('hour', '2026-09-20T11:30:00', 3600)], [], [], '7d', new Date('2026-09-20T14:00:00'));
    expect(audit.hours[11].totalSeconds).toBe(1800);
    expect(audit.hours[12].totalSeconds).toBe(1800);
  });

  it('A5: preserves simultaneous whole-state repository mutations', async () => {
    let stored: any = null;
    const previous = globalThis.atiraDesktop;
    globalThis.atiraDesktop = { repository: {
      read: async () => stored == null ? null : structuredClone(stored),
      write: async (state: any) => { stored = structuredClone(state); },
    }} as any;
    try {
      const repository = getTimelineRepository();
      await repository.initialize([]);
      const device = (id: string) => ({ id, deviceClass: 'computer' as const, platform: 'windows' as const, label: id,
        createdAt: '2026-01-01T00:00:00Z', updatedAt: '2026-01-01T00:00:00Z' });
      await Promise.all([repository.upsertDevice(device('first')), repository.upsertDevice(device('second'))]);
      expect(await repository.listDevices()).toHaveLength(2);
    } finally { globalThis.atiraDesktop = previous; }
  });
});
