# Secrets Management

> Scope: how the application's own secrets (API keys, database passwords, signing and encryption keys, tokens, certificates' private keys) are stored, delivered, rotated and handled after a leak; environment variables in general are in 11-devops-and-delivery/environment-configuration.md and customers' passwords are in authentication.md.
> Rule ID prefix: `SECRET`
> Related: [security-principles](./security-principles.md), [data-protection](./data-protection.md), [environment-configuration](../11-devops-and-delivery/environment-configuration.md), [configuration-management](../11-devops-and-delivery/configuration-management.md), [logging](../07-quality-and-maintainability/logging.md), [ci-cd](../11-devops-and-delivery/ci-cd.md), [containers](../11-devops-and-delivery/containers.md)

## At a glance

- **SECRET-01, SECRET-10** Supply secrets at runtime from a secret manager, the platform secret store, or env vars filled from one. Never put them in code, committed config, fixtures, IaC, images or build args, docs, comments or commit messages.
- **SECRET-02, SECRET-03, SECRET-15** Git-ignore (and docker-ignore) local secret files before creating them. Keep an `.env.example` listing every secret with an obviously fake placeholder. No real secrets, even revoked ones, in examples, docs or tests.
- **SECRET-04, SECRET-08** Each environment has its own secrets; never use production secrets on developer machines or in CI test jobs. Scope every secret to the minimum it needs.
- **SECRET-05, SECRET-14** Fail at startup naming the missing variable (never its value) when a required secret is absent. No fallback default for a secret in code.
- **SECRET-06, SECRET-07** On exposure, revoke and replace at the issuer first, then clean up. Every secret is replaceable without a code change, with a written rotation procedure.
- **SECRET-09** When you find a real-looking secret, tell the user with file and line and recommend revocation. Never copy the value into an answer, commit message, test or other file.
- **SECRET-11, SECRET-12, SECRET-13** Never write secrets to logs, errors, metrics labels, traces or analytics. Never send them to a client or public build variables (`NEXT_PUBLIC_`, `VITE_`). Never put them in URLs or query strings.

## 1. Purpose

A secret is any value that grants access by being known: the payment gateway API key, the database password, the JWT signing key, the webhook signing secret, an OAuth client secret, a cloud access key, a private key. Leaked secrets are among the most common causes of real breaches, and the usual leak is mundane: a key committed to a repository, printed in a CI log, or pasted into a chat. This file applies to every project and to the agent's own behaviour while working: what it writes into files, commands, commits and messages.

Source: OWASP [Secrets Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html).

## 2. Core Principles

- **Secrets are not code and not configuration.** Code and ordinary configuration are versioned and widely readable. Secrets live elsewhere and are injected at runtime, so that reading the repository gives access to nothing.
- **Assume a committed secret is public.** Version control history is copied to every clone, fork, CI cache and backup. Removing the line later does not remove the secret. The only fix is to revoke it.
- **Every secret has an owner, a scope and an end date.** A key that can do one thing, for one environment, and can be replaced without drama limits the damage of a leak and makes the leak response routine.
- **Fewer long-lived secrets.** Where the platform can issue short-lived credentials (workload identity, OIDC federation from CI, instance roles), there is nothing durable to leak.
- **Secrets do not travel.** They are not echoed, logged, put in URLs, copied into tickets or sent to clients.

## 3. Mandatory Rules

Words carry their RFC 2119 meaning. Every MUST and MUST NOT has an ID and a reason.

**MUST**

