import { describe, expect, it } from 'vitest';
import { RawObservation } from '../data/contracts';
import { decideAdaptiveLocation } from './adaptiveLocationPolicy';

const now = new Date('2026-10-01T12:00:00Z');
function fix(minutesAgo: number, latitude = 51, accuracyMetres = 10, speed: number | null = 0): RawObservation {
  const at = new Date(now.getTime() - minutesAgo * 60_000).toISOString();
  return { id: `${minutesAgo}-${latitude}`, source: 'location', kind: 'location_sample', startedAt: at, capturedAt: at, quality: 1,
    payload: { latitude, longitude: 0, accuracyMetres, speedMetresPerSecond: speed, mocked: false, captureMethod: 'fresh' } };
}
describe('adaptive background location requests', () => {
  it('starts balanced and recovers when there is no recent evidence', () => {
    expect(decideAdaptiveLocation([], now)).toMatchObject({ mode: 'recovering', accuracy: 'balanced', foregroundPrecisionUseful: true });
    expect(decideAdaptiveLocation([fix(20), fix(10)], now).mode).toBe('recovering');
  });
  it('reduces request intensity after a genuinely sampled stationary chain', () => {
    expect(decideAdaptiveLocation([fix(10), fix(5), fix(0)], now)).toMatchObject({ mode: 'resting', accuracy: 'low', distanceInterval: 200, deferredUpdatesInterval: 300000 });
    expect(decideAdaptiveLocation([fix(10), fix(0)], now).mode).toBe('recovering');
  });
  it('increases collection for credible displacement, accounting for accuracy circles', () => {
    expect(decideAdaptiveLocation([fix(2), fix(0, 51.004)], now)).toMatchObject({ mode: 'moving', accuracy: 'balanced', distanceInterval: 25 });
    expect(decideAdaptiveLocation([fix(2, 51, 250), fix(0, 51.004, 250)], now).mode).toBe('recovering');
  });
  it('holds movement briefly to avoid switching modes at each traffic light', () => {
    expect(decideAdaptiveLocation([fix(10), fix(8, 51.004), fix(4, 51.004), fix(0, 51.004)], now)).toMatchObject({ mode: 'moving', reason: 'movement_hysteresis' });
    expect(decideAdaptiveLocation([fix(15), fix(10), fix(5), fix(0)], now).mode).toBe('resting');
  });
  it('does not infer travel across a gap, from duplicate fixes, or impossible jumps', () => {
    expect(decideAdaptiveLocation([fix(10), fix(0, 51.004)], now).mode).toBe('recovering');
    expect(decideAdaptiveLocation([fix(0), fix(0)], now).mode).toBe('recovering');
    expect(decideAdaptiveLocation([fix(2), fix(0, 53)], now).mode).toBe('recovering');
  });
  it('ignores mock, cached, future, invalid and excessively coarse points', () => {
    const bad = [fix(-1), fix(0, NaN), fix(0, 51, 1000), { ...fix(0), payload: { ...fix(0).payload, mocked: true } }, { ...fix(0), payload: { ...fix(0).payload, captureMethod: 'cached' } }];
    expect(decideAdaptiveLocation([...bad, fix(10)], now).mode).toBe('recovering');
  });
  it('cannot pool two devices even if their timestamps match', () => {
    expect(decideAdaptiveLocation([fix(10), fix(5), fix(0), { ...fix(0), deviceId: 'another-phone' }], now).mode).toBe('recovering');
  });
  it('does not call speed alone displacement; negative speed is unknown, not movement', () => {
    expect(decideAdaptiveLocation([fix(10, 51, 10, 4), fix(5, 51, 10, 4), fix(0, 51, 10, 4)], now).mode).toBe('recovering');
    expect(decideAdaptiveLocation([fix(10, 51, 10, -1), fix(5, 51, 10, -1), fix(0, 51, 10, -1)], now).mode).toBe('resting');
  });
});
