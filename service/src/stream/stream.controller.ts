import { Controller, Get, Headers, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Allow, CurrentPerson, type Person } from '../auth/access.js';
import { StreamService } from './stream.service.js';

@Controller('v1/me/stream')
@Allow('person')
export class StreamController {
  constructor(private readonly streams: StreamService) {}

  // The token is checked once, when the stream opens.
  @Get()
  async open(
    @CurrentPerson() person: Person,
    @Headers('last-event-id') lastEventId: string | undefined,
    @Res() response: Response,
  ): Promise<void> {
    const last = lastEventId && /^[0-9]{1,18}$/.test(lastEventId) ? Number(lastEventId) : null;
    await this.streams.start(person, last, response);
  }
}
