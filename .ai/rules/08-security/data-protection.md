# Data Protection

> Scope: protecting the data the system holds (classification, collecting less personal data, encryption at rest and per field, key management, retention and deletion, backups, and what the audit trail must contain); encryption in transit is in secure-communication.md and the logger's redaction mechanics are in 07-quality-and-maintainability/logging.md.
> Rule ID prefix: `DPROT`
> Related: [security-principles](./security-principles.md), [secrets-management](./secrets-management.md), [authorization](./authorization.md), [secure-communication](./secure-communication.md), [logging](../07-quality-and-maintainability/logging.md), [database-design](../05-data-and-persistence/database-design.md), [caching](../05-data-and-persistence/caching.md)

## At a glance

- **DPROT-01** Give every field that stores personal or sensitive data a known classification (public, internal, confidential, restricted) when it is added.
- **DPROT-02, DPROT-03** Encrypt databases, object storage, disks and backups holding confidential or restricted data at rest (platform encryption at minimum). Restricted data is also encrypted at field level by the application, or tokenised by a provider.
- **DPROT-04, DPROT-05** Use an authenticated mode from a maintained library (AES-256-GCM, ChaCha20-Poly1305, AEAD) with a fresh random nonce. Keep keys apart from the data (KMS or secret manager) and record the key version in each ciphertext.
- **DPROT-06, DPROT-07** Each class of personal data has a retention period and implemented deletion or anonymisation, covering caches, indexes, exports and files. Backups are encrypted, access-restricted like the primary and restore-tested regularly.
- **DPROT-08, DPROT-09, DPROT-14** Audit entries record UTC time, actor ID and type, on whose behalf if impersonating, action, object, outcome, origin (request ID, client address). The app can only insert and read them. No secrets, passwords, full tokens or restricted values.
- **DPROT-10, DPROT-15** Responses, exports, messages and events hold only the fields the consumer needs, via an explicit mapping. Sensitive responses are never shared-cacheable or cached under keys without user or tenant (`Cache-Control: no-store`).
- **DPROT-11** Never store, log or pass card numbers or chip/stripe data through your servers when provider hosted fields or redirect can be used. Never store the card security code.
- **DPROT-12, DPROT-13** Never copy production personal data into dev, test or demo, tickets or chat (use generated or irreversibly anonymised data). Never write personal or restricted data to logs, error reports, traces, analytics or URLs; use the internal ID.

## 1. Purpose

Sooner or later some part of a system is read by someone who should not read it: a database dump, a backup, a log archive, a support screen. This file reduces what they find. It covers what data to hold, how to protect it where it rests, how long to keep it, and how to record who touched it. It applies to any project that stores data about people or money; for the shop that means customers, addresses, orders, payments and invoices.

Privacy laws (GDPR and others) set legal obligations that depend on jurisdiction and are the project owner's to interpret. The rules here are the engineering baseline that makes those obligations achievable; where the project profile states a legal requirement, it takes precedence as a stricter rule.

