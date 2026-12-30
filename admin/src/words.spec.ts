import { describe, expect, it } from 'vitest';
import { failureMeaning } from '../../service/src/common/failures.js';
import type {
  AccountView,
  CustomerView,
  HistoryEntry,
  MeView,
  Problem,
} from '../../service/src/admin/admin.contract.js';
import type { Customers } from './api.js';
import {
  accountDetail,
  accountTrouble,
  ago,
  channelState,
  failureText,
  historyText,
  problemTrouble,
  time,
  troublesOf,
  when,
  workerOf,
} from './words.js';

const now = new Date('2026-12-29T12:00:00Z');
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();

const view = (workerSeenAt: string | null, customers: CustomerView[] = []): Customers => ({
  workerSeenAt,
  answeredAt: now,
  customers,
});
const account = (changes: Partial<AccountView> = {}): AccountView => ({
  id: 'account-1',
  channel: 'email',
  provider: 'smtp',
  name: 'Mail server',
  smtp: { host: 'smtp.bistro.example', port: 587, user: 'mailer', from: 'hello@bistro.example' },
  changedAt: minutesAgo(600),
  state: 'working',
  failure: null,
  lastSuccessAt: null,
  usedBy: [],
  ...changes,
});
const failing = (code: string, changes: Partial<AccountView> = {}) =>
  account({ state: 'failing', failure: { code, since: minutesAgo(30) }, ...changes });
const bistro = (accounts: AccountView[]): CustomerView => ({
  id: 'customer-1',
  name: 'Bistro Group',
  pausedAt: null,
  removing: false,
  apps: [],
  accounts,
  people: [],
});
const owner: MeView = { id: '1', email: null, owner: true, customers: [] };
const member = (role: 'manager' | 'viewer'): MeView => ({
  id: '301',
  email: null,
  owner: false,
  customers: [{ id: 'customer-1', name: 'Bistro Group', role }],
});
const expo = { provider: 'expo', channel: 'push', name: 'Expo', smtp: null } as const;

describe('the worker', () => {
  it.each([
    [null, 'never seen'],
    [minutesAgo(5), 'seen'],
    [minutesAgo(5.1), 'gone'],
  ])('last seen at %s: %s', (at, expected) => {
    expect(workerOf(view(at))).toBe(expected);
  });
});

describe('a failure', () => {
  it("doesn't say the day of a failure of today", () => {
    const since = new Date();
    const failure = { code: 'mail-refused', since: since.toISOString() };
    expect(failureText(failure, 'viewer')).toBe(`Since ${time(since)}. ${failureMeaning('mail-refused', 'viewer')}`);
  });

  it('has a sentence for a code it does not know', () => {
    expect(failureText({ code: 'Strange', since: minutesAgo(30) }, 'team')).toContain('does not know this code');
  });
});

