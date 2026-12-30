import type {
  Added,
  CustomersView,
  DashboardView,
  FailedEventsDone,
  FailedEventsPage,
  HistoryPage,
  LookupView,
  MeView,
  PatchApp,
  PatchCustomer,
  PatchPerson,
  PostAccount,
  PostApp,
  PostCustomer,
  PostFailedEvents,
  PostLookup,
  PostPerson,
  PostRemoval,
  PutAccount,
  TestAsked,
  TestView,
} from '../../service/src/admin/admin.contract.js';
import { type EventFilters, type Filters, writeFilters } from './filters.js';
import { createValue } from './value.js';

// The only file that talks to the service. Its answers aren't checked at run
// time (rule FETS-02): page and API ship in one image, so the types they
// share can't differ between them.

const TIMEOUT_MS = 15_000;
const LOOK_EVERY_MS = 1_000;
// The worker does one test per customer at a time, and each may take 25
// seconds: this one may stand behind another.
const TEST_LIMIT_MS = 60_000;

export type FieldErrors = Record<string, string>;

type Kind = 'login-ended' | 'role-needed' | 'not-allowed' | 'not-found' | 'refused' | 'too-slow' | 'failed';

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
// whatever is open, so no page has to care. 'login-end-read': it has ended,
// and the reader closed the message, for example to copy what they typed.
export const access = createValue<'ok' | 'login-ended' | 'login-end-read' | 'role-needed'>('ok');

export const loginHasEnded = (): boolean => access.get() === 'login-ended' || access.get() === 'login-end-read';

// Counts the times that something made it doubtful that this login may still
// do what `me` said: then me.ts asks again.
export const rightsInDoubt = createValue(0);
export const doubtRights = (): void => rightsInDoubt.set(rightsInDoubt.get() + 1);

// Whether the newest `me` said that the reader is notify's owner, who can look
// in its logs.
let isOwner = false;

export const LOGIN_ENDED = 'Your login has ended.';

export type Customers = CustomersView & {
  // By the server's clock: the device's can be wrong.
  answeredAt: Date;
};

export type Dashboard = DashboardView & { answeredAt: Date };

// A failure code, null for a test that worked, or no answer in time.
export type TestOutcome = { code: string | null } | 'no-answer';

export const api = {
  me: async (signal?: AbortSignal, options: Pick<Options, 'timeoutMs' | 'inBackground'> = {}) => {
    const mine = (await request('GET', 'me', { signal, ...options })).body as MeView;
    isOwner = mine.owner;
    return mine;
  },
  // Of one customer or of all, after the page whose `next` is `before`.
  history: ({ customer, before }: { customer?: string; before?: number }, signal?: AbortSignal) => {
    const query = [customer && `customer=${customer}`, before && `before=${before}`].filter(Boolean).join('&');
    return read<HistoryPage>(`history${query && `?${query}`}`, signal);
  },

  dashboard: async (filters: Filters, signal?: AbortSignal, inBackground?: boolean): Promise<Dashboard> => {
    const { body, date } = await request('GET', `dashboard${writeFilters(filters)}`, { signal, inBackground });
    return { ...(body as DashboardView), answeredAt: date };
  },

  // The events that failed for good, after the page whose `next` is `before`.
  failedEvents: async (
    filters: EventFilters,
    before: string | null,
    signal?: AbortSignal,
    inBackground?: boolean,
  ): Promise<FailedEventsPage> => {
    const query = new URLSearchParams({ ...filters, ...(before && { before }) });
    const path = query.size ? `failed-events?${query.toString()}` : 'failed-events';
    return (await request('GET', path, { signal, inBackground })).body as FailedEventsPage;
  },
  actOnFailedEvents: async (customerId: string, body: PostFailedEvents) =>
    (await request('POST', `customers/${customerId}/failed-events`, { body })).body as FailedEventsDone,

  // In the body: an address must not get into an access log.
  findPerson: async (customerId: string, app: string, body: PostLookup, signal?: AbortSignal) =>
    (await request('POST', `customers/${customerId}/apps/${app}/lookups`, { body, signal })).body as LookupView,

  customers: async (signal?: AbortSignal, inBackground?: boolean): Promise<Customers> => {
    const { body, date } = await request('GET', 'customers', { signal, inBackground });
    return { ...(body as CustomersView), answeredAt: date };
  },

  addCustomer: (body: PostCustomer) => add('customers', body),
  changeCustomer: (id: string, body: PatchCustomer) => request('PATCH', `customers/${id}`, { body }),
  removeCustomer: (id: string, name: string) => {
    const body: PostRemoval = { name };
    return request('POST', `customers/${id}/removal`, { body });
  },
  addApp: (customerId: string, body: PostApp) => request('POST', `customers/${customerId}/apps`, { body }),
  changeApp: (customerId: string, app: string, body: PatchApp) =>
    request('PATCH', `customers/${customerId}/apps/${app}`, { body }),
  addAccount: (customerId: string, body: PostAccount) => add(`customers/${customerId}/accounts`, body),
  changeAccount: (customerId: string, id: string, body: PutAccount) =>
    request('PUT', `customers/${customerId}/accounts/${id}`, { body }),
  removeAccount: (customerId: string, id: string) => request('DELETE', `customers/${customerId}/accounts/${id}`),
  addPerson: (customerId: string, body: PostPerson) => request('POST', `customers/${customerId}/people`, { body }),
  changePerson: (customerId: string, id: string, body: PatchPerson) =>
    request('PATCH', `customers/${customerId}/people/${id}`, { body }),
  removePerson: (customerId: string, id: string) => request('DELETE', `customers/${customerId}/people/${id}`),

  // The worker does the test, so its answer is fetched until it is there.
  async test(
    customerId: string,
    accountId: string,
    signal?: AbortSignal,
    limitMs = TEST_LIMIT_MS,
  ): Promise<TestOutcome> {
    const customer = `customers/${customerId}`;
    const { body } = await request('POST', `${customer}/accounts/${accountId}/tests`, { signal });
    const { id } = body as TestAsked;
    const until = Date.now() + limitMs;
    for (;;) {
      await pause(LOOK_EVERY_MS, signal);
      const left = until - Date.now();
      if (left <= 0) return 'no-answer';
      try {
        const test = await read<TestView>(`${customer}/tests/${id}`, signal, Math.min(left, TIMEOUT_MS));
        if (test.state === 'done') return { code: test.code };
      } catch (error) {
        // Cut short by the limit, not slow by itself.
        if (left < TIMEOUT_MS && error instanceof ApiError && error.kind === 'too-slow') return 'no-answer';
        throw error;
      }
    }
  },
};

