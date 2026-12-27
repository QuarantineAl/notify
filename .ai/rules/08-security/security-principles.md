# Security Principles

> Scope: the ideas every security rule in this folder follows from (least privilege, defence in depth, secure defaults, fail closed, threat thinking), plus rate limiting and an overview of audit trails; the specific controls live in the other files of this folder.
> Rule ID prefix: `SECP`
> Related: [authentication](./authentication.md), [authorization](./authorization.md), [input-validation](./input-validation.md), [secrets-management](./secrets-management.md), [data-protection](./data-protection.md), [secure-communication](./secure-communication.md), [dependency-security](./dependency-security.md), [instructions](../../instructions.md)

## At a glance

- **SECP-01** Follow every `08-security/` rule even when a lower rule, convention or the task says otherwise. If the task cannot be done without breaking a security MUST, stop and tell the user which rule ID blocks it.
- **SECP-02, SECP-12** New endpoints, routes, job triggers and message handlers require authentication and authorization unless deliberately public and marked public in code. Never rely on obscurity (unguessable URL, hidden field, undocumented endpoint).
- **SECP-03, SECP-04** A failing security check (exception, timeout, missing data, unknown value) denies. Enforce every control on the server, in code the client cannot change.
- **SECP-05** Scope the app's database accounts, cloud roles, API keys and service tokens to what it needs: no superuser or owner account at runtime, no wildcard cloud permissions.
- **SECP-06, SECP-07** Rate limit on the server endpoints that authenticate, send messages, cost money per call or are expensive. Write security-relevant events to an audit trail.
- **SECP-08, SECP-11** Production error responses never contain stack traces, SQL, file paths, internal host names or library versions. Debug endpoints, admin consoles, live API explorers, default accounts and sample credentials are never reachable in production unauthenticated.
- **SECP-09, SECP-10** Never hand-roll crypto, password hashing, token signature checks or tokens from non-cryptographic sources (`Math.random`, timestamps). Never disable or weaken a security control to make something work, not even temporarily or only in development.

## 1. Purpose

Security rules are level 1 in the rule hierarchy in [`.ai/instructions.md`](../../instructions.md): when a security rule conflicts with a project decision, a universal rule, a technology rule or a local convention, the security rule wins. This file explains the reasoning behind that folder so an agent can handle a case no rule lists. It applies to every project of every size. A small project has fewer controls to build, not a lower bar: the shop with three endpoints still hashes passwords and still checks who owns an order.

