import { Injectable, Logger } from '@nestjs/common';
import { AdminLog } from '../admin-log/admin-log.service.js';
import { NotifyError } from '../common/notify-error.js';
import { requestId } from '../common/request-id.js';
import type { AuthedRequest } from './access.js';
import { noSuchCustomer } from './scope.js';

// Says no to someone who is signed in to the page, and keeps who it was and
// what they tried (AUTHZ-09). Each gives the error to throw.
@Injectable()
export class Refusals {
  private readonly logger = new Logger('Refusals');

  constructor(private readonly history: AdminLog) {}

  async notAllowed(request: AuthedRequest): Promise<NotifyError> {
    await this.record(request, 'not-allowed');
    return new NotifyError('forbidden', 'not-allowed', 'Your role does not allow this');
  }

  // A customer of others, or none at all.
  async unknownCustomer(request: AuthedRequest): Promise<NotifyError> {
    await this.record(request, 'not their customer');
    return noSuchCustomer();
  }

  // An id, not personal data. The log gets the path without the query, which
  // could hold anything, and the history only the route: a customer's id in it
  // would be of no use once that customer is gone.
  async record(request: AuthedRequest, reason: string): Promise<void> {
    const admin = request.admin!;
    const id = requestId(request);
    this.logger.warn(`Refused ${admin.id}: ${request.method} ${request.path}: ${reason} (request ${id})`);
    const { path } = request.route as { path: string };
    await this.history.addRefused({ admin, requestId: id }, `${request.method} ${path}`);
  }
}
