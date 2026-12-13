import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, Repository } from 'typeorm';
import { ConsumptionAccount } from '../accounts/entities/consumption-account.entity.js';
import { CancellationRequest } from '../cancellations/entities/cancellation-request.entity.js';
import { Product } from '../catalog/entities/product.entity.js';
import { OrderItem } from '../orders/entities/order-item.entity.js';
import { OrderVersion } from '../orders/entities/order-version.entity.js';
import { Order } from '../orders/entities/order.entity.js';
import { Participant } from '../participants/entities/participant.entity.js';
import { Payment } from '../payments/entities/payment.entity.js';
import { Settlement } from '../settlements/entities/settlement.entity.js';
import { RestaurantTable } from '../tables/entities/restaurant-table.entity.js';
import { TableVisit } from '../visits/entities/table-visit.entity.js';
import {
  type AccountBalanceRow,
  type FloorCancellationRequestRow,
  type FloorOrderItemRow,
  type FloorOrderRow,
  type FloorParticipantRow,
  type FloorPendingTransferRow,
  type FloorTableRow,
  type VisitCountRow,
} from './types/floor.types.js';

// Table codes such as M2 and M10 sort the way staff read them.
const tableCodeOrder = new Intl.Collator('es', { numeric: true });

const pendingOf = (account: AccountBalanceRow) =>
  Math.max(0, account.totalCents - account.resolvedCents);

/** Read model of the dining room for the waiter: table state, attention and what each table owes. */
@Injectable()
export class FloorService {
  constructor(
    @InjectRepository(RestaurantTable)
    private readonly tables: Repository<RestaurantTable>,
  ) {}

  async floor() {
    const m = this.tables.manager;
    const tables = await this.findTables(m);
    const visitIds = tables.flatMap((t) => (t.visitId ? [t.visitId] : []));
    const [joinRequests, receivedOrders, accounts] = visitIds.length
      ? await Promise.all([
          this.countPendingParticipants(m, visitIds),
          this.countReceivedOrders(m, visitIds),
          this.accountBalances(m, visitIds),
        ])
      : [[], [], []];
    const countFor = (rows: VisitCountRow[], visitId: string | null) =>
      rows.find((row) => row.visitId === visitId)?.count ?? 0;
    const items = tables.map((table) => {
      const visitAccounts = accounts.filter((a) => a.visitId === table.visitId);
      const attention = {
        pendingParticipants: countFor(joinRequests, table.visitId),
        pendingOrders: countFor(receivedOrders, table.visitId),
        billRequested: visitAccounts.some(
          (a) => a.status === 'open' && !!a.billRequestedAt && pendingOf(a) > 0,
        ),
      };
      return {
        tableId: table.tableId,
        tableCode: table.tableCode,
        status: table.visitId ? ('occupied' as const) : ('free' as const),
        needsAttention:
          attention.pendingParticipants > 0 ||
          attention.pendingOrders > 0 ||
          attention.billRequested,
        attention,
        visitId: table.visitId,
        openedAt: table.openedAt,
        totalCents: visitAccounts.reduce((sum, a) => sum + a.totalCents, 0),
        pendingCents: visitAccounts.reduce((sum, a) => sum + pendingOf(a), 0),
      };
    });
    items.sort(
      (a, b) =>
        Number(b.needsAttention) - Number(a.needsAttention) ||
        tableCodeOrder.compare(a.tableCode, b.tableCode),
    );
    return { items };
  }

  async table(tableId: string) {
    const m = this.tables.manager;
    const [table] = await this.findTables(m, tableId);
    if (!table) throw new NotFoundException('Mesa no encontrada.');
    const base = {
      tableId: table.tableId,
      tableCode: table.tableCode,
    };
    if (!table.visitId) return { ...base, status: 'free', visit: null };
    const visitId = table.visitId;
    const [participants, orders, accounts, transfers, cancellations] =
      await Promise.all([
        this.findParticipants(m, visitId),
        this.findOrders(m, visitId),
        this.accountBalances(m, [visitId]),
        this.findPendingTransfers(m, visitId),
        this.findCancellationRequests(m, visitId),
      ]);
    const items = orders.length
      ? await this.findOrderItems(
          m,
          orders.map((order) => order.versionId),
        )
      : [];
    return {
      ...base,
      status: 'occupied',
      visit: {
        id: visitId,
        openedAt: table.openedAt,
        participants,
        orders: orders.map(({ versionId, ...order }) => ({
          ...order,
          items: items
            .filter((item) => item.versionId === versionId)
            .map(({ versionId: _version, ...item }) => item),
        })),
        accounts: accounts.map((account) => ({
          id: account.id,
          participantId: account.participantId,
          alias: account.alias,
          totalCents: account.totalCents,
          paidCents: account.paidCents,
          pendingCents: pendingOf(account),
          billRequestedAt: account.billRequestedAt,
          status: account.status,
        })),
        pendingTransfers: transfers,
        cancellationRequests: cancellations,
      },
    };
  }

