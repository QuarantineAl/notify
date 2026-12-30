import { Module } from '@nestjs/common';
import { AdminLogModule } from '../admin-log/admin-log.module.js';
import { CustomersModule } from '../customers/customers.module.js';
import { FailedEvents } from './failed-events.service.js';

// For the page (ROLE=admin). Not in EventsModule, which publishes and works.
@Module({
  imports: [AdminLogModule, CustomersModule],
  providers: [FailedEvents],
  exports: [FailedEvents],
})
export class FailedEventsModule {}
