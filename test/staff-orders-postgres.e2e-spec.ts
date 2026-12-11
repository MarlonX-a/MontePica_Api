import request from 'supertest';
import { BillRequests1795400000000 } from '../src/database/migrations/1795400000000-BillRequests.js';
import { StaffOrders1795410000000 } from '../src/database/migrations/1795410000000-StaffOrders.js';
import { PushNotifications1795420000000 } from '../src/database/migrations/1795420000000-PushNotifications.js';
import {
  type PostgresTestApp,
  startPostgresApp,
  tableScenarios,
  type TestClient,
} from './support/postgres-app.js';

if (process.env.CI && process.env.RUN_POSTGRES_E2E !== '1') {
  throw new Error('CI debe ejecutar las pruebas E2E con PostgreSQL.');
}

describe.skipIf(process.env.RUN_POSTGRES_E2E !== '1')(
  'Staff order editing and ordering against isolated PostgreSQL',
  () => {
    let ctx: PostgresTestApp;
    let scenario: ReturnType<typeof tableScenarios>;
    let keys = 0;
    let tables = 0;
    const key = (name: string) => `${name}-${++keys}`;

    beforeAll(async () => {
      ctx = await startPostgresApp('mp_staff_orders_test', {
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

    async function seatedTable(alias: string) {
      const tableId = await scenario.createTable(`S${++tables}`);
      const visitId = await scenario.openVisit(tableId);
      const client = await ctx.createClient(alias);
      const seat = await scenario.seatClient(visitId, client, alias);
      return { tableId, visitId, client, ...seat };
    }

    const reserved = async (productId: string) => {
      const [row] = await ctx.db.query(
        `SELECT cantidad_reservada AS reserved FROM inventario_diario WHERE id_producto=$1 AND id_jornada=$2`,
        [productId, ctx.dayId],
      );
      return Number(row.reserved);
    };
    const accountTotal = async (accountId: string) =>
      (
        await request(ctx.http())
          .get(`/api/v1/admin/accounts/${accountId}`)
          .set('Authorization', ctx.auth(ctx.tokens.worker))
          .expect(200)
      ).body.totalCents;

    describe('PUT /admin/orders/:id', () => {
      const staffEdit = (
        orderId: string,
        body: object,
        idempotencyKey: string,
        token = ctx.tokens.worker,
      ) =>
        request(ctx.http())
          .put(`/api/v1/admin/orders/${orderId}`)
          .set('Authorization', ctx.auth(token))
          .set('Idempotency-Key', idempotencyKey)
          .send(body);

      it('replaces a received order after the client window, keeping stock and totals consistent', async () => {
        const seat = await seatedTable('Ana');
        const ceviche = await scenario.createProduct({
          name: 'Ceviche',
          priceCents: 800,
          stock: 5,
        });
        const water = await scenario.createProduct({
          name: 'Agua',
          priceCents: 100,
          visibleInMenu: false,
        });
        const order = await scenario.clientOrder(seat.visitId, seat.client, [
          { productId: ceviche, quantity: 2 },
        ]);
        await ctx.db.query(
          `UPDATE pedido SET editable_hasta=clock_timestamp()-interval '1 minute' WHERE id_pedido=$1`,
          [order.id],
        );
        const body = {
          expectedVersion: 1,
          items: [
            { productId: ceviche, quantity: 4, notes: 'Uno sin ají' },
            { productId: water, quantity: 1 },
          ],
          notes: 'Cambio pedido al mesero',
        };
        await request(ctx.http())
          .put(`/api/v1/me/orders/${order.id}`)
          .set('Authorization', ctx.auth(seat.client.token))
          .set('Idempotency-Key', key('client-late'))
          .send(body)
          .expect(409);

        const edited = await staffEdit(order.id, body, 'staff-edit-1').expect(
          200,
        );

        expect(edited.body).toMatchObject({
          id: order.id,
          status: 'submitted',
          version: 2,
          totalCents: 3300,
          notes: 'Cambio pedido al mesero',
          createdByStaff: false,
        });
        expect(
          edited.body.items.map(
            (item: { productName: string; quantity: number }) => [
              item.productName,
              item.quantity,
            ],
          ),
        ).toEqual(
          expect.arrayContaining([
            ['Ceviche', 4],
            ['Agua', 1],
          ]),
        );
        expect(await reserved(ceviche)).toBe(4);
        expect(await accountTotal(seat.accountId)).toBe(3300);
        const replay = await staffEdit(order.id, body, 'staff-edit-1').expect(
          200,
        );
        expect(replay.body).toEqual(edited.body);
        const [history] = await ctx.db.query(
          `SELECT actor_usuario, actor_tipo FROM historial_pedido WHERE id_pedido=$1 AND evento='order.edited'`,
          [order.id],
        );
        expect(history).toEqual({
          actor_usuario: ctx.users.worker,
          actor_tipo: 'usuario',
        });
        const [audit] = await ctx.db.query(
          `SELECT actor_usuario_id, detalle FROM auditoria WHERE evento='order.edited' AND recurso_id=$1`,
          [order.id],
        );
        expect(audit.actor_usuario_id).toBe(ctx.users.worker);
        expect(audit.detalle).toMatchObject({
          byStaff: true,
          version: 2,
          totalCents: 3300,
        });
      });

      it('only edits received orders with the current version and enough stock', async () => {
        const seat = await seatedTable('Beto');
        const soup = await scenario.createProduct({
          name: 'Sopa',
          priceCents: 500,
          stock: 3,
        });
        const order = await scenario.clientOrder(seat.visitId, seat.client, [
          { productId: soup, quantity: 1 },
        ]);

        await staffEdit(
          order.id,
          { expectedVersion: 2, items: [{ productId: soup, quantity: 2 }] },
          key('stale'),
        ).expect(409);
        await staffEdit(
          order.id,
          { expectedVersion: 1, items: [{ productId: soup, quantity: 4 }] },
          key('stock'),
        ).expect(409);
        expect(await reserved(soup)).toBe(1);
        expect(await accountTotal(seat.accountId)).toBe(500);

        await scenario.advance(order.id, ['start-preparation']);
        await staffEdit(
          order.id,
          { expectedVersion: 1, items: [{ productId: soup, quantity: 2 }] },
          key('preparing'),
        ).expect(409);
        expect(await accountTotal(seat.accountId)).toBe(500);
      });

      it('requires orders.edit and an idempotency key', async () => {
        const seat = await seatedTable('Caro');
        const rice = await scenario.createProduct({
          name: 'Arroz',
          priceCents: 300,
        });
        const order = await scenario.clientOrder(seat.visitId, seat.client, [
          { productId: rice, quantity: 1 },
        ]);
        const body = {
          expectedVersion: 1,
          items: [{ productId: rice, quantity: 2 }],
        };

        await staffEdit(
          order.id,
          body,
          key('client'),
          seat.client.token,
        ).expect(403);
        await request(ctx.http())
          .put(`/api/v1/admin/orders/${order.id}`)
          .set('Authorization', ctx.auth(ctx.tokens.worker))
          .send(body)
          .expect(400);
        await staffEdit(
          '00000000-0000-4000-8000-000000000000',
          body,
          key('missing'),
        ).expect(404);
        await staffEdit(order.id, body, key('admin'), ctx.tokens.admin).expect(
          200,
        );
      });
    });

    describe('POST /admin/visits/:visitId/orders', () => {
      const staffOrder = (
        visitId: string,
        body: object,
        idempotencyKey: string,
        token = ctx.tokens.worker,
      ) =>
        request(ctx.http())
          .post(`/api/v1/admin/visits/${visitId}/orders`)
          .set('Authorization', ctx.auth(token))
          .set('Idempotency-Key', idempotencyKey)
          .send(body);

      it('takes an order for a seated client, including products hidden from the menu', async () => {
        const seat = await seatedTable('Dani');
        const ice = await scenario.createProduct({
          name: 'Hielo',
          priceCents: 0,
          visibleInMenu: false,
        });
        const bread = await scenario.createProduct({
          name: 'Pan',
          priceCents: 150,
          visibleInMenu: false,
          stock: 4,
        });
        const body = {
          participantId: seat.participantId,
          items: [
            { productId: bread, quantity: 2, notes: 'Tostado' },
            { productId: ice, quantity: 1 },
          ],
          notes: 'Lo pidió al mesero',
        };

        const created = await staffOrder(
          seat.visitId,
          body,
          'staff-order-1',
        ).expect(201);

        expect(created.body).toMatchObject({
          visitId: seat.visitId,
          accountId: seat.accountId,
          status: 'submitted',
          version: 1,
          totalCents: 300,
          createdByStaff: true,
          canEdit: false,
          notes: 'Lo pidió al mesero',
        });
        expect(await reserved(bread)).toBe(2);
        expect(await accountTotal(seat.accountId)).toBe(300);
        expect(
          (await staffOrder(seat.visitId, body, 'staff-order-1').expect(201))
            .body,
        ).toEqual(created.body);
        const mine = await request(ctx.http())
          .get(`/api/v1/me/orders/${created.body.id}`)
          .set('Authorization', ctx.auth(seat.client.token))
          .expect(200);
        expect(mine.body.createdByStaff).toBe(true);
        const detail = await request(ctx.http())
          .get(`/api/v1/admin/floor/tables/${seat.tableId}`)
          .set('Authorization', ctx.auth(ctx.tokens.worker))
          .expect(200);
        expect(detail.body.visit.orders[0]).toMatchObject({
          id: created.body.id,
          participantId: seat.participantId,
          createdByStaff: true,
          status: 'submitted',
        });
        const [history] = await ctx.db.query(
          `SELECT actor_usuario FROM historial_pedido WHERE id_pedido=$1 AND evento='order.submitted'`,
          [created.body.id],
        );
        expect(history.actor_usuario).toBe(ctx.users.worker);
        await scenario.advance(created.body.id, ['start-preparation']);
        expect(await reserved(bread)).toBe(0);
      });

      it('lists hidden active products for the waiter but keeps them out of the client menu', async () => {
        const seat = await seatedTable('Eli');
        const hidden = await scenario.createProduct({
          name: 'Servilletas extra',
          priceCents: 0,
          visibleInMenu: false,
        });

        const catalog = await request(ctx.http())
          .get('/api/v1/admin/products?active=true&limit=100')
          .set('Authorization', ctx.auth(ctx.tokens.worker))
          .expect(200);
        expect(catalog.body.items).toEqual(
          expect.arrayContaining([
            expect.objectContaining({ id: hidden, visibleInMenu: false }),
          ]),
        );
        await request(ctx.http())
          .post(`/api/v1/visits/${seat.visitId}/orders`)
          .set('Authorization', ctx.auth(seat.client.token))
          .set('Idempotency-Key', key('client-hidden'))
          .send({ items: [{ productId: hidden, quantity: 1 }] })
          .expect(409);
      });

      it('only orders for approved participants of that open visit', async () => {
        const seat = await seatedTable('Fer');
        const other = await seatedTable('Gabi');
        const waiting: TestClient = await ctx.createClient('Hilda');
        const pendingId = await scenario.requestJoin(
          seat.visitId,
          waiting,
          'Hilda',
        );
        const tea = await scenario.createProduct({
          name: 'Té',
          priceCents: 120,
        });
        const inactive = await scenario.createProduct({
          name: 'Viejo',
          priceCents: 120,
        });
        await ctx.db.query(
          'UPDATE producto SET activo=false WHERE id_producto=$1',
          [inactive],
        );
        const items = [{ productId: tea, quantity: 1 }];

        await staffOrder(
          seat.visitId,
          { participantId: pendingId, items },
          key('pending'),
        ).expect(409);
        await staffOrder(
          seat.visitId,
          { participantId: other.participantId, items },
          key('foreign'),
        ).expect(404);
        await staffOrder(
          seat.visitId,
          {
            participantId: seat.participantId,
            items: [{ productId: inactive, quantity: 1 }],
          },
          key('inactive'),
        ).expect(409);
        await staffOrder(
          seat.visitId,
          { participantId: seat.participantId, items },
          key('client'),
          seat.client.token,
        ).expect(403);
        await staffOrder(
          seat.visitId,
          { items },
          key('missing-participant'),
        ).expect(400);
        expect(await accountTotal(seat.accountId)).toBe(0);
      });
    });
  },
);
