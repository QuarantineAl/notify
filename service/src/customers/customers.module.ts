import { Module } from '@nestjs/common';
import { AdminLog } from '../admin/admin-log.service.js';
import { AppsService } from '../apps/apps.service.js';
import { CustomersService } from './customers.service.js';

// The customers, which the owner adds (ROLE=admin). AppsService and AdminLog
// come by themselves, not with their modules: those have routes of their own.
@Module({
  providers: [CustomersService, AppsService, AdminLog],
  exports: [CustomersService],
})
export class CustomersModule {}
