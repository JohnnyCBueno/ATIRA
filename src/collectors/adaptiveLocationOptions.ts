import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { AdaptiveLocationDecision } from './adaptiveLocationPolicy';
import { ATIRA_BACKGROUND_LOCATION_TASK } from './locationTaskName';

export function adaptiveLocationOptions(decision: AdaptiveLocationDecision): Location.LocationTaskOptions {
  return { accuracy: decision.accuracy === 'low' ? Location.Accuracy.Low : Location.Accuracy.Balanced,
    distanceInterval: decision.distanceInterval, timeInterval: decision.timeInterval,
    deferredUpdatesDistance: decision.deferredUpdatesDistance, deferredUpdatesInterval: decision.deferredUpdatesInterval,
    // Pausing without an independently tested wake-up trigger can lose departure.
    pausesUpdatesAutomatically: false, showsBackgroundLocationIndicator: true,
    foregroundService: { notificationTitle: 'ATIRA is remembering your day',
      notificationBody: 'Location is processed into places and journeys on this device.', notificationColor: '#176B5B' } };
}

export async function applyAdaptiveLocationDecision(decision: AdaptiveLocationDecision): Promise<'applied' | 'unchanged' | 'stopped'> {
  const [started, permission, services] = await Promise.all([
    Location.hasStartedLocationUpdatesAsync(ATIRA_BACKGROUND_LOCATION_TASK), Location.getBackgroundPermissionsAsync(), Location.hasServicesEnabledAsync(),
  ]);
  if (!started || permission.status !== 'granted' || !services) return 'stopped';
  const next = adaptiveLocationOptions(decision);
  const current = await TaskManager.getTaskOptionsAsync<Location.LocationTaskOptions>(ATIRA_BACKGROUND_LOCATION_TASK);
  const keys = ['accuracy', 'distanceInterval', 'timeInterval', 'deferredUpdatesDistance', 'deferredUpdatesInterval'] as const;
  if (keys.every((key) => current[key] === next[key])) return 'unchanged';
  await Location.startLocationUpdatesAsync(ATIRA_BACKGROUND_LOCATION_TASK, next);
  return 'applied';
}
