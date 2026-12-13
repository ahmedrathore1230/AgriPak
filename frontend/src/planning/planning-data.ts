import { useEffect, useState } from 'react';
import { accountApi } from '../auth/supabase';
import { recordError } from '../farms/records';

export const stages = {
  planned: 'Planned', planted: 'Planted', growing: 'Growing', ready_to_harvest: 'Ready to harvest',
  harvested: 'Harvested', cancelled: 'Cancelled',
};
export const seasonKinds = { rabi: 'Rabi', kharif: 'Kharif', other: 'Other' };
export const activityKinds = { irrigation: 'Irrigation', fertilizer: 'Fertilizer', pesticide: 'Pesticide' };
export const activityStatus = { planned: 'Planned', in_progress: 'In progress', completed: 'Completed', cancelled: 'Cancelled' };
export const activityUnits = { irrigation: ['L','m³','mm'], fertilizer: ['kg','g','L','mL'], pesticide: ['kg','g','L','mL'] };
export type Kind = keyof typeof activityKinds;
export interface CropType { id: string; code: string; name: string; shared: boolean }
export interface Season { id: string; name: string; kind: keyof typeof seasonKinds; startsOn: string; endsOn: string }
export interface Cycle {
  id: string; fieldId: string; seasonId: string; cropTypeId: string; variety: string | null; fieldName: string;
  seasonName: string; cropName: string; startsOn: string; endsOn: string; stage: keyof typeof stages;
}
export interface CropPlan { cropTypes: CropType[]; seasons: Season[]; cycles: Cycle[] }
export interface Activity {
  id: string; fieldId: string; fieldName: string; cycleId: string | null; cropName: string | null;
  kind: Kind; status: keyof typeof activityStatus; startsAt: string; endsAt: string; completedAt: string | null;
  description: string | null; quantity: number | null; unit: string | null;
}
export interface ActiveCrop { id: string; fieldId: string; cropName: string; cropCode: string; stage: keyof typeof stages }
export interface OperationsSummary { activeCrops: ActiveCrop[]; upcoming: Activity[] }

export const farmUrl = (farmId: string, resource: string) => '/farms/' + farmId + '/' + resource;

export function usePlanning<T>(path?: string) {
  const [result, setResult] = useState<{ path: string; data?: T; error?: string }>();
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    void accountApi.get<T>(path, { signal: controller.signal }).then(({data}) => {
      if (!controller.signal.aborted) setResult({ path, data });
    }).catch(error => {
      if (!controller.signal.aborted) setResult({ path, error: recordError(error) });
    });
    return () => controller.abort();
  }, [path, revision]);

  return {
    data: result?.path === path ? result?.data : undefined,
    error: result?.path === path ? result?.error : undefined,
    reload: () => { setResult(previous => previous?.error ? undefined : previous); setRevision(n => n + 1); },
  };
}

export function useOperations(farmId?: string) {
  return usePlanning<OperationsSummary>(farmId ? farmUrl(farmId, 'operations-summary') : undefined);
}

export const localDateKey = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()].map(value => String(value).padStart(2,'0')).join('-');

export const dateLabel = (day: string) => new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(day));
export const scheduleTime = (time: string) => new Intl.DateTimeFormat(undefined, { dateStyle:'medium',timeStyle:'short' }).format(new Date(time));
export const isPending = (activity: Activity) => activity.status === 'planned' || activity.status === 'in_progress';
export const isOverdue = (activity: Activity) => isPending(activity) && new Date(activity.endsAt).getTime() < Date.now();

const cropColors = ['#698d3b','#a46b23','#458179','#8d6586','#547ea2','#ab713f'] as const;
export function cropColor(code: string) {
  const hash = [...code].reduce((value, character) => (value * 31 + (character.codePointAt(0) ?? 0)) >>> 0, 0);
  return cropColors[hash % cropColors.length];
}
