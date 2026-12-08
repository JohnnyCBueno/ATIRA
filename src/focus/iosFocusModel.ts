export type IosAuthorizationState = 'not_available_on_platform' | 'not_determined' | 'approved' | 'denied';
export type LinkedAppSlotKind = 'app' | 'category_catchall';
export type LinkedAppIntent = 'habit_watch' | 'work_focus' | 'wind_down' | 'neutral';
export type FocusEnforcementMode = 'shield_block' | 'gentle_nudge';

export interface PassiveWindowSpec {
  id: string;
  label: string;
  startHour: number;
  endHour: number;
}

/**
 * 8 repeating 3-hour daily windows — uses 8 of Apple's 20 DeviceActivityCenter
 * schedule slots, leaving 12 slots free for user Focus & App Control schedules.
 */
export const IOS_PASSIVE_WINDOWS: readonly PassiveWindowSpec[] = [
  { id: 'win-00', label: '00:00–03:00', startHour: 0, endHour: 3 },
  { id: 'win-03', label: '03:00–06:00', startHour: 3, endHour: 6 },
  { id: 'win-06', label: '06:00–09:00', startHour: 6, endHour: 9 },
  { id: 'win-09', label: '09:00–12:00', startHour: 9, endHour: 12 },
  { id: 'win-12', label: '12:00–15:00', startHour: 12, endHour: 15 },
  { id: 'win-15', label: '15:00–18:00', startHour: 15, endHour: 18 },
  { id: 'win-18', label: '18:00–21:00', startHour: 18, endHour: 21 },
  { id: 'win-21', label: '21:00–24:00', startHour: 21, endHour: 24 },
];

export const APPLE_MAX_DEVICE_ACTIVITY_SCHEDULES = 20;
export const MAX_INDIVIDUAL_IOS_APP_SLOTS = 12;
export const MAX_FOCUS_SCHEDULES = APPLE_MAX_DEVICE_ACTIVITY_SCHEDULES - IOS_PASSIVE_WINDOWS.length; // 12
export const DEFAULT_THRESHOLD_LADDER_MINUTES: readonly number[] = [5, 10, 20, 35, 60, 90, 120];

export interface LinkedIosAppSlot {
  id: string;
  label: string;
  kind: LinkedAppSlotKind;
  intent: LinkedAppIntent;
  /** True once Apple's native FamilyActivityPicker binds an opaque ApplicationToken on iPhone. */
  pickerBound: boolean;
  thresholdLadderMinutes: number[];
  createdAt: string;
}

export interface FocusSchedule {
  id: string;
  name: string;
  enabled: boolean;
  mode: FocusEnforcementMode;
  /** 0 = Sun, 1 = Mon, ..., 6 = Sat */
  days: number[];
  /** Minutes from local midnight (0..1439) */
  startMinute: number;
  /** Minutes from local midnight (0..1439); may be less than startMinute for overnight windows */
  endMinute: number;
  targetSlotIds: string[];
  dailyBudgetMinutes?: number;
}

export interface ActiveFocusSession {
  id: string;
  scheduleId?: string;
  label: string;
  mode: FocusEnforcementMode;
  targetSlotIds: string[];
  startedAt: string;
  endsAt: string;
}

export interface IosFocusConfig {
  authorizationState: IosAuthorizationState;
  linkedSlots: LinkedIosAppSlot[];
  schedules: FocusSchedule[];
  activeSession: ActiveFocusSession | null;
  updatedAt: string;
}

export interface ScheduleBudgetSummary {
  passiveScheduleCount: number;
  activeFocusScheduleCount: number;
  totalUsedSchedules: number;
  appleHardLimit: number;
  remainingFocusSlots: number;
  withinAppleLimit: boolean;
}

export interface NativeDeviceActivityPlan {
  passiveWindows: readonly PassiveWindowSpec[];
  thresholdLadderMinutes: readonly number[];
  linkedSlotIds: string[];
  boundSlotCount: number;
  focusSchedules: FocusSchedule[];
  budget: ScheduleBudgetSummary;
}

export const STARTER_APP_SUGGESTIONS: readonly { label: string; intent: LinkedAppIntent }[] = [
  { label: 'Instagram', intent: 'habit_watch' },
  { label: 'YouTube', intent: 'wind_down' },
  { label: 'TikTok', intent: 'habit_watch' },
  { label: 'X / Twitter', intent: 'habit_watch' },
  { label: 'Reddit', intent: 'wind_down' },
  { label: 'WhatsApp', intent: 'neutral' },
  { label: 'Slack', intent: 'work_focus' },
  { label: 'Safari', intent: 'neutral' },
  { label: 'Spotify', intent: 'neutral' },
  { label: 'Netflix', intent: 'wind_down' },
  { label: 'LinkedIn', intent: 'work_focus' },
  { label: 'News', intent: 'habit_watch' },
];

