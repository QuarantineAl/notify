import { type DynamicModule, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AppsModule } from '../apps/apps.module.js';
import { type Role, servesAdmin, servesApi } from '../config.js';
import { AdminTokens } from './admin-tokens.js';
import { AppTokens } from './app-tokens.js';
import { AuthGuard } from './auth.guard.js';
import { Publishers } from './publishers.js';

// The guard for every role, with only the checks the process needs: none for
// the worker. The guard refuses a route whose check isn't here.
@Module({})
export class AuthModule {
  static forRole(role: Role): DynamicModule {
    const api = servesApi(role);
    return {
      module: AuthModule,
      imports: api ? [AppsModule] : [],
      providers: [
        ...(api ? [Publishers, AppTokens] : []),
        ...(servesAdmin(role) ? [AdminTokens] : []),
        { provide: APP_GUARD, useClass: AuthGuard },
      ],
    };
  }
}
