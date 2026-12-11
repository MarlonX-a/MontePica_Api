import { Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import { OperationalContextService } from '../common/transactions/operational-context.service.js';
import { hashAccessSecret } from '../guest-sessions/guest-sessions.service.js';
import { OperatingDay } from '../operations/entities/operating-day.entity.js';
import { OperationsSettings } from '../operations/entities/operations-settings.entity.js';
import { RestaurantTable } from '../tables/entities/restaurant-table.entity.js';
import { TableVisit } from './entities/table-visit.entity.js';
import {
  ListAvailableTablesRow,
  ResolveQrFindMesaRow,
} from './types/table-access.types.js';

@Injectable()
export class TableAccessService {
  constructor(
    private readonly db: DataSource,
    private readonly operationalContext: OperationalContextService,
  ) {}

  resolveQr(token: string) {
    return this.db.transaction(async (manager) => {
      const timeZone =
        await this.operationalContext.lockTableOperations(manager);
      const hash = hashAccessSecret(token);
      const [visit] = await this.resolveQrFindMesa(manager, {
        hash,
      });
      if (!visit) throw new NotFoundException('QR vencido o inválido.');
      const table = await this.operationalContext.lockActiveVisit(
        manager,
        visit.id,
        timeZone,
      );
      if (table.qrHash !== hash)
        throw new NotFoundException('QR vencido o inválido.');
      return {
        visitId: visit.id,
        tableId: table.id,
        tableCode: table.code,
        qrVersion: table.qrVersion,
      };
    });
  }

  /** Tables a client can join without QR: active, with an open visit of the current open day. */
  async listAvailableTables(): Promise<{ items: ListAvailableTablesRow[] }> {
    const items = await this.db
      .getRepository(TableVisit)
      .createQueryBuilder('v')
      .select([
        'v."id_visita" AS "visitId"',
        'm."id_mesa" AS "tableId"',
        'm."codigo" AS "tableCode"',
        'NULL::text AS "tableName"',
      ])
      .innerJoin(RestaurantTable, 'm', 'm."id_mesa"=v."id_mesa"')
      .innerJoin(OperatingDay, 'j', 'j."id_jornada"=v."id_jornada"')
      .innerJoin(OperationsSettings, 's', 's."id_configuracion"=1')
      .where(
        'v."estado"=\'open\' AND m."activa" AND j."estado"=\'open\' AND j."fecha_operativa"=timezone(s."zona_horaria",clock_timestamp())::date',
      )
      .orderBy('m."codigo"', 'ASC')
      .addOrderBy('m."id_mesa"', 'ASC')
      .getRawMany<ListAvailableTablesRow>();
    return { items };
  }

  private resolveQrFindMesa(
    manager: EntityManager,
    input: { hash: string },
  ): Promise<ResolveQrFindMesaRow[]> {
    return manager
      .getRepository(RestaurantTable)
      .createQueryBuilder('m')
      .select('v."id_visita" AS id')
      .innerJoin(TableVisit, 'v', 'v."id_mesa"=m."id_mesa"')
      .where('m."qr_hash"=:hash AND v."estado"=\'open\'')
      .setParameters({ hash: input.hash })
      .getRawMany<ResolveQrFindMesaRow>();
  }
}
