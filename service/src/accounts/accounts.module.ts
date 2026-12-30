import { Module } from '@nestjs/common';
import { AdminLogModule } from '../admin-log/admin-log.module.js';
import { AppsModule } from '../apps/apps.module.js';
import { CustomersModule } from '../customers/customers.module.js';
import { AccountsService } from './accounts.service.js';

// What customers send with: admin changes it, the worker sends with it.
// Their routes are in admin/.
@Module({
  imports: [CustomersModule, AppsModule, AdminLogModule],
  providers: [AccountsService],
  exports: [AccountsService],
})
export class AccountsModule {}
