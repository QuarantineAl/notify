import { Body, Controller, Get, HttpCode, Post, Query, Req } from '@nestjs/common';
import {
  type Admin,
  Allow,
  type AuthedRequest,
  CurrentAdmin,
  CurrentScope,
  CustomerOf,
  Needs,
} from '../auth/access.js';
import type { CustomerId, Scope } from '../auth/scope.js';
import { RequestId } from '../common/request-id.js';
import { FailedEvents } from '../events/failed-events.service.js';
import {
  type FailedEventsDone,
  type FailedEventsPage,
  type FailedEventsQuery,
  failedEventsQuerySchema,
  type PostFailedEvents,
  postFailedEventsSchema,
} from './admin.contract.js';
import { Filters } from './filters.js';

@Controller('admin/api')
@Allow('admin')
export class FailedEventsController {
  constructor(
    private readonly failedEvents: FailedEvents,
    private readonly filters: Filters,
  ) {}

  @Get('failed-events')
  @Needs('see')
  async list(
    @Req() request: AuthedRequest,
    @CurrentScope() scope: Scope,
    @Query({ schema: failedEventsQuerySchema }) query: FailedEventsQuery,
  ): Promise<FailedEventsPage> {
    await this.filters.check(request, query);
    return this.failedEvents.list(scope, query);
  }

  @Post('customers/:id/failed-events')
  @Needs('manage')
  @HttpCode(200)
  act(
    @CurrentAdmin() admin: Admin,
    @RequestId() requestId: string,
    @CustomerOf() id: CustomerId,
    @Body({ schema: postFailedEventsSchema }) body: PostFailedEvents,
  ): Promise<FailedEventsDone> {
    return this.failedEvents.act(id, body, { admin, requestId });
  }
}
