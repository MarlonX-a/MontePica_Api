import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { type TableActor } from '../common/audit/table-audit.js';
import { ConsumptionAccount } from '../accounts/entities/consumption-account.entity.js';
import { Participant } from '../participants/entities/participant.entity.js';
import { ParticipantsService } from '../participants/participants.service.js';
import { Settlement } from '../settlements/entities/settlement.entity.js';
import { TableVisit } from '../visits/entities/table-visit.entity.js';

interface VisitReadiness {
  id: string;
  settled: boolean;
}

// A visit is done when nothing is owed, nothing is cooking and nobody waits to join.
const VISIT_SETTLED = `NOT EXISTS (
    SELECT 1 FROM participante pp WHERE pp.id_visita=v.id_visita AND pp.estado='pending')
  AND NOT EXISTS (
    SELECT 1 FROM pedido o WHERE o.id_visita=v.id_visita AND o.estado NOT IN ('delivered','cancelled'))
  AND NOT EXISTS (
    SELECT 1 FROM cuenta_consumo cc JOIN participante pa ON pa.id_participante=cc.id_participante
    WHERE pa.id_visita=v.id_visita AND (
      EXISTS (SELECT 1 FROM liquidacion lp WHERE lp.id_cuenta=cc.id_cuenta AND lp.estado='pending')
      OR EXISTS (
        SELECT 1 FROM asignacion_consumo a WHERE a.id_cuenta=cc.id_cuenta AND a.estado='active'
        AND NOT EXISTS (
          SELECT 1 FROM detalle_liquidacion dl JOIN liquidacion ls ON ls.id_liquidacion=dl.id_liquidacion
          WHERE dl.id_asignacion=a.id_asignacion AND dl.vigente AND ls.estado='settled'))))`;

/**
 * Frees the table after the payment that settles the last account. It runs after the payment
 * commits and reuses the regular visit close, so a failure never undoes the payment: the visit
 * stays open and staff can close it by hand.
 */
@Injectable()
export class VisitAutoCloseService {
  private readonly logger = new Logger(VisitAutoCloseService.name);

  constructor(
    @InjectRepository(Settlement)
    private readonly settlements: Repository<Settlement>,
    private readonly participants: ParticipantsService,
  ) {}

  async closeAfterSettlement(
    settlementId: string,
    actor: TableActor,
  ): Promise<void> {
    try {
      const [visit] = await this.findVisit(settlementId);
      if (!visit?.settled) return;
      await this.participants.close(
        visit.id,
        actor,
        `auto-close-${settlementId.toLowerCase()}`,
      );
    } catch (error) {
      this.logger.warn(
        `No se pudo cerrar automáticamente la visita de la liquidación ${settlementId}: ${
          error instanceof Error ? error.message : 'error desconocido'
        }`,
      );
    }
  }

  private findVisit(settlementId: string): Promise<VisitReadiness[]> {
    return this.settlements
      .createQueryBuilder('l')
      .select(['v.id_visita AS id', `(${VISIT_SETTLED}) AS settled`])
      .innerJoin(ConsumptionAccount, 'c', 'c.id_cuenta=l.id_cuenta')
      .innerJoin(Participant, 'p', 'p.id_participante=c.id_participante')
      .innerJoin(TableVisit, 'v', "v.id_visita=p.id_visita AND v.estado='open'")
      .where("l.id_liquidacion=:settlementId AND l.estado='settled'")
      .setParameters({ settlementId })
      .getRawMany<VisitReadiness>();
  }
}
