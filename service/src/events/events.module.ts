import { type DynamicModule, Module } from '@nestjs/common';
import { AppsModule } from '../apps/apps.module.js';
import { ChannelsModule } from '../channels/channels.module.js';
import type { Role } from '../config.js';
import { EventsController } from './events.controller.js';
import { EventsService } from './events.service.js';
import { FanOutWorker } from './fan-out.worker.js';

// Publishing (api) and fan-out (worker).
@Module({})
export class EventsModule {
  static forRole(role: Role): DynamicModule {
    return {
      module: EventsModule,
      imports: [...(role === 'worker' ? [] : [AppsModule]), ...(role === 'api' ? [] : [ChannelsModule])],
      controllers: role === 'worker' ? [] : [EventsController],
      providers: [...(role === 'worker' ? [] : [EventsService]), ...(role === 'api' ? [] : [FanOutWorker])],
    };
  }
}
