import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { Logger } from '@nestjs/common';
import { createApp } from './app.setup.js';
import { loadConfig, servesApi } from './config.js';

// Local development reads service/.env (see .env.example). Deployed, the
// platform sets the variables directly.
if (process.env.NODE_ENV !== 'production' && existsSync('.env')) process.loadEnvFile('.env');

const config = loadConfig();
const app = await createApp(config);
await app.listen(config.port, '0.0.0.0');
new Logger('Notify').log(`Listening on :${config.port} as ${config.role}`);
if (servesApi(config.role) && !config.unsubscribeSecret) {
  new Logger('Notify').warn('No NOTIFY_UNSUBSCRIBE_SECRET: unsubscribe links in emails do not work');
}
