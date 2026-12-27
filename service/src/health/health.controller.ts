import { Controller, Get } from '@nestjs/common';

// For the container's health check. Says only that the process answers.
@Controller('v1/health')
export class HealthController {
  @Get()
  check(): { status: 'ok' } {
    return { status: 'ok' };
  }
}
