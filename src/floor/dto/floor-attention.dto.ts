import { ApiProperty } from '@nestjs/swagger';

export class FloorAttentionDto {
  @ApiProperty({ description: 'Solicitudes de ingreso por aprobar.' })
  pendingParticipants: number;
  @ApiProperty({ description: 'Pedidos en estado submitted (recibidos).' })
  pendingOrders: number;
  @ApiProperty({ description: 'Alguna cuenta abierta pidió el cobro y debe.' })
  billRequested: boolean;
}
