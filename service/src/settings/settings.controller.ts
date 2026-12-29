import { Body, Controller, Delete, Get, HttpCode, Put } from '@nestjs/common';
import {
  type PutEmail,
  putEmailSchema,
  type PutPush,
  putPushSchema,
  type SettingsView,
} from '../admin/admin.contract.js';
import { type Admin, Allow, CurrentAdmin } from '../auth/access.js';
import { RequestId } from '../common/request-id.js';
import { SettingsService } from './settings.service.js';

@Controller('admin/api/settings')
@Allow('admin')
export class SettingsController {
  constructor(private readonly settings: SettingsService) {}

  @Get()
  view(): Promise<SettingsView> {
    return this.settings.view();
  }

  @Put('email')
  @HttpCode(204)
  putEmail(
    @CurrentAdmin() admin: Admin,
    @RequestId() requestId: string,
    @Body({ schema: putEmailSchema }) body: PutEmail,
  ): Promise<void> {
    return this.settings.saveMail({ admin, requestId }, body);
  }

  @Put('push')
  @HttpCode(204)
  putPush(
    @CurrentAdmin() admin: Admin,
    @RequestId() requestId: string,
    @Body({ schema: putPushSchema }) body: PutPush,
  ): Promise<void> {
    return this.settings.savePush({ admin, requestId }, body);
  }

  @Delete('email')
  @HttpCode(204)
  deleteEmail(@CurrentAdmin() admin: Admin, @RequestId() requestId: string): Promise<void> {
    return this.settings.removeMail({ admin, requestId });
  }

  @Delete('push')
  @HttpCode(204)
  deletePush(@CurrentAdmin() admin: Admin, @RequestId() requestId: string): Promise<void> {
    return this.settings.removePush({ admin, requestId });
  }
}
