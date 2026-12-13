import { ApiProperty } from '@nestjs/swagger';
import {
  EXPENSE_CATEGORIES,
  type ExpenseCategory,
} from '../types/finance.types.js';

export class FinanceCategoryAmountDto {
  @ApiProperty({ enum: EXPENSE_CATEGORIES })
  category: ExpenseCategory;
  @ApiProperty()
  amountCents: number;
}
