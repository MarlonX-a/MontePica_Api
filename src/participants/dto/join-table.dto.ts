import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, IsUUID, Length } from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

/** Exactly one of tableId or qrToken identifies the table; the service enforces it. */
export class JoinTableDto {
  @ApiProperty({ minLength: 1, maxLength: 80 })
  @Transform(trim)
  @IsString()
  @Length(1, 80)
  alias: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Mesa elegida de la lista, sin QR. La solicitud queda marcada como manual y el personal confirma la presencia.',
  })
  @IsOptional()
  @IsUUID()
  tableId?: string;

  @ApiPropertyOptional({
    description: 'Token del QR permanente escaneado en la mesa.',
    minLength: 1,
    maxLength: 128,
  })
  @IsOptional()
  @IsString()
  @Length(1, 128)
  qrToken?: string;
}
