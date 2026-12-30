import type {
  AccountChannel,
  AccountState,
  AccountView,
  CustomerView,
  HistoryEntry,
  MemberRole,
  PersonView,
} from '../../service/src/admin/admin.contract.js';
import { failureMeaning } from '../../service/src/common/failures.js';
import type { Customers } from './api.js';

const WORKER_GONE_MS = 5 * 60_000;

// How much the accounts' states say: the worker writes them.
export type Worker = 'never seen' | 'seen' | 'gone';

export function workerOf({ workerSeenAt, answeredAt }: Customers): Worker {
  if (!workerSeenAt) return 'never seen';
  return answeredAt.getTime() - new Date(workerSeenAt).getTime() > WORKER_GONE_MS ? 'gone' : 'seen';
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
  // The account whose form repairs it, and what to do there. Null: nothing on
  // this page does. `whose` tells two such links apart.
  repair: { customerId: string; accountId: string; action: string; whose: string } | null;
}

// Nothing before the first worker reported: until then nobody knows. And
// nothing of a customer that is being removed: nobody can repair it any more.
export function troublesOf(view: Customers, forTeam: boolean): Trouble[] {
  switch (workerOf(view)) {
    case 'never seen':
      return [];
    case 'gone':
      return [workerGone(view, forTeam)];
    case 'seen':
      return view.customers
        .filter(({ removing }) => !removing)
        .flatMap((customer) => [
          ...customer.apps.flatMap(({ app, bell }) =>
            bell.failure
              ? [
                  {
                    title: `The bell of ${app} is failing for ${customer.name}`,
                    text: failureText(bell.failure),
                    repair: null,
                  },
                ]
              : [],
          ),
          ...customer.accounts.filter(isBroken).map((account) => ({
            title: `${account.name} ${account.state === 'failing' ? 'is failing' : "can't send"} for ${customer.name}`,
            text: `${accountTrouble(account)} ${capital(useOf(account))}.`,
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

// `forTeam`: only notify's own people can look in its log.
export function workerGone({ workerSeenAt, answeredAt }: Customers, forTeam: boolean): Trouble {
  const seen = workerSeenAt ? `It was last seen ${ago(workerSeenAt, answeredAt)}. ` : '';
  const what = 'Nothing is sent until notify-worker runs again.';
  return {
    title: 'The worker does not answer',
    text: `${seen}${what} ${forTeam ? 'Look in its log.' : "Only notify's team can repair that."}`,
    repair: null,
  };
}

const isBroken = ({ state }: AccountView): boolean => state === 'failing' || state === 'unreadable';

// What is wrong with an account and what to do, or null.
export function accountTrouble({ provider, state, smtp, failure }: AccountView): string | null {
  if (state === 'failing') return failureText(failure);
  if (state !== 'unreadable') return null;
  if (provider === 'smtp' && !smtp) return "What is saved can't be read. Enter everything again.";
  return failureMeaning('unreadable');
}

const LOGIN_REFUSED = ['mail-login-refused', 'AUTHENTICATION_ERROR', 'UNAUTHORIZED'];

function repairOf({ provider, state, smtp, failure }: AccountView): string {
  if (provider === 'smtp' && !smtp) return 'Enter everything again';
  if (state === 'unreadable' || LOGIN_REFUSED.includes(failure?.code ?? '')) {
    return provider === 'smtp' ? 'Enter the password again' : 'Enter a new token';
  }
  // Expo's other failures are its own or the app's, not the token's.
  return provider === 'smtp' ? 'Check the mail server' : 'Open the account';
}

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
export function accountDetail(account: AccountView, worker: Worker): string {
  const { channel, state, smtp, lastSuccessAt } = account;
  // A server's name is written as it is, also at the start.
  const what = smtp ? `${smtp.host}, ${useOf(account)}.` : `${capital(useOf(account))}.`;
  if (worker === 'never seen') return what;
  const last = lastSuccessAt && `Last ${channel === 'email' ? 'sent' : 'accepted'} ${when(lastSuccessAt)}.`;
  const how = state === 'untested' ? 'Nothing was sent or tested since it was saved.' : accountTrouble(account) || last;
  return [what, how].filter(Boolean).join(' ');
}

// ---- People ----

export const ROLES: Record<MemberRole, { name: string; about: string }> = {
  manager: {
    name: 'Can change settings',
    about: 'Adds, tests and changes accounts, chooses which app sends with which, and looks after the people.',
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
export const LAST_ONE = 'Nobody else can. Let someone else do it too before you change or remove this.';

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

export function historyText({ action, object, subject, fields }: HistoryEntry): string {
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
    case 'refused request':
      return `Refused ${subject}`;
    default:
      return [action, object, subject].filter(Boolean).join(' ');
  }
}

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
  const at = new Date(iso);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  const day =
    at.toDateString() === now.toDateString()
      ? 'today'
      : at.toDateString() === yesterday.toDateString()
        ? 'yesterday'
        : (at.getFullYear() === now.getFullYear() ? dayAndMonth : wholeDate).format(at);
  return `${day} at ${time(at)}`;
}

export function ago(iso: string, now: Date): string {
  const seconds = Math.max(0, Math.floor((now.getTime() - new Date(iso).getTime()) / 1_000));
  if (seconds < 60) return `${seconds} s ago`;
  if (seconds < 3_600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86_400) return `${Math.floor(seconds / 3_600)} h ago`;
  const days = Math.floor(seconds / 86_400);
  return `${days} ${days === 1 ? 'day' : 'days'} ago`;
}

// Since when it fails, and what that means.
export function failureText(failure: AccountView['failure']): string {
  if (!failure) return '';
  const since = when(failure.since).replace('today at ', '');
  return `Since ${since}. ${failureMeaning(failure.code)}`;
}
