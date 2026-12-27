# Input Validation as a Security Control

> Scope: treating outside data as hostile (SQL and command injection, XSS and output encoding, CSRF, SSRF, path traversal, deserialization, mass assignment, file uploads); which layer validates what is owned by 07-quality-and-maintainability/validation.md.
> Rule ID prefix: `INSEC`
> Related: [validation](../07-quality-and-maintainability/validation.md), [security-principles](./security-principles.md), [authorization](./authorization.md), [secure-communication](./secure-communication.md), [dto-and-data-transfer](../03-components-and-responsibilities/dto-and-data-transfer.md)

## At a glance

- **INSEC-01, INSEC-15** Validate all external input on the server against an explicit schema (type, length, range, format, allowed values) and reject what does not match. Client-side validation is never the only validation.
- **INSEC-02, INSEC-10** Values reach SQL and other query languages only as bound parameters; identifiers come from a fixed allowlist in code. Never pass input to a shell: use a program-plus-argument-array API with each argument validated.
- **INSEC-03, INSEC-04, INSEC-13** Encode output for its exact context via the framework's default escaping. User-authored HTML goes through a maintained allowlist sanitiser. Raw-HTML sinks (`innerHTML`, `v-html`, `Html.Raw`) only for constants or sanitiser output.
- **INSEC-05, INSEC-14** Protect state-changing requests authenticated by cookies, basic auth or client certificates with the framework's CSRF mechanism (`SameSite` is not the control). Never change state on `GET`, `HEAD` or `OPTIONS`.
- **INSEC-06** Outbound requests to input-influenced URLs use one client: `https` (or `http` if required); resolve and reject private, loopback, link-local, metadata and other non-public IPs; connect to that IP; re-check each redirect. Known destinations: exact host allowlist.
- **INSEC-07, INSEC-16** Canonicalise input-built file paths and verify they lie inside the base directory. Take redirect targets from input only when relative within the app or matching a host allowlist.
- **INSEC-08** Build objects from request data by copying only an explicit allowlist of fields (request DTO or schema); never bind the whole body onto an entity.
- **INSEC-09** Uploads: size limit before reading, extension allowlist, content checked against the type, server-generated name outside served or executable directories, served only after authorization with `Content-Disposition` and `nosniff`.
- **INSEC-11, INSEC-12** Never deserialize untrusted data with type-instantiating mechanisms (`pickle`, PHP `unserialize`, `BinaryFormatter`, unsafe YAML, JSON type-name handling). Never evaluate input as code or a template (`eval`, `new Function`, dynamic import).

## 1. Purpose

Injection, cross-site scripting, request forgery and unsafe file handling all have the same root: data from outside was allowed to become code, a command, a path, a URL or a trusted object. This file gives the rule for each of those sinks. It applies to every project that accepts any input, which is every project.

The layers of validation (input shape at the edge, application rules, domain invariants) are defined in [validation](../07-quality-and-maintainability/validation.md). This file adds the security view: what must be true before data reaches a dangerous place, whichever layer does it.

