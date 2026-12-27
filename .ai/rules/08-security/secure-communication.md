# Secure Communication

> Scope: protecting data in transit and the browser boundary (TLS, HSTS, CORS, security headers including CSP, cookie attributes, service-to-service authentication); encryption at rest is in data-protection.md and CSRF tokens are in input-validation.md.
> Rule ID prefix: `SCOMM`
> Related: [security-principles](./security-principles.md), [authentication](./authentication.md), [input-validation](./input-validation.md), [data-protection](./data-protection.md), [external-integrations](../06-api-and-integration/external-integrations.md), [webhooks](../06-api-and-integration/webhooks.md), [middleware](../03-components-and-responsibilities/middleware.md)

## At a glance

- **SCOMM-01, SCOMM-14, SCOMM-16** All traffic beyond one host uses TLS 1.2+ (1.3 preferred), including to database, cache, queue and third parties. Never enable SSL, TLS 1.0/1.1, export or NULL ciphers, TLS compression. HTTPS pages load nothing over plain HTTP.
- **SCOMM-02, SCOMM-11** Redirect HTTP to HTTPS and send HSTS with `max-age` of at least one year. Never disable or weaken certificate verification where real systems are reachable (`rejectUnauthorized: false`, `verify=False`, `curl -k`); trust a private CA instead.
- **SCOMM-03, SCOMM-12** CORS allows only an exact-match origin list, with `Vary: Origin` when echoing. Never `*`, a reflected `Origin` or `null` on cookie or non-public endpoints; credentials only with a specific allowlisted origin.
- **SCOMM-04, SCOMM-05** Send `X-Content-Type-Options: nosniff` and a correct `Content-Type` with charset. Forbid framing by other sites: CSP `frame-ancestors 'none'` (or `'self'`, or named origins) plus `X-Frame-Options: DENY` (or `SAMEORIGIN`).
- **SCOMM-06** Apps that render HTML send a CSP that restricts `script-src` (no `unsafe-inline` or `unsafe-eval` without nonces or hashes), sets `object-src 'none'` and restricts `base-uri`.
- **SCOMM-07, SCOMM-15** Session and auth cookies: `Secure`, `HttpOnly`, explicit `SameSite` (`Lax` or `Strict`), no `Domain` unless subdomains need it. No `SameSite=None` session cookie unless a real cross-site need exists and CSRF tokens are in place.
- **SCOMM-08, SCOMM-09** Service-to-service calls carry a credential (mTLS, short-lived token, at least a per-caller API key); the receiver authorizes it. Verify webhooks by signature (or the provider's mechanism) over the raw body, constant-time, rejecting stale timestamps.
- **SCOMM-10, SCOMM-13** Responses with personal or account data send `Cache-Control: no-store`. Never send tokens, passwords or personal data in URLs.

## 1. Purpose

Data crossing a network can be read or altered by whoever sits on the path, and a browser will happily let another website talk to yours unless told otherwise. This file sets the rules for the connection itself (TLS), for what the browser is told (headers, CORS, cookies), and for how services prove their identity to each other. It applies to every project that listens on or calls over a network.

Sources: OWASP [Transport Layer Security](https://cheatsheetseries.owasp.org/cheatsheets/Transport_Layer_Security_Cheat_Sheet.html), [HTTP Strict Transport Security](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Strict_Transport_Security_Cheat_Sheet.html), [HTTP Security Response Headers](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html), [Content Security Policy](https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html) and [Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) cheat sheets; the [OWASP Secure Headers Project](https://owasp.org/www-project-secure-headers/); [MDN on CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS).

## 2. Core Principles

- **Encrypt every hop.** Internal networks are not trusted networks. Traffic between the load balancer and the application, between services, and to the database is protected like traffic from the internet.
- **Verify the other end.** Encryption without checking the certificate only guarantees a private conversation with whoever answered.
- **The same-origin policy is the browser's default protection; CORS weakens it on request.** CORS is not a security feature you add. It is a permission you grant to other origins, so grant it narrowly.
- **Tell the browser to be strict.** Security headers switch on protections that cost nothing at runtime: no downgrade to HTTP, no content-type guessing, no framing, limited script sources.
- **Network location is not identity.** A request is not trustworthy because it came from inside the cluster or from a known IP range. Services authenticate each other.

## 3. Mandatory Rules

Words carry their RFC 2119 meaning. Every MUST and MUST NOT has an ID and a reason.

**MUST**

- **SCOMM-01** All traffic outside a single host MUST use TLS 1.2 or newer (TLS 1.3 preferred): browser to site, client to API, service to service, application to database, cache, queue and third-party APIs. Reason: any unencrypted hop exposes credentials, session cookies and personal data to anyone on that network segment.
- **SCOMM-02** Plain HTTP requests to a public site MUST be redirected to HTTPS, and HTTPS responses MUST send `Strict-Transport-Security` with a `max-age` of at least one year (`max-age=31536000; includeSubDomains`; OWASP recommends two years, `max-age=63072000`), because without HSTS the first request of each visit can be intercepted and downgraded.
- **SCOMM-03** CORS, when enabled, MUST allow only an explicit list of origins compared by exact match against the request's `Origin`, and MUST send `Vary: Origin` when the allowed origin is echoed, because a pattern or reflection grants every website the right to read responses, and without `Vary` a cache serves one origin's permission to another.
- **SCOMM-04** Responses MUST send `X-Content-Type-Options: nosniff` and a correct `Content-Type` with charset, because browsers otherwise guess types and may execute an uploaded file or JSON response as script.
- **SCOMM-05** Pages MUST forbid being framed by other sites, using CSP `frame-ancestors 'none'` (or `'self'`, or the specific embedding origins) and, for older browsers, `X-Frame-Options: DENY` (or `SAMEORIGIN`), because an invisible frame lets another site trick a customer into clicking "confirm order" (clickjacking).
- **SCOMM-06** Applications that render HTML MUST send a Content Security Policy that at minimum restricts `script-src` (no `unsafe-inline` or `unsafe-eval` without nonces or hashes), `object-src 'none'` and `base-uri`, because CSP is the layer that stops an injected script from running when output encoding has failed somewhere. Section 5 gives a starting policy.
- **SCOMM-07** Session and authentication cookies MUST be set with `Secure`, `HttpOnly` and an explicit `SameSite` (`Lax` or `Strict`), with no `Domain` attribute unless subdomain sharing is required, because these attributes keep the cookie off plain HTTP, away from scripts, and out of most cross-site requests. Prefer the `__Host-` name prefix, which makes browsers enforce `Secure`, `Path=/` and no `Domain`.
- **SCOMM-08** Every service-to-service call MUST authenticate the caller with a credential (mutual TLS, a signed short-lived token such as OAuth client credentials or workload identity, or at minimum a per-caller API key in a header), and the receiving service MUST authorize it, because "only internal services can reach this" stops being true after one SSRF or one compromised container.
- **SCOMM-09** Incoming webhooks MUST be verified by signature (or the provider's documented mechanism) over the raw body with a constant-time comparison, and rejected when the timestamp is outside a short window, because a webhook URL is public and anyone can post "payment succeeded" to it. Details are in [webhooks](../06-api-and-integration/webhooks.md).
- **SCOMM-10** Responses carrying personal or account data MUST send `Cache-Control: no-store`, because shared proxies and the browser's back-forward cache otherwise keep them for the next person at that machine.

**MUST NOT**

- **SCOMM-11** Certificate verification MUST NOT be disabled or weakened in any environment that can reach real systems (`rejectUnauthorized: false`, `verify=False`, `curl -k`, trust-all trust managers, `NODE_TLS_REJECT_UNAUTHORIZED=0`), because this silently turns TLS into encryption to an unknown party. For a private certificate authority, add its certificate to the trust store.
- **SCOMM-12** `Access-Control-Allow-Origin` MUST NOT be `*`, a reflected `Origin`, or `null` on any endpoint that uses cookies or returns non-public data, and `Access-Control-Allow-Credentials: true` MUST NOT be combined with anything other than a specific allowlisted origin, because that lets any website read the logged-in customer's data.
- **SCOMM-13** Sensitive data (tokens, passwords, personal data) MUST NOT be sent in URLs, because URLs are logged and leaked by referrers regardless of TLS. (Same as SECRET-13 in [secrets-management](./secrets-management.md).)
- **SCOMM-14** Obsolete protocols and options MUST NOT be enabled: SSL, TLS 1.0, TLS 1.1, export or NULL ciphers, TLS compression, because each has practical attacks.
- **SCOMM-15** A `SameSite=None` cookie MUST NOT be used for sessions unless a real cross-site embedding requirement exists and CSRF tokens are in place, because it removes the browser's cross-site protection entirely.
- **SCOMM-16** HTTPS pages MUST NOT load scripts, styles, frames or API data over plain HTTP, because one unencrypted script include undoes the page's TLS.

**SHOULD**

- Responses SHOULD also send `Referrer-Policy: strict-origin-when-cross-origin` (or stricter) and a `Permissions-Policy` that disables browser features the site does not use (for example `geolocation=(), camera=(), microphone=()`).
- Sites SHOULD send `Cross-Origin-Opener-Policy: same-origin` and, for API and asset responses, `Cross-Origin-Resource-Policy: same-site` (or `same-origin`).
- The `Server`, `X-Powered-By` and similar version headers SHOULD be removed, because they tell scanners which exploits to try.
- Security headers SHOULD be set in one place (a middleware, or the reverse proxy) and covered by one test.
- CSP SHOULD be rolled out with `Content-Security-Policy-Report-Only` first on an existing application, then enforced.
- Third-party scripts loaded from a CDN SHOULD use Subresource Integrity (`integrity` attribute).
- Service-to-service credentials SHOULD be short-lived and issued by the platform (workload identity, service mesh mTLS) instead of static shared keys.
- Certificates SHOULD be issued and renewed automatically.
- The site SHOULD be submitted to the HSTS preload list only after every subdomain is confirmed to work over HTTPS, because preloading is slow to undo.

**SHOULD NOT**

- A project SHOULD NOT enable CORS at all when the frontend and API are served from the same origin; same-origin requests need no CORS headers.
- The deprecated `X-XSS-Protection` header SHOULD NOT be relied on (set it to `0` or omit it); `Expect-CT` and `Public-Key-Pins` SHOULD NOT be sent.

**MAY**

- A fully public, read-only, unauthenticated API (the product catalogue feed) MAY send `Access-Control-Allow-Origin: *`, without credentials.
- TLS MAY terminate at a load balancer or ingress the project controls, provided the hop behind it is on a network controlled by the project and is itself encrypted where the platform supports it.
- Local development on `localhost` MAY use plain HTTP.

## 4. Responsibilities

| Concern | Where it is set |
| --- | --- |
| TLS versions, ciphers, certificates, HTTP→HTTPS redirect, HSTS | Load balancer / reverse proxy / platform; the application when it terminates TLS itself |
| Security headers, CORS | One middleware in the application, or the reverse proxy. Pick one place and record it in the project profile so it is not done twice or not at all |
| CSP nonces | The application, per response, because the nonce must match the rendered page |
| Cookie attributes | The session / authentication configuration ([authentication](./authentication.md) owns lifetime and rotation) |
| Outbound TLS and service credentials | The HTTP client or adapter for each integration ([external-integrations](../06-api-and-integration/external-integrations.md)) |
| Service identity and mTLS | Platform (service mesh, workload identity) where available; otherwise the application |

Not here: CSRF tokens ([input-validation](./input-validation.md)), what an authenticated service may do ([authorization](./authorization.md)), timeouts and retries on outbound calls ([resilience-and-retries](../10-performance-and-reliability/resilience-and-retries.md)).

## 5. Implementation Guidelines

### A baseline header set

For an application that renders HTML:

```text
Strict-Transport-Security: max-age=63072000; includeSubDomains
Content-Security-Policy: default-src 'self'; script-src 'self' 'nonce-<random per response>'; style-src 'self'; img-src 'self' data: https://images.shop.example; connect-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
X-Content-Type-Options: nosniff
X-Frame-Options: DENY
Referrer-Policy: strict-origin-when-cross-origin
Permissions-Policy: geolocation=(), camera=(), microphone=()
Cross-Origin-Opener-Policy: same-origin
```

For a JSON API with no HTML: HSTS, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `Cache-Control: no-store` on private data, and CORS as below.

Most ecosystems have a maintained middleware that sets these with safe defaults; use it and adjust the CSP. The technology files in [13-technology-specific](../13-technology-specific/README.md) name it per framework.

### Content Security Policy

- Start strict (`default-src 'self'`) and add the sources the application really uses: the payment provider's script and frame origins, the image CDN, the analytics endpoint.
- Inline scripts: use a per-response nonce or hashes. `'unsafe-inline'` in `script-src` removes most of the protection.
- A nonce is random (CSPRNG, at least 128 bits), new for every response, and never cached with the page.
- Collect violation reports while tuning. Expect noise from browser extensions.

### CORS

1. Does the browser frontend call an API on a *different origin* (scheme, host or port differs)? If not, do not enable CORS.
2. List the allowed origins in configuration per environment: `https://shop.example`, `https://admin.shop.example`. No wildcards for subdomains unless every subdomain is equally trusted, and never a regular expression that an attacker's domain can match (`shop.example.evil.test`, `evilshop.example`).
3. Allow only the methods and headers the frontend uses. Set `Access-Control-Max-Age` to cut preflight traffic.
4. Enable credentials only if the API uses cookies.
5. Remember what CORS is not: it does not stop the request from being *sent* (CSRF protection does that), and it does not apply to non-browser clients at all (authentication does that).

### Cookies

```text
Set-Cookie: __Host-session=<opaque id>; Path=/; Secure; HttpOnly; SameSite=Lax
```

- `SameSite=Lax` is the workable default: the cookie is sent on top-level navigation, not on cross-site subrequests or form posts. Use `Strict` for administration back-offices. `Lax` reduces CSRF but does not replace the CSRF control (INSEC-05).
- Cookies that scripts must read (a CSRF token for a single-page application) are separate cookies without `HttpOnly`; they never carry the session.

### Service to service

- Prefer platform identity: a service mesh issuing mTLS certificates, or cloud workload identity issuing short-lived tokens with the calling service as subject and the called service as audience.
- Without a platform: OAuth client credentials from the identity provider, verified as in AUTHN-08 of [authentication](./authentication.md). Per-caller API keys from the secret manager are the floor.
- Propagate the end user's identity separately from the service identity when the downstream service must make user-level decisions; do not let a service claim an arbitrary user without proof.
- Database, cache and broker connections: enable TLS in the connection settings and verify the server certificate (`sslmode=verify-full` or the driver's equivalent).

## 6. Decision Criteria

```text
Do I need CORS?
├─ Frontend and API on the same origin              → no. Do not add it.
├─ Different origin, public unauthenticated data    → Allow-Origin: *, no credentials.
└─ Different origin, authenticated                  → exact allowlist, Vary: Origin,
                                                      credentials only if cookies are used.

How do services authenticate each other?
├─ Platform provides mesh mTLS / workload identity  → use it.
├─ Identity provider available                      → client-credentials tokens, short-lived.
└─ Neither (small deployment)                       → per-caller API key from the secret store, over TLS.

Where do the headers go?
├─ A reverse proxy the project configures as code   → there, except CSP nonces.
└─ Otherwise                                        → one middleware in the application.
```

By size: a small project on a managed platform gets TLS, redirect and certificates from the platform and adds one security-headers middleware. A large one adds mTLS between services, automated certificate rotation, CSP reporting and a header test in CI.

## 7. Recommended Examples

CORS with an exact allowlist:

```ts
// Correct
const allowedOrigins = new Set(config.corsAllowedOrigins); // ['https://shop.example', 'https://admin.shop.example']

function applyCors(request: HttpRequest, response: HttpResponse): void {
  const origin = request.headers['origin'];
  response.setHeader('Vary', 'Origin');
  if (origin && allowedOrigins.has(origin)) {
    response.setHeader('Access-Control-Allow-Origin', origin);
    response.setHeader('Access-Control-Allow-Credentials', 'true');
    response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE');
    response.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-CSRF-Token');
  }
  // Unknown origin: no CORS headers at all. The browser blocks the read.
}
```

Outbound call with verification on and service credentials:

```ts
// Correct
class HttpShipmentCarrierClient implements ShipmentCarrier {
  async createShipment(shipment: Shipment): Promise<TrackingNumber> {
    const token = await this.serviceTokens.getFor('carrier-api'); // short-lived, cached until expiry
    const response = await this.http.post(`${this.baseUrl}/shipments`, toCarrierPayload(shipment), {
      headers: { Authorization: `Bearer ${token}` },
      timeout: 5_000,
      // TLS verification is left at its secure default.
    });
    return parseTrackingNumber(response.body);
  }
}
```

A test that keeps the headers from regressing:

```ts
// Correct
it('sends the baseline security headers', async () => {
  const response = await api.get('/');
  expect(response.headers['strict-transport-security']).toContain('max-age=63072000');
  expect(response.headers['x-content-type-options']).toBe('nosniff');
  expect(response.headers['content-security-policy']).toContain("frame-ancestors 'none'");
  expect(response.headers['content-security-policy']).not.toContain("'unsafe-inline'");
});
```

## 8. Anti-Patterns

```ts
// Incorrect: reflects any origin with credentials. Every website can read the customer's orders.
response.setHeader('Access-Control-Allow-Origin', request.headers['origin'] ?? '*');
response.setHeader('Access-Control-Allow-Credentials', 'true');
```

```ts
// Incorrect: suffix match. https://evilshop.example and https://shop.example.attacker.test both pass one of these.
if (origin.endsWith('shop.example') || origin.includes('shop.example')) allow(origin);
```

```ts
// Incorrect: verification switched off to get past a certificate error.
const agent = new https.Agent({ rejectUnauthorized: false });
```

```text
# Incorrect: session cookie readable by scripts, sent over HTTP, sent cross-site.
Set-Cookie: session=abc123; Path=/
```

```text
# Incorrect: a CSP that permits what it is meant to stop.
Content-Security-Policy: default-src * 'unsafe-inline' 'unsafe-eval' data: blob:
```

Other anti-patterns:

- **Fixing a CORS error by widening the policy** until it disappears. Find which origin, method or header is missing and add exactly that.
- **"TLS terminates at the load balancer, so the rest is fine"** when the rest crosses shared networks.
- **Trusting `X-Forwarded-For` or an "internal" header** as proof of origin.
- **A shared static token for all services**, never rotated, checked nowhere.
- **Mixed environments**: staging frontend allowed as an origin on the production API.

## 9. Exceptions

- `localhost` development may run without TLS and HSTS. Do not send HSTS for `localhost`; it sticks in the browser.
- A site that must be embedded by named partners sets `frame-ancestors` to those origins instead of `'none'`.
- Legacy inline scripts may force `'unsafe-inline'` temporarily in an existing application; record it as technical debt with the rule ID SCOMM-06 in `.ai/project/profile.md`, deploy the strict policy in report-only mode, and migrate to nonces.
- Health checks from the platform's probe may be unauthenticated if they expose nothing but liveness (see [observability](../11-devops-and-delivery/observability.md)).
- There is no exception to SCOMM-11 for environments that connect to real systems.

## 10. Verification Checklist

- [ ] No new plain-HTTP URL, endpoint or connection string to anything beyond localhost was introduced.
- [ ] Certificate verification is not disabled anywhere in code, configuration or scripts touched by this change.
- [ ] HSTS, `nosniff`, framing protection and a CSP are present on responses (check with a request or the header test).
- [ ] The CSP has no `'unsafe-inline'` or `'unsafe-eval'` in `script-src`, or the exception is recorded.
- [ ] CORS is absent for same-origin setups; otherwise it uses an exact origin allowlist from configuration, with `Vary: Origin`, and no wildcard with credentials.
- [ ] Session cookies have `Secure`, `HttpOnly`, `SameSite` and no unnecessary `Domain`.
- [ ] New service-to-service calls carry a credential, and the receiving endpoint verifies and authorizes it.
- [ ] New webhook receivers verify the signature over the raw body.
- [ ] Responses with personal data send `Cache-Control: no-store`.
- [ ] Database, cache and queue connections added by this change use TLS with verification.
