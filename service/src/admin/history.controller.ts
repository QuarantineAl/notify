import { Controller, Get, Query } from '@nestjs/common';
import { Allow } from '../auth/access.js';
import { type HistoryPage, type HistoryQuery, historyQuerySchema } from './admin.contract.js';
import { HistoryService } from './history.service.js';

@Controller('admin/api/history')
@Allow('admin')
export class HistoryController {
  constructor(private readonly history: HistoryService) {}

  @Get()
  list(@Query({ schema: historyQuerySchema }) query: HistoryQuery): Promise<HistoryPage> {
    return this.history.list(query);
  }
}
