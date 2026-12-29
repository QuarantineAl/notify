import { describe, expect, it } from 'vitest';
import { channelState, type StatusRow } from './channel-state.js';

const at = (minute: number) => new Date(Date.UTC(2026, 11, 29, 12, minute));

// Email, as a worker without a mail account in its variables leaves it.
const row = (values: Partial<StatusRow> = {}): StatusRow => ({
  channel: 'email',
  seenAt: at(30),
  variables: false,
  missing: null,
  unreadable: false,
  settingsAt: at(10),
  lastSuccessAt: null,
  lastFailureAt: null,
  failureCode: null,
  failingSince: null,
  ...values,
});
const worked = { lastSuccessAt: at(20) };
const failing = { lastFailureAt: at(21), failureCode: 'mail-refused', failingSince: at(21) };
const saved = { changedAt: at(10), present: true };
const removed = { changedAt: at(10), present: false };

describe('channelState', () => {
  it.each([
    ['nothing saved, and no worker yet', null, null, 'off'],
    ['nothing saved, none in the variables', row(), null, 'off'],
    ['removed, none in the variables', row(worked), removed, 'off'],
    ['saved, but a variable is missing', row({ missing: 'NOTIFY_PUBLIC_URL', ...worked }), saved, 'off'],

    ['saved, and no worker yet', null, saved, 'untested'],
    ['saved, nothing sent yet', row(), saved, 'untested'],
    ['only in the variables, nothing sent yet', row({ variables: true }), null, 'untested'],
    ['saved after the last success', row({ ...worked, settingsAt: at(9) }), saved, 'untested'],
    ['saved after the last failure', row({ ...failing, settingsAt: at(9) }), saved, 'untested'],
    ['removed, back to the variables', row({ ...worked, variables: true, settingsAt: at(9) }), removed, 'untested'],

    ['a success', row(worked), saved, 'working'],
    ['a success with the variables', row({ ...worked, variables: true }), null, 'working'],
    ['a failure, then a success', row({ ...failing, failingSince: null, lastSuccessAt: at(22) }), saved, 'working'],
    ['a failure', row(failing), saved, 'failing'],
    ['a success, then a failure', row({ ...worked, ...failing }), saved, 'failing'],

    ['no key opens it', row({ unreadable: true }), saved, 'unreadable'],
    ['no key opens it, after a success', row({ ...worked, unreadable: true }), saved, 'unreadable'],
    ['no key opens it, a variable missing', row({ unreadable: true, missing: 'X' }), saved, 'unreadable'],
    ['saved again, not yet looked at', row({ unreadable: true, seenAt: at(9), settingsAt: at(9) }), saved, 'untested'],
    ['an unreadable one was removed', row({ unreadable: true }), removed, 'off'],
  ])('%s', (_what, status, change, state) => {
    expect(channelState(status, change)).toBe(state);
  });

  it.each([
    ['nothing happened yet', {}, 'working'],
    ['a success', worked, 'working'],
    ['a failure', failing, 'failing'],
  ])('the bell has nothing to set up: %s', (_what, results, state) => {
    const bell = row({ channel: 'bell', variables: null, unreadable: null, settingsAt: new Date(0), ...results });
    expect(channelState(bell, null)).toBe(state);
  });
});
