import { Controller, Get } from '@nestjs/common';
import { type Admin, Allow, CurrentAdmin, CurrentScope, Needs } from '../auth/access.js';
import type { Scope } from '../auth/scope.js';
import { CustomersService } from '../customers/customers.service.js';
import { MembersService } from '../members/members.service.js';
import type { MeView } from './admin.contract.js';

@Controller('admin/api/me')
@Allow('admin')
export class MeController {
  constructor(
    private readonly members: MembersService,
    private readonly customers: CustomersService,
  ) {}

  // The page asks this when it is opened, so it also counts as a visit.
  @Get()
  @Needs('see')
  async me(@CurrentAdmin() admin: Admin, @CurrentScope() scope: Scope): Promise<MeView> {
    await this.members.visited(admin);
    const customers = scope.isOwner ? [] : await this.customers.list(scope);
    return {
      id: admin.id,
      email: admin.email,
      owner: scope.isOwner,
      customers: customers.map(({ id, name }) => ({
        id,
        name,
        role: scope.allows(id, 'manage') ? 'manager' : 'viewer',
      })),
    };
  }
}
