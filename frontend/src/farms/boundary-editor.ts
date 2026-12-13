import { useEffect, useRef } from 'react';
import type { Map } from 'maplibre-gl';
import type { Polygon } from 'geojson';
import { TerraDraw, TerraDrawPolygonMode, TerraDrawSelectMode, ValidateNotSelfIntersecting } from 'terra-draw';
import { TerraDrawMapLibreGLAdapter } from 'terra-draw-maplibre-gl-adapter';

export interface BoundaryEdit { shape?: Polygon }

export function useBoundaryEditor(map: Map | null, edit: BoundaryEdit | null, onDraft: (shape: Polygon) => void, onError: (text: string) => void, onSketch: (shape: Polygon | null) => void) {
  const callbacks = useRef({ onDraft, onError, onSketch });
  callbacks.current = { onDraft, onError, onSketch };

  useEffect(() => {
    if (!map || !edit) return;
    const draw = new TerraDraw({
      adapter: new TerraDrawMapLibreGLAdapter({ map, coordinatePrecision: 7 }),
      modes: [
        new TerraDrawPolygonMode({
          validation: ValidateNotSelfIntersecting,
          styles: { fillColor: '#81a84c', outlineColor: '#233e24', closingPointColor: '#d7edb1' },
        }),
        new TerraDrawSelectMode({
          flags: { polygon: { feature: { selfIntersectable: false, coordinates: { midpoints: { draggable: true }, draggable: true } } } },
          allowManualDeselection: false,
          styles: { selectedPolygonColor: '#a3c56b', selectedPolygonOutlineColor: '#233e24', selectionPointColor: '#eff8dd', midPointColor: '#618b41' },
        }),
      ],
    });
    let featureId: string | number | undefined;

    function publish() {
      if (featureId === undefined) return;
      const feature = draw.getSnapshotFeature(featureId);
      if (feature?.geometry.type === 'Polygon') callbacks.current.onDraft(feature.geometry);
    }

    draw.on('finish', id => {
      if (featureId === undefined) {
        featureId = id;
        draw.setMode('select');
        draw.selectFeature(id);
      }
      publish();
    });
    draw.on('change', (ids, type) => {
      if (type !== 'styling' && featureId !== undefined && ids.includes(featureId)) publish();
      if (type === 'styling' || featureId !== undefined) return;
      const feature = ids.map(id => draw.getSnapshotFeature(id)).find(item => item?.geometry.type === 'Polygon' && item.properties.currentlyDrawing);
      if (feature?.geometry.type !== 'Polygon') return;
      const vertices = feature.geometry.coordinates[0].filter((point, index, ring) => index === 0
        || point[0] !== ring[index - 1][0] || point[1] !== ring[index - 1][1]);
      if (vertices.length > 1 && vertices[0][0] === vertices.at(-1)![0] && vertices[0][1] === vertices.at(-1)![1]) vertices.pop();
      callbacks.current.onSketch(vertices.length >= 3 ? { type: 'Polygon', coordinates: [[...vertices, vertices[0]]] } : null);
    });
    draw.on('ready', () => {
      if (!edit.shape) { draw.setMode('polygon'); return; }
      const [result] = draw.addFeatures([{ type: 'Feature', properties: { mode: 'polygon' }, geometry: edit.shape }]);
      if (result?.id === undefined || !result.valid) {
        callbacks.current.onError('The saved outline could not be edited. Cancel and draw a replacement.');
        return;
      }
      featureId = result.id;
      draw.setMode('select');
      draw.selectFeature(featureId);
      publish();
    });
    const zoomEnabled = map.doubleClickZoom.isEnabled();
    map.doubleClickZoom.disable();
    try { draw.start(); } catch { callbacks.current.onError('The boundary editor could not start.'); }

    return () => {
      if (draw.enabled) draw.stop();
      if (zoomEnabled) map.doubleClickZoom.enable();
    };
  }, [map, edit]);
}
