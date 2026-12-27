import { type CanActivate, type ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ACCESS, type Access, type AuthedRequest } from './access.js';
import { AppTokens } from './app-tokens.js';
import { Publishers } from './publishers.js';

// Checks every request against its route's @Allow (NEST-05).
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly publishers: Publishers,
    private readonly appTokens: AppTokens,
  ) {}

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
        const [scheme, token] = (request.headers.authorization ?? '').split(' ');
        const app = scheme?.toLowerCase() === 'bearer' && token ? await this.publishers.appFor(token) : null;
        if (!app) throw new UnauthorizedException({ code: 'unauthorized', message: 'A machine user token is needed' });
        request.publisherApp = app;
        return true;
      }
      case 'person': {
        const token = request.headers['x-notify-token'];
        const person = typeof token === 'string' && token ? await this.appTokens.verify(token) : null;
        if (!person) throw new UnauthorizedException({ code: 'unauthorized', message: 'A notify token is needed' });
        request.person = person;
        return true;
      }
      default:
        return false;
    }
  }
}