export function createDefaultIosFocusConfig(now = new Date()): IosFocusConfig {
  const updatedAt = now.toISOString();
  return {
    authorizationState: 'not_determined',
    linkedSlots: [],
    schedules: [
      {
        id: 'focus-deep-work',
        name: 'Deep work',
        enabled: false,
        mode: 'shield_block',
        days: [1, 2, 3, 4, 5],
        startMinute: 9 * 60,
        endMinute: 12 * 60,
        targetSlotIds: [],
      },
      {
        id: 'focus-wind-down',
        name: 'Evening wind-down',
        enabled: false,
        mode: 'gentle_nudge',
        days: [0, 1, 2, 3, 4, 5, 6],
        startMinute: 22 * 60,
        endMinute: 7 * 60,
        targetSlotIds: [],
        dailyBudgetMinutes: 20,
      },
    ],
    activeSession: null,
    updatedAt,
  };
}

export function normalizeSlotId(label: string, kind: LinkedAppSlotKind = 'app'): string {
  if (kind === 'category_catchall') return 'ios-slot:catchall';
  const slug = label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `ios-slot:${slug || 'app'}`;
}

export function addLinkedIosAppSlot(
  config: IosFocusConfig,
  input: { label: string; kind?: LinkedAppSlotKind; intent?: LinkedAppIntent; pickerBound?: boolean },
  now = new Date(),
): { config: IosFocusConfig; error?: string } {
  const kind = input.kind ?? 'app';
  const label = kind === 'category_catchall' ? (input.label.trim() || 'Other apps (catch-all)') : input.label.trim();
  if (!label) return { config, error: 'Enter an app name first.' };

  const id = normalizeSlotId(label, kind);
  if (config.linkedSlots.some((slot) => slot.id === id)) {
    return { config, error: `${label} is already linked.` };
  }

  const individualCount = config.linkedSlots.filter((slot) => slot.kind === 'app').length;
  if (kind === 'app' && individualCount >= MAX_INDIVIDUAL_IOS_APP_SLOTS) {
    return {
      config,
      error: `ATIRA links up to ${MAX_INDIVIDUAL_IOS_APP_SLOTS} individual iPhone apps so every 3-hour threshold ladder stays crisp and battery-light.`,
    };
  }

  const nextSlot: LinkedIosAppSlot = {
    id,
    label,
    kind,
    intent: input.intent ?? 'habit_watch',
    pickerBound: input.pickerBound ?? false,
    thresholdLadderMinutes: [...DEFAULT_THRESHOLD_LADDER_MINUTES],
    createdAt: now.toISOString(),
  };

  return {
    config: {
      ...config,
      linkedSlots: [...config.linkedSlots, nextSlot],
      updatedAt: now.toISOString(),
    },
  };
}

export function removeLinkedIosAppSlot(config: IosFocusConfig, slotId: string, now = new Date()): IosFocusConfig {
  return {
    ...config,
    linkedSlots: config.linkedSlots.filter((slot) => slot.id !== slotId),
    schedules: config.schedules.map((schedule) => ({
      ...schedule,
      targetSlotIds: schedule.targetSlotIds.filter((id) => id !== slotId),
    })),
    activeSession: config.activeSession
      ? {
          ...config.activeSession,
          targetSlotIds: config.activeSession.targetSlotIds.filter((id) => id !== slotId),
        }
      : null,
    updatedAt: now.toISOString(),
  };
}

export function computeScheduleBudget(config: IosFocusConfig): ScheduleBudgetSummary {
  const passiveScheduleCount = IOS_PASSIVE_WINDOWS.length;
  const activeFocusScheduleCount = config.schedules.filter((s) => s.enabled).length;
  const totalUsedSchedules = passiveScheduleCount + activeFocusScheduleCount;
  const remainingFocusSlots = Math.max(0, APPLE_MAX_DEVICE_ACTIVITY_SCHEDULES - totalUsedSchedules);
  return {
    passiveScheduleCount,
    activeFocusScheduleCount,
    totalUsedSchedules,
    appleHardLimit: APPLE_MAX_DEVICE_ACTIVITY_SCHEDULES,
    remainingFocusSlots,
    withinAppleLimit: totalUsedSchedules <= APPLE_MAX_DEVICE_ACTIVITY_SCHEDULES,
  };
}

