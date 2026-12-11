import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { type TableActor } from '../common/audit/table-audit.js';
import { OperationalContextService } from '../common/transactions/operational-context.service.js';
import { hashAccessSecret } from '../guest-sessions/guest-sessions.service.js';
import { OperatingDay } from '../operations/entities/operating-day.entity.js';
import { OperationsSettings } from '../operations/entities/operations-settings.entity.js';
import { RestaurantTable } from '../tables/entities/restaurant-table.entity.js';
import {
  ClientTableRow,
  JoinedTable,
  JoinFindJornadaOperativaRow,
  JoinFindMesaRow,
  JoinLockMesaRow,
  type JoinTarget,
  ResolveQrFindMesaRow,
} from './types/table-access.types.js';
import { VisitsService } from './visits.service.js';

const INVALID_QR = 'QR vencido o inválido.';
const TABLE_UNAVAILABLE = 'La mesa no está disponible.';
const OPERATION_CLOSED = 'El local no está atendiendo en este momento.';
// A visit opened by a still-pending client request does not block the table for other
// clients: it counts as occupied only once staff opened it or approved someone.
const OPEN_VISIT_STATUS = `CASE WHEN EXISTS (SELECT 1 FROM visita_mesa v WHERE v.id_mesa=m.id_mesa AND v.estado='open'
  AND (v.origen_apertura='staff' OR EXISTS (SELECT 1 FROM participante p WHERE p.id_visita=v.id_visita AND p.estado='approved')))
  THEN 'occupied' ELSE 'free' END`;
const CURRENT_OPEN_DAY = `j.estado='open' AND j.fecha_operativa=timezone(s.zona_horaria,clock_timestamp())::date`;

@Injectable()
export class TableAccessService {
  constructor(
    private readonly db: DataSource,
    private readonly operationalContext: OperationalContextService,
    private readonly visits: VisitsService,
  ) {}

  async resolveQr(token: string): Promise<ClientTableRow> {
    const [table] = await this.resolveQrFindMesa(this.db.manager, {
      hash: hashAccessSecret(token),
    });
    if (!table) throw new NotFoundException(INVALID_QR);
    if (!table.active) throw new ConflictException(TABLE_UNAVAILABLE);
    if (!table.operating) throw new ConflictException(OPERATION_CLOSED);
    return {
      tableId: table.tableId,
      tableCode: table.tableCode,
      status: table.status,
    };
  }

  /** Active tables of the current open operating day; never exposes visits or QR data. */
  async listTables(): Promise<{ items: ClientTableRow[] }> {
    const items = await this.db
      .getRepository(RestaurantTable)
      .createQueryBuilder('m')
      .select([
        'm."id_mesa" AS "tableId"',
        'm."codigo" AS "tableCode"',
        `${OPEN_VISIT_STATUS} AS status`,
      ])
      .innerJoin(OperationsSettings, 's', 's."id_configuracion"=1')
      .innerJoin(OperatingDay, 'j', CURRENT_OPEN_DAY)
      .where('m."activa"')
      .orderBy('m."codigo"', 'ASC')
      .addOrderBy('m."id_mesa"', 'ASC')
      .getRawMany<ClientTableRow>();
    return { items };
  }

