import { Injectable } from '@nestjs/common';
import type { By } from '../admin-log/admin-log.service.js';
import type { CustomerId } from '../auth/scope.js';
import { CustomersService } from '../customers/customers.service.js';
import { MembersService } from '../members/members.service.js';
import type { MemberRole, PostPerson } from './admin.contract.js';

// Changes to a customer's people, each while the customer is held. Not in
// MembersService: that one may not ask CustomersService, as auth asks it.
@Injectable()
export class PeopleService {
  constructor(
    private readonly customers: CustomersService,
    private readonly members: MembersService,
  ) {}

  add(by: By, customerId: CustomerId, person: PostPerson): Promise<void> {
    return this.customers.holding(customerId, (held) => this.members.add(held, by, person));
  }

  changeRole(by: By, customerId: CustomerId, userId: string, role: MemberRole): Promise<void> {
    return this.customers.holding(customerId, (held) => this.members.changeRole(held, by, userId, role));
  }

  remove(by: By, customerId: CustomerId, userId: string): Promise<void> {
    return this.customers.holding(customerId, (held) => this.members.remove(held, by, userId));
  }
}
