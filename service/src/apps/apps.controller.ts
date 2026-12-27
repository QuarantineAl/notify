import { Body, Controller, HttpCode, Put } from '@nestjs/common';
import { Allow, PublisherApp } from '../auth/access.js';
import { type PutKeys, putKeysSchema, type PutTypes, putTypesSchema } from './apps.contract.js';
import { AppsService } from './apps.service.js';

// What an app registers on every start or deploy. Machine users only.
@Controller('v1')
@Allow('publisher')
export class AppsController {
  constructor(private readonly apps: AppsService) {}

  @Put('types')
  @HttpCode(200)
  putTypes(@PublisherApp() app: string, @Body({ schema: putTypesSchema }) body: PutTypes): Promise<{ types: number }> {
    return this.apps.putTypes(app, body);
  }

  @Put('keys')
  @HttpCode(200)
  putKeys(@PublisherApp() app: string, @Body({ schema: putKeysSchema }) body: PutKeys): Promise<{ keys: number }> {
    return this.apps.putKeys(app, body);
  }
}
