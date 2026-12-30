import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { PutEmail, PutPush, SettingsView } from '../admin/admin.contract.js';
import { AdminLog, type By } from '../admin-log/admin-log.service.js';
import { errorText } from '../common/error-text.js';
import { NotifyError } from '../common/notify-error.js';
import { type Config, type EmailConfig, type PushConfig, savedMailSecurity, works } from '../config.js';
import { CONFIG, DATABASE } from '../db/db.module.js';
import type { Database, Db } from '../db/database.js';
import { mailSettings, pushSettings } from '../db/schema.js';
import { type Secret, SecretBox } from '../accounts/secret-box.js';

// What a channel sends with now. `settingsAt` is when the page last changed
// it, or 1970 when it never did.
export type Effective<T> = { settingsAt: Date } & (
  | { state: 'on'; source: 'page' | 'variables'; value: T }
  // `missing`: the variable without which it can't be switched on.
  | { state: 'off'; missing: string | null }
  // Saved, but no key opens it. The variables don't take over: the owner
  // chose this account.
  | { state: 'unreadable' }
);

// The last change on the page. `present`: something is saved, not removed.
export interface Saved {
  changedAt: Date;
  present: boolean;
}

// The time of settings that never changed.
export const NEVER = new Date(0);
// These settings are the whole installation's, no customer's.
const NO_CUSTOMER = { customerId: null, subject: null };
const EXPO_TOKEN: Secret = { name: 'expo-token' };
const mailPassword = ({ host, user }: { host: string; user: string }): Secret => ({
  name: 'mail-password',
  host,
  user,
});

