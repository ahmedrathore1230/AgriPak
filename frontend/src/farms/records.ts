import type { MultiPolygon, Polygon } from 'geojson';
import { isAxiosError } from 'axios';
import { useEffect, useState } from 'react';
import { accountApi, messageFor } from '../auth/supabase';

export interface Farm { id: string; name: string; role: string; district?: string; province?: string; fieldCount?: number }
export interface FieldRecord {
  id: string; farmId: string; name: string; areaHa: number; soilNotes: string | null; boundary: Polygon | MultiPolygon | null;
}
export interface FieldInput { name: string; soilNotes: string | null; areaHa?: number; boundary?: Polygon | null }
export const hectaresToAcres = 2.4710538147;
export const acres = (ha: number) => new Intl.NumberFormat(undefined, { maximumFractionDigits: 3 }).format(ha * hectaresToAcres);
export const canManage = (role: string) => role === 'owner' || role === 'manager';
export const fieldPath = (farmId: string, fieldId = '') => '/farms/' + farmId + '/fields' + (fieldId ? '/' + fieldId : '');

export function recordError(error: unknown) {
  if (isAxiosError(error)) {
    const status = error.response?.status;
    const message: unknown = error.response?.data?.message;
    if (status && [400, 403, 404, 409].includes(status)) {
      if (typeof message === 'string') return message;
      if (Array.isArray(message) && message.every(item => typeof item === 'string')) return message.join(' ');
    }
  }
  return messageFor(error);
}

export function useFarmFields(farmId?: string) {
  const [loaded, setLoaded] = useState<{ farmId: string; fields: FieldRecord[] }>();
  const [failure, setFailure] = useState<{ farmId: string; message: string }>();
  const [attempt, setAttempt] = useState(0);
  const fields = loaded?.farmId === farmId ? loaded?.fields ?? null : null;
  const error = failure?.farmId === farmId ? failure?.message ?? '' : '';

  useEffect(() => {
    if (!farmId) return;
    const abort = new AbortController();
    void accountApi.get<FieldRecord[]>(fieldPath(farmId), { signal: abort.signal })
      .then(({data}) => { if (!abort.signal.aborted) setLoaded({ farmId, fields: data }); })
      .catch(err => { if (!abort.signal.aborted) setFailure({ farmId, message: recordError(err) }); });
    return () => abort.abort();
  }, [farmId, attempt]);

  function accept(field: FieldRecord) {
    setLoaded(previous => previous?.farmId === field.farmId ? { ...previous, fields:
      [...previous.fields.filter(row => row.id !== field.id), field].sort((a,b) => a.name.localeCompare(b.name)),
    } : previous);
  }

  return {
    fields, error, accept,
    remove: (id: string) => setLoaded(previous => previous && { ...previous, fields: previous.fields.filter(row => row.id !== id) }),
    retry: () => { setFailure(undefined); setAttempt(value => value + 1); },
  };
}
