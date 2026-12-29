import { Body, Controller, Get, Put } from '@nestjs/common';
import { Allow, CurrentPerson, type Person } from '../auth/access.js';
import { type PreferencesView, type PutPreferences, putPreferencesSchema } from './preferences.contract.js';
import { PreferencesService } from './preferences.service.js';

@Controller('v1/me/preferences')
@Allow('person')
export class PreferencesController {
  constructor(private readonly preferences: PreferencesService) {}

  @Get()
  get(@CurrentPerson() person: Person): Promise<PreferencesView> {
    return this.preferences.get(person);
  }

  @Put()
  change(
    @CurrentPerson() person: Person,
    @Body({ schema: putPreferencesSchema }) body: PutPreferences,
  ): Promise<PreferencesView> {
    return this.preferences.change(person, body);
  }
}