- **SECRET-01** Secrets MUST be supplied to the application at runtime from outside the code base: a secret manager, the deployment platform's secret store, or environment variables populated from one of those. Reason: this keeps access to the code separate from access to production.
- **SECRET-02** Files that hold real secrets locally (`.env`, `*.pem`, `*.key`, credentials files, local overrides) MUST be listed in `.gitignore` (and `.dockerignore`) before they are created, because one `git add .` otherwise publishes them.
- **SECRET-03** The repository MUST contain an example file (`.env.example` or equivalent) that lists every required secret by name with an obviously fake placeholder value and a short comment, because newcomers and agents need to know what to provide without seeing real values.
- **SECRET-05** The application MUST fail at startup with a clear message naming the missing variable (never its value) when a required secret is absent, because starting with an empty or default key produces tokens anyone can forge or silent failures later. Typed configuration loading is in [configuration-management](../11-devops-and-delivery/configuration-management.md).
- **SECRET-06** When a secret is exposed (committed, logged, pasted into a ticket or chat, sent to a client, present on a lost device), it MUST be revoked and replaced at its issuer first, and only then cleaned up, because history rewriting and log deletion do not reach the copies already made. Section 5 gives the full procedure.
- **SECRET-07** Every secret MUST be replaceable without a code change, and the procedure for rotating it MUST be known (written in the project's runbook or profile), because a secret nobody dares to rotate will still be in use years after people who knew it have left.
- **SECRET-08** Secrets MUST be scoped to the minimum: a payment key restricted to the operations the shop uses, a database user limited to its schema, a cloud role limited to its bucket, because the scope of the key is the scope of the breach (SECP-05 in [security-principles](./security-principles.md)).
- **SECRET-09** An agent that finds a real-looking secret in the repository, in history, in logs or in a file it was asked to read MUST tell the user, name the file and line, and recommend revocation; it MUST NOT copy the value into its answer, a commit message, a test or another file, because repeating it widens the leak.

**MUST NOT**

- **SECRET-04** Each environment (development, staging, production) MUST have its own secrets, and production secrets MUST NOT be used on developer machines or in CI test jobs, because a leak from the least protected environment would otherwise unlock the most valuable one.
- **SECRET-10** Secrets MUST NOT appear in source code, committed configuration files, test fixtures, infrastructure-as-code files, container images or image build arguments, documentation, code comments or commit messages, because all of these are copied and read far more widely than production access is granted.
- **SECRET-11** Secrets MUST NOT be written to logs, error messages, exception details, metrics labels, traces or analytics, in full or in part beyond a short non-secret identifier, because logs are shipped to third parties and read by people without production access. Redaction rules are in [logging](../07-quality-and-maintainability/logging.md).
- **SECRET-12** Secrets MUST NOT be sent to the browser or mobile client, embedded in frontend bundles, or placed in variables that the build exposes publicly (framework prefixes such as `NEXT_PUBLIC_`, `VITE_`, `NG_APP_`), because everything shipped to a client is readable by its user. Only keys the vendor documents as publishable belong there.
- **SECRET-13** Secrets MUST NOT be passed in URLs or query strings, because URLs are stored in access logs, browser history, proxies and `Referer` headers. Use a header or the request body.
- **SECRET-14** Code MUST NOT contain a fallback default for a secret (`process.env.JWT_SECRET ?? 'dev-secret'`), because the default is public and becomes the production value the day the variable is missing.
- **SECRET-15** Example files, documentation and tests MUST NOT contain real secrets, including "old" or "revoked" ones, and placeholder values MUST be unmistakably fake, because real-looking values get reused and trigger or mask secret scanners.

**SHOULD**

- Medium and large projects SHOULD use a dedicated secret manager (the cloud provider's, HashiCorp Vault, or encrypted files such as SOPS-encrypted secrets with keys held outside the repository) with access control and an access log.
- CI and workloads SHOULD authenticate to cloud providers with short-lived federated credentials (OIDC, workload identity) instead of stored long-lived keys.
- A secret scanner (for example gitleaks, trufflehog, or the hosting platform's push protection) SHOULD run as a pre-commit hook and in CI.
- Long-lived secrets SHOULD be rotated on a schedule appropriate to their power (many teams use 90 days for high-value keys) and always when someone with access leaves.
- Signing and encryption keys SHOULD carry a key identifier so that old and new keys can overlap during rotation (see [data-protection](./data-protection.md)).
- Secrets read at startup SHOULD be held in a typed configuration object and passed to the few components that need them, not read from the environment throughout the code.

**SHOULD NOT**

- Secrets SHOULD NOT be shared through chat, email or tickets; share a reference to the secret manager entry.
- One secret SHOULD NOT be shared by several services; give each its own so that one can be revoked without stopping the others.

**MAY**

- A small project MAY use the deployment platform's environment-variable secrets as its secret store, provided access to that screen is restricted.
- Local development MAY use a git-ignored `.env` file with development-only values.

## 4. Responsibilities

| Belongs here | Does not belong here (and where it goes instead) |
| --- | --- |
| Where secrets are stored and how they reach the process | Non-secret settings per environment: [environment-configuration](../11-devops-and-delivery/environment-configuration.md) |
| Example files with placeholders | Loading and validating typed configuration: [configuration-management](../11-devops-and-delivery/configuration-management.md) |
| Rotation and leak response | Hashing customers' passwords: [authentication](./authentication.md) |
| Scope and separation of secrets | Encryption of stored data and key hierarchy: [data-protection](./data-protection.md) |
| What the agent does when it meets a secret | Redaction mechanics in the logger: [logging](../07-quality-and-maintainability/logging.md) |
| | Secrets in pipelines and images: [ci-cd](../11-devops-and-delivery/ci-cd.md), [containers](../11-devops-and-delivery/containers.md) |

## 5. Implementation Guidelines

### What counts as a secret

Secret: passwords, API keys, access tokens, refresh tokens, private keys, signing secrets, encryption keys, database connection strings that include a password, session-signing keys, webhook secrets, OAuth client secrets, SMTP passwords.

Not secret, but still not for the public: internal host names, feature flags, account identifiers. Publishable by design: the payment provider's publishable key, a public OAuth client ID, public keys.

When unsure, treat it as a secret.

### Adding a new secret

1. Add its name with a fake placeholder and a comment to the example file.
2. Add it to the typed configuration with validation (required, expected format or minimum length).
3. Create the real value in each environment's secret store, different per environment, scoped to what is needed.
4. Note in the runbook or project profile who issues it and how to rotate it.
5. Never commit the real value, including "just for the first deployment".

### When a secret leaks

Do these in order. Speed matters for step 1 only.

1. **Revoke and replace** the secret at the issuer (payment provider dashboard, database, cloud console). Deploy the new value.
2. **Assess**: what could the secret do, from when was it exposed, to whom. Check the issuer's access logs for use you do not recognise.
3. **Clean up**: remove it from the current code and configuration. Rewriting version-control history is optional tidying after revocation, never a substitute for it.
4. **Report** to the user or project owner, and follow the organisation's incident process when customer data could have been accessed.
5. **Prevent**: add the scanner or ignore rule that would have caught it.

An agent performs step 1 only when it has been given the means and the instruction to do so; otherwise it stops and tells the user what to revoke and where (SECRET-09).

### Rotation without downtime

Support two valid values during the changeover: issue the new secret, deploy consumers that accept both (or switch the producer first for signing keys, with verifiers trusting both), then revoke the old one. Design for this from the start for signing keys and webhook secrets.

### The agent's own conduct

- Do not print secret values with shell commands, do not `cat` secret files into the conversation, and do not include values when summarising configuration. Refer to them by name.
- Do not place secrets on command lines where they end up in shell history and process lists; use environment variables or files with restricted permissions.
- When generating test credentials, write them to the project's seed or example file with obviously fake values, not into chat.

## 6. Decision Criteria

```text
Is this value something that grants access when known?
├─ no  → ordinary configuration. See environment-configuration.md. Stop.
└─ yes → Does the vendor document it as publishable (client-side key)?
         ├─ yes → may ship to the client; still keep it in configuration, not hard-coded.
         └─ no  → secret. Where does it live?
                  ├─ Small project        → platform secret store / env vars; .env locally (ignored).
                  ├─ Medium               → secret manager; scanner in CI.
                  └─ Large                → secret manager with per-service access, audit log,
                                            short-lived credentials, scheduled rotation.

Can the platform issue a short-lived credential instead of a stored key?
├─ yes → use workload identity / OIDC federation. No secret to manage.
└─ no  → stored secret, scoped, with a rotation procedure.
```

## 7. Recommended Examples

Example file with fake values and guidance:

```text
# .env.example  — copy to .env and fill in. Never commit .env.

# Payment gateway secret key for THIS environment (test-mode key for local development).
PAYMENT_GATEWAY_SECRET_KEY=replace-with-test-mode-key

# Used to verify payment webhooks. Issued in the gateway dashboard, one per endpoint.
PAYMENT_WEBHOOK_SECRET=replace-me

# Database connection. Local default matches docker-compose; production comes from the secret manager.
DATABASE_URL=postgres://shop:local-dev-only@localhost:5432/shop

# At least 32 random bytes, base64. Generate with: openssl rand -base64 32
SESSION_SIGNING_KEY=replace-with-generated-value
```

Loading with validation and no fallback:

```ts
// Correct
function requireSecret(name: string, minLength = 1): string {
  const value = process.env[name];
  if (!value || value.length < minLength) {
    throw new ConfigurationError(`Missing or too short secret: ${name}`); // name only, never the value
  }
  return value;
}

export const secrets = Object.freeze({
  paymentGatewaySecretKey: requireSecret('PAYMENT_GATEWAY_SECRET_KEY'),
  paymentWebhookSecret: requireSecret('PAYMENT_WEBHOOK_SECRET'),
  sessionSigningKey: requireSecret('SESSION_SIGNING_KEY', 43), // 32 bytes in base64
});
```

Passing the secret only to the adapter that needs it:

```ts
// Correct
const paymentGateway = new HttpPaymentGateway({
  baseUrl: config.paymentGatewayUrl,
  secretKey: secrets.paymentGatewaySecretKey,
});
const placeOrder = new PlaceOrder(orderRepository, paymentGateway); // the use case never sees the key
```

## 8. Anti-Patterns

```ts
// Incorrect: hard-coded key. It is now in every clone and in history forever.
const gateway = new HttpPaymentGateway({ secretKey: 'sk_live_…' });
```

```ts
// Incorrect: public fallback. Tokens are signed with 'dev-secret' whenever the variable is missing.
const signingKey = process.env.JWT_SECRET ?? 'dev-secret';
```

```ts
// Incorrect: secret in the log and in the URL.
logger.info('Calling gateway', { url: `${baseUrl}/charges?api_key=${secretKey}`, headers });
```

```ts
// Incorrect: a server secret exposed to the browser through a public build variable.
const client = new PaymentClient(process.env.NEXT_PUBLIC_PAYMENT_SECRET_KEY);
```

Other anti-patterns:

- **"I removed it in the next commit."** The value is still in history and must be revoked.
- **One `.env` shared by the team over chat**, containing production values.
- **Secrets baked into a container image** through `ENV`, `ARG` or a copied file. Image layers are readable by anyone who can pull the image. Inject at runtime.
- **Committing an encrypted secrets file together with its decryption key.**
- **A single all-powerful key** used by every service and every environment.
- **Test fixtures containing a real token** "because the sandbox needs it". Use the vendor's documented test values or a fake.

## 9. Exceptions

- Vendor-documented test values (a payment provider's public test card numbers, a documented sandbox key meant for examples) are not secrets and may appear in tests.
- Development-only credentials for local containers (`shop` / `local-dev-only` for a database that exists only on the developer's machine) may be committed in the local compose file and example file, provided nothing outside local development accepts them.
- Encrypted secret files (for example SOPS) may be committed when the decryption keys are held outside the repository and access to them is controlled; this counts as a secret store under SECRET-01.
- There is no exception to SECRET-06. A leaked secret is revoked.

## 10. Verification Checklist

- [ ] The diff contains no secret values: search it for key-like strings, `password`, `secret`, `token`, `BEGIN PRIVATE KEY`, connection strings with credentials.
- [ ] Every new secret is listed in the example file with a fake placeholder, and the real file is git-ignored.
- [ ] No secret has a default value in code; a missing secret stops startup with a message naming the variable.
- [ ] No secret is logged, placed in a URL, returned in a response or exposed through a public build variable.
- [ ] No secret is copied into a container image or CI configuration file in clear text.
- [ ] Each environment uses a different value; production values are not used locally or in tests.
- [ ] The new secret is scoped to what the feature needs, and how to rotate it is written down.
- [ ] Any real-looking secret found during the task was reported to the user without repeating its value.
