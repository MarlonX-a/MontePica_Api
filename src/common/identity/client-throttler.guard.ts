import { Injectable } from '@nestjs/common';
import { ThrottlerException, ThrottlerGuard } from '@nestjs/throttler';
import { type ClientIdentity } from './client-access.guard.js';

/**
 * Rate limits by client identity instead of IP, so guests sharing the restaurant Wi-Fi do
 * not throttle each other. Must run after ClientAccessGuard, which sets clientIdentity.
 */
@Injectable()
export class ClientThrottlerGuard extends ThrottlerGuard {
  protected getTracker(req: Record<string, unknown>): Promise<string> {
    const identity = req.clientIdentity as ClientIdentity | undefined;
    return Promise.resolve(
      identity ? `client:${identity.clientId}` : `ip:${String(req.ip)}`,
    );
  }

  protected throwThrottlingException(): Promise<void> {
    throw new ThrottlerException(
      'Demasiadas solicitudes de ingreso. Espera un momento e inténtalo de nuevo.',
    );
  }
}
