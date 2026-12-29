import { Controller, Get } from '@nestjs/common';
import type { ChannelsView } from '../admin/admin.contract.js';
import { Allow } from '../auth/access.js';
import { ChannelStatus } from './channel-status.service.js';

@Controller('admin/api/channels')
@Allow('admin')
export class ChannelsController {
  constructor(private readonly status: ChannelStatus) {}

  @Get()
  view(): Promise<ChannelsView> {
    return this.status.view();
  }
}
