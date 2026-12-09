import { createContext, createElement, ReactNode, useContext, useMemo, useState } from 'react';
import { Platform, StyleSheet, TextStyle } from 'react-native';

export type ThemeMode = 'dark' | 'light';

export interface ThemePalette {
  mode: ThemeMode;
  canvas: string;
  canvasDeep: string;
  surface: string;
  surfaceElevated: string;
  surfaceMuted: string;
  glass: string;
  glassSurface: string;
  glassElevated: string;
  glassBorder: string;
  glassBorderTop: string;
  glassSheen: string;
  glassShadow: string;
  recessedWell: string;
  sidebarGlass: string;
  ink: string;
  inkSoft: string;
  inkMuted: string;
  line: string;
  lineStrong: string;
  moss: string;
  mossGlow: string;
  mossSoft: string;
  indigo: string;
  indigoGlow: string;
  indigoSoft: string;
  coral: string;
  coralGlow: string;
  coralSoft: string;
  amber: string;
  amberSoft: string;
  blue: string;
  blueSoft: string;
  white: string;
  mapBgStart: string;
  mapBgEnd: string;
  mapContour: string;
  sleepBgStart: string;
  sleepBgEnd: string;
}

export const lightPalette: ThemePalette = {
  mode: 'light',
  canvas: '#F3EFE7',
  canvasDeep: '#E8E3D8',
  surface: 'rgba(255, 255, 255, 0.78)',
  surfaceElevated: 'rgba(255, 255, 255, 0.90)',
  surfaceMuted: 'rgba(21, 32, 29, 0.055)',
  glass: 'rgba(255, 255, 255, 0.72)',
  glassSurface: 'rgba(255, 255, 255, 0.70)',
  glassElevated: 'rgba(255, 255, 255, 0.86)',
  glassBorder: 'rgba(20, 32, 29, 0.08)',
  glassBorderTop: 'rgba(255, 255, 255, 0.98)',
  glassSheen: 'rgba(255, 255, 255, 0.60)',
  glassShadow: '0 14px 36px rgba(22, 34, 30, 0.075), 0 2px 6px rgba(22, 34, 30, 0.04)',
  recessedWell: 'rgba(20, 32, 29, 0.045)',
  sidebarGlass: 'rgba(247, 244, 238, 0.76)',
  ink: '#131F1D',
  inkSoft: '#556663',
  inkMuted: '#869592',
  line: 'rgba(19, 31, 29, 0.085)',
  lineStrong: 'rgba(19, 31, 29, 0.16)',
  moss: '#0F7661',
  mossGlow: '#24B894',
  mossSoft: 'rgba(15, 118, 97, 0.11)',
  indigo: '#5349B8',
  indigoGlow: '#7E74E6',
  indigoSoft: 'rgba(83, 73, 184, 0.11)',
  coral: '#D9563B',
  coralGlow: '#F57A5E',
  coralSoft: 'rgba(217, 86, 59, 0.12)',
  amber: '#B9781A',
  amberSoft: 'rgba(185, 120, 26, 0.13)',
  blue: '#2364AA',
  blueSoft: 'rgba(35, 100, 170, 0.12)',
  white: '#FFFFFF',
  mapBgStart: '#EAF1ED',
  mapBgEnd: '#DDE7E2',
  mapContour: 'rgba(15, 118, 97, 0.08)',
  sleepBgStart: '#ECEEF9',
  sleepBgEnd: '#DFE3F6',
};

