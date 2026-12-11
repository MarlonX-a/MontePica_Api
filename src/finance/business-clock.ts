import { ConflictException } from '@nestjs/common';
import { type EntityManager } from 'typeorm';
import { OperationsSettings } from '../operations/entities/operations-settings.entity.js';
import { type BusinessClockRow } from './types/finance.types.js';

/** Reads the operations time zone and today's business date in that zone. */
export async function readBusinessClock(
  manager: EntityManager,
): Promise<BusinessClockRow> {
  const clock = await manager
    .getRepository(OperationsSettings)
    .createQueryBuilder('s')
    .select([
      's.zona_horaria AS "timeZone"',
      `to_char(timezone(s.zona_horaria, clock_timestamp()),'YYYY-MM-DD') AS "today"`,
    ])
    .where('s.id_configuracion=1')
    .getRawOne<BusinessClockRow>();
  if (!clock)
    throw new ConflictException('Configuración operativa no disponible.');
  return clock;
}
