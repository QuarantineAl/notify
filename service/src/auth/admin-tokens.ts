import { Inject, Injectable, Logger } from '@nestjs/common';
import { createRemoteJWKSet, errors, type JWTPayload, jwtVerify } from 'jose';
import { errorText } from '../common/error-text.js';
import type { Config, OidcConfig } from '../config.js';
import { CustomersService } from '../customers/customers.service.js';
import { CONFIG } from '../db/db.module.js';
import { MembersService } from '../members/members.service.js';
import type { Admin } from './access.js';
import { ADMIN_ROLE, hasRole, MEMBER_ROLE } from './roles.js';
import { Scope } from './scope.js';

const TIMEOUT_MS = 5_000;

export interface Login {
  admin: Admin;
  // Null without any role for the page.
  scope: Scope | null;
}

// Who is signed in, from the ID token the login proxy passes on, and what
// they may use on the page. Checked on every request: other containers can reach
// this process without the proxy.
@Injectable()
export class AdminTokens {
  private readonly logger = new Logger('AdminTokens');
  private readonly oidc: OidcConfig;
  // Zitadel's public keys, kept for a while and fetched again when a new one
  // appears. The address is ours, never one from a token.
  private readonly keys: ReturnType<typeof createRemoteJWKSet>;

  constructor(
    @Inject(CONFIG) config: Config,
    private readonly members: MembersService,
    private readonly customers: CustomersService,
  ) {
    if (!config.oidc) throw new Error('The admin login needs the OIDC settings');
    this.oidc = config.oidc;
    this.keys = createRemoteJWKSet(new URL(`${this.oidc.issuer}/oauth/v2/keys`), { timeoutDuration: TIMEOUT_MS });
  }

  // Null for a token that isn't a valid login here, whatever is wrong with it.
  async verify(token: string): Promise<Login | null> {
    const claims = await this.claimsOf(token);
    if (!claims) return null;
    const { projectId } = this.oidc;
    const isOwner = hasRole(claims, projectId, ADMIN_ROLE);
    const email = claims.email_verified === true && typeof claims.email === 'string' ? claims.email : null;
    const admin = { id: claims.sub, email, isOwner };
    // The owner first: they stay it when they are on a customer's list too.
    if (isOwner) return { admin, scope: Scope.everything };
    if (!hasRole(claims, projectId, MEMBER_ROLE)) return { admin, scope: null };
    const memberships = await this.members.membershipsOf(admin.id);
    const removing = await this.customers.removingAmong(memberships.map(({ customerId }) => customerId));
    return { admin, scope: Scope.of(memberships.filter(({ customerId }) => !removing.has(customerId))) };
  }

  private async claimsOf(token: string): Promise<(JWTPayload & { sub: string }) | null> {
    const { issuer, clientId } = this.oidc;
    try {
      const { payload } = await jwtVerify(token, this.keys, {
        algorithms: ['RS256'],
        issuer,
        audience: clientId,
        requiredClaims: ['sub', 'exp', 'iat'],
        clockTolerance: '30s',
      });
      const { sub } = payload;
      if (typeof sub !== 'string' || sub === '') return null;
      // The audience lists every client of the project; azp is the one that
      // asked for the token.
      if (payload.azp !== undefined && payload.azp !== clientId) return null;
      return { ...payload, sub };
    } catch (error) {
      if (!isTokenProblem(error)) {
        this.logger.error(`Zitadel's keys could not be used: ${errorText(error)}${causeText(error)}`);
      }
      return null;
    }
  }
}

// Or else the keys couldn't be fetched or read, and nobody can get in: the
// owner has to hear of that. jose uses its general error for a bad answer.
function isTokenProblem(error: unknown): boolean {
  return (
    error instanceof errors.JOSEError &&
    !(error instanceof errors.JWKSTimeout || error instanceof errors.JWKSInvalid) &&
    error.code !== errors.JOSEError.code
  );
}

// fetch only says "fetch failed"; the reason, like ECONNREFUSED, is in the cause.
function causeText(error: unknown): string {
  const cause = error instanceof Error ? error.cause : undefined;
  if (cause === undefined) return '';
  const code = cause instanceof Error && 'code' in cause && typeof cause.code === 'string' ? cause.code : null;
  return ` (${code ?? errorText(cause)})`;
}