describe('what is broken', () => {
  it.each([
    ['a refused password', failing('mail-login-refused'), 'Enter the password again'],
    ['a server that is gone', failing('mail-unreachable'), 'Check the mail server'],
    ['a private address', failing('mail-address-private'), 'Check the mail server'],
    ['a refused token', failing('UNAUTHORIZED', expo), 'Enter a new token'],
    ["Expo's own trouble", failing('unreachable', expo), 'Open the account'],
    ['an unreadable password', account({ state: 'unreadable' }), 'Enter the password again'],
    ['unreadable settings', account({ state: 'unreadable', smtp: null }), 'Enter everything again'],
    ['an unreadable token', account({ ...expo, state: 'unreadable' }), 'Enter a new token'],
  ])('offers what helps against %s', (_what, broken, action) => {
    expect(troublesOf(view(minutesAgo(1), [bistro([account(), broken])]), owner)).toEqual([
      expect.objectContaining({
        repair: { action, customerId: 'customer-1', accountId: 'account-1', whose: `${broken.name} of Bistro Group` },
      }),
    ]);
  });

  it('names the customer of a bell that fails', () => {
    const failure = { code: 'event-failed', since: minutesAgo(30) };
    const app = {
      app: 'menuqr',
      publisherId: '1',
      registered: true,
      bell: { state: 'failing', failure } as const,
      accounts: { push: null, email: null },
    };
    expect(troublesOf(view(minutesAgo(1), [{ ...bistro([]), apps: [app] }]), owner)).toMatchObject([
      { title: 'The bell of menuqr is failing for Bistro Group', repair: null },
    ]);
  });

  it('is only the worker when that is gone: the rest is old', () => {
    expect(troublesOf(view(minutesAgo(12), [bistro([failing('mail-refused')])]), owner)).toMatchObject([
      { title: 'The worker does not answer', repair: null },
    ]);
  });

  it('sends nobody but our own people to the log', () => {
    expect(troublesOf(view(minutesAgo(12)), member('manager'))).toEqual([
      {
        title: 'notify has stopped sending',
        text: "It stopped 12 min ago. Nothing is sent until it runs again. Tell notify's team.",
        repair: null,
      },
    ]);
  });

  it('says to each reader what they can do about it', () => {
    const broken = view(minutesAgo(1), [bistro([failing('mail-login-refused')])]);
    expect(troublesOf(broken, member('manager'))[0]!.text).toContain('Enter them again.');
    expect(troublesOf(broken, member('viewer'))[0]!.text).toContain(
      'Someone who can change settings has to enter them again.',
    );
  });

  it('tells damaged settings from a damaged secret, except to who never sees the settings', () => {
    const damaged = account({ state: 'unreadable', smtp: null });
    expect(accountTrouble(damaged, 'manager')).toBe("What is saved can't be read. Enter everything again.");
    expect(accountTrouble(damaged, 'viewer')).toBe(failureMeaning('unreadable', 'viewer'));
  });

  it('is nothing before a worker ever ran', () => {
    expect(troublesOf(view(null, [bistro([failing('mail-refused')])]), owner)).toEqual([]);
  });

  it('is nothing of a customer that is being removed', () => {
    const removing = { ...bistro([failing('mail-refused')]), removing: true };
    expect(troublesOf(view(minutesAgo(1), [removing]), owner)).toEqual([]);
  });
});

