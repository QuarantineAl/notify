import { type DynamicModule, Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module.js';
import { AdminLogModule } from '../admin-log/admin-log.module.js';
import { CustomersModule } from '../customers/customers.module.js';
import { type Role, servesAdmin, works } from '../config.js';
import { ChannelTestsController } from './channel-tests.controller.js';
import { ChannelTests } from './channel-tests.service.js';
import { ChannelTestWorker } from './channel-tests.worker.js';

// The page's test buttons: admin asks, the worker tests.
@Module({})
export class ChannelTestsModule {
  static forRole(role: Role): DynamicModule {
    return {
      module: ChannelTestsModule,
      imports: [AccountsModule, AdminLogModule, CustomersModule],
      controllers: servesAdmin(role) ? [ChannelTestsController] : [],
      providers: [...(servesAdmin(role) ? [ChannelTests] : []), ...(works(role) ? [ChannelTestWorker] : [])],
    };
  }
}
