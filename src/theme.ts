import { Platform, StyleSheet, TextStyle } from 'react-native';

export const colours = {
  canvas: '#F6F7F5',
  surface: '#FFFFFF',
  surfaceMuted: '#ECEFEA',
  ink: '#202D30',
  inkSoft: '#627175',
  line: '#E1E7E3',
  moss: '#247669',
  mossSoft: '#DCECE5',
  coral: '#C97653',
  coralSoft: '#F8DFD6',
  amber: '#D59C35',
  amberSoft: '#F4E9C9',
  blue: '#4C748B',
  blueSoft: '#DCE9EE',
  white: '#FFFFFF',
};

export const radius = {
  small: 10,
  medium: 16,
  large: 20,
  pill: 999,
};

export const shadow = Platform.select({
  web: { boxShadow: '0 5px 16px rgba(23, 34, 31, 0.08)' },
  default: {
    shadowColor: '#202D30',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 3,
  },
})!;

/** Shared system typography stays available offline on every device. */
export function createAppStyles<T extends StyleSheet.NamedStyles<T>>(styles: T): T {
  const fontFamily = Platform.OS === 'web' ? 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif' : undefined;
  return StyleSheet.create(Object.fromEntries(Object.entries(styles).map(([key, value]) => {
    const style = value as TextStyle;
    const fontSize = style.fontSize != null ? Math.max(11, style.fontSize) : undefined;
    return [key, fontSize != null ? { ...style, fontFamily, fontSize, lineHeight: Math.max(style.lineHeight ?? 0, Math.ceil(fontSize * 1.4)) } : style];
  })) as T);
}
