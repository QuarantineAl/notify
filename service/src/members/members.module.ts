import { Module } from '@nestjs/common';
import { MembersService } from './members.service.js';

// The people of the customers. auth asks it who may see what, so it imports
// no module that needs a login.
@Module({
  providers: [MembersService],
  exports: [MembersService],
})
export class MembersModule {}
