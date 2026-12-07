import { beforeEach, describe, expect, it, vi } from 'vitest';
import { initialAdaptiveLocationDecision, decideAdaptiveLocation } from './adaptiveLocationPolicy';

const native = vi.hoisted(() => ({ started: vi.fn(), permission: vi.fn(), services: vi.fn(), options: vi.fn(), update: vi.fn() }));
vi.mock('expo-location', () => ({ Accuracy: { Low: 2, Balanced: 3, High: 4 }, hasStartedLocationUpdatesAsync: native.started,
  getBackgroundPermissionsAsync: native.permission, hasServicesEnabledAsync: native.services, startLocationUpdatesAsync: native.update }));
vi.mock('expo-task-manager', () => ({ getTaskOptionsAsync: native.options }));
import { adaptiveLocationOptions, applyAdaptiveLocationDecision } from './adaptiveLocationOptions';

beforeEach(() => {
  vi.resetAllMocks(); native.started.mockResolvedValue(true); native.permission.mockResolvedValue({ status: 'granted' }); native.services.mockResolvedValue(true);
  native.options.mockResolvedValue(adaptiveLocationOptions(initialAdaptiveLocationDecision())); native.update.mockResolvedValue(undefined);
});
describe('Expo adaptive location adapter', () => {
  it('does not re-register unchanged settings on every delivery', async () => {
    await expect(applyAdaptiveLocationDecision(initialAdaptiveLocationDecision())).resolves.toBe('unchanged');
    expect(native.update).not.toHaveBeenCalled();
  });
  it('never restarts stopped, permission-revoked or disabled collection', async () => {
    native.started.mockResolvedValue(false); await expect(applyAdaptiveLocationDecision(initialAdaptiveLocationDecision())).resolves.toBe('stopped');
    native.started.mockResolvedValue(true); native.permission.mockResolvedValue({ status: 'denied' }); await expect(applyAdaptiveLocationDecision(initialAdaptiveLocationDecision())).resolves.toBe('stopped');
    native.permission.mockResolvedValue({ status: 'granted' }); native.services.mockResolvedValue(false); await expect(applyAdaptiveLocationDecision(initialAdaptiveLocationDecision())).resolves.toBe('stopped');
    expect(native.update).not.toHaveBeenCalled(); expect(native.options).not.toHaveBeenCalled();
  });
  it('changes background requests without enabling unbounded high accuracy or hiding privacy indicators', async () => {
    const now = new Date('2026-10-01T12:00:00Z');
    const stationary = [10, 5, 0].map((minute) => ({ id: `${minute}`, source: 'location' as const, kind: 'location_sample' as const,
      startedAt: new Date(now.getTime() - minute * 60000).toISOString(), capturedAt: now.toISOString(), quality: 1,
      payload: { latitude: 51, longitude: 0, accuracyMetres: 10 } }));
    await expect(applyAdaptiveLocationDecision(decideAdaptiveLocation(stationary, now))).resolves.toBe('applied');
    expect(native.update.mock.calls[0][1]).toMatchObject({ accuracy: 2, showsBackgroundLocationIndicator: true, pausesUpdatesAutomatically: false, deferredUpdatesDistance: 0 });
  });
});
