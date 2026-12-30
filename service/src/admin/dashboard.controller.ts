import { Controller, Get, Query, Req } from '@nestjs/common';
import { Allow, type AuthedRequest, CurrentScope, Needs } from '../auth/access.js';
import { Refusals } from '../auth/refusals.js';
import type { Scope } from '../auth/scope.js';
import { DashboardService } from '../statistics/dashboard.service.js';
import { type DashboardQuery, dashboardQuerySchema, type DashboardView } from './admin.contract.js';

@Controller('admin/api/dashboard')
@Allow('admin')
export class DashboardController {
  constructor(
    private readonly dashboard: DashboardService,
    private readonly refusals: Refusals,
  ) {}

  @Get()
  @Needs('see')
  async view(
    @Req() request: AuthedRequest,
    @CurrentScope() scope: Scope,
    @Query({ schema: dashboardQuerySchema }) query: DashboardQuery,
  ): Promise<DashboardView> {
    // The service would not find it either. Here it is kept who asked.
    if (query.customer && !scope.allows(query.customer, 'see')) throw await this.refusals.unknownCustomer(request);
    return this.dashboard.view(scope, query);
  }
}
