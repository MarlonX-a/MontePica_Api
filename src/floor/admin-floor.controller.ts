import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { AuthAccessGuard } from '../auth/auth-access.guard.js';
import { RequirePermission } from '../auth/permissions.decorator.js';
import { PermissionsGuard } from '../auth/permissions.guard.js';
import { FloorDto } from './dto/floor.dto.js';
import { TableDetailDto } from './dto/table-detail.dto.js';
import { FloorService } from './floor.service.js';

@ApiTags('Salón del mesero')
@ApiBearerAuth('access-token')
@UseGuards(AuthAccessGuard, PermissionsGuard)
@Controller('admin/floor')
@ApiResponse({ status: 401, description: 'Sesión inválida.' })
@ApiResponse({ status: 403, description: 'Falta permiso tables.read.' })
export class AdminFloorController {
  constructor(private readonly service: FloorService) {}

  @Get()
  @RequirePermission('tables.read')
  @ApiOperation({
    summary:
      'Tablero de mesas activas: estado, atención y saldo; primero las que requieren atención.',
  })
  @ApiOkResponse({ type: FloorDto })
  floor() {
    return this.service.floor();
  }

  @Get('tables/:tableId')
  @RequirePermission('tables.read')
  @ApiOperation({
    summary:
      'Detalle de mesa: solicitudes, comandas y cuentas de la visita abierta.',
  })
  @ApiOkResponse({ type: TableDetailDto })
  @ApiResponse({ status: 404, description: 'Mesa no encontrada.' })
  table(@Param('tableId', ParseUUIDPipe) tableId: string) {
    return this.service.table(tableId);
  }
}
