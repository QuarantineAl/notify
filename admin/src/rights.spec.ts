import { describe, expect, it } from 'vitest';
import type { CustomerView, MemberRole, MeView } from '../../service/src/admin/admin.contract.js';
import { agrees, rightsOf } from './rights.js';

const customer = (id: string, role: MemberRole | null, changes: Partial<CustomerView> = {}): CustomerView => ({
  id,
  name: id,
  pausedAt: null,
  removing: false,
  apps: [],
  accounts: [],
  people: role ? [{ id: '301', email: null, role, seenAt: null }] : [],
  ...changes,
});
const member = (...roles: [string, MemberRole][]): MeView => ({
  id: '301',
  email: null,
  owner: false,
  customers: roles.map(([id, role]) => ({ id, name: id, role })),
});
const owner: MeView = { id: '1', email: null, owner: true, customers: [] };

describe('what a login may do for a customer', () => {
  it.each([
    ['the owner', owner, {}, { own: true, manage: true }],
    ['the owner, while it is being removed', owner, { removing: true }, { own: false, manage: false }],
    ['who can change settings', member(['a', 'manager']), {}, { own: false, manage: true }],
    ['who can only look', member(['a', 'viewer']), {}, { own: false, manage: false }],
    ["another customer's people", member(['b', 'manager']), {}, { own: false, manage: false }],
  ])('%s', (_who, me, changes, expected) => {
    expect(rightsOf(me, customer('a', null, changes))).toEqual(expected);
  });
});

describe('whether the customers agree with what is known of the login', () => {
  const both = member(['a', 'manager'], ['b', 'viewer']);
  it.each([
    ['the same', both, [customer('a', 'manager'), customer('b', 'viewer')], true],
    ['one is missing', both, [customer('a', 'manager')], false],
    ['one is new', member(['a', 'manager']), [customer('a', 'manager'), customer('b', 'viewer')], false],
    ['another role', both, [customer('a', 'viewer'), customer('b', 'viewer')], false],
    ['the owner is on no list', owner, [customer('a', 'viewer')], true],
  ])('%s', (_what, me, customers, expected) => {
    expect(agrees(me, customers)).toBe(expected);
  });
});
