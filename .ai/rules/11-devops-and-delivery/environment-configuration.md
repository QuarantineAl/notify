# Environment Configuration

> Scope: which environments exist, how they stay alike, and how environment variables are named, documented and supplied; loading and validating them in code is owned by configuration-management, and secret handling by secrets-management.
> Rule ID prefix: `ENV`
> Related: [configuration-management](./configuration-management.md), [secrets-management](../08-security/secrets-management.md), [data-protection](../08-security/data-protection.md), [ci-cd](./ci-cd.md), [deployment](./deployment.md), [containers](./containers.md)

## At a glance

- **ENV-01** Deploy the same build artifact to every environment. All differences arrive as configuration at deploy or start time.
- **ENV-02** Each environment has its own database, storage, queues and credentials.
- **ENV-03** List every variable the app reads in a committed `.env.example` (or equivalent) with a description and a safe placeholder, never a real value.
- **ENV-04** A variable required in production has no default pointing at a real resource or weakening security. The app refuses to start without it.
- **ENV-05, ENV-07** Never commit files with real values (`.env`, `.env.production`); keep them in `.gitignore`. No secrets in variables exposed to browser or mobile bundles.
- **ENV-06** Never branch business behaviour on the environment name (`if (env === 'production')`). Use a named setting such as `EMAIL_DELIVERY=log|smtp`.
- **ENV-08** Never copy production data to a lower environment unless personal and payment data are removed or anonymised first.
- **ENV-09** Non-production environments never reach production side effects: no live payment keys, real customer email or SMS, or production webhooks. Use sandboxes and a mail catcher.

## 1. Purpose

An application runs in several places: a developer's machine, automated tests, perhaps a staging copy, and production. This file defines what those environments are, what may differ between them, and how the differences are supplied through environment variables. It prevents "works on staging, breaks in production" and prevents a development process from touching production data. It applies to every deployed project.

## 2. Core Principles

- **One build, many environments.** The same artifact runs everywhere. Only configuration changes. If the code differs per environment, what you tested is not what you ship.
- **Configuration is everything that varies between deploys; code is everything that does not.** URLs, credentials, limits and toggles are configuration. Business rules are code.
- **Parity catches bugs early.** The closer staging is to production (same database engine and version, same runtime, same way of running), the fewer surprises on release.
- **Environments are isolated.** Each has its own data and its own credentials. A mistake in one cannot reach another.
- **Have as few environments as the project needs.** Every environment costs money and drifts unless someone maintains it.

## 3. Mandatory Rules

**MUST**

