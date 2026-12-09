import { createElement, ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, RadialGradient, Stop } from 'react-native-svg';
import { radius, ThemePalette, useTheme } from '../theme';

export type AtmosphereMood = 'overview' | 'location' | 'body' | 'digital' | 'sleep' | 'patterns';

type Rgb = [number, number, number];

const DARK_MOOD_LIGHTS: Record<AtmosphereMood, [Rgb, Rgb, Rgb]> = {
  overview: [[40, 210, 165], [116, 108, 255], [64, 164, 245]],
  location: [[34, 224, 168], [32, 160, 188], [92, 120, 240]],
  body: [[255, 110, 82], [244, 174, 72], [118, 92, 232]],
  digital: [[76, 174, 255], [126, 114, 255], [44, 210, 170]],
  sleep: [[134, 122, 255], [72, 92, 228], [46, 178, 188]],
  patterns: [[54, 220, 176], [138, 122, 255], [250, 134, 96]],
};

const LIGHT_MOOD_LIGHTS: Record<AtmosphereMood, [Rgb, Rgb, Rgb]> = {
  overview: [[154, 224, 204], [198, 206, 248], [244, 214, 182]],
  location: [[140, 222, 198], [176, 220, 234], [228, 236, 216]],
  body: [[252, 194, 174], [248, 222, 176], [210, 208, 242]],
  digital: [[174, 214, 250], [204, 204, 248], [166, 226, 210]],
  sleep: [[192, 194, 248], [176, 204, 244], [226, 212, 242]],
  patterns: [[156, 224, 204], [206, 202, 248], [248, 208, 186]],
};

/**
 * Full-bleed 60fps living atmospheric light field behind the entire app.
 * Smoothly shifts colour temperature as the user moves between Lenses or themes,
 * and falls back gracefully in SSR / Vitest / native runtimes.
 */
