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
  canvas: '#F5F3EE',
  canvasDeep: '#ECE8DF',
  surface: '#FFFFFF',
  surfaceElevated: '#FDFCF9',
  surfaceMuted: '#EDEAE2',
  glass: 'rgba(255, 255, 255, 0.78)',
  ink: '#131F1D',
  inkSoft: '#5A6B68',
  inkMuted: '#889794',
  line: 'rgba(19, 31, 29, 0.09)',
  lineStrong: 'rgba(19, 31, 29, 0.16)',
  moss: '#167862',
  mossGlow: '#29B897',
  mossSoft: '#DCF0EA',
  indigo: '#4B5FA8',
  indigoGlow: '#748CE6',
  indigoSoft: '#E7ECFA',
  coral: '#D45A36',
  coralGlow: '#F27D57',
  coralSoft: '#FCE5DC',
  amber: '#C88B22',
  amberSoft: '#F6EBC9',
  blue: '#3A6B88',
  blueSoft: '#DCEBF3',
  white: '#FFFFFF',
  mapBgStart: '#EEF4F1',
  mapBgEnd: '#E3ECE7',
  mapContour: 'rgba(22, 120, 98, 0.08)',
  sleepBgStart: '#EEF0F9',
  sleepBgEnd: '#E2E6F6',
};

export const darkPalette: ThemePalette = {
  mode: 'dark',
  canvas: '#080C0D',
  canvasDeep: '#050809',
  surface: '#11181A',
  surfaceElevated: '#172023',
  surfaceMuted: '#1B2528',
  glass: 'rgba(21, 30, 33, 0.78)',
  ink: '#F1F6F5',
  inkSoft: '#8FA39F',
  inkMuted: '#607370',
  line: 'rgba(235, 248, 245, 0.08)',
  lineStrong: 'rgba(235, 248, 245, 0.16)',
  moss: '#35D0A5',
  mossGlow: '#5EF2C8',
  mossSoft: 'rgba(53, 208, 165, 0.14)',
  indigo: '#8394FF',
  indigoGlow: '#A5B2FF',
  indigoSoft: 'rgba(131, 148, 255, 0.16)',
  coral: '#FF7A56',
  coralGlow: '#FF9E82',
  coralSoft: 'rgba(255, 122, 86, 0.16)',
  amber: '#F0B646',
  amberSoft: 'rgba(240, 182, 70, 0.15)',
  blue: '#5AB2DC',
  blueSoft: 'rgba(90, 178, 220, 0.15)',
  white: '#FFFFFF',
  mapBgStart: '#0D1719',
  mapBgEnd: '#091113',
  mapContour: 'rgba(53, 208, 165, 0.07)',
  sleepBgStart: '#111427',
  sleepBgEnd: '#0B0E1D',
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
