import { type DynamicModule, Global, Module } from '@nestjs/common';
import { type Role, servesAdmin, works } from '../config.js';
import { ChannelStatus } from './channel-status.service.js';
import { ChannelsController } from './channels.controller.js';
import { Heartbeat } from './heartbeat.js';

// Whether each channel works: the worker writes it, admin shows it. Global,
// since every module that sends reports to it.
@Global()
@Module({})
export class ChannelStatusModule {
  static forRole(role: Role): DynamicModule {
    return {
      module: ChannelStatusModule,
      controllers: servesAdmin(role) ? [ChannelsController] : [],
      providers: [ChannelStatus, ...(works(role) ? [Heartbeat] : [])],
      exports: [ChannelStatus],
    };
  }
}
