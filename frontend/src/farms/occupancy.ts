import { useEffect, useState } from 'react';
import type { MultiPolygon, Polygon } from 'geojson';
import { accountApi } from '../auth/supabase';
import { recordError } from './records';

type Boundary = Polygon | MultiPolygon;
export interface ViewBounds { west: number; south: number; east: number; north: number }
export interface OccupancyClaim {
  farmName: string; selectedFarm: boolean; status: 'registered' | 'review'; boundary: Boundary; label: [number, number];
}
export interface Overlap { farmName: string; overlap: Boundary }
interface OccupancyResponse { truncated: boolean; claims: OccupancyClaim[] }

export function useOccupancy(bounds: ViewBounds | null, farmId: string | undefined, revision: number) {
  const [result, setResult] = useState<OccupancyResponse>({ claims: [], truncated: false });
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!bounds) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      void accountApi.get<OccupancyResponse>('/field-occupancy', { params: { ...bounds, farmId }, signal: abort.signal })
        .then(({data}) => { if (!abort.signal.aborted) { setResult(data); setError(false); } })
        .catch(() => { if (!abort.signal.aborted) setError(true); });
    }, 110);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [bounds, farmId, revision]);
  return { ...result, error };
}

export function useOverlap(farmId: string | undefined, fieldId: string | undefined, shape: Polygon | null, revision: number) {
  const [result, setResult] = useState<{ shape: Polygon; conflicts: Overlap[]; error: string }>();
  useEffect(() => {
    if (!farmId || !shape) return;
    const abort = new AbortController();
    const timer = setTimeout(() => {
      void accountApi.post<{ conflicts: Overlap[] }>('/farms/' + farmId + '/occupancy-check',
        { boundary: shape, fieldId }, { signal: abort.signal })
        .then(({data}) => { if (!abort.signal.aborted) setResult({ shape, conflicts: data.conflicts, error: '' }); })
        .catch(error => { if (!abort.signal.aborted) setResult({ shape, conflicts: [], error: recordError(error) }); });
    }, 90);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [farmId, fieldId, shape, revision]);
  return result?.shape === shape ? { ...result, pending: false } : { conflicts: [], error: '', pending: !!shape };
}
