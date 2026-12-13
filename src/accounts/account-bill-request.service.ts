import { ConflictException, Injectable } from '@nestjs/common';
import { type EntityManager } from 'typeorm';
import { AuditService } from '../common/audit/audit.service.js';
import { type TableActor } from '../common/audit/table-audit.js';
import { ParticipationIdempotencyService } from '../common/idempotency/participation-idempotency.service.js';
import { type ClientIdentity } from '../common/identity/client-access.guard.js';
import { PushNotificationsService } from '../notifications/push-notifications.service.js';
import { ParticipantsService } from '../participants/participants.service.js';
import { AccountsService } from './accounts.service.js';
import { ConsumptionAccount } from './entities/consumption-account.entity.js';

interface LockedAccount {
  status: string;
  modality: string;
  billRequestedAt: Date | null;
}

/** "Pedir la cuenta": marks an open table account so the waiter knows the client wants to pay. */
@Injectable()
export class AccountBillRequestService {
  constructor(
    private readonly idempotency: ParticipationIdempotencyService,
    private readonly participants: ParticipantsService,
    private readonly accounts: AccountsService,
    private readonly auditLog: AuditService,
    private readonly notifications: PushNotificationsService,
  ) {}

  request(id: string, client: ClientIdentity, key?: string) {
    const actor: TableActor = client.guestSessionId
      ? { guestSessionId: client.guestSessionId }
      : { userId: client.userId };
    return this.idempotency.run(
      actor,
      `accounts/${id.toLowerCase()}/bill-request`,
      key,
      {},
      200,
      'cuenta_consumo',
      {
        authorize: async (m) => {
          await this.participants.authenticate(m, client);
          await this.accounts.account(id, client.clientId, m);
        },
        action: async (m) => {
          const [locked] = await this.lockAccount(m, id);
          if (locked?.modality !== 'local' || locked.status !== 'open')
            throw new ConflictException(
              'La cuenta ya no admite pedir el cobro.',
            );
          const account = await this.accounts.account(id, client.clientId, m);
          if (account.pendingCents! <= 0)
            throw new ConflictException('La cuenta no tiene saldo pendiente.');
          // Asking again keeps the first request time: the waiter is already notified.
          if (!locked.billRequestedAt) {
            await this.markRequested(m, id);
            await this.auditLog.append(
              m,
              actor,
              'cuenta_consumo',
              id,
              'account.bill_requested',
              {
                visitId: account.visitId,
                totalCents: account.totalCents,
                pendingCents: account.pendingCents,
              },
            );
            await this.notifications.tableNeedsAttention(m, {
              accountId: id,
              reason: 'billRequested',
              referenceId: id,
            });
          }
          return {
            resourceId: id,
            response: await this.accounts.account(id, client.clientId, m),
          };
        },
      },
    );
  }

  private lockAccount(
    manager: EntityManager,
    id: string,
  ): Promise<LockedAccount[]> {
    return manager
      .getRepository(ConsumptionAccount)
      .createQueryBuilder('c')
      .select([
        'c.estado AS status',
        'c.modalidad AS modality',
        'c.cuenta_solicitada_en AS "billRequestedAt"',
      ])
      .where('c.id_cuenta=:id')
      .setLock('pessimistic_write')
      .setParameters({ id })
      .getRawMany<LockedAccount>();
  }

  private async markRequested(manager: EntityManager, id: string) {
    await manager
      .getRepository(ConsumptionAccount)
      .createQueryBuilder()
      .update(ConsumptionAccount)
      .set({ cuenta_solicitada_en: () => 'clock_timestamp()' })
      .where('id_cuenta=:id')
      .setParameters({ id })
      .execute();
  }
}
