import { z } from 'zod';
import { TYPE_NAME } from '../admin/admin.contract.js';
import { isAppPath } from '../common/app-path.js';
import { PARAM_NAME, paramsSchemaSchema } from './params-schema.js';
import { LOCALE, localeTemplatesSchema } from './templates.js';

export { TYPE_NAME };

export const channelsSchema = z
  .object({
    inApp: z.boolean(),
    email: z.union([z.literal(false), z.enum(['immediate', 'digest'])]),
    push: z.boolean(),
  })
  .strict();

const typeSchema = z
  .object({
    type: z.string().max(100).regex(TYPE_NAME),
    params: paramsSchemaSchema,
    pushParams: z.array(z.string().regex(PARAM_NAME)).max(30).default([]),
    once: z.boolean().default(false),
    channels: channelsSchema.default({ inApp: true, email: false, push: false }),
    templates: z
      .record(z.string().regex(LOCALE), localeTemplatesSchema)
      .refine((templates) => Object.keys(templates).length >= 1, 'At least one language')
      .refine((templates) => Object.keys(templates).length <= 50, 'At most 50 languages'),
  })
  .strict();

const line = (max: number) => z.string().trim().min(1).max(max);

// The fixed words of an app's digest, and of the page its unsubscribe link
// opens. Plain text, no params.
const digestTextsSchema = z
  .object({
    subject: line(200),
    intro: line(500),
    // The button to the app's own list.
    open: line(60),
    // Why the person gets it.
    reason: line(500),
    unsubscribe: line(100),
    unsubscribed: line(500),
  })
  .strict();

// What an app's emails need: its name, its address and its words.
const appEmailSchema = z
  .object({
    name: line(60).refine((name) => !/[\p{Cc}<>"]/u.test(name), 'No quotes, brackets or control characters'),
    // Links in emails are this plus a notification's href.
    url: z
      .url({ protocol: /^https$/ })
      .refine((url) => URL.canParse(url) && new URL(url).origin === url, 'Only https:// and the host'),
    inboxPath: z.string().max(200).refine(isAppPath, 'A path on the app, starting with one /'),
    templates: z
      .record(z.string().regex(LOCALE), digestTextsSchema)
      .refine((templates) => Object.keys(templates).length <= 50, 'At most 50 languages'),
  })
  .strict();

export type AppEmail = z.infer<typeof appEmailSchema>;

// PUT /v1/types: the app's whole list of types, sent on every deploy.
export const putTypesSchema = z
  .object({
    defaultLocale: z.string().regex(LOCALE),
    types: z.array(typeSchema).max(500),
    email: appEmailSchema.optional(),
  })
  .strict()
  .refine((body) => new Set(body.types.map((t) => t.type)).size === body.types.length, {
    message: 'Each type once',
    path: ['types'],
  });

export type PutTypes = z.infer<typeof putTypesSchema>;

// Private parts of a key. A key that has any of them is refused: notify
// only ever holds public keys.
const PRIVATE_MEMBERS = ['d', 'p', 'q', 'dp', 'dq', 'qi', 'k', 'oth'];

const publicJwkSchema = z
  .looseObject({
    kty: z.enum(['EC', 'OKP', 'RSA']),
    kid: z.string().min(1).max(200),
    alg: z.enum(['ES256', 'ES384', 'EdDSA', 'Ed25519', 'RS256', 'PS256']).optional(),
    use: z.literal('sig').optional(),
  })
  .refine((key) => PRIVATE_MEMBERS.every((member) => !(member in key)), 'Only public keys');

// PUT /v1/keys: the public keys the app's ForwardAuth tokens are signed
// with. Rotating: add the new key, sign with it, drop the old one later.
export const putKeysSchema = z
  .object({ keys: z.array(publicJwkSchema).min(1).max(5) })
  .strict()
  .refine((body) => new Set(body.keys.map((key) => key.kid)).size === body.keys.length, {
    message: 'Each kid once',
    path: ['keys'],
  });

export type PutKeys = z.infer<typeof putKeysSchema>;
