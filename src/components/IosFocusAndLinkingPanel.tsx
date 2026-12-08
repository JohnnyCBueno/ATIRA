import { useEffect, useMemo, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';
import {
  addLinkedIosAppSlot,
  computeScheduleBudget,
  deleteFocusSchedule,
  endActiveFocusSession,
  FocusEnforcementMode,
  FocusSchedule,
  formatMinuteOfDay,
  formatScheduleDays,
  IOS_PASSIVE_WINDOWS,
  IosFocusConfig,
  isSessionActiveAt,
  LinkedAppIntent,
  MAX_INDIVIDUAL_IOS_APP_SLOTS,
  removeLinkedIosAppSlot,
  STARTER_APP_SUGGESTIONS,
  startQuickFocusSession,
  upsertFocusSchedule,
} from '../focus/iosFocusModel';
import { FamilyControlsCapability, getIosFamilyControlsBridge } from '../focus/iosFamilyControlsBridge';
import { colours, createAppStyles, radius, useTheme } from '../theme';

interface Props {
  config: IosFocusConfig;
  onSaveConfig: (next: IosFocusConfig) => Promise<void> | void;
}

const INTENT_ORDER: LinkedAppIntent[] = ['habit_watch', 'work_focus', 'wind_down', 'neutral'];
const INTENT_META: Record<LinkedAppIntent, { label: string; bg: string; color: string }> = {
  habit_watch: { label: 'Habit watch', bg: colours.amberSoft, color: '#8A641E' },
  work_focus: { label: 'Protect focus', bg: colours.mossSoft, color: colours.moss },
  wind_down: { label: 'Wind-down', bg: '#E7EBF5', color: '#455A8A' },
  neutral: { label: 'Observe only', bg: colours.surfaceMuted, color: colours.inkSoft },
};

const QUICK_SESSIONS: { label: string; minutes: number; defaultMode: FocusEnforcementMode }[] = [
  { label: 'Deep work', minutes: 25, defaultMode: 'shield_block' },
  { label: 'Flow block', minutes: 45, defaultMode: 'shield_block' },
  { label: 'Wind-down', minutes: 60, defaultMode: 'gentle_nudge' },
];

const DAY_PRESETS: { label: string; days: number[] }[] = [
  { label: 'Weekdays', days: [1, 2, 3, 4, 5] },
  { label: 'Every day', days: [0, 1, 2, 3, 4, 5, 6] },
  { label: 'Weekends', days: [0, 6] },
];

const TIME_PRESETS: { label: string; startMinute: number; endMinute: number }[] = [
  { label: '09:00–12:00', startMinute: 9 * 60, endMinute: 12 * 60 },
  { label: '14:00–17:00', startMinute: 14 * 60, endMinute: 17 * 60 },
  { label: '22:00–07:00', startMinute: 22 * 60, endMinute: 7 * 60 },
];

export function IosFocusAndLinkingPanel({ config, onSaveConfig }: Props) {
  const { palette, mode } = useTheme();
  const [capability, setCapability] = useState<FamilyControlsCapability | null>(null);
  const [customAppName, setCustomAppName] = useState('');
  const [quickMode, setQuickMode] = useState<FocusEnforcementMode>('shield_block');
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [showNewSchedule, setShowNewSchedule] = useState(false);
  const [newName, setNewName] = useState('');
  const [newMode, setNewMode] = useState<FocusEnforcementMode>('shield_block');
  const [newDays, setNewDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [newTimeIdx, setNewTimeIdx] = useState(0);
  const [nowTick, setNowTick] = useState(() => Date.now());

  useEffect(() => {
    let active = true;
    void getIosFamilyControlsBridge().getCapability().then((cap) => {
      if (active) setCapability(cap);
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!config.activeSession) return undefined;
    const timer = setInterval(() => setNowTick(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [config.activeSession]);

  const budget = useMemo(() => computeScheduleBudget(config), [config]);
  const individualSlots = useMemo(() => config.linkedSlots.filter((s) => s.kind === 'app'), [config.linkedSlots]);
  const catchAllSlot = useMemo(() => config.linkedSlots.find((s) => s.kind === 'category_catchall') ?? null, [config.linkedSlots]);
  const sessionLive = isSessionActiveAt(config.activeSession, new Date(nowTick));
  const remainingMinutes = sessionLive && config.activeSession
    ? Math.max(1, Math.ceil((Date.parse(config.activeSession.endsAt) - nowTick) / 60_000))
    : 0;

  const commit = async (next: IosFocusConfig) => {
    setFeedbackError(null);
    await onSaveConfig(next);
  };

  const handleToggleStarterApp = (label: string, intent: LinkedAppIntent) => {
    const existing = config.linkedSlots.find((s) => s.kind === 'app' && s.label.toLowerCase() === label.toLowerCase());
    if (existing) {
      void commit(removeLinkedIosAppSlot(config, existing.id));
      return;
    }
    const result = addLinkedIosAppSlot(config, { label, intent });
    if (result.error) {
      setFeedbackError(result.error);
      return;
    }
    void commit(result.config);
  };

  const handleAddCustomApp = () => {
    const result = addLinkedIosAppSlot(config, { label: customAppName, intent: 'habit_watch' });
    if (result.error) {
      setFeedbackError(result.error);
      return;
    }
    setCustomAppName('');
    void commit(result.config);
  };

  const handleToggleCatchAll = () => {
    if (catchAllSlot) {
      void commit(removeLinkedIosAppSlot(config, catchAllSlot.id));
      return;
    }
    const result = addLinkedIosAppSlot(config, {
      label: 'Other apps (catch-all category)',
      kind: 'category_catchall',
      intent: 'neutral',
    });
    if (!result.error) void commit(result.config);
  };

  const handleCycleIntent = (slotId: string) => {
    const nextSlots = config.linkedSlots.map((slot) => {
      if (slot.id !== slotId) return slot;
      const nextIntent = INTENT_ORDER[(INTENT_ORDER.indexOf(slot.intent) + 1) % INTENT_ORDER.length];
      return { ...slot, intent: nextIntent };
    });
    void commit({ ...config, linkedSlots: nextSlots, updatedAt: new Date().toISOString() });
  };

  const handleStartQuickSession = (label: string, minutes: number) => {
    const defaultTargets = config.linkedSlots
      .filter((s) => s.intent !== 'neutral')
      .map((s) => s.id);
    const targetSlotIds = defaultTargets.length > 0 ? defaultTargets : config.linkedSlots.map((s) => s.id);
    const next = startQuickFocusSession(config, { label, durationMinutes: minutes, mode: quickMode, targetSlotIds });
    void commit(next);
  };

  const handleUpdateSchedule = (schedule: FocusSchedule) => {
    const result = upsertFocusSchedule(config, schedule);
    if (result.error) {
      setFeedbackError(result.error);
      return;
    }
    void commit(result.config);
  };

  const handleToggleScheduleApp = (schedule: FocusSchedule, slotId: string) => {
    const exists = schedule.targetSlotIds.includes(slotId);
    const targetSlotIds = exists
      ? schedule.targetSlotIds.filter((id) => id !== slotId)
      : [...schedule.targetSlotIds, slotId];
    handleUpdateSchedule({ ...schedule, targetSlotIds });
  };

  const handleCreateSchedule = () => {
    const preset = TIME_PRESETS[newTimeIdx] ?? TIME_PRESETS[0];
    const schedule: FocusSchedule = {
      id: `focus-custom-${Date.now()}`,
      name: newName.trim() || 'Custom focus',
      enabled: true,
      mode: newMode,
      days: newDays,
      startMinute: preset.startMinute,
      endMinute: preset.endMinute,
      targetSlotIds: config.linkedSlots.filter((s) => s.intent !== 'neutral').map((s) => s.id),
    };
    const result = upsertFocusSchedule(config, schedule);
    if (result.error) {
      setFeedbackError(result.error);
      return;
    }
    setNewName('');
    setShowNewSchedule(false);
    void commit(result.config);
  };

  return (
    <View style={styles.root}>
      {/* Honest platform & Apple 20-schedule budget banner */}
      <View style={[styles.heroCard, { backgroundColor: mode === 'dark' ? '#121822' : '#172320', borderWidth: 1, borderColor: mode === 'dark' ? palette.lineStrong : 'transparent' }]}>
        <View style={styles.heroTopRow}>
          <Text style={[styles.heroEyebrow, { color: palette.moss }]}>IPHONE · FOCUS & APP CONTROLS</Text>
          <View style={[styles.statusPill, { backgroundColor: capability?.supported ? palette.moss : 'rgba(255,255,255,0.08)' }]}>
            <Text style={[styles.statusPillText, capability?.supported && styles.statusPillTextLive]}>
              {capability?.supported ? 'IPHONE CONNECTED' : 'PLANNING MODE · SYNCS TO IPHONE'}
            </Text>
          </View>
        </View>
        <Text style={styles.heroTitle}>Link your apps once. Protect your attention on autopilot.</Text>
        <Text style={styles.heroBody}>
          {capability?.detail ?? 'Link your top 8–12 habit-shaping iPhone apps in-app (zero Shortcuts), then pair passive 3-hour learning windows with optional Focus shields and wind-down nudges.'}
        </Text>

        {/* Visual Apple 20-schedule budget meter */}
        <View style={styles.budgetBox}>
          <View style={styles.budgetHeader}>
            <Text style={styles.budgetLabel}>iOS DeviceActivity budget</Text>
            <Text style={styles.budgetCount}>{budget.totalUsedSchedules} / {budget.appleHardLimit} slots used · {budget.remainingFocusSlots} free</Text>
          </View>
          <View style={styles.budgetTrack}>
            <View style={[styles.budgetPassiveFill, { width: `${(budget.passiveScheduleCount / budget.appleHardLimit) * 100}%`, backgroundColor: palette.moss }]} />
            <View style={[styles.budgetFocusFill, { width: `${(budget.activeFocusScheduleCount / budget.appleHardLimit) * 100}%`, backgroundColor: palette.coral }]} />
          </View>
          <View style={styles.budgetLegend}>
            <Text style={styles.budgetLegendItem}>● {budget.passiveScheduleCount} passive 3-hour windows ({IOS_PASSIVE_WINDOWS[0].label}…)</Text>
            <Text style={styles.budgetLegendItemFocus}>● {budget.activeFocusScheduleCount} active Focus schedule{budget.activeFocusScheduleCount === 1 ? '' : 's'}</Text>
          </View>
        </View>
      </View>

      {feedbackError && (
        <View style={[styles.errorBox, { backgroundColor: palette.coralSoft, borderColor: palette.coral }]}>
          <Text accessibilityRole="alert" style={[styles.errorText, { color: palette.coral }]}>{feedbackError}</Text>
        </View>
      )}

      {/* 1. Quick Focus Session (real ManagedSettings utility) */}
      <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.line }]}>
        <View style={styles.cardHeader}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.kicker, { color: palette.moss }]}>INSTANT FOCUS</Text>
            <Text style={[styles.cardTitle, { color: palette.ink }]}>Start a quiet block now</Text>
          </View>
          <View style={[styles.modeSwitch, { backgroundColor: palette.surfaceMuted }]}>
            {(['shield_block', 'gentle_nudge'] as const).map((m) => {
              const selected = quickMode === m;
              return (
                <Pressable
                  key={m}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => setQuickMode(m)}
                  style={[styles.modePill, selected && { backgroundColor: palette.ink }]}
                >
                  <Text style={[styles.modePillText, { color: selected ? palette.canvas : palette.inkSoft }]}>
                    {m === 'shield_block' ? 'Shield' : 'Nudge'}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>

        {sessionLive && config.activeSession ? (
          <View style={[styles.liveSessionBox, { backgroundColor: mode === 'dark' ? '#131D22' : '#172320', borderWidth: 1, borderColor: palette.moss }]}>
            <View style={{ flex: 1 }}>
              <Text style={[styles.liveSessionKicker, { color: palette.moss }]}>
                {config.activeSession.mode === 'shield_block' ? 'SHIELD ACTIVE' : 'GENTLE NUDGE ACTIVE'} · {remainingMinutes}m LEFT
              </Text>
              <Text style={styles.liveSessionTitle}>{config.activeSession.label}</Text>
              <Text style={styles.liveSessionDetail}>
                {config.activeSession.targetSlotIds.length > 0
                  ? `Covering ${config.activeSession.targetSlotIds.length} linked app${config.activeSession.targetSlotIds.length === 1 ? '' : 's'} until ${new Date(config.activeSession.endsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`
                  : 'Link apps below to target specific distractions during Focus blocks.'}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              onPress={() => void commit(endActiveFocusSession(config))}
              style={styles.endSessionButton}
            >
              <Text style={styles.endSessionText}>End early</Text>
            </Pressable>
          </View>
        ) : (
          <View style={styles.quickRow}>
            {QUICK_SESSIONS.map((preset) => (
              <Pressable
                key={preset.label}
                accessibilityRole="button"
                onPress={() => handleStartQuickSession(preset.label, preset.minutes)}
                style={[styles.quickButton, { backgroundColor: palette.mossSoft, borderColor: palette.lineStrong }]}
              >
                <Text style={[styles.quickMinutes, { color: palette.moss }]}>{preset.minutes}m</Text>
                <Text style={[styles.quickLabel, { color: palette.ink }]}>{preset.label}</Text>
              </Pressable>
            ))}
          </View>
        )}
      </View>

      {/* 2. In-App iPhone App-Linking Onboarding Ritual */}
      <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.line }]}>
        <View style={styles.cardHeader}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.kicker, { color: palette.moss }]}>STEP 1 · IN-APP IPHONE SETUP</Text>
            <Text style={[styles.cardTitle, { color: palette.ink }]}>Pick your top 8–12 habit-shaping apps</Text>
          </View>
          <View style={[styles.slotBadge, { backgroundColor: palette.mossSoft }]}>
            <Text style={[styles.slotBadgeText, { color: palette.moss }]}>{individualSlots.length} / {MAX_INDIVIDUAL_IOS_APP_SLOTS}</Text>
          </View>
        </View>
        <Text style={[styles.cardSubtitle, { color: palette.inkSoft }]}>
          On iPhone, ATIRA binds each app privately through Apple’s FamilyActivityPicker — zero Shortcuts needed. Pick the apps that actually shape your energy, focus, or sleep.
        </Text>

        {/* Quick-pick starter chips */}
        <View style={styles.chipGrid}>
          {STARTER_APP_SUGGESTIONS.map((item) => {
            const linked = individualSlots.some((s) => s.label.toLowerCase() === item.label.toLowerCase());
            return (
              <Pressable
                key={item.label}
                accessibilityRole="button"
                accessibilityState={{ selected: linked }}
                onPress={() => handleToggleStarterApp(item.label, item.intent)}
                style={[styles.starterChip, { backgroundColor: linked ? palette.ink : palette.surfaceMuted, borderColor: linked ? palette.ink : palette.line }]}
              >
                <Text style={[styles.starterChipText, { color: linked ? palette.canvas : palette.ink }]}>
                  {linked ? `✓ ${item.label}` : `+ ${item.label}`}
                </Text>
              </Pressable>
            );
          })}
        </View>

        {/* Custom app input (zero forced categories) */}
        <View style={styles.customRow}>
          <TextInput
            value={customAppName}
            onChangeText={setCustomAppName}
            placeholder="Add any other iPhone app (e.g. Duolingo, Kindle, Strava)…"
            placeholderTextColor={palette.inkSoft}
            onSubmitEditing={handleAddCustomApp}
            style={[styles.textInput, { borderColor: palette.line, backgroundColor: palette.canvas, color: palette.ink }]}
          />
          <Pressable accessibilityRole="button" onPress={handleAddCustomApp} style={[styles.addButton, { backgroundColor: palette.ink }]}>
            <Text style={[styles.addButtonText, { color: palette.canvas }]}>Link app</Text>
          </Pressable>
        </View>

        {/* Optional 13th catch-all category slot */}
        <Pressable
          accessibilityRole="switch"
          accessibilityState={{ checked: Boolean(catchAllSlot) }}
          onPress={handleToggleCatchAll}
          style={[styles.catchAllRow, { borderColor: catchAllSlot ? palette.moss : palette.line, backgroundColor: catchAllSlot ? palette.mossSoft : palette.canvas }]}
        >
          <View style={{ flex: 1 }}>
            <Text style={[styles.catchAllTitle, { color: palette.ink }]}>Include 1 catch-all category slot</Text>
            <Text style={[styles.catchAllBody, { color: palette.inkSoft }]}>Captures background screen time outside your 12 individual apps without using extra schedules.</Text>
          </View>
          <Text style={[styles.catchAllStatus, { color: catchAllSlot ? palette.moss : palette.inkSoft }]}>
            {catchAllSlot ? 'ON' : 'OFF'}
          </Text>
        </Pressable>

        {/* Linked slots list */}
        {config.linkedSlots.length > 0 && (
          <View style={[styles.linkedList, { borderTopColor: palette.line }]}>
            {config.linkedSlots.map((slot) => {
              const intentInfo = INTENT_META[slot.intent];
              const intentBg = slot.intent === 'habit_watch' ? palette.amberSoft : slot.intent === 'work_focus' ? palette.mossSoft : slot.intent === 'wind_down' ? palette.indigoSoft : palette.surfaceMuted;
              const intentColor = slot.intent === 'habit_watch' ? palette.amber : slot.intent === 'work_focus' ? palette.moss : slot.intent === 'wind_down' ? palette.indigo : palette.inkSoft;
              return (
                <View key={slot.id} style={[styles.linkedRow, { borderBottomColor: palette.line }]}>
                  <View style={{ flex: 1, minWidth: 140 }}>
                    <Text style={[styles.linkedName, { color: palette.ink }]}>{slot.label}</Text>
                    <Text style={[styles.linkedMeta, { color: palette.inkSoft }]}>
                      Tracked passively in 3-hour blocks · {slot.pickerBound ? 'Linked on iPhone' : 'Ready for iPhone'}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => handleCycleIntent(slot.id)}
                    style={[styles.intentPill, { backgroundColor: intentBg }]}
                  >
                    <Text style={[styles.intentText, { color: intentColor }]}>{intentInfo.label}</Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${slot.label}`}
                    onPress={() => void commit(removeLinkedIosAppSlot(config, slot.id))}
                    style={styles.removeButton}
                  >
                    <Text style={[styles.removeButtonText, { color: palette.coral }]}>Remove</Text>
                  </Pressable>
                </View>
              );
            })}
          </View>
        )}

        <Text style={[styles.privacyFootnote, { color: palette.inkSoft }]}>
          Zero Shortcuts · zero screenshots · Apple opaque tokens stay on-device and never leave your iPhone.
        </Text>
      </View>

      {/* 3. Scheduled Focus & App Controls */}
      <View style={[styles.card, { backgroundColor: palette.surface, borderColor: palette.line }]}>
        <View style={styles.cardHeader}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.kicker, { color: palette.moss }]}>STEP 2 · SCHEDULED CONTROLS</Text>
            <Text style={[styles.cardTitle, { color: palette.ink }]}>Recurring Focus & wind-down rules</Text>
          </View>
          <Pressable
            accessibilityRole="button"
            onPress={() => setShowNewSchedule(!showNewSchedule)}
            style={[styles.secondaryButton, { borderColor: palette.line, backgroundColor: palette.canvas }]}
          >
            <Text style={[styles.secondaryButtonText, { color: palette.ink }]}>{showNewSchedule ? 'Cancel' : '+ New schedule'}</Text>
          </Pressable>
        </View>
        <Text style={[styles.cardSubtitle, { color: palette.inkSoft }]}>
          Optional shields and gentle nudges powered by Apple’s ManagedSettings. Every active schedule uses 1 of your 12 remaining iOS slots.
        </Text>

        {showNewSchedule && (
          <View style={[styles.composerBox, { backgroundColor: palette.surfaceElevated, borderColor: palette.line }]}>
            <Text style={[styles.composerLabel, { color: palette.ink }]}>Schedule name</Text>
            <TextInput
              value={newName}
              onChangeText={setNewName}
              placeholder="e.g. Morning writing, Gym focus, Sleep shield"
              placeholderTextColor={palette.inkSoft}
              style={[styles.textInput, { borderColor: palette.line, backgroundColor: palette.canvas, color: palette.ink }]}
            />
            <Text style={[styles.composerLabel, { color: palette.ink }]}>Time window</Text>
            <View style={styles.chipGrid}>
              {TIME_PRESETS.map((preset, idx) => (
                <Pressable
                  key={preset.label}
                  accessibilityRole="button"
                  accessibilityState={{ selected: newTimeIdx === idx }}
                  onPress={() => setNewTimeIdx(idx)}
                  style={[styles.starterChip, { backgroundColor: newTimeIdx === idx ? palette.ink : palette.surfaceMuted, borderColor: newTimeIdx === idx ? palette.ink : palette.line }]}
                >
                  <Text style={[styles.starterChipText, { color: newTimeIdx === idx ? palette.canvas : palette.ink }]}>{preset.label}</Text>
                </Pressable>
              ))}
            </View>
            <Text style={[styles.composerLabel, { color: palette.ink }]}>Days & enforcement</Text>
            <View style={styles.chipGrid}>
              {DAY_PRESETS.map((preset) => {
                const selected = preset.days.join(',') === newDays.join(',');
                return (
                  <Pressable
                    key={preset.label}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setNewDays(preset.days)}
                    style={[styles.starterChip, { backgroundColor: selected ? palette.ink : palette.surfaceMuted, borderColor: selected ? palette.ink : palette.line }]}
                  >
                    <Text style={[styles.starterChipText, { color: selected ? palette.canvas : palette.ink }]}>{preset.label}</Text>
                  </Pressable>
                );
              })}
              {(['shield_block', 'gentle_nudge'] as const).map((m) => (
                <Pressable
                  key={m}
                  accessibilityRole="button"
                  accessibilityState={{ selected: newMode === m }}
                  onPress={() => setNewMode(m)}
                  style={[styles.starterChip, { backgroundColor: newMode === m ? palette.ink : palette.surfaceMuted, borderColor: newMode === m ? palette.ink : palette.line }]}
                >
                  <Text style={[styles.starterChipText, { color: newMode === m ? palette.canvas : palette.ink }]}>
                    {m === 'shield_block' ? 'Shield apps' : 'Gentle nudge'}
                  </Text>
                </Pressable>
              ))}
            </View>
            <Pressable accessibilityRole="button" onPress={handleCreateSchedule} style={[styles.addButton, { backgroundColor: palette.ink, alignSelf: 'flex-start', marginTop: 10 }]}>
              <Text style={[styles.addButtonText, { color: palette.canvas }]}>Save schedule</Text>
            </Pressable>
          </View>
        )}

        <View style={styles.scheduleList}>
          {config.schedules.map((schedule) => (
            <View key={schedule.id} style={[styles.scheduleCard, { borderColor: schedule.enabled ? palette.moss : palette.line, backgroundColor: schedule.enabled ? palette.mossSoft : palette.canvas }]}>
              <View style={styles.scheduleTop}>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.scheduleName, { color: palette.ink }]}>{schedule.name}</Text>
                  <Text style={[styles.scheduleMeta, { color: palette.inkSoft }]}>
                    {formatScheduleDays(schedule.days)} · {formatMinuteOfDay(schedule.startMinute)}–{formatMinuteOfDay(schedule.endMinute)} · {schedule.mode === 'shield_block' ? 'Shield apps' : 'Gentle nudge'}
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="switch"
                  accessibilityState={{ checked: schedule.enabled }}
                  onPress={() => handleUpdateSchedule({ ...schedule, enabled: !schedule.enabled })}
                  style={[styles.togglePill, { backgroundColor: schedule.enabled ? palette.moss : palette.surfaceMuted, borderColor: schedule.enabled ? palette.moss : palette.line }]}
                >
                  <Text style={[styles.togglePillText, { color: schedule.enabled ? palette.canvas : palette.inkSoft }]}>
                    {schedule.enabled ? 'ACTIVE' : 'PAUSED'}
                  </Text>
                </Pressable>
              </View>

              <View style={styles.scheduleControls}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => handleUpdateSchedule({ ...schedule, mode: schedule.mode === 'shield_block' ? 'gentle_nudge' : 'shield_block' })}
                  style={styles.inlineAction}
                >
                  <Text style={[styles.inlineActionText, { color: palette.moss }]}>
                    Switch to {schedule.mode === 'shield_block' ? 'gentle nudge' : 'app shield'}
                  </Text>
                </Pressable>
                {!schedule.id.startsWith('focus-deep-work') && !schedule.id.startsWith('focus-wind-down') && (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void commit(deleteFocusSchedule(config, schedule.id))}
                    style={styles.inlineAction}
                  >
                    <Text style={[styles.inlineActionText, { color: palette.coral }]}>Delete</Text>
                  </Pressable>
                )}
              </View>

              {config.linkedSlots.length > 0 && (
                <View style={[styles.targetRow, { borderTopColor: palette.line }]}>
                  <Text style={[styles.targetLabel, { color: palette.inkSoft }]}>Apps in this rule:</Text>
                  <View style={styles.chipGrid}>
                    {config.linkedSlots.map((slot) => {
                      const included = schedule.targetSlotIds.includes(slot.id);
                      return (
                        <Pressable
                          key={slot.id}
                          accessibilityRole="button"
                          accessibilityState={{ selected: included }}
                          onPress={() => handleToggleScheduleApp(schedule, slot.id)}
                          style={[styles.miniChip, { backgroundColor: included ? palette.moss : palette.surface, borderColor: included ? palette.moss : palette.line }]}
                        >
                          <Text style={[styles.miniChipText, { color: included ? palette.canvas : palette.inkSoft }]}>
                            {included ? `✓ ${slot.label}` : slot.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                </View>
              )}
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

const styles = createAppStyles({
  root: { gap: 14 },
  heroCard: { backgroundColor: colours.ink, borderRadius: radius.large, padding: 22 },
  heroTopRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
  heroEyebrow: { color: '#90ADA3', fontSize: 10, fontWeight: '700', letterSpacing: 1.2 },
  statusPill: { backgroundColor: '#2B3E38', paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill },
  statusPillLive: { backgroundColor: colours.moss },
  statusPillText: { color: '#C6D7D1', fontSize: 9, fontWeight: '700', letterSpacing: 0.7 },
  statusPillTextLive: { color: colours.white },
  heroTitle: { color: colours.white, fontSize: 22, lineHeight: 28, fontWeight: '700', marginTop: 14 },
  heroBody: { color: '#BECBC7', fontSize: 13, lineHeight: 20, marginTop: 7 },
  budgetBox: { marginTop: 16, paddingTop: 14, borderTopWidth: 1, borderTopColor: '#2E433D' },
  budgetHeader: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 6 },
  budgetLabel: { color: '#DCE7E3', fontSize: 11, fontWeight: '700' },
  budgetCount: { color: '#90ADA3', fontSize: 11, fontWeight: '600' },
  budgetTrack: { height: 8, borderRadius: 6, backgroundColor: '#2A3B35', flexDirection: 'row', overflow: 'hidden', marginTop: 8 },
  budgetPassiveFill: { height: 8, backgroundColor: '#61C39B' },
  budgetFocusFill: { height: 8, backgroundColor: colours.coral },
  budgetLegend: { flexDirection: 'row', flexWrap: 'wrap', gap: 14, marginTop: 8 },
  budgetLegendItem: { color: '#9AD4BA', fontSize: 10, fontWeight: '600' },
  budgetLegendItemFocus: { color: '#E8A88C', fontSize: 10, fontWeight: '600' },

  errorBox: { backgroundColor: '#FDEEE9', borderRadius: radius.medium, borderWidth: 1, borderColor: '#EBC2B4', padding: 12 },
  errorText: { color: colours.coral, fontSize: 12, fontWeight: '600' },

  card: { backgroundColor: colours.surface, borderRadius: radius.large, borderWidth: 1, borderColor: colours.line, padding: 20 },
  cardHeader: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  kicker: { color: colours.moss, fontSize: 10, fontWeight: '700', letterSpacing: 1.2 },
  cardTitle: { color: colours.ink, fontSize: 18, fontWeight: '700', marginTop: 3 },
  cardSubtitle: { color: colours.inkSoft, fontSize: 12, lineHeight: 19, marginTop: 8 },

  modeSwitch: { flexDirection: 'row', backgroundColor: colours.surfaceMuted, borderRadius: radius.pill, padding: 3 },
  modePill: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill },
  modePillSelected: { backgroundColor: colours.ink },
  modePillText: { fontSize: 11, fontWeight: '700', color: colours.inkSoft },
  modePillTextSelected: { color: colours.white },

  quickRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14 },
  quickButton: { flexGrow: 1, flexBasis: 130, backgroundColor: colours.mossSoft, borderRadius: radius.medium, borderWidth: 1, borderColor: '#C8DCD2', padding: 14 },
  quickMinutes: { color: colours.moss, fontSize: 20, fontWeight: '700' },
  quickLabel: { color: colours.ink, fontSize: 12, fontWeight: '600', marginTop: 2 },

  liveSessionBox: { marginTop: 14, backgroundColor: colours.ink, borderRadius: radius.medium, padding: 16, flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 12 },
  liveSessionKicker: { color: '#74CFA8', fontSize: 10, fontWeight: '800', letterSpacing: 1 },
  liveSessionTitle: { color: colours.white, fontSize: 16, fontWeight: '700', marginTop: 4 },
  liveSessionDetail: { color: '#C2D0CB', fontSize: 12, lineHeight: 18, marginTop: 3 },
  endSessionButton: { backgroundColor: '#2E433C', paddingHorizontal: 14, paddingVertical: 10, borderRadius: radius.pill },
  endSessionText: { color: colours.white, fontSize: 12, fontWeight: '700' },

  slotBadge: { backgroundColor: colours.mossSoft, borderRadius: radius.pill, paddingHorizontal: 11, paddingVertical: 5 },
  slotBadgeText: { color: colours.moss, fontSize: 11, fontWeight: '800' },

  chipGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  starterChip: { paddingHorizontal: 12, paddingVertical: 8, borderRadius: radius.pill, backgroundColor: colours.surfaceMuted, borderWidth: 1, borderColor: colours.line },
  starterChipSelected: { backgroundColor: colours.ink, borderColor: colours.ink },
  starterChipText: { color: colours.ink, fontSize: 12, fontWeight: '600' },
  starterChipTextSelected: { color: colours.white },

  customRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 14 },
  textInput: { flex: 1, minWidth: 200, minHeight: 42, borderRadius: radius.medium, borderWidth: 1, borderColor: colours.line, backgroundColor: colours.canvas, paddingHorizontal: 12, fontSize: 12, color: colours.ink },
  addButton: { minHeight: 42, paddingHorizontal: 16, borderRadius: radius.medium, backgroundColor: colours.ink, alignItems: 'center', justifyContent: 'center' },
  addButtonText: { color: colours.white, fontSize: 12, fontWeight: '700' },

  catchAllRow: { marginTop: 14, flexDirection: 'row', alignItems: 'center', gap: 12, padding: 13, borderRadius: radius.medium, borderWidth: 1, borderColor: colours.line, backgroundColor: colours.canvas },
  catchAllRowActive: { borderColor: colours.moss, backgroundColor: colours.mossSoft },
  catchAllTitle: { color: colours.ink, fontSize: 13, fontWeight: '700' },
  catchAllBody: { color: colours.inkSoft, fontSize: 11, lineHeight: 16, marginTop: 2 },
  catchAllStatus: { color: colours.inkSoft, fontSize: 11, fontWeight: '800' },
  catchAllStatusActive: { color: colours.moss },

  linkedList: { marginTop: 14, borderTopWidth: 1, borderTopColor: colours.line, paddingTop: 6 },
  linkedRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, paddingVertical: 11, borderBottomWidth: 1, borderBottomColor: '#EEEAE3' },
  linkedName: { color: colours.ink, fontSize: 13, fontWeight: '700' },
  linkedMeta: { color: colours.inkSoft, fontSize: 10, marginTop: 2 },
  intentPill: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill },
  intentText: { fontSize: 10, fontWeight: '700' },
  removeButton: { paddingHorizontal: 10, paddingVertical: 6 },
  removeButtonText: { color: colours.coral, fontSize: 11, fontWeight: '700' },

  privacyFootnote: { color: colours.inkSoft, fontSize: 11, marginTop: 12 },

  secondaryButton: { paddingHorizontal: 13, paddingVertical: 8, borderRadius: radius.pill, borderWidth: 1, borderColor: colours.line, backgroundColor: colours.canvas },
  secondaryButtonText: { color: colours.ink, fontSize: 11, fontWeight: '700' },

  composerBox: { marginTop: 14, padding: 14, borderRadius: radius.medium, backgroundColor: colours.surfaceMuted, borderWidth: 1, borderColor: colours.line, gap: 6 },
  composerLabel: { color: colours.ink, fontSize: 11, fontWeight: '700', marginTop: 6 },

  scheduleList: { marginTop: 14, gap: 10 },
  scheduleCard: { borderRadius: radius.medium, borderWidth: 1, borderColor: colours.line, backgroundColor: colours.canvas, padding: 15 },
  scheduleCardEnabled: { borderColor: colours.moss, backgroundColor: '#F2F7F4' },
  scheduleTop: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  scheduleName: { color: colours.ink, fontSize: 15, fontWeight: '700' },
  scheduleMeta: { color: colours.inkSoft, fontSize: 11, marginTop: 3 },
  togglePill: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: radius.pill, backgroundColor: colours.surfaceMuted, borderWidth: 1, borderColor: colours.line },
  togglePillOn: { backgroundColor: colours.moss, borderColor: colours.moss },
  togglePillText: { fontSize: 10, fontWeight: '800', color: colours.inkSoft },
  togglePillTextOn: { color: colours.white },

  scheduleControls: { flexDirection: 'row', gap: 14, marginTop: 10 },
  inlineAction: { paddingVertical: 4 },
  inlineActionText: { color: colours.moss, fontSize: 11, fontWeight: '700' },

  targetRow: { marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: colours.line },
  targetLabel: { color: colours.inkSoft, fontSize: 11, fontWeight: '600' },
  miniChip: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: colours.surface, borderWidth: 1, borderColor: colours.line },
  miniChipSelected: { backgroundColor: colours.moss, borderColor: colours.moss },
  miniChipText: { color: colours.inkSoft, fontSize: 11, fontWeight: '600' },
  miniChipTextSelected: { color: colours.white },
});
