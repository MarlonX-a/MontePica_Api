import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiTags,
} from '@nestjs/swagger';
import { AuthAccessGuard } from '../auth/auth-access.guard.js';
import { type AuthenticatedRequestContext } from '../auth/auth.types.js';
import { CurrentUserContext } from '../auth/current-user.decorator.js';
import { RequirePermission } from '../auth/permissions.decorator.js';
import { PermissionsGuard } from '../auth/permissions.guard.js';
import { ExpenseCreateDto } from './dto/expense-create.dto.js';
import { ExpenseListDto } from './dto/expense-list.dto.js';
import { ExpensePageDto } from './dto/expense-page.dto.js';
import { ExpenseResponseDto } from './dto/expense-response.dto.js';
import { ExpenseVoidDto } from './dto/expense-void.dto.js';
import { ExpensesService } from './expenses.service.js';

@ApiTags('Finanzas')
@ApiBearerAuth('access-token')
@UseGuards(AuthAccessGuard, PermissionsGuard)
@Controller('admin/expenses')
export class AdminExpensesController {
  constructor(private readonly service: ExpensesService) {}

  @Get()
  @RequirePermission('finance.read')
  @ApiOkResponse({ type: ExpensePageDto })
  list(@Query() query: ExpenseListDto) {
    return this.service.list(query);
  }

  @Post()
  @RequirePermission('finance.manage')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiCreatedResponse({ type: ExpenseResponseDto })
  create(
    @Body() dto: ExpenseCreateDto,
    @CurrentUserContext() actor: AuthenticatedRequestContext,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.service.create(dto, actor, key);
  }

  @Post(':id/void')
  @HttpCode(200)
  @RequirePermission('finance.manage')
  @ApiHeader({ name: 'Idempotency-Key', required: true })
  @ApiOkResponse({ type: ExpenseResponseDto })
  void(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ExpenseVoidDto,
    @CurrentUserContext() actor: AuthenticatedRequestContext,
    @Headers('idempotency-key') key?: string,
  ) {
    return this.service.void(id, dto, actor, key);
  }
}
