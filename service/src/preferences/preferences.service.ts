import { Inject, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import { AppsService } from '../apps/apps.service.js';
import type { Person } from '../auth/access.js';
import { NotifyError } from '../common/notify-error.js';
import { DATABASE } from '../db/db.module.js';
import type { Database } from '../db/database.js';
import { preferences } from '../db/schema.js';
import type { PreferencesView, PutPreferences } from './preferences.contract.js';
import type { PreferenceChannel } from './turned-off.js';

const CHANNELS: PreferenceChannel[] = ['email', 'push'];
export type Someone = Pick<Person, 'app' | 'tenant' | 'sub'>;

// What a person turned off. It can only make an app say less, never more
// (design, Contract).
@Injectable()
export class PreferencesService {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    private readonly apps: AppsService,
  ) {}

  async get(person: Someone): Promise<PreferencesView> {
    const types = await this.apps.channels(person.app);
    const saved = await this.database.db
      .select({ type: preferences.type, channel: preferences.channel, enabled: preferences.enabled })
      .from(preferences)
      .where(
        and(
          eq(preferences.app, person.app),
          eq(preferences.tenant, person.tenant),
          eq(preferences.recipient, person.sub),
        ),
      );
    const on = (type: string, channel: PreferenceChannel) =>
      saved.find((row) => row.type === type && row.channel === channel)?.enabled ?? true;
    const used = (channel: PreferenceChannel) => types.some(({ channels }) => channels[channel]);
    return {
      email: used('email') ? on('', 'email') : null,
      push: used('push') ? on('', 'push') : null,
      types: Object.fromEntries(
        types.flatMap(({ type, channels }) => {
          const own = CHANNELS.filter((channel) => channels[channel]).map((channel) => [channel, on(type, channel)]);
          return own.length ? [[type, Object.fromEntries(own)]] : [];
        }),
      ),
    };
  }

  async change(person: Someone, { types = {}, ...all }: PutPreferences): Promise<PreferencesView> {
    const known = new Set((await this.apps.channels(person.app)).map(({ type }) => type));
    const unknown = Object.keys(types).find((type) => !known.has(type));
    if (unknown) throw new NotifyError('invalid', 'unknown-type', `No type ${unknown}`);
    const rows = Object.entries({ '': all, ...types }).flatMap(([type, switches]) =>
      CHANNELS.flatMap((channel) => {
        const enabled = switches[channel];
        return enabled === undefined
          ? []
          : [{ app: person.app, tenant: person.tenant, recipient: person.sub, type, channel, enabled }];
      }),
    );
    if (rows.length) {
      await this.database.db
        .insert(preferences)
        .values(rows)
        .onConflictDoUpdate({
          target: [preferences.app, preferences.tenant, preferences.recipient, preferences.type, preferences.channel],
          set: { enabled: sql`excluded.enabled`, updatedAt: sql`now()` },
        });
    }
    return this.get(person);
  }
}
