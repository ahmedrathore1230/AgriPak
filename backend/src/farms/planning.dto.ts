import { Transform } from 'class-transformer';
import { IsIn, IsISO8601, IsNumber, IsString, IsUUID, Length, Matches, Max, Min, ValidateIf } from 'class-validator';

const trim = Transform(({ value }) => typeof value === 'string' ? value.trim() : value);
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const timePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

export const stages = {
  planned: 'planned', planted: 'in_progress', growing: 'in_progress', ready_to_harvest: 'in_progress',
  harvested: 'completed', cancelled: 'cancelled',
} as const;

export class CropTypeInput {
  @trim @IsString() @Length(1, 100) name!: string;
}

export class SeasonInput {
  @trim @IsString() @Length(1, 120) name!: string;
  @IsIn(['rabi','kharif','other']) kind!: 'rabi' | 'kharif' | 'other';
  @Matches(datePattern) @IsISO8601({strict:true}) startsOn!: string;
  @Matches(datePattern) @IsISO8601({strict:true}) endsOn!: string;
}

export class CycleInput {
  @IsUUID() fieldId!: string;
  @IsUUID() seasonId!: string;
  @IsUUID() cropTypeId!: string;
  @trim @ValidateIf((_, value) => value != null) @IsString() @Length(1, 120) variety?: string | null;
  @Matches(datePattern) @IsISO8601({strict:true}) startsOn!: string;
  @Matches(datePattern) @IsISO8601({strict:true}) endsOn!: string;
  @IsIn(Object.keys(stages)) stage!: keyof typeof stages;
}

export const scheduleUnits = {
  irrigation: ['L','m³','mm'],
  fertilizer: ['kg','g','L','mL'],
  pesticide: ['kg','g','L','mL'],
} as const;

export class ActivityInput {
  @IsUUID() fieldId!: string;
  @ValidateIf((_, value) => value != null) @IsUUID() cycleId?: string | null;
  @IsIn(Object.keys(scheduleUnits)) kind!: keyof typeof scheduleUnits;
  @IsIn(['planned','in_progress','completed','cancelled']) status!: 'planned' | 'in_progress' | 'completed' | 'cancelled';
  @Matches(timePattern) @IsISO8601({strict:true,strictSeparator:true}) startsAt!: string;
  @Matches(timePattern) @IsISO8601({strict:true,strictSeparator:true}) endsAt!: string;
  @ValidateIf((_, value) => value != null) @IsNumber({maxDecimalPlaces:4}) @Min(0.0001) @Max(999999999999.9999) quantity?: number | null;
  @ValidateIf((_, value) => value != null) @IsString() unit?: string | null;
  @trim @ValidateIf((_, value) => value != null) @IsString() @Length(1, 1500) description?: string | null;
}
