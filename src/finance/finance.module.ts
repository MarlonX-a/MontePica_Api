import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { AuditModule } from '../common/audit/audit.module.js';
import { IdempotencyModule } from '../common/idempotency/idempotency.module.js';
import { IdentityModule } from '../common/identity/identity.module.js';
import { AdminExpensesController } from './admin-expenses.controller.js';
import { AdminFinanceController } from './admin-finance.controller.js';
import { Expense } from './entities/expense.entity.js';
import { ExpensesService } from './expenses.service.js';
import { FinanceSummaryService } from './finance-summary.service.js';

@Module({
  imports: [
    AuthModule,
    IdempotencyModule,
    AuditModule,
    IdentityModule,
    TypeOrmModule.forFeature([Expense]),
  ],
  controllers: [AdminExpensesController, AdminFinanceController],
  providers: [ExpensesService, FinanceSummaryService],
})
export class FinanceModule {}
