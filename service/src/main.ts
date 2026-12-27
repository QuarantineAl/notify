import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const app = await NestFactory.create(AppModule);
// Closes connections cleanly when the platform stops the container (NEST-08).
app.enableShutdownHooks();
await app.listen(config.port, '0.0.0.0');
new Logger('Notify').log(`Listening on :${config.port}`);
