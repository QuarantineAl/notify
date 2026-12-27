import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import type { Config } from '../config.js';
import { CONFIG } from '../db/db.module.js';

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
// is checked with Zitadel (token introspection with notify's own client), so
// a revoked token stops working within a minute.
@Injectable()
export class Publishers {
  private readonly logger = new Logger('Publishers');
  private readonly cache = new Map<string, { app: string; until: number }>();

  constructor(@Inject(CONFIG) private readonly config: Config) {}

  async appFor(token: string): Promise<string | null> {
    const key = createHash('sha256').update(token).digest('base64url');
    const cached = this.cache.get(key);
    if (cached && cached.until > Date.now()) return cached.app;
    this.cache.delete(key);

    const claims = await this.introspect(token);
    const projectId = this.config.oidc?.projectId ?? '';
    if (!claims?.active || typeof claims.sub !== 'string' || !forProject(claims, projectId)) return null;
    const app = this.config.publishers.get(claims.sub);
    if (!app) {
      // An id, not personal data: the owner needs it for NOTIFY_PUBLISHERS.
      this.logger.warn(`Machine user ${claims.sub} has ${PUBLISH_ROLE} but is not in NOTIFY_PUBLISHERS`);
      return null;
    }
    const expires = typeof claims.exp === 'number' ? claims.exp * 1000 : Date.now() + CACHE_MS;
    if (this.cache.size >= CACHE_MAX) this.cache.delete(this.cache.keys().next().value as string);
    this.cache.set(key, { app, until: Math.min(expires, Date.now() + CACHE_MS) });
    return app;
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
// Zitadel names the project in the role claim when the token was asked with
// urn:zitadel:iam:org:projects:roles; the claim without an id holds the
// roles of the project the token is meant for.
function forProject(claims: Introspection, projectId: string): boolean {
  const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audience.includes(projectId)) return false;
  return [`urn:zitadel:iam:org:project:${projectId}:roles`, 'urn:zitadel:iam:org:project:roles'].some((claim) => {
    const roles = claims[claim];
    return typeof roles === 'object' && roles !== null && PUBLISH_ROLE in roles;
  });
}
