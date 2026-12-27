import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AppsModule } from '../apps/apps.module.js';
import { AppTokens } from './app-tokens.js';
import { AuthGuard } from './auth.guard.js';
import { Publishers } from './publishers.js';

@Module({
  imports: [AppsModule],
  providers: [Publishers, AppTokens, { provide: APP_GUARD, useClass: AuthGuard }],
})
export class AuthModule {}
