import { Module } from '@nestjs/common';
import { AppsModule } from '../apps/apps.module.js';
import { InboxController, NotificationsController, RecipientsController } from './inbox.controller.js';
import { InboxService } from './inbox.service.js';

@Module({
  imports: [AppsModule],
  controllers: [InboxController, NotificationsController, RecipientsController],
  providers: [InboxService],
  exports: [InboxService],
})
export class InboxModule {}
