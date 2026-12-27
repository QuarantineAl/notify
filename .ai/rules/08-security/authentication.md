# Authentication

> Scope: proving who the caller is (password storage and policy, MFA, sessions, JWTs, OAuth 2 / OpenID Connect, account enumeration, brute-force protection); what the caller may then do is in authorization.md, and cookie flags are in secure-communication.md.
> Rule ID prefix: `AUTHN`
> Related: [security-principles](./security-principles.md), [authorization](./authorization.md), [secure-communication](./secure-communication.md), [secrets-management](./secrets-management.md), [logging](../07-quality-and-maintainability/logging.md)

## At a glance

- **AUTHN-01, AUTHN-02** Store passwords only as a slow hash with a unique random salt: Argon2id, else scrypt; bcrypt only where already used; PBKDF2 only for FIPS-140. Keep algorithm and parameters in the stored string and rehash at login when they are below current config.
- **AUTHN-03, AUTHN-04** Compare passwords, tokens and codes with the library verify or a constant-time compare. Generate session IDs, reset and verification tokens, API keys and MFA recovery codes with a CSPRNG, at least 128 bits.
- **AUTHN-05, AUTHN-06, AUTHN-07** New session ID at login and every privilege change, old one invalidated. Logout invalidates on the server; password change or reset ends all other sessions and refresh tokens. Enforce idle and absolute timeouts on the server.
- **AUTHN-08, AUTHN-17** Verify JWTs with an algorithm allowlist from your config (never `none`, no MAC and public-key mix per key); check `exp`, `iss`, `aud` every request. Never take key or algorithm from the token (`alg`, `jwk`, `jku`, `x5u`, `x5c`, unvalidated `kid`).
- **AUTHN-09, AUTHN-19** Access tokens are short-lived and a login can be ended before expiry (revocable refresh tokens, token ID denylist or per-account token version). No secrets or personal data in a JWT payload beyond the identifiers authorization needs.
- **AUTHN-10, AUTHN-11** Login, registration, recovery and email verification give the same message, status and comparable timing whether or not the account exists. Throttle failed logins per account and per client address, with delay or lockout that grows.
- **AUTHN-12** Password reset tokens are single-use, expire within a short time (one hour or less is a good default), are stored hashed and are sent only to the address already on the account.
- **AUTHN-13, AUTHN-16** OAuth 2 / OIDC via an established IdP or maintained library: auth code with PKCE for every client that logs users in, exact-match redirect URIs, validate `state` (and `nonce`). Never use the implicit or resource owner password credentials flow.
- **AUTHN-15, AUTHN-18** Never store passwords in plain text, reversibly or with a general-purpose hash. Never put passwords, session IDs, tokens or MFA secrets in logs, errors, URLs or analytics. No session IDs or tokens in web storage when a cookie option exists.
- **AUTHN-14, AUTHN-20** Admin and staff accounts require a second factor. The password policy never caps length below 64, forbids character types or silently truncates (reject over bcrypt's 72 bytes with an error).

## 1. Purpose

Authentication answers one question: who is making this request? Mistakes here hand an attacker a real customer's identity, after which every other control works in the attacker's favour. This file applies to any project that has accounts, sessions, API keys or tokens. Its first message is to build as little of this as possible: use the framework's authentication module or an established identity provider, and use the rules below to configure and review it.

Sources: OWASP [Authentication](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html), [Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html), [Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html), [Multifactor Authentication](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html), [JSON Web Token](https://cheatsheetseries.owasp.org/cheatsheets/JSON_Web_Token_Cheat_Sheet.html), [Forgot Password](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html) and [OAuth 2.0](https://cheatsheetseries.owasp.org/cheatsheets/OAuth2_Cheat_Sheet.html) cheat sheets, and [RFC 9700](https://www.rfc-editor.org/rfc/rfc9700) (OAuth 2.0 security best current practice).

## 2. Core Principles

- **Do not hand-roll.** Password hashing, session handling, token validation and OAuth flows are solved problems with subtle failure modes. The framework's module or a certified library has been attacked and fixed for years; new code has not.
- **A stolen database must not be a stolen password list.** Passwords are stored only as slow, salted, one-way hashes, so that reading the `customers` table does not reveal what customers typed.
- **A credential is only as good as its lifetime and its revocability.** Sessions and tokens expire, and there is a way to end them early when a customer logs out, changes password or reports a stolen device.
- **Say nothing useful to a guesser.** Login, registration and recovery respond the same way whether or not the account exists, and guessing is slowed until it is not worth doing.
- **Passwords alone are weak.** A second factor stops most account takeovers, so it is offered to everyone and required where the damage would be large.

## 3. Mandatory Rules

Words carry their RFC 2119 meaning. Every MUST and MUST NOT has an ID and a reason.

**MUST**

- **AUTHN-01** Passwords MUST be stored only as the output of a password hashing function designed to be slow, with a unique random salt per password: Argon2id first; scrypt when Argon2id is not available; bcrypt only in existing systems that already use it; PBKDF2 only when FIPS-140 compliance is required. Minimum parameters are in section 5. Reason: fast hashes (MD5, SHA-1, SHA-256, even salted) are cracked at billions of guesses per second on commodity hardware.
- **AUTHN-02** The hash MUST be stored together with its algorithm and parameters (the library's encoded string, for example the PHC format `$argon2id$v=19$m=19456,t=2,p=1$…`), and login MUST rehash with current parameters when the stored ones are below the current configuration, because otherwise costs can never be raised and old algorithms can never be retired.
- **AUTHN-03** Password, token and code comparisons MUST use the library's verify function or a constant-time comparison, because ordinary string comparison leaks how many leading characters matched through response time.
- **AUTHN-04** Session identifiers, password reset tokens, email verification tokens, API keys and MFA recovery codes MUST be generated by a cryptographically secure random generator with at least 128 bits of randomness, because a predictable token is the same as no token.
- **AUTHN-05** A new session identifier MUST be issued at login and at every privilege change (password change, MFA step completed, switching to an admin role), and the old one invalidated, because an identifier fixed by an attacker before login would otherwise become an authenticated session (session fixation).
- **AUTHN-06** Logout MUST invalidate the session or refresh token on the server, and a password change or reset MUST invalidate all other sessions and refresh tokens of that account, because clearing the cookie in the browser does not stop a copy of it from working.
- **AUTHN-07** Sessions MUST have an idle timeout and an absolute timeout, both enforced on the server, because an unattended or stolen session otherwise stays valid indefinitely. Values are in section 5.
- **AUTHN-08** A service that accepts JWTs MUST verify the signature with an algorithm fixed in its own configuration (an explicit allowlist holding the algorithm its issuer actually uses, such as `['ES384']`; never `none`, and never a mix of MAC and public-key algorithms for one key), and MUST validate `exp`, `iss` and `aud` on every request, because a token whose header chooses the algorithm (`none`, or `HS256` signed with the public key) or that was issued for another service is forged or replayed trivially.
- **AUTHN-09** Access tokens MUST be short-lived, and there MUST be a way to end a login before the token would expire by itself (server-side refresh tokens that can be revoked, a denylist of token IDs, or a per-account token version checked on each request), because a signed token cannot otherwise be taken back from a thief.
- **AUTHN-10** Login, registration, password recovery and email verification MUST respond with the same message, the same HTTP status and comparable timing whether or not the account exists, because a difference lets an attacker list which email addresses are customers. Section 7 shows how.
- **AUTHN-11** Failed logins MUST be throttled per account and per client address, with delay or temporary lockout that grows with repeated failures, because online guessing and credential stuffing depend on unlimited attempts. See SECP-06 in [security-principles](./security-principles.md).
- **AUTHN-12** Password reset tokens MUST be single-use, expire within a short time (one hour or less is a good default), be stored hashed, and be delivered only to the address already on the account, because the reset flow is a second way to log in and is attacked as often as the first.
- **AUTHN-13** OAuth 2 and OpenID Connect MUST be implemented with an established identity provider or a maintained, widely used library for the platform, using the authorization code flow with PKCE for every client that logs users in, exact-match redirect URIs, and validation of `state` (and `nonce` for OpenID Connect), because the protocols have many security-critical details and the older flows leak tokens.
- **AUTHN-14** Authentication for administrative and staff accounts (anyone who can see other customers' data, issue refunds or change permissions) MUST require a second factor, because one phished staff password otherwise exposes every customer.

**MUST NOT**

- **AUTHN-15** Passwords MUST NOT be stored in plain text, with reversible encryption, or with a general-purpose hash; and passwords, session identifiers, tokens and MFA secrets MUST NOT be written to logs, error messages, URLs or analytics, because every one of those places is read by more people and systems than the credential store. See [logging](../07-quality-and-maintainability/logging.md).
- **AUTHN-16** The OAuth implicit flow and the resource owner password credentials flow MUST NOT be used, because both are removed from current OAuth guidance ([RFC 9700](https://www.rfc-editor.org/rfc/rfc9700)): the first exposes tokens in URLs, the second gives the client the user's password.
- **AUTHN-17** A JWT verifier MUST NOT take the verification key or algorithm from the token itself (`alg`, `jwk`, `jku`, `x5u`, `x5c` headers, or a `kid` used in a file path or query without validation), because the attacker writes the token.
- **AUTHN-18** Browser applications MUST NOT keep session identifiers, access tokens or refresh tokens in `localStorage` or `sessionStorage` when a cookie-based option exists, because any script running on the page, including an injected one, can read them. Use an `HttpOnly` cookie (see [secure-communication](./secure-communication.md)).
- **AUTHN-19** A JWT payload MUST NOT contain secrets or personal data beyond the identifiers needed for authorization, because the payload is only encoded, not encrypted, and anyone holding the token can read it.
- **AUTHN-20** The password policy MUST NOT cap length below 64 characters, forbid character types, or silently truncate, because those limits weaken passphrases and password managers. (A hard upper limit such as 128 characters to prevent denial of service is fine; bcrypt's 72-byte limit must be enforced with an error, not by truncation.)

**SHOULD**

- A new project SHOULD delegate login to an identity provider (the organisation's own, or a managed one) through OpenID Connect instead of storing passwords at all.
- Minimum password length SHOULD be 8 characters when MFA is enabled for the account and 15 when it is not, with no composition rules, following the OWASP Authentication cheat sheet.
- New and changed passwords SHOULD be checked against a list of breached and common passwords.
- MFA SHOULD be offered to every customer. Preferred factors, strongest first: passkeys / WebAuthn, authenticator app (TOTP), then email or SMS codes only as a fallback.
- Sensitive actions (changing email, password, payout details, deleting the account) SHOULD require recent re-authentication.
- Access tokens SHOULD live 15 minutes or less; refresh tokens SHOULD be rotated on every use, with reuse of an old refresh token treated as theft and ending the whole login.
- Services that verify tokens issued elsewhere SHOULD use public-key signatures and fetch keys from the issuer's published key set (`jwks_uri`), so that only the issuer can sign. The verifier accepts the algorithm its issuer uses; when you choose the algorithm for an issuer you run, check the current rating in the OWASP JSON Web Token cheat sheet first (see section 5).

**SHOULD NOT**

- Passwords SHOULD NOT be forced to change periodically; change them when there is evidence of compromise.
- A project SHOULD NOT choose JWTs for a single web application with one backend; a server-side session is simpler and can be revoked immediately. See section 6.
- Security questions SHOULD NOT be used for recovery, because the answers are guessable or public.

**MAY**

- A pepper (a secret key applied with HMAC, kept in the secret manager and not in the database) MAY be added to password hashing as defence in depth.
- CAPTCHA MAY be shown after repeated failures as an additional brake; it does not replace AUTHN-11.

## 4. Responsibilities

| Belongs to authentication | Does not belong here (and where it goes instead) |
| --- | --- |
| Verifying credentials and issuing a session or token | Deciding whether the customer may read order 4812: [authorization](./authorization.md) |
| Establishing the authenticated identity for the request (customer ID, tenant ID, roles) | Business rules about accounts (credit limits, loyalty tiers): the domain |
| Password hashing, reset, MFA enrolment and verification | Cookie attributes, TLS, CORS: [secure-communication](./secure-communication.md) |
| Session lifetime and revocation | Storing the signing keys and client secrets: [secrets-management](./secrets-management.md) |
| Throttling login attempts | General rate limiting: [security-principles](./security-principles.md) |

Authentication runs once at the edge of the request (middleware, guard, filter) and hands the rest of the code a typed identity. Services and use cases receive that identity as a parameter; they do not parse headers or cookies themselves. See [middleware](../03-components-and-responsibilities/middleware.md).

## 5. Implementation Guidelines

### Password hashing parameters

Minimums from the OWASP Password Storage cheat sheet at the time of writing. Check the sheet before fixing values in a new project, and benchmark on production-like hardware: aim for a verification that takes a noticeable fraction of a second.

| Algorithm | When | Minimum configuration |
| --- | --- | --- |
| Argon2id | Default for new systems | 19 MiB memory (`m=19456`), 2 iterations (`t=2`), parallelism 1 (`p=1`). Equivalent: 46 MiB with `t=1`, or 12 MiB with `t=3`. |
| scrypt | Argon2id not available | `N=2^17` (128 MiB), `r=8`, `p=1`. |
| bcrypt | Existing systems already on it | Work factor 10 or more. Input limited to 72 bytes: reject longer passwords with a clear error. |
| PBKDF2 | FIPS-140 required | PBKDF2-HMAC-SHA256 with 600,000 iterations or more; PBKDF2-HMAC-SHA512 with 220,000 or more. |

Salts are generated by the library, one per password, and stored inside the encoded hash. Migrating from an old scheme: verify with the old one at login, then store a new hash (AUTHN-02); for accounts that never log in, wrap the old hash in the new algorithm or expire the password.

### Sessions

- Use the framework's session mechanism. Store session data on the server (database, cache); the cookie carries only the random identifier.
- Timeouts depend on what the session can do. Starting points from the OWASP Session Management cheat sheet: idle timeout 15 to 30 minutes for ordinary applications and 2 to 5 minutes for high-value ones (banking-grade); absolute timeout 4 to 8 hours for a working-day application. A consumer shop may choose a longer "remember me" login for browsing, as long as checkout changes, address changes and payment actions require recent authentication.
- Reject any session identifier the server did not issue.
- Cookie attributes (`Secure`, `HttpOnly`, `SameSite`, `__Host-` prefix) are specified in [secure-communication](./secure-communication.md), rule SCOMM-07.

### JWTs

- Decide the algorithm once, in configuration, and pass it to the verify call as an allowlist.
- Symmetric signing (HS256) only when the issuer and the verifier are the same service; the key is at least as long as the MAC output (256 bits for HS256), comes from a CSPRNG, is never a password, and lives in the secret manager. Otherwise public-key signatures.
- Choosing a public-key algorithm for an issuer you run: the OWASP cheat sheet's ratings have changed over time. As checked on 2026-12-09 it prefers ES384 (or PS256 as a fallback) among the classical algorithms, rates RS256, ES256 and EdDSA as not recommended for new systems, and points to ML-DSA for post-quantum migration. Many identity providers still issue RS256; a verifier pins whatever its issuer publishes (AUTHN-08) and does not get to choose.
- A system that issues more than one kind of JWT (access token, password-reset token, logout token) keeps them from being accepted in each other's place: an explicit `typ` header per kind that the verifier checks, or separate keys or audiences.
- A denylist is keyed by `jti` together with `iss`, never by the raw token or a hash of it, because the same token can be re-encoded to a different string.
- Required claims: `iss`, `aud`, `exp`, `iat`, `sub`, and `jti` when a denylist is used. Allow at most a minute or two of clock skew.
- Browser clients: deliver the token in an `HttpOnly`, `Secure`, `SameSite` cookie, and apply CSRF protection (see [input-validation](./input-validation.md)). Mobile and server clients: platform secure storage (Keychain, Keystore) or the secret manager.
- Key rotation: publish keys with a `kid`, accept the old and new key during the overlap, select the key by looking the `kid` up in your own trusted key set.

### OAuth 2 / OpenID Connect

- The application is either a *client* of an identity provider (most projects) or a *resource server* that validates tokens. It should almost never be its own authorization server; if the project needs one, deploy an established product.
- Validate the ID token as in AUTHN-08, and check `nonce`. Use the `sub` claim plus issuer as the stable user key, not the email.
- Request the narrowest scopes. Store provider refresh tokens encrypted (see [data-protection](./data-protection.md)).

## 6. Decision Criteria

```text
Does the project need to log users in?
├─ An identity provider is available (company SSO, managed service)
│    → OpenID Connect, authorization code + PKCE, via a maintained library. No password storage.
└─ The project must hold its own credentials
     → framework authentication module, Argon2id, MFA available.

How does the browser or client stay logged in?
├─ One web application, one backend (server-rendered or SPA on the same site)
│    → server-side session, HttpOnly cookie. Stop.
├─ Mobile app or third-party API clients
│    → short-lived access token + rotating, revocable refresh token.
└─ Several services must verify identity without calling a central store
     → JWT access tokens (asymmetric), short expiry, revocation as in AUTHN-09.
```

Do **not** introduce JWTs because they are "stateless and modern". The need for revocation brings state back, and a session cookie solves the single-backend case with less code.

## 7. Recommended Examples

Hashing and verifying, with upgrade on login:

```ts
// Correct
const ARGON2_OPTIONS = { type: argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 };

async function setPassword(customer: Customer, plainPassword: string): Promise<void> {
  customer.passwordHash = await passwordHasher.hash(plainPassword, ARGON2_OPTIONS); // salt generated inside
}

async function verifyPassword(customer: Customer, plainPassword: string): Promise<boolean> {
  const matches = await passwordHasher.verify(customer.passwordHash, plainPassword); // constant-time
  if (matches && passwordHasher.needsRehash(customer.passwordHash, ARGON2_OPTIONS)) {
    customer.passwordHash = await passwordHasher.hash(plainPassword, ARGON2_OPTIONS);
    await customers.save(customer);
  }
  return matches;
}
```

Login that does not reveal whether the account exists, in message or in timing:

```ts
// Correct
// A real hash of a random value, computed once at startup, so unknown emails cost the same as known ones.
const DUMMY_HASH = await passwordHasher.hash(randomBytes(32).toString('hex'), ARGON2_OPTIONS);

async function login(email: string, password: string, clientIp: string): Promise<Session> {
  await loginThrottle.assertAllowed(email, clientIp); // AUTHN-11, throws a generic TooManyAttempts

  const customer = await customers.findByEmail(email);
  const matches = await passwordHasher.verify(customer?.passwordHash ?? DUMMY_HASH, password);

  if (!customer || !matches || customer.isDisabled) {
    await loginThrottle.recordFailure(email, clientIp);
    audit.record('login.failed', { email, clientIp });
    throw new AuthenticationFailed('Invalid email or password.'); // same message for every cause
  }

  await loginThrottle.reset(email);
  audit.record('login.succeeded', { customerId: customer.id, clientIp });
  return sessions.startNew(customer.id); // new identifier, AUTHN-05
}
```

JWT verification with everything pinned:

```ts
// Correct
const claims = await jwt.verify(token, issuerKeySet, {
  algorithms: ['ES384'],              // the issuer's algorithm, from configuration, never from the token
  issuer: 'https://id.shop.example',
  audience: 'orders-api',
  clockTolerance: 60,
});
```

Password reset request:

```ts
// Correct
async function requestPasswordReset(email: string): Promise<void> {
  const customer = await customers.findByEmail(email);
  if (customer) {
    const token = randomBytes(32).toString('base64url');
    await resetTokens.store({ customerId: customer.id, tokenHash: sha256(token), expiresAt: minutesFromNow(30) });
    await mailer.sendPasswordReset(customer.email, token);
  }
  // The caller always shows: "If that address has an account, we have sent a reset link."
}
```

(SHA-256 is correct for the reset token because it is 256 random bits, not a human-chosen password.)

## 8. Anti-Patterns

```ts
// Incorrect: fast hash, no per-password salt. A leaked table is cracked in hours.
customer.passwordHash = sha256(password + GLOBAL_SALT);
```

```ts
// Incorrect: account enumeration through distinct answers.
const customer = await customers.findByEmail(email);
if (!customer) throw new NotFound('No account with this email.');
if (!(await passwordHasher.verify(customer.passwordHash, password))) throw new Unauthorized('Wrong password.');
```

```ts
// Incorrect: decodes without verifying, and lets the token pick its own algorithm.
const header = jwt.decodeHeader(token);
const claims = jwt.verify(token, key, { algorithms: [header.alg] });
```

```ts
// Incorrect: token readable by any script on the page, and valid for a month with no revocation.
localStorage.setItem('accessToken', token); // token has exp = now + 30 days
```

Other anti-patterns:

- **Custom "encrypted" passwords** so support staff can read them back. Nobody, including staff, should be able to recover a password.
- **Reset link that logs the user in permanently** or that stays valid after use.
- **Email as proof of identity from a social provider** without checking the provider's `email_verified` claim, which lets an attacker take over an account by registering the victim's address elsewhere.
- **Lockout that never ends**, which lets an attacker lock every customer out. Use delays that grow and expire.
- **Shared accounts** for staff, which make the audit trail useless.

## 9. Exceptions

- Machine-to-machine authentication (API keys, client credentials) does not involve passwords or MFA; AUTHN-03, AUTHN-04 and the storage rules still apply: store API keys hashed, show them once, scope and expire them.
- An existing system on bcrypt with a work factor of 10 or more may stay on bcrypt. Systems on anything weaker than section 5 must migrate; record the migration plan in `.ai/project/profile.md`.
- When the identity provider owns passwords, MFA and lockout, rules AUTHN-01 to AUTHN-03, AUTHN-11, AUTHN-12 and AUTHN-14 are met by configuring the provider. Verify the configuration and note it in the project profile.
- Any other deviation requires the user's explicit decision, the rule ID and the reason recorded in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] No hand-written hashing, token signing, session store or OAuth flow was added; the framework module, a maintained library or the identity provider does it.
- [ ] Password hashes use Argon2id (or a permitted alternative) with at least the parameters in section 5, and are stored in the encoded format with parameters.
- [ ] Session identifier is regenerated at login and privilege change; logout and password change invalidate sessions on the server.
- [ ] Idle and absolute timeouts are configured on the server.
- [ ] JWT verification names its algorithms explicitly and checks `exp`, `iss`, `aud`; there is a working revocation path.
- [ ] No token or session identifier is stored in web storage, placed in a URL, or logged.
- [ ] Login, registration and reset return identical responses for existing and unknown accounts (try both by hand or in a test).
- [ ] Failed logins are throttled per account and per address.
- [ ] Reset and verification tokens are random, hashed at rest, single-use and expiring.
- [ ] Staff and admin accounts require a second factor.
- [ ] OAuth uses authorization code with PKCE, exact redirect URIs, and validates `state` / `nonce`.
