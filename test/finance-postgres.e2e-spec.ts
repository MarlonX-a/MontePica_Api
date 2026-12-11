import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { configureApp } from '../src/app.setup.js';
import { PasswordRecoveryMailer } from '../src/auth/password-recovery-mailer.js';
import { forEachSequential } from '../src/common/async/for-each-sequential.js';
import { ReceiptStorageService } from '../src/common/storage/receipt-storage.service.js';
import { createDatabaseOptions } from '../src/database/database.options.js';
import { CreateCatalogTables1792080000000 } from '../src/database/migrations/1792080000000-CreateCatalogTables.js';
import { CreateIdentityTables1792340000000 } from '../src/database/migrations/1792340000000-CreateIdentityTables.js';
import { CreatePermissionsAndAudit1792600000000 } from '../src/database/migrations/1792600000000-CreatePermissionsAndAudit.js';
import { AllowUncategorizedProducts1793200000000 } from '../src/database/migrations/1793200000000-AllowUncategorizedProducts.js';
import { RequireProductCategory1793300000000 } from '../src/database/migrations/1793300000000-RequireProductCategory.js';
import { CreateOperationsOpening1793400000000 } from '../src/database/migrations/1793400000000-CreateOperationsOpening.js';
import { CreateDailyInventory1793500000000 } from '../src/database/migrations/1793500000000-CreateDailyInventory.js';
import { CreateTableVisits1793600000000 } from '../src/database/migrations/1793600000000-CreateTableVisits.js';
import { CreateLocalOrders1793700000000 } from '../src/database/migrations/1793700000000-CreateLocalOrders.js';
import { OrderLifecycle1793800000000 } from '../src/database/migrations/1793800000000-OrderLifecycle.js';
import { CreateSettlements1793900000000 } from '../src/database/migrations/1793900000000-CreateSettlements.js';
import { CreateCashPayments1794000000000 } from '../src/database/migrations/1794000000000-CreateCashPayments.js';
import { CreateTransferReceipts1794100000000 } from '../src/database/migrations/1794100000000-CreateTransferReceipts.js';
import { CreateDeliveryCoverage1794200000000 } from '../src/database/migrations/1794200000000-CreateDeliveryCoverage.js';
import { DeliveryOrders1794300000000 } from '../src/database/migrations/1794300000000-DeliveryOrders.js';
import { DeliveryFulfillment1794400000000 } from '../src/database/migrations/1794400000000-DeliveryFulfillment.js';
import { CancellationRequests1794500000000 } from '../src/database/migrations/1794500000000-CancellationRequests.js';
import { ExecuteRefunds1794600000000 } from '../src/database/migrations/1794600000000-ExecuteRefunds.js';
import { PointsProgram1794700000000 } from '../src/database/migrations/1794700000000-PointsProgram.js';
import { LocalRewards1794800000000 } from '../src/database/migrations/1794800000000-LocalRewards.js';
import { CashRegisterClosures1794900000000 } from '../src/database/migrations/1794900000000-CashRegisterClosures.js';
import { OperatingDayClosures1795000000000 } from '../src/database/migrations/1795000000000-OperatingDayClosures.js';
import { PasswordRecovery1795100000000 } from '../src/database/migrations/1795100000000-PasswordRecovery.js';
import { DeliveryPush1795200000000 } from '../src/database/migrations/1795200000000-DeliveryPush.js';
import { ClientOpenedVisits1795300000000 } from '../src/database/migrations/1795300000000-ClientOpenedVisits.js';
import { BillRequests1795400000000 } from '../src/database/migrations/1795400000000-BillRequests.js';
import { StaffOrders1795410000000 } from '../src/database/migrations/1795410000000-StaffOrders.js';
import { PushNotifications1795420000000 } from '../src/database/migrations/1795420000000-PushNotifications.js';
import { BusinessExpenses1795600000000 } from '../src/database/migrations/1795600000000-BusinessExpenses.js';
import { DeliveryPushWorker } from '../src/delivery/delivery-push.worker.js';
import { hashAccessSecret } from '../src/guest-sessions/guest-sessions.service.js';

