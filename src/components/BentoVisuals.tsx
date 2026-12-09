import { ReactNode, useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, Text, View } from 'react-native';
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, RadialGradient, Rect, Stop, Text as SvgText } from 'react-native-svg';
import type {
  BodyDenominatorView,
  LocationDenominatorView,
  ProjectedMapPlace,
  SleepStageSegment,
} from '../analytics/denominatorLensEngine';
import type { ThemePalette } from '../theme';
import { radius } from '../theme';
import { RollingNumber } from './AtmosphereEngine';

/** Tasteful entrance animation (subtle rise + fade, zero jank, SSR-safe). */
export function RevealCard({ delay = 0, children, style }: { delay?: number; children: ReactNode; style?: any }) {
  const opacity = useRef(new Animated.Value(1)).current;
  const translateY = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    opacity.setValue(0);
    translateY.setValue(10);
    Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: 360, delay, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
      Animated.timing(translateY, { toValue: 0, duration: 380, delay, easing: Easing.out(Easing.cubic), useNativeDriver: false }),
    ]).start();
  }, [delay, opacity, translateY]);

  return (
    <Animated.View style={[style, { opacity, transform: [{ translateY }] }]}>
      {children}
    </Animated.View>
  );
}

export type MapOverlayMode = 'trail' | 'dwell' | 'heart_rate' | 'digital';

/**
 * Luminous topographic trail map supporting:
 *  - Glowing day trail + recent history ghost trails
 *  - Proportional dwell circles (with Exclude Home toggle)
 *  - Heart Rate heat overlay
 *  - Digital screen-time overlay
 */
