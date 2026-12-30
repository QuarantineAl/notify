import { Injectable, Logger } from '@nestjs/common';
import { AdminLog } from '../admin-log/admin-log.service.js';
import { NotifyError } from '../common/notify-error.js';
import { noSuchApp } from '../apps/apps.service.js';
import { requestId } from '../common/request-id.js';
import type { AuthedRequest } from './access.js';

// Says no to someone who is signed in to the page, and keeps who it was and
// what they tried (AUTHZ-09). Each gives the error to throw.
@Injectable()
export class Refusals {
  private readonly logger = new Logger('Refusals');

  constructor(private readonly history: AdminLog) {}

  async notAllowed(request: AuthedRequest): Promise<NotifyError> {
    await this.record(request, 'not-allowed');
    return new NotifyError('forbidden', 'not-allowed', 'You may not do this here');
  }

  // A customer of others, or none at all.
  async unknownCustomer(request: AuthedRequest): Promise<NotifyError> {
    await this.record(request, 'not their customer');
    return noSuchCustomer();
  }

  // An app of others, or none at all.
  async unknownApp(request: AuthedRequest): Promise<NotifyError> {
    await this.record(request, 'not their app');
    return noSuchApp();
  }

  // In the log and the history. That one gets only the route: a customer's id
  // in it would be of no use once that customer is gone. Someone on no
  // customer's list is only in the log, like a stranger. So the people of a
  // customer that is being removed leave no address behind.
  async record(request: AuthedRequest, reason: string): Promise<void> {
    this.log(request, reason);
    if (request.scope!.isEmpty) return;
    const { path } = request.route as { path: string };
    await this.history.addRefused(
      { admin: request.admin!, requestId: requestId(request) },
      `${request.method} ${path}`,
    );
  }

  // In the log alone, for someone with nothing to do here: the history would
  // keep a stranger's address for a year. An id is no personal data, and the
  // path is without the query, which could hold anything.
  log(request: AuthedRequest, reason: string): void {
    const { method, path } = request;
    this.logger.warn(`Refused ${request.admin!.id}: ${method} ${path}: ${reason} (request ${requestId(request)})`);
  }
}

// One for a customer that doesn't exist and one that isn't theirs, so that
// nobody can tell them apart.
export function noSuchCustomer(): NotifyError {
  return new NotifyError('not-found', 'not-found', 'There is no such customer');
}