// The mail account and the Expo token saved on the admin page. They win over
// the variables; removing them goes back to those.
@Injectable()
export class SettingsService implements OnModuleInit {
  private readonly logger = new Logger('Settings');
  private readonly box: SecretBox;

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(DATABASE) private readonly database: Database,
    private readonly log: AdminLog,
  ) {
    this.box = new SecretBox(config.settingsKeys);
  }

  // Before any job is worked. A failure to encrypt again is no reason to
  // stop: the previous key still opens what wasn't.
  async onModuleInit(): Promise<void> {
    if (!works(this.config.role)) return;
    try {
      await this.resealAll();
    } catch (error) {
      this.logger.error(`Saved secrets could not be encrypted with the new key: ${errorText(error)}`);
    }
    try {
      const [mail, push] = [await this.mail(), await this.push()];
      this.logger.log(`Email: ${stateText(mail)}, push: ${stateText(push)}`);
    } catch (error) {
      // Each job asks again.
      this.logger.error(`What the channels send with could not be read: ${errorText(error)}`);
    }
  }

  // `db`: inside a transaction, that transaction's.
  async mail(db: Db = this.database.db): Promise<Effective<EmailConfig>> {
    const [row] = await db.select().from(mailSettings);
    const settingsAt = row?.changedAt ?? NEVER;
    const saved = savedMail(row);
    if (saved) {
      const password = this.box.open(mailPassword(saved), saved.sealed, saved.keyMark);
      if (password === null) return { settingsAt, state: 'unreadable' };
      if (!this.config.mailLinks) return { settingsAt, state: 'off', missing: this.missingForMail() };
      const { host, port, user, from } = saved;
      const security = savedMailSecurity(host, port, this.config.smtpSecurity);
      const value = { host, port, security, login: { user, password }, from };
      return { settingsAt, state: 'on', source: 'page', value };
    }
    if (this.config.email) return { settingsAt, state: 'on', source: 'variables', value: this.config.email };
    return { settingsAt, state: 'off', missing: this.missingForMail() };
  }

  async push(db: Db = this.database.db): Promise<Effective<PushConfig>> {
    const [row] = await db.select().from(pushSettings);
    const settingsAt = row?.changedAt ?? NEVER;
    const saved = savedPush(row);
    if (saved) {
      const accessToken = this.box.open(EXPO_TOKEN, saved.sealed, saved.keyMark);
      if (accessToken === null) return { settingsAt, state: 'unreadable' };
      return { settingsAt, state: 'on', source: 'page', value: { accessToken, ...this.config.expo } };
    }
    if (this.config.push) {
      const value = { ...this.config.push, ...this.config.expo };
      return { settingsAt, state: 'on', source: 'variables', value };
    }
    return { settingsAt, state: 'off', missing: null };
  }

  // For the page: what is saved, without the secrets.
  async view(): Promise<SettingsView> {
    const { db } = this.database;
    const [mailRow] = await db.select().from(mailSettings);
    const [pushRow] = await db.select().from(pushSettings);
    const mail = savedMail(mailRow);
    const push = savedPush(pushRow);
    return {
      email: {
        saved: mail && {
          host: mail.host,
          port: mail.port,
          user: mail.user,
          from: mail.from,
          changedAt: mail.changedAt.toISOString(),
        },
      },
      push: { saved: push && { changedAt: push.changedAt.toISOString() } },
    };
  }

  // For the channels' states. Null when the page never changed it.
  async saved(): Promise<Record<'email' | 'push', Saved | null>> {
    const { db } = this.database;
    const [mail] = await db.select().from(mailSettings);
    const [push] = await db.select().from(pushSettings);
    return {
      email: mail ? { changedAt: mail.changedAt, present: savedMail(mail) !== null } : null,
      push: push ? { changedAt: push.changedAt, present: savedPush(push) !== null } : null,
    };
  }

  async saveMail(by: By, { host, port, user, from, password: given }: PutEmail): Promise<void> {
    await this.database.transaction(async ({ db }) => {
      // Something to lock, also the first time: two admins saving at once
      // go one after the other.
      await db.insert(mailSettings).values({ changedAt: NEVER }).onConflictDoNothing();
      const [row] = await db.select().from(mailSettings).for('update');
      const saved = savedMail(row);
      const savedPassword = saved && this.box.open(mailPassword(saved), saved.sealed, saved.keyMark);
      const sameLogin = saved?.host === host && saved.port === port && saved.user === user;
      // Kept only for the same server and user: nobody can send a saved
      // password to a server of their own.
      const password = given || (sameLogin ? savedPassword : null);
      if (!password) {
        throw new NotifyError('invalid', 'password-needed', 'The password is needed', [
          { path: 'password', message: 'Needed the first time, and when the server, port or user changes' },
        ]);
      }
      const { sealed, keyMark } = this.box.seal(mailPassword({ host, user }), password);
      await db.update(mailSettings).set({
        host,
        port,
        loginUser: user,
        fromAddress: from,
        passwordSealed: sealed,
        keyMark,
        changedAt: later(mailSettings),
      });
      const changed = {
        host: saved?.host !== host,
        port: saved?.port !== port,
        user: saved?.user !== user,
        password: savedPassword !== password,
        from: saved?.from !== from,
      };
      await this.log.add(db, { ...by, ...NO_CUSTOMER, action: 'saved', object: 'email', fields: namesOf(changed) });
    });
  }

  async savePush(by: By, { accessToken }: PutPush): Promise<void> {
    await this.database.transaction(async ({ db }) => {
      await db.insert(pushSettings).values({ changedAt: NEVER }).onConflictDoNothing();
      const [row] = await db.select().from(pushSettings).for('update');
      const saved = savedPush(row);
      const savedToken = saved && this.box.open(EXPO_TOKEN, saved.sealed, saved.keyMark);
      const { sealed, keyMark } = this.box.seal(EXPO_TOKEN, accessToken);
      await db.update(pushSettings).set({ tokenSealed: sealed, keyMark, changedAt: later(pushSettings) });
      const changed = { accessToken: savedToken !== accessToken };
      await this.log.add(db, { ...by, ...NO_CUSTOMER, action: 'saved', object: 'push', fields: namesOf(changed) });
    });
  }

  // The emptied row stays, for its time: the worker's state from before it
  // is out of date.
  async removeMail(by: By): Promise<void> {
    await this.database.transaction(async ({ db }) => {
      const [row] = await db.select().from(mailSettings).for('update');
      if (!savedMail(row)) return;
      await db.update(mailSettings).set({
        host: null,
        port: null,
        loginUser: null,
        fromAddress: null,
        passwordSealed: null,
        keyMark: null,
        changedAt: later(mailSettings),
      });
      await this.log.add(db, { ...by, ...NO_CUSTOMER, action: 'removed', object: 'email' });
    });
  }

  async removePush(by: By): Promise<void> {
    await this.database.transaction(async ({ db }) => {
      const [row] = await db.select().from(pushSettings).for('update');
      if (!savedPush(row)) return;
      await db.update(pushSettings).set({ tokenSealed: null, keyMark: null, changedAt: later(pushSettings) });
      await this.log.add(db, { ...by, ...NO_CUSTOMER, action: 'removed', object: 'push' });
    });
  }

  // After the key changed: encrypts what the previous key still opens with
  // the current one, so that the previous can go. The settings themselves
  // stay the same, so their time does too.
  async resealAll(): Promise<void> {
    const resealed = await this.database.transaction(async ({ db }) => {
      let count = 0;
      const [mailRow] = await db.select().from(mailSettings).for('update');
      const mail = savedMail(mailRow);
      const password = mail && this.reseal(mailPassword(mail), mail);
      if (password) {
        await db.update(mailSettings).set({ passwordSealed: password.sealed, keyMark: password.keyMark });
        count++;
      }
      const [pushRow] = await db.select().from(pushSettings).for('update');
      const push = savedPush(pushRow);
      const token = push && this.reseal(EXPO_TOKEN, push);
      if (token) {
        await db.update(pushSettings).set({ tokenSealed: token.sealed, keyMark: token.keyMark });
        count++;
      }
      return count;
    });
    if (resealed) this.logger.log(`Encrypted ${resealed} saved secret(s) again, with the current key`);
  }

  // Null when there is nothing to do, or no key opens it.
  private reseal(secret: Secret, saved: Sealed): Sealed | null {
    if (this.box.isCurrent(saved.keyMark)) return null;
    const plain = this.box.open(secret, saved.sealed, saved.keyMark);
    return plain === null ? null : this.box.seal(secret, plain);
  }

  // Every email has an unsubscribe link, made of these two.
  private missingForMail(): string | null {
    if (this.config.mailLinks) return null;
    return this.config.publicUrl ? 'NOTIFY_UNSUBSCRIBE_SECRET' : 'NOTIFY_PUBLIC_URL';
  }
}

