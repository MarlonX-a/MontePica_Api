import { ApiProperty } from '@nestjs/swagger';

export class FinanceSeriesPointDto {
  @ApiProperty({
    format: 'date',
    description: 'Primer día del periodo (lunes para semanas).',
  })
  period: string;
  @ApiProperty()
  incomeCents: number;
  @ApiProperty()
  expensesCents: number;
  @ApiProperty()
  netCents: number;
}
