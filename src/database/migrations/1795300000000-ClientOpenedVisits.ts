import { type MigrationInterface, type QueryRunner } from 'typeorm';

/** Lets a client request open a table visit; staff-opened visits keep their opener. */
export class ClientOpenedVisits1795300000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "visita_mesa" ADD "origen_apertura" varchar(16) NOT NULL DEFAULT 'staff'`,
    );
    await q.query(
      `ALTER TABLE "visita_mesa" ALTER COLUMN "abierta_por" DROP NOT NULL`,
    );
    await q.query(`ALTER TABLE "visita_mesa" ADD CONSTRAINT "ck_visita_mesa_origen_apertura" CHECK (
      ("origen_apertura"='staff' AND "abierta_por" IS NOT NULL) OR ("origen_apertura"='client' AND "abierta_por" IS NULL))`);
  }

  async down(q: QueryRunner): Promise<void> {
    const [row] = await q.query(
      `SELECT 1 FROM "visita_mesa" WHERE "origen_apertura"='client' LIMIT 1`,
    );
    if (row)
      throw new Error(
        'No se puede revertir: existen visitas abiertas por clientes sin responsable del personal.',
      );
    await q.query(
      `ALTER TABLE "visita_mesa" DROP CONSTRAINT "ck_visita_mesa_origen_apertura"`,
    );
    await q.query(
      `ALTER TABLE "visita_mesa" ALTER COLUMN "abierta_por" SET NOT NULL`,
    );
    await q.query(`ALTER TABLE "visita_mesa" DROP COLUMN "origen_apertura"`);
  }
}
