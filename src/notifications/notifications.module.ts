import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { PushNotificationStore } from '../database/push-notification.store.js';
import { ExpoPushGateway } from '../delivery/expo-push.gateway.js';
import { AdminPushDeviceController } from './admin-push-device.controller.js';
import { NotificationPushWorker } from './notification-push.worker.js';
import { PushNotificationsService } from './push-notifications.service.js';

@Module({
  imports: [AuthModule],
  controllers: [AdminPushDeviceController],
  providers: [
    ExpoPushGateway,
    PushNotificationStore,
    PushNotificationsService,
    NotificationPushWorker,
  ],
  exports: [ExpoPushGateway, PushNotificationStore, PushNotificationsService],
})
export class NotificationsModule {}
