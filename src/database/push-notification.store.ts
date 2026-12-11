import { Injectable, UnauthorizedException } from '@nestjs/common';
import { DataSource, type EntityManager } from 'typeorm';
import {
  type PushJob,
  type PushMessage,
  type PushQueue,
  type PushSendState,
} from '../notifications/push.types.js';

export type PushAudience = 'client' | 'staff';

export interface PushNotificationJob extends PushJob {
  title: string;
  body: string;
  channel: string;
  data: Record<string, string>;
}

export interface PushNotification extends PushMessage {
  /** Business key: the same fact is notified once (e.g. order:<id>:ready). */
  key: string;
  audience: PushAudience;
  clientId: string | null;
}

// Eligibility is checked when enqueuing and again right before contacting Expo.
// $audience and $client are the event's audience and client; staff must be able to read tables.
const eligibleDevice = (audience: string, client: string) => `
  FROM dispositivo_push d
  JOIN sesion_usuario s ON s.id_sesion_usuario = d.id_sesion
  JOIN usuario u ON u.id_usuario = s.id_usuario
  JOIN rol r ON r.id_rol = u.id_rol
  LEFT JOIN cliente c ON c.id_usuario = u.id_usuario
  WHERE s.revocada_en IS NULL AND s.expira_en > clock_timestamp() AND u.activo
    AND ((${audience} = 'client' AND r.codigo = 'client' AND c.id_cliente = ${client})
      OR (${audience} = 'staff' AND r.codigo <> 'client' AND EXISTS (
        SELECT 1 FROM rol_permiso rp JOIN permiso p ON p.id_permiso = rp.id_permiso
        WHERE rp.id_rol = u.id_rol AND p.codigo = 'tables.read')))`;

/** Device registry (one Expo token per session) and the generic push outbox. */
@Injectable()
export class PushNotificationStore implements PushQueue<PushNotificationJob> {
  constructor(private readonly db: DataSource) {}

  async register(sessionId: string, token: string): Promise<void> {
    await this.db.transaction(async (m) => {
      // Serialize the short registry transaction across API instances.
      await m.query('SELECT pg_advisory_xact_lock(520000, 1)');
      const [session] = await m.query(
        `SELECT id_sesion_usuario FROM sesion_usuario
         WHERE id_sesion_usuario = $1 AND revocada_en IS NULL
           AND expira_en > clock_timestamp() FOR UPDATE`,
        [sessionId],
      );
      if (!session) throw new UnauthorizedException('Sesión no válida.');
      await m.query(
        `DELETE FROM dispositivo_push
         WHERE (id_sesion = $1 AND token <> $2) OR (token = $2 AND id_sesion <> $1)`,
        [sessionId, token],
      );
      await m.query(
        `INSERT INTO dispositivo_push(id_sesion, token) VALUES ($1, $2)
         ON CONFLICT (id_sesion) DO NOTHING`,
        [sessionId, token],
      );
    });
  }

  async unregister(sessionId: string): Promise<void> {
    await this.db.query('DELETE FROM dispositivo_push WHERE id_sesion = $1', [
      sessionId,
    ]);
  }

  /** Runs inside the business transaction, so the notice exists only if the change commits. */
  async enqueue(m: EntityManager, notice: PushNotification): Promise<void> {
    await m.query(
      `WITH event AS (
         INSERT INTO evento_push(clave, audiencia, id_cliente, canal, titulo, cuerpo, datos)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb) ON CONFLICT (clave) DO NOTHING
         RETURNING id, audiencia, id_cliente
       )
       INSERT INTO envio_push(id_evento, id_dispositivo)
       SELECT event.id, device.id FROM event
       CROSS JOIN LATERAL (
         SELECT d.id ${eligibleDevice('event.audiencia', 'event.id_cliente')}
       ) device`,
      [
        notice.key,
        notice.audience,
        notice.clientId,
        notice.channelId,
        notice.title,
        notice.body,
        JSON.stringify(notice.data),
      ],
    );
  }

  async claim(): Promise<PushNotificationJob | undefined> {
    const [job]: PushNotificationJob[] = await this.db.query(`
      WITH next AS (
        SELECT p.id FROM envio_push p
        WHERE p.estado IN ('pending', 'receipt') AND p.siguiente_en <= clock_timestamp()
        ORDER BY p.siguiente_en, p.id LIMIT 1 FOR UPDATE OF p SKIP LOCKED
      ), claimed AS (
        UPDATE envio_push p
        SET reserva = gen_random_uuid(), siguiente_en = clock_timestamp() + interval '2 minutes',
            intentos = p.intentos + 1
        FROM next WHERE p.id = next.id RETURNING p.*
      )
      SELECT p.id, p.reserva AS reservation, p.id_dispositivo AS "deviceId",
             p.ticket, p.intentos AS attempts,
             p.creado_en <= clock_timestamp() - interval '24 hours' AS expired,
             e.titulo AS title, e.cuerpo AS body, e.canal AS channel, e.datos AS data
      FROM claimed p JOIN evento_push e ON e.id = p.id_evento
    `);
    return job;
  }

  async token(job: PushNotificationJob): Promise<string | undefined> {
    const [row]: { token: string }[] = await this.db.query(
      `SELECT d.token FROM envio_push p
       JOIN evento_push e ON e.id = p.id_evento
       CROSS JOIN LATERAL (
         SELECT d.id, d.token ${eligibleDevice('e.audiencia', 'e.id_cliente')}
       ) d
       WHERE p.id = $1 AND d.id = p.id_dispositivo`,
      [job.id],
    );
    return row?.token;
  }

  async save(
    job: PushNotificationJob,
    state: PushSendState,
    delay = 0,
    ticket = job.ticket,
  ): Promise<void> {
    await this.db.query(
      `UPDATE envio_push
       SET estado = $3, ticket = $4, siguiente_en = clock_timestamp() + $5 * interval '1 second',
           reserva = NULL, intentos = CASE WHEN ticket IS DISTINCT FROM $4 THEN 0 ELSE intentos END
       WHERE id = $1 AND reserva = $2`,
      [job.id, job.reservation, state, ticket, delay],
    );
  }

  async invalidate(job: PushNotificationJob): Promise<void> {
    await this.db.query('DELETE FROM dispositivo_push WHERE id = $1', [
      job.deviceId,
    ]);
  }
}
