import { ApiProperty } from '@nestjs/swagger';

export class FloorAttentionDto {
  @ApiProperty({ description: 'Solicitudes de ingreso por aprobar.' })
  pendingParticipants: number;
  @ApiProperty({
    description:
      'Pedidos del cliente en estado submitted (recibidos); los tomados por el personal no cuentan.',
  })
  pendingOrders: number;
  @ApiProperty({ description: 'Alguna cuenta abierta pidió el cobro y debe.' })
  billRequested: boolean;
}
