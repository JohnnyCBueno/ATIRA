import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { AppState, Platform } from 'react-native';
import { CollectorStatus, TimelineRepository } from '../data/contracts';
import { captureFreshThenCached, LocationCaptureUnavailableError } from './locationCapture';
import { locationToObservation } from './locationObservations';
import { ATIRA_BACKGROUND_LOCATION_TASK } from './locationTaskName';
import { initialAdaptiveLocationDecision } from './adaptiveLocationPolicy';
import { adaptiveLocationOptions } from './adaptiveLocationOptions';
import { captureBoundedLocationWatch } from './boundedLocationWatch';

const FRESH_LOCATION_TIMEOUT_MS = 12_000;
const MAX_CACHED_LOCATION_AGE_MS = 5 * 60 * 1000;
const MAX_CACHED_LOCATION_ACCURACY_METRES = 250;

export async function inspectLocationCollector(): Promise<CollectorStatus> {
  const now = new Date().toISOString();
  const servicesEnabled = await Location.hasServicesEnabledAsync();
  if (!servicesEnabled) {
    return { source: 'location', state: 'temporarily_unavailable', detail: 'Device location services are switched off.', operationalState: 'offline', expectedHeartbeatSeconds: 900, backfillState: 'not_supported', updatedAt: now };
  }
  const [foregroundPermission, backgroundPermission, backgroundUpdatesStarted] = await Promise.all([
    Location.getForegroundPermissionsAsync(),
    Location.getBackgroundPermissionsAsync(),
    Location.hasStartedLocationUpdatesAsync(ATIRA_BACKGROUND_LOCATION_TASK),
  ]);
  if (foregroundPermission.status === 'granted' && backgroundPermission.status === 'granted' && backgroundUpdatesStarted) {
    return {
      source: 'location',
      state: 'available_full',
      detail: 'Background location is registered; actual sample delivery must be checked separately.',
      operationalState: 'collecting',
      expectedHeartbeatSeconds: 900,
      backfillState: 'not_supported',
      updatedAt: now,
    };
  }
  if (foregroundPermission.status === 'granted') {
    return { source: 'location', state: 'available_limited', detail: 'Foreground location is allowed; continuous collection is not running.', operationalState: 'unknown', expectedHeartbeatSeconds: 900, backfillState: 'not_supported', updatedAt: now };
  }
  if (foregroundPermission.status === 'denied' && !foregroundPermission.canAskAgain) {
    return { source: 'location', state: 'permission_denied', detail: 'Location is blocked in system settings.', operationalState: 'unknown', expectedHeartbeatSeconds: 900, backfillState: 'not_supported', updatedAt: now };
  }
  return { source: 'location', state: 'permission_required', detail: 'Tap to store one real location observation locally.', operationalState: 'unknown', expectedHeartbeatSeconds: 900, backfillState: 'not_supported', updatedAt: now };
}

