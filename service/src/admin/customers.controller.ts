import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Put } from '@nestjs/common';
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
  type PutAccount,
  putAccountSchema,
} from './admin.contract.js';
import { AppsService } from '../apps/apps.service.js';
import { type Admin, Allow, CurrentAdmin } from '../auth/access.js';
import { BellStatus } from '../channel-status/bell-status.service.js';
import { WorkerStatus } from '../channel-status/worker-status.service.js';
import { RequestId } from '../common/request-id.js';
import { CustomersService } from '../customers/customers.service.js';

// The customers with their apps and accounts, for the owner.
@Controller('admin/api/customers')
@Allow('admin')
export class CustomersController {
  constructor(
    private readonly customers: CustomersService,
    private readonly apps: AppsService,
    private readonly accounts: AccountsService,
    private readonly bell: BellStatus,
    private readonly worker: WorkerStatus,
  ) {}

  @Get()
  async view(): Promise<CustomersView> {
    const customers = await this.customers.list();
    const apps = await this.apps.list();
    const accounts = await this.accounts.list();
    const bellFailures = await this.bell.failures();
    return {
      workerSeenAt: (await this.worker.seenAt())?.toISOString() ?? null,
      customers: customers.map(({ id, name, pausedAt }) => {
        const own = accounts
          .filter((account) => account.customerId === id)
          .map(({ customerId: _customerId, ...account }) => account);
        return {
          id,
          name,
          pausedAt: pausedAt?.toISOString() ?? null,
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
        };
      }),
    };
  }

  @Post()
  create(
    @CurrentAdmin() admin: Admin,
    @RequestId() requestId: string,
    @Body({ schema: postCustomerSchema }) body: PostCustomer,
  ): Promise<Added> {
    return this.customers.create({ admin, requestId }, body);
  }

  @Patch(':id')
  @HttpCode(204)
  change(
    @CurrentAdmin() admin: Admin,
    @RequestId() requestId: string,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: patchCustomerSchema }) body: PatchCustomer,
  ): Promise<void> {
    return this.customers.change({ admin, requestId }, id, body);
  }

  @Post(':id/apps')
  @HttpCode(204)
  addApp(
    @CurrentAdmin() admin: Admin,
    @RequestId() requestId: string,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: postAppSchema }) body: PostApp,
  ): Promise<void> {
    return this.customers.addApp({ admin, requestId }, id, body);
  }

  @Patch(':id/apps/:app')
  @HttpCode(204)
  changeApp(
    @CurrentAdmin() admin: Admin,
    @RequestId() requestId: string,
    @Param('id', { schema: idSchema }) id: string,
    @Param('app', { schema: appNameSchema }) app: string,
    @Body({ schema: patchAppSchema }) body: PatchApp,
  ): Promise<void> {
    return this.accounts.changeApp({ admin, requestId }, id, app, body);
  }

  @Post(':id/accounts')
  addAccount(
    @CurrentAdmin() admin: Admin,
    @RequestId() requestId: string,
    @Param('id', { schema: idSchema }) id: string,
    @Body({ schema: postAccountSchema }) body: PostAccount,
  ): Promise<Added> {
    return this.accounts.add({ admin, requestId }, id, body);
  }

  @Put(':id/accounts/:accountId')
  @HttpCode(204)
  changeAccount(
    @CurrentAdmin() admin: Admin,
    @RequestId() requestId: string,
    @Param('id', { schema: idSchema }) id: string,
    @Param('accountId', { schema: idSchema }) accountId: string,
    @Body({ schema: putAccountSchema }) body: PutAccount,
  ): Promise<void> {
    return this.accounts.change({ admin, requestId }, id, accountId, body);
  }

  @Delete(':id/accounts/:accountId')
  @HttpCode(204)
  removeAccount(
    @CurrentAdmin() admin: Admin,
    @RequestId() requestId: string,
    @Param('id', { schema: idSchema }) id: string,
    @Param('accountId', { schema: idSchema }) accountId: string,
  ): Promise<void> {
    return this.accounts.remove({ admin, requestId }, id, accountId);
  }
}

function usedFor(accounts: AccountView[], app: string, channel: AccountChannel): string | null {
  return accounts.find((account) => account.channel === channel && account.usedBy.includes(app))?.id ?? null;
}
