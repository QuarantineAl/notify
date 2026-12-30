import { Module } from '@nestjs/common';
import { CustomersModule } from '../customers/customers.module.js';
import { Removal } from './removal.service.js';
import { RemovalWorker } from './removal.worker.js';

// Removes a customer with all it has (ROLE worker or all). The page asks for
// it with CustomersService.
@Module({
  imports: [CustomersModule],
  providers: [Removal, RemovalWorker],
})
export class RemovalModule {}
