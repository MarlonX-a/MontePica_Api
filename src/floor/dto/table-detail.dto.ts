import { ApiProperty } from '@nestjs/swagger';
import { FloorVisitDto } from './floor-visit.dto.js';

export class TableDetailDto {
  @ApiProperty({ format: 'uuid' })
  tableId: string;
  @ApiProperty()
  tableCode: string;
  @ApiProperty({ enum: ['free', 'occupied'] })
  status: 'free' | 'occupied';
  @ApiProperty({ type: FloorVisitDto, nullable: true })
  visit: FloorVisitDto | null;
}
