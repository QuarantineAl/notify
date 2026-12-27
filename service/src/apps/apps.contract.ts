import { z } from 'zod';
import { PARAM_NAME, paramsSchemaSchema } from './params-schema.js';
import { LOCALE, localeTemplatesSchema } from './templates.js';

export const TYPE_NAME = /^[a-z0-9]+([._-][a-z0-9]+)*$/;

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

// PUT /v1/types: the app's whole list of types, sent on every deploy.
export const putTypesSchema = z
  .object({
    defaultLocale: z.string().regex(LOCALE),
    types: z.array(typeSchema).max(500),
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
