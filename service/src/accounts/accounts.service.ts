import { randomUUID } from 'node:crypto';
import { Inject, Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { and, eq, gte, getTableColumns, inArray, or, type SQL, sql } from 'drizzle-orm';
import type { AccountChannel, AccountView, PatchApp, PostAccount, PutAccount } from '../admin/admin.contract.js';
import { AdminLog, type By } from '../admin-log/admin-log.service.js';
import { AppsService } from '../apps/apps.service.js';
import type { CustomerId, Scope } from '../auth/scope.js';
import { errorText } from '../common/error-text.js';
import { NotifyError } from '../common/notify-error.js';
import { type Config, type EmailConfig, type PushConfig, savedMailSecurity, works } from '../config.js';
import { CustomersService } from '../customers/customers.service.js';
import { CONFIG, DATABASE } from '../db/db.module.js';
import type { Database, Db, Tx } from '../db/database.js';
import { refusing } from '../db/refusals.js';
import { accounts, accountStatus, appAccounts } from '../db/schema.js';
import { PrivateAddress, publicAddressOf } from '../email/public-address.js';
import { type AccountRow, toView } from './account-view.js';
import { PROVIDERS, smtpSettings } from './providers.js';
import { SecretBox } from './secret-box.js';

// What to send with. `settingsAt`: the account's changed_at, to say which
// settings a result is of.
export type Sender<T> = { accountId: string; customerId: string; settingsAt: Date; value: T };

// off: no account is chosen. paused: its customer is, or it is being removed.
// unreadable: no key opens the secret, or the saved settings are damaged. None
// of them ever falls back to another account.
export type SenderState<T> = { state: 'on'; sender: Sender<T> } | { state: 'off' | 'paused' | 'unreadable' };

const OFF = { state: 'off' } as const;

const REFUSALS = {
  accounts_name: { code: 'name-taken', path: 'name', message: 'This customer has an account with this name' },
  app_accounts_account: { code: 'account-in-use', message: 'An app still uses this account' },
};

// What customers send with: their mail servers and Expo accounts, and which
// of them each app uses. Every change is in the history.
@Injectable()
export class AccountsService implements OnModuleInit {
  private readonly logger = new Logger('Accounts');
  private readonly box: SecretBox;

  constructor(
    @Inject(CONFIG) private readonly config: Config,
    @Inject(DATABASE) private readonly database: Database,
    private readonly customers: CustomersService,
    private readonly apps: AppsService,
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
      this.logger.error(`Secrets of accounts could not be encrypted with the new key: ${errorText(error)}`);
    }
  }

  // ---- What to send with: for the worker, not the page ----

  // `db`: inside a transaction, that transaction's.
  async mailFor(app: string, db: Db = this.database.db): Promise<SenderState<EmailConfig>> {
    return (await this.isPaused(app, db)) ? { state: 'paused' } : this.mail(await this.usedBy(app, 'email', db));
  }

  async pushFor(app: string, db: Db = this.database.db): Promise<SenderState<PushConfig>> {
    return (await this.isPaused(app, db)) ? { state: 'paused' } : this.push(await this.usedBy(app, 'push', db));
  }

  // For what isn't sent for an app: tests, and the receipts of what was sent
  // already. So a paused customer doesn't matter here. One that is being
  // removed has no account any more.
  async mailOf(accountId: string): Promise<SenderState<EmailConfig>> {
    return this.mail(await this.byId(accountId));
  }

  async pushOf(accountId: string): Promise<SenderState<PushConfig>> {
    return this.push(await this.byId(accountId));
  }

  private mail(account: AccountRow | undefined): SenderState<EmailConfig> {
    if (account?.provider !== 'smtp') return OFF;
    const settings = smtpSettings.safeParse(account.settings).data;
    if (!settings) return { state: 'unreadable' };
    const { host, port, user, from } = settings;
    const security = savedMailSecurity(host, port, this.config.smtpSecurity);
    return this.sender(account, (password) => ({
      host,
      port,
      security,
      login: { user, password },
      from,
      privateAllowed: account.privateAllowed,
    }));
  }

  private push(account: AccountRow | undefined): SenderState<PushConfig> {
    if (account?.provider !== 'expo') return OFF;
    return this.sender(account, (accessToken) => ({ accessToken, ...this.config.expo }));
  }

  private sender<T>(account: AccountRow, valueWith: (secret: string) => T): SenderState<T> {
    const secret = this.open(account);
    if (secret === null) return { state: 'unreadable' };
    const { id: accountId, customerId, changedAt: settingsAt } = account;
    return { state: 'on', sender: { accountId, customerId, settingsAt, value: valueWith(secret) } };
  }

  private async isPaused(app: string, db: Db): Promise<boolean> {
    const customer = await this.customers.require(await this.apps.customerIdOf(app, db), db);
    return customer.pausedAt !== null || customer.removingSince !== null;
  }

  private async usedBy(app: string, channel: AccountChannel, db: Db): Promise<AccountRow | undefined> {
    const [account] = await db
      .select(getTableColumns(accounts))
      .from(appAccounts)
      .innerJoin(accounts, eq(accounts.id, appAccounts.accountId))
      .where(and(eq(appAccounts.app, app), eq(appAccounts.channel, channel)));
    return account;
  }

  private async byId(id: string): Promise<AccountRow | undefined> {
    const [account] = await this.database.db.select().from(accounts).where(eq(accounts.id, id));
    if (!account) return undefined;
    const removing = await this.customers.removingAmong([account.customerId]);
    return removing.size ? undefined : account;
  }

  // For writing something about an account that may be removed at any moment:
  // it stays until this transaction ends, or it is gone already (false).
  async keep(db: Db, id: string): Promise<boolean> {
    const kept = await db.select({ id: accounts.id }).from(accounts).where(eq(accounts.id, id)).for('key share');
    return kept.length > 0;
  }

  // Whether each account's secret opens here. `settingsAt`: of which settings
  // that is said.
  async checkSecrets(): Promise<{ accountId: string; settingsAt: Date; readable: boolean }[]> {
    const all = await this.database.db.select().from(accounts);
    return all.map((account) => ({
      accountId: account.id,
      settingsAt: account.changedAt,
      readable: this.open(account) !== null,
    }));
  }

  // Whose accounts have worked or failed since then, and for which channel. For
  // the health check.
  async heardSince(since: Date, db: Db): Promise<{ customerId: string; channel: AccountChannel }[]> {
    return db
      .selectDistinct({ customerId: accounts.customerId, channel: accounts.channel })
      .from(accounts)
      .innerJoin(accountStatus, eq(accountStatus.accountId, accounts.id))
      .where(or(gte(accountStatus.lastSuccessAt, since), gte(accountStatus.lastFailureAt, since)));
  }

  // ---- For the page ----

  // By name. A viewer doesn't see how an account logs in.
  async list(scope: Scope, db: Db = this.database.db): Promise<(AccountView & { customerId: string })[]> {
    const views = await this.views(scope.within(accounts.customerId), db);
    return views.map((view) => (scope.allows(view.customerId, 'manage') ? view : { ...view, smtp: null }));
  }

  // Undefined also for another customer's. `db`: inside a transaction, that
  // transaction's.
  async find(customerId: CustomerId, id: string, db: Db = this.database.db): Promise<AccountView | undefined> {
    const [account] = await this.views(and(eq(accounts.id, id), eq(accounts.customerId, customerId)), db);
    return account;
  }

  private async views(which?: SQL, db: Db = this.database.db): Promise<(AccountView & { customerId: string })[]> {
    const rows = await db
      .select({ account: accounts, status: accountStatus })
      .from(accounts)
      .leftJoin(accountStatus, eq(accountStatus.accountId, accounts.id))
      .where(which)
      .orderBy(sql`lower(${accounts.name})`);
    const ids = rows.map(({ account }) => account.id);
    const uses = await db
      .select()
      .from(appAccounts)
      .where(inArray(appAccounts.accountId, ids))
      .orderBy(appAccounts.app);
    return rows.map(({ account, status }) => {
      const usedBy = uses.filter(({ accountId }) => accountId === account.id).map(({ app }) => app);
      return { customerId: account.customerId, ...toView(account, status, usedBy) };
    });
  }

  async add(by: By, customerId: CustomerId, body: PostAccount): Promise<{ id: string }> {
    // Asked before the transaction, which must not wait for a name's lookup.
    const privateAllowed = await isPrivate(body);
    return this.save(async ({ db }) => {
      await this.customers.requireUnremoved(customerId, db);
      if (privateAllowed && !by.admin.isOwner) throw privateAddress();
      const { name, provider } = body;
      const { channel, settings: schema, secretOf } = PROVIDERS[provider];
      const settings = schema.parse(body);
      // Made here and not by the database: the secret is bound to it.
      const id = randomUUID();
      const secret = this.seal(secretOf(id, settings), secretIn(body));
      await db
        .insert(accounts)
        .values({ id, customerId, channel, provider, name, settings, privateAllowed, ...secret });
      await this.log.add(db, { ...by, customerId, subject: name, action: 'added', object: 'account' });
      return { id };
    });
  }

  // The secret stays when none is given and it still fits.
  async change(by: By, customerId: CustomerId, id: string, body: PutAccount): Promise<void> {
    const isPrivateNow = await isPrivate(body);
    await this.save(async ({ db }) => {
      await this.customers.requireUnremoved(customerId, db);
      const account = await this.lock(db, customerId, id);
      if (account.provider !== body.provider) throw wrongChannel('provider');
      const {
        settings: schema,
        secretField,
        serverFields,
        loginFields,
        secretNeeded,
        secretOf,
      } = PROVIDERS[body.provider];
      // Damaged ones are like none: all is new, and the secret is needed.
      const before = schema.safeParse(account.settings).data;
      const settings = schema.parse(body);
      const sameServer = serverFields.every((field) => before?.[field] === settings[field]);
      if (isPrivateNow && !sameServer && !by.admin.isOwner) throw privateAddress();
      // The owner allows what is private at this moment, and no more: a public
      // name can't be pointed into our network later. What they allowed stays
      // while others change the rest.
      const ownerDecides = by.admin.isOwner && body.provider === 'smtp';
      const privateAllowed = ownerDecides ? isPrivateNow : sameServer && account.privateAllowed;
      // Then the same server is tried again as if it were new.
      const newlyAllowed = sameServer && privateAllowed && !account.privateAllowed;
      const savedSecret = this.open(account);
      const sameLogin = loginFields.every((field) => before?.[field] === settings[field]);
      const secret = secretIn(body) || (sameLogin ? savedSecret : null);
      if (!secret) {
        throw new NotifyError('invalid', 'password-needed', 'The password or token is needed', [
          { path: secretField, message: secretNeeded },
        ]);
      }
      const changed = [
        ...Object.keys(settings).filter((field) => before?.[field] !== settings[field]),
        ...(newlyAllowed ? ['host'] : []),
        ...(savedSecret === secret ? [] : [secretField]),
      ];
      const fields = [...(account.name === body.name ? [] : ['name']), ...changed];
      if (!fields.length && privateAllowed === account.privateAllowed) return;
      await db
        .update(accounts)
        .set({
          name: body.name,
          privateAllowed,
          // Not for a new name alone: how the account is doing still counts.
          ...(changed.length && {
            settings,
            ...this.seal(secretOf(id, settings), secret),
            // By the database's clock, and always after the last change, since
            // what is newer is told by it.
            changedAt: sql`greatest(now(), ${accounts.changedAt} + interval '1 millisecond')`,
          }),
        })
        .where(eq(accounts.id, id));
      if (!fields.length) return;
      await this.log.add(db, { ...by, customerId, subject: body.name, action: 'changed', object: 'account', fields });
    });
  }

  async remove(by: By, customerId: CustomerId, id: string): Promise<void> {
    await this.save(async ({ db }) => {
      await this.customers.requireUnremoved(customerId, db);
      const { name } = await this.lock(db, customerId, id);
      await db.delete(accounts).where(eq(accounts.id, id));
      await this.log.add(db, { ...by, customerId, subject: name, action: 'removed', object: 'account' });
    });
  }

  // All of it or nothing. What is left out stays as it is, null
  // switches a channel off.
  async changeApp(
    by: By,
    customerId: CustomerId,
    app: string,
    { publisherId, accounts: chosen = {} }: PatchApp,
  ): Promise<void> {
    await this.save(async ({ db }) => {
      await this.customers.requireUnremoved(customerId, db);
      await this.apps.requireOf(customerId, app, db);
      if (publisherId !== undefined) await this.customers.changePublisher(db, by, customerId, app, publisherId);
      for (const channel of ['email', 'push'] as const) {
        const accountId = chosen[channel];
        if (accountId === undefined) continue;
        const changed = accountId
          ? await this.choose(db, customerId, app, channel, accountId)
          : await this.switchOff(db, app, channel);
        if (!changed) continue;
        const fields = [channel];
        await this.log.add(db, { ...by, customerId, subject: app, action: 'changed', object: 'app', fields });
      }
    });
  }

  // Both say whether that was a change.
  private async choose(
    db: Db,
    customerId: CustomerId,
    app: string,
    channel: AccountChannel,
    accountId: string,
  ): Promise<boolean> {
    // Locked, so that nobody removes it meanwhile.
    const account = await this.lock(db, customerId, accountId, 'key share');
    if (account.channel !== channel) throw wrongChannel(`accounts.${channel}`);
    const changed = await db
      .insert(appAccounts)
      .values({ app, customerId, channel, accountId })
      .onConflictDoUpdate({
        target: [appAccounts.app, appAccounts.channel],
        set: { accountId },
        setWhere: sql`${appAccounts.accountId} <> excluded.account_id`,
      })
      .returning({ app: appAccounts.app });
    return changed.length > 0;
  }

  private async switchOff(db: Db, app: string, channel: AccountChannel): Promise<boolean> {
    const removed = await db
      .delete(appAccounts)
      .where(and(eq(appAccounts.app, app), eq(appAccounts.channel, channel)))
      .returning({ app: appAccounts.app });
    return removed.length > 0;
  }

  // An account of this customer. Another one's is as unknown as none at all.
  private async lock(
    db: Db,
    customerId: CustomerId,
    id: string,
    strength: 'update' | 'key share' = 'update',
  ): Promise<AccountRow> {
    const [account] = await db
      .select()
      .from(accounts)
      .where(and(eq(accounts.id, id), eq(accounts.customerId, customerId)))
      .for(strength);
    if (!account) throw noSuchAccount();
    return account;
  }

  private save<T>(work: (tx: Tx) => Promise<T>): Promise<T> {
    return refusing(REFUSALS, () => this.database.transaction(work));
  }

  // ---- Secrets ----

  // After the key changed: encrypts what the previous key still opens with
  // the current one, so that the previous can go. The settings themselves
  // stay the same, so their time does too. One account at a time: locking
  // several could block an admin who also needs two (TXN-07), and one that
  // fails doesn't stop the rest.
  async resealAll(): Promise<void> {
    const all = await this.database.db.select({ id: accounts.id, keyMark: accounts.keyMark }).from(accounts);
    let count = 0;
    for (const { id } of all.filter(({ keyMark }) => !this.box.isCurrent(keyMark))) {
      try {
        if (await this.reseal(id)) count++;
      } catch (error) {
        this.logger.error(`The secret of account ${id} could not be encrypted with the new key: ${errorText(error)}`);
      }
    }
    if (count) this.logger.log(`Encrypted ${count} secret(s) of accounts again, with the current key`);
  }

  // Whether it did. Not when an admin just changed or removed the account.
  private async reseal(id: string): Promise<boolean> {
    return this.database.transaction(async ({ db }) => {
      const [account] = await db.select().from(accounts).where(eq(accounts.id, id)).for('update');
      if (!account || this.box.isCurrent(account.keyMark)) return false;
      const plain = this.open(account);
      if (plain === null) {
        this.logger.warn(`Account ${id} can not be read, so its secret keeps its old key. Enter it again on the page`);
        return false;
      }
      const secret = PROVIDERS[account.provider].secretOf(id, account.settings);
      await db.update(accounts).set(this.seal(secret, plain)).where(eq(accounts.id, id));
      return true;
    });
  }

  // Null when no key opens it, or when the settings it is bound to are damaged.
  private open({ id, provider, settings: saved, secretSealed, keyMark }: AccountRow): string | null {
    const settings = PROVIDERS[provider].settings.safeParse(saved).data;
    return settings ? this.box.open(PROVIDERS[provider].secretOf(id, settings), secretSealed, keyMark) : null;
  }

  private seal(...secret: Parameters<SecretBox['seal']>): { secretSealed: string; keyMark: string } {
    const { sealed, keyMark } = this.box.seal(...secret);
    return { secretSealed: sealed, keyMark };
  }
}

function secretIn(body: PostAccount): string;
function secretIn(body: PutAccount): string | undefined;
function secretIn(body: PutAccount): string | undefined {
  return body.provider === 'smtp' ? body.password : body.accessToken;
}

// Whether the mail server has a private address now. One that can't be looked
// up counts as public: the worker checks again before each connection.
async function isPrivate(body: PutAccount): Promise<boolean> {
  if (body.provider !== 'smtp') return false;
  try {
    await publicAddressOf(body.host);
    return false;
  } catch (error) {
    return error instanceof PrivateAddress;
  }
}

function privateAddress(): NotifyError {
  const message = 'This server has a private address. Enter one that can be reached from the internet.';
  return new NotifyError('invalid', 'private-address', 'The mail server has a private address', [
    { path: 'host', message },
  ]);
}

export function noSuchAccount(): NotifyError {
  return new NotifyError('not-found', 'not-found', 'There is no such account');
}

function wrongChannel(path: string): NotifyError {
  const message = 'This account is for another channel';
  return new NotifyError('invalid', 'wrong-channel', message, [{ path, message }]);
}
