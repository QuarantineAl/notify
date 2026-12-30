import { type DynamicModule, Global, Module } from '@nestjs/common';
import { AdminLogModule } from '../admin-log/admin-log.module.js';
import { type Role, servesAdmin } from '../config.js';
import { SettingsController } from './settings.controller.js';
import { SettingsService } from './settings.service.js';

// What is saved on the admin page: admin changes it, the worker sends with
// it. Global, so that there is one of it for all who send.
@Global()
@Module({})
export class SettingsModule {
  static forRole(role: Role): DynamicModule {
    return {
      module: SettingsModule,
      controllers: servesAdmin(role) ? [SettingsController] : [],
      imports: [AdminLogModule],
      providers: [SettingsService],
      exports: [SettingsService],
    };
  }
}
