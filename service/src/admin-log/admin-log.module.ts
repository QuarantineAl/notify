import { Module } from '@nestjs/common';
import { AdminLog } from './admin-log.service.js';

// The history, for everything an admin can change. The page reads it in
// admin/.
@Module({
  providers: [AdminLog],
  exports: [AdminLog],
})
export class AdminLogModule {}
