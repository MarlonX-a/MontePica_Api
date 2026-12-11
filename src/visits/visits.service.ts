import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { DataSource, type EntityManager } from 'typeorm';
import { AuditService } from '../common/audit/audit.service.js';
import { type TableActor } from '../common/audit/table-audit.js';
import { OperationalContextService } from '../common/transactions/operational-context.service.js';
import { hashAccessSecret } from '../guest-sessions/guest-sessions.service.js';
import { OperatingDay } from '../operations/entities/operating-day.entity.js';
import { Participant } from '../participants/entities/participant.entity.js';
import { RestaurantTable } from '../tables/entities/restaurant-table.entity.js';
import {
  IssueQrUpdateMesaRow,
  IssueQrUpdateParticipanteRow,
  OpenVisitFindJornadaOperativaNextRow,
  OpenVisitFindJornadaOperativaRow,
  OpenVisitFindMesaRow,
  OpenVisitFindVisitaMesaRow,
  OpenVisitInsertVisitaMesaRow,
} from '../tables/types/tables.types.js';
import { TableVisit } from './entities/table-visit.entity.js';
import {
  IssueQrFindMesaRow,
  ReleaseVisitUpdateVisitaMesaRow,
  type VisitOrigin,
} from './types/visits.types.js';

@Injectable()
export class VisitsService {
  constructor(
    private readonly db: DataSource,
    private readonly auditLog: AuditService,
    private readonly operationalContext: OperationalContextService,
  ) {}

  openVisit(tableId: string, actor: string) {
    return this.db.transaction(async (manager) => {
      const timeZone =
        await this.operationalContext.lockTableOperations(manager);
      const [day] = await this.openVisitFindJornadaOperativa(manager, {
        timeZone,
      });
      if (!day) throw new ConflictException('No hay jornada abierta para hoy.');
      const [table] = await this.openVisitFindMesa(manager, {
        tableId,
      });
      if (!table) throw new NotFoundException('Mesa no encontrada.');
      if (!table.active) throw new ConflictException('Mesa inactiva.');
      const [{ current }] = await this.openVisitFindJornadaOperativaNext(
        manager,
        {
          id: day.id,
          timeZone,
        },
      );
      if (!current)
        throw new ConflictException(
          'Cambió la fecha operativa; abre la jornada actual.',
        );
      const existing = await this.findOpenVisit(manager, tableId);
      if (existing)
        throw new ConflictException('La mesa ya tiene una visita abierta.');
      return this.insertVisit(
        manager,
        { tableId, dayId: day.id, openedBy: actor, origin: 'staff' },
        { userId: actor },
      );
    });
  }

  /**
   * Opens the visit a client request needs. The caller already holds the operational
   * locks and validated the operating day and the table.
   */
  async openForClient(
    manager: EntityManager,
    input: { tableId: string; dayId: string },
    actor: TableActor,
  ): Promise<string> {
    const visit = await this.insertVisit(
      manager,
      { ...input, openedBy: null, origin: 'client' },
      actor,
    );
    return visit.id;
  }

  async findOpenVisit(
    manager: EntityManager,
    tableId: string,
  ): Promise<string | undefined> {
    const [row] = await this.openVisitFindVisitaMesa(manager, { tableId });
    return row?.id_visita;
  }

  /** Generates the permanent table QR; the previous token stops working immediately. */
  issueTableQr(tableId: string, actor: string) {
    return this.db.transaction(async (manager) => {
      await this.operationalContext.lockTableOperations(manager);
      const [table] = await this.issueQrFindMesa(manager, { tableId });
      if (!table) throw new NotFoundException('Mesa no encontrada.');
      const token = randomBytes(32).toString('base64url');
      const [row] = await this.issueQrUpdateMesa(manager, {
        id: tableId,
        token: hashAccessSecret(token),
      });
      const visitId = await this.findOpenVisit(manager, tableId);
      const cancelled = visitId
        ? await this.issueQrUpdateParticipante(manager, { visitId })
        : [];
      await this.auditLog.append(
        manager,
        { userId: actor },
        'mesa',
        tableId,
        'table.qr_issued',
        {
          qrVersion: row.qrVersion,
          visitId: visitId ?? null,
          cancelledParticipantIds: cancelled.map((p) => p.id),
        },
      );
      if (visitId)
        await this.releaseIfAbandoned(
          manager,
          visitId,
          { userId: actor },
          actor,
        );
      return {
        tableId,
        tableCode: table.code,
        qrToken: token,
        qrVersion: row.qrVersion,
      };
    });
  }

