// Why a sending can fail, for people to read: the worker saves the code, the
// page shows the sentences. No imports, since the page uses it too.
export interface Failure {
  meaning: string;
  // What someone who can change settings does about it, after "has to".
  fix?: string;
  // In place of `fix` for notify's team, when that would send them to itself.
  teamFix?: string;
  // What only notify's team can do. It names our logs and keys, so a
  // customer's people read "Tell notify's team." instead.
  forTeam?: string;
  // Whether the whole channel is broken, or only this one phone or address.
  channelDown: boolean;
}

// Who reads it: notify's team, or someone of the customer who can change
// settings or only look.
export type Reader = 'team' | 'manager' | 'viewer';

const TOKEN_REFUSED: Failure = {
  meaning: 'Expo refused the access token.',
  fix: 'enter a new one',
  channelDown: true,
};
const APP_KEYS: Failure = {
  meaning: "Expo can't reach Google or Apple for this app.",
  fix: "check the app's keys at Expo",
  channelDown: true,
};
const NO_ANSWER: Failure = { meaning: "Expo doesn't answer. notify tries again by itself.", channelDown: true };

// All tries failed, and never because of the account: that would have left its
// own code. So the fault is notify's.
export const GAVE_UP = 'gave-up';

export const FAILURES: Record<string, Failure> = {
  'mail-login-refused': {
    meaning: 'The mail server refused the user or the password.',
    fix: 'enter them again',
    channelDown: true,
  },
  'mail-unreachable': {
    meaning: "The mail server can't be reached.",
    fix: 'check its name and port',
    channelDown: true,
  },
  'mail-address-private': {
    meaning: 'The mail server has a private address, so notify does not connect to it.',
    fix: "enter one that can be reached from the internet, or ask notify's team to save it if it should be private",
    teamFix: 'enter one that can be reached from the internet, or save it again if it should be private',
    channelDown: true,
  },
  'mail-unconfirmed': {
    meaning:
      'The mail server took an email but did not confirm it in time. It may have arrived, so notify sends it twice at most.',
    channelDown: true,
  },
  'mail-refused': {
    meaning: 'The mail server refused the email.',
    fix: "check the sender address and the account's limits",
    channelDown: true,
  },
  'no-such-address': {
    meaning: 'The mail server says this address does not exist.',
    channelDown: false,
  },
  AUTHENTICATION_ERROR: TOKEN_REFUSED,
  UNAUTHORIZED: TOKEN_REFUSED,
  InvalidCredentials: APP_KEYS,
  MismatchSenderId: APP_KEYS,
  DeviceNotRegistered: {
    meaning: 'The app was removed from the phone. notify has forgotten the phone, nothing to do.',
    channelDown: false,
  },
  MessageTooBig: { meaning: 'Too long.', channelDown: false },
  MessageRateExceeded: { meaning: 'Too many to one phone.', channelDown: false },
  unreachable: NO_ANSWER,
  // Stands for http-500, http-503 and so on.
  'http-5xx': NO_ANSWER,
  [GAVE_UP]: { meaning: 'It was tried until the attempts ran out.', channelDown: false },
  'event-failed': {
    meaning: 'An event could not be put in the bell.',
    forTeam: "Look in the worker's log.",
    channelDown: true,
  },
  'channel-off': { meaning: 'The channel is off.', channelDown: false },
  unreadable: {
    meaning: "The saved secret can't be opened.",
    fix: 'enter it again',
    forTeam: 'notify-admin and notify-worker have different keys (NOTIFY_SETTINGS_KEY).',
    channelDown: false,
  },
  // Only the page says this one: not even the server's name can be read.
  'unreadable-settings': {
    meaning: "What is saved can't be read.",
    fix: 'enter everything again',
    channelDown: false,
  },
  'test-failed': {
    meaning: 'The test could not be run.',
    forTeam: "Look in the worker's log.",
    channelDown: false,
  },
};

const UNKNOWN: Failure = {
  meaning: 'notify does not know this code.',
  forTeam: "Look it up in the worker's log.",
  channelDown: false,
};

// For any code, also one nobody knows. Ask this, not FAILURES itself.
export function failureOf(code: string): Failure {
  const known = /^http-5\d\d$/.test(code) ? 'http-5xx' : code;
  // Own names only: the codes come from outside, and `constructor` is none.
  return (Object.hasOwn(FAILURES, known) && FAILURES[known]) || UNKNOWN;
}

// For an answer that may name only codes from here.
export const knownCode = (code: string): string => (failureOf(code) === UNKNOWN ? 'unknown' : code);

// What it means, and what this reader can do about it.
export function failureMeaning(code: string, reader: Reader): string {
  const { meaning, forTeam, fix: anyFix, teamFix } = failureOf(code);
  const fix = (reader === 'team' && teamFix) || anyFix;
  const sentences = [meaning];
  if (fix) {
    sentences.push(
      reader === 'viewer'
        ? `Someone who can change settings has to ${fix}.`
        : `${fix.charAt(0).toUpperCase()}${fix.slice(1)}.`,
    );
  }
  if (forTeam) {
    const help = reader === 'team' ? forTeam : "Tell notify's team.";
    sentences.push(fix ? `If that doesn't help, ${help.charAt(0).toLowerCase()}${help.slice(1)}` : help);
  }
  return sentences.join(' ');
}
