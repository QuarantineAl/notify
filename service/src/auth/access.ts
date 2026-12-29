import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';

// Who may call a route. A route with none is refused (deny by default,
// AUTHZ-01; NEST-05).
//   publisher: an app's machine user (Authorization: Bearer), internal only
//   person:    a person, through their app's ForwardAuth (X-Notify-Token)
//   public:    anyone (the health check)
export type Access = 'publisher' | 'person' | 'public';
export const ACCESS = 'notify:access';
export const Allow = (access: Access) => SetMetadata(ACCESS, access);

export interface Person {
  app: string;
  // '' when the app has no tenants.
  tenant: string;
  sub: string;
  // Their confirmed address, when the app says it.
  email: string | null;
}

export interface AuthedRequest extends Request {
  publisherApp?: string;
  person?: Person;
}

// The app the calling machine user publishes as.
export const PublisherApp = createParamDecorator(
  (_data: unknown, context: ExecutionContext): string =>
    context.switchToHttp().getRequest<AuthedRequest>().publisherApp as string,
);

// The person a /v1/me request is for.
export const CurrentPerson = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Person =>
    context.switchToHttp().getRequest<AuthedRequest>().person as Person,
);