describe('a problem on the dashboard', () => {
  const both: MeView = {
    ...member('manager'),
    customers: [...member('manager').customers, { id: 'customer-2', name: 'Salon Arta', role: 'viewer' }],
  };
  const mail = (changes: Partial<Problem & { kind: 'account' }> = {}): Problem => ({
    kind: 'account',
    customerId: 'customer-1',
    customerName: 'Bistro Group',
    accountId: 'account-1',
    accountName: 'Mail server',
    channel: 'email',
    code: 'mail-login-refused',
    since: minutesAgo(30),
    apps: ['bookings', 'menuqr'],
    ...changes,
  });
  const events = (number: number): Problem => ({
    kind: 'events',
    customerId: 'customer-1',
    customerName: 'Bistro Group',
    number,
    since: minutesAgo(30),
  });

  it.each<[string, Partial<Problem & { kind: 'account' }>, string]>([
    ['a refused password', {}, 'Enter the password again'],
    ['an unreadable password', { code: 'unreadable' }, 'Enter the password again'],
    ['a server that is gone', { code: 'mail-unreachable' }, 'Check the mail server'],
    ['a refused token', { channel: 'push', code: 'UNAUTHORIZED' }, 'Enter a new token'],
    ["Expo's own trouble", { channel: 'push', code: 'http-503' }, 'Open the account'],
    ['a code nobody knows', { code: 'unknown' }, 'Check the mail server'],
  ])('offers what helps against %s', (_what, changes, action) => {
    expect(problemTrouble(mail(changes), owner, now).repair).toEqual({
      action,
      customerId: 'customer-1',
      accountId: 'account-1',
      whose: 'Mail server of Bistro Group',
    });
  });

  it('says whose it is to who sees several customers, and which apps it is about', () => {
    const text = expect.stringMatching(
      /^Since .+\. The mail server refused the user or the password\. Enter them again\. The account Mail server sends the emails of bookings and menuqr\.$/,
    );
    expect(problemTrouble(mail(), owner, now)).toMatchObject({ title: 'Email is failing for Bistro Group', text });
    expect(problemTrouble(mail(), both, now)).toMatchObject({ title: 'Email is failing for Bistro Group', text });
    expect(problemTrouble(mail(), member('manager'), now)).toMatchObject({ title: 'Email is failing', text });
  });

  it('tells an account that no app uses, and one that can not send at all', () => {
    const push = mail({ channel: 'push', accountName: 'Expo', code: 'unreadable', apps: [] });
    const { title, text } = problemTrouble(push, owner, now);
    expect(title).toBe("Push can't be sent for Bistro Group");
    expect(text).toContain('No app uses the account Expo now.');
  });

  it('is short beside others, but says who can repair it to who can not', () => {
    expect(problemTrouble(mail(), owner, now).brief).toMatch(/^Since .+, for bookings and menuqr\.$/);
    expect(problemTrouble(mail({ apps: [] }), owner, now).brief).toMatch(/^Since [^,]+\.$/);
    const theirs = problemTrouble(mail(), member('viewer'), now);
    expect(theirs.brief).toContain('Someone who can change settings has to enter them again.');
    expect(theirs.brief).not.toContain('The account');
    const gone = problemTrouble({ kind: 'worker', seenAt: minutesAgo(12) }, owner, now);
    expect(gone.brief).toBe(gone.text);
  });

  it('has no button for who may only look, and says who can do it', () => {
    for (const me of [member('viewer'), { ...both, customers: both.customers.toReversed().slice(0, 1) }]) {
      const { text, repair } = problemTrouble(mail(), me, now);
      expect(repair).toBeNull();
      expect(text).toContain('Someone who can change settings has to enter them again.');
    }
  });

  it('counts the events that failed, and leads everyone to them', () => {
    const repair = { customerId: 'customer-1', accountId: null, action: 'See failed events', whose: 'Bistro Group' };
    const one = problemTrouble(events(1), owner, now);
    expect(one).toMatchObject({ title: '1 event failed for Bistro Group', repair });
    expect(one.text).toMatch(
      /^Since .+, an event could not be put in the bell, so people are missing news\. It is kept for 7 days\.$/,
    );
    for (const role of ['manager', 'viewer'] as const) {
      const theirs = problemTrouble(events(1240), member(role), now);
      expect(theirs).toMatchObject({ title: '1,240 events failed', repair });
      expect(theirs.text).toMatch(/, events could not be put .+ Each is kept for 7 days\.$/);
    }
  });

  it('is the worker too', () => {
    const gone = { kind: 'worker', seenAt: minutesAgo(12) } as const;
    expect(problemTrouble(gone, owner, now).title).toBe('The worker does not answer');
    expect(problemTrouble(gone, member('viewer'), now).title).toBe('notify has stopped sending');
  });
});

describe('the state of a channel', () => {
  it.each([
    ['none without an account', [], null],
    ["another channel's does not count", [account(expo)], null],
    [
      'the worst of several',
      [account(), account({ state: 'unreadable' }), account({ state: 'untested' })],
      'unreadable',
    ],
    ['untested before working', [account(), account({ state: 'untested' })], 'untested'],
  ])('%s', (_what, accounts, expected) => {
    expect(channelState(bistro(accounts), 'email')).toBe(expected);
  });
});

