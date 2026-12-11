import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AuthAccessGuard } from '../auth/auth-access.guard.js';
import { RequirePermission } from '../auth/permissions.decorator.js';
import { PermissionsGuard } from '../auth/permissions.guard.js';
import { FinanceSummaryQueryDto } from './dto/finance-summary-query.dto.js';
import { FinanceSummaryDto } from './dto/finance-summary.dto.js';
import { FinanceSummaryService } from './finance-summary.service.js';

@ApiTags('Finanzas')
@ApiBearerAuth('access-token')
@UseGuards(AuthAccessGuard, PermissionsGuard)
@Controller('admin/finance')
export class AdminFinanceController {
  constructor(private readonly service: FinanceSummaryService) {}

  @Get('summary')
  @RequirePermission('finance.read')
  @ApiOperation({
    summary:
      'Ingresos, gastos y ganancia por día, semana o mes en la zona horaria operativa.',
  })
  @ApiOkResponse({ type: FinanceSummaryDto })
  summary(@Query() query: FinanceSummaryQueryDto) {
    return this.service.summary(query);
  }
}
