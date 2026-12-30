import { Module } from '@nestjs/common';
import { AdminLogModule } from '../admin-log/admin-log.module.js';
import { AppsModule } from '../apps/apps.module.js';
import { CustomersService } from './customers.service.js';

// The customers and which apps they have. Their routes are in admin/.
@Module({
  imports: [AppsModule, AdminLogModule],
  providers: [CustomersService],
  exports: [CustomersService],
})
export class CustomersModule {}