  private findTables(
    m: EntityManager,
    tableId?: string,
  ): Promise<FloorTableRow[]> {
    return m
      .getRepository(RestaurantTable)
      .createQueryBuilder('t')
      .select([
        't.id_mesa AS "tableId"',
        't.codigo AS "tableCode"',
        'v.id_visita AS "visitId"',
        'v.abierta_en AS "openedAt"',
      ])
      .leftJoin(TableVisit, 'v', "v.id_mesa=t.id_mesa AND v.estado='open'")
      .where(tableId ? 't.id_mesa=:tableId' : 't.activa')
      .setParameters({ tableId })
      .getRawMany<FloorTableRow>();
  }

  private countPendingParticipants(
    m: EntityManager,
    visitIds: string[],
  ): Promise<VisitCountRow[]> {
    return m
      .getRepository(Participant)
      .createQueryBuilder('p')
      .select(['p.id_visita AS "visitId"', 'count(*)::int AS count'])
      .where("p.id_visita=ANY(:visitIds::uuid[]) AND p.estado='pending'")
      .groupBy('p.id_visita')
      .setParameters({ visitIds })
      .getRawMany<VisitCountRow>();
  }

  private countReceivedOrders(
    m: EntityManager,
    visitIds: string[],
  ): Promise<VisitCountRow[]> {
    return (
      m
        .getRepository(Order)
        .createQueryBuilder('o')
        .select(['o.id_visita AS "visitId"', 'count(*)::int AS count'])
        // Orders the waiter took himself are born confirmed and need no attention.
        .where(
          "o.id_visita=ANY(:visitIds::uuid[]) AND o.estado='submitted' AND NOT o.creado_por_personal",
        )
        .groupBy('o.id_visita')
        .setParameters({ visitIds })
        .getRawMany<VisitCountRow>()
    );
  }

  /** Same balance rules as AccountsService: active consumption minus settled settlement lines. */
  private accountBalances(
    m: EntityManager,
    visitIds: string[],
  ): Promise<AccountBalanceRow[]> {
    return m
      .getRepository(ConsumptionAccount)
      .createQueryBuilder('c')
      .select([
        'c.id_cuenta AS id',
        'p.id_visita AS "visitId"',
        'p.id_participante AS "participantId"',
        'p.alias AS alias',
        'c.estado AS status',
        'c.cuenta_solicitada_en AS "billRequestedAt"',
        '(SELECT COALESCE(sum(a.cantidad::bigint*d.precio_unitario_ctvs),0) FROM asignacion_consumo a JOIN detalle_pedido d ON d.id_detalle=a.id_detalle WHERE a.id_cuenta=c.id_cuenta AND a.estado=\'active\')::float8 AS "totalCents"',
        "(SELECT COALESCE(sum(dl.importe_ctvs) FILTER (WHERE l.resolucion IN ('cash','transfer')),0) FROM detalle_liquidacion dl JOIN liquidacion l ON l.id_liquidacion=dl.id_liquidacion WHERE l.id_cuenta=c.id_cuenta AND l.estado='settled' AND dl.vigente)::float8 AS \"paidCents\"",
        '(SELECT COALESCE(sum(dl.importe_ctvs),0) FROM detalle_liquidacion dl JOIN liquidacion l ON l.id_liquidacion=dl.id_liquidacion WHERE l.id_cuenta=c.id_cuenta AND l.estado=\'settled\' AND dl.vigente)::float8 AS "resolvedCents"',
      ])
      .innerJoin(Participant, 'p', 'p.id_participante=c.id_participante')
      .where('p.id_visita=ANY(:visitIds::uuid[])')
      .orderBy('p.solicitada_en', 'ASC')
      .addOrderBy('c.id_cuenta', 'ASC')
      .setParameters({ visitIds })
      .getRawMany<AccountBalanceRow>();
  }

