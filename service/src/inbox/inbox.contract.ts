import { z } from 'zod';
import { LOCALE } from '../apps/templates.js';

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
