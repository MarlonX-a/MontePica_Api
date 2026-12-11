import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsString, Length } from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class ExpenseVoidDto {
  @ApiProperty({ minLength: 1, maxLength: 500 })
  @Transform(trim)
  @IsString({ message: 'Indica el motivo de la anulación.' })
  @Length(1, 500, {
    message: 'El motivo de la anulación debe tener entre 1 y 500 caracteres.',
  })
  reason: string;
}
