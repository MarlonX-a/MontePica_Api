import request from 'supertest';
import { BillRequests1795400000000 } from '../src/database/migrations/1795400000000-BillRequests.js';
import { StaffOrders1795410000000 } from '../src/database/migrations/1795410000000-StaffOrders.js';
import { PushNotifications1795420000000 } from '../src/database/migrations/1795420000000-PushNotifications.js';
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
        extraMigrations: [
          BillRequests1795400000000,
          StaffOrders1795410000000,
          PushNotifications1795420000000,
        ],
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

      it('does not count orders the waiter took himself as attention', async () => {
        const table = await scenario.createTable('F8');
        const visitId = await scenario.openVisit(table);
        const nora = await ctx.createClient('Nora');
        const { participantId } = await scenario.seatClient(
          visitId,
          nora,
          'Nora',
        );
        const water = await scenario.createProduct({
          name: 'Agua',
          priceCents: 100,
          visibleInMenu: false,
        });
        const coffee = await scenario.createProduct({
          name: 'Café',
          priceCents: 200,
        });
        const tableItem = async () =>
          (await floor().expect(200)).body.items.find(
            (item: { tableId: string }) => item.tableId === table,
          );

        await request(ctx.http())
          .post(`/api/v1/admin/visits/${visitId}/orders`)
          .set('Authorization', ctx.auth(ctx.tokens.worker))
          .set('Idempotency-Key', key('staff-order'))
          .send({ participantId, items: [{ productId: water, quantity: 2 }] })
          .expect(201);
        expect(await tableItem()).toMatchObject({
          needsAttention: false,
          attention: {
            pendingParticipants: 0,
            pendingOrders: 0,
            billRequested: false,
          },
          totalCents: 200,
        });

        await scenario.clientOrder(visitId, nora, [
          { productId: coffee, quantity: 1 },
        ]);
        expect(await tableItem()).toMatchObject({
          needsAttention: true,
          attention: { pendingOrders: 1 },
          totalCents: 400,
        });
      });

      it('shows pending transfers and client cancellation requests, which the waiter decides', async () => {
        const table = await scenario.createTable('F9');
        const visitId = await scenario.openVisit(table);
        const olga = await ctx.createClient('Olga');
        const raul = await ctx.createClient('Raúl');
        await scenario.seatClient(visitId, olga, 'Olga');
        const raulSeat = await scenario.seatClient(visitId, raul, 'Raúl');
        const fish = await scenario.createProduct({
          name: 'Corvina',
          priceCents: 1200,
          stock: 3,
        });
        const cancelled = await scenario.clientOrder(visitId, olga, [
          { productId: fish, quantity: 1 },
        ]);
        await scenario.advance(cancelled.id, ['start-preparation']);
        const cancellation = await request(ctx.http())
          .post(`/api/v1/me/orders/${cancelled.id}/cancellation-requests`)
          .set('Authorization', ctx.auth(olga.token))
          .set('Idempotency-Key', key('cancel-request'))
          .send({ expectedVersion: 1, reason: 'Se demora mucho' })
          .expect(201);
        const paid = await scenario.clientOrder(visitId, raul, [
          { productId: fish, quantity: 1 },
        ]);
        await scenario.advance(paid.id, [
          'start-preparation',
          'ready',
          'deliver',
        ]);
        const settlement = await scenario.settle(raulSeat.accountId);
        const transfer = await request(ctx.http())
          .post(`/api/v1/me/settlements/${settlement.id}/transfer-payments`)
          .set('Authorization', ctx.auth(raul.token))
          .set('Idempotency-Key', key('transfer'))
          .attach('file', Buffer.from('%PDF-1.7 comprobante'), {
            filename: 'comprobante.pdf',
            contentType: 'application/pdf',
          })
          .expect(201);

        const visit = (await tableDetail(table).expect(200)).body.visit;

        expect(visit.pendingTransfers).toEqual([
          {
            paymentId: transfer.body.id,
            accountId: raulSeat.accountId,
            amountCents: 1200,
            submittedAt: expect.any(String),
          },
        ]);
        expect(visit.cancellationRequests).toEqual([
          {
            id: cancellation.body.id,
            orderId: cancelled.id,
            reason: 'Se demora mucho',
            requestedAt: expect.any(String),
          },
        ]);

        await request(ctx.http())
          .post(
            `/api/v1/admin/cancellation-requests/${cancellation.body.id}/approve`,
          )
          .set('Authorization', ctx.auth(ctx.tokens.worker))
          .set('Idempotency-Key', key('approve-cancel'))
          .send({})
          .expect(200);
        const after = (await tableDetail(table).expect(200)).body.visit;
        expect(after.cancellationRequests).toEqual([]);
        expect(
          after.orders.find((o: { id: string }) => o.id === cancelled.id)
            .status,
        ).toBe('cancelled');
      });

      it('keeps delivery cancellation decisions with the administrator', async () => {
        const client = await ctx.createClient('Domicilio');
        const settings = await request(ctx.http())
          .put('/api/v1/admin/delivery/settings')
          .set('Authorization', ctx.auth(ctx.tokens.admin))
          .set('Idempotency-Key', key('delivery-settings'))
          .send({
            enabled: true,
            coverageDescription: 'Centro',
            shippingFeeCents: 0,
          })
          .expect(200);
        const coverage = await request(ctx.http())
          .post('/api/v1/me/delivery-requests')
          .set('Authorization', ctx.auth(client.token))
          .set('Idempotency-Key', key('coverage'))
          .send({
            configurationVersion: settings.body.version,
            recipientName: 'Cliente',
            phone: '0991234567',
            address: 'Calle 1',
          })
          .expect(201);
        await request(ctx.http())
          .post(`/api/v1/admin/delivery-requests/${coverage.body.id}/approve`)
          .set('Authorization', ctx.auth(ctx.tokens.worker))
          .set('Idempotency-Key', key('coverage-approve'))
          .send({})
          .expect(200);
        const product = await scenario.createProduct({
          name: 'Encocado',
          priceCents: 1500,
        });
        const order = await request(ctx.http())
          .post(`/api/v1/me/delivery-requests/${coverage.body.id}/orders`)
          .set('Authorization', ctx.auth(client.token))
          .set('Idempotency-Key', key('delivery-order'))
          .send({ items: [{ productId: product, quantity: 1 }] })
          .expect(201);
        const proof = await request(ctx.http())
          .post(
            `/api/v1/me/settlements/${order.body.settlement.id}/transfer-payments`,
          )
          .set('Authorization', ctx.auth(client.token))
          .set('Idempotency-Key', key('delivery-proof'))
          .attach('file', Buffer.from('%PDF-1.7 comprobante'), {
            filename: 'comprobante.pdf',
            contentType: 'application/pdf',
          })
          .expect(201);
        await request(ctx.http())
          .post(`/api/v1/admin/payments/${proof.body.id}/confirm`)
          .set('Authorization', ctx.auth(ctx.tokens.worker))
          .set('Idempotency-Key', key('delivery-confirm'))
          .send({ bankOperationReference: `REF-${keys}` })
          .expect(200);
        const cancellation = await request(ctx.http())
          .post(`/api/v1/me/orders/${order.body.id}/cancellation-requests`)
          .set('Authorization', ctx.auth(client.token))
          .set('Idempotency-Key', key('delivery-cancel'))
          .send({ expectedVersion: 1, reason: 'Ya no lo necesito' })
          .expect(201);
        const approve = (token: string) =>
          request(ctx.http())
            .post(
              `/api/v1/admin/cancellation-requests/${cancellation.body.id}/approve`,
            )
            .set('Authorization', ctx.auth(token))
            .set('Idempotency-Key', key('delivery-approve'))
            .send({});

        await approve(ctx.tokens.worker).expect(403);
        await approve(ctx.tokens.admin).expect(200);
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
    describe('automatic close after the last payment', () => {
      const visitStatus = async (visitId: string) =>
        (
          await ctx.db.query(
            `SELECT estado FROM visita_mesa WHERE id_visita=$1`,
            [visitId],
          )
        )[0].estado;
      const tableStatus = async (tableId: string) =>
        (
          await request(ctx.http())
            .get(`/api/v1/admin/floor/tables/${tableId}`)
            .set('Authorization', ctx.auth(ctx.tokens.worker))
            .expect(200)
        ).body.status;

      async function deliveredSeat(
        visitId: string,
        alias: string,
        priceCents = 500,
      ) {
        const client = await ctx.createClient(alias);
        const seat = await scenario.seatClient(visitId, client, alias);
        const product = await scenario.createProduct({
          name: `Plato ${alias}`,
          priceCents,
        });
        const order = await scenario.clientOrder(visitId, client, [
          { productId: product, quantity: 1 },
        ]);
        await scenario.advance(order.id, [
          'start-preparation',
          'ready',
          'deliver',
        ]);
        return { client, ...seat };
      }

      it('frees the table when the last account is paid in cash, not before', async () => {
        const table = await scenario.createTable('A1');
        const visitId = await scenario.openVisit(table);
        const xavi = await deliveredSeat(visitId, 'Xavi');
        const yoli = await deliveredSeat(visitId, 'Yoli');

        const first = await scenario.settle(xavi.accountId);
        await scenario.payCash(first.id, 500);
        expect(await visitStatus(visitId)).toBe('open');
        expect(await tableStatus(table)).toBe('occupied');

        const last = await scenario.settle(yoli.accountId);
        const payKey = key('last-cash');
        const pay = () =>
          request(ctx.http())
            .post(`/api/v1/admin/settlements/${last.id}/cash-payments`)
            .set('Authorization', ctx.auth(ctx.tokens.worker))
            .set('Idempotency-Key', payKey)
            .send({ receivedCents: 1000 });
        const paid = await pay().expect(201);

        expect(await visitStatus(visitId)).toBe('closed');
        expect(await tableStatus(table)).toBe('free');
        const [audit] = await ctx.db.query(
          `SELECT actor_usuario_id FROM auditoria WHERE evento='visit.closed' AND recurso_id=$1`,
          [visitId],
        );
        expect(audit.actor_usuario_id).toBe(ctx.users.worker);
        expect((await pay().expect(201)).body).toEqual(paid.body);
      });

      it('keeps the table open while an order is in progress or someone waits to join', async () => {
        const busy = await scenario.createTable('A2');
        const busyVisit = await scenario.openVisit(busy);
        const payer = await deliveredSeat(busyVisit, 'Paula');
        const guest = await ctx.createClient('Quique');
        await scenario.seatClient(busyVisit, guest, 'Quique');
        const ice = await scenario.createProduct({
          name: 'Hielo',
          priceCents: 0,
        });
        const freeOrder = await scenario.clientOrder(busyVisit, guest, [
          { productId: ice, quantity: 1 },
        ]);
        await scenario.advance(freeOrder.id, ['start-preparation']);
        await scenario.payCash(
          (await scenario.settle(payer.accountId)).id,
          500,
        );
        expect(await visitStatus(busyVisit)).toBe('open');

        const waiting = await scenario.createTable('A3');
        const waitingVisit = await scenario.openVisit(waiting);
        const only = await deliveredSeat(waitingVisit, 'Sara');
        await scenario.requestJoin(
          waitingVisit,
          await ctx.createClient('Tito'),
          'Tito',
        );
        await scenario.payCash((await scenario.settle(only.accountId)).id, 500);
        expect(await visitStatus(waitingVisit)).toBe('open');
      });

      it('frees the table when the last transfer is confirmed', async () => {
        const table = await scenario.createTable('A4');
        const visitId = await scenario.openVisit(table);
        const seat = await deliveredSeat(visitId, 'Uli', 700);
        const settlement = await scenario.settle(seat.accountId);
        const transfer = await request(ctx.http())
          .post(`/api/v1/me/settlements/${settlement.id}/transfer-payments`)
          .set('Authorization', ctx.auth(seat.client.token))
          .set('Idempotency-Key', key('transfer'))
          .attach('file', Buffer.from('%PDF-1.7 comprobante'), {
            filename: 'comprobante.pdf',
            contentType: 'application/pdf',
          })
          .expect(201);
        expect(await visitStatus(visitId)).toBe('open');

        await request(ctx.http())
          .post(`/api/v1/admin/payments/${transfer.body.id}/confirm`)
          .set('Authorization', ctx.auth(ctx.tokens.worker))
          .set('Idempotency-Key', key('confirm'))
          .send({ bankOperationReference: `AUTO-${keys}` })
          .expect(200);

        expect(await visitStatus(visitId)).toBe('closed');
        expect(await tableStatus(table)).toBe('free');
      });
    });
  },
);
