import { ApiProperty } from '@nestjs/swagger';
import { FloorAccountDto } from './floor-account.dto.js';
import { FloorOrderDto } from './floor-order.dto.js';
import { FloorParticipantDto } from './floor-participant.dto.js';

export class FloorVisitDto {
  @ApiProperty({ format: 'uuid' })
  id: string;
  @ApiProperty({ format: 'date-time' })
  openedAt: string;
  @ApiProperty({ type: [FloorParticipantDto] })
  participants: FloorParticipantDto[];
  @ApiProperty({ type: [FloorOrderDto] })
  orders: FloorOrderDto[];
  @ApiProperty({ type: [FloorAccountDto] })
  accounts: FloorAccountDto[];
}
