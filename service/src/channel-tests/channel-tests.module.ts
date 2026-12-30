import { type DynamicModule, Module } from '@nestjs/common';
import { AdminLog } from '../admin/admin-log.service.js';
import { type Role, servesAdmin, works } from '../config.js';
import { ChannelTestsController } from './channel-tests.controller.js';
import { ChannelTests } from './channel-tests.service.js';
import { ChannelTestWorker } from './channel-tests.worker.js';

// The page's test buttons: admin asks, the worker tests. AdminLog comes by
// itself, not with AdminModule: that has routes, and the worker serves none.
@Module({})
export class ChannelTestsModule {
  static forRole(role: Role): DynamicModule {
    return {
      module: ChannelTestsModule,
      controllers: servesAdmin(role) ? [ChannelTestsController] : [],
      providers: [AdminLog, ...(servesAdmin(role) ? [ChannelTests] : []), ...(works(role) ? [ChannelTestWorker] : [])],
    };
  }
}
