import { useEffect, useRef, useState } from 'react';
import type { FeatureCollection } from 'geojson';
import { bbox } from '@turf/bbox';
import { Map as MapLibre, Marker, NavigationControl, setWorkerUrl } from 'maplibre-gl';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import type { GeoJSONSource, Map, RasterTileSource } from 'maplibre-gl';
import { Compass, Mountain, Scan } from 'lucide-react';
import { useReducedMotion } from 'motion/react';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Button } from '../ui/workspace-ui';
import type { FieldRecord } from './records';
import { useBoundaryEditor } from './boundary-editor';
import type { BoundaryEdit } from './boundary-editor';
import type { Polygon } from 'geojson';
import type { OccupancyClaim, Overlap, ViewBounds } from './occupancy';
import { cropColor } from '../planning/planning-data';
import type { ActiveCrop } from '../planning/planning-data';
import { installWeatherPattern } from './weather-pattern';
import type { WeatherLayer } from './weather-pattern';

const tileUrl = import.meta.env.VITE_OSM_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const tileOrigin = new URL(tileUrl).origin;
const pakistan: [number, number] = [70.1, 30.8];
setWorkerUrl(workerUrl);

function collection(fields: readonly FieldRecord[], selected: string | undefined, hide?: string, crops?: ActiveCrop[]): FeatureCollection {
  return { type: 'FeatureCollection', features: fields.flatMap(field => {
    if (!field.boundary || field.id === hide) return [];
    const crop = crops?.find(item => item.fieldId === field.id);
    return [{ type: 'Feature', geometry: field.boundary, properties: {
      fieldId: field.id, selected: field.id === selected, cropColor: crop ? cropColor(crop.cropCode) : null,
    }}];
  }) };
}

