import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, Repository } from 'typeorm';
import { Product } from '../catalog/entities/product.entity.js';
import { OperatingDay } from '../operations/entities/operating-day.entity.js';
import { OrderItem } from '../orders/entities/order-item.entity.js';
import { OrderVersion } from '../orders/entities/order-version.entity.js';
import { Order } from '../orders/entities/order.entity.js';
import { Payment } from '../payments/entities/payment.entity.js';
import { Refund } from '../refunds/entities/refund.entity.js';
import { readBusinessClock } from './business-clock.js';
import { type FinanceSummaryQueryDto } from './dto/finance-summary-query.dto.js';
import { type FinanceSummaryDto } from './dto/finance-summary.dto.js';
import { Expense } from './entities/expense.entity.js';
import {
  assertDateRange,
  buildSeries,
  MAX_SUMMARY_DAYS,
} from './finance-periods.js';
import {
  type DailyAmountRow,
  type DailyExpenseRow,
  type DailyPaymentRow,
  type ExpenseCategory,
  type TopProductRow,
} from './types/finance.types.js';

const TOP_PRODUCTS_LIMIT = 5;

interface Range {
  from: string;
  to: string;
  zone: string;
}

// Money columns are bigint; sums come back as text and stay exact up to MAX_SAFE_INTEGER.
const cents = (value: string | number | null | undefined) => Number(value ?? 0);

// Converts business dates [from, to] into the matching timestamptz interval of the operations zone.
const withinLocalRange = (column: string) =>
  `${column} >= timezone(:zone, CAST(:from AS date)::timestamp) AND ${column} < timezone(:zone, (CAST(:to AS date) + 1)::timestamp)`;

@Injectable()
export class FinanceSummaryService {
  constructor(
    @InjectRepository(Expense) private readonly expenses: Repository<Expense>,
  ) {}

  async summary(q: FinanceSummaryQueryDto): Promise<FinanceSummaryDto> {
    assertDateRange(q.from, q.to, MAX_SUMMARY_DAYS);
    // One snapshot keeps income, expenses and orders consistent with each other.
    return this.expenses.manager.transaction('REPEATABLE READ', async (m) => {
      const { timeZone } = await readBusinessClock(m);
      const range: Range = { from: q.from, to: q.to, zone: timeZone };
      const payments = await this.dailyPayments(m, range);
      const refunds = await this.dailyRefunds(m, range);
      const expenses = await this.dailyExpenses(m, range);
      const ordersCount = await this.deliveredOrders(m, range);
      const topProducts = await this.topProducts(m, range);

      const sumBy = <T extends DailyAmountRow>(
        rows: T[],
        include: (row: T) => boolean = () => true,
      ) =>
        rows.filter(include).reduce((sum, row) => sum + cents(row.amount), 0);
      const cashIncomeCents = sumBy(payments, (row) => row.method === 'cash');
      const transferIncomeCents = sumBy(
        payments,
        (row) => row.method === 'transfer',
      );
      const refundsCents = sumBy(refunds);
      const expensesCents = sumBy(expenses);
      const incomeCents = cashIncomeCents + transferIncomeCents - refundsCents;

      return {
        from: q.from,
        to: q.to,
        groupBy: q.groupBy,
        currency: 'USD' as const,
        totals: {
          incomeCents,
          cashIncomeCents,
          transferIncomeCents,
          refundsCents,
          expensesCents,
          netCents: incomeCents - expensesCents,
          ordersCount,
        },
        series: buildSeries(q.from, q.to, q.groupBy, [
          ...payments.map((row) => ({
            date: row.date,
            incomeCents: cents(row.amount),
            expensesCents: 0,
          })),
          ...refunds.map((row) => ({
            date: row.date,
            incomeCents: -cents(row.amount),
            expensesCents: 0,
          })),
          ...expenses.map((row) => ({
            date: row.date,
            incomeCents: 0,
            expensesCents: cents(row.amount),
          })),
        ]),
        expensesByCategory: this.byCategory(expenses),
        topProducts: topProducts.map((row) => ({
          productId: row.productId,
          name: row.name,
          quantity: cents(row.quantity),
          revenueCents: cents(row.revenue),
        })),
      };
    });
  }