export const darkPalette: ThemePalette = {
  mode: 'dark',
  canvas: '#05070B',
  canvasDeep: '#040609',
  surface: 'rgba(15, 21, 29, 0.68)',
  surfaceElevated: 'rgba(22, 30, 41, 0.78)',
  surfaceMuted: 'rgba(255, 255, 255, 0.06)',
  glass: 'rgba(16, 22, 31, 0.62)',
  glassSurface: 'rgba(14, 20, 28, 0.60)',
  glassElevated: 'rgba(22, 31, 43, 0.74)',
  glassBorder: 'rgba(255, 255, 255, 0.075)',
  glassBorderTop: 'rgba(255, 255, 255, 0.17)',
  glassSheen: 'rgba(255, 255, 255, 0.08)',
  glassShadow: '0 22px 54px rgba(0, 0, 0, 0.52), 0 2px 10px rgba(0, 0, 0, 0.35)',
  recessedWell: 'rgba(4, 7, 11, 0.55)',
  sidebarGlass: 'rgba(7, 10, 16, 0.74)',
  ink: '#F2F6F8',
  inkSoft: '#8B9DAA',
  inkMuted: '#586976',
  line: 'rgba(255, 255, 255, 0.075)',
  lineStrong: 'rgba(255, 255, 255, 0.16)',
  moss: '#3AE0AE',
  mossGlow: '#6BF7CD',
  mossSoft: 'rgba(58, 224, 174, 0.13)',
  indigo: '#8D86FF',
  indigoGlow: '#B2ACFF',
  indigoSoft: 'rgba(141, 134, 255, 0.15)',
  coral: '#FF735A',
  coralGlow: '#FF9A86',
  coralSoft: 'rgba(255, 115, 90, 0.15)',
  amber: '#F6B756',
  amberSoft: 'rgba(246, 183, 86, 0.14)',
  blue: '#5BB6FF',
  blueSoft: 'rgba(91, 182, 255, 0.14)',
  white: '#FFFFFF',
  mapBgStart: '#0A1318',
  mapBgEnd: '#060B0F',
  mapContour: 'rgba(58, 224, 174, 0.07)',
  sleepBgStart: '#0E1124',
  sleepBgEnd: '#080A17',
};

/** Default static palette export preserved for legacy components and unit tests. */
export const colours = lightPalette;

export const radius = {
  small: 10,
  medium: 16,
  large: 24,
  pill: 999,
};

export const shadow = Platform.select({
  web: { boxShadow: '0 8px 26px rgba(10, 20, 18, 0.07)' },
  default: {
    shadowColor: '#0A1412',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.08,
    shadowRadius: 20,
    elevation: 4,
  },
})!;

interface ThemeContextValue {
  mode: ThemeMode;
  palette: ThemePalette;
  setMode: (mode: ThemeMode) => void;
  toggleMode: () => void;
}

const ThemeContext = createContext<ThemeContextValue>({
  mode: 'dark',
  palette: darkPalette,
  setMode: () => {},
  toggleMode: () => {},
});

const THEME_STORAGE_KEY = 'atira.theme.mode';

function readInitialThemeMode(): ThemeMode {
  try {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    }
  } catch {
    // ignore storage access errors in SSR/tests
  }
  return 'dark';
}

export function ThemeProvider({ children, initialMode }: { children: ReactNode; initialMode?: ThemeMode }) {
  const [mode, setModeState] = useState<ThemeMode>(() => initialMode ?? readInitialThemeMode());

  const value = useMemo<ThemeContextValue>(() => {
    const setMode = (next: ThemeMode) => {
      setModeState(next);
      try {
        if (typeof localStorage !== 'undefined') localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // ignore
      }
    };
    return {
      mode,
      palette: mode === 'dark' ? darkPalette : lightPalette,
      setMode,
      toggleMode: () => setMode(mode === 'dark' ? 'light' : 'dark'),
    };
  }, [mode]);

  return createElement(ThemeContext.Provider, { value }, children);
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}

/** Shared system typography stays available offline on every device. */
export function createAppStyles<T extends StyleSheet.NamedStyles<T>>(styles: T): T {
  const fontFamily = Platform.OS === 'web' ? 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' : undefined;
  return StyleSheet.create(Object.fromEntries(Object.entries(styles).map(([key, value]) => {
    const style = value as TextStyle;
    const fontSize = style.fontSize != null ? Math.max(11, style.fontSize) : undefined;
    return [key, fontSize != null ? { ...style, fontFamily, fontSize, lineHeight: Math.max(style.lineHeight ?? 0, Math.ceil(fontSize * 1.42)) } : style];
  })) as T);
}