export async function captureCurrentLocation(repository: TimelineRepository): Promise<CollectorStatus> {
  const permission = await Location.requestForegroundPermissionsAsync();
  const now = new Date().toISOString();
  if (permission.status !== 'granted') {
    const status: CollectorStatus = {
      source: 'location',
      state: permission.canAskAgain ? 'permission_required' : 'permission_denied',
      detail: permission.canAskAgain ? 'Location was not allowed.' : 'Location is blocked in system settings.',
      operationalState: 'unknown',
      expectedHeartbeatSeconds: 900,
      backfillState: 'not_supported',
      updatedAt: now,
    };
    await repository.upsertCollectorStatus(status);
    return status;
  }

  try {
    const capture = await captureFreshThenCached({
      getFresh: () => captureBoundedLocationWatch<Location.LocationObject>({
        start: (onValue, onError) => Location.watchPositionAsync({ accuracy: Location.Accuracy.High, distanceInterval: 0 }, onValue, onError),
        accept: (value) => Number.isFinite(value.timestamp) && value.timestamp <= Date.now() && Date.now() - value.timestamp <= 60_000
          && value.coords.accuracy !== null && value.coords.accuracy >= 0 && value.coords.accuracy <= 100
          && Number.isFinite(value.coords.latitude) && Math.abs(value.coords.latitude) <= 90
          && Number.isFinite(value.coords.longitude) && Math.abs(value.coords.longitude) <= 180,
        onCancel: (cancel) => {
          const handle = AppState.addEventListener('change', (state) => { if (state !== 'active') cancel(); });
          if (Platform.OS !== 'web' && AppState.currentState !== 'active') cancel();
          return handle;
        },
        timeoutMs: FRESH_LOCATION_TIMEOUT_MS,
      }),
      getCached: () => Location.getLastKnownPositionAsync({
        maxAge: MAX_CACHED_LOCATION_AGE_MS,
        requiredAccuracy: MAX_CACHED_LOCATION_ACCURACY_METRES,
      }),
      timeoutMs: FRESH_LOCATION_TIMEOUT_MS,
    });
    const observation = locationToObservation(capture.value, capture.method);
    await repository.appendObservations([observation]);
    const status: CollectorStatus = {
      source: 'location',
      state: 'available_limited',
      detail: capture.method === 'fresh'
        ? 'One fresh location sample was stored locally. Background collection remains off.'
        : 'A recent cached location sample was stored because a fresh fix was unavailable.',
      lastObservedAt: observation.startedAt,
      lastSyncedAt: new Date().toISOString(),
      operationalState: 'unknown',
      expectedHeartbeatSeconds: 900,
      backfillState: 'not_supported',
      updatedAt: new Date().toISOString(),
    };
    await repository.upsertCollectorStatus(status);
    return status;
  } catch (cause) {
    const detail = cause instanceof LocationCaptureUnavailableError
      ? cause.message
      : 'ATIRA could not read location from this device. Please try again.';
    const status: CollectorStatus = {
      source: 'location',
      state: 'temporarily_unavailable',
      detail,
      operationalState: 'offline',
      expectedHeartbeatSeconds: 900,
      backfillState: 'not_supported',
      updatedAt: new Date().toISOString(),
    };
    await repository.upsertCollectorStatus(status);
    throw new Error(detail, { cause });
  }
}

export async function startBackgroundLocation(repository: TimelineRepository): Promise<CollectorStatus> {
  const now = new Date().toISOString();
  if (Platform.OS === 'web' || !(await TaskManager.isAvailableAsync())) {
    const status: CollectorStatus = {
      source: 'location',
      state: 'unsupported_device',
      detail: 'Continuous background location requires an ATIRA development build.',
      operationalState: 'unknown',
      expectedHeartbeatSeconds: 900,
      backfillState: 'not_supported',
      updatedAt: now,
    };
    await repository.upsertCollectorStatus(status);
    return status;
  }

  const foreground = await Location.requestForegroundPermissionsAsync();
  if (foreground.status !== 'granted') return captureDeniedBackgroundStatus(repository, foreground.canAskAgain);
  const background = await Location.requestBackgroundPermissionsAsync();
  if (background.status !== 'granted') return captureDeniedBackgroundStatus(repository, background.canAskAgain);

  await Location.startLocationUpdatesAsync(ATIRA_BACKGROUND_LOCATION_TASK, adaptiveLocationOptions(initialAdaptiveLocationDecision()));
  const status: CollectorStatus = {
    source: 'location',
    state: 'available_full',
    detail: 'Adaptive background location is registered. Actual delivery is controlled by the operating system.',
    operationalState: 'collecting',
    expectedHeartbeatSeconds: 900,
    backfillState: 'not_supported',
    updatedAt: now,
  };
  await repository.upsertCollectorStatus(status);
  return status;
}

async function captureDeniedBackgroundStatus(repository: TimelineRepository, canAskAgain: boolean) {
  const status: CollectorStatus = {
    source: 'location',
    state: canAskAgain ? 'permission_required' : 'permission_denied',
    detail: canAskAgain ? 'Background location was not allowed.' : 'Background location is blocked in system settings.',
    operationalState: 'unknown',
    expectedHeartbeatSeconds: 900,
    backfillState: 'not_supported',
    updatedAt: new Date().toISOString(),
  };
  await repository.upsertCollectorStatus(status);
  return status;
}
