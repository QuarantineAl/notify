import { describe, expect, it } from 'vitest';
import { dashboardQuerySchema } from '../../service/src/admin/admin.contract.js';
import { changeFilters, type Filters, inEvents, knownFilters, readFilters, writeFilters } from './filters.js';

const BISTRO = '8a0f4c1e-0000-4000-8000-000000000001';
const SALON = '8a0f4c1e-0000-4000-8000-000000000002';
const choices = {
  customers: [
    { id: BISTRO, name: 'Bistro Group' },
    { id: SALON, name: 'Salon Arta' },
  ],
  apps: [
    { app: 'menuqr', customerId: BISTRO },
    { app: 'termini', customerId: SALON },
  ],
  types: ['order.ready'],
};

describe('the filters in the address', () => {
  it.each<[string, Filters]>([
    ['', { days: 30 }],
    ['?days=7', { days: 7 }],
    [
      `?days=90&customer=${BISTRO}&app=menuqr&channel=push&type=order.ready`,
      { days: 90, customer: BISTRO, app: 'menuqr', channel: 'push', type: 'order.ready' },
    ],
    ['?app=menuqr&channel=email', { days: 30, app: 'menuqr', channel: 'email' }],
  ])('%s is read, and written the same', (search, filters) => {
    expect(readFilters(search)).toEqual(filters);
    expect(writeFilters(filters)).toBe(search);
  });

  it.each([
    ['the usual days', '?days=30', ''],
    ['days nobody offers', '?days=31', ''],
    ['days that are no number', '?days=7abc&channel=push', '?channel=push'],
    ['something twice', '?days=7&days=90', '?days=7'],
    ['a customer that is no id', '?customer=Bistro%20Group', ''],
    ['an id in capitals', `?customer=${BISTRO.toUpperCase()}`, `?customer=${BISTRO}`],
    ['an app with signs', '?app=%3Cscript%3E', ''],
    ['an app that is too long', `?app=${'a'.repeat(64)}`, ''],
    ['a channel without numbers of its own', '?channel=bell', ''],
    ['a type without its app', '?type=order.ready', ''],
    ['a type that can be none', '?app=menuqr&type=..%2Fetc', '?app=menuqr'],
    ['a type that is too long', `?app=menuqr&type=${'a'.repeat(101)}`, '?app=menuqr'],
    // A daily email holds several types.
    ['a type of an email', '?app=menuqr&channel=email&type=order.ready', '?app=menuqr&channel=email'],
    ['something else', '?utm=1&days=7', '?days=7'],
    ['half a sign', '?app=%E0%A4%A', ''],
    ['empty ones', '?days=&customer=&app=&channel=&type=', ''],
  ])('puts %s right', (_what, search, right) => {
    expect(writeFilters(readFilters(search))).toBe(right);
  });

  it.each([
    `?customer=${BISTRO}&app=${'a'.repeat(63)}&channel=push&type=${'a'.repeat(100)}`,
    '?days=90&app=a-1&type=a.b_c-d',
  ])('never keeps what the service refuses: %s', (search) => {
    const { days, ...rest } = readFilters(search);
    expect(writeFilters({ days, ...rest })).toBe(search);
    expect(dashboardQuerySchema.safeParse({ days: String(days), ...rest }).success).toBe(true);
  });
});

describe('a choice', () => {
  const all: Filters = { days: 7, customer: BISTRO, app: 'menuqr', channel: 'push', type: 'order.ready' };

  it('of another customer drops the app and its type', () => {
    expect(changeFilters(all, { customer: SALON }, choices)).toEqual({ days: 7, customer: SALON, channel: 'push' });
  });

  it('of the customer an app belongs to keeps the app', () => {
    expect(changeFilters({ days: 30, app: 'menuqr' }, { customer: BISTRO }, choices)).toEqual({
      days: 30,
      customer: BISTRO,
      app: 'menuqr',
    });
  });

  it('of all customers keeps the app', () => {
    expect(changeFilters(all, { customer: undefined }, choices)).toEqual({
      days: 7,
      app: 'menuqr',
      channel: 'push',
      type: 'order.ready',
    });
  });

  it.each(['termini', undefined])('of another app (%s) drops the type', (app) => {
    const { type: _type, ...rest } = changeFilters({ ...all, customer: undefined }, { app }, choices);
    expect(_type).toBeUndefined();
    expect(rest).toEqual(app ? { days: 7, app, channel: 'push' } : { days: 7, channel: 'push' });
  });

  it('of email drops the type, and of a type the email', () => {
    expect(changeFilters(all, { channel: 'email' }, choices).type).toBeUndefined();
    const changed = changeFilters({ days: 30, app: 'menuqr', channel: 'email' }, { type: 'order.ready' }, choices);
    expect(changed).toEqual({ days: 30, app: 'menuqr', type: 'order.ready' });
  });

  it('of other days keeps everything', () => {
    expect(changeFilters(all, { days: 90 }, choices)).toEqual({ ...all, days: 90 });
  });
});

describe('the filters of events', () => {
  it('are the customer, app and type, and the others are kept for the dashboard', () => {
    const all: Filters = { days: 7, customer: BISTRO, app: 'menuqr', channel: 'push', type: 'order.ready' };
    expect(inEvents(all)).toEqual({ customer: BISTRO, app: 'menuqr', type: 'order.ready' });
    expect(inEvents({ days: 90, channel: 'email' })).toEqual({});
  });
});

describe('a filter that names something that is gone', () => {
  const GONE = '8a0f4c1e-0000-4000-8000-000000000009';

  it.each<[string, Filters, Filters]>([
    ['customer', { days: 7, customer: GONE, app: 'menuqr' }, { days: 7, app: 'menuqr' }],
    ['app', { days: 7, customer: BISTRO, app: 'gone', type: 'a' }, { days: 7, customer: BISTRO }],
    ['app', { days: 7, customer: SALON, app: 'menuqr' }, { days: 7, customer: SALON }],
    ['type', { days: 7, app: 'menuqr', type: 'gone' }, { days: 7, app: 'menuqr' }],
  ])('is found, and the others stay: %s', (gone, filters, kept) => {
    expect(knownFilters(filters, choices)).toEqual({ gone, kept });
  });
});
