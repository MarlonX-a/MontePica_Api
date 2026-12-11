import 'reflect-metadata';
import { type INestApplication } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { DataSource, type MigrationInterface } from 'typeorm';
import { vi } from 'vitest';
import { configureApp } from '../../src/app.setup.js';
import { PasswordRecoveryMailer } from '../../src/auth/password-recovery-mailer.js';
import { ReceiptStorageService } from '../../src/common/storage/receipt-storage.service.js';
import { createDatabaseOptions } from '../../src/database/database.options.js';
import { CreateCatalogTables1792080000000 } from '../../src/database/migrations/1792080000000-CreateCatalogTables.js';
import { CreateIdentityTables1792340000000 } from '../../src/database/migrations/1792340000000-CreateIdentityTables.js';
import { CreatePermissionsAndAudit1792600000000 } from '../../src/database/migrations/1792600000000-CreatePermissionsAndAudit.js';
import { AllowUncategorizedProducts1793200000000 } from '../../src/database/migrations/1793200000000-AllowUncategorizedProducts.js';
import { RequireProductCategory1793300000000 } from '../../src/database/migrations/1793300000000-RequireProductCategory.js';
import { CreateOperationsOpening1793400000000 } from '../../src/database/migrations/1793400000000-CreateOperationsOpening.js';
import { CreateDailyInventory1793500000000 } from '../../src/database/migrations/1793500000000-CreateDailyInventory.js';
import { CreateTableVisits1793600000000 } from '../../src/database/migrations/1793600000000-CreateTableVisits.js';
import { CreateLocalOrders1793700000000 } from '../../src/database/migrations/1793700000000-CreateLocalOrders.js';
import { OrderLifecycle1793800000000 } from '../../src/database/migrations/1793800000000-OrderLifecycle.js';
import { CreateSettlements1793900000000 } from '../../src/database/migrations/1793900000000-CreateSettlements.js';
import { CreateCashPayments1794000000000 } from '../../src/database/migrations/1794000000000-CreateCashPayments.js';
import { CreateTransferReceipts1794100000000 } from '../../src/database/migrations/1794100000000-CreateTransferReceipts.js';
import { CreateDeliveryCoverage1794200000000 } from '../../src/database/migrations/1794200000000-CreateDeliveryCoverage.js';
import { DeliveryOrders1794300000000 } from '../../src/database/migrations/1794300000000-DeliveryOrders.js';
import { DeliveryFulfillment1794400000000 } from '../../src/database/migrations/1794400000000-DeliveryFulfillment.js';
import { CancellationRequests1794500000000 } from '../../src/database/migrations/1794500000000-CancellationRequests.js';
import { ExecuteRefunds1794600000000 } from '../../src/database/migrations/1794600000000-ExecuteRefunds.js';
import { PointsProgram1794700000000 } from '../../src/database/migrations/1794700000000-PointsProgram.js';
import { LocalRewards1794800000000 } from '../../src/database/migrations/1794800000000-LocalRewards.js';
import { CashRegisterClosures1794900000000 } from '../../src/database/migrations/1794900000000-CashRegisterClosures.js';
import { OperatingDayClosures1795000000000 } from '../../src/database/migrations/1795000000000-OperatingDayClosures.js';
import { PasswordRecovery1795100000000 } from '../../src/database/migrations/1795100000000-PasswordRecovery.js';
import { DeliveryPush1795200000000 } from '../../src/database/migrations/1795200000000-DeliveryPush.js';
import { ClientOpenedVisits1795300000000 } from '../../src/database/migrations/1795300000000-ClientOpenedVisits.js';
import { BusinessExpenses1795600000000 } from '../../src/database/migrations/1795600000000-BusinessExpenses.js';
import { DeliveryPushWorker } from '../../src/delivery/delivery-push.worker.js';
import { hashAccessSecret } from '../../src/guest-sessions/guest-sessions.service.js';
import { NotificationPushWorker } from '../../src/notifications/notification-push.worker.js';

type MigrationClass = new () => MigrationInterface;

