// Why a sending can fail, for the owner to read: the worker saves the code,
// the page shows the sentence. No imports, since the page uses it too.
export interface Failure {
  meaning: string;
  // Whether the whole channel is broken, or only this one phone or address.
  channelDown: boolean;
}

const TOKEN_REFUSED: Failure = { meaning: 'Expo refused the access token. Enter a new one.', channelDown: true };
const APP_KEYS: Failure = {
  meaning: "Expo can't reach Google or Apple for this app. Check the app's keys at Expo.",
  channelDown: true,
};
const NO_ANSWER: Failure = { meaning: "Expo doesn't answer. notify tries again by itself.", channelDown: true };

export const FAILURES: Record<string, Failure> = {
  'mail-login-refused': {
    meaning: 'The mail server refused the user or the password. Enter them again.',
    channelDown: true,
  },
  'mail-unreachable': {
    meaning: "The mail server can't be reached. Check its name and port.",
    channelDown: true,
  },
  'mail-address-private': {
    meaning:
      "The mail server has a private address, so notify does not connect to it. Enter one that can be reached from the internet. If it should be private, notify's team has to save it again.",
    channelDown: true,
  },
  'mail-unconfirmed': {
    meaning:
      'The mail server took an email but did not confirm it in time. It may have arrived, so notify sends it twice at most.',
    channelDown: true,
  },
  'mail-refused': {
    meaning: "The mail server refused the email. Check the sender address and the account's limits.",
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
  'gave-up': { meaning: 'It was tried until the attempts ran out.', channelDown: false },
  'event-failed': {
    meaning: "An event could not be put in the bell. Look in the worker's log.",
    channelDown: true,
  },
  'channel-off': { meaning: 'The channel is off.', channelDown: false },
  unreadable: {
    meaning:
      "The worker can't open the saved secret. Enter it again. If that doesn't help, notify-admin and notify-worker have different keys (NOTIFY_SETTINGS_KEY).",
    channelDown: false,
  },
  'test-failed': { meaning: "The test could not be run. Look in the worker's log.", channelDown: false },
};

const UNKNOWN: Failure = {
  meaning: "notify does not know this code. Look it up in the worker's log.",
  channelDown: false,
};

// For any code, also one nobody knows. Ask this, not FAILURES itself.
export function failureOf(code: string): Failure {
  const known = /^http-5\d\d$/.test(code) ? 'http-5xx' : code;
  // Own names only: the codes come from outside, and `constructor` is none.
  return (Object.hasOwn(FAILURES, known) && FAILURES[known]) || UNKNOWN;
}

export function failureMeaning(code: string): string {
  return failureOf(code).meaning;
}
