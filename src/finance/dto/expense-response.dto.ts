import { ApiProperty } from '@nestjs/swagger';
import {
  EXPENSE_CATEGORIES,
  type ExpenseCategory,
} from '../types/finance.types.js';
import { ExpenseActorDto } from './expense-actor.dto.js';

export class ExpenseResponseDto {
  @ApiProperty({ format: 'uuid' })
  id: string;
  @ApiProperty({ enum: EXPENSE_CATEGORIES })
  category: ExpenseCategory;
  @ApiProperty({ description: 'Importe en centavos de USD.' })
  amountCents: number;
  @ApiProperty({ format: 'date' })
  date: string;
  @ApiProperty({ type: String, nullable: true })
  description: string | null;
  @ApiProperty({ enum: ['active', 'voided'] })
  status: 'active' | 'voided';
  @ApiProperty({ type: ExpenseActorDto })
  recordedBy: ExpenseActorDto;
  @ApiProperty({ format: 'date-time' })
  createdAt: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  voidedAt: string | null;
  @ApiProperty({ type: ExpenseActorDto, nullable: true })
  voidedBy: ExpenseActorDto | null;
  @ApiProperty({ type: String, nullable: true })
  voidReason: string | null;
}
