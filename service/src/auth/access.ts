import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';
import { idSchema } from '../admin/admin.contract.js';
import type { CustomerId, Right, Scope } from './scope.js';

// Who may call a route. A route with none is refused (deny by default,
// AUTHZ-01; NEST-05).
//   publisher: an app's machine user (Authorization: Bearer), internal only
//   person:    a person, through their app's ForwardAuth (X-Notify-Token)
//   admin:     someone who may open the page, through the login proxy
//              (Authorization: Bearer). The route's @Needs says the rest
//   public:    anyone (the health check)
export type Access = 'publisher' | 'person' | 'admin' | 'public';
export const ACCESS = 'notify:access';
export const Allow = (access: Access) => SetMetadata(ACCESS, access);

// What a route of the page needs, on the customer whose `:id` is in its
// address. Without an `:id`, `see` lets everyone in and the service narrows
// its answer to the Scope; anything more is for the owner. It is read from
// the method alone, and one without it is refused: none is forgotten.
export const NEEDS = 'notify:needs';
export const Needs = (right: Right) => SetMetadata(NEEDS, right);

export interface Person {
  app: string;
  // '' when the app has no tenants.
  tenant: string;
  sub: string;
  // Their confirmed address, when the app says it.
  email: string | null;
}

// Someone who is signed in to the page.
export interface Admin {
  // Zitadel's user id.
  id: string;
  // Their confirmed address, when the token says it.
  email: string | null;
  // notify's own people, also when they are on a customer's list too.
  isOwner: boolean;
}

export interface AuthedRequest extends Request {
  publisherApp?: string;
  person?: Person;
  admin?: Admin;
  scope?: Scope;
  customerId?: CustomerId;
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

// Who an /admin/api request comes from.
export const CurrentAdmin = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Admin =>
    context.switchToHttp().getRequest<AuthedRequest>().admin as Admin,
);

// What they may use, for a route that is about no single customer.
export const CurrentScope = createParamDecorator(
  (_data: unknown, context: ExecutionContext): Scope =>
    context.switchToHttp().getRequest<AuthedRequest>().scope as Scope,
);

// The customer in the address (`:id`), which the guard has checked. For the
// owner it can still be anything, so its form is checked here.
const checkedCustomer = createParamDecorator(
  (_data: unknown, context: ExecutionContext): CustomerId | undefined =>
    context.switchToHttp().getRequest<AuthedRequest>().customerId,
);
export const CustomerOf = () => checkedCustomer({ schema: idSchema });
