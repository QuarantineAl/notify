import { Injectable } from '@nestjs/common';
import { AppsService } from '../apps/apps.service.js';
import type { AuthedRequest } from '../auth/access.js';
import { Refusals } from '../auth/refusals.js';

// The filters in an address that name a customer or an app.
@Injectable()
export class Filters {
  constructor(
    private readonly apps: AppsService,
    private readonly refusals: Refusals,
  ) {}

  // Refuses what is outside the scope, and keeps who asked for it. The services
  // would not find it either. What the owner misspells is no refusal.
  async check(request: AuthedRequest, { customer, app }: { customer?: string; app?: string }): Promise<void> {
    const scope = request.scope!;
    if (scope.isOwner) return;
    if (customer && !scope.allows(customer, 'see')) throw await this.refusals.unknownCustomer(request);
    if (!app) return;
    const customerId = await this.apps.findCustomerIdOf(app);
    if (!customerId || !scope.allows(customerId, 'see')) throw await this.refusals.unknownApp(request);
  }
}
