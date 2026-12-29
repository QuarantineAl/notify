import { type DynamicModule, Module } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { AppsModule } from './apps/apps.module.js';
import { AppsService } from './apps/apps.service.js';
import { AuthModule } from './auth/auth.module.js';
import { ErrorFilter } from './common/error.filter.js';
import { validationPipe } from './common/validation.js';
import type { Config } from './config.js';
import { DbModule } from './db/db.module.js';
import { DevicesModule } from './devices/devices.module.js';
import { DigestWorker } from './email/digest.worker.js';
import { EventsModule } from './events/events.module.js';
import { HealthController } from './health/health.controller.js';
import { InboxModule } from './inbox/inbox.module.js';
import { JobsModule } from './jobs/jobs.module.js';
import { PreferencesModule } from './preferences/preferences.module.js';
import { RetentionWorker } from './retention/retention.worker.js';
import { StreamModule } from './stream/stream.module.js';

// One image, two roles (ADR 0001): the api serves requests and sends jobs;
// the worker works jobs and serves only its health check. `all` runs both,
// for development and tests.
@Module({})
export class AppModule {
  static forRoot(config: Config): DynamicModule {
    const api = config.role !== 'worker';
    return {
      module: AppModule,
      imports: [
        DbModule.forRoot(config),
        JobsModule.forRoot(config),
        EventsModule.forRole(config.role),
        ...(api ? [AuthModule, AppsModule, DevicesModule, InboxModule, PreferencesModule, StreamModule] : []),
      ],
      controllers: [HealthController],
      providers: [
        ...(config.role === 'api' ? [] : [AppsService, DigestWorker, RetentionWorker]),
        { provide: APP_PIPE, useFactory: validationPipe },
        { provide: APP_FILTER, useClass: ErrorFilter },
      ],
    };
  }
}
