import { Text, View } from 'react-native';
import type {
  BodyDenominatorView,
  DenominatorKind,
  DigitalDenominatorView,
  LocationDenominatorView,
  SleepDenominatorView,
} from '../analytics/denominatorLensEngine';
import { radius, useTheme } from '../theme';
import { GlassBevelCard, LivingPrismOrb, RollingNumber } from './AtmosphereEngine';
import {
  AttentionScoreRing,
  HeartRateWaveChart,
  RevealCard,
  SleepHypnogramBar,
} from './BentoVisuals';
import { InteractiveLifeMap } from './InteractiveLifeMap';

interface Props {
  location: LocationDenominatorView;
  body: BodyDenominatorView;
  digital: DigitalDenominatorView;
  sleep: SleepDenominatorView;
  onOpenLens: (kind: DenominatorKind) => void;
}

/**
 * ATIRA's Bevel × Opal 3+1 Home Canvas:
 *   0. Living Prism Synthesis Banner (signature 3D glass orb + 1 hero score + plain-English coaching)
 *   1. Hero Map Card (Location & Day Trail)
 *   2. Middle Split: Body / Heart Rate Wave + Digital Attention Ring & Apps
 *   3. Lower Anchor (+1): Sleep Architecture Hypnogram & Score
 *
 * Every card is built with physical frosted-glass materiality and opens smoothly
 * into its dedicated Denominator Lens on tap.
 */
