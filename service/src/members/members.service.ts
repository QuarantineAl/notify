import { Inject, Injectable } from '@nestjs/common';
import { and, eq, sql } from 'drizzle-orm';
import type { Admin } from '../auth/access.js';
import type { Membership } from '../auth/scope.js';
import type { Database } from '../db/database.js';
import { DATABASE } from '../db/db.module.js';
import { members } from '../db/schema.js';

// Which customers someone belongs to, and as what.
@Injectable()
export class MembersService {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  // For the guard, at every request: so taking someone off the list works at
  // their next one.
  async membershipsOf(userId: string): Promise<Membership[]> {
    return this.database.db
      .select({ customerId: members.customerId, role: members.role })
      .from(members)
      .where(eq(members.userId, userId));
  }

  // Keeps who they are for the others of their customers. Called whenever the
  // page is opened, and writes only when something changed, or once an hour.
  async visited({ id, email, isOwner }: Admin): Promise<void> {
    // Of our own people a customer sees no address.
    if (isOwner) return;
    const thisHour = sql`date_trunc('hour', now())`;
    await this.database.db
      .update(members)
      .set({ email, seenAt: thisHour })
      .where(
        and(
          eq(members.userId, id),
          sql`(${members.seenAt} is distinct from ${thisHour} or ${members.email} is distinct from ${email}::text)`,
        ),
      );
  }
}