Sources: OWASP [Cryptographic Storage](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html), [Key Management](https://cheatsheetseries.owasp.org/cheatsheets/Key_Management_Cheat_Sheet.html), [User Privacy Protection](https://cheatsheetseries.owasp.org/cheatsheets/User_Privacy_Protection_Cheat_Sheet.html) and [Logging](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html) cheat sheets.

## 2. Core Principles

- **Data you do not hold cannot leak.** The strongest protection is not collecting a field, or deleting it when its purpose ends.
- **Know what you have.** Protection is decided per class of data. A product description and a customer's home address do not need the same handling, and treating everything as top secret means nothing is.
- **Protect data where it rests, with keys kept somewhere else.** Encryption only helps when whoever obtains the data does not also obtain the key.
- **Use standard cryptography through high-level libraries.** Authenticated encryption with a library-chosen mode. No custom schemes (SECP-09 in [security-principles](./security-principles.md)).
- **Copies count.** Backups, caches, search indexes, exports, analytics stores, logs and non-production databases hold the same data and need the same care.
- **Access to sensitive data leaves a record.** Who viewed or changed what, and when, must be answerable after the fact.

## 3. Mandatory Rules

Words carry their RFC 2119 meaning. Every MUST and MUST NOT has an ID and a reason.

**MUST**

- **DPROT-01** Every field that stores personal or otherwise sensitive data MUST have a known classification (section 5) when it is added, because handling rules, encryption, retention and logging all depend on it and cannot be applied to data nobody has labelled.
- **DPROT-02** Databases, object storage, disks and backups that hold confidential or restricted data MUST be encrypted at rest, using the platform's storage encryption at minimum, because disks, snapshots and backup files are lost, mis-shared and decommissioned.
- **DPROT-03** Restricted data (section 5) MUST additionally be encrypted at field level by the application, or tokenised by a provider, so that it is unreadable in a database dump, a replica or a support query, because storage encryption does not protect against anyone who can run a query.
- **DPROT-04** Encryption MUST use an authenticated mode from a maintained library (AES-256-GCM, ChaCha20-Poly1305, or the library's high-level "secretbox" / AEAD interface) with a fresh random nonce per encryption, because unauthenticated or deterministic modes (ECB, CBC without a MAC, reused nonces) leak patterns or allow undetected tampering.
- **DPROT-05** Encryption keys MUST be stored separately from the data they protect (key management service or secret manager, never a column, a file next to the database, or the repository) and each ciphertext MUST record which key version encrypted it, because a key stored with the data protects nothing, and without a version, keys can never be rotated. See [secrets-management](./secrets-management.md).
- **DPROT-06** Each class of personal data MUST have a defined retention period and an implemented way to delete or anonymise it when the period ends or the customer's account is erased, covering derived copies (caches, search indexes, exports, files), because data kept "just in case" is pure liability and erasure requests cannot be met by hand at scale.
- **DPROT-07** Backups MUST be encrypted, access-restricted at least as tightly as the primary store, and restored in a test at regular intervals, because backups are the least watched full copy of the data, and a backup that has never been restored is not known to work.
- **DPROT-08** The audit trail MUST record, for each event listed in section 5: when it happened (UTC), who did it (actor ID and type), on whose behalf if impersonating, what action, which object, the outcome, and where from (request or correlation ID, client address), because an entry missing any of these cannot answer "who did what to whose data".
- **DPROT-09** Audit entries MUST be append-only for the application: the application's database role can insert and read them and cannot update or delete them, because the first thing an intruder or a dishonest insider does is tidy the record.
- **DPROT-10** API responses, exports, messages and events MUST contain only the fields their consumer needs, built through an explicit mapping, because serialising a whole entity sends password hashes, internal notes and other customers' identifiers to places that never should have them. See [dto-and-data-transfer](../03-components-and-responsibilities/dto-and-data-transfer.md).

**MUST NOT**

- **DPROT-11** Payment card numbers, card security codes and card magnetic-stripe or chip data MUST NOT be stored, logged or passed through the application's servers when a payment provider's hosted fields or redirect can be used; the security code MUST NOT be stored in any case. Reason: card data brings PCI DSS obligations and is the most attacked data there is; the provider returns a token that is safe to store.
- **DPROT-12** Production personal data MUST NOT be copied into development, test or demo environments, tickets or chat. Use generated data, or a copy that has been irreversibly anonymised. Reason: those environments have weaker access control and many more readers. See [test-data-management](../09-testing/test-data-management.md).
- **DPROT-13** Personal and restricted data MUST NOT be written to application logs, error reports, traces, analytics events or URLs; reference the record by its internal ID instead. Reason: these channels are widely readable, long-lived and often third-party. Mechanics are in [logging](../07-quality-and-maintainability/logging.md).
- **DPROT-14** Audit entries MUST NOT contain secrets, passwords, full tokens or the restricted values themselves (record that the address changed and which fields, not necessarily the old and new address in clear), because the audit trail is itself read widely and kept for a long time.
- **DPROT-15** Sensitive responses MUST NOT be cacheable by shared caches or stored under cache keys that omit the user or tenant, because the next customer then receives the previous customer's page. Send `Cache-Control: no-store` for personal data; see [caching](../05-data-and-persistence/caching.md).

**SHOULD**

- A feature SHOULD collect a personal field only when a named purpose needs it. Ask "what breaks if we do not have this?" before adding it.
- Fields that must be looked up but not read (an email used for uniqueness in a dataset that must stay pseudonymous) SHOULD store a keyed hash (HMAC) next to the encrypted value for searching.
- Field-level encryption SHOULD use envelope encryption: a data key encrypts the field, a key-encryption key in the key management service encrypts the data key.
- Deletion SHOULD be real deletion or irreversible anonymisation. Where records must be kept for legal reasons (invoices), keep the legally required fields and remove the rest.
- Staff-facing screens SHOULD mask restricted values by default (last four digits, partial email) and log an explicit "reveal".
- Medium and large systems SHOULD send audit entries to a store that the application's operators cannot alter (separate account, write-once storage).
- Audit retention SHOULD be decided explicitly; one year searchable is a common minimum, and legal or contractual requirements often ask for more.

**SHOULD NOT**

- Personal identifiers (email, national ID, phone) SHOULD NOT be used as primary keys or in URLs; use an internal ID.
- Free-text fields SHOULD NOT be used for structured sensitive data, because they cannot be classified, masked or deleted reliably.

**MAY**

- A small project MAY rely on platform storage encryption plus tight database access for confidential data, and add field-level encryption only for restricted data.
- An audit trail MAY be a table in the main database for a small project, as long as DPROT-09 holds.

## 4. Responsibilities

| Belongs here | Does not belong here (and where it goes instead) |
| --- | --- |
| Classification and what each class requires | Who may read a record: [authorization](./authorization.md) |
| Encryption at rest and per field; key handling for data keys | TLS and transport: [secure-communication](./secure-communication.md) |
| Retention, deletion, anonymisation | Storing and rotating secrets in general: [secrets-management](./secrets-management.md) |
| What an audit entry contains; its integrity and retention | How logs are structured and redacted; operational logging: [logging](../07-quality-and-maintainability/logging.md) |
| Backup protection | Backup scheduling and restore procedures: [deployment](../11-devops-and-delivery/deployment.md) |
| Data in non-production environments | Building test data: [test-data-management](../09-testing/test-data-management.md) |

The audit trail is different from the application log. The log is for operators diagnosing behaviour, may be sampled, and is deleted after weeks. The audit trail is a business record of security-relevant actions, complete, protected from change, and kept for a defined period. Do not implement one by filtering the other.

## 5. Implementation Guidelines

### Classification

Four classes are enough for most projects. Record the class next to the field (a comment or annotation in the schema or entity, or a table in the project profile).

| Class | Shop examples | Handling |
| --- | --- | --- |
| Public | Product names, prices, published reviews | No restriction. |
| Internal | Stock levels, supplier costs, internal order notes | Authenticated staff only; not in public responses. |
| Confidential (personal data) | Customer name, email, phone, addresses, order history, invoices, IP addresses | Storage encryption; access by authorization rule; not in logs; retention period; included in erasure. |
| Restricted | Government ID numbers, bank account numbers, payment tokens, health or other special-category data, authentication secrets, provider refresh tokens | Everything above, plus field-level encryption or tokenisation, masked display, access audited, shortest retention. |

Passwords are not encrypted but hashed; see [authentication](./authentication.md).

### Field-level encryption

- Put encryption in one small component (`FieldEncryptor`) used by the persistence mapping, so that domain code works with plain values and nothing else in the code base touches keys.
- Store ciphertext as `version:nonce:ciphertext+tag` (or the library's own encoded format). The version selects the key.
- Rotation: add a new key version, encrypt new writes with it, keep reading with old versions, re-encrypt existing rows in a background job, then retire the old key.
- Encrypted fields cannot be searched, sorted or indexed by value. Decide which lookups are really needed before encrypting, and add an HMAC lookup column for exact-match search.

### Retention and deletion

- Write the retention table once in the project profile: for example, abandoned carts 30 days; accounts until erased by the customer plus 30 days; orders and invoices as long as tax law requires (commonly 7 to 10 years) with only the legally required fields; application logs 30 to 90 days.
- Implement deletion as a scheduled job and as an "erase customer" use case that walks every store: database rows, files, cache, search index, analytics, third-party processors.
- When an invoice must survive the erasure of its customer, keep the invoice with the legally required details and cut the link to the account.
- Backups age out by their own retention; document that an erased customer disappears from backups when the oldest backup expires, and make restores re-apply erasures.

### Audit events

Record at least: authentication events (login success and failure, logout, password change and reset, MFA enrolment and removal); authorization failures; role, permission and API key changes; viewing, exporting, changing or deleting confidential and restricted data by staff; money movements (payments captured, refunds issued, order totals changed); administrative actions including impersonation; changes to security configuration. Write the entry in the same transaction as the change where possible, so that a change cannot exist without its record. A law, contract or standard the project is under may add events; record those in `.ai/project/profile.md`. How the entry is written (a dedicated channel, never sampled) is LOG-08 in [logging](../07-quality-and-maintainability/logging.md).

## 6. Decision Criteria

```text
Adding a field that describes a person or money?
├─ Can the feature work without storing it?           → do not store it. Stop.
├─ Can a provider hold it and give us a token (cards)? → store the token only.
└─ Must store it → classify it.
     ├─ Public / Internal → normal column.
     ├─ Confidential      → normal column, storage encryption, out of logs, in retention + erasure.
     └─ Restricted        → field-level encryption (or tokenisation), masked display, audited access.

Do I need field-level encryption for a confidential field?
├─ A dump or read replica is exposed to people or systems that must not see it → yes.
├─ A regulation or contract requires it                                       → yes.
└─ Otherwise → storage encryption and access control are sufficient; do not add key handling you do not need.
```

By size: a small shop stores no card data, keeps addresses as confidential columns on an encrypted managed database, and has an `audit_entries` table. A large one adds a key management service with envelope encryption, a separate audit store, automated retention jobs per data class, and masked staff tooling.

## 7. Recommended Examples

A field encryptor with key versions:

```ts
// Correct
class FieldEncryptor {
  constructor(private readonly keys: KeyRing) {} // KeyRing loads versions from the key management service

  encrypt(plaintext: string): string {
    const { version, key } = this.keys.current();
    const nonce = randomBytes(12);                                  // fresh per encryption
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    return [version, nonce.toString('base64'), Buffer.concat([ciphertext, cipher.getAuthTag()]).toString('base64')].join(':');
  }

  decrypt(stored: string): string {
    const [version, nonceB64, dataB64] = stored.split(':');
    const key = this.keys.byVersion(version);                       // throws for unknown versions
    const data = Buffer.from(dataB64, 'base64');
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(nonceB64, 'base64'));
    decipher.setAuthTag(data.subarray(data.length - 16));
    return Buffer.concat([decipher.update(data.subarray(0, data.length - 16)), decipher.final()]).toString('utf8');
  }
}
```

An audit entry written with the change:

```ts
// Correct
await unitOfWork.run(async () => {
  order.refund(amount, reason);
  await orders.save(order);
  await auditTrail.append({
    occurredAt: clock.now(),               // UTC
    actor: { id: actor.id, type: 'staff' },
    action: 'order.refunded',
    target: { type: 'order', id: order.id },
    outcome: 'success',
    details: { amount: amount.toString(), reasonCode: reason.code }, // no personal data, no secrets
    requestId: context.requestId,
    clientAddress: context.clientAddress,
  });
});
```

A response built from named fields:

```ts
// Correct
function toCustomerSummary(customer: Customer): CustomerSummary {
  return { id: customer.id, displayName: customer.displayName, maskedEmail: maskEmail(customer.email) };
}
```

## 8. Anti-Patterns

```ts
// Incorrect: the whole entity is serialised, including passwordHash, internalNotes and taxId.
return response.json(customer);
```

```ts
// Incorrect: key stored beside the data, static IV, unauthenticated mode.
const cipher = createCipheriv('aes-256-cbc', Buffer.from(row.encryptionKey, 'hex'), Buffer.alloc(16, 0));
```

```ts
// Incorrect: personal data and a card number in the log.
logger.info('Order placed', { customer, cardNumber: payment.cardNumber, shippingAddress });
// Correct form: logger.info('Order placed', { orderId: order.id, customerId: customer.id });
```

Other anti-patterns:

- **"Soft delete" as erasure.** A `deleted_at` flag leaves all the personal data in place.
- **Production dump on a laptop** to debug an issue. Reproduce with generated data, or query production through audited access.
- **Storing the card number "encrypted"** to avoid integrating the provider's tokenisation. Encryption does not remove PCI scope.
- **Audit by application log.** Logs are sampled, rotated and editable by operators.
- **Audit entries the application can update**, including "correcting" an entry. Append a new one.
- **Encrypting everything at field level**, which makes search, reporting and debugging painful without a threat it addresses. Encrypt what the classification says.
- **Cache key `order:4812` shared across tenants**, or a CDN caching `/account`.

## 9. Exceptions

- Public and internal data need none of the encryption or retention rules.
- Legal retention duties override erasure for the specific fields the law names (tax invoices). Keep those fields, delete the rest, and note the legal basis in the project profile.
- A project that must store card data (very rare; a payment processor) follows PCI DSS, which is stricter than this file, and DPROT-11 is replaced by that standard in the project profile.
- Where field-level encryption is required by DPROT-03 but the platform cannot provide separate key storage, stop and raise it with the user; do not store the key with the data as a workaround.
- Any lasting deviation: name the rule ID and reason in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] Every new field holding personal or sensitive data has a classification recorded.
- [ ] No new field was added without a purpose; card data is handled by the provider and only a token is stored.
- [ ] Restricted fields are encrypted at field level with an authenticated mode, a random nonce and a key version; keys come from the key service or secret manager.
- [ ] New personal data is covered by the retention table, the deletion job and the "erase customer" path, including caches, indexes and files.
- [ ] Responses, events and exports are built from explicit field mappings; no entity is serialised whole.
- [ ] No personal or restricted value appears in logs, URLs, traces or analytics events added by this change.
- [ ] Actions on money, permissions and sensitive data append an audit entry with actor, action, target, time, outcome and origin, and without secrets.
- [ ] The application role cannot update or delete audit entries.
- [ ] Responses with personal data are not cacheable by shared caches; cache keys include user and tenant.
- [ ] No production personal data was used in tests, fixtures, seeds or examples.
