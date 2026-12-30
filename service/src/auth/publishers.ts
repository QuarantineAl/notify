import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { AppsService } from '../apps/apps.service.js';
import type { Config } from '../config.js';
import { CustomersService } from '../customers/customers.service.js';
import { CONFIG } from '../db/db.module.js';
import { hasRole } from './roles.js';

export const PUBLISH_ROLE = 'notify:publish';
const CACHE_MS = 60_000;
const CACHE_MAX = 1_000;
const TIMEOUT_MS = 5_000;

interface Introspection {
  active?: boolean;
  sub?: string;
  exp?: number;
  aud?: string | string[];
  [claim: string]: unknown;
}

// Which app a machine user's bearer token may publish as, or null. The token
// is checked with Zitadel (token introspection with notify's own client).
// Only that answer is kept, for a minute at most: whose app it is can change
// at any time, and keys or types in another customer's app would be a leak.
// So can whether its customer is being removed.
@Injectable()
export class Publishers {
  private readonly logger = new Logger('Publishers');
  private readonly cache = new Map<string, { publisherId: string; until: number }>();

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    private readonly apps: AppsService,
    private readonly customers: CustomersService,
  ) {}

  async appFor(token: string): Promise<string | null> {
    const publisherId = await this.publisherOf(token);
    if (!publisherId) return null;
    // Asked last, so that a slow answer from Zitadel can't make it old.
    const app = await this.apps.appOfPublisher(publisherId);
    if (!app) {
      // An id, not personal data: the owner needs it to add the app.
      this.logger.warn(
        `Machine user ${publisherId} has ${PUBLISH_ROLE}, but no app here is its. Add the app on the admin page`,
      );
      return null;
    }
    return (await this.customers.isOpen(app)) ? app : null;
  }

  // The machine user this token belongs to, if it may publish at all.
  private async publisherOf(token: string): Promise<string | null> {
    const key = createHash('sha256').update(token).digest('base64url');
    const cached = this.cache.get(key);
    if (cached && cached.until > Date.now()) return cached.publisherId;
    this.cache.delete(key);

    const claims = await this.introspect(token);
    const projectId = this.config.oidc?.projectId ?? '';
    if (!claims?.active || typeof claims.sub !== 'string' || !forProject(claims, projectId)) return null;
    const expires = typeof claims.exp === 'number' ? claims.exp * 1000 : Date.now() + CACHE_MS;
    if (this.cache.size >= CACHE_MAX) this.cache.delete(this.cache.keys().next().value as string);
    this.cache.set(key, { publisherId: claims.sub, until: Math.min(expires, Date.now() + CACHE_MS) });
    return claims.sub;
  }

  // Null when Zitadel can't be asked: the request is refused, never let in.
  private async introspect(token: string): Promise<Introspection | null> {
    const oidc = this.config.oidc;
    if (!oidc) return null;
    const basic = Buffer.from(`${encodeURIComponent(oidc.clientId)}:${encodeURIComponent(oidc.clientSecret)}`).toString(
      'base64',
    );
    try {
      const response = await fetch(`${oidc.issuer}/oauth/v2/introspect`, {
        method: 'POST',
        headers: { authorization: `Basic ${basic}`, 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (!response.ok) {
        this.logger.error(`Token introspection answered ${response.status}`);
        return null;
      }
      return (await response.json()) as Introspection;
    } catch (error) {
      this.logger.error(`Token introspection failed: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  }
}

// The token is meant for notify's project and has the publish role there.
function forProject(claims: Introspection, projectId: string): boolean {
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  return audience.includes(projectId) && hasRole(claims, projectId, PUBLISH_ROLE);
}
