import { Pressable, Text, View } from 'react-native';
import type {
  BodyDenominatorView,
  DenominatorKind,
  DigitalDenominatorView,
  LocationDenominatorView,
  SleepDenominatorView,
} from '../analytics/denominatorLensEngine';
import { radius, useTheme } from '../theme';
import {
  AttentionScoreRing,
  HeartRateWaveChart,
  RevealCard,
  SleepHypnogramBar,
  TrailMapCanvas,
} from './BentoVisuals';

interface Props {
  location: LocationDenominatorView;
  body: BodyDenominatorView;
  digital: DigitalDenominatorView;
  sleep: SleepDenominatorView;
  onOpenLens: (kind: DenominatorKind) => void;
}

/**
 * ATIRA's iconic 3+1 Home Bento Canvas:
 *   1. Hero Map Card (Location & Day Trail)
 *   2. Middle Split: Body / Heart Rate Wave + Digital Attention Ring & Apps
 *   3. Lower Anchor (+1): Sleep Architecture Hypnogram & Score
 *
 * Every card opens smoothly into its dedicated Denominator Lens on tap.
 */
export function TimelineBentoDashboard({ location, body, digital, sleep, onOpenLens }: Props) {
  const { palette } = useTheme();
  const hasLocation = location.places.length > 0 || location.dayTrails.length > 0;
  const workout = body.workouts[0] ?? null;

  return (
    <View style={{ gap: 14 }}>
      {/* 1. HERO MAP CARD — Location & Movement */}
      <RevealCard delay={0}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open Location Map Lens"
          onPress={() => onOpenLens('location')}
          style={({ pressed }) => ({
            backgroundColor: palette.surface,
            borderRadius: radius.large,
            borderWidth: 1,
            borderColor: palette.line,
            padding: 16,
            opacity: pressed ? 0.94 : 1,
          })}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <View>
              <Text style={{ fontSize: 10, fontWeight: '800', letterSpacing: 1.2, color: palette.moss }}>
                LOCATION · DAY TRAIL
              </Text>
              <Text style={{ fontSize: 20, fontWeight: '700', color: palette.ink, marginTop: 2, letterSpacing: -0.4 }}>
                {hasLocation
                  ? `${location.dayDistanceKm.toFixed(1)} km · ${location.dayStopCount} ${location.dayStopCount === 1 ? 'place' : 'places'}`
                  : 'Your geography awaits'}
              </Text>
            </View>
            <View style={{ paddingHorizontal: 11, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: palette.mossSoft }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: palette.moss }}>Inspect map →</Text>
            </View>
          </View>

          <TrailMapCanvas data={location} palette={palette} height={210} overlay="trail" />

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
            {hasLocation ? (
              location.places.filter((p) => p.dayMinutes > 0).slice(0, 4).map((place) => (
                <View
                  key={place.placeId}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: radius.pill,
                    backgroundColor: palette.surfaceMuted,
                  }}
                >
                  <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: place.isHome ? palette.indigo : palette.moss }} />
                  <Text style={{ fontSize: 11, fontWeight: '600', color: palette.ink }}>{place.label}</Text>
                  <Text style={{ fontSize: 11, color: palette.inkSoft }}>{formatMin(place.dayMinutes)}</Text>
                </View>
              ))
            ) : (
              <Text style={{ fontSize: 12, color: palette.inkSoft }}>
                Tap to explore Location Lens · syncs automatically once iPhone connects.
              </Text>
            )}
          </View>
        </Pressable>
      </RevealCard>

      {/* 2. MIDDLE SPLIT — Body (HR + Workout) & Digital Attention */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
        {/* Body & Heart Rate Card */}
        <RevealCard delay={70} style={{ flexGrow: 1, flexBasis: 310 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open Body and Heart Rate Lens"
            onPress={() => onOpenLens('body')}
            style={({ pressed }) => ({
              flex: 1,
              backgroundColor: palette.surface,
              borderRadius: radius.large,
              borderWidth: 1,
              borderColor: palette.line,
              padding: 18,
              opacity: pressed ? 0.94 : 1,
              justifyContent: 'space-between',
            })}
          >
            <View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <View>
                  <Text style={{ fontSize: 10, fontWeight: '800', letterSpacing: 1.2, color: palette.coral }}>
                    BODY · HEART RATE
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 4 }}>
                    <Text style={{ fontSize: 28, fontWeight: '700', color: palette.ink, letterSpacing: -0.8 }}>
                      {body.restingBpm !== null ? `${body.restingBpm}` : '—'}
                    </Text>
                    <Text style={{ fontSize: 12, fontWeight: '600', color: palette.inkSoft }}>
                      {body.restingBpm !== null ? 'bpm resting' : 'Waiting for HealthKit'}
                    </Text>
                  </View>
                </View>
                {body.hrvMs !== null && (
                  <View style={{ paddingHorizontal: 9, paddingVertical: 4, borderRadius: radius.pill, backgroundColor: palette.mossSoft }}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: palette.moss }}>HRV {body.hrvMs}ms</Text>
                  </View>
                )}
              </View>

              <View style={{ marginTop: 10 }}>
                <HeartRateWaveChart data={body} palette={palette} height={116} overlay="zones" />
              </View>
            </View>

            {/* Workout subsection */}
            <View
              style={{
                marginTop: 12,
                padding: 12,
                borderRadius: radius.medium,
                backgroundColor: workout ? palette.coralSoft : palette.surfaceMuted,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <View>
                <Text style={{ fontSize: 10, fontWeight: '800', letterSpacing: 0.8, color: workout ? palette.coral : palette.inkSoft }}>
                  {workout ? 'WORKOUT' : 'EXERTION'}
                </Text>
                <Text style={{ fontSize: 13, fontWeight: '700', color: palette.ink, marginTop: 2 }}>
                  {workout
                    ? `${workout.workoutType} · ${workout.durationMinutes}m`
                    : body.peakBpm !== null
                      ? `Peak ${body.peakBpm} bpm · calm day`
                      : 'No workout recorded'}
                </Text>
              </View>
              <Text style={{ fontSize: 12, fontWeight: '700', color: workout ? palette.coral : palette.inkSoft }}>
                {workout?.averageHeartRate ? `${Math.round(workout.averageHeartRate)} bpm →` : 'Lens →'}
              </Text>
            </View>
          </Pressable>
        </RevealCard>

        {/* Digital Attention & Devices Card */}
        <RevealCard delay={130} style={{ flexGrow: 1, flexBasis: 310 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Open Digital Attention Lens"
            onPress={() => onOpenLens('digital')}
            style={({ pressed }) => ({
              flex: 1,
              backgroundColor: palette.surface,
              borderRadius: radius.large,
              borderWidth: 1,
              borderColor: palette.line,
              padding: 18,
              opacity: pressed ? 0.94 : 1,
              justifyContent: 'space-between',
            })}
          >
            <View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 10, fontWeight: '800', letterSpacing: 1.2, color: palette.blue }}>
                    DIGITAL · ATTENTION
                  </Text>
                  <Text style={{ fontSize: 28, fontWeight: '700', color: palette.ink, marginTop: 4, letterSpacing: -0.8 }}>
                    {digital.totalMinutes > 0 ? formatMin(digital.totalMinutes) : '—'}
                  </Text>
                  <Text style={{ fontSize: 12, color: palette.inkSoft, marginTop: 2 }}>
                    {digital.devices.length > 0
                      ? digital.devices.map((d) => `${d.deviceLabel} ${formatMin(d.minutes)}`).join(' · ')
                      : 'No digital sessions yet'}
                  </Text>
                </View>
                <AttentionScoreRing
                  score={digital.attentionScore}
                  label={digital.attentionLabel}
                  palette={palette}
                  size={96}
                />
              </View>

              {/* Top apps gradient bars */}
              <View style={{ marginTop: 14, gap: 9 }}>
                {digital.apps.length > 0 ? (
                  digital.apps.slice(0, 4).map((app) => {
                    const maxMin = Math.max(1, digital.apps[0].minutes);
                    return (
                      <View key={`${app.deviceId}:${app.appId}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        <Text numberOfLines={1} style={{ width: 92, fontSize: 12, fontWeight: '600', color: palette.ink }}>
                          {app.appName}
                        </Text>
                        <View style={{ flex: 1, height: 7, borderRadius: 4, backgroundColor: palette.surfaceMuted, overflow: 'hidden' }}>
                          <View
                            style={{
                              height: 7,
                              borderRadius: 4,
                              width: `${Math.max(8, Math.round((app.minutes / maxMin) * 100))}%`,
                              backgroundColor: app.source === 'phone' ? palette.indigo : palette.moss,
                            }}
                          />
                        </View>
                        <Text style={{ minWidth: 42, textAlign: 'right', fontSize: 11, fontWeight: '700', color: palette.inkSoft }}>
                          {formatMin(app.minutes)}
                        </Text>
                      </View>
                    );
                  })
                ) : (
                  <Text style={{ fontSize: 12, color: palette.inkSoft, paddingVertical: 14 }}>
                    Apps and websites appear automatically as you use your computer or iPhone.
                  </Text>
                )}
              </View>
            </View>

            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 14, paddingTop: 10, borderTopWidth: 1, borderTopColor: palette.line }}>
              <Text style={{ fontSize: 11, color: palette.inkSoft }}>
                {digital.handsOnShare !== null ? `${digital.handsOnShare}% hands-on` : 'Attention quality'}
                {digital.switchesPerHour !== null ? ` · ${digital.switchesPerHour}/hr shifts` : ''}
              </Text>
              <Text style={{ fontSize: 12, fontWeight: '700', color: palette.blue }}>Lens →</Text>
            </View>
          </Pressable>
        </RevealCard>
      </View>

      {/* 3. LOWER ANCHOR (+1 PILLAR) — Sleep Architecture */}
      <RevealCard delay={190}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Open Sleep Architecture Lens"
          onPress={() => onOpenLens('sleep')}
          style={({ pressed }) => ({
            backgroundColor: palette.sleepBgStart,
            borderRadius: radius.large,
            borderWidth: 1,
            borderColor: palette.line,
            padding: 18,
            opacity: pressed ? 0.94 : 1,
          })}
        >
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <View>
              <Text style={{ fontSize: 10, fontWeight: '800', letterSpacing: 1.2, color: palette.indigo }}>
                SLEEP · RECOVERY ARCHITECTURE
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10, marginTop: 4 }}>
                <Text style={{ fontSize: 28, fontWeight: '700', color: palette.ink, letterSpacing: -0.8 }}>
                  {sleep.night ? formatMin(sleep.night.durationMinutes) : '—'}
                </Text>
                <Text style={{ fontSize: 12, fontWeight: '600', color: palette.inkSoft }}>
                  {sleep.night
                    ? `${sleep.night.bedtimeLabel} → ${sleep.night.wakeLabel}`
                    : 'Cross-referenced against movement, HR & evening screens'}
                </Text>
              </View>
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              {sleep.night?.qualityScore !== null && sleep.night?.qualityScore !== undefined && (
                <View style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: palette.indigoSoft }}>
                  <Text style={{ fontSize: 12, fontWeight: '800', color: palette.indigo }}>
                    {sleep.night.qualityScore} score
                  </Text>
                </View>
              )}
              <Text style={{ fontSize: 12, fontWeight: '700', color: palette.indigo }}>Inspect sleep →</Text>
            </View>
          </View>

          <View style={{ marginTop: 14 }}>
            <SleepHypnogramBar stages={sleep.night?.stages ?? []} palette={palette} height={24} />
          </View>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 8, marginTop: 10 }}>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 14 }}>
              {(sleep.night?.stages ?? []).map((s) => (
                <Text key={s.stage} style={{ fontSize: 11, fontWeight: '600', color: palette.inkSoft }}>
                  {s.stage.toUpperCase()} {formatMin(s.minutes)}
                </Text>
              ))}
              {!sleep.night && (
                <Text style={{ fontSize: 11, color: palette.inkSoft }}>
                  Deep · REM · Core · Awake stages appear automatically once Apple HealthKit syncs.
                </Text>
              )}
            </View>
            {sleep.night?.bedtimeDeltaMinutes !== null && sleep.night?.bedtimeDeltaMinutes !== undefined && Math.abs(sleep.night.bedtimeDeltaMinutes) >= 5 && (
              <Text style={{ fontSize: 11, fontWeight: '700', color: sleep.night.bedtimeDeltaMinutes > 0 ? palette.coral : palette.moss }}>
                {sleep.night.bedtimeDeltaMinutes > 0 ? `+${sleep.night.bedtimeDeltaMinutes}m later` : `${sleep.night.bedtimeDeltaMinutes}m earlier`} vs baseline
              </Text>
            )}
          </View>
        </Pressable>
      </RevealCard>
    </View>
  );
}

function formatMin(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m >= 60) return `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`;
  return `${m}m`;
}
