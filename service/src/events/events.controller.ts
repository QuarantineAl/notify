import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { Allow, PublisherApp } from '../auth/access.js';
import { type PostEvent, postEventSchema } from './events.contract.js';
import { type Accepted, EventsService } from './events.service.js';

@Controller('v1/events')
@Allow('publisher')
export class EventsController {
  constructor(private readonly events: EventsService) {}

  // 202: accepted; the notifications appear when the worker has fanned it
  // out, usually within a second.
  @Post()
  @HttpCode(202)
  publish(@PublisherApp() app: string, @Body({ schema: postEventSchema }) body: PostEvent): Promise<Accepted> {
    return this.events.publish(app, body);
  }
}
