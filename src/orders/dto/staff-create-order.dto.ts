import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';
import { CreateOrderDto } from './create-order.dto.js';

export class StaffCreateOrderDto extends CreateOrderDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Participante aprobado de la visita que recibe el pedido.',
  })
  @IsUUID()
  participantId: string;
}
