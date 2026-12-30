import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put, Req } from '@nestjs/common';
import { AccountsService } from '../accounts/accounts.service.js';
import {
  type AccountChannel,
  type AccountView,
  type Added,
  appNameSchema,
  type CustomersView,
  idSchema,
  type PatchApp,
  patchAppSchema,
  type PatchCustomer,
  patchCustomerSchema,
  type PostAccount,
  postAccountSchema,
  type PostApp,
  postAppSchema,
  type PostCustomer,
  postCustomerSchema,
  type PostRemoval,
  postRemovalSchema,
  type PutAccount,
  putAccountSchema,
} from './admin.contract.js';
import { AppsService } from '../apps/apps.service.js';
import {
  type Admin,
  Allow,
  type AuthedRequest,
  CurrentAdmin,
  CurrentScope,
  CustomerOf,
  Needs,
} from '../auth/access.js';
import { Refusals } from '../auth/refusals.js';
import type { CustomerId, Scope } from '../auth/scope.js';
import { BellStatus } from '../channel-status/bell-status.service.js';
import { WorkerStatus } from '../channel-status/worker-status.service.js';
import { RequestId } from '../common/request-id.js';
import { CustomersService } from '../customers/customers.service.js';
import { MembersService } from '../members/members.service.js';

// The customers with their apps, accounts and people: all for the owner, and for a
// customer's people their own.
@Controller('admin/api/customers')
@Allow('admin')
export class CustomersController {
  constructor(
    private readonly customers: CustomersService,
    private readonly apps: AppsService,
    private readonly accounts: AccountsService,
    private readonly bell: BellStatus,
    private readonly worker: WorkerStatus,
    private readonly members: MembersService,
    private readonly refusals: Refusals,
  ) {}

  @Get()
  @Needs('see')
  async view(@CurrentScope() scope: Scope): Promise<CustomersView> {
    const customers = await this.customers.list(scope);
    const apps = await this.apps.list(scope);
    const accounts = await this.accounts.list(scope);
    const people = await this.members.listFor(scope);
    const bellFailures = await this.bell.failuresOf(apps.map(({ app }) => app));
    return {
      workerSeenAt: (await this.worker.seenAt())?.toISOString() ?? null,
      customers: customers.map(({ id, name, pausedAt, removingSince }) => {
        const own = accounts
          .filter((account) => account.customerId === id)
          .map(({ customerId: _customerId, ...account }) => account);
        return {
          id,
          name,
          pausedAt: pausedAt?.toISOString() ?? null,
          removing: removingSince !== null,
          apps: apps
            .filter(({ customerId }) => customerId === id)
            .map(({ app, publisherId, registered }) => {
              const failure = bellFailures.get(app) ?? null;
              return {
                app,
                publisherId,
                registered,
                bell: { state: failure ? 'failing' : 'working', failure },
                accounts: { email: usedFor(own, app, 'email'), push: usedFor(own, app, 'push') },
              };
            }),
          accounts: own,
          people: people
            .filter((person) => person.customerId === id)
            .map(({ customerId: _customerId, ...person }) => person),
        };
      }),
    };
  }

  @Post()
  @Needs('own')
  create(
    @CurrentAdmin() admin: Admin,
    @RequestId() requestId: string,
    @Body({ schema: postCustomerSchema }) body: PostCustomer,
  ): Promise<Added> {
    return this.customers.create({ admin, requestId }, body);
  }

  @Patch(':id')
  @Needs('own')
  @HttpCode(204)
  change(
    @CurrentAdmin() admin: Admin,
    @RequestId() requestId: string,
    @CustomerOf() id: CustomerId,
    @Body({ schema: patchCustomerSchema }) body: PatchCustomer,
  ): Promise<void> {
    return this.customers.change({ admin, requestId }, id, body);
  }

  @Post(':id/removal')
  @Needs('own')
  @HttpCode(202)
  askRemoval(
    @CurrentAdmin() admin: Admin,
    @RequestId() requestId: string,
    @CustomerOf() id: CustomerId,
    @Body({ schema: postRemovalSchema }) { name }: PostRemoval,
  ): Promise<void> {
    return this.customers.askRemoval({ admin, requestId }, id, name);
  }

  @Post(':id/apps')
  @Needs('own')
  @HttpCode(204)
  addApp(
    @CurrentAdmin() admin: Admin,
    @RequestId() requestId: string,
    @CustomerOf() id: CustomerId,
    @Body({ schema: postAppSchema }) body: PostApp,
  ): Promise<void> {
    return this.customers.addApp({ admin, requestId }, id, body);
  }

  @Patch(':id/apps/:app')
  @Needs('manage')
  @HttpCode(204)
  async changeApp(
    @Req() request: AuthedRequest,
    @CurrentAdmin() admin: Admin,
    @RequestId() requestId: string,
    @CustomerOf() id: CustomerId,
    @Param('app', { schema: appNameSchema }) app: string,
    @Body({ schema: patchAppSchema }) body: PatchApp,
  ): Promise<void> {
    // Whoever is the machine user can publish as this app, so only the owner
    // says who that is.
    if (body.publisherId !== undefined && !admin.isOwner) throw await this.refusals.notAllowed(request);
    return this.accounts.changeApp({ admin, requestId }, id, app, body);
  }

  @Post(':id/accounts')
  @Needs('manage')
  addAccount(
    @CurrentAdmin() admin: Admin,
    @RequestId() requestId: string,
    @CustomerOf() id: CustomerId,
    @Body({ schema: postAccountSchema }) body: PostAccount,
  ): Promise<Added> {
    return this.accounts.add({ admin, requestId }, id, body);
  }

  @Put(':id/accounts/:accountId')
  @Needs('manage')
  @HttpCode(204)
  changeAccount(
    @CurrentAdmin() admin: Admin,
    @RequestId() requestId: string,
    @CustomerOf() id: CustomerId,
    @Param('accountId', { schema: idSchema }) accountId: string,
    @Body({ schema: putAccountSchema }) body: PutAccount,
  ): Promise<void> {
    return this.accounts.change({ admin, requestId }, id, accountId, body);
  }

  @Delete(':id/accounts/:accountId')
  @Needs('manage')
  @HttpCode(204)
  removeAccount(
    @CurrentAdmin() admin: Admin,
    @RequestId() requestId: string,
    @CustomerOf() id: CustomerId,
    @Param('accountId', { schema: idSchema }) accountId: string,
  ): Promise<void> {
    return this.accounts.remove({ admin, requestId }, id, accountId);
  }
}

function usedFor(accounts: AccountView[], app: string, channel: AccountChannel): string | null {
  return accounts.find((account) => account.channel === channel && account.usedBy.includes(app))?.id ?? null;
}