export function TimelineBentoDashboard({ location, body, digital, sleep, onOpenLens }: Props) {
  const { palette } = useTheme();
  const hasLocation = location.places.length > 0 || location.dayTrails.length > 0;
  const hasBody = body.restingBpm !== null || body.points.length > 0;
  const hasDigital = digital.totalMinutes > 0;
  const hasSleep = Boolean(sleep.night);
  const workout = body.workouts[0] ?? null;

  // Derive honest normalized pillar energy (0.2..1.0) for the 3D Living Prism Orb
  const movementEnergy = hasLocation ? Math.min(1, 0.35 + location.dayDistanceKm / 12) : 0.22;
  const bodyEnergy = body.peakBpm !== null ? Math.min(1, 0.35 + (body.peakBpm - 60) / 110) : 0.22;
  const attentionEnergy = digital.attentionScore !== null ? Math.max(0.25, digital.attentionScore / 100) : (hasDigital ? 0.55 : 0.22);
  const sleepEnergy = sleep.night?.qualityScore !== null && sleep.night?.qualityScore !== undefined
    ? Math.max(0.25, sleep.night.qualityScore / 100)
    : (sleep.night ? Math.min(1, sleep.night.durationMinutes / 480) : 0.22);

  const livePillarCount = [hasLocation, hasBody, hasDigital, hasSleep].filter(Boolean).length;
  const scoredComponents: number[] = [];
  if (sleep.night?.qualityScore !== null && sleep.night?.qualityScore !== undefined) scoredComponents.push(sleep.night.qualityScore);
  if (digital.attentionScore !== null) scoredComponents.push(digital.attentionScore);
  if (hasLocation) scoredComponents.push(Math.min(100, Math.round(58 + location.dayDistanceKm * 5)));
  if (body.hrvMs !== null) scoredComponents.push(Math.min(100, Math.round(45 + body.hrvMs * 0.75)));
  const equilibriumScore = scoredComponents.length >= 2
    ? Math.round(scoredComponents.reduce((a, b) => a + b, 0) / scoredComponents.length)
    : null;

  const coachingLine = buildPlainEnglishCoaching({ location, body, digital, sleep, hasLocation, hasBody, hasDigital, hasSleep });

  return (
    <View style={{ gap: 16 }}>
      {/* 0. SIGNATURE 3D LIVING PRISM HERO — Opal Atmosphere × Bevel Plain-English Coaching */}
      <RevealCard delay={0}>
        <GlassBevelCard elevated accentGlow={palette.moss} padding={20}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 18 }}>
            <LivingPrismOrb
              size={112}
              movementEnergy={movementEnergy}
              bodyEnergy={bodyEnergy}
              attentionEnergy={attentionEnergy}
              sleepEnergy={sleepEnergy}
              palette={palette}
            />

            <View style={{ flex: 1, minWidth: 220, gap: 6 }}>
              <Text style={{ fontSize: 10, fontWeight: '800', letterSpacing: 1.4, color: palette.moss }}>
                DAILY EQUILIBRIUM · {livePillarCount} OF 4 PILLARS LIVE
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10 }}>
                {equilibriumScore !== null ? (
                  <>
                    <RollingNumber
                      value={equilibriumScore}
                      style={{ fontSize: 40, fontWeight: '700', color: palette.ink, letterSpacing: -1.4 }}
                    />
                    <Text style={{ fontSize: 13, fontWeight: '600', color: palette.inkSoft }}>
                      / 100 rhythm balance
                    </Text>
                  </>
                ) : (
                  <Text style={{ fontSize: 26, fontWeight: '700', color: palette.ink, letterSpacing: -0.8 }}>
                    {hasDigital ? `${formatMin(digital.totalMinutes)} captured` : 'Listening quietly'}
                  </Text>
                )}
              </View>
              <Text style={{ fontSize: 13, lineHeight: 20, color: palette.inkSoft, maxWidth: 540 }}>
                {coachingLine}
              </Text>
            </View>
          </View>
        </GlassBevelCard>
      </RevealCard>

      {/* 1. HERO MAP CARD — Location & Movement */}
      <RevealCard delay={55}>
        <GlassBevelCard
          onPress={() => onOpenLens('location')}
          accessibilityLabel="Open Location Map Lens"
          accentGlow={palette.moss}
          padding={18}
        >
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <View>
              <Text style={{ fontSize: 10, fontWeight: '800', letterSpacing: 1.3, color: palette.moss }}>
                LOCATION · DAY TRAIL
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 2 }}>
                {hasLocation ? (
                  <>
                    <RollingNumber
                      value={location.dayDistanceKm}
                      decimals={1}
                      suffix=" km"
                      style={{ fontSize: 24, fontWeight: '700', color: palette.ink, letterSpacing: -0.6 }}
                    />
                    <Text style={{ fontSize: 13, fontWeight: '600', color: palette.inkSoft }}>
                      · {location.dayStopCount} {location.dayStopCount === 1 ? 'place' : 'places'}
                    </Text>
                  </>
                ) : (
                  <Text style={{ fontSize: 20, fontWeight: '700', color: palette.ink, letterSpacing: -0.4 }}>
                    Your geography awaits
                  </Text>
                )}
              </View>
            </View>
            <View style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: palette.mossSoft }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: palette.moss }}>Inspect map →</Text>
            </View>
          </View>

          <InteractiveLifeMap data={location} palette={palette} height={240} overlay="trail" interactive={false} />

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
            {hasLocation ? (
              location.places.filter((p) => p.dayMinutes > 0).slice(0, 4).map((place) => (
                <View
                  key={place.placeId}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 6,
                    paddingHorizontal: 11,
                    paddingVertical: 5,
                    borderRadius: radius.pill,
                    backgroundColor: palette.recessedWell,
                    borderWidth: 1,
                    borderColor: palette.glassBorder,
                  }}
                >
                  <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: place.isHome ? palette.indigo : palette.moss }} />
                  <Text style={{ fontSize: 11, fontWeight: '600', color: palette.ink }}>{place.label}</Text>
                  <Text style={{ fontSize: 11, color: palette.inkSoft, fontVariant: ['tabular-nums'] }}>{formatMin(place.dayMinutes)}</Text>
                </View>
              ))
            ) : (
              <Text style={{ fontSize: 12, color: palette.inkSoft }}>
                Tap to explore Location Lens · syncs automatically once iPhone connects.
              </Text>
            )}
          </View>
        </GlassBevelCard>
      </RevealCard>

      {/* 2. MIDDLE SPLIT — Body (HR + Workout) & Digital Attention */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 16 }}>
        {/* Body & Heart Rate Card */}
        <RevealCard delay={110} style={{ flexGrow: 1, flexBasis: 310 }}>
          <GlassBevelCard
            onPress={() => onOpenLens('body')}
            accessibilityLabel="Open Body and Heart Rate Lens"
            accentGlow={palette.coral}
            padding={18}
            style={{ flex: 1, justifyContent: 'space-between' }}
          >
            <View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                <View>
                  <Text style={{ fontSize: 10, fontWeight: '800', letterSpacing: 1.3, color: palette.coral }}>
                    BODY · HEART RATE
                  </Text>
                  <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8, marginTop: 4 }}>
                    {body.restingBpm !== null ? (
                      <RollingNumber
                        value={body.restingBpm}
                        style={{ fontSize: 32, fontWeight: '700', color: palette.ink, letterSpacing: -1.0 }}
                      />
                    ) : (
                      <Text style={{ fontSize: 32, fontWeight: '700', color: palette.ink, letterSpacing: -1.0 }}>—</Text>
                    )}
                    <Text style={{ fontSize: 12, fontWeight: '600', color: palette.inkSoft }}>
                      {body.restingBpm !== null ? 'bpm resting' : 'Waiting for HealthKit'}
                    </Text>
                  </View>
                </View>
                {body.hrvMs !== null && (
                  <View style={{ paddingHorizontal: 10, paddingVertical: 5, borderRadius: radius.pill, backgroundColor: palette.mossSoft }}>
                    <Text style={{ fontSize: 11, fontWeight: '700', color: palette.moss, fontVariant: ['tabular-nums'] }}>HRV {body.hrvMs}ms</Text>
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
                padding: 13,
                borderRadius: radius.medium,
                backgroundColor: workout ? palette.coralSoft : palette.recessedWell,
                borderWidth: 1,
                borderColor: palette.glassBorder,
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <View>
                <Text style={{ fontSize: 10, fontWeight: '800', letterSpacing: 0.9, color: workout ? palette.coral : palette.inkSoft }}>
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
              <Text style={{ fontSize: 12, fontWeight: '700', color: workout ? palette.coral : palette.inkSoft, fontVariant: ['tabular-nums'] }}>
                {workout?.averageHeartRate ? `${Math.round(workout.averageHeartRate)} bpm →` : 'Lens →'}
              </Text>
            </View>
          </GlassBevelCard>
        </RevealCard>

        {/* Digital Attention & Devices Card */}
        <RevealCard delay={165} style={{ flexGrow: 1, flexBasis: 310 }}>
          <GlassBevelCard
            onPress={() => onOpenLens('digital')}
            accessibilityLabel="Open Digital Attention Lens"
            accentGlow={palette.blue}
            padding={18}
            style={{ flex: 1, justifyContent: 'space-between' }}
          >
            <View>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <View style={{ flex: 1 }}>
                  <Text style={{ fontSize: 10, fontWeight: '800', letterSpacing: 1.3, color: palette.blue }}>
                    DIGITAL · ATTENTION
                  </Text>
                  <Text style={{ fontSize: 32, fontWeight: '700', color: palette.ink, marginTop: 4, letterSpacing: -1.0, fontVariant: ['tabular-nums'] }}>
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
                  size={108}
                />
              </View>

              {/* Top apps gradient bars */}
              <View style={{ marginTop: 14, gap: 9 }}>
                {digital.apps.length > 0 ? (
                  digital.apps.slice(0, 4).map((app) => {
                    const maxMin = Math.max(1, digital.apps[0].minutes);
                    return (
                      <View key={`${app.deviceId}:${app.appId}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                        <Text numberOfLines={1} style={{ width: 98, fontSize: 12, fontWeight: '600', color: palette.ink }}>
                          {app.appName}
                        </Text>
                        <View style={{ flex: 1, height: 7, borderRadius: 4, backgroundColor: palette.recessedWell, overflow: 'hidden' }}>
                          <View
                            style={{
                              height: 7,
                              borderRadius: 4,
                              width: `${Math.max(8, Math.round((app.minutes / maxMin) * 100))}%`,
                              backgroundColor: app.source === 'phone' ? palette.indigo : palette.moss,
                            }}
                          />
                        </View>
                        <Text style={{ minWidth: 44, textAlign: 'right', fontSize: 11, fontWeight: '700', color: palette.inkSoft, fontVariant: ['tabular-nums'] }}>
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

            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: 14, paddingTop: 11, borderTopWidth: 1, borderTopColor: palette.glassBorder }}>
              <Text style={{ fontSize: 11, color: palette.inkSoft, fontVariant: ['tabular-nums'] }}>
                {digital.handsOnShare !== null ? `${digital.handsOnShare}% hands-on` : 'Attention quality'}
                {digital.switchesPerHour !== null ? ` · ${digital.switchesPerHour}/hr shifts` : ''}
              </Text>
              <Text style={{ fontSize: 12, fontWeight: '700', color: palette.blue }}>Lens →</Text>
            </View>
          </GlassBevelCard>
        </RevealCard>
      </View>

      {/* 3. LOWER ANCHOR (+1 PILLAR) — Sleep Architecture */}
      <RevealCard delay={220}>
        <GlassBevelCard
          onPress={() => onOpenLens('sleep')}
          accessibilityLabel="Open Sleep Architecture Lens"
          accentGlow={palette.indigo}
          padding={18}
        >
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
            <View>
              <Text style={{ fontSize: 10, fontWeight: '800', letterSpacing: 1.3, color: palette.indigo }}>
                SLEEP · RECOVERY ARCHITECTURE
              </Text>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 10, marginTop: 4 }}>
                <Text style={{ fontSize: 30, fontWeight: '700', color: palette.ink, letterSpacing: -0.9, fontVariant: ['tabular-nums'] }}>
                  {sleep.night ? formatMin(sleep.night.durationMinutes) : '—'}
                </Text>
                <Text style={{ fontSize: 12, fontWeight: '600', color: palette.inkSoft, fontVariant: ['tabular-nums'] }}>
                  {sleep.night
                    ? `${sleep.night.bedtimeLabel} → ${sleep.night.wakeLabel}`
                    : 'Cross-referenced against movement, HR & evening screens'}
                </Text>
              </View>
            </View>

            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              {sleep.night?.qualityScore !== null && sleep.night?.qualityScore !== undefined && (
                <View style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: palette.indigoSoft }}>
                  <RollingNumber
                    value={sleep.night.qualityScore}
                    suffix=" score"
                    style={{ fontSize: 12, fontWeight: '800', color: palette.indigo }}
                  />
                </View>
              )}
              <Text style={{ fontSize: 12, fontWeight: '700', color: palette.indigo }}>Inspect sleep →</Text>
            </View>
          </View>

          <View style={{ marginTop: 14 }}>
            <SleepHypnogramBar stages={sleep.night?.stages ?? []} palette={palette} height={84} />
          </View>

          {sleep.night?.bedtimeDeltaMinutes !== null && sleep.night?.bedtimeDeltaMinutes !== undefined && Math.abs(sleep.night.bedtimeDeltaMinutes) >= 5 && (
            <View style={{ flexDirection: 'row', justifyContent: 'flex-end', marginTop: 8 }}>
              <Text style={{ fontSize: 11, fontWeight: '700', color: sleep.night.bedtimeDeltaMinutes > 0 ? palette.coral : palette.moss, fontVariant: ['tabular-nums'] }}>
                {sleep.night.bedtimeDeltaMinutes > 0 ? `+${sleep.night.bedtimeDeltaMinutes}m later` : `${sleep.night.bedtimeDeltaMinutes}m earlier`} vs baseline
              </Text>
            </View>
          )}
        </GlassBevelCard>
      </RevealCard>
    </View>
  );
}

function buildPlainEnglishCoaching({
  location,
  body,
  digital,
  sleep,
  hasLocation,
  hasBody,
  hasDigital,
  hasSleep,
}: {
  location: LocationDenominatorView;
  body: BodyDenominatorView;
  digital: DigitalDenominatorView;
  sleep: SleepDenominatorView;
  hasLocation: boolean;
  hasBody: boolean;
  hasDigital: boolean;
  hasSleep: boolean;
}): string {
  const parts: string[] = [];
  if (hasSleep && sleep.night) {
    parts.push(`${formatMin(sleep.night.durationMinutes)} sleep anchored your baseline`);
  }
  if (hasBody && body.workouts[0]) {
    const w = body.workouts[0];
    parts.push(`${w.durationMinutes}m ${w.workoutType.toLowerCase()} drove today’s exertion`);
  } else if (hasLocation && location.dayDistanceKm >= 1) {
    parts.push(`${location.dayDistanceKm.toFixed(1)} km across ${location.dayStopCount} places`);
  }
  if (hasDigital && digital.attentionScore !== null) {
    parts.push(
      digital.attentionScore >= 70
        ? `digital focus stayed steady (${digital.attentionScore}/100)`
        : `frequent screen switching softened focus (${digital.attentionScore}/100)`,
    );
  }
  if (parts.length === 0) {
    return 'Passive collection runs quietly in the background — connect iPhone to bring movement, heart rate, and sleep alongside your computer.';
  }
  const sentence = parts.join(', ');
  return `${sentence.charAt(0).toUpperCase()}${sentence.slice(1)}.`;
}

function formatMin(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m >= 60) return `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`;
  return `${m}m`;
}
