import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module.js';
import { InboxModule } from '../inbox/inbox.module.js';
import { SignalHub } from './signal-hub.js';
import { StreamController } from './stream.controller.js';
import { StreamService } from './stream.service.js';

@Module({
  imports: [CustomersModule, InboxModule],
  controllers: [StreamController],
  providers: [SignalHub, StreamService],
})
export class StreamModule {}
