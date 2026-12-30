import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module.js';
import { AppsModule } from '../apps/apps.module.js';
import { PushQueue } from './push-queue.js';
import { PushWorker } from './push.worker.js';

// Ways to reach a person beside the bell (ROLE worker or all).
@Module({
  imports: [AccountsModule, AppsModule],
  providers: [PushQueue, PushWorker],
  // PushWorker: for the nightly clean-up.
  exports: [PushQueue, PushWorker],
})
export class ChannelsModule {}
