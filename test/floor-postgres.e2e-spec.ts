import request from 'supertest';
import { BillRequests1795400000000 } from '../src/database/migrations/1795400000000-BillRequests.js';
import { StaffOrders1795410000000 } from '../src/database/migrations/1795410000000-StaffOrders.js';
import {
  type PostgresTestApp,
  startPostgresApp,
  tableScenarios,
} from './support/postgres-app.js';

if (process.env.CI && process.env.RUN_POSTGRES_E2E !== '1') {
  throw new Error('CI debe ejecutar las pruebas E2E con PostgreSQL.');
}

describe.skipIf(process.env.RUN_POSTGRES_E2E !== '1')(
  'Waiter floor against isolated PostgreSQL',
  () => {
    let ctx: PostgresTestApp;
    let scenario: ReturnType<typeof tableScenarios>;
    let keys = 0;
    const key = (name: string) => `${name}-${++keys}`;

    beforeAll(async () => {
      ctx = await startPostgresApp('mp_floor_test', {
        extraMigrations: [BillRequests1795400000000, StaffOrders1795410000000],
        disabledProviders: [],
      });
      scenario = tableScenarios(ctx);
    }, 60000);

    afterAll(async () => {
      if (ctx) await ctx.close();
    }, 30000);

    const billRequest = (
      accountId: string,
      token: string,
      idempotencyKey: string,
    ) =>
      request(ctx.http())
        .post(`/api/v1/me/accounts/${accountId}/bill-request`)
        .set('Authorization', ctx.auth(token))
        .set('Idempotency-Key', idempotencyKey)
        .send({});

    describe('bill request', () => {
      it('records the request once for the owner of an open account with balance', async () => {
        const table = await scenario.createTable('BR1');
        const visitId = await scenario.openVisit(table);
        const ana = await ctx.createClient('Ana');
        const { accountId } = await scenario.seatClient(visitId, ana, 'Ana');
        const product = await scenario.createProduct({
          name: 'Ceviche',
          priceCents: 650,
        });
        await scenario.clientOrder(visitId, ana, [
          { productId: product, quantity: 2 },
        ]);

        const first = await billRequest(accountId, ana.token, 'bill-1').expect(
          200,
        );

        expect(first.body).toMatchObject({
          id: accountId,
          status: 'open',
          totalCents: 1300,
          pendingCents: 1300,
        });
        expect(Date.parse(first.body.billRequestedAt)).not.toBeNaN();
        const replay = await billRequest(accountId, ana.token, 'bill-1').expect(
          200,
        );
        expect(replay.body).toEqual(first.body);
        const second = await billRequest(accountId, ana.token, 'bill-2').expect(
          200,
        );
        expect(second.body.billRequestedAt).toBe(first.body.billRequestedAt);
        const audits = await ctx.db.query(
          `SELECT 1 FROM auditoria WHERE evento='account.bill_requested' AND recurso_id=$1`,
          [accountId],
        );
        expect(audits).toHaveLength(1);
        const listed = await request(ctx.http())
          .get('/api/v1/me/accounts')
          .set('Authorization', ctx.auth(ana.token))
          .expect(200);
        expect(listed.body.items[0].billRequestedAt).toBe(
          first.body.billRequestedAt,
        );
        const admin = await request(ctx.http())
          .get(`/api/v1/admin/accounts/${accountId}`)
          .set('Authorization', ctx.auth(ctx.tokens.worker))
          .expect(200);
        expect(admin.body.billRequestedAt).toBe(first.body.billRequestedAt);
      });

      it('rejects accounts without balance, of other clients, or without key', async () => {
        const table = await scenario.createTable('BR2');
        const visitId = await scenario.openVisit(table);
        const luis = await ctx.createClient('Luis');
        const eva = await ctx.createClient('Eva');
        const { accountId } = await scenario.seatClient(visitId, luis, 'Luis');

        await billRequest(accountId, luis.token, 'empty').expect(409);
        await billRequest(accountId, eva.token, 'foreign').expect(404);
        await request(ctx.http())
          .post(`/api/v1/me/accounts/${accountId}/bill-request`)
          .set('Authorization', ctx.auth(luis.token))
          .send({})
          .expect(400);
        await request(ctx.http())
          .post(`/api/v1/me/accounts/${accountId}/bill-request`)
          .set('Authorization', ctx.auth(ctx.tokens.worker))
          .set('Idempotency-Key', key('staff'))
          .send({})
          .expect(403);
        const [row] = await ctx.db.query(
          `SELECT cuenta_solicitada_en FROM cuenta_consumo WHERE id_cuenta=$1`,
          [accountId],
        );
        expect(row.cuenta_solicitada_en).toBeNull();
      });
    });
  },
);
