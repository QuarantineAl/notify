import { Module } from '@nestjs/common';
import { MeController } from './me.controller.js';

// What the owner's page asks for (ROLE=admin).
@Module({
  controllers: [MeController],
})
export class AdminModule {}
