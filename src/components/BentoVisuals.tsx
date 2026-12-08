import { ReactNode, useEffect, useRef } from 'react';
import { Animated, Easing, Pressable, Text, View } from 'react-native';
import Svg, { Circle, Defs, G, Line, LinearGradient, Path, RadialGradient, Rect, Stop, Text as SvgText } from 'react-native-svg';
import type {
  BodyDenominatorView,
  LocationDenominatorView,
  ProjectedMapPlace,
  SleepStageSegment,
} from '../analytics/denominatorLensEngine';
import type { ThemePalette } from '../theme';
import { radius } from '../theme';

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

/** Smooth 24-hour Heart Rate gradient wave chart with Place bands, Workout zones, and App spikes. */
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
  const width = 380;
  const vbH = 140;
  const padX = 8;
  const padTop = 16;
  const padBottom = 18;
  const plotW = width - padX * 2;
  const plotH = vbH - padTop - padBottom;

  const minBpm = Math.min(45, (data.minBpm ?? 50) - 5);
  const maxBpm = Math.max(150, (data.peakBpm ?? 130) + 10);
  const xForMin = (m: number) => padX + (m / 1440) * plotW;
  const yForBpm = (bpm: number) => padTop + (1 - (bpm - minBpm) / Math.max(1, maxBpm - minBpm)) * plotH;

  const pts = data.points.map((p) => ({ x: xForMin(p.minute), y: yForBpm(p.bpm), bpm: p.bpm, zone: p.zone }));
  const lineD = pts.length >= 2 ? smoothPath(pts) : '';
  const areaD = pts.length >= 2
    ? `${lineD} L ${pts[pts.length - 1].x} ${padTop + plotH} L ${pts[0].x} ${padTop + plotH} Z`
    : '';
  const restingY = data.restingBpm !== null ? yForBpm(data.restingBpm) : null;

  return (
    <View style={{ width: '100%', height }}>
      <Svg width="100%" height="100%" viewBox={`0 0 ${width} ${vbH}`} preserveAspectRatio="none">
        <Defs>
          <LinearGradient id="hrAreaGrad" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0%" stopColor={palette.coralGlow} stopOpacity="0.42" />
            <Stop offset="55%" stopColor={palette.mossGlow} stopOpacity="0.16" />
            <Stop offset="100%" stopColor={palette.mossGlow} stopOpacity="0" />
          </LinearGradient>
          <LinearGradient id="hrLineGrad" x1="0" y1="1" x2="0" y2="0">
            <Stop offset="0%" stopColor={palette.indigoGlow} />
            <Stop offset="45%" stopColor={palette.mossGlow} />
            <Stop offset="100%" stopColor={palette.coralGlow} />
          </LinearGradient>
        </Defs>

        {/* Place background bands when Places overlay is active */}
        {overlay === 'places' && data.placeBands.map((band, idx) => (
          <G key={`pb-${idx}`}>
            <Rect
              x={xForMin(band.startMinute)}
              y={padTop}
              width={Math.max(4, xForMin(band.endMinute) - xForMin(band.startMinute))}
              height={plotH}
              fill={idx % 2 === 0 ? palette.mossSoft : palette.indigoSoft}
              opacity={0.7}
              rx="4"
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
            rx="4"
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
            strokeOpacity={0.35}
            strokeWidth="1"
            strokeDasharray="3 4"
          />
        )}

        {/* Smooth HR area + glowing stroke */}
        {pts.length >= 2 ? (
          <G>
            <Path d={areaD} fill="url(#hrAreaGrad)" />
            <Path d={lineD} stroke={palette.coralGlow} strokeOpacity={0.22} strokeWidth="6" fill="none" strokeLinecap="round" />
            <Path d={lineD} stroke="url(#hrLineGrad)" strokeWidth="2.4" fill="none" strokeLinecap="round" />
          </G>
        ) : (
          /* Gentle calm idle pulse line when wearable isn't connected yet */
          <Path
            d={`M ${padX} ${padTop + plotH * 0.65} C 95 ${padTop + plotH * 0.62}, 150 ${padTop + plotH * 0.42}, 210 ${padTop + plotH * 0.56} S 310 ${padTop + plotH * 0.35}, ${width - padX} ${padTop + plotH * 0.6}`}
            stroke={palette.moss}
            strokeOpacity={0.25}
            strokeWidth="2"
            strokeDasharray="4 5"
            fill="none"
          />
        )}

        {/* Seated App HR Spike pins when Apps overlay is active */}
        {overlay === 'apps' && data.appCallouts.map((c, idx) => {
          const cx = xForMin(c.minute);
          const cy = yForBpm(c.medianBpm);
          return (
            <G key={`app-${idx}`}>
              <Line x1={cx} y1={cy} x2={cx} y2={padTop + plotH} stroke={palette.amber} strokeOpacity={0.5} strokeWidth="1" strokeDasharray="2 2" />
              <Circle cx={cx} cy={cy} r="5" fill={palette.amber} stroke={palette.surface} strokeWidth="2" />
              <SvgText x={cx} y={Math.max(11, cy - 8)} fill={palette.amber} fontSize="9" fontWeight="700" textAnchor="middle">
                {c.appName} +{c.deltaBpm}
              </SvgText>
            </G>
          );
        })}

        {/* Quiet 24-hour axis ticks */}
        {[0, 360, 720, 1080, 1440].map((m) => (
          <SvgText key={m} x={xForMin(m)} y={vbH - 3} fill={palette.inkMuted} fontSize="8.5" fontWeight="600" textAnchor={m === 0 ? 'start' : m === 1440 ? 'end' : 'middle'}>
            {`${String(Math.floor(m / 60)).padStart(2, '0')}h`}
          </SvgText>
        ))}
      </Svg>
    </View>
  );
}

