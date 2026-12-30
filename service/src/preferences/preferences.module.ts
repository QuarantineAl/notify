import { Module } from '@nestjs/common';
import { AppsModule } from '../apps/apps.module.js';
import { CustomersModule } from '../customers/customers.module.js';
import { EmailModule } from '../email/email.module.js';
import { PreferencesController } from './preferences.controller.js';
import { PreferencesService } from './preferences.service.js';
import { UnsubscribeController } from './unsubscribe.controller.js';

@Module({
  imports: [AppsModule, CustomersModule, EmailModule],
  controllers: [PreferencesController, UnsubscribeController],
  providers: [PreferencesService],
})
export class PreferencesModule {}
