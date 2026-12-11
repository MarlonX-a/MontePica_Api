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

    describe('floor board and table detail', () => {
      const floor = (token = ctx.tokens.worker) =>
        request(ctx.http())
          .get('/api/v1/admin/floor')
          .set('Authorization', ctx.auth(token));
      const tableDetail = (tableId: string, token = ctx.tokens.worker) =>
        request(ctx.http())
          .get(`/api/v1/admin/floor/tables/${tableId}`)
          .set('Authorization', ctx.auth(token));

      it('lists active tables with state, attention and totals, attention first', async () => {
        const free = await scenario.createTable('F10');
        const inactive = await scenario.createTable('F0');
        await ctx.db.query('UPDATE mesa SET activa=false WHERE id_mesa=$1', [
          inactive,
        ]);
        const calm = await scenario.createTable('F2');
        const joining = await scenario.createTable('F3');
        const ordering = await scenario.createTable('F4');
        const product = await scenario.createProduct({
          name: 'Encebollado',
          priceCents: 450,
        });

        const calmVisit = await scenario.openVisit(calm);
        const carla = await ctx.createClient('Carla');
        await scenario.seatClient(calmVisit, carla, 'Carla');
        const delivered = await scenario.clientOrder(calmVisit, carla, [
          { productId: product, quantity: 1 },
        ]);
        await scenario.advance(delivered.id, [
          'start-preparation',
          'ready',
          'deliver',
        ]);

        const joiningVisit = await scenario.openVisit(joining);
        await scenario.requestJoin(
          joiningVisit,
          await ctx.createClient('Pedro'),
          'Pedro',
        );

        const orderingVisit = await scenario.openVisit(ordering);
        const rosa = await ctx.createClient('Rosa');
        await scenario.seatClient(orderingVisit, rosa, 'Rosa');
        await scenario.clientOrder(orderingVisit, rosa, [
          { productId: product, quantity: 2 },
        ]);
        await scenario.clientOrder(orderingVisit, rosa, [
          { productId: product, quantity: 1 },
        ]);

        const response = await floor().expect(200);
        const items: Array<Record<string, unknown>> = response.body.items;
        const byId = new Map(items.map((item) => [item.tableId, item]));

        expect(byId.has(inactive)).toBe(false);
        expect(byId.get(free)).toEqual({
          tableId: free,
          tableCode: 'F10',
          status: 'free',
          needsAttention: false,
          attention: {
            pendingParticipants: 0,
            pendingOrders: 0,
            billRequested: false,
          },
          visitId: null,
          openedAt: null,
          totalCents: 0,
          pendingCents: 0,
        });
        expect(byId.get(calm)).toMatchObject({
          status: 'occupied',
          needsAttention: false,
          visitId: calmVisit,
          totalCents: 450,
          pendingCents: 450,
        });
        expect(Date.parse(byId.get(calm)!.openedAt as string)).not.toBeNaN();
        expect(byId.get(joining)).toMatchObject({
          status: 'occupied',
          needsAttention: true,
          attention: {
            pendingParticipants: 1,
            pendingOrders: 0,
            billRequested: false,
          },
          totalCents: 0,
        });
        expect(byId.get(ordering)).toMatchObject({
          needsAttention: true,
          attention: {
            pendingParticipants: 0,
            pendingOrders: 2,
            billRequested: false,
          },
          totalCents: 1350,
          pendingCents: 1350,
        });
        const attentionFlags = items.map((item) => item.needsAttention);
        expect(attentionFlags).toEqual(
          [...attentionFlags].sort((a, b) => Number(b) - Number(a)),
        );
        const mine = items
          .filter((item) =>
            [free, calm, joining, ordering].includes(item.tableId as string),
          )
          .map((item) => item.tableCode);
        expect(mine).toEqual(['F3', 'F4', 'F2', 'F10']);
      });

      it('flags a requested bill only while the account still owes money', async () => {
        const table = await scenario.createTable('F5');
        const visitId = await scenario.openVisit(table);
        const mia = await ctx.createClient('Mía');
        const { accountId } = await scenario.seatClient(visitId, mia, 'Mía');
        const product = await scenario.createProduct({
          name: 'Bolón',
          priceCents: 300,
        });
        const order = await scenario.clientOrder(visitId, mia, [
          { productId: product, quantity: 1 },
        ]);
        await scenario.advance(order.id, [
          'start-preparation',
          'ready',
          'deliver',
        ]);
        await billRequest(accountId, mia.token, key('bill')).expect(200);

        const flagged = (await floor().expect(200)).body.items.find(
          (item: { tableId: string }) => item.tableId === table,
        );
        expect(flagged).toMatchObject({
          needsAttention: true,
          attention: {
            pendingParticipants: 0,
            pendingOrders: 0,
            billRequested: true,
          },
        });

        const settlement = await scenario.settle(accountId);
        await scenario.payCash(settlement.id, 300);
        const cleared = (await floor().expect(200)).body.items.find(
          (item: { tableId: string }) => item.tableId === table,
        );
        expect(cleared.attention.billRequested).toBe(false);
      });

      it('returns the table detail the waiter works from', async () => {
        const table = await scenario.createTable('F6');
        const visitId = await scenario.openVisit(table);
        const hugo = await ctx.createClient('Hugo');
        const { participantId, accountId } = await scenario.seatClient(
          visitId,
          hugo,
          'Hugo',
        );
        const qrGuest = await scenario.requestJoin(
          visitId,
          await ctx.createClient('Inés'),
          'Inés',
          1,
        );
        const ceviche = await scenario.createProduct({
          name: 'Ceviche mixto',
          priceCents: 900,
        });
        const juice = await scenario.createProduct({
          name: 'Jugo de naranjilla',
          priceCents: 250,
        });
        const order = await scenario.clientOrder(
          visitId,
          hugo,
          [
            { productId: ceviche, quantity: 1, notes: 'Sin cebolla' },
            { productId: juice, quantity: 2 },
          ],
          'Para compartir',
        );
        await billRequest(accountId, hugo.token, key('bill')).expect(200);

        const detail = await tableDetail(table).expect(200);

        expect(detail.body).toMatchObject({
          tableId: table,
          tableCode: 'F6',
          status: 'occupied',
        });
        expect(detail.body.visit.id).toBe(visitId);
        expect(detail.body.visit.participants).toEqual([
          {
            id: participantId,
            alias: 'Hugo',
            status: 'approved',
            accessMethod: 'manual',
            requestedAt: expect.any(String),
          },
          {
            id: qrGuest,
            alias: 'Inés',
            status: 'pending',
            accessMethod: 'qr',
            requestedAt: expect.any(String),
          },
        ]);
        expect(detail.body.visit.orders).toEqual([
          {
            id: order.id,
            participantId,
            alias: 'Hugo',
            status: 'submitted',
            version: 1,
            submittedAt: expect.any(String),
            notes: 'Para compartir',
            totalCents: 1400,
            currency: 'USD',
            createdByStaff: false,
            items: [
              {
                id: expect.any(String),
                productId: ceviche,
                productName: 'Ceviche mixto',
                quantity: 1,
                unitPriceCents: 900,
                subtotalCents: 900,
                notes: 'Sin cebolla',
              },
              {
                id: expect.any(String),
                productId: juice,
                productName: 'Jugo de naranjilla',
                quantity: 2,
                unitPriceCents: 250,
                subtotalCents: 500,
                notes: null,
              },
            ],
          },
        ]);
        expect(detail.body.visit.accounts).toEqual([
          {
            id: accountId,
            participantId,
            alias: 'Hugo',
            totalCents: 1400,
            paidCents: 0,
            pendingCents: 1400,
            billRequestedAt: expect.any(String),
            status: 'open',
          },
        ]);
        const orderDetail = await request(ctx.http())
          .get(`/api/v1/admin/orders/${order.id}`)
          .set('Authorization', ctx.auth(ctx.tokens.worker))
          .expect(200);
        expect(orderDetail.body.createdByStaff).toBe(false);
        expect(
          orderDetail.body.items.map(
            (item: { productName: string }) => item.productName,
          ),
        ).toEqual(
          expect.arrayContaining(['Ceviche mixto', 'Jugo de naranjilla']),
        );
      });

      it('shows a free table without visit and protects the routes', async () => {
        const table = await scenario.createTable('F7');
        const client = await ctx.createClient('Curioso');

        expect((await tableDetail(table).expect(200)).body).toEqual({
          tableId: table,
          tableCode: 'F7',
          status: 'free',
          visit: null,
        });
        await tableDetail('00000000-0000-4000-8000-000000000000').expect(404);
        await floor(client.token).expect(403);
        await tableDetail(table, client.token).expect(403);
        await request(ctx.http()).get('/api/v1/admin/floor').expect(401);
      });
    });
  },
);
