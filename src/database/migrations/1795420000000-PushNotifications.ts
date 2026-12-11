import { type MigrationInterface, type QueryRunner } from 'typeorm';

/**
 * Generic push outbox: one event per business fact (deduplicated by key) and one send per device.
 * Client events target the client's devices; staff events target staff who can read the tables.
 */
export class PushNotifications1795420000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`
      CREATE TABLE evento_push (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        clave varchar(160) NOT NULL UNIQUE,
        audiencia varchar(8) NOT NULL CHECK (audiencia IN ('client', 'staff')),
        id_cliente uuid REFERENCES cliente(id_cliente) ON DELETE CASCADE,
        canal varchar(32) NOT NULL,
        titulo varchar(120) NOT NULL,
        cuerpo varchar(240) NOT NULL,
        datos jsonb NOT NULL DEFAULT '{}'::jsonb,
        creado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
        CHECK ((audiencia = 'client') = (id_cliente IS NOT NULL))
      );
      CREATE TABLE envio_push (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        id_evento uuid NOT NULL REFERENCES evento_push(id) ON DELETE CASCADE,
        id_dispositivo uuid REFERENCES dispositivo_push(id) ON DELETE SET NULL,
        estado varchar(16) NOT NULL DEFAULT 'pending'
          CHECK (estado IN ('pending', 'receipt', 'accepted', 'failed', 'skipped')),
        ticket text,
        intentos integer NOT NULL DEFAULT 0,
        siguiente_en timestamptz NOT NULL DEFAULT clock_timestamp(),
        creado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
        reserva uuid,
        UNIQUE (id_evento, id_dispositivo)
      );
      CREATE INDEX ix_envio_push_general_pendiente ON envio_push(siguiente_en, id)
        WHERE estado IN ('pending', 'receipt');
      CREATE INDEX ix_envio_push_general_dispositivo ON envio_push(id_dispositivo);
    `);
  }

  async down(q: QueryRunner): Promise<void> {
    // Only transient delivery state is lost: events older than a day are never sent.
    await q.query('DROP TABLE envio_push, evento_push');
  }
}
