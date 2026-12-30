import { Controller, Get, Query, Req } from '@nestjs/common';
import { Allow, type AuthedRequest, CurrentScope, Needs } from '../auth/access.js';
import { Refusals } from '../auth/refusals.js';
import type { Scope } from '../auth/scope.js';
import { type HistoryPage, type HistoryQuery, historyQuerySchema } from './admin.contract.js';
import { HistoryService } from './history.service.js';

@Controller('admin/api/history')
@Allow('admin')
export class HistoryController {
  constructor(
    private readonly history: HistoryService,
    private readonly refusals: Refusals,
  ) {}

  @Get()
  @Needs('see')
  async list(
    @Req() request: AuthedRequest,
    @CurrentScope() scope: Scope,
    @Query({ schema: historyQuerySchema }) query: HistoryQuery,
  ): Promise<HistoryPage> {
    // The service would not find it either. Here it is kept who asked.
    if (query.customer && !scope.allows(query.customer, 'see')) throw await this.refusals.unknownCustomer(request);
    return this.history.list(scope, query);
  }
}
