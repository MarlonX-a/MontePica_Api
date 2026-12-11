import { ApiProperty } from '@nestjs/swagger';
import { ClientTableDto } from './client-table.dto.js';

export class ClientTablesDto {
  @ApiProperty({ type: [ClientTableDto] })
  items: ClientTableDto[];
}
