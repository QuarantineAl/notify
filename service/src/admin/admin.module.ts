import { Module } from '@nestjs/common';
import { AdminLog } from './admin-log.service.js';
import { HistoryController } from './history.controller.js';
import { MeController } from './me.controller.js';

// What the owner's page asks for (ROLE=admin).
@Module({
  controllers: [MeController, HistoryController],
  providers: [AdminLog],
})
export class AdminModule {}
