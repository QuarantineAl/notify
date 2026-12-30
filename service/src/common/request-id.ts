import { randomUUID } from 'node:crypto';
import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

const ID = /^[\w-]{1,64}$/;
const made = new WeakMap<Request, string>();

// The id that ties a log line to one request: the X-Request-Id it came with,
// or a new one when that is missing or could be anything else than an id.
export function requestId(request: Request): string {
  const given = request.headers['x-request-id'];
  if (typeof given === 'string' && ID.test(given)) return given;
  const id = made.get(request) ?? randomUUID();
  made.set(request, id);
  return id;
}

// The same id, as a controller's parameter.
export const RequestId = createParamDecorator((_data: unknown, context: ExecutionContext): string =>
  requestId(context.switchToHttp().getRequest<Request>()),
);
