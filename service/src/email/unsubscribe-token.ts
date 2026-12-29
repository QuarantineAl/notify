import { createHmac, timingSafeEqual } from 'node:crypto';

export interface TokenPerson {
  app: string;
  tenant: string;
  sub: string;
}

// The secret signs only this, so a signature can't be used for anything else.
const PURPOSE = 'unsubscribe-email:';
const sign = (payload: string, secret: string) =>
  createHmac('sha256', secret)
    .update(PURPOSE + payload)
    .digest();

// In an email's unsubscribe link: who it is for, signed. It never expires,
// as an old email's link must still work, and it only turns emails off.
export function unsubscribeToken({ app, tenant, sub }: TokenPerson, secret: string): string {
  const payload = Buffer.from(JSON.stringify([app, tenant, sub])).toString('base64url');
  return `${payload}.${sign(payload, secret).toString('base64url')}`;
}

export function readUnsubscribeToken(token: string, secret: string): TokenPerson | null {
  const [payload, signature, more] = token.split('.');
  if (!payload || !signature || more !== undefined) return null;
  const given = Buffer.from(signature, 'base64url');
  const right = sign(payload, secret);
  if (given.length !== right.length || !timingSafeEqual(given, right)) return null;
  const [app, tenant, sub] = JSON.parse(Buffer.from(payload, 'base64url').toString()) as [string, string, string];
  return { app, tenant, sub };
}