  /**
   * Closes a visit that a client request opened once nobody is waiting or seated and it
   * never had an account, so the table shows as free again. Staff-opened visits stay open.
   */
  async releaseIfAbandoned(
    manager: EntityManager,
    visitId: string,
    actor: TableActor,
    closedBy: string | null,
  ): Promise<boolean> {
    const [released] = await this.releaseVisitUpdateVisitaMesa(manager, {
      visitId,
      closedBy,
    });
    if (!released) return false;
    await this.auditLog.append(
      manager,
      actor,
      'visita_mesa',
      visitId,
      'visit.released',
      { tableId: released.tableId, reason: 'no_active_participants' },
    );
    return true;
  }

  private async insertVisit(
    manager: EntityManager,
    input: {
      tableId: string;
      dayId: string;
      openedBy: string | null;
      origin: VisitOrigin;
    },
    actor: TableActor,
  ): Promise<OpenVisitInsertVisitaMesaRow> {
    const [visit] = await this.openVisitInsertVisitaMesa(manager, input);
    await this.auditLog.append(
      manager,
      actor,
      'visita_mesa',
      visit.id,
      'visit.opened',
      {
        tableId: input.tableId,
        operatingDayId: input.dayId,
        origin: input.origin,
      },
    );
    return visit;
  }

  private openVisitFindJornadaOperativa(
    manager: EntityManager,
    input: { timeZone: string },
  ): Promise<OpenVisitFindJornadaOperativaRow[]> {
    return manager
      .getRepository(OperatingDay)
      .createQueryBuilder('jornada_operativa')
      .select('"id_jornada" AS id')
      .where(
        '"fecha_operativa"=timezone(:timeZone,clock_timestamp())::date AND "estado"=\'open\'',
      )
      .setLock('pessimistic_write', undefined, undefined)
      .setParameters({ timeZone: input.timeZone })
      .getRawMany<OpenVisitFindJornadaOperativaRow>();
  }

  private openVisitFindMesa(
    manager: EntityManager,
    input: { tableId: string },
  ): Promise<OpenVisitFindMesaRow[]> {
    return manager
      .getRepository(RestaurantTable)
      .createQueryBuilder('mesa')
      .select('"activa" AS active')
      .where('"id_mesa"=:tableId')
      .setLock('pessimistic_write', undefined, undefined)
      .setParameters({ tableId: input.tableId })
      .getRawMany<OpenVisitFindMesaRow>();
  }

  private openVisitFindJornadaOperativaNext(
    manager: EntityManager,
    input: { id: string; timeZone: string },
  ): Promise<OpenVisitFindJornadaOperativaNextRow[]> {
    return manager
      .getRepository(OperatingDay)
      .createQueryBuilder('jornada_operativa')
      .select(
        '"fecha_operativa"=timezone(:timeZone,clock_timestamp())::date AS current',
      )
      .where('"id_jornada"=:id')
      .setParameters({ id: input.id, timeZone: input.timeZone })
      .getRawMany<OpenVisitFindJornadaOperativaNextRow>();
  }

  private openVisitFindVisitaMesa(
    manager: EntityManager,
    input: { tableId: string },
  ): Promise<OpenVisitFindVisitaMesaRow[]> {
    return manager
      .getRepository(TableVisit)
      .createQueryBuilder('visita_mesa')
      .select('"id_visita" AS "id_visita"')
      .where('"id_mesa"=:tableId AND "estado"=\'open\'')
      .setParameters({ tableId: input.tableId })
      .getRawMany<OpenVisitFindVisitaMesaRow>();
  }

