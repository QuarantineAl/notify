import { Module } from '@nestjs/common';
import { AddressesService } from './addresses.service.js';

// What the api needs of email. The sending is DigestWorker's, in the worker.
@Module({ providers: [AddressesService], exports: [AddressesService] })
export class EmailModule {}
