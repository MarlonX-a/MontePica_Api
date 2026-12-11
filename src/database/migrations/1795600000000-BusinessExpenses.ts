import { MigrationInterface, QueryRunner } from 'typeorm';

export class BusinessExpenses1795600000000 implements MigrationInterface {
  name = 'BusinessExpenses1795600000000';

  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE gasto (
      id_gasto uuid NOT NULL DEFAULT gen_random_uuid(),
      categoria varchar(20) NOT NULL,
      monto_ctvs bigint NOT NULL,
      fecha date NOT NULL,
      descripcion varchar(500),
      registrado_por uuid NOT NULL,
      creado_en timestamptz NOT NULL DEFAULT clock_timestamp(),
      anulado_en timestamptz,
      anulado_por uuid,
      motivo_anulacion varchar(500),
      CONSTRAINT pk_gasto PRIMARY KEY (id_gasto),
      CONSTRAINT ck_gasto_categoria CHECK (categoria IN ('insumos','sueldos','servicios','arriendo','mantenimiento','otros')),
      CONSTRAINT ck_gasto_monto CHECK (monto_ctvs BETWEEN 1 AND 9007199254740991),
      CONSTRAINT ck_gasto_descripcion CHECK (descripcion IS NULL OR length(trim(descripcion)) BETWEEN 1 AND 500),
      CONSTRAINT ck_gasto_anulacion CHECK ((anulado_en IS NULL AND anulado_por IS NULL AND motivo_anulacion IS NULL) OR (anulado_en IS NOT NULL AND anulado_por IS NOT NULL AND motivo_anulacion IS NOT NULL AND length(trim(motivo_anulacion)) BETWEEN 1 AND 500)),
      CONSTRAINT fk_gasto_registrado_por FOREIGN KEY (registrado_por) REFERENCES usuario(id_usuario) ON DELETE RESTRICT,
      CONSTRAINT fk_gasto_anulado_por FOREIGN KEY (anulado_por) REFERENCES usuario(id_usuario) ON DELETE RESTRICT
    )`);
    await q.query(`CREATE INDEX ix_gasto_fecha ON gasto (fecha, categoria)`);
    // Expenses are financial records: only a single void is allowed, never edits or deletes.
    await q.query(`CREATE FUNCTION proteger_gasto() RETURNS trigger AS $$
      BEGIN
        IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Los gastos no se pueden eliminar; anúlalos.' USING ERRCODE='55000'; END IF;
        IF OLD.anulado_en IS NOT NULL
          OR NEW.anulado_en IS NULL
          OR (NEW.id_gasto, NEW.categoria, NEW.monto_ctvs, NEW.fecha, NEW.descripcion, NEW.registrado_por, NEW.creado_en)
             IS DISTINCT FROM (OLD.id_gasto, OLD.categoria, OLD.monto_ctvs, OLD.fecha, OLD.descripcion, OLD.registrado_por, OLD.creado_en)
        THEN RAISE EXCEPTION 'Un gasto solo admite una anulación y no puede modificarse.' USING ERRCODE='55000'; END IF;
        RETURN NEW;
      END; $$ LANGUAGE plpgsql`);
    await q.query(
      `CREATE TRIGGER tr_gasto_inmutable BEFORE UPDATE OR DELETE ON gasto FOR EACH ROW EXECUTE FUNCTION proteger_gasto()`,
    );
    await q.query(
      `INSERT INTO permiso(codigo,descripcion) VALUES ('finance.read','Consultar finanzas y gastos'),('finance.manage','Registrar y anular gastos')`,
    );
    await q.query(
      `INSERT INTO rol_permiso(id_rol,id_permiso) SELECT r.id_rol,p.id_permiso FROM rol r CROSS JOIN permiso p WHERE r.codigo='admin' AND p.codigo IN ('finance.read','finance.manage')`,
    );
  }

  async down(q: QueryRunner): Promise<void> {
    await q.query(
      `DO $$ BEGIN IF EXISTS(SELECT 1 FROM gasto) THEN RAISE EXCEPTION 'No se puede revertir: existen gastos registrados'; END IF; END $$`,
    );
    await q.query(
      `DELETE FROM rol_permiso WHERE id_permiso IN(SELECT id_permiso FROM permiso WHERE codigo IN('finance.read','finance.manage'))`,
    );
    await q.query(
      `DELETE FROM permiso WHERE codigo IN('finance.read','finance.manage')`,
    );
    await q.query(`DROP TRIGGER tr_gasto_inmutable ON gasto`);
    await q.query(`DROP TABLE gasto`);
    await q.query(`DROP FUNCTION proteger_gasto()`);
  }
}
