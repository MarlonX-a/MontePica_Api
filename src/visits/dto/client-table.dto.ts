import { ApiProperty } from '@nestjs/swagger';

export class ClientTableDto {
  @ApiProperty({ format: 'uuid' })
  tableId: string;
  @ApiProperty()
  tableCode: string;
  @ApiProperty({
    enum: ['free', 'occupied'],
    description:
      'occupied: la mesa tiene una visita abierta; al unirse, la solicitud se suma a esa visita.',
  })
  status: 'free' | 'occupied';
}
