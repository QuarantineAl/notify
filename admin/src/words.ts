import type { Channel, ChannelState, ChannelView, HistoryEntry } from '../../service/src/admin/admin.contract.js';
import { failureMeaning } from '../../service/src/common/failures.js';
import type { Channels } from './api.js';

const WORKER_GONE_MS = 5 * 60_000;

// How much the channels' states say: the worker writes them.
export type Worker = 'never seen' | 'seen' | 'gone';

export function workerOf({ workerSeenAt, answeredAt }: Channels): Worker {
  if (!workerSeenAt) return 'never seen';
  return answeredAt.getTime() - new Date(workerSeenAt).getTime() > WORKER_GONE_MS ? 'gone' : 'seen';
}

export const CHANNEL_NAMES: Record<Channel, string> = { bell: 'Bell', push: 'Push', email: 'Email' };

export const STATE_NAMES: Record<ChannelState, string> = {
  off: 'Off',
  untested: 'Untested',
  working: 'Working',
  failing: 'Failing',
  unreadable: 'Unreadable',
};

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

// ---- The first line of the Overview ----

export interface Problem {
  channel: Channel;
  text: string;
  // The button to Settings, where that helps.
  action: string | null;
}

export interface Headline {
  title: string;
  bad: boolean;
  text: string | null;
  problems: Problem[];
}

export function headline(view: Channels): Headline {
  const { workerSeenAt, answeredAt, channels } = view;
  const plain = { bad: false, text: null, problems: [] };
  if (!workerSeenAt) {
    return {
      ...plain,
      title: 'Waiting for the worker',
      text: 'notify-worker sends everything, and it has not reported yet. It does as soon as it runs.',
    };
  }
  if (workerOf(view) === 'gone') {
    return {
      ...plain,
      title: 'The worker does not answer',
      bad: true,
      text: `It was last seen ${ago(workerSeenAt, answeredAt)}. Nothing is sent until notify-worker runs again. Look in its log.`,
    };
  }
  const broken = channels.filter((one) => one.state === 'failing' || cannotSend(one));
  if (broken.length) {
    const names = inWords(broken.map(({ channel }) => (channel === 'bell' ? 'the bell' : channel)));
    const verb = broken.some(cannotSend) ? "can't be sent" : broken.length > 1 ? 'are failing' : 'is failing';
    return { ...plain, title: capital(`${names} ${verb}`), bad: true, problems: broken.map(problemOf) };
  }
  const untested = channels.filter(({ state }) => state === 'untested');
  if (untested.length) {
    const names = inWords(untested.map(({ channel }) => channel));
    return {
      ...plain,
      title: 'Nothing is failing',
      text: `Nothing was sent by ${names} since it was set up. A test in Settings shows whether it works.`,
    };
  }
  const allOn = channels.every(({ state }) => state === 'working');
  return { ...plain, title: allOn ? 'Everything is working' : 'Everything that is set up is working' };
}

// Something is saved, but nothing is even tried with it.
const cannotSend = ({ state, source, missing }: ChannelView): boolean =>
  state === 'unreadable' || (state === 'off' && source === 'page' && missing !== null);

function problemOf({ channel, state, missing, failure }: ChannelView): Problem {
  // Only whoever runs notify can set it, not Settings.
  if (state === 'off' && missing) return { channel, text: missingText(channel, missing), action: null };
  if (state === 'unreadable') {
    return {
      channel,
      text: failureMeaning('unreadable'),
      action: channel === 'push' ? 'Enter the token again' : 'Enter the password again',
    };
  }
  return { channel, text: failureText(failure), action: actionFor(channel, failure?.code) };
}

export const missingText = (channel: Channel, variable: string): string =>
  `${CHANNEL_NAMES[channel]} stays off until notify-worker has the variable ${variable}.`;

// Since when it fails, and what that means.
export function failureText(failure: ChannelView['failure']): string {
  if (!failure) return '';
  const since = when(failure.since).replace('today at ', '');
  return `Since ${since}. ${failureMeaning(failure.code)}`;
}

function actionFor(channel: Channel, code = ''): string | null {
  if (channel === 'email') return 'Check the mail account';
  // Its other failures are Expo's or the app's own, not the token's.
  return ['AUTHENTICATION_ERROR', 'UNAUTHORIZED'].includes(code) ? 'Replace the token' : null;
}

// ---- The history ----

const MAIL_FIELDS: Record<string, string> = {
  host: 'server',
  port: 'port',
  user: 'user',
  password: 'password',
  from: 'sender',
};
const SECRETS: Record<string, string> = { email: 'the mail account', push: 'the Expo token' };

export function historyText({ action, object, fields }: HistoryEntry): string {
  const what = SECRETS[object];
  if (action === 'tested') return `Tested ${object}`;
  if (what && action === 'removed') return `Removed ${what}`;
  if (what && action === 'saved') {
    if (!fields.length) return `Saved ${what}, nothing changed`;
    // All of them: it was the first time, or another account.
    if (object === 'push' || fields.length === Object.keys(MAIL_FIELDS).length) return `Saved ${what}`;
    return `Changed the mail ${inWords(fields.map((field) => MAIL_FIELDS[field] ?? field))}`;
  }
  return `${action} ${object}`;
}

// "a", "a and b", "a, b and c".
function inWords(names: string[]): string {
  return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

export const capital = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
