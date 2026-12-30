import { Injectable } from '@nestjs/common';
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

  async list({ before, customer }: HistoryQuery): Promise<HistoryPage> {
    if (customer) await this.customers.require(customer);
    const { entries, next } = await this.log.list({ before: before ?? null, customer: customer ?? null });
    const names = new Map((await this.customers.list()).map(({ id, name }) => [id, name]));
    return {
      entries: entries.map(({ customerId, ...entry }) => ({
        ...entry,
        customer: customerId === null ? null : { id: customerId, name: names.get(customerId)! },
      })),
      next,
    };
  }
}
