import { IsIn, IsInt, IsISO8601, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min } from 'class-validator';

export class HarvestInput {
  @IsUUID() cycleId!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsISO8601({strict:true}) date!: string;
  @IsNumber({maxDecimalPlaces:4}) @Min(.0001) @Max(999999999) quantity!: number;
  @IsIn(['kg','tonne','maund']) unit!: string;
  @IsOptional() @IsNumber({maxDecimalPlaces:4}) @Min(0) @Max(999999999) loss?: number;
  @IsOptional() @IsString() @MaxLength(100) quality?: string;
  @IsOptional() @IsString() @MaxLength(160) storage?: string;
  @IsOptional() @IsString() @MaxLength(1000) notes?: string;
}

export class SaleInput {
  @IsUUID() operationId!: string;
  @IsString() @MaxLength(160) buyer!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsISO8601({strict:true}) date!: string;
  @IsNumber({maxDecimalPlaces:4}) @Min(.0001) @Max(999999999) quantity!: number;
  @IsIn(['kg','tonne','maund']) unit!: string;
  @IsNumber({maxDecimalPlaces:4}) @Min(.0001) @Max(999999999) price!: number;
  @IsIn(['paid','unpaid']) payment!: string;
}

export class TransactionInput {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsISO8601({strict:true}) date!: string;
  @IsNumber({maxDecimalPlaces:2}) @Min(.01) @Max(999999999999) amount!: number;
  @IsString() @MaxLength(100) category!: string;
  @IsIn(['income','expense']) direction!: string;
  @IsIn(['paid','unpaid']) payment!: string;
  @IsOptional() @IsUUID() fieldId?: string;
  @IsOptional() @IsUUID() cycleId?: string;
  @IsOptional() @IsUUID() budgetId?: string;
  @IsString() @MaxLength(1000) description!: string;
}

export class BudgetInput {
  @IsString() @MaxLength(300) purpose!: string;
  @IsNumber({maxDecimalPlaces:2}) @Min(.01) @Max(999999999999) amount!: number;
  @IsOptional() @IsUUID() fieldId?: string;
  @IsOptional() @IsUUID() requestId?: string;
}

export class BudgetAction {
  @IsIn(['approve','reject','disburse']) action!: string;
  @IsOptional() @IsNumber({maxDecimalPlaces:2}) @Min(.01) @Max(999999999999) amount?: number;
  @IsOptional() @IsUUID() operationId?: string;
}

export class LoanInput {
  @IsString() @MaxLength(160) lender!: string;
  @IsString() @MaxLength(300) purpose!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsISO8601({strict:true}) date!: string;
  @IsNumber({maxDecimalPlaces:2}) @Min(.01) @Max(999999999999) principal!: number;
  @IsNumber({maxDecimalPlaces:4}) @Min(0) @Max(100) rate!: number;
  @IsInt() @Min(1) @Max(120) months!: number;
}

export class PaymentInput {
  @IsUUID() operationId!: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsISO8601({strict:true}) date!: string;
  @IsNumber({maxDecimalPlaces:2}) @Min(0) @Max(999999999999) principal!: number;
  @IsNumber({maxDecimalPlaces:2}) @Min(0) @Max(999999999999) interest!: number;
}

export class FinanceFilter {
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsISO8601({strict:true}) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsISO8601({strict:true}) to?: string;
  @IsOptional() @IsUUID() fieldId?: string;
  @IsOptional() @IsUUID() seasonId?: string;
}
