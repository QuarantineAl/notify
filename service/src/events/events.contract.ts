import { z } from 'zod';
import { channelsSchema, TYPE_NAME } from '../apps/apps.contract.js';
import { APP_NAME } from '../config.js';
import { LOCALE } from '../apps/templates.js';

export const MAX_RECIPIENTS = 10_000;

const recipientSchema = z.union([
  z.object({ sub: z.string().min(1).max(255) }).strict(),
  // People without an account get email or SMS only (N-5).
  z
    .object({
      contact: z.object({ email: z.email().max(320).optional(), locale: z.string().regex(LOCALE).optional() }).strict(),
    })
    .strict(),
]);

// POST /v1/events (design, Contract).
export const postEventSchema = z
  .object({
    app: z.string().regex(APP_NAME),
    tenant: z.string().min(1).max(200).nullable().default(null),
    type: z.string().max(100).regex(TYPE_NAME),
    recipients: z.array(recipientSchema).min(1).max(MAX_RECIPIENTS),
    idempotencyKey: z.string().min(1).max(300),
    collapseKey: z.string().min(1).max(300).optional(),
    // A route on the app's own domain, never a full address: one leading /,
    // no backslash or control character (browsers drop tabs and newlines,
    // so "/\t/evil.example" would leave the site), and it must stay on the
    // app's origin when a browser reads it.
    href: z.string().max(2000).refine(isAppPath, 'A path on the app, starting with one /'),
    params: z.record(z.string(), z.unknown()).default({}),
    channels: channelsSchema.partial().optional(),
    traceparent: z.string().max(200).optional(),
  })
  .strict();

export type PostEvent = z.infer<typeof postEventSchema>;

function isAppPath(href: string): boolean {
  if (!href.startsWith('/') || href.startsWith('//')) return false;
  for (const char of href) {
    const code = char.charCodeAt(0);
    if (code < 0x20 || code === 0x7f || char === '\\') return false;
  }
  return new URL(href, 'https://app.invalid').origin === 'https://app.invalid';
}
