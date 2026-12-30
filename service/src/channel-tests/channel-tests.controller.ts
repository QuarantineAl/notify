import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { idSchema, type TestAsked, type TestView } from '../admin/admin.contract.js';
import { type Admin, Allow, CurrentAdmin } from '../auth/access.js';
import { RequestId } from '../common/request-id.js';
import { ChannelTests } from './channel-tests.service.js';

@Controller('admin/api/customers/:id')
@Allow('admin')
export class ChannelTestsController {
  constructor(private readonly tests: ChannelTests) {}

  @Post('accounts/:accountId/tests')
  @HttpCode(202)
  ask(
    @CurrentAdmin() admin: Admin,
    @RequestId() requestId: string,
    @Param('id', { schema: idSchema }) id: string,
    @Param('accountId', { schema: idSchema }) accountId: string,
  ): Promise<TestAsked> {
    return this.tests.ask({ admin, requestId }, id, accountId);
  }

  @Get('tests/:testId')
  result(
    @CurrentAdmin() admin: Admin,
    @Param('id', { schema: idSchema }) id: string,
    @Param('testId', { schema: idSchema }) testId: string,
  ): Promise<TestView> {
    return this.tests.result(admin, id, testId);
  }
}