export function upsertFocusSchedule(
  config: IosFocusConfig,
  schedule: FocusSchedule,
  now = new Date(),
): { config: IosFocusConfig; error?: string } {
  const name = schedule.name.trim();
  if (!name) return { config, error: 'Give this Focus schedule a short name.' };
  if (schedule.days.length === 0) return { config, error: 'Choose at least one day of the week.' };
  if (schedule.startMinute === schedule.endMinute) return { config, error: 'Start and end times must be different.' };

  const exists = config.schedules.some((item) => item.id === schedule.id);
  const nextSchedules = exists
    ? config.schedules.map((item) => (item.id === schedule.id ? { ...schedule, name } : item))
    : [...config.schedules, { ...schedule, name }];

  const nextConfig: IosFocusConfig = {
    ...config,
    schedules: nextSchedules,
    updatedAt: now.toISOString(),
  };

  const budget = computeScheduleBudget(nextConfig);
  if (!budget.withinAppleLimit) {
    return {
      config,
      error: `iOS allows up to ${MAX_FOCUS_SCHEDULES} active Focus schedules alongside ATIRA's 8 passive windows. Pause one schedule before enabling another.`,
    };
  }
  return { config: nextConfig };
}

export function deleteFocusSchedule(config: IosFocusConfig, scheduleId: string, now = new Date()): IosFocusConfig {
  return {
    ...config,
    schedules: config.schedules.filter((s) => s.id !== scheduleId),
    activeSession: config.activeSession?.scheduleId === scheduleId ? null : config.activeSession,
    updatedAt: now.toISOString(),
  };
}

export function startQuickFocusSession(
  config: IosFocusConfig,
  input: { label: string; durationMinutes: number; mode: FocusEnforcementMode; targetSlotIds: string[] },
  now = new Date(),
): IosFocusConfig {
  const durationMinutes = Math.max(5, Math.min(240, Math.round(input.durationMinutes)));
  const endsAt = new Date(now.getTime() + durationMinutes * 60_000).toISOString();
  return {
    ...config,
    activeSession: {
      id: `session-${now.getTime()}`,
      label: input.label.trim() || 'Focus session',
      mode: input.mode,
      targetSlotIds: [...new Set(input.targetSlotIds)],
      startedAt: now.toISOString(),
      endsAt,
    },
    updatedAt: now.toISOString(),
  };
}

export function endActiveFocusSession(config: IosFocusConfig, now = new Date()): IosFocusConfig {
  if (!config.activeSession) return config;
  return {
    ...config,
    activeSession: null,
    updatedAt: now.toISOString(),
  };
}

export function isSessionActiveAt(session: ActiveFocusSession | null, now = new Date()): boolean {
  if (!session) return false;
  const endMs = Date.parse(session.endsAt);
  return Number.isFinite(endMs) && endMs > now.getTime();
}

export function isScheduleActiveAt(schedule: FocusSchedule, date = new Date()): boolean {
  if (!schedule.enabled) return false;
  const day = date.getDay();
  const minute = date.getHours() * 60 + date.getMinutes();
  if (schedule.startMinute < schedule.endMinute) {
    return schedule.days.includes(day) && minute >= schedule.startMinute && minute < schedule.endMinute;
  }
  // Overnight wrap (e.g. 22:00 -> 07:00): after startMinute on scheduled day, OR before endMinute the morning after
  const previousDay = (day + 6) % 7;
  return (schedule.days.includes(day) && minute >= schedule.startMinute)
    || (schedule.days.includes(previousDay) && minute < schedule.endMinute);
}

export function formatMinuteOfDay(minute: number): string {
  const normalized = ((Math.round(minute) % 1440) + 1440) % 1440;
  return `${String(Math.floor(normalized / 60)).padStart(2, '0')}:${String(normalized % 60).padStart(2, '0')}`;
}

export function formatScheduleDays(days: number[]): string {
  const sorted = [...new Set(days)].sort((a, b) => a - b);
  if (sorted.length === 7) return 'Every day';
  if (sorted.join(',') === '1,2,3,4,5') return 'Weekdays';
  if (sorted.join(',') === '0,6') return 'Weekends';
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return sorted.map((d) => names[d] ?? '').filter(Boolean).join(' · ');
}

export function buildNativeDeviceActivityPlan(config: IosFocusConfig): NativeDeviceActivityPlan {
  const activeSchedules = config.schedules.filter((s) => s.enabled).slice(0, MAX_FOCUS_SCHEDULES);
  return {
    passiveWindows: IOS_PASSIVE_WINDOWS,
    thresholdLadderMinutes: DEFAULT_THRESHOLD_LADDER_MINUTES,
    linkedSlotIds: config.linkedSlots.map((slot) => slot.id),
    boundSlotCount: config.linkedSlots.filter((slot) => slot.pickerBound).length,
    focusSchedules: activeSchedules,
    budget: computeScheduleBudget(config),
  };
}
