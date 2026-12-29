import { type DynamicModule, Module } from '@nestjs/common';
import { AppsModule } from '../apps/apps.module.js';
import { ChannelsModule } from '../channels/channels.module.js';
import { type Role, servesApi, works } from '../config.js';
import { EventsController } from './events.controller.js';
import { EventsService } from './events.service.js';
import { FanOutWorker } from './fan-out.worker.js';

// Publishing (api) and fan-out (worker).
@Module({})
export class EventsModule {
  static forRole(role: Role): DynamicModule {
    const publishes = servesApi(role);
    const fansOut = works(role);
    return {
      module: EventsModule,
      imports: [...(publishes ? [AppsModule] : []), ...(fansOut ? [ChannelsModule] : [])],
      controllers: publishes ? [EventsController] : [],
      providers: [...(publishes ? [EventsService] : []), ...(fansOut ? [FanOutWorker] : [])],
    };
  }
}
