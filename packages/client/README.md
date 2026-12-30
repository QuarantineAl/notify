# @quarantineal/notify-client

Publish notifications to [notify](https://github.com/QuarantineAl/notify) from an app's back end
(Node, Drizzle on Postgres, pg-boss).

- **Outbox**: events are written in the same transaction as the change that caused them, so none
  is lost when notify is down, and the app's action never fails because of a notification.
- **Relay**: a pg-boss job sends the outbox to notify, oldest first, retrying with backoff. Rows are
  claimed with `FOR UPDATE SKIP LOCKED`, so any number of workers can run it.
- **Typed**: `type` and `params` are checked against the app's own list of types at compile time.

```sh
npm install @quarantineal/notify-client
```

## 1. Add the outbox table

```ts
// db/schema.ts
export { notifyOutbox } from '@quarantineal/notify-client';
```

Then generate a migration (`drizzle-kit generate`).

## 2. Write events in your transactions

```ts
import { createOutbox } from '@quarantineal/notify-client';

type Types = {
  'group.chat': { actor: string; group: string };
};

export const outbox = createOutbox<Types>({ app: 'wishora' });

await db.transaction(async (tx) => {
  await tx.insert(messages).values(message);
  await outbox.enqueue(tx, {
    type: 'group.chat',
    params: { actor: 'Ana', group: 'Office Santa' },
    recipients: members.map((sub) => ({ sub })),
    idempotencyKey: `group.chat:${groupId}:${message.id}`,
    collapseKey: `group.chat:${groupId}`,
    href: `/secret-santa/groups/${groupId}/open?tab=chat`,
  });
});
await wakeRelay(boss); // optional: send now instead of within the minute
```

## 3. Run the relay in your worker, and register types and keys at start

```ts
import { NotifyClient, startRelay, zitadelToken } from '@quarantineal/notify-client';

const notify = new NotifyClient({
  baseUrl: process.env.NOTIFY_URL!, // notify-api on the internal network
  token: zitadelToken({
    issuer: process.env.OIDC_ISSUER!,
    clientId: process.env.NOTIFY_CLIENT_ID!, // the app's machine user
    clientSecret: process.env.NOTIFY_CLIENT_SECRET!,
    notifyProjectId: process.env.NOTIFY_PROJECT_ID!,
  }),
});

await notify.putTypes({ defaultLocale: 'en', types }); // every deploy
await notify.putKeys([publicJwk]); // the keys your /api/auth/notify-token signs with
await startRelay(boss, { db, publish: (event) => notify.publish(event) });
```

Add the app on notify's page before its first start
([how](https://github.com/QuarantineAl/notify#setting-it-up)). Until then notify answers 401, and the
events wait in the outbox.

A type's name alone must never tell a secret: notify keeps the names in its counts, and its owner's
page is going to show which types a person was sent, though never the text.

### The daily email

A type with `email: 'digest'` in its `channels` goes in one email a day at most, with what the
person has not read for four hours. It needs two things:

- `email` in `putTypes`: the app's name and address, and the email's fixed words per language
  (`AppEmail`). The lines themselves are the types' in-app titles.
- the person's **confirmed** address as the claim `email` in the token the app signs for
  `X-Notify-Token`. notify remembers it, and the language, when the person reads their list; until
  then nobody is emailed.

Each email has an unsubscribe link that works without a login. In the app, people change the same
switch with `GET` and `PUT /api/notify/v1/me/preferences`: `{ "email": false }`.

When an account is deleted: `await notify.deleteRecipient(sub)` deletes that person's own list. What
others were told about them by name, or about something that is gone, goes with
`deleteNotifications`:

```ts
await notify.deleteNotifications({ hrefPrefix: '/groups/42/', params: { actor: 'Irina' } });
await notify.deleteNotifications({ hrefPrefix: '/groups/42/' }); // the group itself is gone
```

Both only reach what notify has already stored. An event sent a moment before may still be on its
way, so do it a minute later, or twice.

Rows notify refuses for good (an unknown type, params that don't match) get `failed_at` and
`last_error` and are not sent again. Watch for them, and for the oldest unsent row.

Apache-2.0.
