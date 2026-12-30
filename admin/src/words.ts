import type {
  AccountChannel,
  AccountState,
  AccountView,
  CustomerView,
  HistoryEntry,
  MemberRole,
  MeView,
  PersonView,
  Problem,
} from '../../service/src/admin/admin.contract.js';
import { failureMeaning, type Reader } from '../../service/src/common/failures.js';
import { isGone } from '../../service/src/common/worker-gone.js';
import type { Customers } from './api.js';
import { rightsOf } from './rights.js';

const inFull = new Intl.NumberFormat('en-US');
export const number = (value: number): string => inFull.format(value);

// "1 push", "2 pushes".
export const counted = (value: number, one: string, several: string): string =>
  `${number(value)} ${value === 1 ? one : several}`;

// How much the accounts' states say: the worker writes them.
export type Worker = 'never seen' | 'seen' | 'gone';

export function workerOf({ workerSeenAt, answeredAt }: Customers): Worker {
  if (!workerSeenAt) return 'never seen';
  return isGone(new Date(workerSeenAt), answeredAt) ? 'gone' : 'seen';
}

export const STATE_NAMES: Record<AccountState, string> = {
  untested: 'Untested',
  working: 'Working',
  failing: 'Failing',
  unreadable: 'Unreadable',
};

// ---- What is broken ----

export interface Trouble {
  title: string;
  text: string;
  // The account whose form repairs it, and what to do there. Without an account
  // it is the customer's failed events. Null: nothing on this page does.
  // `whose` tells two such links apart.
  repair: { customerId: string; accountId: string | null; action: string; whose: string } | null;
}

// Nothing before the first worker reported: until then nobody knows. And
// nothing of a customer that is being removed: nobody can repair it any more.
export function troublesOf(view: Customers, me: MeView): Trouble[] {
  switch (workerOf(view)) {
    case 'never seen':
      return [];
    case 'gone':
      return [workerGone(view, me.owner)];
    case 'seen':
      return view.customers
        .filter(({ removing }) => !removing)
        .map((customer) => ({ customer, reader: rightsOf(me, customer).reader }))
        .flatMap(({ customer, reader }) => [
          ...customer.apps.flatMap(({ app, bell }) =>
            bell.failure
              ? [
                  {
                    title: `The bell of ${app} is failing for ${customer.name}`,
                    text: failureText(bell.failure, reader),
                    repair: null,
                  },
                ]
              : [],
          ),
          ...customer.accounts.filter(isBroken).map((account) => ({
            title: `${account.name} ${account.state === 'failing' ? 'is failing' : "can't send"} for ${customer.name}`,
            text: `${accountTrouble(account, reader)} ${capital(useOf(account))}.`,
            repair: {
              customerId: customer.id,
              accountId: account.id,
              action: repairOf(account),
              whose: `${account.name} of ${customer.name}`,
            },
          })),
        ]);
  }
}

// `forTeam`: a customer's people know no worker, and can't look in its log.
export function workerGone(
  { workerSeenAt, answeredAt }: Pick<Customers, 'workerSeenAt' | 'answeredAt'>,
  forTeam: boolean,
): Trouble {
  const seen = workerSeenAt && ago(workerSeenAt, answeredAt);
  if (!forTeam) {
    return {
      title: 'notify has stopped sending',
      text: `${seen ? `It stopped ${seen}. ` : ''}Nothing is sent until it runs again. Tell notify's team.`,
      repair: null,
    };
  }
  return {
    title: 'The worker does not answer',
    text: `${seen ? `It was last seen ${seen}. ` : ''}Nothing is sent until notify-worker runs again. Look in its log.`,
    repair: null,
  };
}

// Before the first worker reported.
export const workerNeverSeen = (forTeam: boolean): string =>
  forTeam
    ? 'notify-worker has not reported yet. It sends everything, and reports as soon as it runs.'
    : 'notify has not started sending yet. Here you see how it goes as soon as it has.';

// When a test has no result in time.
export const noTestResult = (reader: Reader): string =>
  reader === 'team'
    ? "The worker does not answer. The test may still arrive. If it doesn't, look in notify-worker's log."
    : "notify can't say yet how the test went. It may still arrive. If it doesn't, tell notify's team.";

const isBroken = ({ state }: AccountView): boolean => state === 'failing' || state === 'unreadable';

// What is wrong with an account and what to do, or null.
export function accountTrouble({ provider, state, smtp, failure }: AccountView, reader: Reader): string | null {
  if (state === 'failing') return failureText(failure, reader);
  if (state !== 'unreadable') return null;
  // A viewer is never told the settings, so there it means nothing.
  const isDamaged = provider === 'smtp' && !smtp && reader !== 'viewer';
  return failureMeaning(isDamaged ? 'unreadable-settings' : 'unreadable', reader);
}

