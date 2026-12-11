import { ApiProperty } from '@nestjs/swagger';

export class FloorAccountDto {
  @ApiProperty({ format: 'uuid' })
  id: string;
  @ApiProperty({ format: 'uuid' })
  participantId: string;
  @ApiProperty()
  alias: string;
  @ApiProperty()
  totalCents: number;
  @ApiProperty()
  paidCents: number;
  @ApiProperty()
  pendingCents: number;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  billRequestedAt: string | null;
  @ApiProperty({ enum: ['open', 'closed'] })
  status: string;
}
