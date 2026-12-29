import { Body, Controller, Delete, HttpCode, Param, Put } from '@nestjs/common';
import { Allow, CurrentPerson, type Person } from '../auth/access.js';
import { deviceIdSchema, type PutDevice, putDeviceSchema } from './devices.contract.js';
import { DevicesService } from './devices.service.js';

// The phones a person gets pushes on. The app registers its phone after a
// login and at each start, and removes it at logout.
@Controller('v1/me/devices')
@Allow('person')
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}

  @Put(':id')
  @HttpCode(204)
  register(
    @CurrentPerson() person: Person,
    @Param('id', { schema: deviceIdSchema }) id: string,
    @Body({ schema: putDeviceSchema }) body: PutDevice,
  ): Promise<void> {
    return this.devices.register(person, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentPerson() person: Person, @Param('id', { schema: deviceIdSchema }) id: string): Promise<void> {
    return this.devices.remove(person, id);
  }
}
