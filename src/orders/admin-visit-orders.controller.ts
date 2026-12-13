import {
  Body,
  Controller,
  Headers,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiHeader,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { AuthAccessGuard } from '../auth/auth-access.guard.js';
import { type AuthenticatedRequestContext } from '../auth/auth.types.js';
import { CurrentUserContext } from '../auth/current-user.decorator.js';
import { RequirePermission } from '../auth/permissions.decorator.js';
import { PermissionsGuard } from '../auth/permissions.guard.js';
import { OrderResponseDto } from './dto/order-response.dto.js';
import { StaffCreateOrderDto } from './dto/staff-create-order.dto.js';
import { OrdersService } from './orders.service.js';

@ApiTags('Pedidos administrativos')
@ApiBearerAuth('access-token')
@UseGuards(AuthAccessGuard, PermissionsGuard)
@Controller('admin/visits')
export class AdminVisitOrdersController {
  constructor(private readonly service: OrdersService) {}

  @Post(':visitId/orders')
  @RequirePermission('orders.edit')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOperation({
    summary:
      'Tomar un pedido para un cliente aprobado de la mesa; admite productos ocultos del menú (orders.edit).',
  })
  @ApiCreatedResponse({ type: OrderResponseDto })
  @ApiResponse({ status: 404, description: 'Participante fuera de la visita.' })
  @ApiResponse({
    status: 409,
    description: 'Participante no aprobado, producto inactivo o sin stock.',
  })
  create(
    @Param('visitId', ParseUUIDPipe) visitId: string,
    @Body() dto: StaffCreateOrderDto,
    @CurrentUserContext() user: AuthenticatedRequestContext,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.service.createForParticipant(visitId, dto, user, key);
  }
}
