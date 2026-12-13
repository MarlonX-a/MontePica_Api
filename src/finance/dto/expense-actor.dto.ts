import { ApiProperty } from '@nestjs/swagger';

export class ExpenseActorDto {
  @ApiProperty({ format: 'uuid' })
  id: string;
  @ApiProperty({ type: String, nullable: true })
  name: string | null;
}