  /** Confirmed payments dated by confirmation (transfers) or registration (cash). */
  private dailyPayments(
    m: EntityManager,
    range: Range,
  ): Promise<DailyPaymentRow[]> {
    const paidAt = 'COALESCE(p.verificado_en, p.creado_en)';
    return m
      .getRepository(Payment)
      .createQueryBuilder('p')
      .select([
        `to_char(timezone(:zone, ${paidAt}),'YYYY-MM-DD') AS "date"`,
        'p.metodo AS method',
        'sum(p.importe_ctvs)::text AS amount',
      ])
      .where(`p.estado='confirmed'`)
      .andWhere(withinLocalRange(paidAt))
      .groupBy('1')
      .addGroupBy('2')
      .setParameters(range)
      .getRawMany<DailyPaymentRow>();
  }

  /** Executed refunds (cash or transfer), dated by execution. */
  private dailyRefunds(
    m: EntityManager,
    range: Range,
  ): Promise<DailyAmountRow[]> {
    return m
      .getRepository(Refund)
      .createQueryBuilder('r')
      .select([
        `to_char(timezone(:zone, r.ejecutada_en),'YYYY-MM-DD') AS "date"`,
        'sum(r.importe_ctvs)::text AS amount',
      ])
      .where(`r.estado='completed'`)
      .andWhere(withinLocalRange('r.ejecutada_en'))
      .groupBy('1')
      .setParameters(range)
      .getRawMany<DailyAmountRow>();
  }

  private dailyExpenses(
    m: EntityManager,
    range: Range,
  ): Promise<DailyExpenseRow[]> {
    return m
      .getRepository(Expense)
      .createQueryBuilder('g')
      .select([
        `to_char(g.fecha,'YYYY-MM-DD') AS "date"`,
        'g.categoria AS category',
        'sum(g.monto_ctvs)::text AS amount',
      ])
      .where('g.anulado_en IS NULL')
      .andWhere('g.fecha BETWEEN CAST(:from AS date) AND CAST(:to AS date)')
      .groupBy('1')
      .addGroupBy('2')
      .setParameters(range)
      .getRawMany<DailyExpenseRow>();
  }

  private async deliveredOrders(m: EntityManager, range: Range) {
    const row = await this.deliveredOrdersQuery(m, range)
      .select('count(*)::int AS count')
      .getRawOne<{ count: number }>();
    return row?.count ?? 0;
  }

  private topProducts(
    m: EntityManager,
    range: Range,
  ): Promise<TopProductRow[]> {
    const revenue = 'sum(d.cantidad::bigint * d.precio_unitario_ctvs)';
    return this.deliveredOrdersQuery(m, range)
      .innerJoin(
        OrderVersion,
        'v',
        `v.id_pedido=o.id_pedido AND v.estado='current'`,
      )
      .innerJoin(OrderItem, 'd', 'd.id_version=v.id_version')
      .innerJoin(Product, 'pr', 'pr.id_producto=d.id_producto')
      .select([
        'd.id_producto AS "productId"',
        'pr.nombre AS name',
        'sum(d.cantidad)::text AS quantity',
        `${revenue}::text AS revenue`,
      ])
      .groupBy('d.id_producto')
      .addGroupBy('pr.nombre')
      .orderBy(revenue, 'DESC')
      .addOrderBy('sum(d.cantidad)', 'DESC')
      .addOrderBy('pr.nombre', 'ASC')
      .limit(TOP_PRODUCTS_LIMIT)
      .getRawMany<TopProductRow>();
  }

  /** Delivered orders belong to the business date of their operating day. */
  private deliveredOrdersQuery(m: EntityManager, range: Range) {
    return m
      .getRepository(Order)
      .createQueryBuilder('o')
      .innerJoin(OperatingDay, 'j', 'j.id_jornada=o.id_jornada')
      .where(`o.estado='delivered'`)
      .andWhere(
        'j.fecha_operativa BETWEEN CAST(:from AS date) AND CAST(:to AS date)',
      )
      .setParameters({ from: range.from, to: range.to });
  }

  private byCategory(rows: DailyExpenseRow[]) {
    const totals = new Map<ExpenseCategory, number>();
    for (const row of rows)
      totals.set(
        row.category,
        (totals.get(row.category) ?? 0) + cents(row.amount),
      );
    return [...totals]
      .map(([category, amountCents]) => ({ category, amountCents }))
      .sort(
        (a, b) =>
          b.amountCents - a.amountCents || a.category.localeCompare(b.category),
      );
  }
}
