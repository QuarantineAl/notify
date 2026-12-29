import type { AppEmail } from '../apps/apps.contract.js';
import { pickLocale } from '../apps/templates.js';

export interface DigestLine {
  title: string;
  href: string;
}

// The app's words in the person's language.
export function digestTexts(email: AppEmail, asked: string | undefined, fallback: string) {
  const locale = pickLocale(Object.keys(email.templates), asked, fallback);
  return { locale, texts: email.templates[locale] as AppEmail['templates'][string] };
}

export function escapeHtml(value: string): string {
  const names: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  return value.replace(/[&<>"']/g, (char) => names[char] as string);
}

// One email with the same words as plain text and as HTML.
export function writeDigest(
  email: AppEmail,
  { locale, texts }: ReturnType<typeof digestTexts>,
  lines: readonly DigestLine[],
  unsubscribeUrl: string,
): { subject: string; text: string; html: string } {
  const inbox = email.url + email.inboxPath;
  const e = escapeHtml;
  const items = lines
    .map(
      ({ title, href }) =>
        `<li style="margin:0 0 12px"><a href="${e(email.url + href)}" style="color:#222">${e(title)}</a></li>`,
    )
    .join('\n');
  return {
    subject: texts.subject,
    text: [
      texts.intro,
      ...lines.map(({ title, href }) => `- ${title}\n  ${email.url}${href}`),
      `${texts.open}: ${inbox}`,
      `--\n${texts.reason}\n${texts.unsubscribe}: ${unsubscribeUrl}`,
    ].join('\n\n'),
    html: `<!doctype html>
<html lang="${e(locale)}"><head><meta charset="utf-8"></head>
<body style="margin:0;padding:24px;font:16px/1.5 -apple-system,'Segoe UI',Roboto,Arial,sans-serif;color:#222">
<div style="max-width:560px;margin:0 auto">
<p style="font-size:20px;font-weight:600">${e(email.name)}</p>
<p>${e(texts.intro)}</p>
<ul style="padding-left:20px">
${items}
</ul>
<p><a href="${e(inbox)}" style="display:inline-block;padding:10px 20px;border-radius:8px;background:#222;color:#fff;text-decoration:none">${e(texts.open)}</a></p>
<p style="margin-top:32px;font-size:13px;color:#666">${e(texts.reason)}<br>
<a href="${e(unsubscribeUrl)}" style="color:#666">${e(texts.unsubscribe)}</a></p>
</div></body></html>`,
  };
}
