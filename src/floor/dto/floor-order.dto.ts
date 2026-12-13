import { ApiProperty } from '@nestjs/swagger';
import { FloorOrderItemDto } from './floor-order-item.dto.js';

export class FloorOrderDto {
  @ApiProperty({ format: 'uuid' })
  id: string;
  @ApiProperty({ format: 'uuid' })
  participantId: string;
  @ApiProperty()
  alias: string;
  @ApiProperty({
    enum: ['submitted', 'preparing', 'ready', 'delivered', 'cancelled'],
  })
  status: string;
  @ApiProperty({
    description: 'Versión vigente; se envía como expectedVersion.',
  })
  version: number;
  @ApiProperty({ format: 'date-time' })
  submittedAt: string;
  @ApiProperty({ type: String, nullable: true })
  notes: string | null;
  @ApiProperty()
  totalCents: number;
  @ApiProperty({ enum: ['USD'] })
  currency: string;
  @ApiProperty()
  createdByStaff: boolean;
  @ApiProperty({ type: [FloorOrderItemDto] })
  items: FloorOrderItemDto[];
}
