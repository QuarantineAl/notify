import type { Accepted, DeleteNotifications, NotifyEvent, PublicJwk, TypesBody } from './contract.js';

export interface NotifyClientOptions {
  // notify's address on the internal network, e.g. http://notify-api:3000
  baseUrl: string;
  // A machine user's access token (see zitadelToken).
  token: () => Promise<string>;
  timeoutMs?: number;
  fetch?: typeof fetch;
}

// An answer from notify that is not a success. `permanent` means sending
// the same thing again will get the same answer.
export class NotifyHttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'NotifyHttpError';
  }

  get permanent(): boolean {
    return this.status >= 400 && this.status < 500 && ![401, 408, 425, 429].includes(this.status);
  }
}

// The calls an app makes to notify, as its machine user.
export class NotifyClient {
  private readonly baseUrl: string;
  private readonly fetch: typeof fetch;
  private readonly timeoutMs: number;

  constructor(private readonly options: NotifyClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.fetch = options.fetch ?? globalThis.fetch;
    this.timeoutMs = options.timeoutMs ?? 5_000;
  }

  publish(event: NotifyEvent): Promise<Accepted> {
    return this.call('POST', '/v1/events', event);
  }

  // On every start or deploy: the app's types and their texts.
  putTypes(body: TypesBody): Promise<{ types: number }> {
    return this.call('PUT', '/v1/types', body);
  }

  // On every start: the public keys the app signs ForwardAuth tokens with.
  putKeys(keys: PublicJwk[]): Promise<{ keys: number }> {
    return this.call('PUT', '/v1/keys', { keys });
  }

  // When an account is deleted.
  async deleteRecipient(sub: string): Promise<void> {
    await this.call('DELETE', `/v1/recipients/${encodeURIComponent(sub)}`);
  }

  // When what they are about is gone, or a person they name. For everyone
  // who has them.
  deleteNotifications(which: DeleteNotifications): Promise<{ deleted: number }> {
    return this.call('POST', '/v1/notifications/delete', which);
  }

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const response = await this.fetch(`${this.baseUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${await this.options.token()}`,
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    const text = await response.text();
    const json = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    if (!response.ok) {
      throw new NotifyHttpError(
        response.status,
        typeof json.code === 'string' ? json.code : 'http-error',
        typeof json.message === 'string' ? json.message : `notify answered ${response.status}`,
      );
    }
    return json as T;
  }
}

export interface ZitadelTokenOptions {
  issuer: string;
  clientId: string;
  clientSecret: string;
  // notify's Zitadel project, so the token is meant for notify and carries
  // its roles.
  notifyProjectId: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

// A machine user's token from Zitadel (client credentials), kept until a
// minute before it expires. Callers at the same moment share one request.
export function zitadelToken(options: ZitadelTokenOptions): () => Promise<string> {
  const doFetch = options.fetch ?? globalThis.fetch;
  const issuer = options.issuer.replace(/\/+$/, '');
  let cached: { token: string; until: number } | null = null;
  let pending: Promise<string> | null = null;

  const request = async (): Promise<string> => {
    const response = await doFetch(`${issuer}/oauth/v2/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'client_credentials',
        client_id: options.clientId,
        client_secret: options.clientSecret,
        scope: `openid urn:zitadel:iam:org:project:id:${options.notifyProjectId}:aud urn:zitadel:iam:org:projects:roles`,
      }),
      signal: AbortSignal.timeout(options.timeoutMs ?? 5_000),
    });
    if (!response.ok)
      throw new NotifyHttpError(response.status, 'token-refused', `Zitadel answered ${response.status}`);
    const body = (await response.json()) as { access_token?: string; expires_in?: number };
    if (!body.access_token) throw new NotifyHttpError(502, 'token-refused', 'Zitadel sent no access token');
    cached = { token: body.access_token, until: Date.now() + Math.max((body.expires_in ?? 300) - 60, 30) * 1000 };
    return body.access_token;
  };

  return async () => {
    if (cached && cached.until > Date.now()) return cached.token;
    pending ??= request().finally(() => {
      pending = null;
    });
    return pending;
  };
}
