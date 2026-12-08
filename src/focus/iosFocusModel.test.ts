import { describe, expect, it } from 'vitest';
import {
  addLinkedIosAppSlot,
  APPLE_MAX_DEVICE_ACTIVITY_SCHEDULES,
  buildNativeDeviceActivityPlan,
  computeScheduleBudget,
  createDefaultIosFocusConfig,
  deleteFocusSchedule,
  endActiveFocusSession,
  formatMinuteOfDay,
  formatScheduleDays,
  IOS_PASSIVE_WINDOWS,
  isScheduleActiveAt,
  isSessionActiveAt,
  MAX_FOCUS_SCHEDULES,
  MAX_INDIVIDUAL_IOS_APP_SLOTS,
  removeLinkedIosAppSlot,
  startQuickFocusSession,
  upsertFocusSchedule,
} from './iosFocusModel';

const now = new Date('2026-12-07T10:00:00.000Z');

describe('iOS App-Linking and Focus model', () => {
  it('allocates exactly 8 passive 3-hour windows and reserves 12 Focus slots under Apple’s 20-schedule cap', () => {
    expect(IOS_PASSIVE_WINDOWS).toHaveLength(8);
    expect(MAX_FOCUS_SCHEDULES).toBe(12);
    expect(IOS_PASSIVE_WINDOWS.length + MAX_FOCUS_SCHEDULES).toBe(APPLE_MAX_DEVICE_ACTIVITY_SCHEDULES);
  });

  it('caps individual linked apps at 12 while allowing 1 catch-all category slot', () => {
    let config = createDefaultIosFocusConfig(now);
    for (let i = 1; i <= MAX_INDIVIDUAL_IOS_APP_SLOTS; i++) {
      const res = addLinkedIosAppSlot(config, { label: `App ${i}`, intent: 'habit_watch' }, now);
      expect(res.error).toBeUndefined();
      config = res.config;
    }

    // 13th individual app is rejected
    const overflow = addLinkedIosAppSlot(config, { label: 'App 13' }, now);
    expect(overflow.error).toContain('12');
    expect(overflow.config.linkedSlots).toHaveLength(12);

    // 1 catch-all category slot is still permitted
    const catchAll = addLinkedIosAppSlot(config, { label: 'Other social apps', kind: 'category_catchall' }, now);
    expect(catchAll.error).toBeUndefined();
    expect(catchAll.config.linkedSlots).toHaveLength(13);

    // Duplicate app is rejected
    const dup = addLinkedIosAppSlot(catchAll.config, { label: 'App 1' }, now);
    expect(dup.error).toContain('already linked');
  });

  it('cleans up schedule and active-session references when a linked app slot is removed', () => {
    let config = createDefaultIosFocusConfig(now);
    config = addLinkedIosAppSlot(config, { label: 'Instagram', intent: 'habit_watch' }, now).config;
    config = addLinkedIosAppSlot(config, { label: 'YouTube', intent: 'wind_down' }, now).config;
    const instaId = config.linkedSlots[0].id;
    const ytId = config.linkedSlots[1].id;

    config = upsertFocusSchedule(config, {
      ...config.schedules[0],
      enabled: true,
      targetSlotIds: [instaId, ytId],
    }, now).config;
    config = startQuickFocusSession(config, {
      label: 'Deep work',
      durationMinutes: 45,
      mode: 'shield_block',
      targetSlotIds: [instaId, ytId],
    }, now);

    const updated = removeLinkedIosAppSlot(config, instaId, now);
    expect(updated.linkedSlots.map((s) => s.id)).toEqual([ytId]);
    expect(updated.schedules[0].targetSlotIds).toEqual([ytId]);
    expect(updated.activeSession?.targetSlotIds).toEqual([ytId]);
  });

  it('enforces Apple’s 20-schedule hard limit across passive + active Focus schedules', () => {
    let config = createDefaultIosFocusConfig(now);
    config = { ...config, schedules: [] };

    for (let i = 1; i <= MAX_FOCUS_SCHEDULES; i++) {
      const res = upsertFocusSchedule(config, {
        id: `sched-${i}`,
        name: `Focus ${i}`,
        enabled: true,
        mode: 'shield_block',
        days: [1, 2, 3, 4, 5],
        startMinute: 9 * 60,
        endMinute: 10 * 60,
        targetSlotIds: [],
      }, now);
      expect(res.error).toBeUndefined();
      config = res.config;
    }

    const budget = computeScheduleBudget(config);
    expect(budget.totalUsedSchedules).toBe(20);
    expect(budget.remainingFocusSlots).toBe(0);
    expect(budget.withinAppleLimit).toBe(true);

    // 13th enabled Focus schedule is blocked cleanly
    const overflow = upsertFocusSchedule(config, {
      id: 'sched-13',
      name: 'One too many',
      enabled: true,
      mode: 'gentle_nudge',
      days: [1, 2, 3, 4, 5],
      startMinute: 14 * 60,
      endMinute: 15 * 60,
      targetSlotIds: [],
    }, now);
    expect(overflow.error).toContain('12');

    // Deleting a schedule frees a slot
    const afterDelete = deleteFocusSchedule(config, 'sched-1', now);
    expect(computeScheduleBudget(afterDelete).remainingFocusSlots).toBe(1);
  });

  it('handles overnight wrap schedules and quick Focus session lifecycles accurately', () => {
    const overnight = {
      id: 'night',
      name: 'Wind-down',
      enabled: true,
      mode: 'gentle_nudge' as const,
      days: [1], // Monday night 22:00 -> Tuesday 07:00
      startMinute: 22 * 60,
      endMinute: 7 * 60,
      targetSlotIds: [],
    };
    // Monday 23:00 -> active
    expect(isScheduleActiveAt(overnight, new Date(2026, 11, 7, 23, 0))).toBe(true);
    // Tuesday 06:30 -> still active from Monday night!
    expect(isScheduleActiveAt(overnight, new Date(2026, 11, 8, 6, 30))).toBe(true);
    // Tuesday 07:30 -> ended
    expect(isScheduleActiveAt(overnight, new Date(2026, 11, 8, 7, 30))).toBe(false);
    // Sunday 23:00 -> not active
    expect(isScheduleActiveAt(overnight, new Date(2026, 11, 6, 23, 0))).toBe(false);

    let config = createDefaultIosFocusConfig(now);
    config = startQuickFocusSession(config, { label: 'Sprint', durationMinutes: 30, mode: 'shield_block', targetSlotIds: [] }, now);
    expect(isSessionActiveAt(config.activeSession, new Date(now.getTime() + 10 * 60_000))).toBe(true);
    expect(isSessionActiveAt(config.activeSession, new Date(now.getTime() + 31 * 60_000))).toBe(false);
    config = endActiveFocusSession(config, now);
    expect(config.activeSession).toBeNull();

    const plan = buildNativeDeviceActivityPlan(config);
    expect(plan.passiveWindows).toHaveLength(8);
    expect(formatMinuteOfDay(22 * 60 + 30)).toBe('22:30');
    expect(formatScheduleDays([1, 2, 3, 4, 5])).toBe('Weekdays');
  });
});
