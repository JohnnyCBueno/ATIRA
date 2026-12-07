import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import { getTimelineRepository } from '../data/timelineRepository';
import { processAdaptiveLocationBatch } from './adaptiveLocationRuntime';
import { applyAdaptiveLocationDecision } from './adaptiveLocationOptions';
import { ATIRA_BACKGROUND_LOCATION_TASK } from './locationTaskName';

interface BackgroundLocationData {
  locations: Location.LocationObject[];
}

if (Platform.OS !== 'web') {
  TaskManager.defineTask<BackgroundLocationData>(ATIRA_BACKGROUND_LOCATION_TASK, async ({ data, error }) => {
    try {
      const repository = getTimelineRepository();
      await repository.initialize([]);
      const now = new Date().toISOString();
      if (error) {
        await repository.upsertCollectorStatus({
          source: 'location',
          state: 'temporarily_unavailable',
          detail: 'The operating system reported a background location error. Collection needs checking on this device.',
          operationalState: 'offline',
          expectedHeartbeatSeconds: 900,
          backfillState: 'not_supported',
          updatedAt: now,
        });
        return;
      }
      await processAdaptiveLocationBatch(data?.locations ?? [], { repository, apply: applyAdaptiveLocationDecision, now: new Date(now) });
    } catch {
      // Never log raw background payloads or database errors that may contain
      // sensitive values. This marker is enough for a connected-device console.
      console.error('[ATIRA_BACKGROUND_LOCATION:persistence-failed]');
    }
  });
}
