import { request } from 'node:http';
import { Logger } from '@nestjs/common';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.setup.js';
import type { Config } from '../src/config.js';
import { CONFIG } from '../src/db/db.module.js';
import { type Harness, startService } from './support/harness.js';

const CSP =
  "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'";

// As it is written: fetch would tidy up the path first.
const raw = (url: string, path: string) =>
  new Promise<{ status: number; body: string }>((resolve, reject) => {
    const { hostname, port } = new URL(url);
    request({ hostname, port, path }, (response) => {
      let body = '';
      response.on('data', (chunk: Buffer) => (body += chunk.toString()));
      response.on('end', () => resolve({ status: response.statusCode ?? 0, body }));
    })
      .on('error', reject)
      .end();
  });

describe("the page's files", () => {
  let service: Harness;

  beforeAll(async () => {
    service = await startService('admin');
  });

  afterAll(async () => {
    await service?.close();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const get = (path: string) => fetch(`${service.url}${path}`);

  it.each([
    '/',
    '/?days=7',
    '/activity',
    '/history',
    '/customers',
    '/settings',
    '/customers/8a0f4c1e-0000-4000-8000-000000000001',
  ])('serves the page at %s, asked for again each time', async (path) => {
    const response = await get(path);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(response.headers.get('cache-control')).toBe('no-cache');
    expect(await response.text()).toContain('Stands in for admin/dist');
  });

  it('lets a browser keep the files under /assets for a year', async () => {
    const response = await get('/assets/app-1234.js');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toContain('javascript');
    expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
  });

  it.each(['/unknown', '/index.html', '/notes.txt', '/assets', '/assets/', '/assets/gone.js'])(
    'answers 404 in the normal form for %s',
    async (path) => {
      const response = await get(path);
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ statusCode: 404, code: 'not-found' });
    },
  );

  it.each([
    '/assets/../notes.txt',
    '/assets/%2e%2e/notes.txt',
    '/assets/..%2fnotes.txt',
    '/assets/..%5cnotes.txt',
    '/assets//../notes.txt',
    '/assets/%00',
    '/assets/%',
  ])('gives nothing from outside the folder: %s', async (path) => {
    const { status, body } = await raw(service.url, path);
    expect(status).toBeGreaterThanOrEqual(400);
    expect(status).toBeLessThan(500);
    expect(JSON.parse(body)).toMatchObject({ statusCode: status });
  });

  it.each([
    ['the page', '/', 200],
    ['a file', '/assets/app-1234.js', 200],
    ['an unknown address', '/unknown', 404],
    ['a refused request to the API', '/admin/api/me', 401],
    ['the health check', '/v1/health', 200],
  ])('protects %s with its headers', async (_what, path, status) => {
    const response = await get(path);
    expect(response.status).toBe(status);
    expect(response.headers.get('content-security-policy')).toBe(CSP);
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('referrer-policy')).toBe('no-referrer');
  });

  it('protects the answer to a broken body too', async () => {
    const response = await fetch(`${service.url}/admin/api/customers`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{',
    });
    expect(response.status).toBe(400);
    expect(response.headers.get('content-security-policy')).toBe(CSP);
    expect(response.headers.get('cache-control')).toBe('no-store');
  });

  it('stops ROLE=admin without a built page', async () => {
    const config = service.app.get<Config>(CONFIG);
    await expect(createApp(config, { pageFolder: '/nowhere' })).rejects.toThrow('npm run build -w notify-admin');
  });

  it('lets ROLE=all start without a built page, and says so', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    const config = { ...service.app.get<Config>(CONFIG), role: 'all' as const };
    const app = await createApp(config, { pageFolder: '/nowhere' });
    await app.close();
    expect(log.mock.calls.flat().join('\n')).toContain('npm run build -w notify-admin');
  });
});
