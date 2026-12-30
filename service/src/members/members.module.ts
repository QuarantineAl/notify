import { Module } from '@nestjs/common';
import { AdminLogModule } from '../admin-log/admin-log.module.js';
import { MembersService } from './members.service.js';

// The people of the customers. auth asks it who may see what, so it imports
// no module that needs a login.
@Module({
  imports: [AdminLogModule],
  providers: [MembersService],
  exports: [MembersService],
})
export class MembersModule {}
