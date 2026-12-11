import { ApiProperty } from '@nestjs/swagger';

export class FloorPendingTransferDto {
  @ApiProperty({ format: 'uuid' })
  paymentId: string;
  @ApiProperty({ format: 'uuid' })
  accountId: string;
  @ApiProperty()
  amountCents: number;
  @ApiProperty({ format: 'date-time' })
  submittedAt: string;
}
