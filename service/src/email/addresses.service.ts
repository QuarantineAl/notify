import { Inject, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import type { Person } from '../auth/access.js';
import { DATABASE } from '../db/db.module.js';
import type { Database } from '../db/database.js';
import { emailAddresses } from '../db/schema.js';

@Injectable()
export class AddressesService {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  // Called when a person reads their list: their app's token says their
  // confirmed address. Writes only when something changed, or once a day.
  async remember({ app, tenant, sub, email }: Person, locale: string | undefined): Promise<void> {
    if (!email) return;
    await this.database.db
      .insert(emailAddresses)
      .values({
        app,
        tenant,
        recipient: sub,
        email,
        locale: locale ?? null,
        // Postgres says 1 for a sequence nobody has used yet.
        digestSeq: sql`(select case when is_called then last_value else 0 end from notification_seq)`,
      })
      .onConflictDoUpdate({
        target: [emailAddresses.app, emailAddresses.tenant, emailAddresses.recipient],
        set: {
          email: sql`excluded.email`,
          locale: sql`coalesce(excluded.locale, ${emailAddresses.locale})`,
          lastSeenAt: sql`now()`,
        },
        setWhere: sql`${emailAddresses.email} <> excluded.email
          or ${emailAddresses.locale} is distinct from coalesce(excluded.locale, ${emailAddresses.locale})
          or ${emailAddresses.lastSeenAt} < now() - interval '1 day'`,
      });
  }

  async of({
    app,
    tenant,
    sub,
  }: Pick<Person, 'app' | 'tenant' | 'sub'>): Promise<{ email: string; locale: string | null } | null> {
    const [row] = await this.database.db
      .select({ email: emailAddresses.email, locale: emailAddresses.locale })
      .from(emailAddresses)
      .where(and(eq(emailAddresses.app, app), eq(emailAddresses.tenant, tenant), eq(emailAddresses.recipient, sub)));
    return row ?? null;
  }
}
