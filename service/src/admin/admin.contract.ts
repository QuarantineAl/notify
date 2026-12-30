import { z } from 'zod';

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
