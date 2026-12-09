import { createElement, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';
import type { LocationDenominatorView, ProjectedMapPlace } from '../analytics/denominatorLensEngine';
import { radius, ThemePalette } from '../theme';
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

const DARK_STYLE_URL = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';
const LIGHT_STYLE_URL = 'https://basemaps.cartocdn.com/gl/positron-gl-style/style.json';

const MAPLIBRE_MINIMAL_CSS = `
.maplibregl-map{position:relative;overflow:hidden;font-family:Inter,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;}
.maplibregl-canvas-container,.maplibregl-canvas{position:absolute;top:0;left:0;width:100%;height:100%;}
.maplibregl-marker{position:absolute;top:0;left:0;will-change:transform;z-index:2;}
.maplibregl-ctrl-attrib,.maplibregl-ctrl-logo{display:none!important;}
.atira-map-pin{display:flex;align-items:center;gap:6px;padding:5px 10px;border-radius:999px;backdrop-filter:blur(16px) saturate(160%);-webkit-backdrop-filter:blur(16px) saturate(160%);cursor:pointer;white-space:nowrap;transition:transform 200ms cubic-bezier(0.22,1,0.36,1),box-shadow 200ms ease;user-select:none;}
.atira-map-pin:hover{transform:translateY(-2px) scale(1.04);}
`;

let cssInjected = false;
function ensureMapLibreCss() {
  if (cssInjected || typeof document === 'undefined') return;
  const style = document.createElement('style');
  style.id = 'atira-maplibre-css';
  style.textContent = MAPLIBRE_MINIMAL_CSS;
  document.head.appendChild(style);
  cssInjected = true;
}

function formatMin(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m >= 60) return `${Math.floor(m / 60)}h${m % 60 ? ` ${m % 60}m` : ''}`;
  return `${m}m`;
}

function hrColour(bpm: number | null, palette: ThemePalette): string {
  if (bpm === null) return palette.moss;
  if (bpm >= 112) return palette.coral;
  if (bpm >= 88) return palette.amber;
  return palette.moss;
}

function buildPlaceGeoJson(
  places: ProjectedMapPlace[],
  overlay: MapOverlayMode,
  palette: ThemePalette,
) {
  const maxHistory = Math.max(1, ...places.map((p) => p.totalMinutesAcrossHistory));
  const maxDigital = Math.max(1, ...places.map((p) => p.digitalMinutes));

  return {
    type: 'FeatureCollection' as const,
    features: places.map((place) => {
      let circleRadius = place.dayMinutes > 0 ? 22 : 12;
      let colour = place.isHome ? palette.indigo : palette.moss;
      let opacity = place.dayMinutes > 0 ? 0.36 : 0.16;

      if (overlay === 'dwell') {
        const share = Math.sqrt(place.totalMinutesAcrossHistory / maxHistory);
        circleRadius = Math.round(16 + share * 42);
        colour = place.isHome ? palette.indigo : palette.mossGlow;
        opacity = 0.42;
      } else if (overlay === 'heart_rate') {
        const delta = place.hrDeltaBpm ?? 0;
        circleRadius = Math.round(18 + Math.min(38, Math.max(0, delta) * 0.72));
        colour = delta >= 22 ? palette.coral : delta >= 8 ? palette.amber : palette.moss;
        opacity = 0.44;
      } else if (overlay === 'digital') {
        const share = Math.sqrt(place.digitalMinutes / maxDigital);
        circleRadius = Math.round(15 + share * 36);
        colour = place.digitalMinutes > 20 ? palette.indigoGlow : palette.moss;
        opacity = 0.40;
      }

      return {
        type: 'Feature' as const,
        geometry: {
          type: 'Point' as const,
          coordinates: [place.lng, place.lat],
        },
        properties: {
          placeId: place.placeId,
          radius: circleRadius,
          colour,
          opacity,
        },
      };
    }),
  };
}

function buildTrailGeoJson(
  trails: LocationDenominatorView['dayTrails'],
  overlay: MapOverlayMode,
  palette: ThemePalette,
) {
  const defaultRouteColour = palette.mode === 'dark' ? palette.mossGlow : palette.moss;
  return {
    type: 'FeatureCollection' as const,
    features: trails
      .filter((t) => t.geoPoints && t.geoPoints.length >= 2)
      .map((t) => ({
        type: 'Feature' as const,
        geometry: {
          type: 'LineString' as const,
          coordinates: t.geoPoints,
        },
        properties: {
          segmentId: t.segmentId,
          colour: overlay === 'heart_rate' ? hrColour(t.medianHrBpm, palette) : defaultRouteColour,
        },
      })),
  };
}

