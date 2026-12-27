import type { LogLevel } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import type { Config } from './config.js';
import { runMigrations } from './db/database.js';

// Builds the app the same way for the service and its tests: the schema is
// brought up to date first, then the modules for the role start.
export async function createApp(config: Config, logLevels?: LogLevel[]): Promise<NestExpressApplication> {
  await runMigrations(config.database);
  const app = await NestFactory.create<NestExpressApplication>(AppModule.forRoot(config), {
    bodyParser: false,
    ...(logLevels ? { logger: logLevels } : {}),
  });
  // An event for 10,000 people is about half a megabyte.
  app.useBodyParser('json', { limit: '2mb' });
  app.set('trust proxy', false);
  app.disable('x-powered-by');
  // Closes connections cleanly when the platform stops the container (NEST-08).
  app.enableShutdownHooks();
  return app;
}