const LOGIN_REFUSED = ['mail-login-refused', 'AUTHENTICATION_ERROR', 'UNAUTHORIZED'];

function repairOf({ provider, channel, state, smtp, failure }: AccountView): string {
  if (provider === 'smtp' && !smtp) return 'Enter everything again';
  return repairFor(channel, state === 'unreadable' ? 'unreadable' : (failure?.code ?? ''));
}

function repairFor(channel: AccountChannel, code: string): string {
  if (code === 'unreadable' || LOGIN_REFUSED.includes(code)) {
    return channel === 'email' ? 'Enter the password again' : 'Enter a new token';
  }
  // Expo's other failures are its own or the app's, not the token's.
  return channel === 'email' ? 'Check the mail server' : 'Open the account';
}

// The same for the dashboard, which knows less about each account.
// `brief`: for a row among others, where the button says the rest.
export function problemTrouble(problem: Problem, me: MeView, now: Date): Trouble & { brief: string } {
  const withBrief = (trouble: Trouble) => ({ ...trouble, brief: trouble.text });
  if (problem.kind === 'worker') {
    return withBrief(workerGone({ workerSeenAt: problem.seenAt, answeredAt: now }, me.owner));
  }
  const { customerId, customerName, since } = problem;
  const { manage, reader } = rightsOf(me, { id: customerId, removing: false });
  const whose = me.owner || me.customers.length > 1 ? ` for ${customerName}` : '';
  if (problem.kind === 'events') {
    const isOne = problem.number === 1;
    return withBrief({
      title: `${counted(problem.number, 'event', 'events')} failed${whose}`,
      text: `Since ${sinceWhen(since)}, ${isOne ? 'an event' : 'events'} could not be put in the bell, so people are missing news. ${isOne ? 'It' : 'Each'} is kept for 7 days.`,
      // Everyone may look at them.
      repair: { customerId, accountId: null, action: 'See failed events', whose: customerName },
    });
  }
  const { accountId, accountName, channel, code, apps } = problem;
  const messages = channel === 'email' ? 'emails' : 'pushes';
  const failure = failureText({ code, since }, reader);
  return {
    title: `${CHANNEL_NAMES[channel]} ${code === 'unreadable' ? "can't be sent" : 'is failing'}${whose}`,
    text: `${failure} ${
      apps.length
        ? `The account ${accountName} sends the ${messages} of ${inWords(apps)}.`
        : `No app uses the account ${accountName} now.`
    }`,
    brief: manage ? `Since ${sinceWhen(since)}${apps.length ? `, for ${inWords(apps)}` : ''}.` : failure,
    repair: manage
      ? { customerId, accountId, action: repairFor(channel, code), whose: `${accountName} of ${customerName}` }
      : null,
  };
}

// The link back to the list. A customer's people don't see all of them.
export const listName = ({ owner }: MeView): string => (owner ? 'All customers' : 'Your customers');

// ---- Accounts ----

export const CHANNELS: AccountChannel[] = ['push', 'email'];
export const CHANNEL_NAMES: Record<AccountChannel, string> = { push: 'Push', email: 'Email' };

const WORST_FIRST: AccountState[] = ['unreadable', 'failing', 'untested', 'working'];

// Of the worst of a customer's accounts for this channel. Null: it has none.
export function channelState({ accounts }: CustomerView, channel: AccountChannel): AccountState | null {
  const states = accounts.filter((account) => account.channel === channel).map(({ state }) => state);
  return WORST_FIRST.find((state) => states.includes(state)) ?? null;
}

export const useOf = ({ usedBy }: AccountView): string =>
  usedBy.length ? `used by ${inWords(usedBy)}` : 'no app uses it';

// Where it sends, for which apps, and how that goes.
export function accountDetail(account: AccountView, worker: Worker, reader: Reader): string {
  const { channel, state, smtp, lastSuccessAt } = account;
  // A server's name is written as it is, also at the start.
  const what = smtp ? `${smtp.host}, ${useOf(account)}.` : `${capital(useOf(account))}.`;
  if (worker === 'never seen') return what;
  const last = lastSuccessAt && `Last ${channel === 'email' ? 'sent' : 'accepted'} ${when(lastSuccessAt)}.`;
  const how =
    state === 'untested' ? 'Nothing was sent or tested since it was saved.' : accountTrouble(account, reader) || last;
  return [what, how].filter(Boolean).join(' ');
}

