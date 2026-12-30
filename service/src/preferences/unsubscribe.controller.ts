import { Controller, Get, Header, HttpCode, Inject, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import type { AppEmail } from '../apps/apps.contract.js';
import { AppsService } from '../apps/apps.service.js';
import { Allow } from '../auth/access.js';
import { NotifyError } from '../common/notify-error.js';
import type { Config } from '../config.js';
import { CustomersService } from '../customers/customers.service.js';
import { CONFIG } from '../db/db.module.js';
import { AddressesService } from '../email/addresses.service.js';
import { digestTexts, escapeHtml } from '../email/digest.js';
import { readUnsubscribeToken } from '../email/unsubscribe-token.js';
import { PreferencesService, type Someone } from './preferences.service.js';

const querySchema = z.object({ t: z.string().max(2000) });

// Where an email's unsubscribe link goes, on notify's own host. The signed
// token in it is the login. Opening it only shows a button, because mail
// programs open links to check them; the POST does it, also when the mail
// program sends it by itself (one click, RFC 8058).
@Controller('v1/unsubscribe')
@Allow('public')
export class UnsubscribeController {
  constructor(
    @Inject(CONFIG) private readonly config: Config,
    private readonly apps: AppsService,
    private readonly addresses: AddressesService,
    private readonly preferences: PreferencesService,
    private readonly customers: CustomersService,
  ) {}

  @Get()
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header(
    'Content-Security-Policy',
    "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'",
  )
  @Header('Referrer-Policy', 'no-referrer')
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex')
  async ask(@Query({ schema: querySchema }) { t }: { t: string }): Promise<string> {
    const opened = await this.open(t);
    if (!opened) return REMOVED;
    const { email, texts } = opened;
    // No action: the form posts to this same address.
    return page(
      email,
      `<p>${escapeHtml(texts.reason)}</p>
<form method="post"><button>${escapeHtml(texts.unsubscribe)}</button></form>`,
    );
  }

  @Post()
  @HttpCode(200)
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'")
  @Header('Referrer-Policy', 'no-referrer')
  @Header('Cache-Control', 'no-store')
  async stop(@Query({ schema: querySchema }) { t }: { t: string }): Promise<string> {
    const opened = await this.open(t);
    if (!opened) return REMOVED;
    const { person, email, texts } = opened;
    await this.preferences.change(person, { email: false });
    return page(email, `<p>${escapeHtml(texts.unsubscribed)}</p>`);
  }

  // Null when the app was removed, or is being removed. We signed the link, so
  // there was such an app.
  private async open(token: string) {
    const secret = this.config.unsubscribeSecret;
    const person: Someone | null = secret ? readUnsubscribeToken(token, secret) : null;
    if (!person) throw noSuchLink();
    if (!(await this.customers.isOpen(person.app))) return null;
    const email = await this.apps.email(person.app);
    if (!email) throw noSuchLink();
    const { defaultLocale } = await this.apps.textsFor(person.app, []);
    const address = await this.addresses.of(person);
    return { person, email, texts: digestTexts(email, address?.locale ?? undefined, defaultLocale).texts };
  }
}

function noSuchLink(): NotifyError {
  return new NotifyError('not-found', 'not-found', 'This link does not work');
}

function page({ name }: Pick<AppEmail, 'name'>, content: string): string {
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(name)}</title>
<style>body{font:18px/1.5 system-ui,sans-serif;max-width:32rem;margin:15vh auto;padding:0 1.5rem;color:#222}
button{font:inherit;padding:.6rem 1.2rem;border:0;border-radius:.5rem;background:#222;color:#fff;cursor:pointer}</style></head>
<body><h1>${escapeHtml(name)}</h1>
${content}
</body></html>`;
}

// It sends nothing any more, so what the person wants is so already. Its own
// texts and name are gone.
const REMOVED = page({ name: 'Emails' }, '<p>You will get no more of these emails.</p>');