  private findParticipants(
    m: EntityManager,
    visitId: string,
  ): Promise<FloorParticipantRow[]> {
    return m
      .getRepository(Participant)
      .createQueryBuilder('p')
      .select([
        'p.id_participante AS id',
        'p.alias AS alias',
        'p.estado AS status',
        "CASE WHEN p.qr_version_aprobada IS NULL THEN 'manual' ELSE 'qr' END AS \"accessMethod\"",
        'p.solicitada_en AS "requestedAt"',
      ])
      .where(
        "p.id_visita=:visitId AND p.estado IN ('pending','approved','finished')",
      )
      .orderBy('p.solicitada_en', 'ASC')
      .addOrderBy('p.id_participante', 'ASC')
      .setParameters({ visitId })
      .getRawMany<FloorParticipantRow>();
  }

  private findOrders(
    m: EntityManager,
    visitId: string,
  ): Promise<FloorOrderRow[]> {
    return m
      .getRepository(Order)
      .createQueryBuilder('o')
      .select([
        'o.id_pedido AS id',
        'v.id_version AS "versionId"',
        'p.id_participante AS "participantId"',
        'p.alias AS alias',
        'o.estado AS status',
        'v.numero AS version',
        'o.enviado_en AS "submittedAt"',
        'v.observaciones AS notes',
        'v.total_productos_ctvs::float8 AS "totalCents"',
        "'USD' AS currency",
        'o.creado_por_personal AS "createdByStaff"',
      ])
      .innerJoin(
        OrderVersion,
        'v',
        "v.id_pedido=o.id_pedido AND v.estado='current'",
      )
      .innerJoin(ConsumptionAccount, 'c', 'c.id_cuenta=o.id_cuenta')
      .innerJoin(Participant, 'p', 'p.id_participante=c.id_participante')
      .where('o.id_visita=:visitId')
      .orderBy('o.enviado_en', 'ASC')
      .addOrderBy('o.id_pedido', 'ASC')
      .setParameters({ visitId })
      .getRawMany<FloorOrderRow>();
  }

  private findPendingTransfers(
    m: EntityManager,
    visitId: string,
  ): Promise<FloorPendingTransferRow[]> {
    return m
      .getRepository(Payment)
      .createQueryBuilder('pg')
      .select([
        'pg.id_pago AS "paymentId"',
        'l.id_cuenta AS "accountId"',
        'pg.importe_ctvs::float8 AS "amountCents"',
        'pg.creado_en AS "submittedAt"',
      ])
      .innerJoin(Settlement, 'l', 'l.id_liquidacion=pg.id_liquidacion')
      .innerJoin(ConsumptionAccount, 'c', 'c.id_cuenta=l.id_cuenta')
      .innerJoin(Participant, 'p', 'p.id_participante=c.id_participante')
      .where(
        "p.id_visita=:visitId AND pg.metodo='transfer' AND pg.estado='pendingVerification'",
      )
      .orderBy('pg.creado_en', 'ASC')
      .addOrderBy('pg.id_pago', 'ASC')
      .setParameters({ visitId })
      .getRawMany<FloorPendingTransferRow>();
  }

  private findCancellationRequests(
    m: EntityManager,
    visitId: string,
  ): Promise<FloorCancellationRequestRow[]> {
    return m
      .getRepository(CancellationRequest)
      .createQueryBuilder('s')
      .select([
        's.id_solicitud AS id',
        's.id_pedido AS "orderId"',
        's.motivo AS reason',
        's.creada_en AS "requestedAt"',
      ])
      .innerJoin(Order, 'o', 'o.id_pedido=s.id_pedido')
      .where(
        "o.id_visita=:visitId AND s.estado='pending' AND s.solicitada_cliente",
      )
      .orderBy('s.creada_en', 'ASC')
      .addOrderBy('s.id_solicitud', 'ASC')
      .setParameters({ visitId })
      .getRawMany<FloorCancellationRequestRow>();
  }

  private findOrderItems(
    m: EntityManager,
    versionIds: string[],
  ): Promise<FloorOrderItemRow[]> {
    return m
      .getRepository(OrderItem)
      .createQueryBuilder('d')
      .select([
        'd.id_detalle AS id',
        'd.id_version AS "versionId"',
        'd.id_producto AS "productId"',
        'pr.nombre AS "productName"',
        'd.cantidad AS quantity',
        'd.precio_unitario_ctvs AS "unitPriceCents"',
        '(d.cantidad::bigint*d.precio_unitario_ctvs)::float8 AS "subtotalCents"',
        'd.observaciones AS notes',
      ])
      .innerJoin(Product, 'pr', 'pr.id_producto=d.id_producto')
      .where('d.id_version=ANY(:versionIds::uuid[])')
      .orderBy('pr.nombre', 'ASC')
      .addOrderBy('d.id_detalle', 'ASC')
      .setParameters({ versionIds })
      .getRawMany<FloorOrderItemRow>();
  }
}
