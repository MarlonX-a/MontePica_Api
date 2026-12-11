import { ApiProperty } from '@nestjs/swagger';
import { AvailableTableDto } from './available-table.dto.js';

export class AvailableTablesDto {
  @ApiProperty({ type: [AvailableTableDto] })
  items: AvailableTableDto[];
}
