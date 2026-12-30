import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module.js';
import { CustomersModule } from '../customers/customers.module.js';
import { ChannelsHealthController } from './channels-health.controller.js';
import { ChannelsHealth } from './channels-health.service.js';

// On ROLE=admin, which has no public address and doesn't fall with the worker.
@Module({
  imports: [AccountsModule, CustomersModule],
  controllers: [ChannelsHealthController],
  providers: [ChannelsHealth],
})
export class ChannelsHealthModule {}
