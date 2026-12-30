import { Controller, Get, Header, HttpStatus, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Allow } from '../auth/access.js';
import { ChannelsHealth } from './channels-health.service.js';

// For Uptime Kuma, on the same server. Without a login, so it says only
// whether all is well. What is wrong is in the log and on the dashboard.
@Controller('health/channels')
@Allow('public')
export class ChannelsHealthController {
  constructor(private readonly health: ChannelsHealth) {}

  @Get()
  @Header('Cache-Control', 'no-store')
  async check(@Res({ passthrough: true }) response: Response): Promise<{ status: 'ok' | 'failing' }> {
    if (await this.health.isFine()) return { status: 'ok' };
    response.status(HttpStatus.SERVICE_UNAVAILABLE);
    return { status: 'failing' };
  }
}
