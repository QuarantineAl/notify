import { z } from 'zod';
import { LOCALE } from '../apps/templates.js';
import { isAppPath } from '../common/app-path.js';

export const listQuerySchema = z
  .object({
    // The `nextCursor` of the page before.
    cursor: z
      .string()
      .regex(/^[1-9][0-9]{0,17}$/)
      .transform(Number)
      .optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    locale: z.string().regex(LOCALE).optional(),
  })
  .strict();

export type ListQuery = z.infer<typeof listQuerySchema>;

export const markReadSchema = z.union([
  z.object({ ids: z.array(z.uuid()).min(1).max(100) }).strict(),
  z.object({ all: z.literal(true) }).strict(),
]);

export type MarkRead = z.infer<typeof markReadSchema>;

export const recipientParamSchema = z.string().min(1).max(255);

// POST /v1/notifications/delete: which of the app's notifications go, for
// everyone who has them. It must say a place, a link or a collapse key, so
// that no mistake deletes everything.
export const deleteNotificationsSchema = z
  .object({
    // Links starting with this. End it with a / or /groups/1 also means
    // /groups/12.
    hrefPrefix: z.string().min(2).max(2000).refine(isAppPath, 'A path on the app, starting with one /').optional(),
    collapseKey: z.string().min(1).max(300).optional(),
    // Only those with these params, e.g. the name of who did it.
    params: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
  })
  .strict()
  .refine((body) => body.hrefPrefix ?? body.collapseKey, 'Needs hrefPrefix or collapseKey');

export type DeleteNotifications = z.infer<typeof deleteNotificationsSchema>;

export interface NotificationView {
  id: string;
  type: string;
  title: string;
  body: string | null;
  href: string;
  read: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface NotificationPage {
  items: NotificationView[];
  nextCursor: string | null;
}
