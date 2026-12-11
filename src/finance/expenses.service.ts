import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { type EntityManager, Repository } from 'typeorm';
import { type AuthenticatedRequestContext } from '../auth/auth.types.js';
import { AuditService } from '../common/audit/audit.service.js';
import { ParticipationIdempotencyService } from '../common/idempotency/participation-idempotency.service.js';
import { AuthorizationService } from '../common/identity/authorization.service.js';
import { Profile } from '../users/entities/profile.entity.js';
import { type ExpenseCreateDto } from './dto/expense-create.dto.js';
import { type ExpenseListDto } from './dto/expense-list.dto.js';
import { type ExpensePageDto } from './dto/expense-page.dto.js';
import { type ExpenseResponseDto } from './dto/expense-response.dto.js';
import { type ExpenseVoidDto } from './dto/expense-void.dto.js';
import { Expense } from './entities/expense.entity.js';
import { readBusinessClock } from './business-clock.js';
import { assertDateRange } from './finance-periods.js';
import { type ExpenseLockRow, type ExpenseRow } from './types/finance.types.js';

const RESOURCE = 'gasto';

@Injectable()
export class ExpensesService {
  constructor(
    @InjectRepository(Expense) private readonly expenses: Repository<Expense>,
    private readonly idem: ParticipationIdempotencyService,
    private readonly auditLog: AuditService,
    private readonly authorization: AuthorizationService,
  ) {}

  create(
    dto: ExpenseCreateDto,
    actor: AuthenticatedRequestContext,
    key?: string,
  ): Promise<ExpenseResponseDto> {
    return this.idem.run(
      { userId: actor.userId },
      'admin/expenses',
      key,
      dto,
      201,
      RESOURCE,
      {
        authorize: (m) => this.authorize(m, actor),
        action: async (m) => {
          const clock = await readBusinessClock(m);
          if (dto.date > clock.today)
            throw new BadRequestException(
              'La fecha del gasto no puede ser posterior a la fecha operativa actual.',
            );
          const description = dto.description || null;
          const id = await this.insertExpense(m, dto, description, actor);
          await this.auditLog.append(
            m,
            { userId: actor.userId },
            RESOURCE,
            id,
            'expense.created',
            {
              category: dto.category,
              amountCents: dto.amountCents,
              date: dto.date,
              description,
            },
          );
          return { resourceId: id, response: await this.expense(m, id) };
        },
      },
    );
  }

  void(
    id: string,
    dto: ExpenseVoidDto,
    actor: AuthenticatedRequestContext,
    key?: string,
  ): Promise<ExpenseResponseDto> {
    return this.idem.run(
      { userId: actor.userId },
      `admin/expenses/${id.toLowerCase()}/void`,
      key,
      dto,
      200,
      RESOURCE,
      {
        authorize: (m) => this.authorize(m, actor),
        action: async (m) => {
          const current = await this.lockExpense(m, id);
          if (!current) throw new NotFoundException('Gasto no encontrado.');
          if (current.voidedAt)
            throw new ConflictException('El gasto ya está anulado.');
          await m
            .getRepository(Expense)
            .createQueryBuilder()
            .update(Expense)
            .set({
              anulado_en: () => 'clock_timestamp()',
              anulado_por: actor.userId,
              motivo_anulacion: dto.reason,
            })
            .where('id_gasto=:id', { id })
            .execute();
          await this.auditLog.append(
            m,
            { userId: actor.userId },
            RESOURCE,
            id,
            'expense.voided',
            { reason: dto.reason },
          );
          return { resourceId: id, response: await this.expense(m, id) };
        },
      },
    );
  }

