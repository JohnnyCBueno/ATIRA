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
 * Native iOS/Android entry — renders our clean luminous canvas today and serves
 * as the drop-in seam for MapLibre Native / Apple Maps once the iOS native build runs.
 */
export function InteractiveLifeMap(props: InteractiveLifeMapProps) {
  return <TrailMapCanvas {...props} />;
}