// For the log: never a value.
function stateText(channel: Effective<unknown>): string {
  return channel.state === 'on' ? `on (${channel.source})` : channel.state;
}

interface Sealed {
  sealed: string;
  keyMark: string;
}

type SavedMail = Sealed & { host: string; port: number; user: string; from: string; changedAt: Date };

// The account in the row, or null for no row or an emptied one. The table
// holds a whole account or none.
function savedMail(row: typeof mailSettings.$inferSelect | undefined): SavedMail | null {
  if (!row) return null;
  const { host, port, loginUser: user, fromAddress: from, passwordSealed: sealed, keyMark, changedAt } = row;
  if (host === null || port === null || user === null || from === null || sealed === null || keyMark === null) {
    return null;
  }
  return { host, port, user, from, sealed, keyMark, changedAt };
}

function savedPush(row: typeof pushSettings.$inferSelect | undefined): (Sealed & { changedAt: Date }) | null {
  if (!row || row.tokenSealed === null || row.keyMark === null) return null;
  return { sealed: row.tokenSealed, keyMark: row.keyMark, changedAt: row.changedAt };
}

// By the database's clock, and always after the last change, since what is
// newer is told by it.
function later({ changedAt }: typeof mailSettings | typeof pushSettings) {
  return sql`greatest(now(), ${changedAt} + interval '1 millisecond')`;
}

function namesOf(changed: Record<string, boolean>): string[] {
  return Object.keys(changed).filter((name) => changed[name]);
}