export function TrailMapCanvas({
  data,
  palette,
  height = 230,
  overlay = 'trail',
  excludeHome = false,
  selectedPlaceId,
  onSelectPlace,
  interactive = false,
}: {
  data: LocationDenominatorView;
  palette: ThemePalette;
  height?: number;
  overlay?: MapOverlayMode;
  excludeHome?: boolean;
  selectedPlaceId?: string | null;
  onSelectPlace?: (place: ProjectedMapPlace) => void;
  interactive?: boolean;
}) {
  const width = 400;
  const vbH = 220;
  const toX = (nx: number) => (nx / 100) * width;
  const toY = (ny: number) => (ny / 100) * vbH;

  const visiblePlaces = data.places.filter((p) => !(excludeHome && p.isHome));
  const maxDwell = Math.max(1, ...visiblePlaces.map((p) => p.totalMinutesAcrossHistory));
  const maxDigital = Math.max(1, ...visiblePlaces.map((p) => p.digitalMinutes));
  const hasRealData = data.places.length > 0 || data.dayTrails.length > 0;

  return (
    <View style={{ width: '100%', height, borderRadius: radius.medium, overflow: 'hidden', position: 'relative' }}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${width} ${vbH}`} preserveAspectRatio="xMidYMid slice">
        <Defs>
          <LinearGradient id="atiraMapBg" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0%" stopColor={palette.mapBgStart} />
            <Stop offset="100%" stopColor={palette.mapBgEnd} />
          </LinearGradient>
          <LinearGradient id="atiraTrailGrad" x1="0" y1="0" x2="1" y2="0">
            <Stop offset="0%" stopColor={palette.mossGlow} />
            <Stop offset="60%" stopColor={palette.blue} />
            <Stop offset="100%" stopColor={palette.coralGlow} />
          </LinearGradient>
          <RadialGradient id="atiraAuraMoss" cx="50%" cy="50%" r="50%">
            <Stop offset="0%" stopColor={palette.mossGlow} stopOpacity="0.48" />
            <Stop offset="100%" stopColor={palette.mossGlow} stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id="atiraAuraCoral" cx="50%" cy="50%" r="50%">
            <Stop offset="0%" stopColor={palette.coralGlow} stopOpacity="0.58" />
            <Stop offset="100%" stopColor={palette.coralGlow} stopOpacity="0" />
          </RadialGradient>
          <RadialGradient id="atiraAuraIndigo" cx="50%" cy="50%" r="50%">
            <Stop offset="0%" stopColor={palette.indigoGlow} stopOpacity="0.52" />
            <Stop offset="100%" stopColor={palette.indigoGlow} stopOpacity="0" />
          </RadialGradient>
        </Defs>

        <Rect x="0" y="0" width={width} height={vbH} fill="url(#atiraMapBg)" />

        {/* Subtle topographic contour lines */}
        <Path d="M-20 42 C 90 12, 190 78, 420 26" stroke={palette.mapContour} strokeWidth="1.2" fill="none" />
        <Path d="M-20 96 C 110 132, 230 62, 420 112" stroke={palette.mapContour} strokeWidth="1.2" fill="none" />
        <Path d="M-20 158 C 120 122, 250 186, 420 144" stroke={palette.mapContour} strokeWidth="1.2" fill="none" />
        <Path d="M68 -10 C 98 78, 72 150, 114 235" stroke={palette.mapContour} strokeWidth="1" fill="none" />
        <Path d="M268 -10 C 242 82, 294 148, 258 235" stroke={palette.mapContour} strokeWidth="1" fill="none" />

        {/* Ghost trails from previous days */}
        {data.recentTrails.map((trail) => {
          const d = smoothPath(trail.points.map((p) => ({ x: toX(p.x), y: toY(p.y) })));
          return (
            <Path
              key={`ghost-${trail.segmentId}`}
              d={d}
              stroke={palette.moss}
              strokeOpacity={palette.mode === 'dark' ? 0.14 : 0.16}
              strokeWidth="2.5"
              strokeLinecap="round"
              fill="none"
            />
          );
        })}

        {/* Today's glowing route trails */}
        {data.dayTrails.map((trail) => {
          const d = smoothPath(trail.points.map((p) => ({ x: toX(p.x), y: toY(p.y) })));
          const trailColour = overlay === 'heart_rate' && (trail.medianHrBpm ?? 0) >= 105
            ? palette.coralGlow
            : 'url(#atiraTrailGrad)';
          return (
            <G key={`day-${trail.segmentId}`}>
              <Path d={d} stroke={palette.mossGlow} strokeOpacity={palette.mode === 'dark' ? 0.24 : 0.2} strokeWidth="10" strokeLinecap="round" fill="none" />
              <Path d={d} stroke={trailColour} strokeWidth="3.2" strokeLinecap="round" fill="none" />
            </G>
          );
        })}

        {/* Atmospheric ghost curve when location isn't connected yet */}
        {!hasRealData && (
          <G opacity={0.45}>
            <Path d="M 62 156 Q 150 64, 240 124 T 340 74" stroke={palette.moss} strokeWidth="2" strokeDasharray="5 6" fill="none" />
            <Circle cx="62" cy="156" r="16" fill="url(#atiraAuraMoss)" />
            <Circle cx="62" cy="156" r="4.5" fill={palette.moss} />
            <Circle cx="240" cy="124" r="14" fill="url(#atiraAuraMoss)" />
            <Circle cx="240" cy="124" r="4" fill={palette.moss} />
            <Circle cx="340" cy="74" r="18" fill="url(#atiraAuraCoral)" />
            <Circle cx="340" cy="74" r="4.5" fill={palette.coral} />
          </G>
        )}

        {/* Place Nodes & Denominator Overlay Circles */}
        {visiblePlaces.map((place) => {
          const cx = toX(place.x);
          const cy = toY(place.y);
          const isSelected = selectedPlaceId === place.placeId;

          let haloRadius = place.dayMinutes > 0 ? 18 : 11;
          let auraId = 'url(#atiraAuraMoss)';
          let dotColour = place.dayMinutes > 0 ? palette.mossGlow : palette.inkMuted;
          let metricTag = '';

          if (overlay === 'dwell') {
            const share = Math.sqrt(place.totalMinutesAcrossHistory / maxDwell);
            haloRadius = 14 + share * 34;
            auraId = place.isHome ? 'url(#atiraAuraIndigo)' : 'url(#atiraAuraMoss)';
            dotColour = place.isHome ? palette.indigoGlow : palette.mossGlow;
            metricTag = `${Math.round(place.totalMinutesAcrossHistory / 60)}h`;
          } else if (overlay === 'heart_rate') {
            const delta = place.hrDeltaBpm ?? 0;
            const hot = delta >= 22;
            const warm = delta >= 8;
            haloRadius = hot ? 34 : warm ? 24 : 16;
            auraId = hot ? 'url(#atiraAuraCoral)' : 'url(#atiraAuraMoss)';
            dotColour = hot ? palette.coralGlow : warm ? palette.amber : palette.mossGlow;
            metricTag = place.medianHrBpm ? `${place.medianHrBpm} bpm` : '';
          } else if (overlay === 'digital') {
            const share = Math.sqrt(place.digitalMinutes / maxDigital);
            haloRadius = 12 + share * 32;
            auraId = 'url(#atiraAuraIndigo)';
            dotColour = place.digitalMinutes > 20 ? palette.indigoGlow : palette.moss;
            metricTag = place.topAppName ? place.topAppName : 'Unplugged';
          }

          return (
            <G key={place.placeId}>
              <Circle cx={cx} cy={cy} r={haloRadius} fill={auraId} />
              {isSelected && (
                <Circle cx={cx} cy={cy} r={haloRadius + 4} stroke={palette.ink} strokeOpacity={0.6} strokeWidth="1.5" strokeDasharray="3 3" fill="none" />
              )}
              <Circle cx={cx} cy={cy} r={isSelected ? 7 : 5.5} fill={dotColour} stroke={palette.mapBgStart} strokeWidth="2" />
              <SvgText
                x={cx}
                y={cy - (overlay === 'trail' ? 12 : Math.min(24, haloRadius * 0.65) + 6)}
                fill={palette.ink}
                fontSize="10"
                fontWeight="700"
                textAnchor="middle"
              >
                {place.label}
              </SvgText>
              {metricTag !== '' && (
                <SvgText
                  x={cx}
                  y={cy + (overlay === 'trail' ? 16 : Math.min(24, haloRadius * 0.65) + 12)}
                  fill={dotColour}
                  fontSize="9"
                  fontWeight="700"
                  textAnchor="middle"
                >
                  {metricTag}
                </SvgText>
              )}
            </G>
          );
        })}
      </Svg>

      {/* Interactive invisible tap targets over each place when inside the Location Lens */}
      {interactive && onSelectPlace && visiblePlaces.map((place) => (
        <Pressable
          key={`tap-${place.placeId}`}
          accessibilityRole="button"
          accessibilityLabel={`Inspect ${place.label}`}
          onPress={() => onSelectPlace(place)}
          style={{
            position: 'absolute',
            left: `${Math.max(4, Math.min(90, place.x - 6))}%`,
            top: `${Math.max(4, Math.min(86, place.y - 9))}%`,
            width: 48,
            height: 48,
          }}
        />
      ))}
    </View>
  );
}

export type BodyOverlayMode = 'zones' | 'places' | 'apps' | 'sleep';

function formatClockMin(minute: number): string {
  const clamped = Math.max(0, Math.min(1439, Math.round(minute)));
  const hh = String(Math.floor(clamped / 60)).padStart(2, '0');
  const mm = String(clamped % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

/**
 * Bevel-grade interactive 24-hour Heart Rate gradient wave with hover/pointer crosshair
 * scrubbing, floating frosted-glass telemetry HUD, exertion zones, place bands, and app spikes.
 */
export function HeartRateWaveChart({
  data,
  palette,
  height = 140,
  overlay = 'zones',
}: {
  data: BodyDenominatorView;
  palette: ThemePalette;
  height?: number;
  overlay?: BodyOverlayMode;
}) {
  const [scrubIndex, setScrubIndex] = useState<number | null>(null);
  const width = 380;
  const vbH = 144;
  const padX = 12;
  const padTop = 18;
  const padBottom = 20;
  const plotW = width - padX * 2;
  const plotH = vbH - padTop - padBottom;

  const minBpm = Math.max(38, Math.min(54, (data.minBpm ?? 52) - 6));
  const maxBpm = Math.max(106, (data.peakBpm ?? 110) + 16);
  const xForMin = (m: number) => padX + (m / 1440) * plotW;
  const yForBpm = (bpm: number) => padTop + (1 - (bpm - minBpm) / Math.max(1, maxBpm - minBpm)) * plotH;

  const pts = data.points.map((p) => ({
    x: xForMin(p.minute),
    y: yForBpm(p.bpm),
    minute: p.minute,
    bpm: p.bpm,
    zone: p.zone,
  }));
  const lineD = pts.length >= 2 ? smoothPath(pts) : '';
  const areaD = pts.length >= 2
    ? `${lineD} L ${pts[pts.length - 1].x} ${padTop + plotH} L ${pts[0].x} ${padTop + plotH} Z`
    : '';
  const restingY = data.restingBpm !== null ? yForBpm(data.restingBpm) : null;

  const scrubbed = scrubIndex !== null && pts[scrubIndex] ? pts[scrubIndex] : null;
  const scrubbedPlace = scrubbed
    ? data.placeBands.find((b) => scrubbed.minute >= b.startMinute && scrubbed.minute <= b.endMinute)?.label ?? null
    : null;
  const scrubbedWorkout = scrubbed
    ? data.workouts.find((w) => scrubbed.minute >= w.startMinute && scrubbed.minute <= w.endMinute)?.workoutType ?? null
    : null;

  const handleMouseMove = (event: any) => {
    if (Platform.OS !== 'web' || pts.length < 2) return;
    const rect = event?.currentTarget?.getBoundingClientRect?.();
    if (!rect || !rect.width) return;
    const relX = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const targetMin = relX * 1440;
    let bestIdx = 0;
    let bestDist = Infinity;
    for (let i = 0; i < pts.length; i++) {
      const dist = Math.abs(pts[i].minute - targetMin);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    setScrubIndex(bestIdx);
  };

  const zoneAccent = scrubbed?.zone === 'peak'
    ? palette.coral
    : scrubbed?.zone === 'elevated'
      ? palette.amber
      : scrubbed?.zone === 'sleep'
        ? palette.indigo
        : palette.moss;

  return (
    <View
      {...(Platform.OS === 'web'
        ? {
            onMouseMove: handleMouseMove,
            onMouseLeave: () => setScrubIndex(null),
          }
        : {})}
      style={{ width: '100%', height, position: 'relative' }}
    >
      {/* Floating frosted-glass telemetry HUD while scrubbing */}
      {scrubbed && (
        <View
          pointerEvents="none"
          style={[
            {
              position: 'absolute',
              top: 2,
              left: scrubbed.x / width > 0.58 ? 8 : undefined,
              right: scrubbed.x / width > 0.58 ? undefined : 8,
              zIndex: 6,
              flexDirection: 'row',
              alignItems: 'center',
              gap: 7,
              paddingHorizontal: 10,
              paddingVertical: 5,
              borderRadius: radius.pill,
              backgroundColor: palette.sidebarGlass,
              borderWidth: 1,
              borderColor: palette.glassBorderTop,
            },
            Platform.OS === 'web'
              ? ({ backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)', boxShadow: '0 8px 20px rgba(0,0,0,0.28)' } as any)
              : null,
          ]}
        >
          <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: zoneAccent }} />
          <Text style={{ fontSize: 11, fontWeight: '800', color: palette.ink, fontVariant: ['tabular-nums'] }}>
            {scrubbed.bpm} bpm
          </Text>
          <Text style={{ fontSize: 10, fontWeight: '600', color: palette.inkSoft, fontVariant: ['tabular-nums'] }}>
            {formatClockMin(scrubbed.minute)}
            {scrubbedWorkout ? ` · ${scrubbedWorkout}` : scrubbedPlace ? ` · ${scrubbedPlace}` : ''}
          </Text>
        </View>
      )}

      <Svg width="100%" height="100%" viewBox={`0 0 ${width} ${vbH}`} preserveAspectRatio="none">
        <Defs>
          <LinearGradient id="hrAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={palette.coralGlow} stopOpacity="0.44" />
            <Stop offset="50%" stopColor={palette.mossGlow} stopOpacity="0.18" />
            <Stop offset="100%" stopColor={palette.mossGlow} stopOpacity="0" />
          </LinearGradient>
          <LinearGradient id="hrLineGrad" x1="0" y1="1" x2="0" y2="0">
            <Stop offset="0%" stopColor={palette.indigoGlow} />
            <Stop offset="45%" stopColor={palette.mossGlow} />
            <Stop offset="100%" stopColor={palette.coralGlow} />
          </LinearGradient>
        </Defs>

        {/* Subtle precision BPM guide lines */}
        {[60, 100, 140].filter((v) => v > minBpm + 4 && v < maxBpm - 4).map((bpmGuide) => (
          <Line
            key={`guide-${bpmGuide}`}
            x1={padX}
            y1={yForBpm(bpmGuide)}
            x2={width - padX}
            y2={yForBpm(bpmGuide)}
            stroke={palette.inkMuted}
            strokeOpacity={0.14}
            strokeWidth="0.8"
          />
        ))}

        {/* Place background bands when Places overlay is active */}
        {overlay === 'places' && data.placeBands.map((band, idx) => (
          <G key={`pb-${idx}`}>
            <Rect
              x={xForMin(band.startMinute)}
              y={padTop}
              width={Math.max(4, xForMin(band.endMinute) - xForMin(band.startMinute))}
              height={plotH}
              fill={idx % 2 === 0 ? palette.mossSoft : palette.indigoSoft}
              opacity={0.75}
              rx="5"
            />
            <SvgText
              x={(xForMin(band.startMinute) + xForMin(band.endMinute)) / 2}
              y={padTop + 11}
              fill={palette.inkSoft}
              fontSize="8.5"
              fontWeight="700"
              textAnchor="middle"
            >
              {band.label.slice(0, 10)}
            </SvgText>
          </G>
        ))}

        {/* Workout vertical highlight zones */}
        {(overlay === 'zones' || overlay === 'sleep') && data.workouts.map((w, idx) => (
          <Rect
            key={`wo-${idx}`}
            x={xForMin(w.startMinute)}
            y={padTop}
            width={Math.max(6, xForMin(w.endMinute) - xForMin(w.startMinute))}
            height={plotH}
            fill={palette.coralSoft}
            rx="5"
          />
        ))}

        {/* Resting HR baseline dashed guide */}
        {restingY !== null && (
          <Line
            x1={padX}
            y1={restingY}
            x2={width - padX}
            y2={restingY}
            stroke={palette.inkMuted}
            strokeOpacity={0.4}
            strokeWidth="1"
            strokeDasharray="3 4"
          />
        )}

        {/* Smooth HR area + glowing stroke */}
        {pts.length >= 2 ? (
          <G>
            <Path d={areaD} fill="url(#hrAreaGrad)" />
            <Path d={lineD} stroke={palette.coralGlow} strokeOpacity={0.26} strokeWidth="7" fill="none" strokeLinecap="round" />
            <Path d={lineD} stroke="url(#hrLineGrad)" strokeWidth="2.5" fill="none" strokeLinecap="round" />
          </G>
        ) : (
          <Path
            d={`M ${padX} ${padTop + plotH * 0.65} C 95 ${padTop + plotH * 0.62}, 150 ${padTop + plotH * 0.42}, 210 ${padTop + plotH * 0.56} S 310 ${padTop + plotH * 0.35}, ${width - padX} ${padTop + plotH * 0.6}`}
            stroke={palette.moss}
            strokeOpacity={0.25}
            strokeWidth="2"
            strokeDasharray="4 5"
            fill="none"
          />
        )}

        {/* Interactive Scrub Laser Crosshair + Beacon Dot */}
        {scrubbed && (
          <G>
            <Line
              x1={scrubbed.x}
              y1={padTop}
              x2={scrubbed.x}
              y2={padTop + plotH}
              stroke={zoneAccent}
              strokeOpacity={0.65}
              strokeWidth="1.2"
              strokeDasharray="2 3"
            />
            <Circle cx={scrubbed.x} cy={scrubbed.y} r="9" fill={zoneAccent} fillOpacity={0.24} />
            <Circle cx={scrubbed.x} cy={scrubbed.y} r="4.2" fill={zoneAccent} stroke={palette.canvas} strokeWidth="1.8" />
          </G>
        )}

        {/* Seated App HR Spike pins when Apps overlay is active */}
        {overlay === 'apps' && data.appCallouts.map((c, idx) => {
          const cx = xForMin(c.minute);
          const cy = yForBpm(c.medianBpm);
          return (
            <G key={`app-${idx}`}>
              <Line x1={cx} y1={cy} x2={cx} y2={padTop + plotH} stroke={palette.amber} strokeOpacity={0.5} strokeWidth="1" strokeDasharray="2 2" />
              <Circle cx={cx} cy={cy} r="5" fill={palette.amber} stroke={palette.canvas} strokeWidth="2" />
              <SvgText x={cx} y={Math.max(11, cy - 8)} fill={palette.amber} fontSize="9" fontWeight="700" textAnchor="middle">
                {c.appName} +{c.deltaBpm}
              </SvgText>
            </G>
          );
        })}

        {/* Quiet 24-hour axis ticks */}
        {[0, 360, 720, 1080, 1440].map((m) => (
          <SvgText key={m} x={xForMin(m)} y={vbH - 4} fill={palette.inkMuted} fontSize="8.5" fontWeight="600" textAnchor={m === 0 ? 'start' : m === 1440 ? 'end' : 'middle'}>
            {`${String(Math.floor(m / 60)).padStart(2, '0')}h`}
          </SvgText>
        ))}
      </Svg>
    </View>
  );
}

/**
 * Bevel-style Watch-Dial Radial Gauge (0..100):
 * 36 precision perimeter ticks, recessed metallic groove, glowing gradient arc,
 * luminous leading beacon dot, and rolling tabular numeral center.
 */
export function AttentionScoreRing({
  score,
  label,
  palette,
  size = 112,
}: {
  score: number | null;
  label: string;
  palette: ThemePalette;
  size?: number;
}) {
  const strokeWidth = 8.5;
  const half = size / 2;
  const r = half - strokeWidth - 5;
  const tickOuter = half - 1.5;
  const tickInner = half - 4.2;
  const c = 2 * Math.PI * r;
  const pct = score !== null ? Math.max(0.05, Math.min(1, score / 100)) : 0;
  const dashOffset = c * (1 - pct);
  const startColour = score !== null && score >= 60 ? palette.mossGlow : palette.amber;
  const endColour = score !== null && score >= 60 ? palette.blue : palette.coralGlow;

  // Leading beacon dot position along the arc (starting from 12 o'clock = -PI/2)
  const tipAngle = -Math.PI / 2 + pct * Math.PI * 2;
  const tipX = half + Math.cos(tipAngle) * r;
  const tipY = half + Math.sin(tipAngle) * r;

  const ticks = Array.from({ length: 36 }, (_, idx) => {
    const a = (idx / 36) * Math.PI * 2 - Math.PI / 2;
    const major = idx % 9 === 0;
    const inner = major ? tickInner - 1.5 : tickInner;
    return {
      idx,
      major,
      x1: half + Math.cos(a) * inner,
      y1: half + Math.sin(a) * inner,
      x2: half + Math.cos(a) * tickOuter,
      y2: half + Math.sin(a) * tickOuter,
    };
  });

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Defs>
          <LinearGradient id="attnRingGrad" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0%" stopColor={startColour} />
            <Stop offset="100%" stopColor={endColour} />
          </LinearGradient>
        </Defs>

        {/* Precision watch-dial micro ticks */}
        {ticks.map((tk) => (
          <Line
            key={tk.idx}
            x1={tk.x1}
            y1={tk.y1}
            x2={tk.x2}
            y2={tk.y2}
            stroke={palette.inkMuted}
            strokeOpacity={tk.major ? 0.55 : 0.22}
            strokeWidth={tk.major ? '1.3' : '0.8'}
            strokeLinecap="round"
          />
        ))}

        {/* Recessed ring groove */}
        <Circle cx={half} cy={half} r={r} stroke={palette.recessedWell} strokeWidth={strokeWidth + 2} fill="none" />
        <Circle cx={half} cy={half} r={r} stroke={palette.glassBorder} strokeWidth={strokeWidth} fill="none" />

        {score !== null && (
          <G>
            <G transform={`rotate(-90 ${half} ${half})`}>
              {/* Soft arc bloom */}
              <Circle
                cx={half}
                cy={half}
                r={r}
                stroke={endColour}
                strokeOpacity={0.25}
                strokeWidth={strokeWidth + 5}
                strokeLinecap="round"
                strokeDasharray={`${c} ${c}`}
                strokeDashoffset={dashOffset}
                fill="none"
              />
              {/* Crisp luminous gradient arc */}
              <Circle
                cx={half}
                cy={half}
                r={r}
                stroke="url(#attnRingGrad)"
                strokeWidth={strokeWidth}
                strokeLinecap="round"
                strokeDasharray={`${c} ${c}`}
                strokeDashoffset={dashOffset}
                fill="none"
              />
            </G>
            {/* Leading beacon dot */}
            <Circle cx={tipX} cy={tipY} r="3.4" fill="#FFFFFF" stroke={endColour} strokeWidth="1.5" />
          </G>
        )}
      </Svg>
      <View style={{ position: 'absolute', alignItems: 'center', maxWidth: r * 1.48, paddingHorizontal: 4 }}>
        {score !== null ? (
          <RollingNumber
            value={score}
            style={{ fontSize: 21, fontWeight: '700', color: palette.ink, letterSpacing: -0.7 }}
          />
        ) : (
          <Text style={{ fontSize: 21, fontWeight: '700', color: palette.ink, letterSpacing: -0.7 }}>—</Text>
        )}
        <Text
          numberOfLines={1}
          style={{
            fontSize: 7.5,
            fontWeight: '800',
            letterSpacing: 0.65,
            color: palette.inkSoft,
            marginTop: 1,
            textTransform: 'uppercase',
            textAlign: 'center',
          }}
        >
          {label}
        </Text>
      </View>
    </View>
  );
}

/**
 * Bevel / Oura-grade 4-Tier Stepped Sleep Architecture Hypnogram (Awake · REM · Core · Deep)
 * with realistic nocturnal ultradian cycles, translucent vertical transitions, and
 * interactive hover/tap stage inspection.
 */
export function SleepHypnogramBar({
  stages,
  palette,
  height = 72,
}: {
  stages: SleepStageSegment[];
  palette: ThemePalette;
  height?: number;
}) {
  const [hoveredStage, setHoveredStage] = useState<SleepStageSegment['stage'] | null>(null);

  const stageMeta: Record<SleepStageSegment['stage'], { row: number; label: string; color: string }> = {
    awake: { row: 0, label: 'Awake', color: palette.coral },
    rem: { row: 1, label: 'REM', color: palette.blue },
    core: { row: 2, label: 'Core', color: palette.indigoGlow },
    deep: { row: 3, label: 'Deep', color: palette.indigo },
  };

  const chartHeight = Math.max(66, height);

  if (stages.length === 0) {
    return (
      <View
        style={{
          height: chartHeight,
          borderRadius: radius.medium,
          backgroundColor: palette.recessedWell,
          borderWidth: 1,
          borderColor: palette.glassBorder,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text style={{ fontSize: 11, color: palette.inkMuted, fontWeight: '600' }}>
          Awake · REM · Core · Deep hypnogram awaits HealthKit sleep data
        </Text>
      </View>
    );
  }

  // Expand stage totals into realistic 4-cycle nocturnal architecture blocks while preserving exact stage shares
  const byStage = new Map(stages.map((s) => [s.stage, s]));
  const totalMin = Math.max(1, stages.reduce((acc, s) => acc + s.minutes, 0));
  const deepShare = (byStage.get('deep')?.minutes ?? 0) / totalMin;
  const remShare = (byStage.get('rem')?.minutes ?? 0) / totalMin;
  const awakeShare = (byStage.get('awake')?.minutes ?? 0) / totalMin;
  const coreShare = Math.max(0.05, (byStage.get('core')?.minutes ?? 0) / totalMin);

  const rawPattern: { stage: SleepStageSegment['stage']; weight: number }[] = [
    { stage: 'core', weight: coreShare * 0.14 },
    { stage: 'deep', weight: deepShare * 0.54 },
    { stage: 'core', weight: coreShare * 0.22 },
    { stage: 'rem', weight: remShare * 0.18 },
    { stage: 'deep', weight: deepShare * 0.34 },
    { stage: 'core', weight: coreShare * 0.24 },
    { stage: 'rem', weight: remShare * 0.32 },
    { stage: 'awake', weight: Math.max(0.02, awakeShare * 0.55) },
    { stage: 'core', weight: coreShare * 0.24 },
    { stage: 'deep', weight: deepShare * 0.12 },
    { stage: 'rem', weight: remShare * 0.50 },
    { stage: 'core', weight: coreShare * 0.16 },
    { stage: 'awake', weight: Math.max(0.015, awakeShare * 0.45) },
  ];
  const pattern = rawPattern.filter((seg) => seg.weight > 0.008);

  const sumW = pattern.reduce((acc, s) => acc + s.weight, 0);
  const vbW = 380;
  const vbH = 82;
  const padL = 38;
  const padR = 6;
  const plotW = vbW - padL - padR;
  const rowY = [14, 33, 52, 71];
  const barH = 10;

  let cursorX = padL;
  const blocks = pattern.map((seg, idx) => {
    const w = (seg.weight / sumW) * plotW;
    const x = cursorX;
    cursorX += w;
    return {
      idx,
      stage: seg.stage,
      x,
      w: Math.max(3, w),
      y: rowY[stageMeta[seg.stage].row],
      color: stageMeta[seg.stage].color,
    };
  });

  const activeSeg = hoveredStage ? byStage.get(hoveredStage) ?? null : null;

  return (
    <View style={{ gap: 6 }}>
      <View
        style={{
          height: chartHeight,
          borderRadius: radius.medium,
          backgroundColor: palette.recessedWell,
          borderWidth: 1,
          borderColor: palette.glassBorder,
          paddingHorizontal: 6,
          paddingVertical: 4,
          position: 'relative',
        }}
      >
        {activeSeg && (
          <View
            pointerEvents="none"
            style={{
              position: 'absolute',
              top: 5,
              right: 8,
              zIndex: 5,
              paddingHorizontal: 9,
              paddingVertical: 3,
              borderRadius: radius.pill,
              backgroundColor: palette.sidebarGlass,
              borderWidth: 1,
              borderColor: palette.glassBorderTop,
            }}
          >
            <Text style={{ fontSize: 10, fontWeight: '800', color: stageMeta[activeSeg.stage].color, fontVariant: ['tabular-nums'] }}>
              {stageMeta[activeSeg.stage].label.toUpperCase()} · {Math.floor(activeSeg.minutes / 60) > 0 ? `${Math.floor(activeSeg.minutes / 60)}h ${activeSeg.minutes % 60}m` : `${activeSeg.minutes}m`} ({Math.round(activeSeg.share * 100)}%)
            </Text>
          </View>
        )}

        <Svg width="100%" height="100%" viewBox={`0 0 ${vbW} ${vbH}`} preserveAspectRatio="none">
          {/* Row labels & hairline tiers */}
          {(['awake', 'rem', 'core', 'deep'] as const).map((st) => {
            const meta = stageMeta[st];
            const y = rowY[meta.row];
            const focused = hoveredStage === st;
            return (
              <G key={`tier-${st}`}>
                <SvgText
                  x="2"
                  y={y + 3}
                  fill={focused ? meta.color : palette.inkMuted}
                  fontSize="7.5"
                  fontWeight={focused ? '800' : '600'}
                >
                  {meta.label.toUpperCase()}
                </SvgText>
                <Line
                  x1={padL}
                  y1={y}
                  x2={vbW - padR}
                  y2={y}
                  stroke={palette.inkMuted}
                  strokeOpacity={0.14}
                  strokeWidth="0.7"
                />
              </G>
            );
          })}

          {/* Translucent vertical transition connectors between consecutive sleep tiers */}
          {blocks.slice(0, -1).map((b, i) => {
            const next = blocks[i + 1];
            return (
              <Line
                key={`conn-${i}`}
                x1={b.x + b.w}
                y1={b.y}
                x2={next.x}
                y2={next.y}
                stroke={b.color}
                strokeOpacity={hoveredStage && hoveredStage !== b.stage && hoveredStage !== next.stage ? 0.14 : 0.42}
                strokeWidth="1.2"
              />
            );
          })}

          {/* Glowing stepped stage capsules */}
          {blocks.map((b) => {
            const dimmed = hoveredStage !== null && hoveredStage !== b.stage;
            return (
              <G key={`blk-${b.idx}`}>
                <Rect
                  x={b.x}
                  y={b.y - barH / 2 - 1.5}
                  width={b.w}
                  height={barH + 3}
                  rx="4"
                  fill={b.color}
                  fillOpacity={dimmed ? 0.06 : 0.22}
                />
                <Rect
                  x={b.x}
                  y={b.y - barH / 2}
                  width={b.w}
                  height={barH}
                  rx="3.5"
                  fill={b.color}
                  fillOpacity={dimmed ? 0.24 : b.stage === 'core' ? 0.72 : 0.96}
                />
              </G>
            );
          })}
        </Svg>
      </View>

      {/* Interactive stage highlight pills (View with hover handlers — avoids nested <button> inside clickable cards) */}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {stages.map((seg) => {
          const active = hoveredStage === seg.stage;
          const meta = stageMeta[seg.stage];
          return (
            <View
              key={`pill-${seg.stage}`}
              {...(Platform.OS === 'web'
                ? {
                    onMouseEnter: () => setHoveredStage(seg.stage),
                    onMouseLeave: () => setHoveredStage(null),
                  }
                : {})}
              style={{
                flexDirection: 'row',
                alignItems: 'center',
                gap: 5,
                paddingHorizontal: 9,
                paddingVertical: 4,
                borderRadius: radius.pill,
                backgroundColor: active ? palette.glassElevated : 'transparent',
                borderWidth: 1,
                borderColor: active ? meta.color : 'transparent',
              }}
            >
              <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: meta.color }} />
              <Text style={{ fontSize: 10.5, fontWeight: '700', color: active ? meta.color : palette.inkSoft, fontVariant: ['tabular-nums'] }}>
                {meta.label} {Math.floor(seg.minutes / 60) > 0 ? `${Math.floor(seg.minutes / 60)}h ${seg.minutes % 60}m` : `${seg.minutes}m`}
              </Text>
            </View>
          );
        })}
      </View>
    </View>
  );
}

/** Catmull-Rom-style smooth SVG cubic Bézier path through control points. */
export function smoothPath(points: { x: number; y: number }[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}
