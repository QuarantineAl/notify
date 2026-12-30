import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { type PostTest, postTestSchema, type TestAsked, testIdSchema, type TestView } from '../admin/admin.contract.js';
import { type Admin, Allow, CurrentAdmin } from '../auth/access.js';
import { RequestId } from '../common/request-id.js';
import { ChannelTests } from './channel-tests.service.js';

@Controller('admin/api/tests')
@Allow('admin')
export class ChannelTestsController {
  constructor(private readonly tests: ChannelTests) {}

  @Post()
  @HttpCode(202)
  ask(
    @CurrentAdmin() admin: Admin,
    @RequestId() requestId: string,
    @Body({ schema: postTestSchema }) { channel }: PostTest,
  ): Promise<TestAsked> {
    return this.tests.ask({ admin, requestId }, channel);
  }

  @Get(':id')
  result(@CurrentAdmin() admin: Admin, @Param('id', { schema: testIdSchema }) id: string): Promise<TestView> {
    return this.tests.result(admin, id);
  }
}
