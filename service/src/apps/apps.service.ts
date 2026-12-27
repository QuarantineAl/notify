import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, notInArray, sql } from 'drizzle-orm';
import { importJWK, type JWK } from 'jose';
import { NotifyError, type ErrorDetail } from '../common/notify-error.js';
import { DATABASE } from '../db/db.module.js';
import type { Database } from '../db/database.js';
import { apps, eventTypes } from '../db/schema.js';
import type { PutKeys, PutTypes } from './apps.contract.js';
import { paramNames, sampleParams } from './params-schema.js';
import { checkTemplates } from './templates.js';

export type EventType = typeof eventTypes.$inferSelect;

// What an app registers: its types and texts, and its public keys.
@Injectable()
export class AppsService {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  // Replaces the app's types with the list it sent. A type left out is
  // removed; its old notifications show their type name instead of a text.
  async putTypes(app: string, body: PutTypes): Promise<{ types: number }> {
    const problems: ErrorDetail[] = [];
    body.types.forEach((type, i) => {
      const at = `types.${i}`;
      const params = paramNames(type.params);
      for (const name of type.pushParams) {
        if (!params.includes(name)) problems.push({ path: `${at}.pushParams`, message: `${name} is not a param` });
      }
      if (!(body.defaultLocale in type.templates)) {
        problems.push({ path: `${at}.templates`, message: `No texts in the default language ${body.defaultLocale}` });
      }
      for (const problem of checkTemplates(type.templates, params, type.pushParams, sampleParams(type.params))) {
        problems.push({ path: `${at}.templates.${problem.path}`, message: problem.message });
      }
    });
    if (problems.length) throw new NotifyError('invalid', 'invalid-templates', 'Some types are not valid', problems);

    await this.database.transaction(async ({ db }) => {
      await db
        .insert(apps)
        .values({ app, defaultLocale: body.defaultLocale })
        .onConflictDoUpdate({ target: apps.app, set: { defaultLocale: body.defaultLocale, updatedAt: sql`now()` } });
      const names = body.types.map((type) => type.type);
      await db
        .delete(eventTypes)
        .where(
          names.length ? and(eq(eventTypes.app, app), notInArray(eventTypes.type, names)) : eq(eventTypes.app, app),
        );
      if (!body.types.length) return;
      await db
        .insert(eventTypes)
        .values(
          body.types.map((type) => ({
            app,
            type: type.type,
            paramsSchema: type.params,
            templates: type.templates,
            channels: type.channels,
            pushParams: type.pushParams,
            once: type.once,
          })),
        )
        .onConflictDoUpdate({
          target: [eventTypes.app, eventTypes.type],
          set: {
            paramsSchema: sql`excluded.params_schema`,
            templates: sql`excluded.templates`,
            channels: sql`excluded.channels`,
            pushParams: sql`excluded.push_params`,
            once: sql`excluded.once`,
            updatedAt: sql`now()`,
          },
        });
    });
    return { types: body.types.length };
  }

  async putKeys(app: string, body: PutKeys): Promise<{ keys: number }> {
    const problems: ErrorDetail[] = [];
    for (const [i, key] of body.keys.entries()) {
      try {
        await importJWK(key as JWK, key.alg ?? defaultAlg(key as JWK));
      } catch {
        problems.push({ path: `keys.${i}`, message: 'Not a usable public key' });
      }
    }
    if (problems.length) throw new NotifyError('invalid', 'invalid-keys', 'Some keys are not valid', problems);
    await this.database.db
      .insert(apps)
      .values({ app, publicKeys: body.keys as JWK[] })
      .onConflictDoUpdate({ target: apps.app, set: { publicKeys: body.keys as JWK[], updatedAt: sql`now()` } });
    return { keys: body.keys.length };
  }

  async publicKeys(app: string): Promise<JWK[]> {
    const [row] = await this.database.db.select({ publicKeys: apps.publicKeys }).from(apps).where(eq(apps.app, app));
    return row?.publicKeys ?? [];
  }

  async eventType(app: string, type: string): Promise<EventType | undefined> {
    const [row] = await this.database.db
      .select()
      .from(eventTypes)
      .where(and(eq(eventTypes.app, app), eq(eventTypes.type, type)));
    return row;
  }

  // The types a page of notifications uses, and the app's default language.
  async textsFor(
    app: string,
    types: readonly string[],
  ): Promise<{ defaultLocale: string; types: Map<string, EventType> }> {
    const [appRow] = await this.database.db
      .select({ defaultLocale: apps.defaultLocale })
      .from(apps)
      .where(eq(apps.app, app));
    const rows = types.length
      ? await this.database.db
          .select()
          .from(eventTypes)
          .where(and(eq(eventTypes.app, app), inArray(eventTypes.type, [...new Set(types)])))
      : [];
    return { defaultLocale: appRow?.defaultLocale ?? 'en', types: new Map(rows.map((row) => [row.type, row])) };
  }
}

function defaultAlg(key: JWK): string {
  if (key.kty === 'OKP') return 'EdDSA';
  if (key.kty === 'RSA') return 'RS256';
  return key.crv === 'P-384' ? 'ES384' : 'ES256';
}
