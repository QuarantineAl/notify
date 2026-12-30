import { Injectable } from '@nestjs/common';
import { noSuchCustomer } from '../auth/refusals.js';
import type { Scope } from '../auth/scope.js';
import { CustomersService } from '../customers/customers.service.js';
import type { HistoryPage, HistoryQuery } from './admin.contract.js';
import { AdminLog } from '../admin-log/admin-log.service.js';

// The history as the page shows it, with the customers' names. Not in
// AdminLog: CustomersService writes to that, so it can't ask it back.
@Injectable()
export class HistoryService {
  constructor(
    private readonly log: AdminLog,
    private readonly customers: CustomersService,
  ) {}

  async list(scope: Scope, { before, customer }: HistoryQuery): Promise<HistoryPage> {
    const { entries, next } = await this.log.list(scope, { before: before ?? null, customer: customer ?? null });
    // Asked last, so that no entry is of a customer added in between. One can
    // have been removed in between.
    const names = new Map((await this.customers.list(scope)).map(({ id, name }) => [id, name]));
    if (customer && !names.has(customer)) throw noSuchCustomer();
    return {
      entries: entries.map(({ customerId, ...entry }) => ({
        ...entry,
        customer:
          customerId !== null && names.has(customerId) ? { id: customerId, name: names.get(customerId)! } : null,
      })),
      next,
    };
  }
}
