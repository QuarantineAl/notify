import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module.js';
import { AdminLog } from './admin-log.service.js';
import { HistoryController } from './history.controller.js';
import { HistoryService } from './history.service.js';
import { MeController } from './me.controller.js';

// What the owner's page asks for (ROLE=admin).
@Module({
  imports: [CustomersModule],
  controllers: [MeController, HistoryController],
  providers: [AdminLog, HistoryService],
})
export class AdminModule {}
