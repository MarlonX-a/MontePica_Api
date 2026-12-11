import { ApiProperty } from '@nestjs/swagger';

export class IssuedTableQrDto {
  @ApiProperty({ format: 'uuid' })
  tableId: string;
  @ApiProperty()
  tableCode: string;
  @ApiProperty({
    description:
      'Secreto permanente de la mesa para imprimir en el QR. Se entrega una sola vez; generar otro invalida el anterior.',
  })
  qrToken: string;
  @ApiProperty({ minimum: 1 })
  qrVersion: number;
}
