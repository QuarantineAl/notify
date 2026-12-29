import { type DynamicModule, Module } from '@nestjs/common';
import { AdminLog } from '../admin/admin-log.service.js';
import { type Role, servesAdmin } from '../config.js';
import { SettingsController } from './settings.controller.js';
import { SettingsService } from './settings.service.js';

// What is saved on the admin page: admin changes it, the worker sends with
// it. AdminLog comes by itself, not with AdminModule: that has routes, and
// the worker serves none.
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
