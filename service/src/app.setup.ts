import { BadRequestException, type LogLevel } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import { BUILT_PAGE, pageIsBuilt, protectAnswers, servePage } from './admin/page.js';
import { AppModule } from './app.module.js';
import { type Config, servesAdmin } from './config.js';
import { runMigrations } from './db/database.js';

// Builds the app the same way for the service and its tests: the schema is
// brought up to date first, then the modules for the role start.
export async function createApp(
  config: Config,
  { logLevels, pageFolder = BUILT_PAGE }: { logLevels?: LogLevel[]; pageFolder?: string } = {},
): Promise<NestExpressApplication> {
  const hasPage = servesAdmin(config.role) && pageIsBuilt(config.role, pageFolder);
  await runMigrations(config.database);
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config), {
    bodyParser: false,
    ...(logLevels ? { logger: logLevels } : {}),
  });
  if (servesAdmin(config.role)) protectAnswers(app);
  // Nothing the owner's page asks for is kept by a browser or a proxy. Set
  // before the body is read, so that refusals and errors have it too.
  app.use('/admin/api', (_request: Request, response: Response, next: NextFunction) => {
    response.setHeader('Cache-Control', 'no-store');
    next();
  });
  // An event for 10,000 people is about half a megabyte.
  app.useBodyParser('json', { limit: '2mb' });
  // The parser's message quotes the body, and here that can be a password.
  app.use('/admin/api', (error: unknown, _request: Request, _response: Response, next: NextFunction) => {
    next(error instanceof SyntaxError ? new BadRequestException('The body is not valid JSON') : error);
  });
  if (hasPage) servePage(app, pageFolder);
  app.set('trust proxy', false);
  app.disable('x-powered-by');
  // Closes connections cleanly when the platform stops the container (NEST-08).
  app.enableShutdownHooks();
  return app;
}
