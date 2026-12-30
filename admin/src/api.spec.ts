import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { access, api, ApiError, rightsInDoubt } from './api.js';

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const html = (status: number) =>
  new Response('<html>Sign in</html>', { status, headers: { 'content-type': 'text/html' } });

describe('api', () => {
  const fetched = vi.fn<typeof fetch>();
  const problem = async (work: Promise<unknown>): Promise<ApiError> => {
    const error = await work.then(
      () => null,
      (thrown: unknown) => thrown,
    );
    expect(error).toBeInstanceOf(ApiError);
    return error as ApiError;
  };

  beforeEach(() => {
    vi.stubGlobal('fetch', fetched);
  });

  afterEach(() => {
    fetched.mockReset();
    access.set('ok');
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('sends a change as JSON, also one without a body', async () => {
    fetched.mockImplementation(async () => json(422, { code: 'too-many-tests', message: 'Later' }));
    await problem(api.test('customer-1', 'account-1'));
    expect(fetched.mock.calls).toMatchObject([
      [
        '/admin/api/customers/customer-1/accounts/account-1/tests',
        { method: 'POST', body: undefined, headers: { 'Content-Type': 'application/json' } },
      ],
    ]);
  });

  it('sends each change to its route', async () => {
    fetched.mockImplementation(async () => json(201, { id: 'new-1' }));
    const account = { provider: 'expo', name: 'Expo', accessToken: 'made-up' } as const;
    expect(await api.addCustomer({ name: 'Bistro' })).toEqual({ id: 'new-1' });
    await api.changeCustomer('c', { paused: true });
    await api.addApp('c', { app: 'menuqr', publisherId: '1' });
    await api.changeApp('c', 'menuqr', { accounts: { push: null } });
    expect(await api.addAccount('c', account)).toEqual({ id: 'new-1' });
    await api.changeAccount('c', 'a', account);
    await api.removeAccount('c', 'a');
    await api.addPerson('c', { id: '301', role: 'viewer' });
    await api.changePerson('c', '301', { role: 'manager' });
    await api.removePerson('c', '301');
    await api.removeCustomer('c', 'Bistro');
    await api.history({ customer: 'c', before: 7 });
    expect(fetched.mock.calls.map(([path, options]) => [options!.method, path, options!.body])).toEqual([
      ['POST', '/admin/api/customers', '{"name":"Bistro"}'],
      ['PATCH', '/admin/api/customers/c', '{"paused":true}'],
      ['POST', '/admin/api/customers/c/apps', '{"app":"menuqr","publisherId":"1"}'],
      ['PATCH', '/admin/api/customers/c/apps/menuqr', '{"accounts":{"push":null}}'],
      ['POST', '/admin/api/customers/c/accounts', JSON.stringify(account)],
      ['PUT', '/admin/api/customers/c/accounts/a', JSON.stringify(account)],
      ['DELETE', '/admin/api/customers/c/accounts/a', undefined],
      ['POST', '/admin/api/customers/c/people', '{"id":"301","role":"viewer"}'],
      ['PATCH', '/admin/api/customers/c/people/301', '{"role":"manager"}'],
      ['DELETE', '/admin/api/customers/c/people/301', undefined],
      ['POST', '/admin/api/customers/c/removal', '{"name":"Bistro"}'],
      ['GET', '/admin/api/history?customer=c&before=7', undefined],
    ]);
  });

  it.each([202, 204])('takes a %i without a body as done', async (status) => {
    fetched.mockResolvedValue(new Response(null, { status }));
    await api.removeCustomer('c', 'Bistro');
    expect(access.get()).toBe('ok');
  });

  it("gives the time of the server's answer, not the device's", async () => {
    const view = { workerSeenAt: null, customers: [] };
    fetched.mockResolvedValue(json(200, view, { date: 'Tue, 01 Jan 2030 10:00:00 GMT' }));
    expect(await api.customers()).toEqual({ ...view, answeredAt: new Date('2030-01-01T10:00:00Z') });
  });

  it('passes on what the service refused, with the fields', async () => {
    const errors = [{ path: 'password', message: 'Needed' }];
    fetched.mockResolvedValue(json(422, { code: 'password-needed', message: 'The password is needed', errors }));
    expect(await problem(api.test('customer-1', 'account-1'))).toMatchObject({
      kind: 'refused',
      message: 'The password is needed',
      fields: { password: 'Needed' },
    });
    expect(access.get()).toBe('ok');
  });

  it.each([
    ['a 401', () => json(401, { code: 'unauthorized', message: 'A login is needed' })],
    ["the login proxy's own page", () => html(200)],
    ["the login proxy's refusal", () => html(403)],
    // What a browser makes of a redirect to the login.
    ['a redirect', () => Object.defineProperty(new Response(null), 'type', { value: 'opaqueredirect' })],
  ])('knows from %s that the login has ended', async (_what, answer) => {
    fetched.mockResolvedValue(answer());
    expect(await problem(api.me())).toMatchObject({ kind: 'login-ended' });
    expect(access.get()).toBe('login-ended');
  });

  it.each(['login-ended', 'login-end-read'] as const)(
    'knows from an answer that the login works again: %s',
    async (old) => {
      access.set(old);
      fetched.mockResolvedValue(json(200, { email: null }));
      await api.me();
      expect(access.get()).toBe('ok');
    },
  );

  it('says that nothing was changed only of a change', async () => {
    fetched.mockImplementation(async () => html(200));
    expect((await problem(api.me())).message).not.toContain('Nothing was changed');
    expect((await problem(api.test('customer-1', 'account-1'))).message).toContain('Nothing was changed');
  });

  it('knows when the login lacks the role', async () => {
    fetched.mockResolvedValue(json(403, { code: 'role-needed', message: 'The role is needed' }));
    expect(await problem(api.me())).toMatchObject({ kind: 'role-needed' });
    expect(access.get()).toBe('role-needed');
  });

  it.each([
    [403, 'not-allowed', 1],
    [403, 'role-needed', 1],
    [404, 'not-found', 1],
    [422, 'last-manager', 0],
    [500, 'internal-error', 0],
  ])('a %i %s puts in doubt what this login may do: %i', async (status, code, times) => {
    const doubted = vi.fn<() => void>();
    const stop = rightsInDoubt.subscribe(doubted);
    fetched.mockImplementation(async () => json(status, { code, message: 'No' }));
    await problem(api.changeCustomer('c', { paused: true }));
    expect(doubted).toHaveBeenCalledTimes(times);
    // Its own answer is the newest there is: asking again would never end.
    await problem(api.me());
    expect(doubted).toHaveBeenCalledTimes(times);
    stop();
  });

  it.each([
    ['an error of the service', () => json(500, { code: 'internal-error', message: 'Something went wrong' })],
    ['a proxy without the service', () => html(502)],
  ])('has a plain message for %s', async (_what, answer) => {
    fetched.mockResolvedValue(answer());
    expect(await problem(api.me())).toMatchObject({
      kind: 'failed',
      message: expect.stringContaining("tell notify's team"),
    });
    expect(access.get()).toBe('ok');
  });

  it('sends the owner to the log of the page, and nobody else', async () => {
    const text = async () => (await problem(api.changeCustomer('c', { paused: true }))).message;
    const answers = (owner: boolean) =>
      fetched.mockImplementation(async (path) =>
        (path as string).endsWith('/me') ? json(200, { owner }) : json(500, { code: 'internal-error' }),
      );
    answers(true);
    await api.me();
    expect(await text()).toBe("notify could not answer. Try again. If it stays like this, look in notify-admin's log.");
    answers(false);
    await api.me();
    expect(await text()).toBe("notify could not answer. Try again. If it stays like this, tell notify's team.");
  });

  it('has a plain message without a connection', async () => {
    fetched.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await problem(api.me())).toMatchObject({
      kind: 'failed',
      message: expect.stringContaining("can't be reached"),
    });
  });

  // Never answers, until it is told to stop.
  const silence: typeof fetch = (_path, options) =>
    new Promise((_resolve, reject) => {
      options!.signal!.addEventListener('abort', () => reject(options!.signal!.reason as Error));
    });

  it('gives up on a slow answer', async () => {
    fetched.mockImplementation(silence);
    expect(await problem(api.me(undefined, { timeoutMs: 20 }))).toMatchObject({
      kind: 'too-slow',
      message: expect.stringContaining('too long'),
    });
  });

  it('is quiet when the asker has left', async () => {
    fetched.mockImplementation(silence);
    const left = new AbortController();
    const asked = api.me(left.signal);
    left.abort();
    await expect(asked).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('waits no longer for the answer of a test than its limit', async () => {
    fetched.mockResolvedValueOnce(json(202, { id: 'test-1' })).mockImplementation(silence);
    const started = Date.now();
    expect(await api.test('customer-1', 'account-1', undefined, 1_100)).toBe('no-answer');
    expect(Date.now() - started).toBeLessThan(3_000);
  });

  describe('a test', () => {
    const waiting = () => json(200, { state: 'waiting' });
    const done = (code: string | null) => json(200, { state: 'done', code });

    beforeEach(() => {
      vi.useFakeTimers();
      fetched.mockResolvedValueOnce(json(202, { id: 'test-1' }));
    });

    it.each([null, 'mail-refused'])('is asked for, then looked at every second (%s)', async (code) => {
      fetched.mockResolvedValueOnce(waiting()).mockResolvedValueOnce(done(code));
      const outcome = api.test('customer-1', 'account-1');
      await vi.advanceTimersByTimeAsync(1_000);
      expect(fetched).toHaveBeenCalledTimes(2);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(await outcome).toEqual({ code });
      expect(fetched.mock.calls.map(([path]) => path)).toEqual([
        '/admin/api/customers/customer-1/accounts/account-1/tests',
        '/admin/api/customers/customer-1/tests/test-1',
        '/admin/api/customers/customer-1/tests/test-1',
      ]);
    });

    // Another test of the same customer may have to end first.
    it('is given up after 60 seconds, not before', async () => {
      fetched.mockImplementation(async () => waiting());
      let outcome: unknown = null;
      void api.test('customer-1', 'account-1').then((result) => (outcome = result));
      await vi.advanceTimersByTimeAsync(59_000);
      expect(outcome).toBeNull();
      await vi.advanceTimersByTimeAsync(1_000);
      expect(outcome).toBe('no-answer');
    });

    it('is no longer looked at when the page is left', async () => {
      fetched.mockImplementation(async () => waiting());
      const left = new AbortController();
      const outcome = expect(api.test('customer-1', 'account-1', left.signal)).rejects.toMatchObject({
        name: 'AbortError',
      });
      await vi.advanceTimersByTimeAsync(1_000);
      left.abort();
      await outcome;
      const looks = fetched.mock.calls.length;
      await vi.advanceTimersByTimeAsync(5_000);
      expect(fetched).toHaveBeenCalledTimes(looks);
    });
  });
});
