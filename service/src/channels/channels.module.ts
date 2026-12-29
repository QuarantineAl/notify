import { Module } from '@nestjs/common';
import { AppsService } from '../apps/apps.service.js';
import { PushQueue } from './push-queue.js';
import { PushWorker } from './push.worker.js';

// Ways to reach a person beside the bell (ROLE worker or all). AppsService
// comes by itself, not with AppsModule: that has routes, and the worker
// serves none.
@Module({
  providers: [AppsService, PushQueue, PushWorker],
  exports: [PushQueue],
})
export class ChannelsModule {}