  /**
   * Locks the requested table for a client join and returns its open visit, opening one in
   * the current operating day when the table is free. Requires lockTableOperations first.
   */
  async lockJoinTarget(
    manager: EntityManager,
    target: JoinTarget,
    timeZone: string,
    actor: TableActor,
  ): Promise<JoinedTable> {
    const hash = 'qrToken' in target ? hashAccessSecret(target.qrToken) : null;
    const [found] =
      'tableId' in target
        ? await this.joinFindMesa(manager, { tableId: target.tableId })
        : await this.joinFindMesaByQr(manager, { hash: hash ?? '' });
    if (!found)
      throw new NotFoundException(hash ? INVALID_QR : 'Mesa no encontrada.');
    const [day] = await this.joinFindJornadaOperativa(manager, { timeZone });
    if (!day) throw new ConflictException(OPERATION_CLOSED);
    const [table] = await this.joinLockMesa(manager, { tableId: found.id });
    if (hash && table.qrHash !== hash) throw new NotFoundException(INVALID_QR);
    if (!table.active) throw new ConflictException(TABLE_UNAVAILABLE);
    const tableResult = {
      tableId: table.id,
      tableCode: table.code,
      qrVersion: hash ? table.qrVersion : null,
    };
    const openVisit = await this.visits.findOpenVisit(manager, table.id);
    if (openVisit) {
      await this.operationalContext.lockActiveVisit(
        manager,
        openVisit,
        timeZone,
      );
      return { ...tableResult, visitId: openVisit, openedVisit: false };
    }
    const visitId = await this.visits.openForClient(
      manager,
      { tableId: table.id, dayId: day.id },
      actor,
    );
    return { ...tableResult, visitId, openedVisit: true };
  }

  private resolveQrFindMesa(
    manager: EntityManager,
    input: { hash: string },
  ): Promise<ResolveQrFindMesaRow[]> {
    return manager
      .getRepository(RestaurantTable)
      .createQueryBuilder('m')
      .select([
        'm."id_mesa" AS "tableId"',
        'm."codigo" AS "tableCode"',
        'm."activa" AS active',
        `${OPEN_VISIT_STATUS} AS status`,
        `EXISTS (SELECT 1 FROM jornada_operativa j JOIN configuracion_operativa s ON s.id_configuracion=1 WHERE ${CURRENT_OPEN_DAY}) AS operating`,
      ])
      .where('m."qr_hash"=:hash')
      .setParameters({ hash: input.hash })
      .getRawMany<ResolveQrFindMesaRow>();
  }

  private joinFindMesaByQr(
    manager: EntityManager,
    input: { hash: string },
  ): Promise<JoinFindMesaRow[]> {
    return manager
      .getRepository(RestaurantTable)
      .createQueryBuilder('mesa')
      .select('"id_mesa" AS id')
      .where('"qr_hash"=:hash')
      .setParameters({ hash: input.hash })
      .getRawMany<JoinFindMesaRow>();
  }

  private joinFindMesa(
    manager: EntityManager,
    input: { tableId: string },
  ): Promise<JoinFindMesaRow[]> {
    return manager
      .getRepository(RestaurantTable)
      .createQueryBuilder('mesa')
      .select('"id_mesa" AS id')
      .where('"id_mesa"=:tableId')
      .setParameters({ tableId: input.tableId })
      .getRawMany<JoinFindMesaRow>();
  }

  private joinFindJornadaOperativa(
    manager: EntityManager,
    input: { timeZone: string },
  ): Promise<JoinFindJornadaOperativaRow[]> {
    return manager
      .getRepository(OperatingDay)
      .createQueryBuilder('jornada_operativa')
      .select('"id_jornada" AS id')
      .where(
        '"fecha_operativa"=timezone(:timeZone,clock_timestamp())::date AND "estado"=\'open\'',
      )
      .setLock('pessimistic_write', undefined, undefined)
      .setParameters({ timeZone: input.timeZone })
      .getRawMany<JoinFindJornadaOperativaRow>();
  }

  private joinLockMesa(
    manager: EntityManager,
    input: { tableId: string },
  ): Promise<JoinLockMesaRow[]> {
    return manager
      .getRepository(RestaurantTable)
      .createQueryBuilder('mesa')
      .select([
        '"id_mesa" AS id',
        '"codigo" AS code',
        '"activa" AS active',
        '"qr_hash" AS "qrHash"',
        '"qr_version" AS "qrVersion"',
      ])
      .where('"id_mesa"=:tableId')
      .setLock('pessimistic_write', undefined, undefined)
      .setParameters({ tableId: input.tableId })
      .getRawMany<JoinLockMesaRow>();
  }
}
