import { Module } from '@nestjs/common';
import { AdminLogModule } from '../admin-log/admin-log.module.js';
import { AppsModule } from '../apps/apps.module.js';
import { CustomersModule } from '../customers/customers.module.js';
import { Lookups } from './lookups.service.js';

// For the page (ROLE=admin). It reads the tables with functions of the modules
// they belong to: importing those modules would bring their /v1 routes along.
@Module({
  imports: [AdminLogModule, AppsModule, CustomersModule],
  providers: [Lookups],
  exports: [Lookups],
})
export class LookupsModule {}
