import { type DynamicModule, Global, Module } from '@nestjs/common';
import { AdminLog } from '../admin/admin-log.service.js';
import { type Role, servesAdmin } from '../config.js';
import { SettingsController } from './settings.controller.js';
import { SettingsService } from './settings.service.js';

// What is saved on the admin page: admin changes it, the worker sends with
// it. AdminLog comes by itself, not with AdminModule: that has routes, and
// the worker serves none. Global, so that there is one of it for all who send.
@Global()
@Module({})
export class SettingsModule {
  static forRole(role: Role): DynamicModule {
    return {
      module: SettingsModule,
      controllers: servesAdmin(role) ? [SettingsController] : [],
      providers: [SettingsService, AdminLog],
      exports: [SettingsService],
    };
  }
}
