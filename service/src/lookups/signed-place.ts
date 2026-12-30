import { createHmac, timingSafeEqual } from 'node:crypto';
import { keyFor } from '../accounts/secret-box.js';

// The search a position belongs to.
export interface Search {
  adminId: string;
  app: string;
  // The id of who was found, not what was typed.
  sub: string;
  tenant: string | undefined;
}

// Long enough to go through someone's lines.
const HOUR_MS = 3_600_000;

// Where a page of someone's lines ended, signed for the search it came from.
// Further pages of a search are not in the history, so without this any
// position would open anybody's lines unseen. It names when the search began,
// and is good for an hour from then: whoever looks again later is written down
// again.
export class SignedPlaces {
  private readonly key: Buffer;

  // Only today's key: after a change the next page counts as a new search.
  constructor(settingsKey: string) {
    this.key = keyFor(settingsKey, 'notify lookup positions');
  }

  // `since`: when the search began.
  sign(place: string, search: Search, since: number): string {
    return `${place}.${since}.${this.signature(place, search, since).toString('base64url')}`;
  }

  // `since`: when its search began, or null when it doesn't belong to this one.
  read(signed: string, search: Search): { place: string; since: number | null } {
    const [place, began, signature] = signed.split('.') as [string, string, string];
    const since = Number(began);
    const given = Buffer.from(signature, 'base64url');
    const right = this.signature(place, search, since);
    const fits = given.length === right.length && timingSafeEqual(given, right) && Date.now() - since <= HOUR_MS;
    return { place, since: fits ? since : null };
  }

  // As a JSON list, so that no two searches look alike.
  private signature(place: string, { adminId, app, sub, tenant }: Search, since: number): Buffer {
    return createHmac('sha256', this.key)
      .update(JSON.stringify([place, since, adminId, app, sub, tenant ?? null]))
      .digest();
  }
}
