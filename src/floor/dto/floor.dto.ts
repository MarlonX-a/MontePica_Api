import { ApiProperty } from '@nestjs/swagger';
import { FloorTableDto } from './floor-table.dto.js';

export class FloorDto {
  @ApiProperty({ type: [FloorTableDto] })
  items: FloorTableDto[];
}
