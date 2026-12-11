import { Injectable } from '@nestjs/common';
import {
  PushNotificationStore,
  type PushNotificationJob,
} from '../database/push-notification.store.js';
import { ExpoPushGateway } from '../delivery/expo-push.gateway.js';
import { ExpoPushWorker } from './expo-push.worker.js';
import { type PushMessage } from './push.types.js';

@Injectable()
export class NotificationPushWorker extends ExpoPushWorker<PushNotificationJob> {
  constructor(store: PushNotificationStore, expo: ExpoPushGateway) {
    super(store, expo, 'No se pudo procesar la cola de notificaciones.');
  }

  protected message(job: PushNotificationJob): PushMessage {
    return {
      title: job.title,
      body: job.body,
      channelId: job.channel,
      data: job.data,
    };
  }
}
