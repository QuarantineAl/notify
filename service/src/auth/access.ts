import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';

// Who may call a route. A route with none is refused (deny by default,
// AUTHZ-01; NEST-05).
//   publisher: an app's machine user (Authorization: Bearer), internal only
//   person:    a person, through their app's ForwardAuth (X-Notify-Token)
//   admin:     the owner, through the login proxy (Authorization: Bearer)
//   public:    anyone (the health check)
export type Access = 'publisher' | 'person' | 'admin' | 'public';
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

export interface Admin {
  // Zitadel's user id.
  id: string;
  // Their confirmed address, when the token says it.
  email: string | null;
}

export interface AuthedRequest extends Request {
  publisherApp?: string;
  person?: Person;
  admin?: Admin;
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

// The owner an /admin/api request comes from.
export const CurrentAdmin = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Admin =>
    context.switchToHttp().getRequest<AuthedRequest>().admin as Admin,
);
