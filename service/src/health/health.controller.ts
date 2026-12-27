import { Controller, Get } from '@nestjs/common';
import { Allow } from '../auth/access.js';

// For the container's health check. Says only that the process answers.
@Controller('v1/health')
@Allow('public')
export class HealthController {
  @Get()
  check(): { status: 'ok' } {
    return { status: 'ok' };
  }
}
