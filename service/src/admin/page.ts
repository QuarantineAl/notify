import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Logger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import type { Role } from '../config.js';

// Where Vite puts the built page. As far from src/admin as from dist/admin.
export const BUILT_PAGE = fileURLToPath(new URL('../../../admin/dist', import.meta.url));

// Only the page's own files, and nobody may show it in a frame.
const HEADERS = {
  'Content-Security-Policy':
    "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

// Whether there is a page to serve. ROLE=admin is for nothing else, so it
// stops without one; `all`, for development and tests, goes on.
export function pageIsBuilt(role: Role, folder: string): boolean {
  if (existsSync(join(folder, 'index.html'))) return true;
  const problem = `The admin page is not built (${folder}): npm run build -w notify-admin`;
  if (role === 'admin') throw new Error(problem);
  new Logger('Page').log(problem);
  return false;
}

// On every answer, also errors and the API's. A route's own header wins.
export function protectAnswers(app: NestExpressApplication): void {
  app.use((_request: Request, response: Response, next: NextFunction) => {
    response.set(HEADERS);
    next();
  });
}

// These files are no routes, so @Allow doesn't guard them. That is right:
// they are public code without data, which only comes from /admin/api.
export function servePage(app: NestExpressApplication, folder: string): void {
  // A changed file gets a new name, so a browser may keep each one.
  app.useStaticAssets(join(folder, 'assets'), {
    prefix: '/assets',
    index: false,
    redirect: false,
    immutable: true,
    maxAge: '1y',
  });
  // The page's own addresses (admin/src/address.ts). Any other goes on to the
  // usual 404.
  for (const path of ['/', '/activity', '/customers', '/customers/:id', '/settings', '/history']) {
    app
      .getHttpAdapter()
      .getInstance()
      .get(path, (_request: Request, response: Response) => {
        response.set('Cache-Control', 'no-cache');
        response.sendFile('index.html', { root: folder, cacheControl: false });
      });
  }
}
