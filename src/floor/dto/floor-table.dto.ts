import { ApiProperty } from '@nestjs/swagger';
import { FloorAttentionDto } from './floor-attention.dto.js';

export class FloorTableDto {
  @ApiProperty({ format: 'uuid' })
  tableId: string;
  @ApiProperty()
  tableCode: string;
  @ApiProperty({ enum: ['free', 'occupied'] })
  status: 'free' | 'occupied';
  @ApiProperty()
  needsAttention: boolean;
  @ApiProperty({ type: FloorAttentionDto })
  attention: FloorAttentionDto;
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  visitId: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  openedAt: string | null;
  @ApiProperty({ description: 'Consumo total de la visita en centavos.' })
  totalCents: number;
  @ApiProperty({ description: 'Saldo pendiente de la visita en centavos.' })
  pendingCents: number;
}
