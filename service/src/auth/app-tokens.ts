import { Injectable } from '@nestjs/common';
import { createLocalJWKSet, decodeJwt, jwtVerify } from 'jose';
import { z } from 'zod';
import { AppsService } from '../apps/apps.service.js';
import { CustomersService } from '../customers/customers.service.js';
import type { Person } from './access.js';

// An address that isn't one is left out: the bell doesn't need it.
const EMAIL = z.email().max(320);
const ALGORITHMS = ['ES256', 'ES384', 'EdDSA', 'Ed25519', 'RS256', 'PS256'];

// Who is asking, from the X-Notify-Token the app's ForwardAuth answer put
// on the request: a 60-second JWT {sub, app, tenant, email} signed by a key the
// app registered with PUT /v1/keys. Any of the app's current keys is
// accepted, so a key can be rotated without downtime.
@Injectable()
export class AppTokens {
  constructor(
    private readonly apps: AppsService,
    private readonly customers: CustomersService,
  ) {}

  async verify(token: string): Promise<Person | null> {
    let app: unknown;
    try {
      // Read before the signature is checked, only to find the keys; the
      // claim is checked again below, after it is verified.
      app = decodeJwt(token).app;
    } catch {
      return null;
    }
    if (typeof app !== 'string' || app === '') return null;
    const keys = await this.apps.publicKeys(app);
    if (!keys.length || !(await this.customers.isOpen(app))) return null;
    try {
      const { payload } = await jwtVerify(token, createLocalJWKSet({ keys }), {
        algorithms: ALGORITHMS,
        requiredClaims: ['sub', 'exp', 'iat'],
        // Tokens live 60 seconds; a little more for clocks that differ.
        maxTokenAge: '90s',
        clockTolerance: '30s',
      });
      const tenant = payload.tenant ?? null;
      if (payload.app !== app || typeof payload.sub !== 'string' || payload.sub === '') return null;
      if (tenant !== null && (typeof tenant !== 'string' || tenant === '')) return null;
      const email = EMAIL.safeParse(payload.email);
      return { app, tenant: tenant ?? '', sub: payload.sub, email: email.success ? email.data : null };
    } catch {
      return null;
    }
  }
}
