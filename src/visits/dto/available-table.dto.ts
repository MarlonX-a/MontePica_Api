import { ApiProperty } from '@nestjs/swagger';

export class AvailableTableDto {
  @ApiProperty({ format: 'uuid' })
  visitId: string;
  @ApiProperty({ format: 'uuid' })
  tableId: string;
  @ApiProperty()
  tableCode: string;
  @ApiProperty({
    type: String,
    nullable: true,
    description: 'Las mesas aún no tienen nombre; se identifican por código.',
  })
  tableName: string | null;
}
