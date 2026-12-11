import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { ClientAccessGuard } from '../common/identity/client-access.guard.js';
import { AvailableTablesDto } from './dto/available-tables.dto.js';
import { ResolveTableQrDto } from './dto/resolve-table-qr.dto.js';
import { ResolvedTableQrDto } from './dto/resolved-table-qr.dto.js';
import { TableAccessService } from './table-access.service.js';

@ApiTags('Acceso a mesas')
@ApiBearerAuth('client-token')
@UseGuards(ClientAccessGuard)
@Controller('table-access')
export class TableAccessController {
  constructor(private readonly service: TableAccessService) {}

  @Get('tables')
  @ApiOperation({
    summary: 'Listar mesas con visita abierta para solicitar ingreso sin QR.',
    description:
      'Devuelve mesas activas con visita abierta en la jornada operativa actual, ordenadas por código. Sin jornada abierta devuelve una lista vacía.',
  })
  @ApiOkResponse({ type: AvailableTablesDto })
  @ApiResponse({ status: 401, description: 'Sesión no válida.' })
  @ApiResponse({
    status: 403,
    description: 'El usuario autenticado no es cliente.',
  })
  listTables() {
    return this.service.listAvailableTables();
  }

  @Post('resolve')
  @HttpCode(200)
  @ApiOperation({ summary: 'Resolver QR como cliente registrado o invitado.' })
  @ApiOkResponse({ type: ResolvedTableQrDto })
  @ApiResponse({
    status: 400,
    description: 'Token QR inválido o campos desconocidos.',
  })
  @ApiResponse({ status: 401, description: 'Sesión no válida.' })
  @ApiResponse({
    status: 403,
    description: 'El usuario autenticado no es cliente.',
  })
  @ApiResponse({
    status: 404,
    description: 'QR desconocido, renovado o de una visita anterior.',
  })
  @ApiResponse({
    status: 409,
    description: 'Mesa inactiva o jornada fuera de condiciones operativas.',
  })
  resolve(@Body() dto: ResolveTableQrDto) {
    return this.service.resolveQr(dto.qrToken);
  }
}
