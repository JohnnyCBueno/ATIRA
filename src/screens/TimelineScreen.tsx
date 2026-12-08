import { useMemo, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { buildDayReadout } from '../analytics/dayReadout';
import {
  buildBodyDenominator,
  buildDigitalDenominator,
  buildLocationDenominator,
  buildSleepDenominator,
  DenominatorKind,
} from '../analytics/denominatorLensEngine';
import { selectableDigitalDevices } from '../analytics/patternReadout';
import { buildPeriodReadout } from '../analytics/periodReadout';
import type { DesktopRecordingStatus } from '../collectors/desktopRecordingStatus';
import { DayReadoutPanel } from '../components/DayReadoutPanel';
import { DenominatorLensView } from '../components/DenominatorLensView';
import { DesktopRecordingNotice } from '../components/DesktopRecordingNotice';
import { DesktopUsagePanel } from '../components/DesktopUsagePanel';
import { LifeDayView } from '../components/LifeDayView';
import { PeriodTimelineView } from '../components/PeriodTimelineView';
import { TimelineBentoDashboard } from '../components/TimelineBentoDashboard';
import type { PurposeRuleInput } from '../data/activityContext';
import { DeviceRecord, LocationSegmentRecord, RawObservation } from '../data/contracts';
import { DayRecord, DigitalActivityRule, TimelineEvent } from '../domain/types';
import { KnownPlaceClusteringResult } from '../reconstruction/knownPlaceEngine';
import { buildLifeDayFusion } from '../reconstruction/lifeChaptersEngine';
import { radius, useTheme } from '../theme';

type PeriodScale = 'day' | 'week' | 'month';

interface Props {
  observations?: RawObservation[];
  devices?: DeviceRecord[];
  rules?: DigitalActivityRule[];
  onSavePurpose?: (rule: PurposeRuleInput) => Promise<void>;
  desktopRecording?: DesktopRecordingStatus;
  days: DayRecord[];
  selectedDay: DayRecord;
  locationSegments: LocationSegmentRecord[];
  knownPlaceClustering: KnownPlaceClusteringResult;
  placeLabels?: Record<string, string>;
  onSetPlaceLabel?: (placeId: string, label: string | null) => Promise<void>;
  whisperHeadline?: string | null;
  activeLens?: DenominatorKind | null;
  onChangeLens?: (lens: DenominatorKind | null) => void;
  onOpenPatterns?: () => void;
  onOpenSources?: () => void;
  onSelectDay: (dayId: string) => void;
  onOpenEvent: (event: TimelineEvent) => void;
}

const emptyKnownPlaceClustering: KnownPlaceClusteringResult = { places: [], assignments: [] };

export function TimelineScreen({
  days,
  selectedDay,
  locationSegments,
  knownPlaceClustering = emptyKnownPlaceClustering,
  placeLabels = {},
  onSetPlaceLabel,
  whisperHeadline,
  activeLens: controlledLens,
  onChangeLens,
  onOpenPatterns,
  onOpenSources,
  onSelectDay,
  observations = [],
  devices = [],
  rules = [],
  onSavePurpose,
  desktopRecording,
}: Props) {
  const { palette } = useTheme();
  const [periodScale, setPeriodScale] = useState<PeriodScale>('day');
  const [internalLens, setInternalLens] = useState<DenominatorKind | null>(null);
  const [selectedDevice, setSelectedDevice] = useState<string | null>(null);
  const [showChapters, setShowChapters] = useState(true);
  const [showRawBreakdown, setShowRawBreakdown] = useState(false);
  const stripRef = useRef<ScrollView>(null);

  const activeLens = controlledLens !== undefined ? controlledLens : internalLens;
  const setActiveLens = (lens: DenominatorKind | null) => {
    setInternalLens(lens);
    onChangeLens?.(lens);
  };

  const selectable = useMemo(() => selectableDigitalDevices(observations, devices), [observations, devices]);
  const effectiveDevice = selectedDevice && selectable.some((d) => d.id === selectedDevice) ? selectedDevice : null;

  const lensInput = useMemo(
    () => ({
      dayId: selectedDay.id,
      observations,
      locationSegments,
      knownPlaceClustering,
      devices,
      rules,
      placeLabels,
    }),
    [selectedDay.id, observations, locationSegments, knownPlaceClustering, devices, rules, placeLabels],
  );

  const locationView = useMemo(() => buildLocationDenominator(lensInput), [lensInput]);
  const bodyView = useMemo(() => buildBodyDenominator(lensInput), [lensInput]);
  const digitalView = useMemo(() => buildDigitalDenominator(lensInput), [lensInput]);
  const sleepView = useMemo(() => buildSleepDenominator(lensInput), [lensInput]);
  const fusion = useMemo(() => buildLifeDayFusion(lensInput), [lensInput]);

  const scopedDesktopObservations = useMemo(
    () => (effectiveDevice ? observations.filter((o) => (o.deviceId ?? `legacy-${o.source}-device`) === effectiveDevice) : observations),
    [observations, effectiveDevice],
  );

  const dayReadout = useMemo(
    () => buildDayReadout(scopedDesktopObservations, devices, rules, selectedDay.id),
    [scopedDesktopObservations, devices, rules, selectedDay.id],
  );

  const periodReadout = useMemo(
    () => (periodScale === 'day' ? null : buildPeriodReadout(observations, devices, rules, periodScale, selectedDay.id, new Date(), effectiveDevice)),
    [periodScale, selectedDay.id, observations, devices, rules, effectiveDevice],
  );

  const observedDayIds = useMemo(
    () => new Set(observations.map((obs) => obs.startedAt.slice(0, 10))),
    [observations],
  );

  const desktopUsages = dayReadout.devices.length > 0 ? dayReadout.devices.map((d) => d.usage) : (selectedDay.desktopUsages ?? []);
  const hasRecordingWarning = dayReadout.devices.some((d) => Boolean(d.warning));

  // If the user tapped into one of the 4 Denominator Lenses, show the full immersive workspace
  if (activeLens) {
    return (
      <DenominatorLensView
        activeLens={activeLens}
        onChangeLens={(next) => setActiveLens(next)}
        onClose={() => setActiveLens(null)}
        days={days}
        selectedDay={selectedDay}
        onSelectDay={onSelectDay}
        location={locationView}
        body={bodyView}
        digital={digitalView}
        sleep={sleepView}
        onSetPlaceLabel={onSetPlaceLabel}
      />
    );
  }

  const activeHeadline = periodScale === 'day'
    ? selectedDay.relativeLabel
    : periodReadout?.label ?? selectedDay.relativeLabel;

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentInsetAdjustmentBehavior="automatic"
      contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 26, paddingBottom: 110, width: '100%', maxWidth: 960, alignSelf: 'center' }}
    >
      {/* Editorial header */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ fontSize: 32, fontWeight: '700', color: palette.ink, letterSpacing: -0.8 }}>{activeHeadline}</Text>
          <Text style={{ fontSize: 13, color: palette.inkSoft, marginTop: 2 }}>
            {periodScale === 'day' ? formatLongDate(selectedDay.id) : `${periodScale === 'week' ? '7-day' : '30-day'} overview`}
          </Text>
        </View>
        <View style={{ flexDirection: 'row', backgroundColor: palette.surfaceMuted, borderRadius: radius.pill, padding: 3 }}>
          {(['day', 'week', 'month'] as PeriodScale[]).map((period) => {
            const active = periodScale === period;
            return (
              <Pressable
                key={period}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => setPeriodScale(period)}
                style={{ paddingHorizontal: 14, paddingVertical: 7, borderRadius: radius.pill, backgroundColor: active ? palette.ink : 'transparent' }}
              >
                <Text style={{ fontSize: 12, fontWeight: '700', color: active ? palette.canvas : palette.inkSoft }}>
                  {period[0].toUpperCase() + period.slice(1)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {desktopRecording && !desktopRecording.healthy && <DesktopRecordingNotice recording={desktopRecording} compact />}

      {/* Tactile date strip */}
      <ScrollView
        ref={stripRef}
        horizontal
        showsHorizontalScrollIndicator={false}
        onContentSizeChange={() => stripRef.current?.scrollToEnd({ animated: false })}
        contentContainerStyle={{ gap: 6, paddingVertical: 16 }}
      >
        {days.map((day) => {
          const selected = day.id === selectedDay.id;
          const hasData = observedDayIds.has(day.id) || (day.desktopUsages?.some((u) => u.totalSeconds > 0) ?? false);
          return (
            <Pressable
              key={day.id}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              onPress={() => onSelectDay(day.id)}
              style={{ width: 46, paddingVertical: 8, borderRadius: 14, alignItems: 'center', backgroundColor: selected ? palette.ink : 'transparent' }}
            >
              <Text style={{ fontSize: 11, fontWeight: '600', color: selected ? palette.inkMuted : palette.inkSoft }}>{day.weekday}</Text>
              <Text style={{ fontSize: 15, fontWeight: '700', color: selected ? palette.canvas : palette.ink, marginTop: 2 }}>{day.dayNumber}</Text>
              <View style={{ width: 5, height: 5, borderRadius: 3, marginTop: 4, backgroundColor: hasData ? (selected ? palette.mossGlow : palette.moss) : 'transparent' }} />
            </Pressable>
          );
        })}
      </ScrollView>

      {/* Symbiotic 1-line whisper from the Analyst (Tab 2) */}
      {whisperHeadline && onOpenPatterns && periodScale === 'day' && (
        <Pressable
          accessibilityRole="button"
          onPress={onOpenPatterns}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: palette.mossSoft, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 10, marginBottom: 16, borderWidth: 1, borderColor: palette.line }}
        >
          <Text style={{ color: palette.moss, fontSize: 12, fontWeight: '800' }}>✦</Text>
          <Text numberOfLines={1} style={{ flex: 1, fontSize: 12, fontWeight: '600', color: palette.ink }}>{whisperHeadline}</Text>
          <Text style={{ fontSize: 11, fontWeight: '700', color: palette.moss }}>Patterns →</Text>
        </Pressable>
      )}

      {periodScale === 'day' ? (
        <View style={{ gap: 20 }}>
          {/* 1. Iconic 3+1 Visual Bento Dashboard (tap any card -> Denominator Lens!) */}
          <TimelineBentoDashboard
            location={locationView}
            body={bodyView}
            digital={digitalView}
            sleep={sleepView}
            onOpenLens={(kind) => setActiveLens(kind)}
          />

          {/* 2. Recording caution (only shown if a real anomaly was detected) */}
          {hasRecordingWarning && <DayReadoutPanel readout={dayReadout} />}

          {/* 3. Chronological Life Chapters & 24h Rhythm (collapsible) */}
          <View style={{ gap: 10 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: showChapters }}
              onPress={() => setShowChapters(!showChapters)}
              style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
            >
              <Text style={{ fontSize: 16, fontWeight: '700', color: palette.ink }}>24-hour chapters & rhythm</Text>
              <Text style={{ fontSize: 12, fontWeight: '700', color: palette.moss }}>{showChapters ? 'Hide' : 'Show'}</Text>
            </Pressable>
            {showChapters && (
              <LifeDayView
                fusion={fusion}
                onSetPlaceLabel={onSetPlaceLabel}
                onOpenSources={onOpenSources}
              />
            )}
          </View>

          {/* 4. Raw desktop & browser detail drawer (never hides raw data) */}
          {desktopUsages.length > 0 && (
            <View style={{ gap: 10 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ expanded: showRawBreakdown }}
                onPress={() => setShowRawBreakdown(!showRawBreakdown)}
                style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
              >
                <Text style={{ fontSize: 15, fontWeight: '700', color: palette.ink }}>Detailed app & website log</Text>
                <Text style={{ fontSize: 12, fontWeight: '700', color: palette.moss }}>{showRawBreakdown ? 'Hide' : 'Inspect'}</Text>
              </Pressable>
              {showRawBreakdown && desktopUsages.map((usage) => (
                <DesktopUsagePanel
                  key={usage.deviceId}
                  usage={usage}
                  rules={rules}
                  onSavePurpose={onSavePurpose}
                />
              ))}
            </View>
          )}
        </View>
      ) : (
        periodReadout && (
          <View style={{ gap: 18 }}>
            <PeriodTimelineView
              readout={periodReadout}
              devices={selectable}
              selectedDeviceId={effectiveDevice}
              onDevice={setSelectedDevice}
              onAnchor={onSelectDay}
              onLatest={() => onSelectDay(days[days.length - 1]?.id ?? selectedDay.id)}
              onDay={(dayId) => {
                onSelectDay(dayId);
                setPeriodScale('day');
              }}
            />
          </View>
        )
      )}
    </ScrollView>
  );
}

function formatLongDate(dayId: string): string {
  const [y, m, d] = dayId.split('-').map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1);
  if (Number.isNaN(date.getTime())) return dayId;
  return date.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
}
