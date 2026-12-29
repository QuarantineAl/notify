import type {
  ChannelsView,
  HistoryPage,
  MeView,
  PostTest,
  PutEmail,
  PutPush,
  SettingsView,
  TestAsked,
  TestView,
} from '../../service/src/admin/admin.contract.js';
import { createValue } from './value.js';

// The only file that talks to the service. The two are built and released
// together, so the types of its answers are taken as they are.

const TIMEOUT_MS = 15_000;
const LOOK_EVERY_MS = 1_000;
const TEST_LIMIT_MS = 30_000;

export type FieldErrors = Record<string, string>;

type Kind = 'login-ended' | 'role-needed' | 'refused' | 'failed';

// Everything that can go wrong with a request. The message is for the reader.
export class ApiError extends Error {
  constructor(
    readonly kind: Kind,
    message: string,
    // What is wrong with which field of a form.
    readonly fields: FieldErrors = {},
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

// Whether the service still lets this login in. The app shows it over
// whatever is open, so no page has to care.
export const access = createValue<'ok' | 'login-ended' | 'role-needed'>('ok');

export type Channels = ChannelsView & {
  // By the server's clock: the device's can be wrong.
  answeredAt: Date;
};

// A failure code, null for a test that worked, or no answer in time.
export type TestOutcome = { code: string | null } | 'no-answer';

export const api = {
  me: (signal?: AbortSignal, timeoutMs?: number) => read<MeView>('me', signal, timeoutMs),
  settings: (signal?: AbortSignal) => read<SettingsView>('settings', signal),
  history: (signal?: AbortSignal) => read<HistoryPage>('history', signal),
  olderHistory: (before: number) => read<HistoryPage>(`history?before=${before}`),

  channels: async (signal?: AbortSignal): Promise<Channels> => {
    const { body, date } = await request('GET', 'channels', { signal });
    return { ...(body as ChannelsView), answeredAt: date };
  },

  saveEmail: (account: PutEmail) => request('PUT', 'settings/email', { body: account }),
  savePush: (token: PutPush) => request('PUT', 'settings/push', { body: token }),
  remove: (channel: 'email' | 'push') => request('DELETE', `settings/${channel}`),

  // The worker does the test, so its answer is fetched until it is there.
  async test(channel: PostTest['channel'], signal?: AbortSignal, limitMs = TEST_LIMIT_MS): Promise<TestOutcome> {
    const { body } = await request('POST', 'tests', { body: { channel } satisfies PostTest, signal });
    const { id } = body as TestAsked;
    const until = Date.now() + limitMs;
    while (Date.now() < until) {
      await pause(LOOK_EVERY_MS, signal);
      const test = await read<TestView>(`tests/${id}`, signal);
      if (test.state === 'done') return { code: test.code };
    }
    return 'no-answer';
  },
};

async function read<T>(path: string, signal?: AbortSignal, timeoutMs?: number): Promise<T> {
  return (await request('GET', path, { signal, timeoutMs })).body as T;
}

interface Options {
  body?: unknown;
  signal?: AbortSignal;
  timeoutMs?: number;
}

async function request(
  method: string,
  path: string,
  { body, signal, timeoutMs = TIMEOUT_MS }: Options = {},
): Promise<{ body: unknown; date: Date }> {
  const timeout = AbortSignal.timeout(timeoutMs);
  let response: Response;
  let answer: unknown = null;
  let isJson: boolean;
  try {
    response = await fetch(`/admin/api/${path}`, {
      method,
      // Tells the login proxy to refuse instead of sending us to the login.
      headers: { Accept: 'application/json', ...(method === 'GET' ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
      // Where a redirect would lead is the login, on another address.
      redirect: 'manual',
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    });
    isJson = response.headers.get('content-type')?.includes('application/json') ?? false;
    if (isJson) answer = await response.json();
  } catch (error) {
    // Whoever asked has left, so there is nobody to tell.
    if (signal?.aborted) throw error;
    throw new ApiError(
      'failed',
      timeout.aborted
        ? 'notify took too long to answer. Try again.'
        : "notify can't be reached. Check your connection and try again.",
    );
  }
  if (response.ok && (isJson || response.status === 204)) {
    return { body: answer, date: new Date(response.headers.get('date') ?? Date.now()) };
  }
  throw problemOf(response, isJson ? answer : null);
}

// `answer` is null when it isn't the service's: then the login proxy or
// another one in front of it has answered.
function problemOf({ type, status }: Response, answer: unknown): ApiError {
  if (status >= 500) {
    return new ApiError(
      'failed',
      "notify could not answer. Try again. If it stays like this, look in notify-admin's log.",
    );
  }
  if (type === 'opaqueredirect' || status === 401 || answer === null) {
    access.set('login-ended');
    return new ApiError('login-ended', 'Your login has ended. Nothing was changed.');
  }
  const {
    code,
    message,
    errors = [],
  } = answer as {
    code: string;
    message: string;
    errors?: { path: string; message: string }[];
  };
  if (code === 'admin-role-needed') {
    access.set('role-needed');
    return new ApiError('role-needed', message);
  }
  return new ApiError('refused', message, Object.fromEntries(errors.map((error) => [error.path, error.message])));
}

function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const stop = () => {
      clearTimeout(timer);
      reject(signal!.reason as Error);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', stop);
      resolve();
    }, ms);
    if (signal?.aborted) stop();
    else signal?.addEventListener('abort', stop, { once: true });
  });
}
