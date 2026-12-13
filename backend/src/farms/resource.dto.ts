
import { IsBoolean, IsIn, IsISO8601, IsNumber, IsObject, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';

export enum ResourceKind { Equipment = 'equipment', Workforce = 'workforce', Inventory = 'inventory' }

export class ResourceInput {
  @IsString() @MinLength(1) @MaxLength(120) name!: string;
  @IsOptional() @IsBoolean() active?: boolean;
  @IsOptional() @IsString() @MaxLength(100) machineryType?: string;
  @IsOptional() @IsIn(['good', 'serviceable', 'poor']) condition?: string;
  @IsOptional() @IsIn(['clear', 'due', 'in_service']) maintenance?: string;
  @IsOptional() @IsString() @MaxLength(80) phone?: string;
  @IsOptional() @IsString() @MaxLength(120) specialization?: string;
  @IsOptional() @IsIn(['seed', 'fertilizer', 'pesticide', 'fuel', 'spare_parts', 'irrigation_supply', 'other']) category?: string;
  @IsOptional() @IsObject() details?: Record<string,unknown>;
  @IsOptional() @IsIn(['kg','l','count']) unit?: string;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) @Max(999999999) minimumStock?: number;
}

export class BookingInput {
  @IsUUID() resourceId!: string;
  @IsOptional() @IsUUID() fieldId?: string;
  @IsOptional() @IsUUID() activityId?: string;
  @IsISO8601({ strict: true, strictSeparator: true }) startsAt!: string;
  @IsISO8601({ strict: true, strictSeparator: true }) endsAt!: string;
  @IsIn(['planned','in_progress','completed','cancelled']) status!: string;
  @IsOptional() @IsString() @MaxLength(160) duty?: string;
}

export class StockInput {
  @IsUUID() itemId!: string;
  @IsUUID() requestId!: string;
  @IsOptional() @IsUUID() activityId?: string;
  @IsIn(['in','out']) direction!: string;
  @IsNumber({ maxDecimalPlaces: 4 }) @Min(0.0001) @Max(99999999) quantity!: number;
  @IsOptional() @IsNumber({ maxDecimalPlaces: 4 }) @Min(0) @Max(999999999) unitCost?: number;
  @IsISO8601({ strict: true, strictSeparator: true }) occurredAt!: string;
  @IsOptional() @IsString() @MaxLength(500) notes?: string;
  @IsOptional() @IsString() @MaxLength(160) supplier?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsISO8601({strict:true}) purchaseDate?: string;
}
