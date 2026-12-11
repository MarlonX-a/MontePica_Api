import { ApiProperty } from '@nestjs/swagger';
import { ParticipantDto } from './participant.dto.js';

export class JoinedTableDto extends ParticipantDto {
  @ApiProperty({ format: 'uuid' })
  tableId: string;
  @ApiProperty()
  tableCode: string;
}