  private openVisitInsertVisitaMesa(
    manager: EntityManager,
    input: {
      tableId: string;
      dayId: string;
      openedBy: string | null;
      origin: VisitOrigin;
    },
  ): Promise<OpenVisitInsertVisitaMesaRow[]> {
    return manager
      .getRepository(TableVisit)
      .createQueryBuilder()
      .insert()
      .values([
        {
          id_mesa: input.tableId,
          id_jornada: input.dayId,
          abierta_por: input.openedBy,
          origen_apertura: input.origin,
        },
      ])
      .returning(
        '"id_visita" AS id,"estado" AS status,"abierta_en" AS "openedAt"',
      )
      .execute()
      .then((result) => result.raw);
  }

  private issueQrFindMesa(
    manager: EntityManager,
    input: { tableId: string },
  ): Promise<IssueQrFindMesaRow[]> {
    return manager
      .getRepository(RestaurantTable)
      .createQueryBuilder('mesa')
      .select('"codigo" AS code')
      .where('"id_mesa"=:tableId')
      .setLock('pessimistic_write', undefined, undefined)
      .setParameters({ tableId: input.tableId })
      .getRawMany<IssueQrFindMesaRow>();
  }

  private async issueQrUpdateMesa(
    manager: EntityManager,
    input: { id: string; token: string },
  ): Promise<IssueQrUpdateMesaRow[]> {
    const rows = await manager
      .getRepository(RestaurantTable)
      .createQueryBuilder()
      .update(RestaurantTable)
      .set({ qr_hash: input.token, qr_version: () => '"qr_version"+1' })
      .where('"id_mesa"=:id')
      .returning('"qr_version" AS "qrVersion"')
      .setParameters({ id: input.id })
      .execute()
      .then((result) => result.raw);
    return rows;
  }

  private async issueQrUpdateParticipante(
    manager: EntityManager,
    input: { visitId: string },
  ): Promise<IssueQrUpdateParticipanteRow[]> {
    const rows = await manager
      .getRepository(Participant)
      .createQueryBuilder()
      .update(Participant)
      .set({ estado: 'cancelled', finalizada_en: () => 'clock_timestamp()' })
      // Only QR-based requests depend on the renewed QR; manual ones await staff review.
      .where(
        '"id_visita"=:visitId AND "estado"=\'pending\' AND "qr_version_aprobada" IS NOT NULL',
      )
      .returning('"id_participante" AS id')
      .setParameters({ visitId: input.visitId })
      .execute()
      .then((result) => result.raw);
    return rows;
  }

  private async releaseVisitUpdateVisitaMesa(
    manager: EntityManager,
    input: { visitId: string; closedBy: string | null },
  ): Promise<ReleaseVisitUpdateVisitaMesaRow[]> {
    const rows = await manager
      .getRepository(TableVisit)
      .createQueryBuilder()
      .update(TableVisit)
      .set({
        estado: 'closed',
        cerrada_en: () => 'clock_timestamp()',
        cerrada_por: input.closedBy,
      })
      .where(
        `"id_visita"=:visitId AND "estado"='open' AND "origen_apertura"='client'
         AND NOT EXISTS (SELECT 1 FROM participante p WHERE p.id_visita=visita_mesa.id_visita AND p.estado IN ('pending','approved'))
         AND NOT EXISTS (SELECT 1 FROM participante p JOIN cuenta_consumo c ON c.id_participante=p.id_participante WHERE p.id_visita=visita_mesa.id_visita)
         AND NOT EXISTS (SELECT 1 FROM pedido o WHERE o.id_visita=visita_mesa.id_visita)`,
      )
      .returning('"id_visita" AS id,"id_mesa" AS "tableId"')
      .setParameters({ visitId: input.visitId })
      .execute()
      .then((result) => result.raw);
    return rows;
  }
}
