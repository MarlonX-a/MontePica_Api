import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsISO8601, Matches } from 'class-validator';
import {
  BUSINESS_DATE_PATTERN,
  FINANCE_GROUP_BY,
  type FinanceGroupBy,
} from '../types/finance.types.js';

const FROM_MESSAGE =
  'La fecha inicial (from) debe ser una fecha válida con formato AAAA-MM-DD.';
const TO_MESSAGE =
  'La fecha final (to) debe ser una fecha válida con formato AAAA-MM-DD.';

export class FinanceSummaryQueryDto {
  @ApiProperty({ format: 'date', example: '2026-03-01' })
  @Matches(BUSINESS_DATE_PATTERN, { message: FROM_MESSAGE })
  @IsISO8601({ strict: true }, { message: FROM_MESSAGE })
  from: string;

  @ApiProperty({ format: 'date', example: '2026-03-31' })
  @Matches(BUSINESS_DATE_PATTERN, { message: TO_MESSAGE })
  @IsISO8601({ strict: true }, { message: TO_MESSAGE })
  to: string;

  @ApiPropertyOptional({ enum: FINANCE_GROUP_BY, default: 'day' })
  @IsIn(FINANCE_GROUP_BY, {
    message: `La agrupación (groupBy) debe ser una de: ${FINANCE_GROUP_BY.join(', ')}.`,
  })
  groupBy: FinanceGroupBy = 'day';
}
