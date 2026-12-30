import { Module } from '@nestjs/common';
import { AdminLog } from '../admin/admin-log.service.js';
import { AppsService } from '../apps/apps.service.js';
import { CustomersService } from '../customers/customers.service.js';
import { AccountsService } from './accounts.service.js';

// What customers send with: admin changes it, the worker sends with it. The
// others come by themselves, not with their modules: those have routes, and
// the worker serves none.
@Module({
  providers: [AccountsService, CustomersService, AppsService, AdminLog],
  exports: [AccountsService],
})
export class AccountsModule {}
