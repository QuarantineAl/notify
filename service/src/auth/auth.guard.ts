import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { idSchema } from '../admin/admin.contract.js';
import type { Config } from '../config.js';
import { CONFIG } from '../db/db.module.js';
import { ACCESS, type Access, type AuthedRequest, NEEDS } from './access.js';
import { AdminTokens } from './admin-tokens.js';
import { AppTokens } from './app-tokens.js';
import { Publishers } from './publishers.js';
import { Refusals } from './refusals.js';
import { ADMIN_ROLE, MEMBER_ROLE } from './roles.js';
import type { CustomerId, Right, Scope } from './scope.js';

const JSON_TYPE = /^application\/json\s*(;\s*charset="?[\w-]+"?\s*)?$/i;

// Checks every request against its route's @Allow (NEST-05), and on the page
// against its @Needs, before any of our code runs. A check this process
// doesn't have (AuthModule) lets nobody in.
@Injectable()
export class AuthGuard implements CanActivate {
  // Where the page is served. Null without a public address.
  private readonly pageOrigin: string | null;

  constructor(
    private readonly reflector: Reflector,
    @Inject(CONFIG) config: Config,
    private readonly refusals: Refusals,
    @Optional() private readonly publishers?: Publishers,
    @Optional() private readonly appTokens?: AppTokens,
    @Optional() private readonly adminTokens?: AdminTokens,
  ) {
    this.pageOrigin = config.publicUrl && new URL(config.publicUrl).origin;
  }

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const access = this.reflector.getAllAndOverride<Access | undefined>(ACCESS, [
      context.getHandler(),
      context.getClass(),
    ]);
    const request = context.switchToHttp().getRequest<AuthedRequest>();
    switch (access) {
      case 'public':
        return true;
      case 'publisher': {
        const token = bearerToken(request);
        const app = token ? await this.publishers?.appFor(token) : null;
        if (!app) throw new UnauthorizedException({ code: 'unauthorized', message: 'A machine user token is needed' });
        request.publisherApp = app;
        return true;
      }
      case 'person': {
        const token = request.headers['x-notify-token'];
        const person = typeof token === 'string' && token ? await this.appTokens?.verify(token) : null;
        if (!person) throw new UnauthorizedException({ code: 'unauthorized', message: 'A notify token is needed' });
        request.person = person;
        return true;
      }
      case 'admin': {
        const token = bearerToken(request);
        const login = token ? await this.adminTokens?.verify(token) : null;
        if (!login) throw new UnauthorizedException({ code: 'unauthorized', message: 'A login is needed' });
        request.admin = login.admin;
        if (!login.scope) {
          this.refusals.log(request, 'role-needed');
          throw new ForbiddenException({
            code: 'role-needed',
            message: `The role ${ADMIN_ROLE} or ${MEMBER_ROLE} is needed`,
          });
        }
        if (!['GET', 'HEAD'].includes(request.method) && !this.isFromPage(request)) {
          // The expected one, so that a wrong NOTIFY_PUBLIC_URL is easy to spot.
          await this.refusals.record(request, `wrong-origin, expected JSON from ${this.pageOrigin}`);
          throw new ForbiddenException({ code: 'wrong-origin', message: 'Only the page itself may change something' });
        }
        request.scope = login.scope;
        return this.mayUse(login.scope, request, this.reflector.get(NEEDS, context.getHandler()));
      }
      default:
        return false;
    }
  }

  // Whether the scope covers what the route needs. Another customer is as
  // unknown as one that doesn't exist, whatever the route.
  private async mayUse(scope: Scope, request: AuthedRequest, needs: Right | undefined): Promise<boolean> {
    if (!needs) return false;
    const { id } = request.params as { id?: string };
    if (id === undefined) {
      if (needs !== 'see' && !scope.isOwner) throw await this.refusals.notAllowed(request);
      return true;
    }
    // As the schema writes it, in small letters. What is no id at all is in no
    // member's scope, and @CustomerOf refuses it to the owner.
    const customerId = idSchema.safeParse(id).data ?? id;
    if (!scope.allows(customerId, 'see')) throw await this.refusals.unknownCustomer(request);
    if (!scope.allows(customerId, needs)) throw await this.refusals.notAllowed(request);
    request.customerId = customerId as CustomerId;
    return true;
  }

  // The proxy's cookie goes along when another website sends a request, so a
  // valid login is not enough. A browser always names the website in Origin,
  // and a website can't send JSON to another one without asking first.
  private isFromPage(request: AuthedRequest): boolean {
    return request.headers.origin === this.pageOrigin && JSON_TYPE.test(request.headers['content-type'] ?? '');
  }
}

function bearerToken(request: AuthedRequest): string | null {
  const [scheme, token] = (request.headers.authorization ?? '').split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token : null;
}