// Opt-in only: connects to the `postgres` maintenance database to CREATE a disposable database.
// Credentials come from the process environment; never targets the development database.
if (process.env.CI && process.env.RUN_POSTGRES_E2E !== '1') {
  throw new Error('CI debe ejecutar las pruebas E2E con PostgreSQL.');
}
describe.skipIf(process.env.RUN_POSTGRES_E2E !== '1')(
  'Admin finance against isolated PostgreSQL',
  () => {
    let app: INestApplication;
    let control: DataSource;
    let db: DataSource;
    let created = false;
    const databaseName = `mp_finance_test_${randomUUID().replaceAll('-', '')}`;
    const tokens: Record<string, string> = {};
    const users: Record<string, string> = {};
    let clientId: string;
    const http = () => app.getHttpServer();
    const auth = (token: string) => `Bearer ${token}`;

    beforeAll(async () => {
      const env = {
        DB_HOST: process.env.DB_HOST ?? 'localhost',
        DB_PORT: process.env.DB_PORT ?? '5432',
        DB_USERNAME: process.env.DB_USERNAME ?? '',
        DB_PASSWORD: process.env.DB_PASSWORD ?? '',
        NODE_ENV: 'test',
        DB_NAME: databaseName,
        DB_LOGGING: 'false',
        DB_TLS: 'false',
        SWAGGER_ENABLED: 'true',
        PASSWORD_RECOVERY_ENABLED: 'false',
        TRANSFER_PAYMENTS_ENABLED: 'false',
        JWT_ACCESS_SECRET: 'postgres-test-secret-at-least-32-bytes-long',
        CORS_ORIGINS: '',
      };
      const options = createDatabaseOptions(env);
      control = new DataSource({
        ...options,
        database: 'postgres',
        entities: [],
        migrations: [],
      });
      await control.initialize();
      await control.query(`CREATE DATABASE "${databaseName}"`);
      created = true;
      // A UTC server proves business dates come from the operations zone, not the session zone.
      await control.query(
        `ALTER DATABASE "${databaseName}" SET timezone TO 'UTC'`,
      );
      db = new DataSource({
        ...options,
        migrations: [
          CreateCatalogTables1792080000000,
          CreateIdentityTables1792340000000,
          CreatePermissionsAndAudit1792600000000,
          AllowUncategorizedProducts1793200000000,
          RequireProductCategory1793300000000,
          CreateOperationsOpening1793400000000,
          CreateDailyInventory1793500000000,
          CreateTableVisits1793600000000,
          CreateLocalOrders1793700000000,
          OrderLifecycle1793800000000,
          CreateSettlements1793900000000,
          CreateCashPayments1794000000000,
          CreateTransferReceipts1794100000000,
          CreateDeliveryCoverage1794200000000,
          DeliveryOrders1794300000000,
          DeliveryFulfillment1794400000000,
          CancellationRequests1794500000000,
          ExecuteRefunds1794600000000,
          PointsProgram1794700000000,
          LocalRewards1794800000000,
          CashRegisterClosures1794900000000,
          OperatingDayClosures1795000000000,
          PasswordRecovery1795100000000,
          DeliveryPush1795200000000,
          ClientOpenedVisits1795300000000,
          BillRequests1795400000000,
          StaffOrders1795410000000,
          PushNotifications1795420000000,
          BusinessExpenses1795600000000,
        ],
      });
      await db.initialize();
      await db.runMigrations();
      // Empty-database down/up check for the expenses migration.
      await db.undoLastMigration();
      await db.runMigrations();
      for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
      expect((await db.driver.createSchemaBuilder().log()).upQueries).toEqual(
        [],
      );
      const { AppModule } = await import('../src/app.module.js');
      const module = await Test.createTestingModule({ imports: [AppModule] })
        .overrideProvider(DataSource)
        .useValue(db)
        .overrideProvider(DeliveryPushWorker)
        .useValue({})
        .overrideProvider(PasswordRecoveryMailer)
        .useValue({ send() {} })
        .overrideProvider(ReceiptStorageService)
        .useValue({ prefix: 'test/receipts/' })
        .compile();
      app = module.createNestApplication({ logger: false });
      configureApp(app);
      await app.init();
      await forEachSequential(['admin', 'worker', 'client'], async (role) => {
        const [user] = await db.query(
          `INSERT INTO usuario (id_rol,correo_normalizado,password_hash)
           SELECT id_rol,$2,'test-unused-password-hash' FROM rol WHERE codigo=$1 RETURNING id_usuario`,
          [role, `${role}@finance.test.invalid`],
        );
        users[role] = user.id_usuario;
        await db.query(
          `INSERT INTO perfil (id_usuario,nombres) VALUES ($1,$2)`,
          [user.id_usuario, `Usuario ${role}`],
        );
        if (role === 'client') {
          const [client] = await db.query(
            `INSERT INTO cliente (id_usuario) VALUES ($1) RETURNING id_cliente`,
            [user.id_usuario],
          );
          clientId = client.id_cliente;
        }
        const [session] = await db.query(
          `INSERT INTO sesion_usuario (id_usuario,refresh_hash,expira_en) VALUES ($1,$2,now()+interval '1 day') RETURNING id_sesion_usuario`,
          [user.id_usuario, hashAccessSecret(randomUUID())],
        );
        tokens[role] = await app.get(JwtService).signAsync({
          sub: user.id_usuario,
          sid: session.id_sesion_usuario,
          av: 0,
        });
      });
    }, 60000);

    afterAll(async () => {
      try {
        if (app) await app.close();
      } finally {
        if (db?.isInitialized) await db.destroy();
        if (control?.isInitialized) {
          if (created) {
            await control.query(
              'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND pid<>pg_backend_pid()',
              [databaseName],
            );
            await control.query(`DROP DATABASE "${databaseName}"`);
          }
          await control.destroy();
        }
        vi.unstubAllEnvs();
      }
    }, 30000);

    let keyCounter = 0;
    const createExpense = (
      body: Record<string, unknown>,
      token = tokens.admin,
      key = `expense-${++keyCounter}`,
    ) =>
      request(http())
        .post('/api/v1/admin/expenses')
        .set('Authorization', auth(token))
        .set('Idempotency-Key', key)
        .send(body);
    const voidExpense = (
      id: string,
      body: Record<string, unknown>,
      key = `void-${++keyCounter}`,
      token = tokens.admin,
    ) =>
      request(http())
        .post(`/api/v1/admin/expenses/${id}/void`)
        .set('Authorization', auth(token))
        .set('Idempotency-Key', key)
        .send(body);
    const summary = (query: string, token = tokens.admin) =>
      request(http())
        .get(`/api/v1/admin/finance/summary?${query}`)
        .set('Authorization', auth(token));
    const messageOf = (body: { message: string | string[] }) =>
      [body.message].flat().join(' ');

    describe('expenses', () => {
      it('creates an expense, audits it and lists it', async () => {
        const created = await createExpense({
          category: 'insumos',
          amountCents: 1250,
          date: '2026-01-15',
          description: '  Compra de mariscos  ',
        }).expect(201);
        expect(created.body).toMatchObject({
          category: 'insumos',
          amountCents: 1250,
          date: '2026-01-15',
          description: 'Compra de mariscos',
          status: 'active',
          recordedBy: { id: users.admin, name: 'Usuario admin' },
          voidedAt: null,
          voidReason: null,
        });
        expect(created.body.id).toMatch(/^[0-9a-f-]{36}$/);
        const [audit] = await db.query(
          `SELECT actor_usuario_id, evento, detalle FROM auditoria WHERE recurso_tipo='gasto' AND recurso_id=$1`,
          [created.body.id],
        );
        expect(audit).toMatchObject({
          actor_usuario_id: users.admin,
          evento: 'expense.created',
          detalle: {
            category: 'insumos',
            amountCents: 1250,
            date: '2026-01-15',
          },
        });
        const list = await request(http())
          .get('/api/v1/admin/expenses?from=2026-01-15&to=2026-01-15')
          .set('Authorization', auth(tokens.admin))
          .expect(200);
        expect(list.body).toMatchObject({ total: 1, page: 1, limit: 20 });
        expect(list.body.items[0]).toEqual(created.body);
      });

      it('accepts an expense without description', async () => {
        const created = await createExpense({
          category: 'otros',
          amountCents: 1,
          date: '2026-01-16',
        }).expect(201);
        expect(created.body.description).toBeNull();
      });

      it('replays the same Idempotency-Key and rejects it with another body', async () => {
        const body = {
          category: 'servicios',
          amountCents: 4500,
          date: '2026-01-17',
        };
        const first = await createExpense(
          body,
          tokens.admin,
          'replay-key',
        ).expect(201);
        const second = await createExpense(
          body,
          tokens.admin,
          'replay-key',
        ).expect(201);
        expect(second.body).toEqual(first.body);
        const [{ count }] = await db.query(
          `SELECT count(*)::int AS count FROM gasto WHERE fecha='2026-01-17'`,
        );
        expect(count).toBe(1);
        const conflict = await createExpense(
          { ...body, amountCents: 4600 },
          tokens.admin,
          'replay-key',
        ).expect(409);
        expect(messageOf(conflict.body)).toContain('Idempotency-Key');
      });

      it('requires an Idempotency-Key on writes', async () => {
        await request(http())
          .post('/api/v1/admin/expenses')
          .set('Authorization', auth(tokens.admin))
          .send({ category: 'otros', amountCents: 100, date: '2026-01-18' })
          .expect(400);
      });

      it.each([
        [
          { category: 'comida', amountCents: 100, date: '2026-01-18' },
          'categoría',
        ],
        [{ category: 'otros', amountCents: 0, date: '2026-01-18' }, 'monto'],
        [{ category: 'otros', amountCents: -5, date: '2026-01-18' }, 'monto'],
        [{ category: 'otros', amountCents: 10.5, date: '2026-01-18' }, 'monto'],
        [
          { category: 'otros', amountCents: '100', date: '2026-01-18' },
          'monto',
        ],
        [{ category: 'otros', amountCents: 100, date: '2026-02-30' }, 'fecha'],
        [{ category: 'otros', amountCents: 100, date: '18/01/2026' }, 'fecha'],
        [
          {
            category: 'otros',
            amountCents: 100,
            date: '2026-01-18',
            description: 'x'.repeat(501),
          },
          'descripción',
        ],
        [{ amountCents: 100, date: '2026-01-18' }, 'categoría'],
        [
          { category: 'otros', amountCents: 100, date: '2026-01-18', extra: 1 },
          'extra',
        ],
      ])('rejects invalid expense %j', async (body, hint) => {
        const response = await createExpense(body).expect(400);
        expect(messageOf(response.body)).toContain(hint);
      });

      it('rejects an expense dated in the future of the business day', async () => {
        const [{ tomorrow }] = await db.query(
          `SELECT (timezone('America/Guayaquil', clock_timestamp())::date + 1)::text AS tomorrow`,
        );
        const response = await createExpense({
          category: 'otros',
          amountCents: 100,
          date: tomorrow,
        }).expect(400);
        expect(messageOf(response.body)).toBe(
          'La fecha del gasto no puede ser posterior a la fecha operativa actual.',
        );
      });

      it('voids an expense once, audits it and keeps it listed', async () => {
        const created = await createExpense({
          category: 'mantenimiento',
          amountCents: 3000,
          date: '2026-01-20',
        }).expect(201);
        const voided = await voidExpense(
          created.body.id,
          { reason: '  Registro duplicado  ' },
          'void-once',
        ).expect(200);
        expect(voided.body).toMatchObject({
          id: created.body.id,
          status: 'voided',
          voidReason: 'Registro duplicado',
          voidedBy: { id: users.admin, name: 'Usuario admin' },
        });
        expect(voided.body.voidedAt).toEqual(expect.any(String));
        const replay = await voidExpense(
          created.body.id,
          { reason: '  Registro duplicado  ' },
          'void-once',
        ).expect(200);
        expect(replay.body).toEqual(voided.body);
        const again = await voidExpense(created.body.id, {
          reason: 'Otra vez',
        }).expect(409);
        expect(messageOf(again.body)).toBe('El gasto ya está anulado.');
        const [audit] = await db.query(
          `SELECT evento, detalle FROM auditoria WHERE recurso_tipo='gasto' AND recurso_id=$1 AND evento='expense.voided'`,
          [created.body.id],
        );
        expect(audit.detalle).toMatchObject({ reason: 'Registro duplicado' });
        const list = await request(http())
          .get('/api/v1/admin/expenses?from=2026-01-20&to=2026-01-20')
          .set('Authorization', auth(tokens.admin))
          .expect(200);
        expect(list.body.items).toEqual([voided.body]);
      });

      it('rejects invalid void requests', async () => {
        await voidExpense(randomUUID(), { reason: 'No existe' }).expect(404);
        await request(http())
          .post('/api/v1/admin/expenses/not-a-uuid/void')
          .set('Authorization', auth(tokens.admin))
          .set('Idempotency-Key', 'void-bad-id')
          .send({ reason: 'x' })
          .expect(400);
        const created = await createExpense({
          category: 'otros',
          amountCents: 50,
          date: '2026-01-21',
        }).expect(201);
        const blank = await voidExpense(created.body.id, {
          reason: '   ',
        }).expect(400);
        expect(messageOf(blank.body)).toContain('motivo');
        await voidExpense(created.body.id, {}).expect(400);
        await voidExpense(created.body.id, { reason: 'y'.repeat(501) }).expect(
          400,
        );
      });

      it('protects stored expenses from deletion and amount changes', async () => {
        const created = await createExpense({
          category: 'otros',
          amountCents: 75,
          date: '2026-01-22',
        }).expect(201);
        await expect(
          db.query(`DELETE FROM gasto WHERE id_gasto=$1`, [created.body.id]),
        ).rejects.toThrow();
        await expect(
          db.query(`UPDATE gasto SET monto_ctvs=1 WHERE id_gasto=$1`, [
            created.body.id,
          ]),
        ).rejects.toThrow();
      });

      it('filters by category and range, paginates and orders by date desc', async () => {
        await forEachSequential(
          ['2026-01-05', '2026-01-07', '2026-01-06'],
          async (date) => {
            await createExpense({
              category: 'arriendo',
              amountCents: 10000,
              date,
            }).expect(201);
          },
        );
        const page1 = await request(http())
          .get(
            '/api/v1/admin/expenses?category=arriendo&from=2026-01-05&to=2026-01-07&page=1&limit=2',
          )
          .set('Authorization', auth(tokens.admin))
          .expect(200);
        expect(page1.body).toMatchObject({ total: 3, page: 1, limit: 2 });
        expect(
          page1.body.items.map((item: { date: string }) => item.date),
        ).toEqual(['2026-01-07', '2026-01-06']);
        const page2 = await request(http())
          .get(
            '/api/v1/admin/expenses?category=arriendo&from=2026-01-05&to=2026-01-07&page=2&limit=2',
          )
          .set('Authorization', auth(tokens.admin))
          .expect(200);
        expect(
          page2.body.items.map((item: { date: string }) => item.date),
        ).toEqual(['2026-01-05']);
        const narrow = await request(http())
          .get('/api/v1/admin/expenses?from=2026-01-06&to=2026-01-06')
          .set('Authorization', auth(tokens.admin))
          .expect(200);
        expect(narrow.body.total).toBe(1);
        const inverted = await request(http())
          .get('/api/v1/admin/expenses?from=2026-01-07&to=2026-01-05')
          .set('Authorization', auth(tokens.admin))
          .expect(400);
        expect(messageOf(inverted.body)).toBe(
          'La fecha inicial no puede ser posterior a la fecha final.',
        );
        await request(http())
          .get('/api/v1/admin/expenses?category=comida')
          .set('Authorization', auth(tokens.admin))
          .expect(400);
        await request(http())
          .get('/api/v1/admin/expenses?limit=101')
          .set('Authorization', auth(tokens.admin))
          .expect(400);
      });
    });

    describe('permissions', () => {
      it('grants finance permissions to the admin role only', async () => {
        const rows = await db.query(
          `SELECT r.codigo AS role, p.codigo AS permission FROM rol_permiso rp
           JOIN rol r ON r.id_rol=rp.id_rol JOIN permiso p ON p.id_permiso=rp.id_permiso
           WHERE p.codigo LIKE 'finance.%' ORDER BY 1,2`,
        );
        expect(rows).toEqual([
          { role: 'admin', permission: 'finance.manage' },
          { role: 'admin', permission: 'finance.read' },
        ]);
      });

      it.each(['worker', 'client'])('returns 403 to %s', async (role) => {
        await createExpense(
          { category: 'otros', amountCents: 100, date: '2026-01-23' },
          tokens[role],
        ).expect(403);
        await request(http())
          .get('/api/v1/admin/expenses')
          .set('Authorization', auth(tokens[role]))
          .expect(403);
        await voidExpense(
          randomUUID(),
          { reason: 'x' },
          undefined,
          tokens[role],
        ).expect(403);
        await summary('from=2026-03-02&to=2026-03-10', tokens[role]).expect(
          403,
        );
      });

      it('returns 401 without a token', async () => {
        await request(http())
          .post('/api/v1/admin/expenses')
          .set('Idempotency-Key', 'anon')
          .send({ category: 'otros', amountCents: 100, date: '2026-01-23' })
          .expect(401);
        await request(http()).get('/api/v1/admin/expenses').expect(401);
        await request(http())
          .post(`/api/v1/admin/expenses/${randomUUID()}/void`)
          .send({ reason: 'x' })
          .expect(401);
        await request(http())
          .get('/api/v1/admin/finance/summary?from=2026-03-02&to=2026-03-10')
          .expect(401);
      });
    });

    describe('summary', () => {
      let cajaId: string;
      let accountId: string;
      const days: Record<string, string> = {};
      let productCounter = 0;
      let referenceCounter = 0;

      async function operatingDay(date: string) {
        const [day] = await db.query(
          `INSERT INTO jornada_operativa (fecha_operativa,abierta_por,estado) VALUES ($1,$2,'open') RETURNING id_jornada`,
          [date, users.admin],
        );
        days[date] = day.id_jornada;
        return day.id_jornada as string;
      }

      async function settlement(amount: number, resolution: string) {
        const [row] = await db.query(
          `INSERT INTO liquidacion (id_cuenta,id_caja,estado,productos_ctvs,envio_ctvs,total_ctvs,creada_por,cerrada_en,cerrada_por,resolucion)
           VALUES ($1,$2,'settled',$3,0,$3,$4,now(),$4,$5) RETURNING id_liquidacion`,
          [accountId, cajaId, amount, users.worker, resolution],
        );
        return row.id_liquidacion as string;
      }

      async function cashPayment(amount: number, at: string) {
        const settlementId = await settlement(amount, 'cash');
        const [row] = await db.query(
          `INSERT INTO pago (id_liquidacion,metodo,estado,importe_ctvs,recibido_ctvs,cambio_ctvs,registrado_usuario,creado_en)
           VALUES ($1,'cash','confirmed',$2,$2,0,$3,$4) RETURNING id_pago`,
          [settlementId, amount, users.worker, at],
        );
        return row.id_pago as string;
      }

      async function transferPayment(
        amount: number,
        submittedAt: string,
        decision: { status: 'confirmed' | 'rejected'; at: string } | null,
      ) {
        const settlementId = await settlement(amount, 'transfer');
        const [row] = await db.query(
          `INSERT INTO pago (id_liquidacion,metodo,estado,importe_ctvs,registrado_usuario,pagador_cliente,creado_en,
             verificado_por,verificado_en,operacion_bancaria_confirmada,motivo_rechazo)
           VALUES ($1,'transfer',$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id_pago`,
          [
            settlementId,
            decision?.status ?? 'pendingVerification',
            amount,
            users.worker,
            clientId,
            submittedAt,
            decision ? users.admin : null,
            decision?.at ?? null,
            decision?.status === 'confirmed'
              ? `OP-${++referenceCounter}`
              : null,
            decision?.status === 'rejected' ? 'Comprobante ilegible' : null,
          ],
        );
        return row.id_pago as string;
      }

      async function order(
        dayId: string,
        status: string,
        items: Array<{ name: string; quantity: number; priceCents: number }>,
      ) {
        const [orderRow] = await db.query(
          `INSERT INTO pedido (id_jornada,id_cuenta,actor_usuario,modalidad,estado)
           VALUES ($1,$2,$3,'delivery',$4) RETURNING id_pedido`,
          [dayId, accountId, users.worker, status],
        );
        const total = items.reduce(
          (sum, item) => sum + item.quantity * item.priceCents,
          0,
        );
        const [version] = await db.query(
          `INSERT INTO version_pedido (id_pedido,numero,estado,total_productos_ctvs) VALUES ($1,1,'current',$2) RETURNING id_version`,
          [orderRow.id_pedido, total],
        );
        await forEachSequential(items, async (item) => {
          const productId = await product(item.name, item.priceCents);
          await db.query(
            `INSERT INTO detalle_pedido (id_version,id_producto,cantidad,precio_unitario_ctvs,controla_stock_snapshot)
             VALUES ($1,$2,$3,$4,false)`,
            [version.id_version, productId, item.quantity, item.priceCents],
          );
        });
        return {
          orderId: orderRow.id_pedido as string,
          versionId: version.id_version as string,
        };
      }

      const products: Record<string, string> = {};
      async function product(name: string, priceCents: number) {
        if (products[name]) return products[name];
        const [category] = await db.query(
          `INSERT INTO categoria(nombre,nombre_normalizado) VALUES ($1,$1) RETURNING id_categoria`,
          [`finanzas ${++productCounter}`],
        );
        const [row] = await db.query(
          `INSERT INTO producto(id_categoria,sku,nombre,precio_ctvs,controla_inventario) VALUES ($1,$2,$3,$4,false) RETURNING id_producto`,
          [category.id_categoria, `fin-${productCounter}`, name, priceCents],
        );
        products[name] = row.id_producto;
        return row.id_producto as string;
      }

      async function completedRefund(
        paymentId: string,
        amount: number,
        executedAt: string,
      ) {
        const { orderId, versionId } = await order(
          days['2026-03-02'],
          'cancelled',
          [{ name: 'Producto devuelto', quantity: 1, priceCents: amount }],
        );
        const [cancellation] = await db.query(
          `INSERT INTO solicitud_cancelacion (id_pedido,id_version,estado_pedido,estado,motivo,actor_usuario,decidida_por,decidida_en)
           VALUES ($1,$2,'preparing','approved','Cliente canceló',$3,$4,$5) RETURNING id_solicitud`,
          [orderId, versionId, users.worker, users.admin, executedAt],
        );
        await db.query(
          `INSERT INTO devolucion (id_solicitud,id_pago,id_pedido,importe_ctvs,estado,autorizada_por,metodo,ejecutada_por,ejecutada_en,referencia_bancaria)
           VALUES ($1,$2,$3,$4,'completed',$5,'transfer',$5,$6,$7)`,
          [
            cancellation.id_solicitud,
            paymentId,
            orderId,
            amount,
            users.admin,
            executedAt,
            `DEV-${++referenceCounter}`,
          ],
        );
      }

      beforeAll(async () => {
        await forEachSequential(
          ['2026-02-25', '2026-03-02', '2026-03-04', '2026-03-10'],
          (date) => operatingDay(date),
        );
        const [caja] = await db.query(
          `INSERT INTO caja (id_jornada,monto_inicial_ctvs,abierta_por) VALUES ($1,0,$2) RETURNING id_caja`,
          [days['2026-03-02'], users.admin],
        );
        cajaId = caja.id_caja;
        const [account] = await db.query(
          `INSERT INTO cuenta_consumo (id_cliente,id_participante,id_jornada,modalidad) VALUES ($1,NULL,$2,'delivery') RETURNING id_cuenta`,
          [clientId, days['2026-03-02']],
        );
        accountId = account.id_cuenta;

        // February: a late-night cash payment that is still Feb 28 in Guayaquil (UTC already March 1).
        await cashPayment(600, '2026-02-28T23:00:00-05:00');
        // Monday 2026-03-02.
        await cashPayment(1000, '2026-03-02T23:30:00-05:00');
        const transferA = await transferPayment(
          2500,
          '2026-03-01T20:00:00-05:00',
          {
            status: 'confirmed',
            at: '2026-03-02T09:00:00-05:00',
          },
        );
        await transferPayment(9999, '2026-03-02T10:00:00-05:00', null);
        await transferPayment(8888, '2026-03-02T11:00:00-05:00', {
          status: 'rejected',
          at: '2026-03-02T12:00:00-05:00',
        });
        // Wednesday 2026-03-04.
        await cashPayment(2000, '2026-03-04T12:00:00-05:00');
        // 21:00 local is already March 5 in UTC.
        await completedRefund(transferA, 500, '2026-03-04T21:00:00-05:00');
        // Tuesday 2026-03-10 (next ISO week).
        await transferPayment(4000, '2026-03-10T08:00:00-05:00', {
          status: 'confirmed',
          at: '2026-03-10T10:00:00-05:00',
        });
        // Just after the range: 00:30 local on March 11 (05:30 UTC).
        await cashPayment(7777, '2026-03-11T00:30:00-05:00');

        await forEachSequential(
          [
            { category: 'arriendo', amountCents: 5000, date: '2026-02-25' },
            { category: 'insumos', amountCents: 300, date: '2026-03-02' },
            { category: 'sueldos', amountCents: 1200, date: '2026-03-04' },
            { category: 'servicios', amountCents: 800, date: '2026-03-10' },
          ],
          async (body) => {
            await createExpense(body).expect(201);
          },
        );
        const voidable = await createExpense({
          category: 'otros',
          amountCents: 700,
          date: '2026-03-04',
        }).expect(201);
        await voidExpense(voidable.body.id, {
          reason: 'Error de registro',
        }).expect(200);

        const edited = await order(days['2026-03-02'], 'delivered', [
          { name: 'Ceviche', quantity: 2, priceCents: 1000 },
          { name: 'Chifles', quantity: 1, priceCents: 500 },
        ]);
        // A replaced version of the same order must not count as sold.
        const [replaced] = await db.query(
          `INSERT INTO version_pedido (id_pedido,numero,estado,total_productos_ctvs) VALUES ($1,2,'superseded',18000) RETURNING id_version`,
          [edited.orderId],
        );
        await db.query(
          `INSERT INTO detalle_pedido (id_version,id_producto,cantidad,precio_unitario_ctvs,controla_stock_snapshot) VALUES ($1,$2,9,2000,false)`,
          [replaced.id_version, await product('Pulpo', 2000)],
        );
        await order(days['2026-03-04'], 'delivered', [
          { name: 'Ceviche', quantity: 1, priceCents: 1000 },
          { name: 'Encebollado', quantity: 3, priceCents: 700 },
          { name: 'Limonada', quantity: 1, priceCents: 300 },
          { name: 'Cola', quantity: 1, priceCents: 200 },
          { name: 'Agua', quantity: 1, priceCents: 100 },
        ]);
        await order(days['2026-03-04'], 'ready', [
          { name: 'Langosta', quantity: 5, priceCents: 9000 },
        ]);
        await order(days['2026-02-25'], 'delivered', [
          { name: 'Agua', quantity: 50, priceCents: 100 },
        ]);
      }, 30000);

      it('computes totals, daily series, categories and top products', async () => {
        const response = await summary(
          'from=2026-03-02&to=2026-03-10&groupBy=day',
        ).expect(200);
        expect(response.body.from).toBe('2026-03-02');
        expect(response.body.to).toBe('2026-03-10');
        expect(response.body.currency).toBe('USD');
        expect(response.body.groupBy).toBe('day');
        expect(response.body.totals).toEqual({
          incomeCents: 9000,
          cashIncomeCents: 3000,
          transferIncomeCents: 6500,
          refundsCents: 500,
          expensesCents: 2300,
          netCents: 6700,
          ordersCount: 2,
        });
        expect(response.body.series).toHaveLength(9);
        const byPeriod = Object.fromEntries(
          response.body.series.map(
            (point: { period: string }) => [point.period, point] as const,
          ),
        );
        expect(byPeriod['2026-03-02']).toEqual({
          period: '2026-03-02',
          incomeCents: 3500,
          expensesCents: 300,
          netCents: 3200,
        });
        expect(byPeriod['2026-03-03']).toEqual({
          period: '2026-03-03',
          incomeCents: 0,
          expensesCents: 0,
          netCents: 0,
        });
        expect(byPeriod['2026-03-04']).toEqual({
          period: '2026-03-04',
          incomeCents: 1500,
          expensesCents: 1200,
          netCents: 300,
        });
        expect(byPeriod['2026-03-10']).toEqual({
          period: '2026-03-10',
          incomeCents: 4000,
          expensesCents: 800,
          netCents: 3200,
        });
        expect(response.body.expensesByCategory).toEqual([
          { category: 'sueldos', amountCents: 1200 },
          { category: 'servicios', amountCents: 800 },
          { category: 'insumos', amountCents: 300 },
        ]);
        expect(response.body.topProducts).toEqual([
          {
            productId: products.Ceviche,
            name: 'Ceviche',
            quantity: 3,
            revenueCents: 3000,
          },
          {
            productId: products.Encebollado,
            name: 'Encebollado',
            quantity: 3,
            revenueCents: 2100,
          },
          {
            productId: products.Chifles,
            name: 'Chifles',
            quantity: 1,
            revenueCents: 500,
          },
          {
            productId: products.Limonada,
            name: 'Limonada',
            quantity: 1,
            revenueCents: 300,
          },
          {
            productId: products.Cola,
            name: 'Cola',
            quantity: 1,
            revenueCents: 200,
          },
        ]);
      });

      it('defaults to daily buckets', async () => {
        const response = await summary('from=2026-03-02&to=2026-03-03').expect(
          200,
        );
        expect(response.body.groupBy).toBe('day');
        expect(
          response.body.series.map((p: { period: string }) => p.period),
        ).toEqual(['2026-03-02', '2026-03-03']);
      });

      it('groups by ISO week starting on Monday', async () => {
        const response = await summary(
          'from=2026-03-02&to=2026-03-10&groupBy=week',
        ).expect(200);
        expect(response.body.series).toEqual([
          {
            period: '2026-03-02',
            incomeCents: 5000,
            expensesCents: 1500,
            netCents: 3500,
          },
          {
            period: '2026-03-09',
            incomeCents: 4000,
            expensesCents: 800,
            netCents: 3200,
          },
        ]);
      });

      it('groups by month using the business time zone', async () => {
        const response = await summary(
          'from=2026-02-01&to=2026-03-31&groupBy=month',
        ).expect(200);
        expect(response.body.series).toEqual([
          {
            period: '2026-02-01',
            incomeCents: 600,
            expensesCents: 5000,
            netCents: -4400,
          },
          {
            period: '2026-03-01',
            incomeCents: 16777,
            expensesCents: 2300,
            netCents: 14477,
          },
        ]);
        expect(response.body.totals).toMatchObject({
          incomeCents: 17377,
          expensesCents: 7300,
          netCents: 10077,
          ordersCount: 3,
        });
        expect(response.body.topProducts[0]).toMatchObject({
          name: 'Agua',
          quantity: 51,
          revenueCents: 5100,
        });
      });

      it('returns zeroed totals for an empty range', async () => {
        const response = await summary('from=2025-06-01&to=2025-06-01').expect(
          200,
        );
        expect(response.body.totals).toEqual({
          incomeCents: 0,
          cashIncomeCents: 0,
          transferIncomeCents: 0,
          refundsCents: 0,
          expensesCents: 0,
          netCents: 0,
          ordersCount: 0,
        });
        expect(response.body.series).toEqual([
          {
            period: '2025-06-01',
            incomeCents: 0,
            expensesCents: 0,
            netCents: 0,
          },
        ]);
        expect(response.body.expensesByCategory).toEqual([]);
        expect(response.body.topProducts).toEqual([]);
      });

      it.each([
        [
          'from=2026-03-10&to=2026-03-02',
          'La fecha inicial no puede ser posterior a la fecha final.',
        ],
        [
          'from=2025-01-01&to=2026-01-02',
          'El rango no puede superar 366 días.',
        ],
        ['to=2026-03-10', 'from'],
        ['from=2026-03-02', 'to'],
        ['from=2026-02-30&to=2026-03-02', 'from'],
        ['from=2026-03-02&to=2026-03-10&groupBy=year', 'groupBy'],
      ])('rejects invalid range %s', async (query, hint) => {
        const response = await summary(query).expect(400);
        expect(messageOf(response.body)).toContain(hint);
      });

      it('accepts a range of exactly 366 days', async () => {
        await summary('from=2024-01-01&to=2024-12-31&groupBy=month').expect(
          200,
        );
      });
    });
  },
);
