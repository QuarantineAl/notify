import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module.js';
import { AdminLogModule } from '../admin-log/admin-log.module.js';
import { AppsModule } from '../apps/apps.module.js';
import { CustomersModule } from '../customers/customers.module.js';
import { FailedEventsModule } from '../events/failed-events.module.js';
import { LookupsModule } from '../lookups/lookups.module.js';
import { MembersModule } from '../members/members.module.js';
import { StatisticsModule } from '../statistics/statistics.module.js';
import { CustomersController } from './customers.controller.js';
import { DashboardController } from './dashboard.controller.js';
import { FailedEventsController } from './failed-events.controller.js';
import { Filters } from './filters.js';
import { HistoryController } from './history.controller.js';
import { HistoryService } from './history.service.js';
import { LookupsController } from './lookups.controller.js';
import { MeController } from './me.controller.js';
import { PeopleController } from './people.controller.js';
import { PeopleService } from './people.service.js';

// What the page asks for (ROLE=admin).
@Module({
  imports: [
    AccountsModule,
    CustomersModule,
    AppsModule,
    AdminLogModule,
    MembersModule,
    StatisticsModule,
    FailedEventsModule,
    LookupsModule,
  ],
  controllers: [
    MeController,
    DashboardController,
    FailedEventsController,
    HistoryController,
    CustomersController,
    PeopleController,
    LookupsController,
  ],
  providers: [Filters, HistoryService, PeopleService],
})
export class AdminModule {}
