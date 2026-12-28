import { describe, expect, it, vi } from 'vitest';
import { NotifyClient, NotifyHttpError, zitadelToken } from './client.js';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

describe('NotifyClient', () => {
  it('sends the machine user token and the event', async () => {
    const fetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) =>
      json(202, { eventId: 'e', duplicate: false }),
    );
    const client = new NotifyClient({
      baseUrl: 'http://notify:3000/',
      token: async () => 'tok',
      fetch: fetch as typeof globalThis.fetch,
    });
    const answer = await client.publish({
      app: 'a',
      type: 't',
      recipients: [{ sub: '1' }],
      idempotencyKey: 'k',
      href: '/',
      params: {},
    });
    expect(answer).toEqual({ eventId: 'e', duplicate: false });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe('http://notify:3000/v1/events');
    expect((init!.headers as Record<string, string>).authorization).toBe('Bearer tok');
  });

  it('turns an error answer into NotifyHttpError, permanent or not', async () => {
    const answer = (status: number) =>
      new NotifyClient({
        baseUrl: 'http://n',
        token: async () => 't',
        fetch: (async () => json(status, { code: 'x', message: 'no' })) as typeof globalThis.fetch,
      }).deleteRecipient('a/b');
    for (const [status, permanent] of [
      [422, true],
      [403, true],
      [401, false],
      [429, false],
      [503, false],
    ] as const) {
      const error = await answer(status).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(NotifyHttpError);
      expect((error as NotifyHttpError).permanent).toBe(permanent);
    }
  });
});

describe('deleteNotifications', () => {
  it('sends what to delete in the body, so no name is in an address', async () => {
    const fetch = vi.fn(async (_url: string | URL | Request, _init?: RequestInit) => json(200, { deleted: 2 }));
    const client = new NotifyClient({
      baseUrl: 'http://n',
      token: async () => 't',
      fetch: fetch as typeof globalThis.fetch,
    });
    const which = { hrefPrefix: '/groups/1/', params: { actor: 'Irina' } };
    expect(await client.deleteNotifications(which)).toEqual({ deleted: 2 });
    const [url, init] = fetch.mock.calls[0]!;
    expect([init!.method, url]).toEqual(['POST', 'http://n/v1/notifications/delete']);
    expect(JSON.parse(init!.body as string)).toEqual(which);
  });
});

describe('zitadelToken', () => {
  it('asks once, shares the answer, and keeps it until near expiry', async () => {
    const fetch = vi.fn(async () => json(200, { access_token: 'abc', expires_in: 3600 }));
    const token = zitadelToken({
      issuer: 'https://auth.example.test/',
      clientId: 'c',
      clientSecret: 's',
      notifyProjectId: '42',
      fetch: fetch as unknown as typeof globalThis.fetch,
    });
    expect(await Promise.all([token(), token(), token()])).toEqual(['abc', 'abc', 'abc']);
    expect(await token()).toBe('abc');
    expect(fetch).toHaveBeenCalledTimes(1);
    const body = (fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body as URLSearchParams;
    expect(body.get('scope')).toContain('urn:zitadel:iam:org:project:id:42:aud');
  });

  it('fails when Zitadel refuses', async () => {
    const token = zitadelToken({
      issuer: 'https://auth.example.test',
      clientId: 'c',
      clientSecret: 's',
      notifyProjectId: '42',
      fetch: (async () => json(401, {})) as typeof globalThis.fetch,
    });
    await expect(token()).rejects.toMatchObject({ code: 'token-refused' });
  });
});
