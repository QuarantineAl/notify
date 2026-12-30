import { type SQL, sql } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';

// A row's place in a list, the newest first: its time in microseconds and its
// id. JavaScript's dates have only milliseconds, so two rows could seem to be
// at the same moment. The page sends the last one back to get what is older
// (`placeSchema` in admin.contract.ts).
export const placeOf = (at: PgColumn, id: PgColumn): SQL<string> =>
  sql<string>`(extract(epoch from ${at}) * 1000000)::bigint || '_' || ${id}`;

// For a query's where: what comes after `place` in the list. Null: everything.
export function isAfterPlace(at: PgColumn, id: PgColumn, place: string | null): SQL | undefined {
  if (place === null) return undefined;
  const [micros, last] = place.split('_');
  return sql`(${at}, ${id}) < (timestamptz 'epoch' + ${micros}::bigint * interval '1 microsecond', ${last}::uuid)`;
}

// The same order for rows of several tables, which each query gives in it
// already. Ids are compared as the database does.
export function byPlace(one: { place: string }, other: { place: string }): number {
  const [micros, id] = one.place.split('_') as [string, string];
  const [otherMicros, otherId] = other.place.split('_') as [string, string];
  if (micros !== otherMicros) return Number(BigInt(otherMicros) - BigInt(micros));
  return id < otherId ? 1 : -1;
}
