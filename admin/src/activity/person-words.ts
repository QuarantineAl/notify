import type { LookupView, Outcome, PersonLine } from '../../../service/src/admin/admin.contract.js';

// How the page says what someone was sent, for a reader who knows no codes.

type Found = Extract<LookupView, { found: 'one' }>;
type News = Extract<PersonLine, { kind: 'news' }>;
type Several = Extract<LookupView, { found: 'several' }>['people'];

// Why it failed back then, after a colon. Not the sentences of
// common/failures.ts: those say what is wrong now and how to repair it.
// person-words.spec.ts keeps the codes the same.
const EXPO_REFUSED = 'Expo refused the access token';
const APP_KEYS = "Google or Apple did not take the app's keys";
const NO_ANSWER = 'Expo did not answer';
const REASONS: Record<string, string> = {
  'mail-login-refused': 'the mail server refused the user or the password',
  'mail-unreachable': 'the mail server could not be reached',
  'mail-address-private': 'the mail server has a private address, so notify did not connect to it',
  'mail-unconfirmed': 'the mail server did not confirm it in time, so it may have arrived',
  'mail-refused': 'the mail server refused the email',
  'no-such-address': 'the mail server says that the address does not exist',
  AUTHENTICATION_ERROR: EXPO_REFUSED,
  UNAUTHORIZED: EXPO_REFUSED,
  InvalidCredentials: APP_KEYS,
  MismatchSenderId: APP_KEYS,
  DeviceNotRegistered: 'the app was removed from the phone',
  MessageTooBig: 'the message was too long',
  MessageRateExceeded: 'the phone got too many in a short time',
  unreachable: NO_ANSWER,
  'http-5xx': NO_ANSWER,
  'gave-up': 'notify could not send it and gave up',
  'event-failed': 'the event could not be put in the bell',
  'channel-off': 'it was switched off by then',
  unreadable: 'the saved password or token could not be opened',
  'unreadable-settings': 'the saved settings could not be read',
  'test-failed': 'the test could not be run',
};
const NOT_KNOWN = 'notify does not know why';

export function reasonFor(code: string): string {
  const known = /^http-5\d\d$/.test(code) ? 'http-5xx' : code;
  return (Object.hasOwn(REASONS, known) && REASONS[known]) || NOT_KNOWN;
}

export interface Became {
  text: string;
  isBad: boolean;
}

// The worker has many reasons for it, and keeps none.
const HELD_BACK: [string, string] = ['held back', 'it was no longer wanted, or could not be sent any more'];
const PUSHES: Record<Exclude<Outcome, 'failed'>, [what: string, meaning: string]> = {
  sent: ['accepted', 'Google or Apple took it'],
  skipped: HELD_BACK,
  unanswered: ['without an answer', 'Expo took it, but has not said what became of it'],
  waiting: ['waiting', 'it was not sent yet'],
};
const EMAILS: typeof PUSHES = {
  sent: ['sent', 'the mail server took it'],
  skipped: HELD_BACK,
  unanswered: ['without an answer', 'nobody has said what became of it'],
  waiting: ['waiting', 'it was not sent yet'],
};

function becameOf(words: typeof PUSHES, outcome: Outcome, code: string | null): [what: string, meaning: string] {
  if (outcome === 'failed') return ['failed', reasonFor(code ?? 'unknown')];
  if (outcome === 'waiting' && code) return ['waiting', `${reasonFor(code)}. notify tries again`];
  return words[outcome];
}

// One sentence for each thing that happened, with the number of phones when
// there are several.
export function pushTexts(pushes: News['pushes']): Became[] {
  if (!pushes.length) return [{ text: 'No push', isBad: false }];
  const phones = new Map<string, { of: News['pushes'][number]; number: number }>();
  for (const push of pushes) {
    const same = becameOf(PUSHES, push.outcome, push.code).join();
    phones.set(same, { of: push, number: (phones.get(same)?.number ?? 0) + 1 });
  }
  return [...phones.values()].map(({ of: { outcome, code }, number }) => {
    const [what, meaning] = becameOf(PUSHES, outcome, code);
    const on = pushes.length > 1 ? ` on ${number} ${number === 1 ? 'phone' : 'phones'}` : '';
    return { text: `Push ${what}${on}: ${meaning}`, isBad: outcome === 'failed' };
  });
}

export function emailText(outcome: Outcome, code: string | null): Became {
  return { text: `Email ${becameOf(EMAILS, outcome, code).join(': ')}`, isBad: outcome === 'failed' };
}

export function bellText(bell: News['bell']): string {
  if (!bell) return 'Not in the bell';
  return bell === 'read' ? 'In the bell, read' : 'In the bell, not read yet';
}

// Type '': all of them.
export function turnedOffText({ tenant, type, channel }: Found['turnedOff'][number]): string {
  const messages = channel === 'push' ? 'pushes' : 'emails';
  const what = type ? `${channel === 'push' ? 'Pushes' : 'Emails'} about ${type}` : `All ${messages}`;
  return tenant ? `${what}, in ${tenant}` : what;
}

export interface OneOfSeveral {
  id: string;
  // Without '', which is none.
  tenants: string[];
  seenAt: string;
}

// The service names someone once for each tenant, the last seen first.
export function groupPeople(people: Several): OneOfSeveral[] {
  return [...new Set(people.map(({ id }) => id))].map((id) => {
    const own = people.filter((one) => one.id === id);
    return { id, tenants: own.flatMap(({ tenant }) => tenant || []), seenAt: own[0]!.seenAt };
  });
}
