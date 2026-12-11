import request from 'supertest';
import { PushNotificationStore } from '../src/database/push-notification.store.js';
import { BillRequests1795400000000 } from '../src/database/migrations/1795400000000-BillRequests.js';
import { StaffOrders1795410000000 } from '../src/database/migrations/1795410000000-StaffOrders.js';
import { PushNotifications1795420000000 } from '../src/database/migrations/1795420000000-PushNotifications.js';
import { ExpoPushGateway } from '../src/delivery/expo-push.gateway.js';
import { NotificationPushWorker } from '../src/notifications/notification-push.worker.js';
import {
  type PostgresTestApp,
  startPostgresApp,
  tableScenarios,
} from './support/postgres-app.js';

if (process.env.CI && process.env.RUN_POSTGRES_E2E !== '1') {
  throw new Error('CI debe ejecutar las pruebas E2E con PostgreSQL.');
}

describe.skipIf(process.env.RUN_POSTGRES_E2E !== '1')(
  'Order and table attention push notifications against isolated PostgreSQL',
  () => {
    let ctx: PostgresTestApp;
    let scenario: ReturnType<typeof tableScenarios>;
    let keys = 0;
    const key = (name: string) => `${name}-${++keys}`;

    beforeAll(async () => {
      ctx = await startPostgresApp('mp_push_test', {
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

    const registerDevice = (
      path: string,
      token: string,
      expoPushToken: string,
    ) =>
      request(ctx.http())
        .put(`/api/v1/${path}`)
        .set('Authorization', ctx.auth(token))
        .send({ expoPushToken });
    const events = (where: string, params: unknown[]) =>
      ctx.db.query(
        `SELECT e.clave AS key, e.audiencia AS audience, e.titulo AS title, e.cuerpo AS body,
                e.datos AS data, e.canal AS channel,
                (SELECT count(*)::int FROM envio_push s WHERE s.id_evento=e.id) AS sends
         FROM evento_push e WHERE ${where} ORDER BY e.creado_en, e.clave`,
        params,
      );

    it('registers staff devices only for staff who watch the tables', async () => {
      const client = await ctx.createClient('Curioso');
      await registerDevice(
        'admin/push-device',
        client.token,
        'ExponentPushToken[client-as-staff]',
      ).expect(403);
      await registerDevice(
        'admin/push-device',
        ctx.tokens.worker,
        'invalid',
      ).expect(400);
      await registerDevice(
        'admin/push-device',
        ctx.tokens.admin,
        'ExponentPushToken[admin-device]',
      ).expect(204);
      await request(ctx.http())
        .delete('/api/v1/admin/push-device')
        .set('Authorization', ctx.auth(ctx.tokens.admin))
        .expect(204);
      await registerDevice(
        'admin/push-device',
        ctx.tokens.worker,
        'ExponentPushToken[waiter-device]',
      ).expect(204);
      expect(
        await ctx.db.query('SELECT token FROM dispositivo_push ORDER BY token'),
      ).toEqual([{ token: 'ExponentPushToken[waiter-device]' }]);
    });

    it('notifies the waiter of new client orders and bill requests, once each', async () => {
      const table = await scenario.createTable('P1');
      const visitId = await scenario.openVisit(table);
      const lia = await ctx.createClient('Lía');
      const { participantId, accountId } = await scenario.seatClient(
        visitId,
        lia,
        'Lía',
      );
      const soup = await scenario.createProduct({
        name: 'Sopa',
        priceCents: 400,
      });

      const order = await scenario.clientOrder(visitId, lia, [
        { productId: soup, quantity: 1 },
      ]);
      await request(ctx.http())
        .post(`/api/v1/admin/visits/${visitId}/orders`)
        .set('Authorization', ctx.auth(ctx.tokens.worker))
        .set('Idempotency-Key', key('staff-order'))
        .send({ participantId, items: [{ productId: soup, quantity: 1 }] })
        .expect(201);
      const bill = (idempotencyKey: string) =>
        request(ctx.http())
          .post(`/api/v1/me/accounts/${accountId}/bill-request`)
          .set('Authorization', ctx.auth(lia.token))
          .set('Idempotency-Key', idempotencyKey)
          .send({})
          .expect(200);
      await bill(key('bill'));
      await bill(key('bill'));

      expect(
        await events(`e.audiencia='staff' AND e.datos->>'visitId'=$1`, [
          visitId,
        ]),
      ).toEqual([
        {
          key: `attention:newOrder:${order.id}`,
          audience: 'staff',
          title: 'Mesa P1 requiere atención',
          body: 'Lía envió un pedido nuevo.',
          data: {
            kind: 'tableAttention',
            tableId: table,
            visitId,
            reason: 'newOrder',
          },
          channel: 'tables',
          sends: 1,
        },
        {
          key: `attention:billRequested:${accountId}`,
          audience: 'staff',
          title: 'Mesa P1 requiere atención',
          body: 'Lía pidió la cuenta.',
          data: {
            kind: 'tableAttention',
            tableId: table,
            visitId,
            reason: 'billRequested',
          },
          channel: 'tables',
          sends: 1,
        },
      ]);
    });

    it('notifies the client of each status change of a local order', async () => {
      const table = await scenario.createTable('P2');
      const visitId = await scenario.openVisit(table);
      const max = await ctx.createClient('Max');
      await scenario.seatClient(visitId, max, 'Max');
      await registerDevice(
        'me/push-device',
        max.token,
        'ExponentPushToken[max-phone]',
      ).expect(204);
      const rice = await scenario.createProduct({
        name: 'Arroz',
        priceCents: 300,
      });
      const order = await scenario.clientOrder(visitId, max, [
        { productId: rice, quantity: 1 },
      ]);
      const cancelled = await scenario.clientOrder(visitId, max, [
        { productId: rice, quantity: 2 },
      ]);

      await scenario.advance(order.id, [
        'start-preparation',
        'ready',
        'deliver',
      ]);
      await scenario.advance(cancelled.id, ['cancel']);

      const data = (orderId: string, status: string) => ({
        kind: 'orderStatus',
        orderId,
        status,
      });
      expect(
        await events(`e.audiencia='client' AND e.datos->>'orderId'=$1`, [
          order.id,
        ]),
      ).toEqual([
        {
          key: `order:${order.id}:preparing`,
          audience: 'client',
          title: 'Tu pedido ya se está preparando',
          body: 'Te avisaremos cuando esté listo.',
          data: data(order.id, 'preparing'),
          channel: 'orders',
          sends: 1,
        },
        {
          key: `order:${order.id}:ready`,
          audience: 'client',
          title: 'Tu pedido está listo',
          body: 'Consulta el detalle en Mis pedidos.',
          data: data(order.id, 'ready'),
          channel: 'orders',
          sends: 1,
        },
        {
          key: `order:${order.id}:delivered`,
          audience: 'client',
          title: 'Tu pedido fue entregado',
          body: '¡Buen provecho!',
          data: data(order.id, 'delivered'),
          channel: 'orders',
          sends: 1,
        },
      ]);
      expect(
        (await events(`e.datos->>'orderId'=$1`, [cancelled.id])).map(
          (e: { title: string }) => e.title,
        ),
      ).toEqual(['Tu pedido fue cancelado']);
    });

    it('sends through Expo with retries, receipts and session checks', async () => {
      await ctx.db.query(`UPDATE envio_push SET estado='skipped'`);
      const table = await scenario.createTable('P3');
      const visitId = await scenario.openVisit(table);
      const ivo = await ctx.createClient('Ivo');
      await scenario.seatClient(visitId, ivo, 'Ivo');
      await registerDevice(
        'me/push-device',
        ivo.token,
        'ExponentPushToken[ivo-phone]',
      ).expect(204);
      const tea = await scenario.createProduct({ name: 'Té', priceCents: 150 });
      const order = await scenario.clientOrder(visitId, ivo, [
        { productId: tea, quantity: 1 },
      ]);
      await scenario.advance(order.id, ['start-preparation']);
      const store = ctx.app.get(PushNotificationStore);
      const expo = new ExpoPushGateway();
      const send = vi
        .spyOn(expo, 'send')
        .mockRejectedValueOnce(new Error('Expo no disponible'))
        .mockResolvedValue({ status: 'ok', id: 'ticket-pedido' });
      const receipt = vi
        .spyOn(expo, 'receipt')
        .mockResolvedValue({ status: 'ok' });
      const worker = new NotificationPushWorker(store, expo);
      const due = () =>
        ctx.db.query(
          `UPDATE envio_push SET siguiente_en=now() WHERE estado IN ('pending','receipt')`,
        );
      const states = async () =>
        (
          await ctx.db.query(
            `SELECT estado FROM envio_push WHERE estado<>'skipped' ORDER BY creado_en`,
          )
        ).map((row: { estado: string }) => row.estado);

      // Staff alert for the new order goes to the waiter device, the order update to Ivo.
      for (let round = 0; round < 3; round += 1) {
        for (let job = await store.claim(); job; job = await store.claim())
          await worker.process(job);
        await due();
      }

      expect(send).toHaveBeenCalledWith('ExponentPushToken[ivo-phone]', {
        title: 'Tu pedido ya se está preparando',
        body: 'Te avisaremos cuando esté listo.',
        channelId: 'orders',
        data: { kind: 'orderStatus', orderId: order.id, status: 'preparing' },
      });
      expect(send).toHaveBeenCalledWith(
        'ExponentPushToken[waiter-device]',
        expect.objectContaining({
          title: 'Mesa P3 requiere atención',
          channelId: 'tables',
        }),
      );
      expect(receipt).toHaveBeenCalledWith('ticket-pedido');
      expect(await states()).toEqual(['accepted', 'accepted']);

      const [session] = await ctx.db.query(
        `SELECT s.id_sesion_usuario AS id FROM sesion_usuario s WHERE s.id_usuario=$1`,
        [ivo.userId],
      );
      await scenario.advance(order.id, ['ready']);
      await ctx.db.query(
        'UPDATE sesion_usuario SET revocada_en=now() WHERE id_sesion_usuario=$1',
        [session.id],
      );
      const calls = send.mock.calls.length;
      for (let job = await store.claim(); job; job = await store.claim())
        await worker.process(job);
      expect(send.mock.calls.length).toBe(calls);
      const [readySend] = await ctx.db.query(
        `SELECT s.estado FROM envio_push s JOIN evento_push e ON e.id=s.id_evento WHERE e.clave=$1`,
        [`order:${order.id}:ready`],
      );
      expect(readySend.estado).toBe('skipped');
    });
  },
);
