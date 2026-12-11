import {
  Body,
  Controller,
  Delete,
  HttpCode,
  Put,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiNoContentResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AuthAccessGuard } from '../auth/auth-access.guard.js';
import { type AuthenticatedRequestContext } from '../auth/auth.types.js';
import { CurrentUserContext } from '../auth/current-user.decorator.js';
import { RequirePermission } from '../auth/permissions.decorator.js';
import { PermissionsGuard } from '../auth/permissions.guard.js';
import { PushNotificationStore } from '../database/push-notification.store.js';
import { PushDeviceDto } from '../delivery/dto/push-device.dto.js';

@ApiTags('Dispositivo push')
@ApiBearerAuth('access-token')
@UseGuards(AuthAccessGuard, PermissionsGuard)
@Controller('admin/push-device')
export class AdminPushDeviceController {
  constructor(private readonly store: PushNotificationStore) {}

  @Put()
  @HttpCode(204)
  @RequirePermission('tables.read')
  @ApiOperation({
    summary:
      'Registrar el token de Expo de la sesión para avisos de mesas que requieren atención.',
  })
  @ApiNoContentResponse()
  register(
    @CurrentUserContext() actor: AuthenticatedRequestContext,
    @Body() dto: PushDeviceDto,
  ) {
    return this.store.register(actor.sessionId, dto.expoPushToken);
  }

  @Delete()
  @HttpCode(204)
  @RequirePermission('tables.read')
  @ApiNoContentResponse()
  unregister(@CurrentUserContext() actor: AuthenticatedRequestContext) {
    return this.store.unregister(actor.sessionId);
  }
}
