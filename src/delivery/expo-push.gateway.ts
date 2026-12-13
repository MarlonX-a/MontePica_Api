import { Injectable } from '@nestjs/common';
import { type PushMessage } from '../notifications/push.types.js';

const TTL_SECONDS = 3600;
const REQUEST_TIMEOUT_MS = 10_000;

interface ExpoResult {
  status?: 'ok' | 'error';
  id?: string;
  details?: { error?: string };
}

export class ExpoPushError extends Error {
  constructor(readonly retryable: boolean) {
    super('Expo no pudo procesar el aviso.');
  }
}

@Injectable()
export class ExpoPushGateway {
  async send(to: string, message: PushMessage): Promise<ExpoResult> {
    const payload = await this.post<{ data?: ExpoResult | ExpoResult[] }>(
      'send',
      { to, ...message, ttl: TTL_SECONDS },
    );
    const result = Array.isArray(payload.data) ? payload.data[0] : payload.data;
    if (!result?.status || (result.status === 'ok' && !result.id)) {
      throw new ExpoPushError(true);
    }
    return result;
  }

  async receipt(ticket: string): Promise<ExpoResult | undefined> {
    const payload = await this.post<{ data?: Record<string, ExpoResult> }>('getReceipts', { ids: [ticket] });
    return payload.data?.[ticket];
  }

  private async post<T>(path: 'send' | 'getReceipts', body: object): Promise<T> {
    const configToken = process.env.EXPO_PUSH_ACCESS_TOKEN?.trim();
    const response = await fetch(`https://exp.host/--/api/v2/push/${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(configToken ? { Authorization: `Bearer ${configToken}` } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new ExpoPushError(response.status === 408 || response.status === 429 || response.status >= 500);
    }
    return await response.json() as T;
  }
}