/**
 * Real Interactive 3D WebGL Map powered by MapLibre GL JS (BSD-3-Clause, $0, zero API key).
 * Renders real streets, rivers, parks, 3D extruded buildings, luminous glowing day trails,
 * dynamic HR / Dwell / Digital halo overlays, frosted-glass place pins, and smooth 3D camera
 * choreography (`flyTo`, 3D/2D pitch toggle, zoom, recenter).
 *
 * Gracefully falls back to our SVG TrailMapCanvas when WebGL or coordinates are unavailable.
 */
export function InteractiveLifeMap({
  data,
  palette,
  height = 220,
  overlay = 'trail',
  excludeHome = false,
  selectedPlaceId = null,
  onSelectPlace,
  interactive = false,
}: InteractiveLifeMapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const markersRef = useRef<any[]>([]);
  const styleLoadedRef = useRef(false);
  const lastThemeRef = useRef(palette.mode);
  const [mapReady, setMapReady] = useState(false);
  const [fallbackMode, setFallbackMode] = useState(false);
  const [is3D, setIs3D] = useState(true);

  const visiblePlaces = useMemo(
    () => data.places.filter((p) => !(excludeHome && p.isHome) && Number.isFinite(p.lat) && Number.isFinite(p.lng)),
    [data.places, excludeHome],
  );
  const hasRealCoords = visiblePlaces.length > 0 || data.dayTrails.some((t) => t.geoPoints && t.geoPoints.length >= 2);

  // Sync layers & frosted-glass markers onto an initialized MapLibre instance
  const syncDataToMap = useRef<() => void>(() => {});
  syncDataToMap.current = () => {
    const map = mapRef.current;
    if (!map || !styleLoadedRef.current) return;

    const recentGeo = buildTrailGeoJson(data.recentTrails, 'trail', palette);
    const dayGeo = buildTrailGeoJson(data.dayTrails, overlay, palette);
    const placesGeo = buildPlaceGeoJson(visiblePlaces, overlay, palette);

    const ensureSourceAndLayers = () => {
      // Optional 3D building extrusions when the vector style exposes a `building` layer
      try {
        const style = map.getStyle();
        const buildingSource = style?.sources?.carto ? 'carto' : Object.keys(style?.sources ?? {})[0];
        if (buildingSource && !map.getLayer('atira-3d-buildings')) {
          const hasBuildingLayer = (style?.layers ?? []).some((l: any) => l['source-layer'] === 'building');
          if (hasBuildingLayer) {
            map.addLayer({
              id: 'atira-3d-buildings',
              source: buildingSource,
              'source-layer': 'building',
              type: 'fill-extrusion',
              minzoom: 13.5,
              paint: {
                'fill-extrusion-color': palette.mode === 'dark' ? '#13202C' : '#DDD6C9',
                'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 14],
                'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
                'fill-extrusion-opacity': palette.mode === 'dark' ? 0.52 : 0.45,
              },
            });
          }
        }
      } catch {
        // Non-fatal: map renders cleanly even if style lacks building heights
      }

      if (!map.getSource('atira-recent-trails')) {
        map.addSource('atira-recent-trails', { type: 'geojson', data: recentGeo });
        map.addLayer({
          id: 'atira-recent-trails-line',
          type: 'line',
          source: 'atira-recent-trails',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': palette.moss,
            'line-width': 2.2,
            'line-opacity': palette.mode === 'dark' ? 0.20 : 0.25,
          },
        });
      } else {
        map.getSource('atira-recent-trails').setData(recentGeo);
      }

      if (!map.getSource('atira-day-trails')) {
        map.addSource('atira-day-trails', { type: 'geojson', data: dayGeo });
        map.addLayer({
          id: 'atira-day-trails-bloom',
          type: 'line',
          source: 'atira-day-trails',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': ['get', 'colour'],
            'line-width': palette.mode === 'dark' ? 16 : 12,
            'line-blur': palette.mode === 'dark' ? 10 : 7,
            'line-opacity': palette.mode === 'dark' ? 0.42 : 0.34,
          },
        });
        map.addLayer({
          id: 'atira-day-trails-core',
          type: 'line',
          source: 'atira-day-trails',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': ['get', 'colour'],
            'line-width': palette.mode === 'dark' ? 3.8 : 4.2,
            'line-opacity': 0.98,
          },
        });
      } else {
        map.getSource('atira-day-trails').setData(dayGeo);
      }

      if (!map.getSource('atira-places')) {
        map.addSource('atira-places', { type: 'geojson', data: placesGeo });
        map.addLayer({
          id: 'atira-places-halo',
          type: 'circle',
          source: 'atira-places',
          paint: {
            'circle-radius': ['get', 'radius'],
            'circle-color': ['get', 'colour'],
            'circle-blur': 0.72,
            'circle-opacity': ['get', 'opacity'],
          },
        });
      } else {
        map.getSource('atira-places').setData(placesGeo);
      }
    };

    ensureSourceAndLayers();

    // Rebuild frosted-glass HTML markers
    for (const m of markersRef.current) m.remove();
    markersRef.current = [];

    const maplibre = (map as any).__atiraMaplibre;
    if (maplibre && typeof document !== 'undefined') {
      // On the compact Home Bento preview, only show pills for places actually visited today
      // so central map labels stay crisp; in the full interactive Lens, show all visible places.
      const markerPlaces = interactive
        ? visiblePlaces
        : (() => {
            const visitedToday = visiblePlaces.filter((p) => p.dayMinutes > 0);
            return visitedToday.length > 0 ? visitedToday : visiblePlaces.slice(0, 2);
          })();
      for (const place of markerPlaces) {
        const isSelected = place.placeId === selectedPlaceId;
        const el = document.createElement('div');
        el.className = 'atira-map-pin';

        let dotColour = place.dayMinutes > 0 ? palette.mossGlow : palette.inkMuted;
        let tagText = place.dayMinutes > 0 ? formatMin(place.dayMinutes) : '';
        if (overlay === 'dwell') {
          dotColour = place.isHome ? palette.indigo : palette.mossGlow;
          tagText = `${Math.round(place.totalMinutesAcrossHistory / 60)}h`;
        } else if (overlay === 'heart_rate') {
          dotColour = hrColour(place.medianHrBpm, palette);
          tagText = place.medianHrBpm !== null ? `${place.medianHrBpm} bpm` : '—';
        } else if (overlay === 'digital') {
          dotColour = place.digitalMinutes > 20 ? palette.indigoGlow : palette.moss;
          tagText = place.topAppName ? place.topAppName : 'Unplugged';
        }

        const isDark = palette.mode === 'dark';
        el.style.background = isSelected
          ? (isDark ? 'rgba(242, 246, 248, 0.94)' : '#131F1D')
          : (isDark ? 'rgba(11, 17, 24, 0.78)' : 'rgba(255, 255, 255, 0.86)');
        el.style.border = `1px solid ${isSelected ? dotColour : (isDark ? 'rgba(255,255,255,0.16)' : 'rgba(19,31,29,0.12)')}`;
        el.style.boxShadow = isSelected
          ? `0 10px 26px rgba(0,0,0,0.45), 0 0 18px ${dotColour}55`
          : '0 6px 18px rgba(0,0,0,0.28)';
        el.style.color = isSelected
          ? (isDark ? '#060A0F' : '#FFFFFF')
          : palette.ink;
        el.style.fontSize = '11px';
        el.style.fontWeight = '700';

        const dot = document.createElement('span');
        dot.style.width = '7px';
        dot.style.height = '7px';
        dot.style.borderRadius = '50%';
        dot.style.background = dotColour;
        dot.style.boxShadow = `0 0 8px ${dotColour}`;
        el.appendChild(dot);

        const nameSpan = document.createElement('span');
        nameSpan.textContent = place.label;
        el.appendChild(nameSpan);

        if (tagText) {
          const tag = document.createElement('span');
          tag.textContent = tagText;
          tag.style.fontSize = '10px';
          tag.style.opacity = isSelected ? '0.82' : '0.72';
          tag.style.color = isSelected ? 'inherit' : dotColour;
          tag.style.fontVariantNumeric = 'tabular-nums';
          el.appendChild(tag);
        }

        if (interactive && onSelectPlace) {
          el.addEventListener('click', (ev) => {
            ev.stopPropagation();
            onSelectPlace(place);
            map.flyTo({
              center: [place.lng, place.lat],
              zoom: Math.max(map.getZoom(), 14.2),
              pitch: is3D ? 52 : 0,
              duration: 850,
              essential: true,
            });
          });
        }

        const marker = new maplibre.Marker({ element: el, anchor: 'center' })
          .setLngLat([place.lng, place.lat])
          .addTo(map);
        markersRef.current.push(marker);
      }
    }
  };

  // Fit map camera smoothly around visible coordinates
  const fitAllCoordinates = (animate = true) => {
    const map = mapRef.current;
    const maplibre = map?.__atiraMaplibre;
    if (!map || !maplibre) return;
    const coords: [number, number][] = [
      ...visiblePlaces.map((p): [number, number] => [p.lng, p.lat]),
      ...data.dayTrails.flatMap((t) => t.geoPoints ?? []),
    ];
    if (coords.length === 0) return;
    if (coords.length === 1) {
      map.flyTo({ center: coords[0], zoom: 13.8, pitch: is3D ? 48 : 0, duration: animate ? 800 : 0 });
      return;
    }
    const bounds = coords.reduce(
      (b, c) => b.extend(c),
      new maplibre.LngLatBounds(coords[0], coords[0]),
    );
    map.fitBounds(bounds, {
      padding: interactive ? { top: 64, bottom: 56, left: 64, right: 64 } : { top: 44, bottom: 40, left: 44, right: 44 },
      maxZoom: 14.4,
      pitch: is3D ? 48 : 0,
      bearing: -14,
      duration: animate ? 850 : 0,
    });
  };

  // Mount MapLibre GL JS instance once
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !hasRealCoords || !containerRef.current) return;
    ensureMapLibreCss();
    let cancelled = false;

    void import('maplibre-gl')
      .then((mod) => {
        if (cancelled || !containerRef.current) return;
        const maplibre = (mod as any).default ?? mod;
        if (typeof maplibre.setWorkerUrl === 'function' && typeof window !== 'undefined') {
          maplibre.setWorkerUrl(`${window.location.origin}/maplibre-gl-worker.mjs`);
        }
        const initialCenter: [number, number] = visiblePlaces[0]
          ? [visiblePlaces[0].lng, visiblePlaces[0].lat]
          : [-0.1276, 51.5072];

        const map = new maplibre.Map({
          container: containerRef.current,
          style: palette.mode === 'dark' ? DARK_STYLE_URL : LIGHT_STYLE_URL,
          center: initialCenter,
          zoom: 12.6,
          pitch: 48,
          bearing: -14,
          interactive,
          attributionControl: false,
          antialias: true,
        });
        (map as any).__atiraMaplibre = maplibre;
        mapRef.current = map;
        lastThemeRef.current = palette.mode;

        map.on('load', () => {
          if (cancelled) return;
          styleLoadedRef.current = true;
          setMapReady(true);
          syncDataToMap.current();
          fitAllCoordinates(false);
        });

        map.on('error', () => {
          // If offline / tile load blocked before first paint, show luminous SVG fallback
          if (!styleLoadedRef.current && !cancelled) setFallbackMode(true);
        });
      })
      .catch(() => {
        if (!cancelled) setFallbackMode(true);
      });

    return () => {
      cancelled = true;
      styleLoadedRef.current = false;
      for (const m of markersRef.current) m.remove();
      markersRef.current = [];
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasRealCoords, interactive]);

  // Switch cartography cleanly when user flips Obsidian <-> Alabaster
  useEffect(() => {
    const map = mapRef.current;
    if (!map || lastThemeRef.current === palette.mode) return;
    lastThemeRef.current = palette.mode;
    styleLoadedRef.current = false;
    map.setStyle(palette.mode === 'dark' ? DARK_STYLE_URL : LIGHT_STYLE_URL);
    map.once('style.load', () => {
      styleLoadedRef.current = true;
      syncDataToMap.current();
    });
  }, [palette.mode]);

  // Re-sync GeoJSON + markers whenever day, overlay, excludeHome, or selection changes
  useEffect(() => {
    if (!mapReady) return;
    syncDataToMap.current();
  }, [mapReady, data, overlay, excludeHome, selectedPlaceId, palette]);

  // Smoothly re-frame camera when Exclude Home toggles or day changes
  useEffect(() => {
    if (!mapReady) return;
    fitAllCoordinates(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [excludeHome, data.dayId]);

  if (!hasRealCoords || fallbackMode || Platform.OS !== 'web' || typeof document === 'undefined') {
    return (
      <TrailMapCanvas
        data={data}
        palette={palette}
        height={height}
        overlay={overlay}
        excludeHome={excludeHome}
        selectedPlaceId={selectedPlaceId}
        onSelectPlace={onSelectPlace}
        interactive={interactive}
      />
    );
  }

  const toggle3D = () => {
    const next = !is3D;
    setIs3D(next);
    mapRef.current?.easeTo({ pitch: next ? 50 : 0, bearing: next ? -14 : 0, duration: 600 });
  };

  return (
    <View
      style={{
        height,
        borderRadius: radius.medium,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: palette.glassBorder,
        backgroundColor: palette.mapBgStart,
        position: 'relative',
      }}
    >
      {createElement('div', {
        ref: containerRef,
        style: { width: '100%', height: '100%', position: 'absolute', inset: 0 },
      })}

      {/* Subtle atmospheric vignette edge so the 3D map melts into the frosted glass card */}
      {createElement('div', {
        'aria-hidden': true,
        style: {
          position: 'absolute',
          inset: 0,
          pointerEvents: 'none',
          boxShadow: palette.mode === 'dark'
            ? 'inset 0 0 38px rgba(5, 7, 11, 0.72)'
            : 'inset 0 0 28px rgba(243, 239, 231, 0.55)',
          zIndex: 3,
        },
      })}

      {/* Interactive 3D Map Controls inside the Location Lens */}
      {interactive && mapReady && (
        <View
          style={{
            position: 'absolute',
            top: 12,
            right: 12,
            zIndex: 5,
            gap: 6,
            alignItems: 'flex-end',
          }}
        >
          <View
            style={[
              {
                flexDirection: 'row',
                backgroundColor: palette.sidebarGlass,
                borderRadius: radius.pill,
                borderWidth: 1,
                borderColor: palette.glassBorderTop,
                padding: 3,
                gap: 2,
              },
              { backdropFilter: 'blur(18px)', WebkitBackdropFilter: 'blur(18px)' } as any,
            ]}
          >
            <MapControlButton label={is3D ? '3D' : '2D'} active={is3D} palette={palette} onPress={toggle3D} />
            <MapControlButton label="+" palette={palette} onPress={() => mapRef.current?.zoomIn({ duration: 300 })} />
            <MapControlButton label="−" palette={palette} onPress={() => mapRef.current?.zoomOut({ duration: 300 })} />
            <MapControlButton label="Fit" palette={palette} onPress={() => fitAllCoordinates(true)} />
          </View>
        </View>
      )}

      {/* Subtle bottom-left live 3D cartography badge */}
      <View
        pointerEvents="none"
        style={{
          position: 'absolute',
          bottom: 10,
          left: 10,
          zIndex: 4,
          paddingHorizontal: 9,
          paddingVertical: 4,
          borderRadius: radius.pill,
          backgroundColor: palette.sidebarGlass,
          borderWidth: 1,
          borderColor: palette.glassBorder,
        }}
      >
        <Text style={{ fontSize: 9, fontWeight: '800', letterSpacing: 1, color: palette.inkSoft }}>
          {interactive ? '3D INTERACTIVE MAP · DRAG TO ORBIT' : 'LIVE 3D TRAIL'}
        </Text>
      </View>
    </View>
  );
}

function MapControlButton({
  label,
  active = false,
  palette,
  onPress,
}: {
  label: string;
  active?: boolean;
  palette: ThemePalette;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={{
        minWidth: 30,
        height: 26,
        paddingHorizontal: 8,
        borderRadius: radius.pill,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: active ? palette.mossSoft : 'transparent',
      }}
    >
      <Text style={{ fontSize: 11, fontWeight: '800', color: active ? palette.moss : palette.ink }}>
        {label}
      </Text>
    </Pressable>
  );
}
