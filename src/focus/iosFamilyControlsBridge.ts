import { Platform } from 'react-native';
import type { ActiveFocusSession, IosAuthorizationState, NativeDeviceActivityPlan } from './iosFocusModel';

export interface FamilyControlsCapability {
  supported: boolean;
  platform: string;
  authorizationState: IosAuthorizationState;
  detail: string;
}

export interface IosFamilyControlsBridge {
  getCapability(): Promise<FamilyControlsCapability>;
  requestAuthorization(): Promise<IosAuthorizationState>;
  syncPlan(plan: NativeDeviceActivityPlan): Promise<{ synced: boolean; detail: string }>;
  applySession(session: ActiveFocusSession | null): Promise<{ applied: boolean; detail: string }>;
}

/**
 * Clean boundary between ATIRA's portable Focus & App-Linking UI and Block 4's
 * native Swift FamilyControls / DeviceActivityCenter / ManagedSettings module.
 *
 * On Windows, Web, and Android this stays honest: users can plan and persist
 * their linked app slots and Focus schedules immediately, while enforcement
 * activates automatically on iPhone once the native Swift module is linked.
 */
export function getIosFamilyControlsBridge(): IosFamilyControlsBridge {
  const nativeBridge = (globalThis as { atiraIosFamilyControls?: IosFamilyControlsBridge }).atiraIosFamilyControls;
  if (Platform.OS === 'ios' && nativeBridge) return nativeBridge;

  const isIosWithoutModule = Platform.OS === 'ios';
  const detail = isIosWithoutModule
    ? 'Native Apple Family Controls module is not linked in this build yet. Your app slots and Focus schedules are saved locally and ready for the iOS Dev Client.'
    : 'Planning mode on desktop — your linked iPhone apps and Focus schedules are saved locally and will sync straight to iPhone Family Controls once paired.';

  return {
    async getCapability() {
      return {
        supported: false,
        platform: Platform.OS,
        authorizationState: 'not_available_on_platform',
        detail,
      };
    },
    async requestAuthorization() {
      return 'not_available_on_platform';
    },
    async syncPlan() {
      return { synced: false, detail };
    },
    async applySession() {
      return { applied: false, detail };
    },
  };
}
