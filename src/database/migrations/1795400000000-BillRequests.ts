import { type MigrationInterface, type QueryRunner } from 'typeorm';

/** Records when a client asks for the bill so the waiter sees the table needs attention. */
export class BillRequests1795400000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "cuenta_consumo" ADD "cuenta_solicitada_en" timestamptz`,
    );
  }

  async down(q: QueryRunner): Promise<void> {
    const [row] = await q.query(
      `SELECT 1 FROM "cuenta_consumo" WHERE "cuenta_solicitada_en" IS NOT NULL LIMIT 1`,
    );
    if (row)
      throw new Error(
        'No se puede revertir: existen cuentas con solicitud de cobro registrada.',
      );
    await q.query(
      `ALTER TABLE "cuenta_consumo" DROP COLUMN "cuenta_solicitada_en"`,
    );
  }
}