export function VisionMap({ fields, selected, edit, onPick, onDraft, onError, onReady, claims, overlaps, onBounds, onClaim, onSketch, activeCrops, weather }: {
  fields: FieldRecord[] | null; selected?: FieldRecord; edit: BoundaryEdit | null;
  onPick: (id: string) => void; onDraft: (shape: Polygon) => void; onError: (text: string) => void;
  onReady: (ready: boolean) => void;
  claims: OccupancyClaim[]; overlaps: Overlap[];
  onBounds: (bounds: ViewBounds) => void; onClaim: (claim: Pick<OccupancyClaim, 'farmName' | 'status'>) => void;
  onSketch: (shape: Polygon | null) => void;
  activeCrops?: ActiveCrop[];
  weather?: WeatherLayer;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<Map | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [tileFailure, setTileFailure] = useState(false);
  const [tilted, setTilted] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const reduced = useReducedMotion();
  const handlers = useRef({ edit, onPick, onBounds, onClaim });
  const fitted = useRef<Map | null>(null);
  handlers.current = { edit, onPick, onBounds, onClaim };

  useEffect(() => {
    if (!container.current) return;
    let instance: Map;
    try {
      instance = new MapLibre({
        container: container.current, center: pakistan, zoom: 5.2, maxZoom: 19, maxPitch: 65,
        attributionControl: false, renderWorldCopies: false,
        transformRequest: url => url.startsWith(tileOrigin + '/') ? { url, referrerPolicy: 'origin' } : { url },
        style: { version: 8, sources: {
          osm: { type: 'raster', tiles: [tileUrl], tileSize: 256, maxzoom: 19 },
          fields: { type: 'geojson', data: collection([], undefined) },
          occupancy: { type: 'geojson', data: collection([], undefined) },
          overlaps: { type: 'geojson', data: collection([], undefined) },
        }, layers: [
          { id: 'map-background', type: 'background', paint: { 'background-color': '#e2eadd' } },
          { id: 'osm-tiles', type: 'raster', source: 'osm' },
          { id: 'occupancy-fill', type: 'fill', source: 'occupancy', paint: {
            'fill-color': ['case', ['get','selectedFarm'], '#81a65c', '#52789b'], 'fill-opacity': .37,
          } },
          { id: 'occupancy-line', type: 'line', source: 'occupancy', paint: {
            'line-color': ['case', ['get','selectedFarm'], '#476b36', '#304c68'], 'line-width': 2,
          } },
          { id: 'field-fill', type: 'fill', source: 'fields', paint: {
            'fill-color': ['coalesce', ['get','cropColor'], ['case', ['get', 'selected'], '#b8d978', '#588550']], 'fill-opacity': .55,
          } },
          { id: 'field-line', type: 'line', source: 'fields', paint: {
            'line-color': '#183721', 'line-width': ['case', ['get', 'selected'], 3.5, 2],
          } },
          { id: 'overlap-fill', type: 'fill', source: 'overlaps', paint: { 'fill-color': '#e53342', 'fill-opacity': .58 } },
          { id: 'overlap-line', type: 'line', source: 'overlaps', paint: { 'line-color': '#8b1926', 'line-width': 2.5 } },
        ] },
      });
    } catch { setUnavailable(true); return; }
    instance.addControl(new NavigationControl({ showCompass: true, visualizePitch: true }), 'top-right');
    // The inline style is usable even if the initial raster tiles fail.
    function reportBounds() {
      const bounds = instance.getBounds();
      const viewport = { west: Math.max(-180, bounds.getWest()), east: Math.min(180, bounds.getEast()),
        south: Math.max(-85, bounds.getSouth()), north: Math.min(85, bounds.getNorth()) };
      if (viewport.west < viewport.east && viewport.south < viewport.north) handlers.current.onBounds(viewport);
    }
    instance.once('style.load', () => { setMap(instance); reportBounds(); });
    instance.on('moveend', reportBounds);
    instance.on('pitchend', () => setTilted(instance.getPitch() > 10));
    instance.on('error', event => {
      if ('sourceId' in event && event.sourceId === 'osm') setTileFailure(true);
      else if (!instance.isStyleLoaded() && !instance.getStyle()?.layers?.length) setUnavailable(true);
    });
    instance.on('click', 'field-fill', event => {
      const id = event.features?.[0]?.properties.fieldId;
      if (!handlers.current.edit && typeof id === 'string') handlers.current.onPick(id);
    });
    instance.on('click', 'occupancy-fill', event => {
      if (handlers.current.edit || instance.queryRenderedFeatures(event.point, { layers: ['field-fill'] }).length) return;
      const claim = event.features?.[0]?.properties;
      if (typeof claim?.farmName === 'string') handlers.current.onClaim({ farmName: claim.farmName, status: claim.status });
    });
    instance.on('mouseenter', 'field-fill', () => { if (!handlers.current.edit) instance.getCanvas().style.cursor = 'pointer'; });
    instance.on('mouseleave', 'field-fill', () => { if (!handlers.current.edit) instance.getCanvas().style.cursor = ''; });
    const resize = new ResizeObserver(() => instance.resize());
    resize.observe(container.current);
    return () => {
      resize.disconnect();
      instance.remove();
      setMap(null);
    };
  }, [attempt]);

  useEffect(() => {
    (map?.getSource('fields') as GeoJSONSource | undefined)?.setData(
      collection(fields ?? [], selected?.id, edit?.shape ? selected?.id : undefined, activeCrops),
    );
  }, [map, fields, selected, edit, activeCrops]);
  useEffect(() => {
    if (!map || !weather) return;
    return installWeatherPattern(map,weather,Boolean(reduced));
  }, [map,weather,reduced]);

  function focus(all = false) {
    if (!map || !fields) return;
    const visible = collection(!all && selected?.boundary ? [selected] : fields, selected?.id);
    if (!visible.features.length) {
      map.easeTo({ center: pakistan, zoom: 5.2, duration: reduced ? 0 : 500 });
      return;
    }
    const [west, south, east, north] = bbox(visible);
    map.fitBounds([[west, south], [east, north]], { padding: 45, maxZoom: 18, duration: reduced ? 0 : 720 });
  }

  useEffect(() => {
    if (!map || edit || !fields) return;
    const initial = fitted.current !== map;
    fitted.current = map;
    if (selected || (initial && fields.some(field => field.boundary))) focus();
  }, [map, fields, selected, reduced]); // eslint-disable-line react-hooks/exhaustive-deps
  useBoundaryEditor(map, edit, onDraft, onError, onSketch);
  useEffect(() => { onReady(!!map && !unavailable); }, [map, unavailable, onReady]);

  useEffect(() => {
    if (!map) return;
    const source = map.getSource('occupancy') as GeoJSONSource;
    source.setData({ type: 'FeatureCollection', features: claims.map(({ boundary, farmName, selectedFarm, status }) =>
      ({type: 'Feature', geometry: boundary, properties: { farmName, selectedFarm, status }})) });
    const labels: Marker[] = [];
    const refresh = () => {
      labels.splice(0).forEach(label => label.remove());
      const bounds = map.getBounds();
      for (const claim of claims.filter(item => bounds.contains(item.label)).slice(0, 60)) {
        const element = document.createElement('span');
        element.className = 'vision-claim-label' + (claim.selectedFarm ? ' selected-farm' : '');
        element.textContent = claim.farmName;
        labels.push(new Marker({ element }).setLngLat(claim.label).addTo(map));
      }
    };
    refresh();
    map.on('moveend', refresh);
    return () => { map.off('moveend', refresh); labels.forEach(label => label.remove()); };
  }, [map, claims]);

  useEffect(() => {
    if (!map) return;
    (map.getSource('overlaps') as GeoJSONSource).setData({ type: 'FeatureCollection', features: overlaps.map(item =>
      ({ type: 'Feature', geometry: item.overlap, properties: {} })) });
    if (overlaps.length) { map.moveLayer('overlap-fill'); map.moveLayer('overlap-line'); }
  }, [map, overlaps]);

  function retry() {
    if (unavailable) {
      setUnavailable(false);
      setAttempt(value => value + 1);
    } else {
      setTileFailure(false);
      (map?.getSource('osm') as RasterTileSource | undefined)?.setTiles([tileUrl]);
    }
  }

  return <div className="vision-canvas">
    <div className="vision-map-host" ref={container} aria-label="Interactive farm map"/>
    {map && !unavailable && <div className="vision-controls">
      <Button aria-label="Fit fields in view" title="Fit fields in view" disabled={!!edit} onClick={() => focus(true)}><Scan size={19}/></Button>
      <Button aria-label="Reset orientation" title="Reset orientation" onClick={() => map.easeTo({ bearing: 0, pitch: 0, duration: reduced ? 0 : 500 })}><Compass size={19}/></Button>
      <Button aria-label="Tilt map" aria-pressed={tilted} title="Tilt map" onClick={() => map.easeTo({ pitch: tilted ? 0 : 48, duration: reduced ? 0 : 500 })}><Mountain size={19}/></Button>
    </div>}
    {(!map || unavailable || tileFailure) && <div className="vision-map-status" role={unavailable || tileFailure ? 'alert' : 'status'}>
      {unavailable ? 'Map rendering is unavailable. Field records are still accessible.' : tileFailure ? 'Basemap tiles are unavailable. Saved field outlines remain accessible.' : 'Loading map…'}
      {(unavailable || tileFailure) && <Button onClick={retry}>Retry map</Button>}
    </div>}
    <div className="vision-credit"><a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>
      <a href="https://www.openstreetmap.org/fixthemap" target="_blank" rel="noreferrer">Report map issue</a></div>
    <div className="vision-legend" aria-label="Registration legend"><span><i/> Selected farm</span><span><i/> Other registrations</span><span><i/> Overlap</span></div>
  </div>;
}
