import { z } from 'zod';

// The page takes its types from this file too, and can't compile the
// service's code: import nothing of ours here (admin.contract.spec.ts).

// GET /admin/api/me: who is signed in.
export interface MeView {
  email: string | null;
}

// GET /admin/api/history: what admins did, newest first, 20 at a time.
export const historyQuerySchema = z
  .object({
    // The `next` of the page before.
    before: z
      .string()
      .regex(/^[1-9][0-9]{0,17}$/)
      .transform(Number)
      .optional(),
  })
  .strict();

export type HistoryQuery = z.infer<typeof historyQuerySchema>;

export interface HistoryEntry {
  // In UTC.
  at: string;
  email: string | null;
  action: string;
  object: string;
  // Names of the changed fields.
  fields: string[];
}

export interface HistoryPage {
  entries: HistoryEntry[];
  // Null when there is nothing older.
  next: number | null;
}

// GET /admin/api/settings: what is saved here. Never a secret, not even how
// long it is.
export interface SettingsView {
  email: { saved: { host: string; port: number; user: string; from: string; changedAt: string } | null };
  push: { saved: { changedAt: string } | null };
}

// PUT /admin/api/settings/email. Without a password (or an empty one) the
// saved one stays.
export const putEmailSchema = z
  .object({
    host: z.union([z.hostname().max(253), z.ipv6()], 'A host name or an IP address is needed'),
    port: z.literal([465, 587, 2525]),
    // Not blank, no control characters, and no half ones (Cs): the database
    // would change those, and the password is bound to the user.
    user: z
      .string()
      .max(320)
      .regex(/^(?=.*\S)[^\p{Cc}\p{Cs}]+$/u, 'A user name is needed'),
    from: z.email().max(320),
    password: z.string().max(1024).optional(),
  })
  .strict();

export type PutEmail = z.infer<typeof putEmailSchema>;

// PUT /admin/api/settings/push.
export const putPushSchema = z
  .object({
    accessToken: z
      .string()
      .trim()
      .min(1)
      .max(500)
      // It is sent in a header, which takes no others.
      .regex(/^[!-~]*$/, 'Only letters, digits and signs, without spaces'),
  })
  .strict();

export type PutPush = z.infer<typeof putPushSchema>;

// POST /admin/api/tests: send me an email, or check the Expo token. The
// worker does it; its answer is at GET /admin/api/tests/<id> for an hour.
export const postTestSchema = z.object({ channel: z.enum(['email', 'push']) }).strict();

export type PostTest = z.infer<typeof postTestSchema>;

export interface TestAsked {
  id: string;
}

export const testIdSchema = z.uuid();

// `code`: null when it worked, otherwise one of the failure codes.
export type TestView = { state: 'waiting' } | { state: 'done'; code: string | null };

// GET /admin/api/channels: whether each channel works.
export type Channel = 'bell' | 'push' | 'email';
export type ChannelState = 'off' | 'untested' | 'working' | 'failing' | 'unreadable';

export interface ChannelView {
  channel: Channel;
  state: ChannelState;
  // Where its settings come from. Null for the bell, which has none.
  source: 'page' | 'variables' | null;
  // Whether it goes on with the variables when what is saved is removed.
  hasVariables: boolean;
  // The variable without which it can't be switched on.
  missing: string | null;
  // Only while it fails: the newest code, and since when.
  failure: { code: string; since: string } | null;
  lastSuccessAt: string | null;
}

export interface ChannelsView {
  // Null when no worker ever ran.
  workerSeenAt: string | null;
  channels: ChannelView[];
}
