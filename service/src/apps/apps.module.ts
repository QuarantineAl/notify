import { Module } from '@nestjs/common';
import { AppsService } from './apps.service.js';

// Without AppsController: every role needs the service, and only the api
// serves those routes (AppModule).
@Module({
  providers: [AppsService],
  exports: [AppsService],
})
export class AppsModule {}
