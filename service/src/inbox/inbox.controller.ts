import { Body, Controller, Delete, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { Allow, CurrentPerson, type Person, PublisherApp } from '../auth/access.js';
import { AddressesService } from '../email/addresses.service.js';
import {
  type DeleteNotifications,
  deleteNotificationsSchema,
  type ListQuery,
  listQuerySchema,
  type MarkRead,
  markReadSchema,
  type NotificationPage,
  recipientParamSchema,
} from './inbox.contract.js';
import { InboxService } from './inbox.service.js';

// People, through their app's domain: /api/notify/v1/me/* (design, Contract).
@Controller('v1/me')
@Allow('person')
export class InboxController {
  constructor(
    private readonly inbox: InboxService,
    private readonly addresses: AddressesService,
  ) {}

  @Get('notifications')
  async list(
    @CurrentPerson() person: Person,
    @Query({ schema: listQuerySchema }) query: ListQuery,
  ): Promise<NotificationPage> {
    await this.addresses.remember(person, query.locale);
    return this.inbox.list(person, query);
  }

  @Get('count')
  async count(@CurrentPerson() person: Person): Promise<{ unread: number }> {
    return { unread: await this.inbox.unread(person) };
  }

  @Post('notifications/read')
  @HttpCode(200)
  markRead(
    @CurrentPerson() person: Person,
    @Body({ schema: markReadSchema }) body: MarkRead,
  ): Promise<{ unread: number }> {
    return this.inbox.markRead(person, body);
  }
}

// Apps, when an account is deleted.
@Controller('v1/recipients')
@Allow('publisher')
export class RecipientsController {
  constructor(private readonly inbox: InboxService) {}

  @Delete(':sub')
  @HttpCode(204)
  async forget(
    @PublisherApp() app: string,
    @Param('sub', { schema: recipientParamSchema }) sub: string,
  ): Promise<void> {
    await this.inbox.forget(app, sub);
  }
}

// Apps, when what notifications are about is gone, or a person they name.
// A POST, because names don't belong in an address.
@Controller('v1/notifications')
@Allow('publisher')
export class NotificationsController {
  constructor(private readonly inbox: InboxService) {}

  @Post('delete')
  @HttpCode(200)
  async delete(
    @PublisherApp() app: string,
    @Body({ schema: deleteNotificationsSchema }) body: DeleteNotifications,
  ): Promise<{ deleted: number }> {
    return { deleted: await this.inbox.deleteMatching(app, body) };
  }
}
