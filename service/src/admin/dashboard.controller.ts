import { Controller, Get, Query, Req } from '@nestjs/common';
import { Allow, type AuthedRequest, CurrentScope, Needs } from '../auth/access.js';
import type { Scope } from '../auth/scope.js';
import { DashboardService } from '../statistics/dashboard.service.js';
import { type DashboardQuery, dashboardQuerySchema, type DashboardView } from './admin.contract.js';
import { Filters } from './filters.js';

@Controller('admin/api/dashboard')
@Allow('admin')
export class DashboardController {
  constructor(
    private readonly dashboard: DashboardService,
    private readonly filters: Filters,
  ) {}

  @Get()
  @Needs('see')
  async view(
    @Req() request: AuthedRequest,
    @CurrentScope() scope: Scope,
    @Query({ schema: dashboardQuerySchema }) query: DashboardQuery,
  ): Promise<DashboardView> {
    await this.filters.check(request, query);
    return this.dashboard.view(scope, query);
  }
}
