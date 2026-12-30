import { Logger } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AdminLog } from '../src/admin/admin-log.service.js';
import type { Database } from '../src/db/database.js';
import { DATABASE } from '../src/db/db.module.js';
import { call, type Harness, startService } from './support/harness.js';

const HISTORY = '/admin/api/history';

describe('GET /admin/api/history', () => {
  let service: Harness;
  let login: string;

  beforeAll(async () => {
    service = await startService('admin');
    login = await service.zitadel.loginToken('admin-1', { roles: ['notify:admin'] });
    const log = service.app.get(AdminLog);
    const { db } = service.app.get<Database>(DATABASE);
    const admin = { id: 'admin-1', email: 'owner@example.test' };
    for (let i = 0; i < 21; i++) {
      await log.add(db, {
        customerId: null,
        subject: null,
        admin,
        action: 'saved',
        object: 'email',
        fields: ['host'],
        requestId: 'r',
      });
    }
  });

  afterAll(async () => {
    await service?.close();
  });

  it('shows an admin the history, a page at a time', async () => {
    const first = await call(service.url, 'GET', HISTORY, { bearer: login });
    expect(first.status).toBe(200);
    expect(first.body.entries).toHaveLength(20);
    expect(first.body.entries[0]).toStrictEqual({
      at: expect.any(String),
      email: 'owner@example.test',
      action: 'saved',
      object: 'email',
      fields: ['host'],
    });
    const rest = await call(service.url, 'GET', `${HISTORY}?before=${first.body.next}`, { bearer: login });
    expect(rest.status).toBe(200);
    expect(rest.body).toMatchObject({ entries: [{ action: 'saved' }], next: null });
  });

  it.each(['before=0', 'before=-1', 'before=1.5', 'before=abc', 'before=', 'page=2'])('refuses %s', async (query) => {
    const response = await call(service.url, 'GET', `${HISTORY}?${query}`, { bearer: login });
    expect(response).toMatchObject({ status: 400, body: { code: 'invalid-request' } });
  });

  it('refuses a person without the role', async () => {
    const person = await service.zitadel.loginToken('person-1');
    // The guard warns about it; keep that out of the test output.
    const warned = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
    const response = await call(service.url, 'GET', HISTORY, { bearer: person });
    warned.mockRestore();
    expect(response).toMatchObject({ status: 403, body: { code: 'admin-role-needed' } });
  });
});
