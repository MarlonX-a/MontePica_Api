import { ApiProperty } from '@nestjs/swagger';

export class FloorCancellationRequestDto {
  @ApiProperty({ format: 'uuid' })
  id: string;
  @ApiProperty({ format: 'uuid' })
  orderId: string;
  @ApiProperty()
  reason: string;
  @ApiProperty({ format: 'date-time' })
  requestedAt: string;
}
