import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module.js';
import { AppsModule } from '../apps/apps.module.js';
import { CustomersModule } from '../customers/customers.module.js';
import { FailedEventsModule } from '../events/failed-events.module.js';
import { DashboardService } from './dashboard.service.js';

// What the page shows of the counts. Without CountWorker: only the worker
// counts (AppModule).
@Module({
  imports: [AccountsModule, AppsModule, CustomersModule, FailedEventsModule],
  providers: [DashboardService],
  exports: [DashboardService],
})
export class StatisticsModule {}
