import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { requestId } from '../common/request-id.js';
import type { Config } from '../config.js';
import { CONFIG } from '../db/db.module.js';
import { ACCESS, type Access, type Admin, type AuthedRequest } from './access.js';
import { AdminTokens } from './admin-tokens.js';
import { AppTokens } from './app-tokens.js';
import { Publishers } from './publishers.js';
import { ADMIN_ROLE } from './roles.js';

const JSON_TYPE = /^application\/json\s*(;\s*charset="?[\w-]+"?\s*)?$/i;

// Checks every request against its route's @Allow (NEST-05). A check this
// process doesn't have (AuthModule) lets nobody in.
@Injectable()
export class AuthGuard implements CanActivate {
  private readonly logger = new Logger('AuthGuard');
  // Where the owner's page is served. Null without a public address.
  private readonly pageOrigin: string | null;

  constructor(
    private readonly reflector: Reflector,
    @Inject(CONFIG) config: Config,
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
        if (!login.allowed) {
          this.logRefusal(request, login.admin, 'admin-role-needed');
          throw new ForbiddenException({ code: 'admin-role-needed', message: `The role ${ADMIN_ROLE} is needed` });
        }
        if (!['GET', 'HEAD'].includes(request.method) && !this.isFromPage(request)) {
          // The expected one, so that a wrong NOTIFY_PUBLIC_URL is easy to spot.
          this.logRefusal(request, login.admin, `wrong-origin, expected JSON from ${this.pageOrigin}`);
          throw new ForbiddenException({ code: 'wrong-origin', message: 'Only the page itself may change something' });
        }
        request.admin = login.admin;
        return true;
      }
      default:
        return false;
    }
  }

  // Who was refused what (AUTHZ-09). An id, not personal data, and the path
  // without the query, which could hold anything.
  private logRefusal(request: AuthedRequest, admin: Admin, reason: string): void {
    this.logger.warn(
      `Refused ${admin.id}: ${request.method} ${request.path}: ${reason} (request ${requestId(request)})`,
    );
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