  async list(q: ExpenseListDto): Promise<ExpensePageDto> {
    if (q.from && q.to) assertDateRange(q.from, q.to);
    const filters = {
      from: q.from ?? null,
      to: q.to ?? null,
      category: q.category ?? null,
    };
    const where =
      '(:from::date IS NULL OR g.fecha>=:from::date) AND (:to::date IS NULL OR g.fecha<=:to::date) AND (:category::text IS NULL OR g.categoria=:category::text)';
    const manager = this.expenses.manager;
    const total = await manager
      .getRepository(Expense)
      .createQueryBuilder('g')
      .where(where)
      .setParameters(filters)
      .getCount();
    const rows = await this.expenseQuery(manager)
      .where(where)
      .orderBy('g.fecha', 'DESC')
      .addOrderBy('g.creado_en', 'DESC')
      .addOrderBy('g.id_gasto', 'DESC')
      .limit(q.limit)
      .offset((q.page - 1) * q.limit)
      .setParameters(filters)
      .getRawMany<ExpenseRow>();
    return {
      items: rows.map((row) => this.toResponse(row)),
      total,
      page: q.page,
      limit: q.limit,
    };
  }

  private async authorize(
    manager: EntityManager,
    actor: AuthenticatedRequestContext,
  ): Promise<void> {
    await this.authorization.requirePermission(
      manager,
      actor,
      'finance.manage',
    );
  }

  private async insertExpense(
    manager: EntityManager,
    dto: ExpenseCreateDto,
    description: string | null,
    actor: AuthenticatedRequestContext,
  ): Promise<string> {
    const result = await manager
      .getRepository(Expense)
      .createQueryBuilder()
      .insert()
      .values([
        {
          categoria: dto.category,
          monto_ctvs: String(dto.amountCents),
          fecha: dto.date,
          descripcion: description,
          registrado_por: actor.userId,
        },
      ])
      .returning('id_gasto AS id')
      .execute();
    const [row] = result.raw as Array<{ id: string }>;
    return row.id;
  }

  private async lockExpense(
    manager: EntityManager,
    id: string,
  ): Promise<ExpenseLockRow | undefined> {
    const [row] = await manager
      .getRepository(Expense)
      .createQueryBuilder('g')
      .select(['g.id_gasto AS id', 'g.anulado_en AS "voidedAt"'])
      .where('g.id_gasto=:id', { id })
      .setLock('pessimistic_write', undefined, undefined)
      .getRawMany<ExpenseLockRow>();
    return row;
  }

  private async expense(
    manager: EntityManager,
    id: string,
  ): Promise<ExpenseResponseDto> {
    const row = await this.expenseQuery(manager)
      .where('g.id_gasto=:id', { id })
      .getRawOne<ExpenseRow>();
    if (!row) throw new NotFoundException('Gasto no encontrado.');
    return this.toResponse(row);
  }

  private expenseQuery(manager: EntityManager) {
    return manager
      .getRepository(Expense)
      .createQueryBuilder('g')
      .select([
        'g.id_gasto AS id',
        'g.categoria AS category',
        'g.monto_ctvs::float8 AS "amountCents"',
        `to_char(g.fecha,'YYYY-MM-DD') AS "date"`,
        'g.descripcion AS description',
        `CASE WHEN g.anulado_en IS NULL THEN 'active' ELSE 'voided' END AS status`,
        'g.registrado_por AS "recordedById"',
        'rp.nombres AS "recordedByName"',
        'g.creado_en AS "createdAt"',
        'g.anulado_en AS "voidedAt"',
        'g.anulado_por AS "voidedById"',
        'ap.nombres AS "voidedByName"',
        'g.motivo_anulacion AS "voidReason"',
      ])
      .leftJoin(Profile, 'rp', 'rp.id_usuario=g.registrado_por')
      .leftJoin(Profile, 'ap', 'ap.id_usuario=g.anulado_por');
  }

  private toResponse(row: ExpenseRow): ExpenseResponseDto {
    return {
      id: row.id,
      category: row.category,
      amountCents: row.amountCents,
      date: row.date,
      description: row.description,
      status: row.status,
      recordedBy: { id: row.recordedById, name: row.recordedByName },
      createdAt: row.createdAt.toISOString(),
      voidedAt: row.voidedAt ? row.voidedAt.toISOString() : null,
      voidedBy: row.voidedById
        ? { id: row.voidedById, name: row.voidedByName }
        : null,
      voidReason: row.voidReason,
    };
  }
}
