import { z } from 'zod';
import { TYPE_NAME } from '../apps/apps.contract.js';

const switches = { email: z.boolean().optional(), push: z.boolean().optional() };

// PUT /v1/me/preferences: only what changes. The switches at the top are for
// everything; a type is on when both its own switch and the top one are.
export const putPreferencesSchema = z
  .object({
    ...switches,
    types: z.record(z.string().max(100).regex(TYPE_NAME), z.object(switches).strict()).optional(),
  })
  .strict();

export type PutPreferences = z.infer<typeof putPreferencesSchema>;

// Only the channels the app uses for a type. `email` and `push` at the top
// are null when the app has no type that uses them.
export interface PreferencesView {
  email: boolean | null;
  push: boolean | null;
  types: Record<string, { email?: boolean; push?: boolean }>;
}