async function read<T>(path: string, signal?: AbortSignal, timeoutMs?: number): Promise<T> {
  return (await request('GET', path, { signal, timeoutMs })).body as T;
}

async function add(path: string, body: unknown): Promise<Added> {
  return (await request('POST', path, { body })).body as Added;
}

interface Options {
  body?: unknown;
  signal?: AbortSignal;
  timeoutMs?: number;
  // Nobody pressed anything for it.
  inBackground?: boolean;
}

async function request(
  method: string,
  path: string,
  { body, signal, timeoutMs = TIMEOUT_MS, inBackground = false }: Options = {},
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
    throw timeout.aborted
      ? new ApiError('too-slow', 'notify took too long to answer. Try again.')
      : new ApiError('failed', "notify can't be reached. Check your connection and try again.");
  }
  // Some changes are answered without a body. The login proxy never uses these.
  if (response.ok && (isJson || response.status === 202 || response.status === 204)) {
    if (loginHasEnded()) {
      access.set('ok');
      // It may be somebody else's.
      if (path !== 'me') doubtRights();
    }
    return { body: answer, date: new Date(response.headers.get('date') ?? Date.now()) };
  }
  const problem = problemOf(method, response, isJson ? answer : null);
  if (problem.kind === 'role-needed') access.set('role-needed');
  // Not again in the background once it was read.
  if (problem.kind === 'login-ended' && !(inBackground && loginHasEnded())) access.set('login-ended');
  // `me` is the newest answer there is, so it doesn't lead to another one.
  if (path !== 'me' && ['role-needed', 'not-allowed', 'not-found'].includes(problem.kind)) doubtRights();
  throw problem;
}

// `answer` is null when it isn't the service's: then the login proxy or
// another one in front of it has answered.
function problemOf(method: string, { type, status }: Response, answer: unknown): ApiError {
  if (status >= 500) {
    const then = isOwner ? "look in notify-admin's log" : "tell notify's team";
    return new ApiError('failed', `notify could not answer. Try again. If it stays like this, ${then}.`);
  }
  if (type === 'opaqueredirect' || status === 401 || answer === null) {
    return new ApiError('login-ended', `${LOGIN_ENDED}${method === 'GET' ? '' : ' Nothing was changed.'}`);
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
  if (code === 'role-needed') return new ApiError('role-needed', message);
  if (code === 'not-allowed' || code === 'not-found') return new ApiError(code, message);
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
