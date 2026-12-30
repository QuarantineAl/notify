import { type DynamicModule, Global, Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module.js';
import { type Role, works } from '../config.js';
import { AccountStatus } from './account-status.service.js';
import { BellStatus } from './bell-status.service.js';
import { Heartbeat } from './heartbeat.js';
import { WorkerStatus } from './worker-status.service.js';

// How the accounts, the bells and the worker are doing: the worker writes
// it, admin shows it. Global, since every module that sends reports to it.
@Global()
@Module({})
export class ChannelStatusModule {
  static forRole(role: Role): DynamicModule {
    return {
      module: ChannelStatusModule,
      imports: [AccountsModule],
      providers: [AccountStatus, BellStatus, WorkerStatus, ...(works(role) ? [Heartbeat] : [])],
      exports: [AccountStatus, BellStatus, WorkerStatus],
    };
  }
}
