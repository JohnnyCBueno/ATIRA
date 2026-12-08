import { useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import type {
  BodyDenominatorView,
  DenominatorKind,
  DigitalDenominatorView,
  LocationDenominatorView,
  ProjectedMapPlace,
  SleepDenominatorView,
} from '../analytics/denominatorLensEngine';
import type { DayRecord } from '../domain/types';
import { radius, useTheme } from '../theme';
import {
  AttentionScoreRing,
  BodyOverlayMode,
  HeartRateWaveChart,
  MapOverlayMode,
  RevealCard,
  SleepHypnogramBar,
  TrailMapCanvas,
} from './BentoVisuals';

interface Props {
  activeLens: DenominatorKind;
  onChangeLens: (kind: DenominatorKind) => void;
  onClose: () => void;
  days: DayRecord[];
  selectedDay: DayRecord;
  onSelectDay: (dayId: string) => void;
  location: LocationDenominatorView;
  body: BodyDenominatorView;
  digital: DigitalDenominatorView;
  sleep: SleepDenominatorView;
  onSetPlaceLabel?: (placeId: string, label: string | null) => Promise<void> | void;
}

const LENS_TABS: { id: DenominatorKind; label: string }[] = [
  { id: 'location', label: 'Map' },
  { id: 'body', label: 'Body & HR' },
  { id: 'digital', label: 'Digital' },
  { id: 'sleep', label: 'Sleep' },
];

export function DenominatorLensView({
  activeLens,
  onChangeLens,
  onClose,
  days,
  selectedDay,
  onSelectDay,
  location,
  body,
  digital,
  sleep,
  onSetPlaceLabel,
}: Props) {
  const { palette } = useTheme();
  const [mapOverlay, setMapOverlay] = useState<MapOverlayMode>('trail');
  const [excludeHome, setExcludeHome] = useState(false);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [renaming, setRenaming] = useState(false);

  const [bodyOverlay, setBodyOverlay] = useState<BodyOverlayMode>('zones');
  const [digitalOverlay, setDigitalOverlay] = useState<'apps' | 'hr' | 'places' | 'sleep'>('apps');
  const [sleepOverlay, setSleepOverlay] = useState<'stages' | 'evening' | 'movement' | 'focus'>('stages');

  const dayIndex = days.findIndex((d) => d.id === selectedDay.id);
  const prevDay = dayIndex > 0 ? days[dayIndex - 1] : null;
  const nextDay = dayIndex >= 0 && dayIndex < days.length - 1 ? days[dayIndex + 1] : null;

  const selectedPlace: ProjectedMapPlace | null =
    location.places.find((p) => p.placeId === selectedPlaceId)
    ?? location.places.find((p) => !(excludeHome && p.isHome) && p.dayMinutes > 0)
    ?? location.places.find((p) => !(excludeHome && p.isHome))
    ?? null;

  const handleSavePlaceRename = async () => {
    if (!selectedPlace || !renameDraft.trim() || !onSetPlaceLabel) return;
    await onSetPlaceLabel(selectedPlace.placeId, renameDraft.trim());
    setRenaming(false);
    setRenameDraft('');
  };

  return (
    <ScrollView
      showsVerticalScrollIndicator={false}
      contentContainerStyle={{ paddingHorizontal: 24, paddingTop: 22, paddingBottom: 110, width: '100%', maxWidth: 960, alignSelf: 'center', gap: 16 }}
    >
      {/* Top Bar: Back + Denominator Lens Switcher */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
        <Pressable
          accessibilityRole="button"
          onPress={onClose}
          style={{ paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.pill, backgroundColor: palette.surface, borderWidth: 1, borderColor: palette.line }}
        >
          <Text style={{ fontSize: 12, fontWeight: '700', color: palette.ink }}>← Timeline</Text>
        </Pressable>

        <View style={{ flexDirection: 'row', backgroundColor: palette.surfaceMuted, borderRadius: radius.pill, padding: 3 }}>
          {LENS_TABS.map((tab) => {
            const active = tab.id === activeLens;
            return (
              <Pressable
                key={tab.id}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                onPress={() => onChangeLens(tab.id)}
                style={{ paddingHorizontal: 13, paddingVertical: 7, borderRadius: radius.pill, backgroundColor: active ? palette.ink : 'transparent' }}
              >
                <Text style={{ fontSize: 12, fontWeight: '700', color: active ? palette.canvas : palette.inkSoft }}>{tab.label}</Text>
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* Interactive Day Scrubber */}
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', backgroundColor: palette.surface, borderRadius: radius.medium, borderWidth: 1, borderColor: palette.line, paddingHorizontal: 12, paddingVertical: 10 }}>
        <Pressable
          accessibilityRole="button"
          disabled={!prevDay}
          onPress={() => prevDay && onSelectDay(prevDay.id)}
          style={{ paddingHorizontal: 10, paddingVertical: 6, opacity: prevDay ? 1 : 0.35 }}
        >
          <Text style={{ fontSize: 12, fontWeight: '700', color: palette.ink }}>← Prev</Text>
        </Pressable>

        <View style={{ alignItems: 'center' }}>
          <Text style={{ fontSize: 15, fontWeight: '700', color: palette.ink }}>{selectedDay.relativeLabel}</Text>
          <Text style={{ fontSize: 11, color: palette.inkSoft }}>{selectedDay.weekday} {selectedDay.dayNumber} {selectedDay.month}</Text>
        </View>

        <Pressable
          accessibilityRole="button"
          disabled={!nextDay}
          onPress={() => nextDay && onSelectDay(nextDay.id)}
          style={{ paddingHorizontal: 10, paddingVertical: 6, opacity: nextDay ? 1 : 0.35 }}
        >
          <Text style={{ fontSize: 12, fontWeight: '700', color: palette.ink }}>Next →</Text>
        </Pressable>
      </View>

      {/* ==================== LENS 1: LOCATION DENOMINATOR ==================== */}
      {activeLens === 'location' && (
        <RevealCard style={{ gap: 14 }}>
          <View style={{ backgroundColor: palette.surface, borderRadius: radius.large, borderWidth: 1, borderColor: palette.line, padding: 18 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <View>
                <Text style={{ fontSize: 10, fontWeight: '800', letterSpacing: 1.2, color: palette.moss }}>
                  DENOMINATOR · GEOGRAPHY
                </Text>
                <Text style={{ fontSize: 22, fontWeight: '700', color: palette.ink, marginTop: 2 }}>
                  {location.dayDistanceKm.toFixed(1)} km · {location.dayStopCount} {location.dayStopCount === 1 ? 'place' : 'places'}
                </Text>
              </View>

              {/* Exclude Home toggle */}
              <Pressable
                accessibilityRole="switch"
                accessibilityState={{ checked: excludeHome }}
                onPress={() => setExcludeHome(!excludeHome)}
                style={{
                  paddingHorizontal: 12,
                  paddingVertical: 7,
                  borderRadius: radius.pill,
                  backgroundColor: excludeHome ? palette.mossSoft : palette.surfaceMuted,
                  borderWidth: 1,
                  borderColor: excludeHome ? palette.moss : palette.line,
                }}
              >
                <Text style={{ fontSize: 11, fontWeight: '700', color: excludeHome ? palette.moss : palette.inkSoft }}>
                  {excludeHome ? '✓ Home excluded' : 'Exclude Home'}
                </Text>
              </Pressable>
            </View>

            {/* Cross-signal overlay selector */}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginBottom: 14 }}>
              {([
                { id: 'trail', label: 'Day Trail' },
                { id: 'dwell', label: 'Dwell Circles' },
                { id: 'heart_rate', label: 'Map Heart Rate' },
                { id: 'digital', label: 'Map Digital' },
              ] as const).map((item) => {
                const active = mapOverlay === item.id;
                return (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => setMapOverlay(item.id)}
                    style={{
                      paddingHorizontal: 13,
                      paddingVertical: 8,
                      borderRadius: radius.pill,
                      backgroundColor: active ? palette.ink : palette.surfaceMuted,
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: active ? palette.canvas : palette.inkSoft }}>
                      {item.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <TrailMapCanvas
              data={location}
              palette={palette}
              height={320}
              overlay={mapOverlay}
              excludeHome={excludeHome}
              selectedPlaceId={selectedPlace?.placeId ?? null}
              onSelectPlace={(p) => { setSelectedPlaceId(p.placeId); setRenaming(false); }}
              interactive
            />

            {/* Place Inspector Card */}
            {selectedPlace && (
              <View style={{ marginTop: 14, backgroundColor: palette.surfaceElevated, borderRadius: radius.medium, borderWidth: 1, borderColor: palette.line, padding: 15, gap: 10 }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <View>
                    <Text style={{ fontSize: 16, fontWeight: '700', color: palette.ink }}>
                      {selectedPlace.label}{selectedPlace.isHome && selectedPlace.label.toLowerCase() !== 'home' ? ' · Home' : ''}
                    </Text>
                    <Text style={{ fontSize: 12, color: palette.inkSoft }}>
                      {selectedPlace.visitCount} visits · {Math.round(selectedPlace.totalMinutesAcrossHistory / 60)}h total · {formatMin(selectedPlace.dayMinutes)} on this day
                    </Text>
                  </View>
                  {onSetPlaceLabel && (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => { setRenameDraft(selectedPlace.label); setRenaming(!renaming); }}
                      style={{ paddingHorizontal: 11, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: palette.mossSoft }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: '700', color: palette.moss }}>{renaming ? 'Cancel' : 'Rename'}</Text>
                    </Pressable>
                  )}
                </View>

                {renaming && (
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <TextInput
                      value={renameDraft}
                      onChangeText={setRenameDraft}
                      placeholder="Name this place (e.g. Gym, Studio)…"
                      placeholderTextColor={palette.inkSoft}
                      onSubmitEditing={() => void handleSavePlaceRename()}
                      style={{ flex: 1, minHeight: 38, borderRadius: radius.small, borderWidth: 1, borderColor: palette.line, backgroundColor: palette.surface, paddingHorizontal: 10, fontSize: 12, color: palette.ink }}
                    />
                    <Pressable accessibilityRole="button" onPress={() => void handleSavePlaceRename()} style={{ backgroundColor: palette.moss, borderRadius: radius.small, paddingHorizontal: 14, justifyContent: 'center' }}>
                      <Text style={{ color: palette.white, fontSize: 12, fontWeight: '700' }}>Save</Text>
                    </Pressable>
                  </View>
                )}

                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
                  <MiniMetric
                    palette={palette}
                    label="Heart rate here"
                    value={selectedPlace.medianHrBpm !== null ? `${selectedPlace.medianHrBpm} bpm` : '—'}
                    sub={selectedPlace.hrDeltaBpm !== null ? `${selectedPlace.hrDeltaBpm >= 0 ? '+' : ''}${selectedPlace.hrDeltaBpm} vs baseline` : 'No readings'}
                    accent={selectedPlace.hrDeltaBpm !== null && selectedPlace.hrDeltaBpm >= 18 ? palette.coral : palette.moss}
                  />
                  <MiniMetric
                    palette={palette}
                    label="Digital here"
                    value={selectedPlace.digitalMinutes > 0 ? formatMin(selectedPlace.digitalMinutes) : 'Unplugged'}
                    sub={selectedPlace.topAppName ? `Top: ${selectedPlace.topAppName} (${formatMin(selectedPlace.topAppMinutes)})` : 'Minimal screen time'}
                    accent={palette.indigo}
                  />
                </View>
              </View>
            )}
          </View>
        </RevealCard>
      )}

      {/* ==================== LENS 2: BODY & HEART RATE DENOMINATOR ==================== */}
      {activeLens === 'body' && (
        <RevealCard style={{ gap: 14 }}>
          <View style={{ backgroundColor: palette.surface, borderRadius: radius.large, borderWidth: 1, borderColor: palette.line, padding: 18 }}>
            <Text style={{ fontSize: 10, fontWeight: '800', letterSpacing: 1.2, color: palette.coral }}>
              DENOMINATOR · BODY & HEART RATE
            </Text>
            <Text style={{ fontSize: 22, fontWeight: '700', color: palette.ink, marginTop: 2 }}>
              {body.restingBpm !== null ? `${body.restingBpm} bpm resting` : 'Physiology timeline'}
              {body.peakBpm !== null ? ` · ${body.peakBpm} peak` : ''}
            </Text>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 12, marginBottom: 14 }}>
              {([
                { id: 'zones', label: 'Exertion Zones' },
                { id: 'places', label: 'Overlay Places' },
                { id: 'apps', label: 'Overlay Apps' },
                { id: 'sleep', label: 'Overlay Sleep' },
              ] as const).map((item) => {
                const active = bodyOverlay === item.id;
                return (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => setBodyOverlay(item.id)}
                    style={{ paddingHorizontal: 13, paddingVertical: 8, borderRadius: radius.pill, backgroundColor: active ? palette.ink : palette.surfaceMuted }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: active ? palette.canvas : palette.inkSoft }}>{item.label}</Text>
                  </Pressable>
                );
              })}
            </View>

            <HeartRateWaveChart data={body} palette={palette} height={210} overlay={bodyOverlay} />

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14 }}>
              <MiniMetric palette={palette} label="Resting awake" value={body.restingBpm !== null ? `${body.restingBpm} bpm` : '—'} sub="Sleep & workouts excluded" accent={palette.moss} />
              <MiniMetric palette={palette} label="Peak" value={body.peakBpm !== null ? `${body.peakBpm} bpm` : '—'} sub={body.minBpm !== null ? `Low ${body.minBpm} bpm` : 'No readings'} accent={palette.coral} />
              <MiniMetric palette={palette} label="HRV" value={body.hrvMs !== null ? `${body.hrvMs} ms` : '—'} sub="Autonomic recovery" accent={palette.indigo} />
            </View>

            {/* Context panel driven by selected overlay */}
            {bodyOverlay === 'sleep' && (
              <View style={{ marginTop: 14, padding: 14, borderRadius: radius.medium, backgroundColor: palette.indigoSoft }}>
                <Text style={{ fontSize: 11, fontWeight: '800', color: palette.indigo }}>LAST NIGHT’S SLEEP CONTEXT</Text>
                <Text style={{ fontSize: 14, fontWeight: '700', color: palette.ink, marginTop: 4 }}>
                  {body.sleepContext
                    ? `${formatMin(body.sleepContext.durationMinutes)} · Bedtime ${body.sleepContext.bedtimeLabel}${body.sleepContext.qualityScore ? ` · ${body.sleepContext.qualityScore} restorative score` : ''}`
                    : 'No sleep recorded before this day.'}
                </Text>
              </View>
            )}

            {bodyOverlay === 'apps' && body.appCallouts.length > 0 && (
              <View style={{ marginTop: 14, gap: 8 }}>
                <Text style={{ fontSize: 11, fontWeight: '800', color: palette.amber }}>SEATED APPS LIFTING HEART RATE</Text>
                {body.appCallouts.map((c, idx) => (
                  <View key={`ac-${idx}`} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 12, borderRadius: radius.small, backgroundColor: palette.surfaceElevated, borderWidth: 1, borderColor: palette.line }}>
                    <View>
                      <Text style={{ fontSize: 13, fontWeight: '700', color: palette.ink }}>{c.appName}</Text>
                      <Text style={{ fontSize: 11, color: palette.inkSoft }}>{c.deviceLabel} · {c.durationMinutes}m</Text>
                    </View>
                    <Text style={{ fontSize: 13, fontWeight: '800', color: palette.coral }}>+{c.deltaBpm} bpm ({c.medianBpm})</Text>
                  </View>
                ))}
              </View>
            )}

            {body.workouts.length > 0 && (
              <View style={{ marginTop: 14, gap: 8 }}>
                <Text style={{ fontSize: 11, fontWeight: '800', color: palette.coral }}>RECORDED WORKOUTS</Text>
                {body.workouts.map((w, idx) => (
                  <View key={`w-${idx}`} style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 12, borderRadius: radius.small, backgroundColor: palette.coralSoft }}>
                    <Text style={{ fontSize: 14, fontWeight: '700', color: palette.ink }}>{w.workoutType} · {w.durationMinutes}m</Text>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: palette.coral }}>{w.averageHeartRate ? `Avg ${Math.round(w.averageHeartRate)} bpm` : 'Completed'}</Text>
                  </View>
                ))}
              </View>
            )}
          </View>
        </RevealCard>
      )}

      {/* ==================== LENS 3: DIGITAL ATTENTION DENOMINATOR ==================== */}
      {activeLens === 'digital' && (
        <RevealCard style={{ gap: 14 }}>
          <View style={{ backgroundColor: palette.surface, borderRadius: radius.large, borderWidth: 1, borderColor: palette.line, padding: 18 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 14 }}>
              <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 10, fontWeight: '800', letterSpacing: 1.2, color: palette.blue }}>
                  DENOMINATOR · DIGITAL ATTENTION
                </Text>
                <Text style={{ fontSize: 26, fontWeight: '700', color: palette.ink, marginTop: 2 }}>
                  {digital.totalMinutes > 0 ? formatMin(digital.totalMinutes) : 'No sessions'}
                </Text>
                <Text style={{ fontSize: 12, color: palette.inkSoft, marginTop: 3 }}>
                  {digital.handsOnShare !== null ? `${digital.handsOnShare}% hands-on engagement` : 'Attention quality across devices'}
                  {digital.switchesPerHour !== null ? ` · ${digital.switchesPerHour} shifts/hr` : ''}
                </Text>
              </View>
              <AttentionScoreRing score={digital.attentionScore} label={digital.attentionLabel} palette={palette} size={118} />
            </View>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 14, marginBottom: 14 }}>
              {([
                { id: 'apps', label: 'All Apps' },
                { id: 'hr', label: 'Heart Rate Impact' },
                { id: 'places', label: 'By Place' },
                { id: 'sleep', label: 'Evening → Sleep' },
              ] as const).map((item) => {
                const active = digitalOverlay === item.id;
                return (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => setDigitalOverlay(item.id)}
                    style={{ paddingHorizontal: 13, paddingVertical: 8, borderRadius: radius.pill, backgroundColor: active ? palette.ink : palette.surfaceMuted }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: active ? palette.canvas : palette.inkSoft }}>{item.label}</Text>
                  </Pressable>
                );
              })}
            </View>

            {digitalOverlay === 'sleep' ? (
              <View style={{ gap: 10 }}>
                <View style={{ padding: 14, borderRadius: radius.medium, backgroundColor: palette.indigoSoft }}>
                  <Text style={{ fontSize: 11, fontWeight: '800', color: palette.indigo }}>TONIGHT’S SLEEP OUTCOME</Text>
                  <Text style={{ fontSize: 15, fontWeight: '700', color: palette.ink, marginTop: 4 }}>
                    {digital.sleepLink
                      ? `Bedtime ${digital.sleepLink.bedtimeLabel} · ${formatMin(digital.sleepLink.durationMinutes)}${digital.sleepLink.qualityScore ? ` · ${digital.sleepLink.qualityScore} score` : ''}`
                      : 'No sleep recorded after this evening.'}
                  </Text>
                </View>
                {digital.eveningApps.length > 0 ? digital.eveningApps.map((app, idx) => (
                  <View key={`ev-${idx}`} style={{ flexDirection: 'row', justifyContent: 'space-between', padding: 12, borderRadius: radius.small, backgroundColor: palette.surfaceElevated, borderWidth: 1, borderColor: palette.line }}>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: palette.ink }}>{app.appName} <Text style={{ color: palette.inkSoft, fontWeight: '400' }}>· {app.deviceLabel}</Text></Text>
                    <Text style={{ fontSize: 13, fontWeight: '700', color: palette.indigo }}>{formatMin(app.minutes)} after 21:00</Text>
                  </View>
                )) : <Text style={{ fontSize: 12, color: palette.inkSoft }}>No post-21:00 screen sessions recorded on this day.</Text>}
              </View>
            ) : (
              <View style={{ gap: 10 }}>
                {digital.apps.map((app) => {
                  const maxMin = Math.max(1, digital.apps[0]?.minutes ?? 1);
                  const rightMeta = digitalOverlay === 'hr'
                    ? (app.hrDeltaBpm !== null ? `${app.hrDeltaBpm >= 0 ? '+' : ''}${app.hrDeltaBpm} bpm` : 'No HR overlap')
                    : digitalOverlay === 'places'
                      ? (app.topPlaceLabel ?? 'No place overlap')
                      : `${formatMin(app.minutes)}${app.handsOnShare !== null ? ` · ${app.handsOnShare}% active` : ''}`;
                  const rightColor = digitalOverlay === 'hr' && (app.hrDeltaBpm ?? 0) >= 8 ? palette.coral : palette.moss;

                  return (
                    <View key={`${app.deviceId}:${app.appId}`} style={{ padding: 12, borderRadius: radius.small, backgroundColor: palette.surfaceElevated, borderWidth: 1, borderColor: palette.line, gap: 6 }}>
                      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                        <Text style={{ fontSize: 13, fontWeight: '700', color: palette.ink }}>
                          {app.appName} <Text style={{ fontSize: 11, fontWeight: '500', color: palette.inkSoft }}>· {app.deviceLabel}</Text>
                        </Text>
                        <Text style={{ fontSize: 12, fontWeight: '700', color: rightColor }}>{rightMeta}</Text>
                      </View>
                      <View style={{ height: 6, borderRadius: 3, backgroundColor: palette.surfaceMuted, overflow: 'hidden' }}>
                        <View style={{ height: 6, borderRadius: 3, width: `${Math.max(6, Math.round((app.minutes / maxMin) * 100))}%`, backgroundColor: app.source === 'phone' ? palette.indigo : palette.moss }} />
                      </View>
                    </View>
                  );
                })}
              </View>
            )}
          </View>
        </RevealCard>
      )}

      {/* ==================== LENS 4: SLEEP ARCHITECTURE DENOMINATOR ==================== */}
      {activeLens === 'sleep' && (
        <RevealCard style={{ gap: 14 }}>
          <View style={{ backgroundColor: palette.sleepBgStart, borderRadius: radius.large, borderWidth: 1, borderColor: palette.line, padding: 18 }}>
            <Text style={{ fontSize: 10, fontWeight: '800', letterSpacing: 1.2, color: palette.indigo }}>
              DENOMINATOR · SLEEP & RECOVERY
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 4 }}>
              <Text style={{ fontSize: 28, fontWeight: '700', color: palette.ink }}>
                {sleep.night ? formatMin(sleep.night.durationMinutes) : 'No sleep recorded'}
              </Text>
              {sleep.night?.qualityScore !== null && sleep.night?.qualityScore !== undefined && (
                <Text style={{ fontSize: 15, fontWeight: '800', color: palette.indigo }}>{sleep.night.qualityScore} restorative score</Text>
              )}
            </View>
            {sleep.night && (
              <Text style={{ fontSize: 12, color: palette.inkSoft, marginTop: 2 }}>
                {sleep.night.bedtimeLabel} → {sleep.night.wakeLabel}
                {sleep.night.bedtimeDeltaMinutes !== null ? ` · ${sleep.night.bedtimeDeltaMinutes >= 0 ? '+' : ''}${sleep.night.bedtimeDeltaMinutes}m vs baseline` : ''}
              </Text>
            )}

            <View style={{ marginTop: 14 }}>
              <SleepHypnogramBar stages={sleep.night?.stages ?? []} palette={palette} height={32} />
            </View>

            {/* Cross-signal overlay selector */}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 16, marginBottom: 12 }}>
              {([
                { id: 'stages', label: '14-Night Trend' },
                { id: 'evening', label: 'Evening Apps' },
                { id: 'movement', label: 'Day Movement' },
                { id: 'focus', label: 'Next-Day Focus' },
              ] as const).map((item) => {
                const active = sleepOverlay === item.id;
                return (
                  <Pressable
                    key={item.id}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    onPress={() => setSleepOverlay(item.id)}
                    style={{ paddingHorizontal: 13, paddingVertical: 8, borderRadius: radius.pill, backgroundColor: active ? palette.ink : palette.surfaceMuted }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: '700', color: active ? palette.canvas : palette.inkSoft }}>{item.label}</Text>
                  </Pressable>
                );
              })}
            </View>

            {/* 14-night interactive bar strip */}
            {sleep.recentNights.length > 0 && (
              <View style={{ flexDirection: 'row', alignItems: 'flex-end', gap: 6, height: 110, paddingTop: 12 }}>
                {sleep.recentNights.map((n) => {
                  const selected = n.dayId === selectedDay.id;
                  const barHeight = Math.max(16, Math.min(86, Math.round((n.durationMinutes / 540) * 86)));
                  const overlayValue = sleepOverlay === 'evening'
                    ? (n.eveningScreenMinutes !== null ? `${n.eveningScreenMinutes}m` : '')
                    : sleepOverlay === 'movement'
                      ? (n.dayMovementKm !== null ? `${n.dayMovementKm}k` : '')
                      : sleepOverlay === 'focus'
                        ? (n.nextDayFocusScore !== null ? `${n.nextDayFocusScore}%` : '')
                        : (n.qualityScore !== null ? `${n.qualityScore}` : '');
                  return (
                    <Pressable
                      key={n.dayId}
                      accessibilityRole="button"
                      onPress={() => onSelectDay(n.dayId)}
                      style={{ flex: 1, alignItems: 'center', gap: 4 }}
                    >
                      <Text style={{ fontSize: 9, fontWeight: '700', color: selected ? palette.ink : palette.inkSoft }}>{overlayValue}</Text>
                      <View
                        style={{
                          width: '80%',
                          height: barHeight,
                          borderRadius: 6,
                          backgroundColor: selected ? palette.indigoGlow : palette.indigo,
                          opacity: selected ? 1 : 0.45,
                        }}
                      />
                      <Text style={{ fontSize: 9, color: palette.inkMuted }}>{n.dayId.slice(8)}</Text>
                    </Pressable>
                  );
                })}
              </View>
            )}

            {/* Overlay detail readout */}
            <View style={{ marginTop: 14, flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
              <MiniMetric
                palette={palette}
                label="Previous evening"
                value={sleep.previousEveningApps.length > 0 ? `${sleep.previousEveningApps[0].appName} ${formatMin(sleep.previousEveningApps[0].minutes)}` : 'Quiet evening'}
                sub={sleep.previousEveningApps.length > 1 ? `+ ${sleep.previousEveningApps.length - 1} other apps after 21:00` : 'After 21:00'}
                accent={palette.coral}
              />
              <MiniMetric
                palette={palette}
                label="Prior day movement"
                value={sleep.dayMovementKm !== null ? `${sleep.dayMovementKm.toFixed(1)} km` : '—'}
                sub="Travelled before this night"
                accent={palette.moss}
              />
              <MiniMetric
                palette={palette}
                label="Next-day focus"
                value={sleep.nextDayFocusShare !== null ? `${sleep.nextDayFocusShare}%` : '—'}
                sub="Hands-on attention share"
                accent={palette.blue}
              />
            </View>
          </View>
        </RevealCard>
      )}
    </ScrollView>
  );
}

function MiniMetric({
  palette,
  label,
  value,
  sub,
  accent,
}: {
  palette: ReturnType<typeof useTheme>['palette'];
  label: string;
  value: string;
  sub: string;
  accent: string;
}) {
  return (
    <View style={{ flexGrow: 1, flexBasis: 165, backgroundColor: palette.surface, borderRadius: radius.small, borderWidth: 1, borderColor: palette.line, padding: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: accent }} />
        <Text style={{ fontSize: 10, fontWeight: '700', color: palette.inkSoft, textTransform: 'uppercase' }}>{label}</Text>
      </View>
      <Text style={{ fontSize: 16, fontWeight: '700', color: palette.ink, marginTop: 4 }}>{value}</Text>
      <Text style={{ fontSize: 11, color: palette.inkSoft, marginTop: 1 }}>{sub}</Text>
    </View>
  );
}

function formatMin(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m >= 60) return `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`;
  return `${m}m`;
}
