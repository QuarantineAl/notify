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

// Where a page of someone's lines ended, signed for the search it came from.
// Further pages of a search are not in the history, so without this any
// position would open anybody's lines unseen.
export class SignedPlaces {
  private readonly key: Buffer;

  // Only today's key: after a change the next page counts as a new search.
  constructor(settingsKey: string) {
    this.key = keyFor(settingsKey, 'notify lookup positions');
  }

  sign(place: string, search: Search): string {
    return `${place}.${this.signature(place, search).toString('base64url')}`;
  }

  // `fits`: whether it was signed for this search.
  read(signed: string, search: Search): { place: string; fits: boolean } {
    const [place, signature] = signed.split('.') as [string, string];
    const given = Buffer.from(signature, 'base64url');
    const right = this.signature(place, search);
    return { place, fits: given.length === right.length && timingSafeEqual(given, right) };
  }

  // As a JSON list, so that no two searches look alike.
  private signature(place: string, { adminId, app, sub, tenant }: Search): Buffer {
    return createHmac('sha256', this.key)
      .update(JSON.stringify([place, adminId, app, sub, tenant ?? null]))
      .digest();
  }
}
