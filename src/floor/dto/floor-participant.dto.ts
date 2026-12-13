import { ApiProperty } from '@nestjs/swagger';

export class FloorParticipantDto {
  @ApiProperty({ format: 'uuid' })
  id: string;
  @ApiProperty()
  alias: string;
  @ApiProperty({ enum: ['pending', 'approved', 'finished'] })
  status: string;
  @ApiProperty({
    enum: ['qr', 'manual'],
    description: 'manual: solicitó sin escanear el QR ("Sin QR").',
  })
  accessMethod: 'qr' | 'manual';
  @ApiProperty({ format: 'date-time' })
  requestedAt: string;
}
