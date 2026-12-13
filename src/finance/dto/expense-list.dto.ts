import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsISO8601,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  BUSINESS_DATE_PATTERN,
  EXPENSE_CATEGORIES,
  type ExpenseCategory,
} from '../types/finance.types.js';

const FROM_MESSAGE =
  'La fecha inicial (from) debe ser una fecha válida con formato AAAA-MM-DD.';
const TO_MESSAGE =
  'La fecha final (to) debe ser una fecha válida con formato AAAA-MM-DD.';

export class ExpenseListDto {
  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(2147483647)
  page = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;

  @ApiPropertyOptional({ format: 'date', example: '2026-03-01' })
  @ValidateIf((_object, value) => value !== undefined)
  @Matches(BUSINESS_DATE_PATTERN, { message: FROM_MESSAGE })
  @IsISO8601({ strict: true }, { message: FROM_MESSAGE })
  from?: string;

  @ApiPropertyOptional({ format: 'date', example: '2026-03-31' })
  @ValidateIf((_object, value) => value !== undefined)
  @Matches(BUSINESS_DATE_PATTERN, { message: TO_MESSAGE })
  @IsISO8601({ strict: true }, { message: TO_MESSAGE })
  to?: string;

  @ApiPropertyOptional({ enum: EXPENSE_CATEGORIES })
  @ValidateIf((_object, value) => value !== undefined)
  @IsIn(EXPENSE_CATEGORIES, {
    message: `La categoría debe ser una de: ${EXPENSE_CATEGORIES.join(', ')}.`,
  })
  category?: ExpenseCategory;
}
