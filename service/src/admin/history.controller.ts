import { Controller, Get, Query } from '@nestjs/common';
import { Allow } from '../auth/access.js';
import { AdminLog } from './admin-log.service.js';
import { type HistoryPage, type HistoryQuery, historyQuerySchema } from './admin.contract.js';

@Controller('admin/api/history')
@Allow('admin')
export class HistoryController {
  constructor(private readonly log: AdminLog) {}

  @Get()
  list(@Query({ schema: historyQuerySchema }) query: HistoryQuery): Promise<HistoryPage> {
    return this.log.list({ before: query.before ?? null, customer: null });
  }
}
