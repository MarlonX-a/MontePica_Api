import { ApiProperty } from '@nestjs/swagger';
import { FloorAccountDto } from './floor-account.dto.js';
import { FloorCancellationRequestDto } from './floor-cancellation-request.dto.js';
import { FloorOrderDto } from './floor-order.dto.js';
import { FloorParticipantDto } from './floor-participant.dto.js';
import { FloorPendingTransferDto } from './floor-pending-transfer.dto.js';

export class FloorVisitDto {
  @ApiProperty({ format: 'uuid' })
  id: string;
  @ApiProperty({ format: 'date-time' })
  openedAt: string;
  @ApiProperty({ type: [FloorParticipantDto] })
  participants: FloorParticipantDto[];
  @ApiProperty({ type: [FloorOrderDto] })
  orders: FloorOrderDto[];
  @ApiProperty({ type: [FloorAccountDto] })
  accounts: FloorAccountDto[];
  @ApiProperty({
    type: [FloorPendingTransferDto],
    description: 'Transferencias por verificar de las cuentas de la visita.',
  })
  pendingTransfers: FloorPendingTransferDto[];
  @ApiProperty({
    type: [FloorCancellationRequestDto],
    description:
      'Solicitudes de cancelación del cliente pendientes de decisión.',
  })
  cancellationRequests: FloorCancellationRequestDto[];
}