Sources: OWASP cheat sheets for [Input Validation](https://cheatsheetseries.owasp.org/cheatsheets/Input_Validation_Cheat_Sheet.html), [SQL Injection Prevention](https://cheatsheetseries.owasp.org/cheatsheets/SQL_Injection_Prevention_Cheat_Sheet.html), [Cross Site Scripting Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross_Site_Scripting_Prevention_Cheat_Sheet.html), [Cross-Site Request Forgery Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html), [Server-Side Request Forgery Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html), [OS Command Injection Defense](https://cheatsheetseries.owasp.org/cheatsheets/OS_Command_Injection_Defense_Cheat_Sheet.html), [Deserialization](https://cheatsheetseries.owasp.org/cheatsheets/Deserialization_Cheat_Sheet.html), [Mass Assignment](https://cheatsheetseries.owasp.org/cheatsheets/Mass_Assignment_Cheat_Sheet.html) and [File Upload](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html).

## 2. Core Principles

- **Keep data and code apart.** The real fix for injection is an interface that cannot confuse the two: a parameterised query, an argument array, a templating engine that escapes. Validation narrows what gets in; separation makes what gets in harmless.
- **Validate on input, encode on output.** Check input against what the business expects when it arrives. Encode for the specific destination (HTML body, HTML attribute, JavaScript, URL, SQL, shell) at the moment of writing there, because the correct encoding depends on the destination, not the source.
- **Allow what is known good.** An allowlist (these three sort columns, these four file types, these hosts) is finite and reviewable. A blocklist of bad patterns is always one encoding trick behind.
- **Reject; do not repair.** Trying to strip the bad parts out of hostile input produces filters that attackers bypass. Refuse it. The single exception is HTML that users are meant to author, which goes through a vetted sanitiser.
- **Everything from outside is input.** Body, query, path, headers, cookies, file names and contents, webhook payloads, queue messages from other systems, data read back from the database that a user once wrote (stored XSS and second-order injection).

## 3. Mandatory Rules

Words carry their RFC 2119 meaning. Every MUST and MUST NOT has an ID and a reason.

**MUST**

- **INSEC-01** Same rule as VALID-01 in [validation](../07-quality-and-maintainability/validation.md), as a security control: all external input MUST be validated on the server against an explicit schema (type, length, range, format, allowed values) before use, and rejected when it does not match, because unexpected input is where every attack in this file starts. Size limits are VALID-11 in the same file.
- **INSEC-02** Values MUST reach SQL (and any other query language: NoSQL filters, LDAP, search DSLs, ORM raw fragments) only as bound parameters, because a value concatenated into query text can change the query. Parts that cannot be parameters (column names, sort direction, table names) MUST be chosen from a fixed allowlist in code.
- **INSEC-03** Data written into HTML, HTML attributes, JavaScript, CSS or URLs MUST be encoded for that exact context by the template engine or UI framework's default escaping, because unencoded data in a page runs as script in the victim's session (XSS).
- **INSEC-04** HTML that users are allowed to author (product descriptions with formatting, rich-text reviews) MUST pass through a maintained HTML sanitiser with an allowlist of tags and attributes before it is rendered, because escaping would destroy the formatting and trusting it would run scripts.
- **INSEC-05** Every state-changing request authenticated by something the browser attaches automatically (cookies, HTTP basic auth, client certificates) MUST be protected against CSRF by the framework's mechanism: a synchronizer token, or a signed double-submit cookie bound to the session, or verification of `Sec-Fetch-Site` with an `Origin` check as fallback, because another site can otherwise make the customer's browser place orders or change the account email. `SameSite` cookies are an additional layer, not the control.
- **INSEC-06** Server-side requests to a URL or host influenced by input MUST go through one outbound client that: allows only `https` (or `http` where required); resolves the host and rejects private, loopback, link-local (including `169.254.169.254` and other cloud metadata addresses) and otherwise non-public addresses; connects to the address it validated; and does not follow redirects without re-validating each hop, because otherwise the server becomes the attacker's proxy into the internal network (SSRF). When the set of destinations is known, an exact-match host allowlist MUST be used instead.
- **INSEC-07** File system paths built from input MUST be resolved to a canonical absolute path and verified to lie inside the intended base directory before use, because `../` sequences and absolute paths otherwise read or overwrite arbitrary files.
- **INSEC-08** Objects built from request data MUST copy only an explicit allowlist of fields (a request DTO or schema naming each accepted field), because binding the whole body onto an entity lets the sender set `role`, `customerId`, `price` or `isPaid` (mass assignment).
- **INSEC-09** File uploads MUST: enforce a maximum size before reading the whole file; accept only an allowlist of extensions; verify that the content matches the claimed type (signature or parsing with the real library); be stored under a server-generated name outside any directory from which the web server executes or serves files directly; and be served back only through the authorization check with `Content-Disposition` and `X-Content-Type-Options: nosniff` set. Reason: an uploaded file is attacker-controlled content sitting on your infrastructure; each of these steps closes a known way to turn it into code execution, stored XSS or denial of service.

**MUST NOT**

- **INSEC-10** Input MUST NOT be passed to a shell. Run external programs through an API that takes the program and an array of arguments without shell interpretation, with each argument validated, because any value that reaches a shell string can append commands (`; rm -rf`, backticks, `$(…)`).
- **INSEC-11** Untrusted data MUST NOT be deserialized with a mechanism that can instantiate arbitrary types or run code (Java native serialization, PHP `unserialize`, Python `pickle`, .NET `BinaryFormatter`, YAML loaders in unsafe mode, type-name handling in JSON libraries), because crafted payloads execute code during deserialization. Use a data-only format (JSON) parsed into a fixed schema.
- **INSEC-12** Code MUST NOT evaluate input as code or as a template (`eval`, `new Function`, dynamic `require`/`import` of input, server-side template strings built from input, expression-language evaluation), because that is remote code execution by design.
- **INSEC-13** Code MUST NOT bypass the framework's output escaping with raw-HTML sinks (`innerHTML`, `dangerouslySetInnerHTML`, `v-html`, `{!! !!}`, `|safe`, `Html.Raw`, `bypassSecurityTrust…`) on anything that is not either a constant or the output of the sanitiser in INSEC-04, because these are precisely the escape hatches XSS goes through.
- **INSEC-14** State MUST NOT change on a `GET`, `HEAD` or `OPTIONS` request, because browsers, crawlers and link previews send those without user intent and CSRF protections do not cover them. See [rest-conventions](../06-api-and-integration/rest-conventions.md).
- **INSEC-15** Same rule as VALID-05 in [validation](../07-quality-and-maintainability/validation.md): client-side validation MUST NOT be the only validation, because anyone can send the request without the page.
- **INSEC-16** A redirect target MUST NOT be taken from input unless it is a relative path within the application or matches an allowlist of hosts, because open redirects make phishing links carry your domain name.

**SHOULD**

- Validation SHOULD be as tight as the business meaning allows: a quantity is an integer from 1 to 999, a country is one of the ISO codes, an order ID matches the ID format.
- A Content Security Policy SHOULD be set as a second layer against XSS (see [secure-communication](./secure-communication.md)).
- Uploaded images SHOULD be re-encoded by an image library (which also strips metadata), and uploads SHOULD be virus-scanned where files are shared between users.
- Uploaded files SHOULD be stored in object storage or on a separate host or domain from the application.
- XML parsers SHOULD have external entities and DTD processing disabled (XXE), and regular expressions applied to input SHOULD be linear-time or length-limited (ReDoS).

**SHOULD NOT**

- Code SHOULD NOT accept a full URL from a user when an identifier would do (accept a carrier code, look the tracking URL up in configuration).
- Code SHOULD NOT try to detect "malicious" strings (`<script>`, `' OR 1=1`) as a defence; fix the sink.

**MAY**

- A JSON API authenticated only by an `Authorization: Bearer` header that the client adds explicitly MAY omit CSRF tokens, because the browser does not attach that header by itself. This stops being true the moment the token moves into a cookie.

## 4. Responsibilities

| Attack | Primary control | Where it lives |
| --- | --- | --- |
| SQL / query injection | Parameterised queries; allowlist for identifiers | Data access code ([data-access](../05-data-and-persistence/data-access.md), [orm-guidelines](../05-data-and-persistence/orm-guidelines.md)) |
| XSS | Context-aware output encoding; sanitiser for user HTML; CSP | Templates and UI components; response headers |
| CSRF | Framework CSRF mechanism; no state change on GET | Middleware at the edge |
| SSRF | Single validated outbound client or host allowlist; network egress rules | Infrastructure adapter ([external-integrations](../06-api-and-integration/external-integrations.md)) |
| Path traversal | Generated names; canonicalise and check prefix | File storage adapter |
| Command injection | No shell; argument arrays; prefer a library over a subprocess | Infrastructure adapter |
| Deserialization | Data-only formats with schemas | Input boundary |
| Mass assignment | Request DTO with named fields | Controller / request DTO ([dto-and-data-transfer](../03-components-and-responsibilities/dto-and-data-transfer.md)) |
| Malicious upload | INSEC-09 checklist | Upload endpoint and file storage adapter |

Not here: business rules about values (an order needs at least one line) belong to the domain; who may send the request belongs to [authorization](./authorization.md).

## 5. Implementation Guidelines

- **Use what the framework gives you.** ORMs and query builders parameterise by default; template engines and UI frameworks escape by default; mainstream server frameworks ship CSRF protection. The job is mostly to not switch these off and to recognise the escape hatches (raw SQL fragments, raw HTML sinks).
- **Dynamic sorting and filtering.** Map the client's value to a column through a lookup table. Never interpolate the client's string.
- **CSRF in practice.** Server-rendered forms: the framework's token in every form. Single-page application with cookie session: the framework's token delivered to the client and returned in a custom header, or a `Sec-Fetch-Site` check that rejects `cross-site` on unsafe methods with an `Origin` allowlist check when the header is absent. Login and logout forms need protection too.
- **SSRF in practice.** Features to look for: webhooks to customer-supplied URLs, "import product image from URL", PDF or screenshot rendering of HTML, link previews, XML with external references. Put the validated client in one adapter and forbid other code from making outbound calls to input-derived URLs. Add network-level egress rules as the second layer, and require IMDSv2 (or the equivalent) on cloud instances.
- **File names.** Store uploads as `<random id>` (plus a vetted extension), keep the original name as data in the database, and encode it when echoing it back.
- **Archives.** If ZIP uploads are needed, limit the total uncompressed size and entry count, and validate each entry's path with INSEC-07 before extracting.
- **Second-order data.** Data loaded from the database is still user data when it reaches a sink. A product name stored last year is encoded today.

## 6. Decision Criteria

```text
Where is this input going?
├─ Into a database query      → bound parameter; identifier from allowlist.
├─ Into a page                → framework escaping. Is it user-authored HTML?
│                                ├─ no  → never use a raw-HTML sink.
│                                └─ yes → sanitiser with allowlist, then the raw sink.
├─ Into a file path           → can I use a generated name instead?
│                                ├─ yes → do that.
│                                └─ no  → canonicalise + verify inside base directory.
├─ Into an outbound request   → is the destination set known?
│                                ├─ yes → exact host allowlist.
│                                └─ no  → validated outbound client (INSEC-06).
├─ Into a subprocess          → is there a library that does this in-process?
│                                ├─ yes → use the library.
│                                └─ no  → argument array, no shell, validated arguments.
└─ Onto an entity             → explicit DTO fields only.

Does this endpoint need CSRF protection?
├─ Credentials sent automatically by the browser (cookie session) and method changes state → yes.
└─ Bearer token in a header added by client code, no cookies                               → no.
```

## 7. Recommended Examples

Parameters for values, allowlist for identifiers:

```ts
// Correct
const SORTABLE_COLUMNS = { placedAt: 'placed_at', total: 'total_amount', status: 'status' } as const;

async function findOrders(customerId: string, sortBy: string, direction: string): Promise<Order[]> {
  const column = SORTABLE_COLUMNS[sortBy as keyof typeof SORTABLE_COLUMNS] ?? 'placed_at';
  const dir = direction === 'asc' ? 'ASC' : 'DESC';
  return db.query(
    `SELECT id, status, total_amount, placed_at FROM orders WHERE customer_id = $1 ORDER BY ${column} ${dir} LIMIT 50`,
    [customerId],
  );
}
```

Explicit fields instead of binding the body:

```ts
// Correct
const updateProfileSchema = object({
  displayName: string().min(1).max(80),
  phone: string().regex(/^\+[1-9]\d{6,14}$/).optional(),
}).strict(); // unknown fields are rejected

async function updateProfile(actor: Actor, body: unknown): Promise<void> {
  const input = updateProfileSchema.parse(body);
  const customer = await customers.getById(actor.customerId);
  customer.rename(input.displayName);
  customer.changePhone(input.phone);
  await customers.save(customer);
}
```

Path confined to a base directory:

```ts
// Correct
function invoicePath(invoiceId: string): string {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(invoiceId)) throw new InvalidInvoiceId(invoiceId);
  const base = path.resolve(config.invoiceDirectory);
  const resolved = path.resolve(base, `${invoiceId}.pdf`);
  if (!resolved.startsWith(base + path.sep)) throw new InvalidInvoiceId(invoiceId);
  return resolved;
}
```

Subprocess without a shell:

```ts
// Correct
await execFile('pdf-render', ['--input', invoiceHtmlPath, '--output', invoicePdfPath], { timeout: 30_000 });
```

Upload handling:

```ts
// Correct
const ALLOWED_IMAGE_TYPES = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;

async function uploadProductImage(actor: Actor, productId: string, upload: IncomingFile): Promise<ImageId> {
  if (upload.size > MAX_IMAGE_BYTES) throw new FileTooLarge(MAX_IMAGE_BYTES);
  const detected = await detectFileType(upload.content);        // from content, not from the client header
  if (!detected || !(detected.extension in ALLOWED_IMAGE_TYPES)) throw new UnsupportedFileType();

  const reencoded = await imageProcessor.reencode(upload.content, detected.extension); // strips metadata
  const imageId = newImageId();                                 // server-generated, never the client's name
  await imageStorage.put(`products/${productId}/${imageId}.${detected.extension}`, reencoded);
  return imageId;
}
```

## 8. Anti-Patterns

```ts
// Incorrect: SQL injection. status = "x' OR '1'='1" returns every order.
db.query(`SELECT * FROM orders WHERE status = '${status}' ORDER BY ${sortBy}`);
```

```ts
// Incorrect: stored XSS. A review containing <img src=x onerror=...> runs for every visitor.
reviewElement.innerHTML = review.text;
```

```ts
// Incorrect: mass assignment. The body may contain { "role": "admin", "creditBalance": 99999 }.
Object.assign(customer, request.body);
await customers.save(customer);
```

```ts
// Incorrect: SSRF. imageUrl = http://169.254.169.254/latest/meta-data/... returns cloud credentials.
const image = await fetch(request.body.imageUrl);
```

```ts
// Incorrect: command injection and path traversal in one line.
exec(`convert uploads/${file.originalName} thumbnails/${file.originalName}`);
```

```ts
// Incorrect: state change on GET. An <img src="/orders/4812/cancel"> on any site cancels the order.
router.get('/orders/:orderId/cancel', cancelOrder);
```

Other anti-patterns:

- **Escaping on input** ("we strip tags when saving"). The data is then wrong for every non-HTML use and unsafe for attribute or script contexts. Store what was entered; encode on output.
- **Blocklist validators** that search for `<script` or `--`. They miss encodings and break legitimate input such as a customer named O'Brien.
- **Trusting the `Content-Type` header or the file extension alone** for uploads.
- **Disabling CSRF globally** because one webhook endpoint needed it off. Exempt that one route, and authenticate it by signature (see [webhooks](../06-api-and-integration/webhooks.md)).
- **Validating in the frontend and trusting it in the backend.**

## 9. Exceptions

- Raw SQL is fine when it is parameterised. INSEC-02 forbids concatenating values, not writing SQL.
- A raw-HTML sink is acceptable for constants and for sanitiser output (INSEC-13). Put a short comment at the sink naming which it is.
- Internal administrative scripts run by developers with fixed arguments are not "input to a shell". The rule applies as soon as any value comes from a request, file or database.
- Webhook receivers and other endpoints called by servers, not browsers, are exempt from CSRF tokens and authenticate the sender another way.
- Anything else: name the rule ID, explain to the user why the standard control cannot be used and what replaces it, and record it in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] Every new input is validated on the server against a schema with types, lengths and allowed values.
- [ ] No query text is built by concatenating or interpolating a value; dynamic identifiers come from an allowlist in code.
- [ ] No new raw-HTML sink was added, or it receives only a constant or sanitiser output.
- [ ] State-changing endpoints reachable with cookie authentication have CSRF protection; no `GET` changes state.
- [ ] Any server-side request to an input-derived URL goes through the validated outbound client or a host allowlist.
- [ ] File paths derived from input are canonicalised and checked against the base directory, or replaced by generated names.
- [ ] No input reaches a shell string, `eval`, a template compiler or an unsafe deserializer.
- [ ] Request bodies are mapped through DTOs or schemas with named fields; unknown fields cannot set entity properties.
- [ ] Uploads have a size limit, extension allowlist, content check, generated storage name, non-executable storage location and authorized download.
- [ ] Redirect targets from input are relative or allowlisted.