export const baseMigrations: MigrationClass[] = [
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
];

export interface TestClient {
  token: string;
  userId: string;
  clientId: string;
  sessionId: string;
}

export interface PostgresTestApp {
  app: INestApplication;
  db: DataSource;
  http: () => ReturnType<INestApplication['getHttpServer']>;
  auth: (token: string) => string;
  tokens: { admin: string; worker: string };
  users: { admin: string; worker: string };
  dayId: string;
  createClient: (name: string) => Promise<TestClient>;
  close: () => Promise<void>;
}

/**
 * Creates a disposable PostgreSQL database, runs every migration (with an up/down/up check of the
 * newest ones) and boots the API against it. Credentials come only from the process environment;
 * the development database is never touched.
 */
export async function startPostgresApp(
  prefix: string,
  options: { extraMigrations: MigrationClass[] },
): Promise<PostgresTestApp> {
  const databaseName = `${prefix}_${randomUUID().replaceAll('-', '')}`;
  const credentials = Object.fromEntries(
    ['DB_HOST', 'DB_PORT', 'DB_USERNAME', 'DB_PASSWORD'].map((name) => [
      name,
      process.env[name] ?? '',
    ]),
  );
  const env = {
    ...credentials,
    NODE_ENV: 'test',
    DB_NAME: databaseName,
    DB_LOGGING: 'false',
    DB_TLS: 'false',
    SWAGGER_ENABLED: 'true',
    PASSWORD_RECOVERY_ENABLED: 'false',
    TRANSFER_PAYMENTS_ENABLED: 'true',
    S3_REGION: 'us-east-1',
    S3_BUCKET: 'test-bucket',
    S3_ACCESS_KEY_ID: 'test-only-key',
    S3_SECRET_ACCESS_KEY: 'test-only-secret',
    JWT_ACCESS_SECRET: 'postgres-test-secret-at-least-32-bytes-long',
    CORS_ORIGINS: '',
  };
  const dbOptions = createDatabaseOptions(env);
  const control = new DataSource({
    ...dbOptions,
    database: 'postgres',
    entities: [],
    migrations: [],
  });
  await control.initialize();
  await control.query(`CREATE DATABASE "${databaseName}"`);
  // Migraciones posteriores a las de cada especificación, para que el orden siga la marca de tiempo.
  const migrations = [
    ...baseMigrations,
    ...options.extraMigrations,
    BusinessExpenses1795600000000,
  ];
  const db = new DataSource({ ...dbOptions, migrations });
  let app: INestApplication | undefined;
  const close = async () => {
    try {
      if (app) await app.close();
    } finally {
      if (db.isInitialized) await db.destroy();
      await control.query(
        'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname=$1 AND pid<>pg_backend_pid()',
        [databaseName],
      );
      await control.query(`DROP DATABASE "${databaseName}"`);
      await control.destroy();
      vi.unstubAllEnvs();
    }
  };
  try {
    await db.initialize();
    await db.runMigrations();
    // Empty-database down/up check of the migrations under test.
    for (const _ of options.extraMigrations) await db.undoLastMigration();
    await db.runMigrations();
    for (const [key, value] of Object.entries(env)) vi.stubEnv(key, value);
    const schemaDiff = (await db.driver.createSchemaBuilder().log()).upQueries;
    if (schemaDiff.length)
      throw new Error(
        `Las entidades no coinciden con el esquema: ${schemaDiff.map((q) => q.query).join('; ')}`,
      );
    const { AppModule } = await import('../../src/app.module.js');
    const receipts = new Map<string, Buffer>();
    // Push workers stay off: specs drive the queues by hand and never reach Expo.
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(DataSource)
      .useValue(db)
      .overrideProvider(DeliveryPushWorker)
      .useValue({})
      .overrideProvider(NotificationPushWorker)
      .useValue({})
      .overrideProvider(PasswordRecoveryMailer)
      .useValue({ send: () => undefined })
      .overrideProvider(ReceiptStorageService)
      .useValue({
        prefix: 'test/receipts/',
        put: (key: string, body: Buffer) => {
          receipts.set(key, Buffer.from(body));
        },
        get: (key: string) => receipts.get(key),
        delete: (key: string) => {
          receipts.delete(key);
        },
      })
      .compile();
    app = module.createNestApplication({ logger: false });
    configureApp(app);
    await app.init();
    const jwt = app.get(JwtService);
    const createUser = async (role: string, email: string, name: string) => {
      const [user] = await db.query(
        `INSERT INTO usuario (id_rol,correo_normalizado,password_hash)
         SELECT id_rol,$2,'test-unused-password-hash' FROM rol WHERE codigo=$1 RETURNING id_usuario`,
        [role, email],
      );
      await db.query(`INSERT INTO perfil (id_usuario,nombres) VALUES ($1,$2)`, [
        user.id_usuario,
        name,
      ]);
      const [session] = await db.query(
        `INSERT INTO sesion_usuario (id_usuario,refresh_hash,expira_en)
         VALUES ($1,$2,now()+interval '1 day') RETURNING id_sesion_usuario`,
        [user.id_usuario, hashAccessSecret(randomUUID())],
      );
      const token = await jwt.signAsync({
        sub: user.id_usuario,
        sid: session.id_sesion_usuario,
        av: 0,
      });
      return {
        userId: user.id_usuario as string,
        sessionId: session.id_sesion_usuario as string,
        token,
      };
    };
    const admin = await createUser('admin', 'admin@test.invalid', 'Admin');
    const worker = await createUser('worker', 'worker@test.invalid', 'Mesero');
    const [day] = await db.query(
      `INSERT INTO jornada_operativa (fecha_operativa,abierta_por)
       SELECT timezone(zona_horaria,clock_timestamp())::date,$1 FROM configuracion_operativa RETURNING id_jornada`,
      [admin.userId],
    );
    await db.query(
      `INSERT INTO caja(id_jornada,monto_inicial_ctvs,abierta_por) VALUES ($1,0,$2)`,
      [day.id_jornada, admin.userId],
    );
    const createClient = async (name: string): Promise<TestClient> => {
      const user = await createUser(
        'client',
        `${randomUUID()}@test.invalid`,
        name,
      );
      const [client] = await db.query(
        `INSERT INTO cliente (id_usuario) VALUES ($1) RETURNING id_cliente`,
        [user.userId],
      );
      return { ...user, clientId: client.id_cliente };
    };
    const server = app.getHttpServer();
    return {
      app,
      db,
      http: () => server,
      auth: (token) => `Bearer ${token}`,
      tokens: { admin: admin.token, worker: worker.token },
      users: { admin: admin.userId, worker: worker.userId },
      dayId: day.id_jornada,
      createClient,
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}

/** Table-service scenarios built through public routes where they exist and SQL for plain setup. */
export function tableScenarios(ctx: PostgresTestApp) {
  let sequence = 0;
  const next = () => ++sequence;
  const { db, http, auth, tokens, users, dayId } = ctx;

  async function createTable(code: string) {
    const [table] = await db.query(
      `INSERT INTO mesa(codigo) VALUES ($1) RETURNING id_mesa AS id`,
      [code],
    );
    return table.id as string;
  }

  async function openVisit(tableId: string) {
    const response = await request(http())
      .post(`/api/v1/admin/tables/${tableId}/visits`)
      .set('Authorization', auth(tokens.worker))
      .set('Idempotency-Key', `open-visit-${next()}`)
      .expect(201);
    return response.body.id as string;
  }

  /** Inserts a join request; a null QR version marks a request made without scanning the QR. */
  async function requestJoin(
    visitId: string,
    client: TestClient,
    alias: string,
    qrVersion: number | null = null,
  ) {
    const [participant] = await db.query(
      `INSERT INTO participante(id_visita,id_cliente,alias,qr_version_aprobada,solicitada_desde)
       VALUES ($1,$2,$3,$4,$5) RETURNING id_participante AS id`,
      [visitId, client.clientId, alias, qrVersion, client.userId],
    );
    return participant.id as string;
  }

  async function approve(participantId: string) {
    await request(http())
      .post(`/api/v1/admin/participants/${participantId}/approve`)
      .set('Authorization', auth(tokens.worker))
      .set('Idempotency-Key', `approve-${next()}`)
      .expect(200);
    const [account] = await db.query(
      `SELECT id_cuenta AS id FROM cuenta_consumo WHERE id_participante=$1`,
      [participantId],
    );
    return account.id as string;
  }

  async function seatClient(
    visitId: string,
    client: TestClient,
    alias: string,
  ) {
    const participantId = await requestJoin(visitId, client, alias);
    const accountId = await approve(participantId);
    return { participantId, accountId };
  }

  async function createProduct(input: {
    name: string;
    priceCents: number;
    visibleInMenu?: boolean;
    stock?: number;
  }) {
    const id = next();
    const [category] = await db.query(
      `INSERT INTO categoria(nombre,nombre_normalizado) VALUES ($1,$2) RETURNING id_categoria`,
      [`Categoría ${id}`, `categoria ${id}`],
    );
    const tracks = input.stock !== undefined;
    const [product] = await db.query(
      `INSERT INTO producto(id_categoria,sku,nombre,precio_ctvs,controla_inventario,visible_menu)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING id_producto AS id`,
      [
        category.id_categoria,
        `sku-${id}-${randomUUID().slice(0, 8)}`,
        input.name,
        input.priceCents,
        tracks,
        input.visibleInMenu ?? true,
      ],
    );
    if (tracks)
      await db.query(
        `INSERT INTO inventario_diario(id_jornada,id_producto,cantidad_inicial,cantidad_fisica,inicializado_por)
         VALUES ($1,$2,$3,$3,$4)`,
        [dayId, product.id, input.stock, users.admin],
      );
    return product.id as string;
  }

  async function clientOrder(
    visitId: string,
    client: TestClient,
    items: Array<{ productId: string; quantity: number; notes?: string }>,
    notes?: string,
  ) {
    const response = await request(http())
      .post(`/api/v1/visits/${visitId}/orders`)
      .set('Authorization', auth(client.token))
      .set('Idempotency-Key', `client-order-${next()}`)
      .send({ items, ...(notes === undefined ? {} : { notes }) })
      .expect(201);
    return response.body as { id: string; accountId: string; version: number };
  }

  async function advance(
    orderId: string,
    actions: Array<'start-preparation' | 'ready' | 'deliver' | 'cancel'>,
  ) {
    for (const action of actions) {
      const [{ version }] = await db.query(
        `SELECT numero AS version FROM version_pedido WHERE id_pedido=$1 AND estado='current'`,
        [orderId],
      );
      await request(http())
        .post(`/api/v1/admin/orders/${orderId}/${action}`)
        .set('Authorization', auth(tokens.worker))
        .set('Idempotency-Key', `${action}-${next()}`)
        .send(
          action === 'cancel'
            ? { expectedVersion: version, reason: 'Prueba' }
            : { expectedVersion: version },
        )
        .expect(200);
    }
  }

  async function settle(accountId: string) {
    const response = await request(http())
      .post(`/api/v1/admin/accounts/${accountId}/settlements`)
      .set('Authorization', auth(tokens.worker))
      .set('Idempotency-Key', `settle-${next()}`)
      .send({})
      .expect(201);
    return response.body as { id: string; totalCents: number };
  }

  async function payCash(settlementId: string, receivedCents: number) {
    return request(http())
      .post(`/api/v1/admin/settlements/${settlementId}/cash-payments`)
      .set('Authorization', auth(tokens.worker))
      .set('Idempotency-Key', `cash-${next()}`)
      .send({ receivedCents })
      .expect(201);
  }

  return {
    createTable,
    openVisit,
    requestJoin,
    approve,
    seatClient,
    createProduct,
    clientOrder,
    advance,
    settle,
    payCash,
  };
}
