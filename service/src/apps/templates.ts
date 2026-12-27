import { z } from 'zod';

// Texts of an event type, per language and channel. A template is plain text
// with {{param}} placeholders and nothing else: no logic, no HTML. The text
// is rendered when it is read, in the language asked for.

export const LOCALE = /^[a-z]{2,3}(-[A-Z]{2})?$/;

const line = (max: number) => z.string().trim().min(1).max(max);

export const localeTemplatesSchema = z
  .object({
    inApp: z.object({ title: line(200), body: line(1000).optional() }).strict(),
    push: z
      .object({ title: line(200), body: line(500).optional() })
      .strict()
      .optional(),
    email: z
      .object({ subject: line(200), body: line(10000) })
      .strict()
      .optional(),
  })
  .strict();

export type LocaleTemplates = z.infer<typeof localeTemplatesSchema>;
export type TemplatesByLocale = Record<string, LocaleTemplates>;

const PLACEHOLDER = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;

export function placeholders(template: string): string[] {
  return [...template.matchAll(PLACEHOLDER)].map((match) => match[1] as string);
}

export function render(template: string, params: Readonly<Record<string, unknown>>): string {
  return template.replace(PLACEHOLDER, (_whole, name: string) => {
    // Params are strings, numbers and booleans: their schema allows no other.
    const value = params[name];
    return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : '';
  });
}

export interface TemplateProblem {
  path: string;
  message: string;
}

// Every problem in one type's templates, found before they are saved, so a
// broken template is refused when the app registers it, not when a
// notification is sent (design, Contract).
export function checkTemplates(
  templates: TemplatesByLocale,
  params: readonly string[],
  pushParams: readonly string[],
  sample: Readonly<Record<string, unknown>>,
): TemplateProblem[] {
  const problems: TemplateProblem[] = [];
  const known = new Set(params);
  const allowedInPush = new Set(pushParams);
  for (const [locale, byChannel] of Object.entries(templates)) {
    for (const [channel, fields] of Object.entries(byChannel)) {
      for (const [field, template] of Object.entries(fields as Record<string, string>)) {
        const path = `${locale}.${channel}.${field}`;
        for (const name of placeholders(template)) {
          if (!known.has(name)) problems.push({ path, message: `Unknown param {{${name}}}` });
          else if (channel === 'push' && !allowedInPush.has(name)) {
            problems.push({ path, message: `{{${name}}} is not in pushParams: push text shows on the lock screen` });
          }
        }
        const rendered = render(template, sample);
        if (rendered.includes('{{') || rendered.includes('}}')) {
          problems.push({ path, message: 'A placeholder is not closed or not a param name' });
        } else if (rendered.trim() === '' && field !== 'body') {
          problems.push({ path, message: 'Renders as empty text' });
        }
      }
    }
  }
  return problems;
}

// The language to show: the one asked for, then its base language, then the
// app's default, then any.
export function pickLocale(available: readonly string[], asked: string | undefined, fallback: string): string {
  if (asked) {
    if (available.includes(asked)) return asked;
    const base = asked.split('-')[0] as string;
    if (available.includes(base)) return base;
  }
  if (available.includes(fallback)) return fallback;
  return available[0] ?? fallback;
}
