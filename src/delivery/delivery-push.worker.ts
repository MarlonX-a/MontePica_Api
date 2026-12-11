import { Injectable } from '@nestjs/common';
import {
  DeliveryPushStore,
  type DeliveryPushJob,
} from '../database/delivery-push.store.js';
import { ExpoPushWorker } from '../notifications/expo-push.worker.js';
import { type PushMessage } from '../notifications/push.types.js';
import { ExpoPushGateway } from './expo-push.gateway.js';

@Injectable()
export class DeliveryPushWorker extends ExpoPushWorker<DeliveryPushJob> {
  constructor(store: DeliveryPushStore, expo: ExpoPushGateway) {
    super(store, expo, 'No se pudo procesar la cola de avisos de domicilio.');
  }

  protected message(job: DeliveryPushJob): PushMessage {
    return {
      title:
        job.decision === 'approved'
          ? 'Cobertura aprobada'
          : 'Cobertura rechazada',
      body: 'Consulta el estado de tu solicitud en Pedidos.',
      channelId: 'delivery',
      data: { kind: 'deliveryCoverage' },
    };
  }
}
