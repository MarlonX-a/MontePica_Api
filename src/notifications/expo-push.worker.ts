import {
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import {
  ExpoPushError,
  type ExpoPushGateway,
} from '../delivery/expo-push.gateway.js';
import {
  type PushJob,
  type PushMessage,
  type PushQueue,
} from './push.types.js';

const MAX_ATTEMPTS = 8;
const POLL_INTERVAL_MS = 5_000;
const BATCH_SIZE = 20;
const RECEIPT_DELAY_SECONDS = 900;
const MAX_RETRY_DELAY_SECONDS = 3600;
const transientExpoErrors = new Set(['MessageRateExceeded', 'ExpoServerError']);

/** Drains one push queue through Expo: send, poll the receipt, retry with backoff, drop dead devices. */
export abstract class ExpoPushWorker<J extends PushJob>
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private timer?: ReturnType<typeof setInterval>;
  private active?: Promise<void>;
  private isStopping = false;
  private readonly logger = new Logger(this.constructor.name);

  protected constructor(
    private readonly queue: PushQueue<J>,
    private readonly expo: ExpoPushGateway,
    private readonly failureMessage: string,
  ) {}

  protected abstract message(job: J): PushMessage;

  onApplicationBootstrap(): void {
    this.timer = setInterval(() => {
      if (this.active) return;
      this.active = this.runBatch()
        .catch(() => {
          this.logger.error(this.failureMessage);
        })
        .finally(() => {
          this.active = undefined;
        });
    }, POLL_INTERVAL_MS);
    this.timer.unref();
  }

  async onModuleDestroy(): Promise<void> {
    this.isStopping = true;
    clearInterval(this.timer);
    await this.active;
  }

  private async runBatch(): Promise<void> {
    for (let index = 0; index < BATCH_SIZE && !this.isStopping; index += 1) {
      const job = await this.queue.claim();
      if (!job) return;
      await this.process(job);
    }
  }

  async process(job: J): Promise<void> {
    if (job.expired || job.attempts > MAX_ATTEMPTS) {
      await this.queue.save(job, 'failed');
      return;
    }
    if (job.ticket) {
      await this.checkReceipt(job);
      return;
    }
    await this.send(job);
  }

  private async send(job: J): Promise<void> {
    const token = await this.queue.token(job);
    if (!token) {
      await this.queue.save(job, 'skipped');
      return;
    }
    let result;
    try {
      result = await this.expo.send(token, this.message(job));
    } catch (error) {
      await this.handleRequestError(job, error);
      return;
    }
    if (result.status === 'ok' && result.id) {
      await this.queue.save(job, 'receipt', RECEIPT_DELAY_SECONDS, result.id);
      return;
    }
    await this.handleRejection(job, result.details?.error);
  }

  private async checkReceipt(job: J): Promise<void> {
    let result;
    try {
      result = await this.expo.receipt(job.ticket!);
    } catch (error) {
      await this.handleRequestError(job, error);
      return;
    }
    if (!result) {
      await this.retry(job);
      return;
    }
    if (result.status === 'ok') {
      await this.queue.save(job, 'accepted');
      return;
    }
    await this.handleRejection(job, result.details?.error);
  }

  private async handleRequestError(job: J, error: unknown): Promise<void> {
    if (error instanceof ExpoPushError && !error.retryable) {
      await this.queue.save(job, 'failed');
      return;
    }
    await this.retry(job);
  }

  private async handleRejection(job: J, code?: string): Promise<void> {
    if (code === 'DeviceNotRegistered') await this.queue.invalidate(job);
    if (code && transientExpoErrors.has(code)) {
      // A definitive rejection can be sent again. Missing receipts only get polled.
      await this.retry(job, true);
      return;
    }
    await this.queue.save(job, 'failed');
  }

  private async retry(job: J, sendAgain = false): Promise<void> {
    if (job.attempts >= MAX_ATTEMPTS) {
      await this.queue.save(job, 'failed');
      return;
    }
    const ticket = sendAgain ? null : job.ticket;
    const base = ticket ? 300 : 30;
    await this.queue.save(
      job,
      ticket ? 'receipt' : 'pending',
      Math.min(MAX_RETRY_DELAY_SECONDS, base * 2 ** (job.attempts - 1)),
      ticket,
    );
  }
}
