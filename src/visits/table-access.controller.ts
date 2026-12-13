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
import { ClientTableDto } from './dto/client-table.dto.js';
import { ClientTablesDto } from './dto/client-tables.dto.js';
import { ResolveTableQrDto } from './dto/resolve-table-qr.dto.js';
import { TableAccessService } from './table-access.service.js';

@ApiTags('Acceso a mesas')
@ApiBearerAuth('client-token')
@UseGuards(ClientAccessGuard)
@Controller('table-access')
export class TableAccessController {
  constructor(private readonly service: TableAccessService) {}

  @Get('tables')
  @ApiOperation({
    summary: 'Listar mesas para elegir una sin escanear el QR.',
    description:
      'Devuelve las mesas activas ordenadas por código, libres u ocupadas. Sin jornada abierta en la fecha operativa actual devuelve una lista vacía. No expone visitas ni datos del QR.',
  })
  @ApiOkResponse({ type: ClientTablesDto })
  @ApiResponse({ status: 401, description: 'Sesión no válida.' })
  @ApiResponse({
    status: 403,
    description: 'El usuario autenticado no es cliente.',
  })
  listTables() {
    return this.service.listTables();
  }

  @Post('resolve')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Identificar la mesa de un QR como cliente registrado o invitado.',
  })
  @ApiOkResponse({ type: ClientTableDto })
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
    description: 'QR desconocido o reemplazado por uno nuevo.',
  })
  @ApiResponse({
    status: 409,
    description: 'Mesa inactiva o sin jornada abierta en la fecha actual.',
  })
  resolve(@Body() dto: ResolveTableQrDto) {
    return this.service.resolveQr(dto.qrToken);
  }
}
