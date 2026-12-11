export type PushSendState =
  'pending' | 'receipt' | 'accepted' | 'failed' | 'skipped';

/** A claimed send of one notification to one device. */
export interface PushJob {
  id: string;
  reservation: string;
  deviceId: string | null;
  ticket: string | null;
  attempts: number;
  expired: boolean;
}

export interface PushMessage {
  title: string;
  body: string;
  /** Android notification channel the app creates. */
  channelId: string;
  data: Record<string, string>;
}

/** Durable queue of sends; claim reserves a due row so several instances never send it twice. */
export interface PushQueue<J extends PushJob> {
  claim(): Promise<J | undefined>;
  token(job: J): Promise<string | undefined>;
  save(
    job: J,
    state: PushSendState,
    delay?: number,
    ticket?: string | null,
  ): Promise<void>;
  invalidate(job: J): Promise<void>;
}
