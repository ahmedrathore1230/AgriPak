
import type { Activity } from '../planning/planning-data';
import type { Details } from './resource-registration';

export type ResourceKind = 'equipment' | 'workforce' | 'inventory';
export const resources = {
  equipment: { title: 'Equipment Management', item: 'equipment', description: 'Track machinery, maintenance and field allocations.' },
  workforce: { title: 'Workforce Management', item: 'worker', description: 'Coordinate your farm roster and field assignments.' },
  inventory: { title: 'Inventory Management', item: 'inventory item', description: 'Monitor supplies, stock movements and actual activity consumption.' },
};
export const conditions = {good:'Good',serviceable:'Serviceable',poor:'Poor'};
export const maintenance = {clear:'Clear',due:'Maintenance due',in_service:'In maintenance'};
export const categories = {seed:'Seeds',fertilizer:'Fertilizer',pesticide:'Pesticide',fuel:'Fuel',spare_parts:'Spare parts',irrigation_supply:'Irrigation supplies',other:'Other supplies'};
export const units = {kg:'kg',l:'L',count:'Count'};
export interface ResourceRecord {
  id: string; name: string; code: string | null; active?: boolean; linked?: boolean;
  machineryType?: string; condition?: keyof typeof conditions; maintenance?: keyof typeof maintenance;
  phone?: string; specialization?: string; category?: keyof typeof categories;
  unit?: keyof typeof units; minimumStock?: number; stock?: number;
  valuation?: number; details?: Details; designation?: string; maskedCnic?: string;
}
export interface Booking {
  id: string; resourceId: string; resourceName: string; fieldId: string; fieldName: string; activityId: string | null;
  activityKind: Activity['kind'] | null; startsAt: string; endsAt: string; status: Activity['status']; duty: string | null;
}
export interface Movement {
  id: string; itemId: string; name: string; unit: string; activityId: string | null; activityKind: Activity['kind'] | null;
  direction: 'in' | 'out'; quantity: number; unitCost: number | null; occurredAt: string; notes: string | null;
  supplier?: string; purchaseDate?: string;
}
export interface ResourceData { records: ResourceRecord[]; bookings?: Booking[]; movements?: Movement[]; payroll?: {name:string;value:number}[] }
export interface ResourceSummary { equipment: number; workforce: number; inventory: number; lowStock: number }
export const canAllocate = (item: ResourceRecord) => item.active && item.maintenance !== 'in_service';
export const lowStock = (item: ResourceRecord) => (item.stock ?? 0) <= (item.minimumStock ?? 0);
export const pkr = (value:number) => 'PKR ' + value.toLocaleString('en-PK',{maximumFractionDigits:2});