// ---- People ----

export const ROLES: Record<MemberRole, { name: string; about: string }> = {
  manager: {
    name: 'Can change settings',
    about: 'Adds, tests and changes accounts, chooses which account each app sends with, and looks after the people.',
  },
  viewer: { name: 'Can only look', about: 'Sees the same page without its buttons, and not how an account logs in.' },
};

// Their address, or their id as long as it isn't known.
export const personName = ({ email, id }: PersonView): string => email ?? id;

// Why there is no address, or null.
export function whyNoAddress({ email, seenAt }: PersonView): string | null {
  if (email) return null;
  return seenAt ? 'No confirmed address' : 'Not signed in yet';
}

// For the last one who can change settings, when that is the reader.
export const LAST_ONE =
  'You are the only one who can change settings. Let someone else do it too before you leave or only look.';

// ---- The history ----

const FIELDS: Record<string, string> = {
  name: 'name',
  host: 'server',
  port: 'port',
  user: 'user',
  password: 'password',
  from: 'sender',
  accessToken: 'token',
};

export function historyText({ action, object, subject, fields, number }: HistoryEntry): string {
  const what = `the ${object} ${subject}`;
  switch (`${action} ${object}`) {
    case 'added customer':
    case 'added app':
    case 'added account':
      return `Added ${what}`;
    case 'removed account':
    case 'removed customer':
      return `Removed ${what}`;
    case 'tested account':
      return `Tested ${what}`;
    case 'paused customer':
      return 'Paused sending';
    case 'resumed customer':
      return 'Resumed sending';
    case 'changed customer':
      return `Renamed the customer to ${subject}`;
    case 'changed app':
      // Each of them has an entry of its own.
      if (fields.includes('publisherId')) return `Changed the machine user of ${subject}`;
      return `Changed which account ${subject} sends ${fields.includes('push') ? 'pushes' : 'emails'} with`;
    case 'changed account':
      if (fields.join() === 'name') return `Renamed an account to ${subject}`;
      return `Changed the ${inWords(fields.map((field) => FIELDS[field] ?? field))} of ${what}`;
    case 'added person':
      return `Gave ${subject} access`;
    case 'changed person':
      return `Changed what ${subject} can do`;
    case 'removed person':
      return `Took access from ${subject}`;
    case 'retried event':
      return `Sent ${failedEvents(number)} of ${subject} again`;
    case 'discarded event':
      return `Discarded ${failedEvents(number)} of ${subject}`;
    case 'looked-up person':
      return `Looked someone up in ${subject}`;
    case 'refused request':
      return `Refused ${subject}`;
    default:
      return [action, object, subject].filter(Boolean).join(' ');
  }
}

const failedEvents = (number: number | null) => `${number} failed event${number === 1 ? '' : 's'}`;

// Who did it. A customer isn't told who of notify's team.
export function whoDid({ by }: HistoryEntry): string {
  return by.email ?? (by.team ? "notify's team" : 'a login without an address');
}

// "a", "a and b", "a, b and c".
export function inWords(names: string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

// ---- Times, in the reader's own time zone ----

const clock = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' });
const dayAndMonth = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });
const wholeDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

export const time = (at: Date): string => clock.format(at);

// "today at 09:15", "27 Dec at 10:12".
export function when(iso: string, now = new Date()): string {
  return `${dayOf(iso, now)} at ${time(new Date(iso))}`;
}

// "today", "yesterday", "27 Dec".
export function dayOf(iso: string, now = new Date()): string {
  const at = new Date(iso);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (at.toDateString() === now.toDateString()) return 'today';
  if (at.toDateString() === yesterday.toDateString()) return 'yesterday';
  return (at.getFullYear() === now.getFullYear() ? dayAndMonth : wholeDate).format(at);
}

export const ago = (iso: string, now: Date): string => `${howLong(iso, now)} ago`;

// "40 min", "2 days".
export function howLong(iso: string, now: Date): string {
  const seconds = Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 1_000));
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3_600) return `${Math.floor(seconds / 60)} min`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3_600)} h`;
  const days = Math.floor(seconds / 86_400);
  return `${days} ${days === 1 ? 'day' : 'days'}`;
}

// Since when it fails, and what that means.
export function failureText(failure: AccountView['failure'], reader: Reader): string {
  if (!failure) return '';
  return `Since ${sinceWhen(failure.since)}. ${failureMeaning(failure.code, reader)}`;
}

const sinceWhen = (iso: string): string => when(iso).replace('today at ', '');
