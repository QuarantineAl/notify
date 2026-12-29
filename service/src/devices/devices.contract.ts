import { z } from 'zod';
import { LOCALE } from '../apps/templates.js';

// The installation's id: the app makes a random one and keeps it.
export const deviceIdSchema = z.uuid();

// PUT /v1/me/devices/<id>.
export const putDeviceSchema = z
  .object({
    token: z.string().regex(/^Expo(nent)?PushToken\[[^[\]\s]{1,200}\]$/, 'An Expo push token'),
    platform: z.enum(['android', 'ios']),
    // The language of the texts on this phone.
    locale: z.string().regex(LOCALE).optional(),
  })
  .strict();

export type PutDevice = z.infer<typeof putDeviceSchema>;
