import { type DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AdminLogModule } from '../admin-log/admin-log.module.js';
import { AppsModule } from '../apps/apps.module.js';
import { type Role, servesAdmin, servesApi } from '../config.js';
import { CustomersModule } from '../customers/customers.module.js';
import { MembersModule } from '../members/members.module.js';
import { AdminTokens } from './admin-tokens.js';
import { AppTokens } from './app-tokens.js';
import { AuthGuard } from './auth.guard.js';
import { Publishers } from './publishers.js';
import { Refusals } from './refusals.js';

// The guard for every role, with only the checks the process needs: none for
// the worker. The guard refuses a route whose check isn't here. Global, like
// the guard, for the few refusals that only a controller can decide.
@Module({})
export class AuthModule {
  static forRole(role: Role): DynamicModule {
    const api = servesApi(role);
    return {
      module: AuthModule,
      global: true,
      imports: [
        AdminLogModule,
        ...(api || servesAdmin(role) ? [CustomersModule] : []),
        ...(api ? [AppsModule] : []),
        ...(servesAdmin(role) ? [MembersModule] : []),
      ],
      providers: [
        Refusals,
        ...(api ? [Publishers, AppTokens] : []),
        ...(servesAdmin(role) ? [AdminTokens] : []),
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
      exports: [Refusals],
    };
  }
}
