import { ApiProperty } from '@nestjs/swagger';

export class FinanceTotalsDto {
  @ApiProperty({
    description:
      'Pagos confirmados (efectivo y transferencia) menos devoluciones ejecutadas, en centavos.',
  })
  incomeCents: number;
  @ApiProperty({ description: 'Pagos confirmados en efectivo, en centavos.' })
  cashIncomeCents: number;
  @ApiProperty({
    description: 'Transferencias confirmadas, en centavos.',
  })
  transferIncomeCents: number;
  @ApiProperty({ description: 'Devoluciones ejecutadas, en centavos.' })
  refundsCents: number;
  @ApiProperty({ description: 'Gastos no anulados, en centavos.' })
  expensesCents: number;
  @ApiProperty({ description: 'Ingresos menos gastos, en centavos.' })
  netCents: number;
  @ApiProperty({ description: 'Pedidos entregados de las jornadas del rango.' })
  ordersCount: number;
}
