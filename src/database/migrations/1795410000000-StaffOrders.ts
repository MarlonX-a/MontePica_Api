import { type MigrationInterface, type QueryRunner } from 'typeorm';

/**
 * Lets staff edit received orders, take orders for a seated client and decide dine-in
 * cancellation requests at the table (delivery decisions stay with the administrator).
 */
export class StaffOrders1795410000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(
      `ALTER TABLE "pedido" ADD "creado_por_personal" boolean NOT NULL DEFAULT false`,
    );
    await q.query(
      `INSERT INTO permiso(codigo,descripcion) VALUES ('orders.edit','Editar pedidos recibidos y tomar pedidos para clientes de la mesa')`,
    );
    await q.query(
      `INSERT INTO rol_permiso(id_rol,id_permiso) SELECT r.id_rol,p.id_permiso FROM rol r CROSS JOIN permiso p WHERE r.codigo IN ('admin','worker') AND p.codigo='orders.edit'`,
    );
    await q.query(
      `INSERT INTO rol_permiso(id_rol,id_permiso) SELECT r.id_rol,p.id_permiso FROM rol r CROSS JOIN permiso p WHERE r.codigo='worker' AND p.codigo='cancellations.decide' ON CONFLICT DO NOTHING`,
    );
  }

  async down(q: QueryRunner): Promise<void> {
    const [row] = await q.query(
      `SELECT 1 FROM "pedido" WHERE "creado_por_personal" LIMIT 1`,
    );
    if (row)
      throw new Error(
        'No se puede revertir: existen pedidos tomados por el personal.',
      );
    await q.query(
      `DELETE FROM rol_permiso WHERE id_rol=(SELECT id_rol FROM rol WHERE codigo='worker') AND id_permiso=(SELECT id_permiso FROM permiso WHERE codigo='cancellations.decide')`,
    );
    await q.query(
      `DELETE FROM rol_permiso WHERE id_permiso IN (SELECT id_permiso FROM permiso WHERE codigo='orders.edit')`,
    );
    await q.query(`DELETE FROM permiso WHERE codigo='orders.edit'`);
    await q.query(`ALTER TABLE "pedido" DROP COLUMN "creado_por_personal"`);
  }
}
