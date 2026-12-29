import { z } from 'zod';
import type { PushConfig } from '../config.js';

// Expo's push service, which hands messages to Google (FCM) and Apple
// (APNs): https://docs.expo.dev/push-notifications/sending-notifications/.
// Everything Expo-shaped stays in this file; another provider would be
// another one like it.

export const MAX_MESSAGES = 100;
export const MAX_RECEIPTS = 1_000;
const TIMEOUT_MS = 10_000;

// What Expo says when a phone no longer has the app.
export const NOT_REGISTERED = 'DeviceNotRegistered';

export interface PushMessage {
  token: string;
  title: string;
  body?: string;
  href: string;
  // Null for an event that isn't in the bell.
  notificationId: string | null;
}

// Accepted, with an id to ask about later, or refused.
export type Ticket = { id: string } | { error: string };
export type Receipt = { error: string | null };

// The whole request failed. `retry` says whether the same request can work
// later. Holds Expo's code only: its message can contain a phone's token.
export class ExpoError extends Error {
  constructor(
    readonly code: string,
    readonly status: number | null,
    options?: ErrorOptions,
  ) {
    super(`Expo push: ${code}`, options);
    this.name = 'ExpoError';
  }

  get retry(): boolean {
    return this.status === null || this.status === 429 || this.status >= 500;
  }
}

const failure = z.object({ status: z.literal('error'), details: z.object({ error: z.string() }).partial().optional() });
const ticketsSchema = z.object({
  data: z.array(z.union([z.object({ status: z.literal('ok'), id: z.string() }), failure])),
});
const receiptsSchema = z.object({
  data: z.record(z.string(), z.union([z.object({ status: z.literal('ok') }), failure])),
});
const errorsSchema = z.object({ errors: z.array(z.object({ code: z.string() })).min(1) });

export class ExpoPush {
  constructor(private readonly config: PushConfig) {}

  // One ticket per message, in the same order.
  async send(messages: readonly PushMessage[]): Promise<Ticket[]> {
    const { data } = await this.post('send', messages.map(toExpo), ticketsSchema);
    if (data.length !== messages.length) throw new ExpoError('unexpected-answer', 200);
    return data.map((ticket) => (ticket.status === 'ok' ? { id: ticket.id } : { error: codeOf(ticket) }));
  }

  // By ticket id. One that is missing isn't known yet.
  async receipts(ids: readonly string[]): Promise<Map<string, Receipt>> {
    const { data } = await this.post('getReceipts', { ids }, receiptsSchema);
    return new Map(
      Object.entries(data).map(([id, receipt]) => [id, { error: receipt.status === 'ok' ? null : codeOf(receipt) }]),
    );
  }

  private async post<T>(path: string, body: unknown, schema: z.ZodType<T>): Promise<T> {
    let status: number;
    let answer: unknown;
    try {
      const response = await fetch(`${this.config.url}/--/api/v2/push/${path}`, {
        method: 'POST',
        headers: {
          accept: 'application/json',
          'content-type': 'application/json',
          authorization: `Bearer ${this.config.accessToken}`,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      status = response.status;
      // An error page from a proxy is not JSON; its status says enough.
      answer = response.ok ? await response.json() : await response.json().catch(() => null);
    } catch (error) {
      throw new ExpoError('unreachable', null, { cause: error });
    }
    if (status !== 200) {
      const errors = errorsSchema.safeParse(answer);
      throw new ExpoError(errors.data?.errors[0]?.code ?? `http-${status}`, status);
    }
    const parsed = schema.safeParse(answer);
    if (!parsed.success) throw new ExpoError('unexpected-answer', status);
    return parsed.data;
  }
}

function toExpo({ token, title, body, href, notificationId }: PushMessage) {
  return {
    to: token,
    title,
    body,
    sound: 'default',
    // Otherwise Android holds it back while the phone sleeps.
    priority: 'high',
    data: { notificationId: notificationId ?? undefined, href },
    // A newer push about the same line in the bell replaces the older one on
    // the screen: `tag` on Android, `collapseId` on iPhone. It also hides a
    // repeat, since Expo has no way to refuse a message sent twice.
    ...(notificationId ? { tag: notificationId, collapseId: notificationId } : {}),
  };
}

function codeOf(answer: z.infer<typeof failure>): string {
  return answer.details?.error ?? 'unknown';
}
