
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsIn, IsInt, IsISO8601, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';

export class RequestedItem {
  @IsIn(['equipment','supplies']) kind!: 'equipment'|'supplies';
  @IsOptional() @IsUUID() itemId?: string;
  @IsString() @MinLength(1) @MaxLength(120) name!: string;
  @IsString() @MinLength(1) @MaxLength(100) category!: string;
  @IsNumber({maxDecimalPlaces:4}) @Min(.0001) @Max(99999999) quantity!: number;
  @IsOptional() @IsInt() @Min(1) @Max(3660) rentalDays?: number;
  @IsOptional() @IsNumber({maxDecimalPlaces:4}) @Min(0) @Max(999999999) unitEstimate?: number;
}
const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;
export class RequestInput {
  @IsString() @MinLength(1) @MaxLength(120) title!: string;
  @IsOptional() @IsUUID() fieldId?: string;
  @IsOptional() @IsUUID() activityId?: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsISO8601({strict:true}) requestedOn!: string;
  @Matches(timestamp) @IsISO8601({strict:true}) startsAt!: string;
  @Matches(timestamp) @IsISO8601({strict:true}) endsAt!: string;
  @IsIn(['low','normal','high','urgent']) priority!: string;
  @IsString() @MaxLength(1800) description!: string;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(30) @ValidateNested({each:true}) @Type(()=>RequestedItem) items!: RequestedItem[];
}
export class RequestAction {
  @IsIn(['submit','approve','reject','cancel','revise']) action!: 'submit'|'approve'|'reject'|'cancel'|'revise';
  @IsOptional() @IsString() @MaxLength(500) note?: string;
}
export class FulfillmentInput {
  @IsUUID() operationId!: string;
  @IsUUID() lineId!: string;
  @IsOptional() @IsUUID() fieldId?: string;
  @IsOptional() @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ArrayUnique() @IsUUID(undefined,{each:true}) assets?: string[];
  @IsOptional() @IsNumber({maxDecimalPlaces:4}) @Min(.0001) @Max(99999999) quantity?: number;
  @IsOptional() @IsNumber({maxDecimalPlaces:4}) @Min(0) @Max(999999999) actualUnitCost?: number;
}