/** Luminous radial Attention Quality / Focus Ring (0..100). */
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
  const strokeWidth = 9;
  const r = (size - strokeWidth) / 2;
  const c = 2 * Math.PI * r;
  const pct = score !== null ? Math.max(0.05, Math.min(1, score / 100)) : 0;
  const dashOffset = c * (1 - pct);
  const startColour = score !== null && score >= 60 ? palette.mossGlow : palette.amber;
  const endColour = score !== null && score >= 60 ? palette.blue : palette.coralGlow;

  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <Defs>
          <LinearGradient id="attnRingGrad" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0%" stopColor={startColour} />
            <Stop offset="100%" stopColor={endColour} />
          </LinearGradient>
        </Defs>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={palette.surfaceMuted} strokeWidth={strokeWidth} fill="none" />
        {score !== null && (
          <G transform={`rotate(-90 ${size / 2} ${size / 2})`}>
            <Circle
              cx={size / 2}
              cy={size / 2}
              r={r}
              stroke="url(#attnRingGrad)"
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeDasharray={`${c} ${c}`}
              strokeDashoffset={dashOffset}
              fill="none"
            />
          </G>
        )}
      </Svg>
      <View style={{ position: 'absolute', alignItems: 'center' }}>
        <Text style={{ fontSize: 22, fontWeight: '700', color: palette.ink, letterSpacing: -0.6 }}>
          {score !== null ? score : '—'}
        </Text>
        <Text style={{ fontSize: 10, fontWeight: '700', color: palette.inkSoft, marginTop: -2 }}>
          {label}
        </Text>
      </View>
    </View>
  );
}

/** Nocturnal layered Sleep Stage Hypnogram Bar (Deep · REM · Core · Awake). */
export function SleepHypnogramBar({
  stages,
  palette,
  height = 28,
}: {
  stages: SleepStageSegment[];
  palette: ThemePalette;
  height?: number;
}) {
  const stageColor: Record<SleepStageSegment['stage'], string> = {
    deep: palette.indigo,
    rem: palette.blue,
    core: palette.indigoGlow,
    awake: palette.coral,
  };

  if (stages.length === 0) {
    return (
      <View style={{ height, borderRadius: 10, backgroundColor: palette.surfaceMuted, opacity: 0.45 }} />
    );
  }

  return (
    <View style={{ flexDirection: 'row', height, borderRadius: 10, overflow: 'hidden', gap: 2 }}>
      {stages.map((seg, idx) => (
        <View
          key={`${seg.stage}-${idx}`}
          style={{
            flex: Math.max(0.04, seg.share),
            backgroundColor: stageColor[seg.stage],
            opacity: seg.stage === 'core' ? 0.55 : seg.stage === 'awake' ? 0.85 : 1,
          }}
        />
      ))}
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