- **ENV-01** The same build artifact (image, package, bundle) MUST be deployable to every environment, with all differences supplied as configuration at deploy or start time, because rebuilding per environment means production runs something that was never tested.
- **ENV-02** Each environment MUST have its own database, storage, queues and credentials, because a shared resource lets a test run or a bug in development change or leak production data.
- **ENV-03** Every environment variable the application reads MUST be listed in a committed example file (`.env.example` or the ecosystem's equivalent) with a description and a safe placeholder, never a real value, because otherwise a new developer or a new environment discovers missing variables one crash at a time.

**MUST NOT**

- **ENV-04** A variable that is required in production MUST NOT have a default that points at a real resource or weakens security, and the application MUST refuse to start without it (CONFIG-01 in [configuration-management](./configuration-management.md)). A silent default such as "no value means localhost database" or "no value means debug on" turns a deployment typo into an incident.
- **ENV-05** Files containing real environment values (`.env`, `.env.production`, local overrides) MUST NOT be committed, and MUST be in `.gitignore`, because the repository's history then holds credentials forever. Secret storage is defined in [secrets-management](../08-security/secrets-management.md).
- **ENV-06** Application code MUST NOT branch business behaviour on the environment's name (`if (env === 'production')`), because that path is by definition untested before production. Use a named setting for the specific behaviour (`PAYMENT_GATEWAY_URL`, `EMAIL_DELIVERY=log|smtp`) so every environment can exercise both values.
- **ENV-07** Variables exposed to browser or mobile bundles MUST NOT contain secrets, because everything in a client bundle is public. Only values that are safe to publish get the client-exposure prefix of the build tool.
- **ENV-08** Production data MUST NOT be copied into a lower environment unless personal and payment data are removed or anonymised first, because lower environments have weaker access control. See [data-protection](../08-security/data-protection.md).
- **ENV-09** Non-production environments MUST NOT be able to reach production side effects: no live payment keys, no real customer email or SMS delivery, no production webhooks. Use the provider's sandbox and a mail catcher. A test order must never charge a real card or email a real customer.

**SHOULD**

- Staging SHOULD match production in everything that affects behaviour: runtime version, database engine and major version, operating system image, process model, feature flag defaults. It MAY be smaller in capacity.
- Local development SHOULD use the same database engine as production, usually in a container, not a lighter substitute.
- Variable names SHOULD be `UPPER_SNAKE_CASE`, grouped by a prefix for the thing they configure (`DATABASE_URL`, `DATABASE_POOL_MAX`, `PAYMENT_GATEWAY_API_KEY`), with the unit in the name where there is one (`HTTP_TIMEOUT_MS`).
- Booleans SHOULD accept only `true` and `false`, and be named for what they enable.
- The environment name SHOULD be available as one variable (`APP_ENV`) for labelling logs and telemetry only.

**SHOULD NOT**

- A project SHOULD NOT create an environment nobody deploys to regularly. An environment that is weeks behind tests nothing.
- Settings that never differ between environments SHOULD NOT be environment variables. Make them constants.

**MAY**

- A small project MAY run with two environments (local and production) when the criteria in section 6 hold.
- Per-pull-request preview environments MAY replace a shared staging environment.

## 4. Responsibilities

| Belongs here | Does not belong here (and where it goes instead) |
| --- | --- |
| Which environments exist and what each is for | Parsing and validating variables in code → [configuration-management](./configuration-management.md) |
| What may and may not differ between them | Storing, rotating and injecting secrets → [secrets-management](../08-security/secrets-management.md) |
| Naming and documenting environment variables | Feature flags → [configuration-management](./configuration-management.md) |
| Isolation of data and credentials | Promotion through environments → [ci-cd](./ci-cd.md), [deployment](./deployment.md) |

## 5. Implementation Guidelines

**The standard environments**

| Environment | Purpose | Data | External services |
| --- | --- | --- | --- |
| Local / development | Writing and debugging code | Seed or generated data | Sandboxes, fakes, mail catcher |
| Test (CI) | Automated tests; created and destroyed per run | Fixtures | Fakes or sandboxes |
| Staging | Final check of the exact artifact before production; migration rehearsal | Anonymised or synthetic, production-like in volume where performance matters | Sandboxes |
| Production | Real users | Real | Live |

**What may differ**: URLs and hostnames, credentials, capacity (instance count, pool sizes), log level, sampling rates, feature flag values. **What must not differ**: the artifact, runtime and database versions, the database schema (after migrations), the process model.

**Example file.** Keep it next to the code and update it in the same change that adds a variable:

```dotenv
# .env.example  (committed; placeholders only)

# Environment label for logs and telemetry: development | staging | production
APP_ENV=development

# PostgreSQL connection string. Required.
DATABASE_URL=postgres://shop:shop@localhost:5432/shop_dev
# Maximum connections per instance. Optional, default 10.
DATABASE_POOL_MAX=10

# Payment provider. Use the sandbox URL and a test key outside production. Required.
PAYMENT_GATEWAY_URL=https://sandbox.payments.example
PAYMENT_GATEWAY_API_KEY=replace-me

# How email is delivered: log (print to console) | smtp. Required.
EMAIL_DELIVERY=log
```

**Where values come from.** Locally: an uncommitted `.env` file loaded by the framework or tooling. In deployed environments: the platform's environment or secret injection, never a file baked into the artifact. Precedence, highest first: real process environment, then a local `.env`, then defaults in code.

**Adding a variable.** In one change: add it to the typed configuration with validation, add it to the example file, set it in every deployed environment (or note in the change description that it must be set before deploy), and mention it in the deploy notes if it is required.

## 6. Decision Criteria

How many environments?

```text
Is the application deployed for real users?
├─ no  → local only (plus CI). Stop.
└─ yes → local + CI + production are the minimum.
         Add staging when any of these is true:
         - a failed deploy or migration costs real money or trust;
         - more than one person or team releases;
         - there are external integrations that need end-to-end checking;
         - someone other than the developers must approve a change before release.
         None true (small internal tool, easy rollback)? → production with good
         rollback and feature flags is enough. Record that choice in the profile.
         Add further environments (UAT, performance) only for a named, recurring
         need, with an owner.
```

Environment variable, or something else?

```text
Does the value differ between environments or deploys?
├─ no  → constant in code.
└─ yes → Is it a secret?
         ├─ yes → secret store, injected as an environment variable or file
         │        (secrets-management.md).
         └─ no  → Must it change without a redeploy, per user or gradually?
                  ├─ yes → feature flag or runtime setting (configuration-management.md).
                  └─ no  → environment variable.
```

## 7. Recommended Examples

```ts
// Correct: behaviour is chosen by a named setting, so any environment can run either branch.
function createEmailSender(config: AppConfig): EmailSender {
  return config.email.delivery === 'smtp'
    ? new SmtpEmailSender(config.email.smtp)
    : new LoggingEmailSender(logger);
}
```

Staging can set `EMAIL_DELIVERY=smtp` against a mail catcher and test the real code path before production does.

```text
# Correct: one artifact, promoted.
build  → shop-api@sha256:4f2a…           (built once from commit 9c1e7d2)
deploy → staging     with staging config
deploy → production  with production config   (same digest)
```

## 8. Anti-Patterns

```ts
// Incorrect: behaviour keyed on the environment name.
if (process.env.NODE_ENV === 'production') {
  await paymentGateway.capture(order);
} else {
  order.markPaid(); // "skip payments outside prod"
}
```

Violates ENV-06. The capture path runs for the first time with a real customer. Point lower environments at the gateway's sandbox instead.

```ts
// Incorrect: unsafe defaults.
const databaseUrl = process.env.DATABASE_URL ?? 'postgres://admin:admin@prod-db.internal/shop';
const debug = process.env.DEBUG !== 'false'; // on unless someone remembers to turn it off
```

Violates ENV-04. A missing variable in a new environment connects to production or exposes debug output.

Other anti-patterns:

- **A build per environment** (`build:staging`, `build:prod`) that bakes API URLs into the artifact (ENV-01). For client bundles that must embed public values at build time, see section 9.
- **Shared database between staging and production** "to test with real data" (ENV-02, ENV-08).
- **`.env` committed "just for the team"** (ENV-05).
- **A payment API key under a client-exposed prefix**, shipped to every browser (ENV-07).
- **Undocumented variables** found only by reading the code (ENV-03).
- **Five environments for a three-person project**, four of them stale.

## 9. Exceptions

- Client-side bundles in some tools inline public variables at build time. Prefer runtime injection (a config endpoint or a small generated file); if the tool cannot, a per-environment build of the client is acceptable provided the server artifact is still single-build and the values are public. Record this with ENV-01 in `.ai/project/profile.md`.
- Framework-defined mode variables (`NODE_ENV`, `ASPNETCORE_ENVIRONMENT`, `APP_ENV`, Spring profiles) may switch framework and tooling behaviour such as optimisation, error page detail and log format. ENV-06 forbids hanging business behaviour on them.
- A debugging session may copy a narrowly selected, anonymised production record set into a lower environment.

## 10. Verification Checklist

- [ ] Every variable added in the change is in the example file with a description and a placeholder.
- [ ] No real value or secret is in any committed file; `.env*` files with values are ignored by version control.
- [ ] No new code branches business behaviour on the environment name.
- [ ] Required variables have no fallback to a real resource; the app fails at startup without them.
- [ ] No secret sits under a client-exposed variable prefix.
- [ ] Non-production configuration points at sandboxes and cannot email, charge or notify real customers.
- [ ] The change description lists variables that must be set before deploying.
