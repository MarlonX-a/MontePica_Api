import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsISO8601,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';
import {
  BUSINESS_DATE_PATTERN,
  EXPENSE_CATEGORIES,
  type ExpenseCategory,
} from '../types/finance.types.js';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

const DATE_MESSAGE =
  'La fecha (date) debe ser una fecha válida con formato AAAA-MM-DD.';
const AMOUNT_MESSAGE =
  'El monto (amountCents) debe ser un entero de centavos mayor que cero.';

export class ExpenseCreateDto {
  @ApiProperty({ enum: EXPENSE_CATEGORIES })
  @IsIn(EXPENSE_CATEGORIES, {
    message: `La categoría debe ser una de: ${EXPENSE_CATEGORIES.join(', ')}.`,
  })
  category: ExpenseCategory;

  @ApiProperty({
    minimum: 1,
    maximum: Number.MAX_SAFE_INTEGER,
    description: 'Importe en centavos de USD.',
  })
  @IsInt({ message: AMOUNT_MESSAGE })
  @Min(1, { message: AMOUNT_MESSAGE })
  @Max(Number.MAX_SAFE_INTEGER, { message: AMOUNT_MESSAGE })
  amountCents: number;

  @ApiProperty({
    format: 'date',
    example: '2026-03-02',
    description: 'Fecha operativa del gasto; no puede ser futura.',
  })
  @Matches(BUSINESS_DATE_PATTERN, { message: DATE_MESSAGE })
  @IsISO8601({ strict: true }, { message: DATE_MESSAGE })
  date: string;

  @ApiPropertyOptional({ maxLength: 500 })
  @ValidateIf((_object, value) => value !== undefined)
  @Transform(trim)
  @IsString({ message: 'La descripción debe ser texto.' })
  @MaxLength(500, {
    message: 'La descripción no puede superar 500 caracteres.',
  })
  description?: string;
}