describe('the line of an account', () => {
  it('says where, for which apps and how it goes', () => {
    const at = new Date();
    const used = account({ usedBy: ['bookings', 'menuqr'], lastSuccessAt: at.toISOString() });
    expect(accountDetail(used, 'seen', 'team')).toBe(
      `smtp.bistro.example, used by bookings and menuqr. Last sent today at ${time(at)}.`,
    );
    expect(accountDetail(account({ ...expo, state: 'untested' }), 'seen', 'team')).toBe(
      'No app uses it. Nothing was sent or tested since it was saved.',
    );
  });

  it('leaves out how it goes while no worker has said so', () => {
    expect(accountDetail(account({ state: 'untested' }), 'never seen', 'team')).toBe(
      'smtp.bistro.example, no app uses it.',
    );
  });
});

describe('the history', () => {
  it.each<[string, Partial<HistoryEntry>]>([
    ['Added the customer Bistro', { action: 'added', object: 'customer' }],
    ['Renamed the customer to Bistro', { action: 'changed', object: 'customer', fields: ['name'] }],
    ['Paused sending', { action: 'paused', object: 'customer' }],
    ['Resumed sending', { action: 'resumed', object: 'customer' }],
    ['Added the app Bistro', { action: 'added', object: 'app' }],
    ['Changed the machine user of Bistro', { action: 'changed', object: 'app', fields: ['publisherId'] }],
    ['Changed which account Bistro sends pushes with', { action: 'changed', object: 'app', fields: ['push'] }],
    ['Tested the account Bistro', { action: 'tested', object: 'account' }],
    ['Removed the account Bistro', { action: 'removed', object: 'account' }],
    ['Renamed an account to Bistro', { action: 'changed', object: 'account', fields: ['name'] }],
    [
      'Changed the server, user and token of the account Bistro',
      {
        action: 'changed',
        object: 'account',
        fields: ['host', 'user', 'accessToken'],
      },
    ],
    ['Gave Bistro access', { action: 'added', object: 'person' }],
    ['Changed what Bistro can do', { action: 'changed', object: 'person', fields: ['role'] }],
    ['Took access from Bistro', { action: 'removed', object: 'person' }],
    ['Removed the customer Bistro', { action: 'removed', object: 'customer' }],
    ['Refused PATCH /customers/:id', { action: 'refused', object: 'request', subject: 'PATCH /customers/:id' }],
    ['Sent 1 failed event of Bistro again', { action: 'retried', object: 'event', number: 1 }],
    ['Discarded 80 failed events of Bistro', { action: 'discarded', object: 'event', number: 80 }],
    ['Looked someone up in Bistro', { action: 'looked-up', object: 'person' }],
    // One from a later version, or from before the customers.
    ['exported key', { action: 'exported', object: 'key', subject: null }],
  ])('%s', (text, changes) => {
    const entry = {
      at: minutesAgo(1),
      by: { team: true, email: null },
      action: '',
      object: '',
      customer: null,
      subject: 'Bistro',
      fields: [],
      number: null,
    };
    expect(historyText({ ...entry, ...changes })).toBe(text);
  });
});

describe('times', () => {
  // Noon on this device, wherever it is.
  const noon = new Date(2026, 11, 29, 12, 0);

  it.each([
    [new Date(2026, 11, 29, 9, 5), 'today at 09:05'],
    [new Date(2026, 11, 28, 23, 59), 'yesterday at 23:59'],
    [new Date(2026, 11, 27, 10, 12), '27 Dec at 10:12'],
    [new Date(2025, 11, 29, 10, 12), '29 Dec 2025 at 10:12'],
  ])('%s', (at, expected) => {
    expect(when(at.toISOString(), noon)).toBe(expected);
  });

  it.each([
    [-3, '0 s ago'],
    [20, '20 s ago'],
    [60, '1 min ago'],
    [3_599, '59 min ago'],
    [7_200, '2 h ago'],
    [90_000, '1 day ago'],
    [180_000, '2 days ago'],
  ])('%i seconds', (seconds, expected) => {
    expect(ago(new Date(now.getTime() - seconds * 1_000).toISOString(), now)).toBe(expected);
  });
});
