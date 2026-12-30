import { Body, Controller, Delete, HttpCode, Param, Patch, Post } from '@nestjs/common';
import { type Admin, Allow, CurrentAdmin, CustomerOf, Needs } from '../auth/access.js';
import type { CustomerId } from '../auth/scope.js';
import { RequestId } from '../common/request-id.js';
import { CustomersService } from '../customers/customers.service.js';
import { MembersService } from '../members/members.service.js';
import {
  type PatchPerson,
  patchPersonSchema,
  type PostPerson,
  postPersonSchema,
  userIdSchema,
} from './admin.contract.js';

// The people of a customer: the owner adds them, and its managers look after
// them. They are listed with the customer (CustomersController).
@Controller('admin/api/customers/:id/people')
@Allow('admin')
export class PeopleController {
  constructor(
    private readonly customers: CustomersService,
    private readonly members: MembersService,
  ) {}

  // Giving someone a role needs a command only we can run, so only we add.
  @Post()
  @Needs('own')
  @HttpCode(204)
  add(
    @CurrentAdmin() admin: Admin,
    @RequestId() requestId: string,
    @CustomerOf() id: CustomerId,
    @Body({ schema: postPersonSchema }) body: PostPerson,
  ): Promise<void> {
    return this.customers.holding(id, ({ db }) => this.members.add(db, { admin, requestId }, id, body));
  }

  @Patch(':personId')
  @Needs('manage')
  @HttpCode(204)
  changeRole(
    @CurrentAdmin() admin: Admin,
    @RequestId() requestId: string,
    @CustomerOf() id: CustomerId,
    @Param('personId', { schema: userIdSchema }) personId: string,
    @Body({ schema: patchPersonSchema }) body: PatchPerson,
  ): Promise<void> {
    return this.customers.holding(id, ({ db }) =>
      this.members.changeRole(db, { admin, requestId }, id, personId, body.role),
    );
  }

  @Delete(':personId')
  @Needs('manage')
  @HttpCode(204)
  remove(
    @CurrentAdmin() admin: Admin,
    @RequestId() requestId: string,
    @CustomerOf() id: CustomerId,
    @Param('personId', { schema: userIdSchema }) personId: string,
  ): Promise<void> {
    return this.customers.holding(id, ({ db }) => this.members.remove(db, { admin, requestId }, id, personId));
  }
}
