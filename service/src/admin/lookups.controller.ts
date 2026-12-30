import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { type Admin, Allow, CurrentAdmin, CustomerOf, Needs } from '../auth/access.js';
import type { CustomerId } from '../auth/scope.js';
import { RequestId } from '../common/request-id.js';
import { Lookups } from '../lookups/lookups.service.js';
import { appNameSchema, type LookupView, type PostLookup, postLookupSchema } from './admin.contract.js';

@Controller('admin/api/customers')
@Allow('admin')
export class LookupsController {
  constructor(private readonly lookups: Lookups) {}

  // A POST, so that an address is in no access log.
  @Post(':id/apps/:app/lookups')
  @Needs('manage')
  @HttpCode(200)
  find(
    @CurrentAdmin() admin: Admin,
    @RequestId() requestId: string,
    @CustomerOf() id: CustomerId,
    @Param('app', { schema: appNameSchema }) app: string,
    @Body({ schema: postLookupSchema }) body: PostLookup,
  ): Promise<LookupView> {
    return this.lookups.find({ admin, requestId }, id, app, body);
  }
}
