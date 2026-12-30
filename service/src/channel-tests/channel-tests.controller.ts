import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { idSchema, type TestAsked, type TestView } from '../admin/admin.contract.js';
import { type Admin, Allow, CurrentAdmin, CustomerOf, Needs } from '../auth/access.js';
import type { CustomerId } from '../auth/scope.js';
import { RequestId } from '../common/request-id.js';
import { ChannelTests } from './channel-tests.service.js';

@Controller('admin/api/customers/:id')
@Allow('admin')
export class ChannelTestsController {
  constructor(private readonly tests: ChannelTests) {}

  @Post('accounts/:accountId/tests')
  @Needs('manage')
  @HttpCode(202)
  ask(
    @CurrentAdmin() admin: Admin,
    @RequestId() requestId: string,
    @CustomerOf() id: CustomerId,
    @Param('accountId', { schema: idSchema }) accountId: string,
  ): Promise<TestAsked> {
    return this.tests.ask({ admin, requestId }, id, accountId);
  }

  @Get('tests/:testId')
  @Needs('manage')
  result(
    @CurrentAdmin() admin: Admin,
    @CustomerOf() id: CustomerId,
    @Param('testId', { schema: idSchema }) testId: string,
  ): Promise<TestView> {
    return this.tests.result(admin, id, testId);
  }
}