export function LivingAtmosphereBackdrop({ mood = 'overview' }: { mood?: AtmosphereMood }) {
  const { palette, mode } = useTheme();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const targetRef = useRef<[Rgb, Rgb, Rgb]>(mode === 'dark' ? DARK_MOOD_LIGHTS[mood] : LIGHT_MOOD_LIGHTS[mood]);

  useEffect(() => {
    targetRef.current = mode === 'dark' ? DARK_MOOD_LIGHTS[mood] : LIGHT_MOOD_LIGHTS[mood];
  }, [mood, mode]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof document === 'undefined') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;
    let rafId = 0;
    let current: [Rgb, Rgb, Rgb] = targetRef.current.map((c) => [...c] as Rgb) as [Rgb, Rgb, Rgb];

    const resize = () => {
      // Half-resolution offscreen scale gives ultra-creamy gaussian blur at <1% GPU cost
      canvas.width = Math.max(320, Math.floor(window.innerWidth * 0.45));
      canvas.height = Math.max(240, Math.floor(window.innerHeight * 0.45));
    };
    resize();
    window.addEventListener('resize', resize);

    const startTime = performance.now();

    const draw = (now: number) => {
      const t = (now - startTime) * 0.00018;
      const w = canvas.width;
      const h = canvas.height;
      const target = targetRef.current;

      for (let i = 0; i < 3; i++) {
        for (let ch = 0; ch < 3; ch++) {
          current[i][ch] += (target[i][ch] - current[i][ch]) * 0.035;
        }
      }

      ctx.fillStyle = mode === 'dark' ? '#05070B' : '#F3EFE7';
      ctx.fillRect(0, 0, w, h);

      const blobs = [
        {
          x: w * (0.24 + Math.sin(t * 1.1) * 0.14),
          y: h * (0.20 + Math.cos(t * 0.85) * 0.12),
          r: Math.max(w, h) * 0.56,
          rgb: current[0],
          alpha: mode === 'dark' ? 0.15 : 0.42,
        },
        {
          x: w * (0.78 + Math.cos(t * 0.9) * 0.12),
          y: h * (0.26 + Math.sin(t * 1.25) * 0.14),
          r: Math.max(w, h) * 0.54,
          rgb: current[1],
          alpha: mode === 'dark' ? 0.14 : 0.36,
        },
        {
          x: w * (0.52 + Math.sin(t * 0.72 + 1.8) * 0.18),
          y: h * (0.82 + Math.cos(t * 0.95) * 0.10),
          r: Math.max(w, h) * 0.52,
          rgb: current[2],
          alpha: mode === 'dark' ? 0.11 : 0.34,
        },
      ];

      ctx.globalCompositeOperation = mode === 'dark' ? 'screen' : 'multiply';
      for (const blob of blobs) {
        const grad = ctx.createRadialGradient(blob.x, blob.y, 0, blob.x, blob.y, blob.r);
        const [r, g, b] = blob.rgb.map((v) => Math.round(v));
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${blob.alpha})`);
        grad.addColorStop(0.52, `rgba(${r}, ${g}, ${b}, ${blob.alpha * 0.35})`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      }
      ctx.globalCompositeOperation = 'source-over';

      if (!prefersReducedMotion) rafId = requestAnimationFrame(draw);
    };

    draw(startTime);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, [mode]);

  if (Platform.OS !== 'web' || typeof document === 'undefined') {
    return (
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundColor: palette.canvas,
        }}
      />
    );
  }

  return createElement('canvas', {
    ref: canvasRef,
    'aria-hidden': true,
    style: {
      position: 'fixed',
      inset: 0,
      width: '100vw',
      height: '100vh',
      pointerEvents: 'none',
      zIndex: 0,
    },
  });
}

/**
 * Physical frosted-glass / matte-ceramic card with directional top-edge specular
 * bevel, subtle accent back-light, multi-layered ambient shadows, and interactive
 * pointer-tracking specular sheen on desktop web.
 */
export function GlassBevelCard({
  children,
  onPress,
  accessibilityLabel,
  accentGlow,
  elevated = false,
  padding = 20,
  borderRadius = radius.large,
  style,
}: {
  children: ReactNode;
  onPress?: () => void;
  accessibilityLabel?: string;
  accentGlow?: string;
  elevated?: boolean;
  padding?: number;
  borderRadius?: number;
  style?: any;
}) {
  const { palette, mode } = useTheme();
  const [hovered, setHovered] = useState(false);
  const [pressed, setPressed] = useState(false);
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);

  const webGlassStyle: any = Platform.OS === 'web'
    ? {
        backdropFilter: mode === 'dark' ? 'blur(28px) saturate(165%)' : 'blur(24px) saturate(145%)',
        WebkitBackdropFilter: mode === 'dark' ? 'blur(28px) saturate(165%)' : 'blur(24px) saturate(145%)',
        boxShadow: hovered && onPress
          ? mode === 'dark'
            ? `0 26px 64px rgba(0, 0, 0, 0.62), inset 0 1px 0 ${palette.glassBorderTop}`
            : `0 18px 44px rgba(20, 32, 29, 0.11), inset 0 1px 0 ${palette.glassBorderTop}`
          : `${palette.glassShadow}, inset 0 1px 0 ${palette.glassBorderTop}`,
        transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), box-shadow 260ms ease, border-color 220ms ease',
        transform: pressed
          ? 'scale(0.992)'
          : hovered && onPress
            ? 'translateY(-2px)'
            : 'translateY(0px)',
      }
    : {};

  const containerStyle = [
    {
      backgroundColor: elevated ? palette.glassElevated : palette.glassSurface,
      borderRadius,
      borderWidth: 1,
      borderColor: hovered && onPress ? palette.lineStrong : palette.glassBorder,
      borderTopColor: palette.glassBorderTop,
      padding,
      overflow: 'hidden' as const,
      position: 'relative' as const,
    },
    webGlassStyle,
    style,
  ];

  const handlePointerMove = (event: any) => {
    if (Platform.OS !== 'web') return;
    const rect = event?.currentTarget?.getBoundingClientRect?.();
    if (!rect || !rect.width || !rect.height) return;
    setPointer({
      x: Math.round(((event.clientX - rect.left) / rect.width) * 100),
      y: Math.round(((event.clientY - rect.top) / rect.height) * 100),
    });
  };

  const innerContent = (
    <>
      {/* Subtle top-edge coloured atmospheric aura inside the glass */}
      {accentGlow && Platform.OS === 'web' && typeof document !== 'undefined' && createElement('div', {
        'aria-hidden': true,
        style: {
          position: 'absolute',
          top: -70,
          right: -40,
          width: 240,
          height: 150,
          borderRadius: '50%',
          background: accentGlow,
          opacity: mode === 'dark' ? 0.14 : 0.11,
          filter: 'blur(42px)',
          pointerEvents: 'none',
        },
      })}

      {/* Pointer-tracking specular glass sheen */}
      {hovered && pointer && Platform.OS === 'web' && typeof document !== 'undefined' && createElement('div', {
        'aria-hidden': true,
        style: {
          position: 'absolute',
          inset: 0,
          background: `radial-gradient(280px circle at ${pointer.x}% ${pointer.y}%, ${palette.glassSheen}, transparent 68%)`,
          pointerEvents: 'none',
        },
      })}

      {children}
    </>
  );

  if (onPress) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={onPress}
        onPressIn={() => setPressed(true)}
        onPressOut={() => setPressed(false)}
        onHoverIn={() => setHovered(true)}
        onHoverOut={() => { setHovered(false); setPointer(null); }}
        {...(Platform.OS === 'web' ? { onMouseMove: handlePointerMove } : {})}
        style={containerStyle}
      >
        {innerContent}
      </Pressable>
    );
  }

  return (
    <View
      {...(Platform.OS === 'web'
        ? {
            onMouseEnter: () => setHovered(true),
            onMouseLeave: () => { setHovered(false); setPointer(null); },
            onMouseMove: handlePointerMove,
          }
        : {})}
      style={containerStyle}
    >
      {innerContent}
    </View>
  );
}

/**
 * Tactile segmented pill control with a smoothly sliding glass thumb (Opal / iOS feel).
 */
export function SlidingPillControl<T extends string>({
  options,
  value,
  onChange,
  compact = false,
}: {
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (next: T) => void;
  compact?: boolean;
}) {
  const { palette, mode } = useTheme();
  const activeIndex = Math.max(0, options.findIndex((o) => o.id === value));
  const count = Math.max(1, options.length);

  return (
    <View
      style={[
        {
          flexDirection: 'row',
          position: 'relative',
          backgroundColor: palette.recessedWell,
          borderRadius: radius.pill,
          borderWidth: 1,
          borderColor: palette.glassBorder,
          padding: 3,
        },
        Platform.OS === 'web'
          ? ({ backdropFilter: 'blur(16px)', WebkitBackdropFilter: 'blur(16px)' } as any)
          : null,
      ]}
    >
      {/* Sliding active thumb */}
      <View
        style={[
          {
            position: 'absolute',
            top: 3,
            bottom: 3,
            left: 3,
            width: `${(100 / count) - 0.5}%` as any,
            borderRadius: radius.pill,
            backgroundColor: mode === 'dark' ? 'rgba(242, 246, 248, 0.94)' : '#131F1D',
            pointerEvents: 'none',
          },
          Platform.OS === 'web'
            ? ({
                transform: `translateX(${activeIndex * 100}%)`,
                transition: 'transform 280ms cubic-bezier(0.22, 1, 0.36, 1)',
                boxShadow: mode === 'dark'
                  ? '0 4px 14px rgba(0, 0, 0, 0.45)'
                  : '0 4px 12px rgba(19, 31, 29, 0.18)',
              } as any)
            : { left: `${(activeIndex * 100) / count}%` as any },
        ]}
      />
      {options.map((opt) => {
        const active = opt.id === value;
        return (
          <Pressable
            key={opt.id}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            onPress={() => onChange(opt.id)}
            style={{
              flex: 1,
              minWidth: compact ? 52 : 66,
              paddingHorizontal: compact ? 10 : 14,
              paddingVertical: compact ? 6 : 7,
              borderRadius: radius.pill,
              alignItems: 'center',
              justifyContent: 'center',
              zIndex: 1,
            }}
          >
            <Text
              numberOfLines={1}
              style={{
                fontSize: compact ? 11 : 12,
                fontWeight: '700',
                color: active ? (mode === 'dark' ? '#070A0F' : '#FFFFFF') : palette.inkSoft,
              }}
            >
              {opt.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * Bevel-style physically damped rolling number with strict tabular numerals.
 */
export function RollingNumber({
  value,
  decimals = 0,
  prefix = '',
  suffix = '',
  style,
}: {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  style?: any;
}) {
  const [display, setDisplay] = useState(value);
  const previousRef = useRef(value);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof requestAnimationFrame === 'undefined') {
      setDisplay(value);
      previousRef.current = value;
      return;
    }
    const from = previousRef.current;
    const to = value;
    previousRef.current = to;
    if (Math.abs(to - from) < 0.001) {
      setDisplay(to);
      return;
    }
    let rafId = 0;
    const duration = 520;
    const start = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      // Cubic ease-out settling
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(from + (to - from) * eased);
      if (p < 1) rafId = requestAnimationFrame(tick);
      else setDisplay(to);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [value]);

  const formatted = decimals > 0 ? display.toFixed(decimals) : String(Math.round(display));
  return (
    <Text style={[{ fontVariant: ['tabular-nums'] }, style]}>
      {prefix}{formatted}{suffix}
    </Text>
  );
}

/**
 * ATIRA's Signature 3D Object — The Living Prism Orb.
 *
 * A 60fps high-DPI 3D-lit glass sphere containing 4 orbiting light filaments
 * corresponding to your observed pillars (Movement, Body/HR, Digital Attention, Sleep).
 * Features Fresnel rim lighting, caustic lens reflections, 6-second breathing coherence,
 * and smooth 3D parallax response to pointer movement.
 */
export function LivingPrismOrb({
  size = 128,
  movementEnergy = 0.65,
  bodyEnergy = 0.6,
  attentionEnergy = 0.72,
  sleepEnergy = 0.8,
  palette,
}: {
  size?: number;
  movementEnergy?: number;
  bodyEnergy?: number;
  attentionEnergy?: number;
  sleepEnergy?: number;
  palette: ThemePalette;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tiltRef = useRef({ tx: 0, ty: 0, x: 0, y: 0 });
  const energyRef = useRef({ movementEnergy, bodyEnergy, attentionEnergy, sleepEnergy });

  useEffect(() => {
    energyRef.current = { movementEnergy, bodyEnergy, attentionEnergy, sleepEnergy };
  }, [movementEnergy, bodyEnergy, attentionEnergy, sleepEnergy]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof document === 'undefined') return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2.5, window.devicePixelRatio || 1);
    canvas.width = Math.round(size * dpr);
    canvas.height = Math.round(size * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const prefersReducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches ?? false;
    let rafId = 0;
    const start = performance.now();
    const isDark = palette.mode === 'dark';

    const draw = (now: number) => {
      const t = (now - start) * 0.001;
      const tilt = tiltRef.current;
      tilt.x += (tilt.tx - tilt.x) * 0.09;
      tilt.y += (tilt.ty - tilt.y) * 0.09;

      const cx = size / 2;
      const cy = size / 2;
      const breath = 1 + Math.sin(t * 1.05) * 0.022;
      const r = size * 0.37 * breath;
      const { movementEnergy: mE, bodyEnergy: bE, attentionEnergy: aE, sleepEnergy: sE } = energyRef.current;

      ctx.clearRect(0, 0, size, size);

      // 1. Soft volumetric outer halo projected onto the card behind the orb
      const outerHalo = ctx.createRadialGradient(
        cx + tilt.x * 6,
        cy + tilt.y * 6,
        r * 0.35,
        cx,
        cy,
        size * 0.50,
      );
      if (isDark) {
        outerHalo.addColorStop(0, 'rgba(58, 224, 174, 0.24)');
        outerHalo.addColorStop(0.55, 'rgba(141, 134, 255, 0.14)');
        outerHalo.addColorStop(1, 'rgba(5, 7, 11, 0)');
      } else {
        outerHalo.addColorStop(0, 'rgba(15, 118, 97, 0.16)');
        outerHalo.addColorStop(0.55, 'rgba(83, 73, 184, 0.10)');
        outerHalo.addColorStop(1, 'rgba(243, 239, 231, 0)');
      }
      ctx.fillStyle = outerHalo;
      ctx.fillRect(0, 0, size, size);

      // 2. Sphere clip for internal 3D light chamber
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.clip();

      // Deep physical glass core gradient
      const coreGrad = ctx.createRadialGradient(
        cx - r * 0.28 + tilt.x * 8,
        cy - r * 0.32 + tilt.y * 8,
        r * 0.08,
        cx,
        cy,
        r * 1.15,
      );
      if (isDark) {
        coreGrad.addColorStop(0, '#223244');
        coreGrad.addColorStop(0.42, '#0D1520');
        coreGrad.addColorStop(0.85, '#070B12');
        coreGrad.addColorStop(1, '#1A2B38');
      } else {
        coreGrad.addColorStop(0, '#FFFFFF');
        coreGrad.addColorStop(0.45, '#E9F2EE');
        coreGrad.addColorStop(0.82, '#D7E0F2');
        coreGrad.addColorStop(1, '#C9D8D3');
      }
      ctx.fillStyle = coreGrad;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

      // 3. Four internal refracting 3D orbital filaments (Movement, Body, Attention, Sleep)
      const filaments = [
        { colour: isDark ? [58, 224, 174] : [15, 118, 97], speed: 0.62, tiltA: 0.55, phase: 0.0, energy: Math.max(0.25, mE) },
        { colour: isDark ? [255, 115, 90] : [217, 86, 59], speed: -0.48, tiltA: -0.72, phase: 1.7, energy: Math.max(0.25, bE) },
        { colour: isDark ? [91, 182, 255] : [35, 100, 170], speed: 0.78, tiltA: 1.18, phase: 3.2, energy: Math.max(0.25, aE) },
        { colour: isDark ? [141, 134, 255] : [83, 73, 184], speed: -0.56, tiltA: 2.05, phase: 4.6, energy: Math.max(0.25, sE) },
      ];

      ctx.globalCompositeOperation = isDark ? 'lighter' : 'multiply';
      for (const f of filaments) {
        const angle = t * f.speed + f.phase;
        const orbX = cx + Math.cos(angle) * r * 0.42 + tilt.x * 9;
        const orbY = cy + Math.sin(angle * 0.9 + f.tiltA) * r * 0.36 + tilt.y * 9;
        const orbR = r * (0.48 + f.energy * 0.34);
        const [cr, cg, cb] = f.colour;
        const g = ctx.createRadialGradient(orbX, orbY, 0, orbX, orbY, orbR);
        const a = (isDark ? 0.52 : 0.36) * f.energy;
        g.addColorStop(0, `rgba(${cr}, ${cg}, ${cb}, ${a})`);
        g.addColorStop(0.55, `rgba(${cr}, ${cg}, ${cb}, ${a * 0.32})`);
        g.addColorStop(1, `rgba(${cr}, ${cg}, ${cb}, 0)`);
        ctx.fillStyle = g;
        ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
      }
      ctx.globalCompositeOperation = 'source-over';

      // Delicate internal 3D orbital meridian arc
      ctx.save();
      ctx.translate(cx + tilt.x * 3, cy + tilt.y * 3);
      ctx.rotate(t * 0.22);
      ctx.strokeStyle = isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(19, 31, 29, 0.10)';
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.ellipse(0, 0, r * 0.78, r * 0.30, 0.4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // 4. Primary curved lens specular reflection (top-left caustic)
      const specX = cx - r * 0.30 - tilt.x * 7;
      const specY = cy - r * 0.34 - tilt.y * 7;
      const specGrad = ctx.createRadialGradient(specX, specY, 0, specX, specY, r * 0.52);
      specGrad.addColorStop(0, isDark ? 'rgba(255, 255, 255, 0.46)' : 'rgba(255, 255, 255, 0.90)');
      specGrad.addColorStop(0.35, isDark ? 'rgba(255, 255, 255, 0.14)' : 'rgba(255, 255, 255, 0.38)');
      specGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = specGrad;
      ctx.beginPath();
      ctx.ellipse(specX, specY, r * 0.44, r * 0.28, -0.55, 0, Math.PI * 2);
      ctx.fill();

      // Secondary bottom-right internal bounce reflection
      const bounceGrad = ctx.createRadialGradient(cx + r * 0.36, cy + r * 0.40, 0, cx + r * 0.36, cy + r * 0.40, r * 0.45);
      bounceGrad.addColorStop(0, isDark ? 'rgba(107, 247, 205, 0.24)' : 'rgba(255, 255, 255, 0.65)');
      bounceGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
      ctx.fillStyle = bounceGrad;
      ctx.fillRect(cx - r, cy - r, r * 2, r * 2);

      ctx.restore();

      // 5. Crisp Fresnel glass rim highlight around the sphere circumference
      const rimGrad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
      if (isDark) {
        rimGrad.addColorStop(0, 'rgba(255, 255, 255, 0.42)');
        rimGrad.addColorStop(0.45, 'rgba(107, 247, 205, 0.16)');
        rimGrad.addColorStop(0.75, 'rgba(141, 134, 255, 0.22)');
        rimGrad.addColorStop(1, 'rgba(255, 255, 255, 0.14)');
      } else {
        rimGrad.addColorStop(0, 'rgba(255, 255, 255, 0.96)');
        rimGrad.addColorStop(0.5, 'rgba(15, 118, 97, 0.18)');
        rimGrad.addColorStop(1, 'rgba(83, 73, 184, 0.22)');
      }
      ctx.strokeStyle = rimGrad;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();

      if (!prefersReducedMotion) rafId = requestAnimationFrame(draw);
    };

    draw(start);
    return () => cancelAnimationFrame(rafId);
  }, [palette.mode, size]);

  const svgFallback = useMemo(() => (
    <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <Defs>
        <RadialGradient id="prismFallbackCore" cx="35%" cy="30%" r="70%">
          <Stop offset="0%" stopColor={palette.mossGlow} stopOpacity="0.85" />
          <Stop offset="55%" stopColor={palette.indigo} stopOpacity="0.65" />
          <Stop offset="100%" stopColor={palette.canvasDeep} stopOpacity="0.95" />
        </RadialGradient>
        <LinearGradient id="prismFallbackRim" x1="0" y1="0" x2="1" y2="1">
          <Stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.6" />
          <Stop offset="100%" stopColor={palette.mossGlow} stopOpacity="0.3" />
        </LinearGradient>
      </Defs>
      <Circle cx={size / 2} cy={size / 2} r={size * 0.37} fill="url(#prismFallbackCore)" stroke="url(#prismFallbackRim)" strokeWidth="1.5" />
    </Svg>
  ), [palette, size]);

  if (Platform.OS !== 'web' || typeof document === 'undefined') {
    return (
      <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
        {svgFallback}
      </View>
    );
  }

  return createElement('div', {
    onMouseMove: (event: any) => {
      const rect = event.currentTarget.getBoundingClientRect();
      tiltRef.current.tx = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
      tiltRef.current.ty = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
    },
    onMouseLeave: () => {
      tiltRef.current.tx = 0;
      tiltRef.current.ty = 0;
    },
    style: {
      width: size,
      height: size,
      position: 'relative',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      cursor: 'pointer',
      flexShrink: 0,
    },
  }, createElement('canvas', {
    ref: canvasRef,
    'aria-label': 'ATIRA Living Prism',
    style: { width: size, height: size, display: 'block' },
  }));
}
