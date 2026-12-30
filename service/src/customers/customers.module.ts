import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module.js';
import { AdminLog } from '../admin/admin-log.service.js';
import { AppsService } from '../apps/apps.service.js';
import { CustomersController } from './customers.controller.js';
import { CustomersService } from './customers.service.js';

// The customers, which the owner adds (ROLE=admin). AppsService and AdminLog
// come by themselves, not with their modules: those have routes of their own.
@Module({
  imports: [AccountsModule],
  controllers: [CustomersController],
  providers: [CustomersService, AppsService, AdminLog],
  exports: [CustomersService],
})
export class CustomersModule {}