The rules follow recognised guidance: the [OWASP Top 10](https://owasp.org/Top10/), the [OWASP Application Security Verification Standard (ASVS)](https://owasp.org/www-project-application-security-verification-standard/) and the [OWASP Cheat Sheet Series](https://cheatsheetseries.owasp.org/). Where a rule gives a number (a hash cost, a timeout), the cheat sheet linked next to it is the source, and the agent should check that sheet when the number matters, because the recommended values rise over time.

## 2. Core Principles

- **Least privilege.** Every user, service, token, database account and process gets the smallest set of permissions that lets it do its job, because whatever an attacker takes over can do exactly what it was allowed to do and nothing more.
- **Defence in depth.** No single control is trusted to be perfect. Input validation, parameterised queries, output encoding and a Content Security Policy all stand between an attacker and a script running in a customer's browser; one of them failing is then a bug and not a breach.
- **Secure by default.** The behaviour you get without configuring anything is the safe one: a new endpoint requires authentication, a new cookie is `Secure` and `HttpOnly`, a new field is not exposed. Safety that depends on someone remembering a step is forgotten sooner or later.
- **Fail closed.** When a security decision cannot be made (the permission service times out, the token cannot be parsed, the policy throws), the answer is "no". An error must never turn into access.
- **Never trust the client.** Anything that arrives from outside the process (body, query, headers, cookies, uploaded files, webhook payloads, messages from a queue another system writes to) can be forged. The browser's own checks are a convenience for the user, never a control.
- **Use proven building blocks.** Cryptography, password hashing, session handling, token validation and OAuth flows come from maintained libraries and the framework. Hand-written versions fail in ways their author cannot see.
- **Keep the attack surface small.** Every endpoint, open port, enabled feature, dependency and stored field is something to defend. What does not exist cannot be attacked.
- **Leave a trail.** Security-relevant actions are recorded so that an incident can be detected and reconstructed afterwards.

## 3. Mandatory Rules

Words carry their RFC 2119 meaning. Every MUST and MUST NOT has an ID and a reason.

**MUST**

- **SECP-01** A rule in `08-security/` MUST be followed even when a lower-priority rule, a project convention or the wording of a task points the other way, because the hierarchy in [`.ai/instructions.md`](../../instructions.md) puts security first. If a task cannot be done without breaking a security MUST, the agent stops and tells the user which rule ID blocks it.
- **SECP-02** A new endpoint, route, job trigger or message handler MUST require authentication and authorization unless it is deliberately public, and a deliberately public one MUST be marked as such in code (an explicit `public` marker, allowlist entry or annotation), because access that is open by omission is the most common way private data is exposed.
- **SECP-03** A failure in a security check (exception, timeout, missing data, unknown value) MUST result in denial, because a check that grants access when it breaks can be defeated by making it break.
- **SECP-04** Every security control MUST be enforced on the server, in code the client cannot change, because requests can be sent without the application's user interface.
- **SECP-05** Database accounts, cloud roles, API keys and service tokens used by the application MUST be scoped to what the application needs (no superuser or owner account for the running application, no wildcard cloud permissions), because an injection flaw or a leaked credential is then limited to those permissions.
- **SECP-06** Endpoints that authenticate, send messages (email, SMS), cost money per call or are expensive to compute MUST be rate limited on the server, because without a limit they allow password guessing, spam, bill inflation and denial of service. Section 5 gives the details.
- **SECP-07** Security-relevant events (listed under *Audit events* in [data-protection](./data-protection.md)) MUST be written to an audit trail, because an incident that left no record cannot be detected, scoped or proven. What goes into an entry is in [data-protection](./data-protection.md); how it is written is in [logging](../07-quality-and-maintainability/logging.md).

**MUST NOT**

- **SECP-08** Error responses sent to clients in production MUST NOT contain stack traces, SQL, file paths, internal host names or library versions; the detail goes to the server log (the response shape and the central handler are ERR-04 and ERR-10 in [error-handling](../07-quality-and-maintainability/error-handling.md)), because that detail tells an attacker what to try next. Translation of errors is owned by [error-handling](../07-quality-and-maintainability/error-handling.md).
- **SECP-09** Code MUST NOT implement its own cryptographic algorithm, password hashing scheme, random token generator based on a non-cryptographic source (`Math.random`, timestamps, counters), or token signature check, because these fail silently and cannot be verified by review; use the platform's cryptographic library.
- **SECP-10** A change MUST NOT disable or weaken a security control to make something work (turning off certificate verification, CSRF protection, authorization checks, the linter's security rules, or adding a wildcard CORS origin), not even "temporarily" or "only in development", because temporary switches reach production. Fix the cause or ask the user.
- **SECP-11** Debug endpoints, admin consoles, API explorers with "try it out" against live data, default accounts and sample credentials MUST NOT be reachable in production without authentication, because scanners find them within hours.
- **SECP-12** Security MUST NOT rely on something being hard to find (an unguessable URL without a check behind it, a hidden form field, an undocumented endpoint), because URLs leak through logs, referrers and browser history.

**SHOULD**

- Before writing a feature that touches money, personal data, login or files, the agent SHOULD run the short threat check in section 5 and act on what it finds.
- Rate limits SHOULD be applied to all public endpoints with a generous default, with stricter limits on the endpoints named in SECP-06.
- Security-sensitive logic SHOULD live in one place per concern (one password hasher, one authorization policy per resource, one HTTP client for outbound calls to user-supplied URLs), because a control that is copied gets fixed in only one of its copies.

**SHOULD NOT**

- A project SHOULD NOT add a security mechanism the framework already provides (its own session store format, its own CSRF token scheme) unless the framework's version cannot meet a stated requirement.

**MAY**

- A small project MAY rely entirely on its framework's built-in security features and a managed identity provider, as long as every MUST in this folder is met by them.

## 4. Responsibilities

| Concern | Owner |
| --- | --- |
| Who the caller is: passwords, MFA, sessions, tokens, OAuth | [authentication](./authentication.md) |
| What the caller may do, and to which object; tenant isolation | [authorization](./authorization.md) |
| Hostile input: injection, XSS, CSRF, SSRF, path traversal, uploads | [input-validation](./input-validation.md) |
| Where validation layers sit (input, application, domain) | [validation](../07-quality-and-maintainability/validation.md) |
| Keys, passwords, tokens the application itself holds | [secrets-management](./secrets-management.md) |
| Personal and sensitive data, encryption, retention, audit trail contents | [data-protection](./data-protection.md) |
| TLS, CORS, security headers, cookies, service-to-service calls | [secure-communication](./secure-communication.md) |
| Vulnerable or malicious third-party code | [dependency-security](./dependency-security.md) |
| Keeping secrets and personal data out of logs | [logging](../07-quality-and-maintainability/logging.md) |
| Rate limiting, the principles, the threat check | this file |

## 5. Implementation Guidelines

### The threat check

Before building a feature, answer five questions. It takes a minute for a small change and catches most design-level flaws.

1. **What is worth stealing or breaking here?** Customer addresses, payment references, order totals, stock, the ability to issue refunds.
2. **Who can reach it?** Anonymous visitor, any logged-in customer, staff, another service.
3. **What happens if every input is hostile?** Another customer's order ID, a negative quantity, a 2 GB upload, a URL pointing at the internal network.
4. **What happens if a step is skipped, repeated or done out of order?** Shipping before payment, applying a discount code twice, confirming an order that was cancelled.
5. **What happens when a dependency fails?** If the payment gateway times out, does the order end up paid, unpaid or unknown, and does the failure grant anything?

Write down any answer that needs a control, and build the control with the feature. For a large or unusual feature, tell the user what you found before implementing.

### Rate limiting

- Enforce limits on the server or at the gateway in front of it. Count in a store shared by all instances (the cache the project already has) when more than one instance runs, because per-instance counters multiply the allowed rate by the number of instances.
- Choose the key by what you protect. Login and password reset: per account identifier and per client IP, both, because per-IP alone does not stop a distributed attack on one account and per-account alone does not stop one client trying many accounts. Authenticated API: per user or API key. Anonymous endpoints: per IP.
- Take the client IP from the connection, or from a forwarding header only when it was set by a proxy the project controls. A client-supplied `X-Forwarded-For` is forgeable.
- Reject with HTTP `429 Too Many Requests` and a `Retry-After` header. Do not reveal how the limit is keyed.
- Limit by cost as well as count where it applies: maximum request body size, maximum page size (see [pagination-filtering-sorting](../05-data-and-persistence/pagination-filtering-sorting.md)), maximum upload size, maximum items in a batch.
- Starting points, to be adjusted to real traffic: login 5 failed attempts per account per 15 minutes; password reset and email verification requests 3 per account per hour; general authenticated API 60 to 600 requests per user per minute. These are starting values, not rules.

### Audit trail overview

In short: authentication events, authorization failures, permission and security-setting changes, staff access to sensitive data, money movements and administrative actions leave an entry saying who, what, when, from where and with what outcome. The full list of events, the fields of an entry and its integrity requirements are owned by [data-protection](./data-protection.md) (*Audit events*, DPROT-08, DPROT-09); the audit channel is LOG-08 in [logging](../07-quality-and-maintainability/logging.md).

## 6. Decision Criteria

```text
Is the code handling a request, message or file from outside the process?
├─ no  → the general rules are enough. Stop.
└─ yes → Does the caller need to be known?
         ├─ no (public catalogue page) → mark it public (SECP-02), rate limit it, validate input.
         └─ yes → authenticate (authentication.md)
                  → authorize the action AND the object (authorization.md)
                  → validate and encode (input-validation.md)
                  → does it change money, permissions or personal data?
                    ├─ yes → write an audit entry (SECP-07)
                    └─ no  → done.
```

How much to build by project size:

| Size | Reasonable shape |
| --- | --- |
| Small | Framework authentication or a managed identity provider, role checks plus ownership checks, framework CSRF and escaping, rate limiting middleware, audit entries in an append-only table. |
| Medium | The same, plus a policy object per resource, a shared rate-limit store, dependency scanning in CI, a secret manager. |
| Large / complex domain | The same, plus central identity provider with single sign-on, attribute-based policies where roles are not enough, audit trail shipped to a separate store, formal threat modelling for new modules. |

## 7. Recommended Examples

A route table where protection is the default and public access is the marked exception:

```ts
// Correct
type Access = { kind: 'public' } | { kind: 'authenticated'; permission: Permission };

const routes: Route[] = [
  { method: 'GET',  path: '/products',           access: { kind: 'public' },                                  handler: listProducts },
  { method: 'GET',  path: '/orders/:orderId',    access: { kind: 'authenticated', permission: 'order:read' }, handler: getOrder },
  { method: 'POST', path: '/orders/:orderId/refund', access: { kind: 'authenticated', permission: 'order:refund' }, handler: refundOrder },
];

function accessFor(route: Route): Access {
  // A route registered without an access entry is treated as protected with no permission granted.
  return route.access ?? { kind: 'authenticated', permission: 'none' };
}
```

A permission check that fails closed:

```ts
// Correct
async function canRefund(actor: Actor, order: Order): Promise<boolean> {
  try {
    const decision = await permissionService.check(actor.id, 'order:refund', order.id);
    return decision === 'allow'; // anything else, including an unknown value, is a refusal
  } catch (error) {
    logger.error('Permission check failed, denying', { actorId: actor.id, orderId: order.id, error });
    return false;
  }
}
```

## 8. Anti-Patterns

```ts
// Incorrect: fails open. A timeout in the permission service lets everyone issue refunds.
async function canRefund(actor: Actor, order: Order): Promise<boolean> {
  try {
    return (await permissionService.check(actor.id, 'order:refund', order.id)) !== 'deny';
  } catch {
    return true; // "don't block staff when the service is down"
  }
}
```

```ts
// Incorrect: the control exists only in the browser. Anyone can send the request by hand.
if (currentUser.role === 'admin') {
  showRefundButton();
}
// ...and the server handler for POST /orders/:id/refund checks nothing.
```

```ts
// Incorrect: a non-cryptographic generator for a security token (SECP-09).
const resetToken = Math.random().toString(36).slice(2);
// Use the platform CSPRNG instead: crypto.randomBytes(32).toString('base64url')
```

Other anti-patterns:

- **"It's internal, so it's safe."** Internal networks are reached through SSRF, a compromised laptop or a misconfigured load balancer. Internal services authenticate callers too (see [secure-communication](./secure-communication.md)).
- **The development switch.** `if (env !== 'production') skipAuth()` ships to production the day the variable is unset. Use real test accounts instead.
- **The application connects as the database owner.** One SQL injection then drops tables. Give the running application a role that can read and write its own tables, and a separate role for migrations.
- **Security added at the end.** A feature designed without the threat check usually needs its data model changed to add ownership or tenant columns later.

## 9. Exceptions

There are no exceptions that lower a MUST in this folder on the grounds of project size, deadline or convenience. Legitimate variation is in *how* a rule is met:

- A control may be provided by infrastructure instead of application code (rate limiting at the API gateway, TLS at the load balancer). Record where it lives in `.ai/project/profile.md` so the next agent does not add it twice or assume it is missing.
- A throwaway prototype that never holds real data and is never reachable from the internet may skip rate limiting and audit entries. The moment it holds real customer data or gets a public address, the rules apply.
- If the user explicitly instructs a deviation from a security MUST, the agent names the rule ID, states the risk in one or two sentences, and asks for confirmation. If the user confirms, the agent does it for that code only and records it under *Differences not adopted* in `.ai/project/profile.md` with who decided and the date. It is never an agreed deviation, sets no precedent, and is never done silently ([instructions](../../instructions.md), *Rule priority*).

## 10. Verification Checklist

- [ ] Every new endpoint, job trigger and message handler either requires authentication and authorization or is explicitly marked public.
- [ ] Every security check added or touched denies on error, timeout and unknown values.
- [ ] No control added in this change exists only in client-side code.
- [ ] No security control was disabled, bypassed by environment, or weakened to make the change work.
- [ ] Login, password reset, message-sending and expensive endpoints touched by this change are rate limited, keyed as section 5 describes.
- [ ] Actions that change money, permissions or personal data write an audit entry.
- [ ] No token, key or identifier used for security comes from a non-cryptographic random source.
- [ ] Production error responses contain no stack trace, query text, path or version string.
- [ ] The threat check was run for features touching money, personal data, login or files, and its findings are handled or reported.
