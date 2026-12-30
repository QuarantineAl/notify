import { describe, expect, it } from 'vitest';
import type { Outcome, PersonLine } from '../../../service/src/admin/admin.contract.js';
import { FAILURES } from '../../../service/src/common/failures.js';
import { bellText, emailText, groupPeople, pushTexts, reasonFor, turnedOffText } from './person-words.js';

type Push = Extract<PersonLine, { kind: 'news' }>['pushes'][number];
const OUTCOMES: Outcome[] = ['sent', 'failed', 'skipped', 'unanswered', 'waiting'];

describe('why something failed', () => {
  it.each([...Object.keys(FAILURES), 'http-503', 'unknown', 'made-up', 'constructor'])('has words for %s', (code) => {
    const reason = reasonFor(code);
    expect(reason).toMatch(/^[\w' ,]+$/);
    // No code, and nothing that asks the reader to repair what is long past.
    expect(reason).not.toMatch(/_|-|undefined|\benter\b|\bcheck\b|\blog\b/i);
  });

  it('only says that it is not known when it is not', () => {
    const known = [...Object.keys(FAILURES), 'http-503'].filter((code) => reasonFor(code) === reasonFor('unknown'));
    expect(known).toEqual([]);
    expect(reasonFor('constructor')).toBe(reasonFor('unknown'));
  });
});

describe('what became of a push', () => {
  const push = (outcome: Outcome, code: string | null = null): Push => ({ outcome, code });

  it('is said in the words of the dashboard, for every outcome', () => {
    expect(OUTCOMES.map((outcome) => pushTexts([push(outcome)])[0]!.text)).toEqual([
      'Push accepted: Google or Apple took it',
      'Push failed: notify does not know why',
      'Push held back: it was no longer wanted, or could not be sent any more',
      'Push without an answer: Expo took it, but has not said what became of it',
      'Push waiting: it was not sent yet',
    ]);
  });

  it('says why it failed, or why it still waits', () => {
    expect(pushTexts([push('failed', 'DeviceNotRegistered')])).toEqual([
      { text: 'Push failed: the app was removed from the phone', isBad: true },
    ]);
    expect(pushTexts([push('waiting', 'http-503')])).toEqual([
      { text: 'Push waiting: Expo did not answer. notify tries again', isBad: false },
    ]);
  });

  it('counts the phones when there are several, and says the same only once', () => {
    const texts = pushTexts([push('sent'), push('failed', 'DeviceNotRegistered'), push('sent')]);
    expect(texts.map(({ text }) => text)).toEqual([
      'Push accepted on 2 phones: Google or Apple took it',
      'Push failed on 1 phone: the app was removed from the phone',
    ]);
  });

  it('that was never made is no failure', () => {
    expect(pushTexts([])).toEqual([{ text: 'No push', isBad: false }]);
  });
});

describe('what became of the rest', () => {
  it('an email, for every outcome', () => {
    expect(OUTCOMES.map((outcome) => emailText(outcome, null).text)).toEqual([
      'Email sent: the mail server took it',
      'Email failed: notify does not know why',
      'Email held back: it was no longer wanted, or could not be sent any more',
      'Email without an answer: nobody has said what became of it',
      'Email waiting: it was not sent yet',
    ]);
    expect(emailText('waiting', 'mail-unconfirmed').text).toBe(
      'Email waiting: the mail server did not confirm it in time, so it may have arrived. notify tries again',
    );
    expect(emailText('failed', 'no-such-address')).toEqual({
      text: 'Email failed: the mail server says that the address does not exist',
      isBad: true,
    });
  });

  it('the bell', () => {
    expect(bellText('read')).toBe('In the bell, read');
    expect(bellText('unread')).toBe('In the bell, not read yet');
    expect(bellText(null)).toBe('Not in the bell');
  });

  it('what they turned off, and where', () => {
    expect(turnedOffText({ tenant: '', type: '', channel: 'email' })).toBe('All emails');
    expect(turnedOffText({ tenant: 'salon-arta', type: 'order.new', channel: 'push' })).toBe(
      'Pushes about order.new, in salon-arta',
    );
  });
});

describe('several people with one address', () => {
  it('are each there once, with where and when they were last seen', () => {
    const people = [
      { id: 'ben', tenant: 'spa', seenAt: '2026-12-22T10:00:00.000Z' },
      { id: 'ana', tenant: '', seenAt: '2026-12-21T10:00:00.000Z' },
      { id: 'ben', tenant: 'salon', seenAt: '2026-12-20T10:00:00.000Z' },
    ];
    expect(groupPeople(people)).toEqual([
      { id: 'ben', tenants: ['spa', 'salon'], seenAt: '2026-12-22T10:00:00.000Z' },
      { id: 'ana', tenants: [], seenAt: '2026-12-21T10:00:00.000Z' },
    ]);
  });
});
