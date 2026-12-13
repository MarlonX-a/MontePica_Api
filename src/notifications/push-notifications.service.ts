import { Injectable } from '@nestjs/common';
import { type EntityManager } from 'typeorm';
import { ConsumptionAccount } from '../accounts/entities/consumption-account.entity.js';
import { PushNotificationStore } from '../database/push-notification.store.js';
import { Order } from '../orders/entities/order.entity.js';
import { Participant } from '../participants/entities/participant.entity.js';
import { RestaurantTable } from '../tables/entities/restaurant-table.entity.js';
import { TableVisit } from '../visits/entities/table-visit.entity.js';

export type OrderNoticeStatus =
  'preparing' | 'ready' | 'dispatched' | 'delivered' | 'cancelled';

export type AttentionReason = 'joinRequest' | 'newOrder' | 'billRequested';

const ORDERS_CHANNEL = 'orders';
const TABLES_CHANNEL = 'tables';

const orderCopy: Record<OrderNoticeStatus, { title: string; body: string }> = {
  preparing: {
    title: 'Tu pedido ya se está preparando',
    body: 'Te avisaremos cuando esté listo.',
  },
  ready: {
    title: 'Tu pedido está listo',
    body: 'Consulta el detalle en Mis pedidos.',
  },
  dispatched: {
    title: 'Tu pedido va en camino',
    body: 'Consulta el detalle en Mis pedidos.',
  },
  delivered: { title: 'Tu pedido fue entregado', body: '¡Buen provecho!' },
  cancelled: {
    title: 'Tu pedido fue cancelado',
    body: 'Consulta el detalle en Mis pedidos.',
  },
};

const attentionCopy: Record<AttentionReason, (alias: string) => string> = {
  joinRequest: (alias) => `${alias} pide unirse a la mesa.`,
  newOrder: (alias) => `${alias} envió un pedido nuevo.`,
  billRequested: (alias) => `${alias} pidió la cuenta.`,
};

/** Turns business facts into push notices, enqueued in the caller's transaction. */
@Injectable()
export class PushNotificationsService {
  constructor(private readonly store: PushNotificationStore) {}

  async orderStatusChanged(
    m: EntityManager,
    orderId: string,
    status: OrderNoticeStatus,
  ): Promise<void> {
    const [owner] = await m
      .getRepository(Order)
      .createQueryBuilder('o')
      .select('c.id_cliente AS "clientId"')
      .innerJoin(ConsumptionAccount, 'c', 'c.id_cuenta=o.id_cuenta')
      .where('o.id_pedido=:orderId')
      .setParameters({ orderId })
      .getRawMany<{ clientId: string }>();
    if (!owner) return;
    await this.store.enqueue(m, {
      key: `order:${orderId}:${status}`,
      audience: 'client',
      clientId: owner.clientId,
      channelId: ORDERS_CHANNEL,
      ...orderCopy[status],
      data: { kind: 'orderStatus', orderId, status },
    });
  }

  /** Tells the waiters a table needs them; referenceId makes each fact notify only once. */
  async tableNeedsAttention(
    m: EntityManager,
    input: ({ participantId: string } | { accountId: string }) & {
      reason: AttentionReason;
      referenceId: string;
    },
  ): Promise<void> {
    const participantId = 'participantId' in input ? input.participantId : null;
    const accountId = 'accountId' in input ? input.accountId : null;
    const [table] = await m
      .getRepository(Participant)
      .createQueryBuilder('p')
      .select([
        'p.alias AS alias',
        'v.id_visita AS "visitId"',
        't.id_mesa AS "tableId"',
        't.codigo AS "tableCode"',
      ])
      .innerJoin(TableVisit, 'v', 'v.id_visita=p.id_visita')
      .innerJoin(RestaurantTable, 't', 't.id_mesa=v.id_mesa')
      .leftJoin(ConsumptionAccount, 'c', 'c.id_participante=p.id_participante')
      .where(
        '(:participantId::uuid IS NULL OR p.id_participante=:participantId) AND (:accountId::uuid IS NULL OR c.id_cuenta=:accountId)',
      )
      .setParameters({ participantId, accountId })
      .getRawMany<{
        alias: string;
        visitId: string;
        tableId: string;
        tableCode: string;
      }>();
    if (!table) return;
    await this.store.enqueue(m, {
      key: `attention:${input.reason}:${input.referenceId}`,
      audience: 'staff',
      clientId: null,
      channelId: TABLES_CHANNEL,
      title: `Mesa ${table.tableCode} requiere atención`,
      body: attentionCopy[input.reason](table.alias),
      data: {
        kind: 'tableAttention',
        tableId: table.tableId,
        visitId: table.visitId,
        reason: input.reason,
      },
    });
  }
}
