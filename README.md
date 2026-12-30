# notify

One notification service for every app on the Quarantine platform: the
bell and its unread count, live updates in the browser and the phone app,
phone push, and email, with read state shared across web and phone.

Apps decide *who* is told *what*; notify stores, delivers, retries and
tracks. Each organization runs its own copy next to its apps, as a catalog
app of [the platform](https://github.com/QuarantineAl/platform).

The bell, phone push and the daily email are released (0.4.0). The first part
of [the owner's page](#the-owners-page) is built, for 0.5.0: it waits for its
merge and runs nowhere yet. Start here:

- [docs/ROADMAP.md](docs/ROADMAP.md): every step across all repositories,
  in order, with what is done.
- [docs/plans/2026-12-26-notify-service.md](docs/plans/2026-12-26-notify-service.md):
  how this repository is built.
- The design: QuarantineAl/platform
  `docs/superpowers/specs/2026-12-26-notify-design.md`.

## Development

Node 26 (`.nvmrc`) and npm workspaces:

| Folder | What |
|---|---|
| `service/` | The notify service: one image, run as `ROLE=api`, `worker` or `admin` |
| `admin/` | The owner's page: React, built into plain files that `ROLE=admin` serves |
| `packages/client/` | [`@quarantineal/notify-client`](packages/client/README.md): outbox, relay and typed events for an app's back end |
| `packages/react/` | [`@quarantineal/notify-react`](packages/react/README.md): headless hooks for the bell on web and Expo |

```sh
npm ci
npm test                                     # unit tests, every workspace
TEST_DATABASE_URL=postgres://postgres@localhost:5432/postgres npm run test:db   # on a real Postgres 17
npm run lint && npm run typecheck && npm run build
cp service/.env.example service/.env && npm run dev -w notify-service   # http://localhost:3000/v1/health
```

The owner's page is tested in a real browser. That needs the built page, and
Chromium once:

```sh
npx playwright install chromium
npm run build -w notify-admin
TEST_DATABASE_URL=postgres://postgres@localhost:5432/postgres npm run test:browser
```

## Running it

One image, started once per role:

| `ROLE` | What it does |
|---|---|
| `api` | Takes events from apps, and serves people's bell and the public page `/v1/unsubscribe` |
| `worker` | Writes the bell's lines, sends pushes and emails, counts and cleans up. Serves only its health check |
| `admin` | Serves [the owner's page](#the-owners-page), and nothing of `/v1` but the health check |
| `all` | All three in one process, for development and tests |

Every role answers `GET /v1/health`, and brings the database up to date when
it starts.

The variables, with an example of each in
[`service/.env.example`](service/.env.example). `all` needs what the three
roles need, so also `NOTIFY_SETTINGS_KEY` and `NOTIFY_PUBLIC_URL`.

| Variable | Needed by | What |
|---|---|---|
| `DATABASE_HOST`, `DATABASE_NAME`, `DATABASE_USER`, `DATABASE_PASSWORD` | every role | The Postgres database. Optional: `DATABASE_PORT` (5432), `DATABASE_POOL_MAX` (10) |
| `PORT` | optional, every role | Where it listens (3000) |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `OIDC_PROJECT_ID` | `api`, `admin` | notify's own client and project in Zitadel, to check who is asking |
| `NOTIFY_PUBLISHERS` | `api` | Which machine user publishes as which app |
| `NOTIFY_PUBLIC_URL` | `admin`; `worker` for emails | The address people open notify at |
| `NOTIFY_UNSUBSCRIBE_SECRET` | `api` and `worker`, for emails | Signs the unsubscribe links. The same for both, at least 32 characters |
| `NOTIFY_SETTINGS_KEY` | `admin`; `worker` once something is saved on the page | Encrypts what is saved there. The same for both, at least 32 characters |
| `NOTIFY_SETTINGS_KEY_PREVIOUS` | `admin` and `worker`, only while [changing the key](#changing-the-key) | The old key |
| `NOTIFY_SMTP_*` | optional, `worker` | A mail account, if it isn't entered on the page |
| `NOTIFY_EXPO_ACCESS_TOKEN` | optional, `worker` | The token for phone pushes, if it isn't entered on the page |

**Don't start 0.5.0 for the first time during the nightly database backup.** It
changes a table the backup is reading, so it waits until the backup is done.
Until then every new event waits too, and fails after 10 seconds with a 500.
When as many wait as there are connections (`DATABASE_POOL_MAX`), the bell
fails as well. Events in the outbox of `@quarantineal/notify-client` are sent
later. An app that calls the API directly must send them again itself.

## The owner's page

*Overview* says whether the bell, push and email work, and if not, why. In
*Settings* the owner enters the mail account and the Expo token, tests them,
and sees who changed what. A change counts from the next email or push on,
without a restart.

- What is saved on the page wins over the variables. *Remove* goes back to
  them.
- The mail password and the token are encrypted in the database, and the page
  never shows them again.
- After you change a *variable*, an old "failing" stays until the next send
  or test. *Send me a test* or *Check it* clears it at once if it works.

### The login proxy it needs

The page has no login form. Put a login proxy, such as oauth2-proxy, in front
of `ROLE=admin`, and give no other way in from outside. The proxy must:

1. Sign people in at Zitadel with notify's own client, the one in
   `OIDC_CLIENT_ID`.
2. Send their ID token with every request, as `Authorization: Bearer <token>`,
   and strip any `Authorization` header the browser sent itself.
3. Pass on `Origin` and `Content-Type` as they are. Changes are only taken
   from the address in `NOTIFY_PUBLIC_URL`, so that must be the page's address.
4. Answer the two addresses the page links to. oauth2-proxy has them already:
   `/oauth2/start?rd=<path>` signs in and comes back to that path, and
   `/oauth2/sign_out` signs out.

`/v1/unsubscribe` on the same address must go to `ROLE=api` instead, without a
login: people open it from an email.

In Zitadel, the people who may use the page need the role `notify:admin` in
notify's project. The ID token must hold their roles, and their confirmed
email address for *Send me a test*, which goes only there. Taking the role
away counts once the person's ID token runs out or they sign in again, so let
ID tokens live 12 hours at most.

notify checks the token itself on every request, with Zitadel's public keys,
so `ROLE=admin` must be able to reach `OIDC_ISSUER`. It ignores headers that
only name a person, such as `X-Forwarded-Email`: anyone on the same network
could send one.

### Changing the key

1. Make a new key, for example with `openssl rand -hex 32`. For both `admin`
   and `worker`, put it in `NOTIFY_SETTINGS_KEY` and the old one in
   `NOTIFY_SETTINGS_KEY_PREVIOUS`.
2. Start both again with the new values. Only restarting a container keeps its
   old variables: it has to be made anew. The worker then encrypts what is
   saved again, with the new key.
3. If something was saved on the page in between, restart the worker once
   more. Not sure? Do it, it does no harm.
4. Look at what the worker logged at its last start. It is safe to go on when
   there is a line like `Email: on (page), push: on (page)`, neither of the two
   says `unreadable`, and no line says `Saved secrets could not be encrypted
   with the new key`. With `unreadable`, `PREVIOUS` is wrong or missing: keep
   the old key, correct `PREVIOUS` and go back to step 2. With the other line,
   solve what it says and start the worker again.
5. Only now remove `NOTIFY_SETTINGS_KEY_PREVIOUS`, and start both again with
   the new values.

If the old key goes too early, the page says "The saved secret can't be
opened" and that channel stops sending. Put the old key back as `PREVIOUS`
and start again at step 2, or enter the password or token again. If the key
is lost, only entering them again helps.

### Naming a type

**A type's name alone must never tell a secret.** notify doesn't treat it as
one: it keeps the name in its counts per day, and the owner's page is going to
show which types a person was sent, though never the text. `gift.reserved` is
fine if it only goes to people who chose to know. `surprise-party.planned`,
sent to the person it is for, is not.

## Releasing

The image and both packages share one version. Bump `version` in `service/package.json`,
`admin/package.json`, `packages/client/package.json` and `packages/react/package.json`, and in
the lock file, merge, then push a tag
`vX.Y.Z` on `main`. `.github/workflows/release.yml` pushes `ghcr.io/quarantineal/notify:X.Y.Z`
(and `:X.Y`) and publishes both packages to GitHub Packages with the workflow's own token
(ADR 0004). Nothing to set up.

To install the packages, point the scope at GitHub Packages and give npm a token that may read
packages (`GITHUB_TOKEN` with `packages: read` in Actions, a personal token with `read:packages`
elsewhere):

```ini
# .npmrc
@quarantineal:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${NODE_AUTH_TOKEN}
```

Coding agents and people follow the engineering standards in `.ai/`
(start with `.ai/instructions.md`); this project's stack, commands and
decisions are in `.ai/project/profile.md`.
