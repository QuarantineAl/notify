import { type DynamicModule, Module } from '@nestjs/common';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { AccountsModule } from './accounts/accounts.module.js';
import { AdminModule } from './admin/admin.module.js';
import { AppsModule } from './apps/apps.module.js';
import { AppsService } from './apps/apps.service.js';
import { AuthModule } from './auth/auth.module.js';
import { ChannelStatusModule } from './channel-status/channel-status.module.js';
import { ChannelTestsModule } from './channel-tests/channel-tests.module.js';
import { ErrorFilter } from './common/error.filter.js';
import { validationPipe } from './common/validation.js';
import { type Config, servesAdmin, servesApi, works } from './config.js';
import { CustomersModule } from './customers/customers.module.js';
import { DbModule } from './db/db.module.js';
import { DevicesModule } from './devices/devices.module.js';
import { DigestWorker } from './email/digest.worker.js';
import { EventsModule } from './events/events.module.js';
import { HealthController } from './health/health.controller.js';
import { InboxModule } from './inbox/inbox.module.js';
import { JobsModule } from './jobs/jobs.module.js';
import { PreferencesModule } from './preferences/preferences.module.js';
import { RetentionWorker } from './retention/retention.worker.js';
import { SettingsModule } from './settings/settings.module.js';
import { CountWorker } from './statistics/count.worker.js';
import { StreamModule } from './stream/stream.module.js';

// One image, three roles (ADR 0001, 0005): the api serves requests and sends
// jobs; the worker works jobs and serves only its health check; admin serves
// the owner's page. `all` runs all three, for development and tests.
@Module({})
export class AppModule {
  static forRoot(config: Config): DynamicModule {
    return {
      module: AppModule,
      imports: [
        DbModule.forRoot(config),
        JobsModule.forRoot(config),
        EventsModule.forRole(config.role),
        AuthModule.forRole(config.role),
        ...(servesApi(config.role) ? [AppsModule, DevicesModule, InboxModule, PreferencesModule, StreamModule] : []),
        ...(servesAdmin(config.role) ? [AdminModule, CustomersModule] : []),
        ...(servesAdmin(config.role) || works(config.role)
          ? [
              AccountsModule,
              SettingsModule.forRole(config.role),
              ChannelStatusModule.forRole(config.role),
              ChannelTestsModule.forRole(config.role),
            ]
          : []),
      ],
      controllers: [HealthController],
      providers: [
        ...(works(config.role) ? [AppsService, CountWorker, DigestWorker, RetentionWorker] : []),
        { provide: APP_PIPE, useFactory: validationPipe },
        { provide: APP_FILTER, useClass: ErrorFilter },
      ],
    };
  }
}
