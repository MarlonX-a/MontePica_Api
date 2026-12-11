import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { AuditModule } from '../common/audit/audit.module.js';
import { IdempotencyModule } from '../common/idempotency/idempotency.module.js';
import { ClientIdentityModule } from '../common/identity/client-identity.module.js';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { ParticipantsModule } from '../participants/participants.module.js';
import { AccountBillRequestService } from './account-bill-request.service.js';
import { AccountsService } from './accounts.service.js';
import { AdminAccountsController } from './admin-accounts.controller.js';
import { ClientAccountsController } from './client-accounts.controller.js';
import { ConsumptionAccount } from './entities/consumption-account.entity.js';

@Module({
  imports: [
    AuthModule,
    ClientIdentityModule,
    IdempotencyModule,
    ParticipantsModule,
    AuditModule,
    NotificationsModule,
    TypeOrmModule.forFeature([ConsumptionAccount]),
  ],
  controllers: [AdminAccountsController, ClientAccountsController],
  providers: [AccountsService, AccountBillRequestService],
  exports: [AccountsService],
})
export class AccountsModule {}
