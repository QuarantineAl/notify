import { Inject, Injectable } from '@nestjs/common';
import { and, eq, exists, inArray, notInArray, sql } from 'drizzle-orm';
import { importJWK, type JWK } from 'jose';
import type { CustomerId, Scope } from '../auth/scope.js';
import { NotifyError, type ErrorDetail } from '../common/notify-error.js';
import { DATABASE } from '../db/db.module.js';
import type { Database, Db } from '../db/database.js';
import { apps, eventTypes, retiredApps, type TypeChannels } from '../db/schema.js';
import type { AppEmail, PutKeys, PutTypes } from './apps.contract.js';
import { paramNames, sampleParams } from './params-schema.js';
import { checkTemplates } from './templates.js';

export type EventType = typeof eventTypes.$inferSelect;

// The apps: whose they are and who publishes for them, and what each registers
// itself: its types and texts, and its public keys.
@Injectable()
export class AppsService {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  // Takes the caller's `db`, so that the history is written with it. A taken
  // name or machine user is the database's unique violation.
  async add(db: Db, customerId: CustomerId, { app, publisherId }: { app: string; publisherId: string }): Promise<void> {
    await db.insert(apps).values({ app, customerId, publisherId });
    // Asked after the insert: that one waits for a removal that is just ending.
    if (await db.$count(retiredApps, eq(retiredApps.app, app))) {
      const message = 'An app that was removed had this name, so it can not be used again';
      throw new NotifyError('invalid', 'app-taken', message, [{ path: 'app', message }]);
    }
  }

  // False when it was this machine user already.
  async changePublisher(db: Db, customerId: CustomerId, app: string, publisherId: string): Promise<boolean> {
    const [row] = await db
      .select({ publisherId: apps.publisherId })
      .from(apps)
      .where(and(eq(apps.app, app), eq(apps.customerId, customerId)))
      .for('update');
    if (!row) throw noSuchApp();
    if (row.publisherId === publisherId) return false;
    await db
      .update(apps)
      .set({ publisherId, updatedAt: sql`now()` })
      .where(eq(apps.app, app));
    return true;
  }

  // The app this machine user publishes for, or null when there is none.
  async appOfPublisher(publisherId: string): Promise<string | null> {
    const [row] = await this.database.db.select({ app: apps.app }).from(apps).where(eq(apps.publisherId, publisherId));
    return row?.app ?? null;
  }

  // Whose app it is. CustomersService says the rest about that customer. Not
  // for the page, as it takes any app: requireOf is.
  async customerIdOf(app: string, db: Db = this.database.db): Promise<string> {
    const customerId = await this.findCustomerIdOf(app, db);
    if (!customerId) throw noSuchApp();
    return customerId;
  }

  // Null for an app that doesn't exist, or no longer.
  async findCustomerIdOf(app: string, db: Db = this.database.db): Promise<string | null> {
    const [row] = await db.select({ customerId: apps.customerId }).from(apps).where(eq(apps.app, app));
    return row?.customerId ?? null;
  }

  // Refuses an app of another customer like one that doesn't exist.
  async requireOf(customerId: CustomerId, app: string, db: Db): Promise<void> {
    if ((await this.customerIdOf(app, db)) !== customerId) throw noSuchApp();
  }

  // By name. `registered`: it has sent its types. `publisherId`: null for a
  // customer's people, who can do nothing with it.
  async list(
    scope: Scope,
  ): Promise<{ app: string; customerId: string; publisherId: string | null; registered: boolean }[]> {
    const { db } = this.database;
    const types = db.select({ type: eventTypes.type }).from(eventTypes).where(eq(eventTypes.app, apps.app));
    const rows = await db
      .select({
        app: apps.app,
        customerId: apps.customerId,
        publisherId: apps.publisherId,
        registered: sql<boolean>`${exists(types)}`,
      })
      .from(apps)
      .where(scope.within(apps.customerId))
      .orderBy(apps.app);
    return rows.map((row) => ({ ...row, publisherId: scope.isOwner ? row.publisherId : null }));
  }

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
    if (body.email && !(body.defaultLocale in body.email.templates)) {
      problems.push({
        path: 'email.templates',
        message: `No texts in the default language ${body.defaultLocale}`,
      });
    }
    if (problems.length) throw new NotifyError('invalid', 'invalid-templates', 'Some types are not valid', problems);
    // Refused rather than dropped, so no mail is silently lost.
    if (body.types.some((type) => type.channels.email === 'immediate')) {
      throw new NotifyError('invalid', 'immediate-not-supported', 'Emails go in a digest only (not yet at once)');
    }
    if (body.types.some((type) => type.channels.email && !type.channels.inApp)) {
      throw new NotifyError('invalid', 'digest-needs-in-app', 'A digest says what is unread in the bell');
    }
    if (!body.email && body.types.some((type) => type.channels.email)) {
      throw new NotifyError('invalid', 'email-not-set-up', 'Types with email need the body’s `email` part');
    }

    await this.database.transaction(async ({ db }) => {
      const updated = await db
        .update(apps)
        .set({ defaultLocale: body.defaultLocale, email: body.email ?? null, updatedAt: sql`now()` })
        .where(eq(apps.app, app))
        .returning({ app: apps.app });
      if (!updated.length) throw noSuchApp();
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
    const updated = await this.database.db
      .update(apps)
      .set({ publicKeys: body.keys as JWK[], updatedAt: sql`now()` })
      .where(eq(apps.app, app))
      .returning({ app: apps.app });
    if (!updated.length) throw noSuchApp();
    return { keys: body.keys.length };
  }

  async publicKeys(app: string): Promise<JWK[]> {
    const [row] = await this.database.db.select({ publicKeys: apps.publicKeys }).from(apps).where(eq(apps.app, app));
    return row?.publicKeys ?? [];
  }

  async email(app: string): Promise<AppEmail | null> {
    const [row] = await this.database.db.select({ email: apps.email }).from(apps).where(eq(apps.app, app));
    return row?.email ?? null;
  }

  // Every type of the app, with the channels it allows.
  async channels(app: string): Promise<{ type: string; channels: TypeChannels }[]> {
    return this.database.db
      .select({ type: eventTypes.type, channels: eventTypes.channels })
      .from(eventTypes)
      .where(eq(eventTypes.app, app))
      .orderBy(eventTypes.type);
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

// Also for an app of others, so that nobody can tell them apart.
export function noSuchApp(): NotifyError {
  return new NotifyError('not-found', 'not-found', 'There is no such app');
}

function defaultAlg(key: JWK): string {
  if (key.kty === 'OKP') return 'EdDSA';
  if (key.kty === 'RSA') return 'RS256';
  return key.crv === 'P-384' ? 'ES384' : 'ES256';
}
