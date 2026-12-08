import { describe, expect, it } from 'vitest';
import { IosMonitorEvent, reconstructIosThresholdEvents } from './iosThresholdEngine';

const deviceId = 'iphone-1';
const collectorId = 'ios-monitor-1';
const windowStart = '2026-10-10T18:00:00.000Z';
const windowEnd = '2026-10-10T21:00:00.000Z';
const now = new Date('2026-10-10T22:00:00.000Z');

function threshold(appLabel: string, thresholdMinutes: number, firedAt: string, start = windowStart, end = windowEnd): IosMonitorEvent {
  return {
    kind: 'threshold_reached',
    deviceId,
    collectorId,
    windowId: `win-${start.slice(11, 13)}`,
    windowStartAt: start,
    windowEndAt: end,
    appId: appLabel.toLowerCase(),
    appLabel,
    thresholdMinutes,
    firedAt,
  };
}

function heartbeat(start: string, end: string): IosMonitorEvent {
  return {
    kind: 'interval_start',
    deviceId,
    collectorId,
    windowId: `win-${start.slice(11, 13)}`,
    windowStartAt: start,
    windowEndAt: end,
    firedAt: start,
  };
}

describe('iOS DeviceActivityMonitor threshold reconstruction', () => {
  it('promotes tightly spaced consecutive rungs into a continuous bounded episode', () => {
    const events: IosMonitorEvent[] = [
      heartbeat(windowStart, windowEnd),
      threshold('Instagram', 5, '2026-10-10T18:25:00.000Z'),
      threshold('Instagram', 10, '2026-10-10T18:30:10.000Z'),
      threshold('Instagram', 20, '2026-10-10T18:40:20.000Z'),
    ];
    const result = reconstructIosThresholdEvents(events, now);
    expect(result.observations).toHaveLength(1);
    expect(result.observations[0].payload.application).toBe('Instagram');
    expect(result.observations[0].payload.durationSeconds).toBe(1200);
    expect(result.observations[0].payload.temporalPrecision).toBe('bounded_interval');
    expect(result.observations[0].quality).toBe(0.85);
    expect(result.observations[0].startedAt).toBe('2026-10-10T18:20:20.000Z');
  });

  it('keeps an isolated rung as an honest cumulative approximation rather than a fake exact block', () => {
    const result = reconstructIosThresholdEvents([threshold('Duolingo', 5, '2026-10-10T19:45:00.000Z')], now);
    expect(result.observations).toHaveLength(1);
    expect(result.observations[0].payload.temporalPrecision).toBe('approximate_cluster');
    expect(result.observations[0].quality).toBe(0.68);
    expect(result.observations[0].payload.durationSeconds).toBe(300);
  });

  it('discards immediate phantom fires caused by iOS daemon bugs and deduplicates retries', () => {
    const events: IosMonitorEvent[] = [
      threshold('TikTok', 5, '2026-10-10T18:00:02.000Z'), // phantom fire 2s after window start
      threshold('TikTok', 5, '2026-10-10T18:15:00.000Z'),
      threshold('TikTok', 5, '2026-10-10T18:15:05.000Z'), // duplicate retry
    ];
    const result = reconstructIosThresholdEvents(events, now);
    expect(result.discardedPhantomCount).toBe(1);
    expect(result.observations).toHaveLength(1);
    expect(result.observations[0].endedAt).toBe('2026-10-10T18:15:00.000Z');
  });

  it('separates fragmented sessions within the same 3-hour window without double-counting minutes', () => {
    const events: IosMonitorEvent[] = [
      threshold('Instagram', 5, '2026-10-10T18:15:00.000Z'),
      // 90 minutes later, a separate 10m burst triggers 10m and 15m
      threshold('Instagram', 10, '2026-10-10T19:45:00.000Z'),
      threshold('Instagram', 15, '2026-10-10T19:50:15.000Z'),
    ];
    const result = reconstructIosThresholdEvents(events, now);
    expect(result.observations).toHaveLength(2);
    expect(result.observations[0].payload.durationSeconds).toBe(300);
    expect(result.observations[0].payload.temporalPrecision).toBe('approximate_cluster');
    expect(result.observations[1].payload.durationSeconds).toBe(600);
    expect(result.observations[1].payload.temporalPrecision).toBe('bounded_interval');
  });

  it('detects silent daemon outages from missing 3-hour interval heartbeats', () => {
    const events: IosMonitorEvent[] = [
      heartbeat('2026-10-10T06:00:00.000Z', '2026-10-10T09:00:00.000Z'),
      // 9-hour gap without heartbeats
      heartbeat('2026-10-10T18:00:00.000Z', '2026-10-10T21:00:00.000Z'),
    ];
    const result = reconstructIosThresholdEvents(events, now);
    expect(result.silentDaemonGapCount).toBe(1);
    expect(result.coverageWindows.some((w) => w.status === 'silent_daemon_gap')).toBe(true);
  });
});
