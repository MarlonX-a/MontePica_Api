import { ApiProperty } from '@nestjs/swagger';
import {
  FINANCE_GROUP_BY,
  type FinanceGroupBy,
} from '../types/finance.types.js';
import { FinanceCategoryAmountDto } from './finance-category-amount.dto.js';
import { FinanceSeriesPointDto } from './finance-series-point.dto.js';
import { FinanceTopProductDto } from './finance-top-product.dto.js';
import { FinanceTotalsDto } from './finance-totals.dto.js';

export class FinanceSummaryDto {
  @ApiProperty({ format: 'date' })
  from: string;
  @ApiProperty({ format: 'date' })
  to: string;
  @ApiProperty({ enum: FINANCE_GROUP_BY })
  groupBy: FinanceGroupBy;
  @ApiProperty({ enum: ['USD'] })
  currency: 'USD';
  @ApiProperty({ type: FinanceTotalsDto })
  totals: FinanceTotalsDto;
  @ApiProperty({ type: [FinanceSeriesPointDto] })
  series: FinanceSeriesPointDto[];
  @ApiProperty({ type: [FinanceCategoryAmountDto] })
  expensesByCategory: FinanceCategoryAmountDto[];
  @ApiProperty({ type: [FinanceTopProductDto] })
  topProducts: FinanceTopProductDto[];
}
