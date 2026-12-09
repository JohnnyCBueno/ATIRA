import type { LocationDenominatorView, ProjectedMapPlace } from '../analytics/denominatorLensEngine';
import type { ThemePalette } from '../theme';
import { MapOverlayMode, TrailMapCanvas } from './BentoVisuals';

export interface InteractiveLifeMapProps {
  data: LocationDenominatorView;
  palette: ThemePalette;
  height?: number;
  overlay?: MapOverlayMode;
  excludeHome?: boolean;
  selectedPlaceId?: string | null;
  onSelectPlace?: (place: ProjectedMapPlace) => void;
  interactive?: boolean;
}

/**
 * Fallback entry for SSR / Vitest / non-DOM runtimes.
 * On web & Electron, Metro automatically resolves `InteractiveLifeMap.web.tsx`
 * (real 3D WebGL MapLibre GL map).
 */
export function InteractiveLifeMap(props: InteractiveLifeMapProps) {
  return <TrailMapCanvas {...props} />;
}
