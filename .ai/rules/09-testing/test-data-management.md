# Test Data Management

> Scope: how tests get their data (builders and factories, fixtures, seeding, isolation, control of time and randomness, and the ban on production data); the isolation mechanics of database tests are in integration-testing.md.
> Rule ID prefix: `TDATA`
> Related: [testing-strategy](./testing-strategy.md), [unit-testing](./unit-testing.md), [integration-testing](./integration-testing.md), [end-to-end-testing](./end-to-end-testing.md), [test-organization](./test-organization.md), [data-protection](../08-security/data-protection.md), [secrets-management](../08-security/secrets-management.md)

## At a glance

- **TDATA-01, TDATA-02** Each test creates or declares the data it depends on, never relying on records from another test, an earlier run or manual setup. No shared mutable state between tests (module-level objects, static collections, shared rows).
- **TDATA-03, TDATA-08** Fix the values that affect assertions: current time, time zone, locale, random numbers, generated IDs. Never depend on today being before or after a hard-coded date; derive dates from the fixed clock.
- **TDATA-04** Create test data through code that stays valid when the model changes (builders, factories, the app's use cases), not full object literals or raw SQL inserts scattered across tests.
- **TDATA-05, TDATA-07** Use contact and payment data that cannot reach a real person: reserved domains (`example.com`, `*.test`), fictional phone ranges, the provider's published test cards. No real secrets, tokens, keys or passwords in test data.
- **TDATA-06** Never use production data in tests, fixtures, seeds, local databases or examples (no dumps, exported rows or "one real customer"), except an irreversibly anonymised copy prepared under section 9 (DPROT-12). Use synthetic data.

## 1. Purpose

Most unreadable and most flaky tests have a data problem: forty lines of setup hiding the one value that matters, a shared fixture that five tests modify, a date that was in the future when the test was written, a copy of the production database on a laptop. This file defines how test data is created, kept separate and kept safe. It applies to tests at every level.

## 2. Core Principles

- **A test shows the data that matters to it and nothing else.** The reader should see why the result follows from the setup. Everything irrelevant comes from defaults.
- **Each test owns its data.** A test creates what it needs and is unaffected by what other tests create. Shared mutable data couples tests invisibly.
- **Valid by default.** A builder with no arguments yields an object that passes all the domain's rules, so tests only describe deviations from "a normal order".
- **Deterministic.** The same test produces the same data on every run. Time, randomness and generated IDs are pinned or irrelevant to the assertions.
- **Synthetic.** Test data is invented. Real customers' data does not leave production.

## 3. Mandatory Rules

Words carry their RFC 2119 meaning. Every MUST and MUST NOT has an ID and a reason.

**MUST**

- **TDATA-01** Each test MUST create or explicitly declare the data it depends on, and MUST NOT rely on records created by another test, by a previous run, or by hand in a shared database, because such tests fail when run alone, in parallel or in a different order, and nobody can tell from the test why its assertion should hold.
- **TDATA-03** Values that the system reads from its surroundings and that affect assertions (current time, time zone, locale, random numbers, generated identifiers) MUST be fixed by the test, because uncontrolled, they make tests fail at month ends, daylight-saving changes, on other machines, or once in a thousand runs.
- **TDATA-04** Test data MUST be created through code that keeps it valid when the model changes (builders, factories, or the application's own use cases), not by scattering full object literals or raw SQL inserts across test files, because a new required field then breaks hundreds of tests instead of one builder.
- **TDATA-05** Email addresses, phone numbers, domains and payment details in test data MUST be ones that cannot reach a real person or account: reserved domains (`example.com`, `example.org`, `*.test`), documented fictional phone ranges, and the payment provider's published test card numbers. Reason: test environments do send messages and do call sandboxes, and an invented address may belong to someone.

**MUST NOT**

- **TDATA-02** Tests MUST NOT share mutable state: no module-level objects that tests modify, no static collections filled by one test and read by another, no shared database rows that tests update. Reason: one test's change becomes another test's failure, and the failing test is not the one with the fault. Shared *immutable* reference data is allowed (section 9).
- **TDATA-06** Production data MUST NOT be used in tests, fixtures, seeds, local databases or examples, except an irreversibly anonymised copy prepared under the conditions in section 9 (see DPROT-12): no dumps, no exported rows, no "one real customer to reproduce the bug". Reason: test environments, repositories and CI logs have far weaker access control than production, so this is a data breach waiting for an audience; see DPROT-12 in [data-protection](../08-security/data-protection.md). Reproduce the shape of the problem with synthetic data.
- **TDATA-07** Test data and fixtures MUST NOT contain real secrets, tokens, keys or passwords, because fixtures are committed and read by everyone. Use obviously fake values; see SECRET-15 in [secrets-management](../08-security/secrets-management.md).
- **TDATA-08** Tests MUST NOT depend on the current date being before or after a hard-coded date (`expiresAt: '2027-01-01'` assumed to be in the future), because the test starts failing the day the date passes. Derive dates from the fixed clock (`clock.now() + 30 days`) or fix the clock.

**SHOULD**

- Each important entity SHOULD have one builder or factory with sensible valid defaults and named ways to vary it (`anOrder().paid().withLine(…)`).
- A test SHOULD state explicitly every value its assertion depends on, even if it equals the builder default, so that changing a default cannot silently change what the test means.
- Defaults that must be unique (email, order number, SKU) SHOULD be generated from a counter or a seeded generator so that two built objects do not collide.
- When random data is generated (a faker library), the seed SHOULD be fixed, or logged on failure so the run can be reproduced; assertions SHOULD never depend on the random values.
- Large or structured inputs (a carrier's XML response, a sample invoice PDF) SHOULD live as fixture files next to the tests that use them, small and trimmed to what the test needs.
- Seed data for local development and end-to-end environments SHOULD be produced by a script in the repository that uses the same factories, so every environment can be rebuilt.
- If realistic volumes or distributions are needed (performance tests), data SHOULD be generated synthetically; if derived from production at all, it SHOULD pass through irreversible anonymisation approved by the data owner, outside this repository.

**SHOULD NOT**

- Tests SHOULD NOT load one large shared fixture set ("the test database") that all tests read; each test then depends on all of it, and nobody can change it safely.
- Builders SHOULD NOT contain business logic or randomness that changes the meaning of the object from run to run (a random status).
- "Magic" values SHOULD NOT be used without meaning; name them or make them obviously arbitrary (`anyValidSku()`).
- Fixture files SHOULD NOT be recorded responses pasted whole with real identifiers, account numbers or tokens in them; scrub before committing.

**MAY**

- Simple value construction MAY use plain helper functions (`money('12.90')`) instead of builders.
- Small projects MAY use the framework's model factories as their builders.
- Snapshot-style golden files MAY be used for stable, structured outputs (a rendered invoice) when reviewed on change.

## 4. Responsibilities

| Mechanism | What it is | Use it for | Avoid it for |
| --- | --- | --- | --- |
| **Builder / Object Mother** | Code that constructs a valid domain object with defaults and named variations | Unit tests and anywhere objects are built in memory | — |
| **Factory (persisting)** | A builder that also inserts the row, creating required parents | Integration tests arranging database state | Unit tests (they must not touch the database) |
| **Fixture file** | Static file read by a test | External payloads, documents, large structured input | Entities that code could build |
| **Seed script** | Populates an environment with a baseline dataset | Local development, demo, end-to-end environments, reference data | Per-test state |
| **Fake clock / ID generator** | Fixed sources for time and identifiers | Any test whose result depends on them | — |
| **Application API / use cases** | Creating state the way a user would | End-to-end setup; multi-step integration scenarios | Bulk setup where speed matters |

Not here: how database tests are isolated (transactions, truncation: [integration-testing](./integration-testing.md)); where builders and fixtures live in the tree ([test-organization](./test-organization.md)); classification and anonymisation of real data ([data-protection](../08-security/data-protection.md)).

## 5. Implementation Guidelines

### Builders

One per aggregate or important entity, in the shared test-support folder. Rules of thumb:

- No arguments yields a valid, typical object: a placed order with one line for an existing customer.
- Variations are named after the business situation, not the field: `.paid()`, `.shippedOn(date)`, `.forCustomer(customer)`, `.withLine({ sku, quantity, unitPrice })`.
- The builder goes through the domain's own constructors or factory methods where possible, so that it cannot create states the domain forbids. For states that are only reachable through history (a shipped order), either replay the steps (`place → pay → ship`) or use a clearly named reconstitution method the domain provides for persistence.
- When a field is added to the entity, the builder gets a default, and existing tests keep compiling and passing.

### Persisting factories

Built on top of the builders: build the object, insert it with its required parents (an order needs a customer), return it with real IDs. Keep them explicit about what they insert so a test can count rows.

### Controlling time and identifiers

- Inject a `Clock`; tests pass `fixedClock('2026-03-01T10:00:00Z')`. Use UTC instants in tests and state the zone when a rule depends on local time.
- Test the awkward moments on purpose: end of month, leap day, daylight-saving change, year boundary.
- Inject the ID generator where tests need known IDs; otherwise assert on shape, not value.

### Uniqueness and parallel runs

Generate unique fields with a per-process counter combined with a worker ID (`customer-3-17@example.test`), so parallel workers do not collide. Scope assertions to the test's own data (`orders for this customer`) instead of counting all rows.

### Fixture files

Keep them next to the test, named for what they represent (`carrier-label-created.json`, `gateway-card-declined.json`). Trim to the fields used. Remove real names, addresses, account numbers and tokens when the file started as a recorded response. Prefer building in code when the payload is small.

### Reproducing a production bug

Find what about the data triggers the bug (an order with a zero-quantity line; a customer name with an apostrophe), then build that situation with synthetic values. The regression test documents the trigger; the real record stays in production.

## 6. Decision Criteria

```text
How do I get the data for this test?
├─ A simple value (money, date, SKU)                  → literal or small helper.
├─ A domain object in memory                          → builder with only the relevant overrides.
├─ Rows in the database                               → persisting factory, per test.
├─ An external payload or document                    → fixture file, trimmed and scrubbed.
├─ A whole environment baseline (dev, demo, E2E)      → seed script using the factories.
└─ "The real data from production would be easiest"   → no. Build a synthetic equivalent (TDATA-06).

Should this data be shared between tests?
├─ Immutable reference data (countries, tax rates table) → may be created once per run.
└─ Anything a test changes or that differs per test       → per test.
```

By size: a small project needs a handful of factory functions and a seed script. A medium one adds builders per aggregate with named variations and a fixed clock. A large one adds per-module test-support packages, parallel-safe unique data, and synthetic data generators for volume tests.

## 7. Recommended Examples

A builder with valid defaults and business-named variations:

```ts
// Correct
export function anOrder(): OrderBuilder {
  return new OrderBuilder();
}

class OrderBuilder {
  private customerId: CustomerId = customerId(`cus_${nextSequence()}`);
  private lines: OrderLineInput[] = []; // empty means: use the default line
  private placedAt = new Date('2026-03-01T10:00:00Z');
  private steps: Array<(order: Order) => void> = [];

  forCustomer(customer: Customer): this { this.customerId = customer.id; return this; }
  withLine(line: OrderLineInput): this { this.lines.push(line); return this; }
  placedOn(isoInstant: string): this { this.placedAt = new Date(isoInstant); return this; }
  paid(): this { this.steps.push((order) => order.markPaid(paymentReference('pay_test_1'))); return this; }
  shipped(): this { this.paid(); this.steps.push((order) => order.markShipped(trackingNumber('TRACK-1'))); return this; }

  build(): Order {
    const lines = this.lines.length > 0 ? this.lines : [{ sku: 'MUG-01', quantity: 1, unitPrice: money('12.90') }];
    const order = Order.place({ customerId: this.customerId, lines, placedAt: this.placedAt });
    this.steps.forEach((step) => step(order)); // reaches later states through the domain's own transitions
    return order;
  }

}
```

A test that shows only what matters:

```ts
// Correct
it('refuses to cancel an order that has shipped', () => {
  const order = anOrder().shipped().build();

  expect(() => order.cancel()).toThrow(OrderAlreadyShipped);
});
```

A date-dependent rule with a fixed clock and derived dates:

```ts
// Correct
it('marks an invoice overdue the day after its due date', () => {
  const clock = fixedClock('2026-03-16T00:00:00Z');
  const invoice = anInvoice().dueOn('2026-03-15').build();

  expect(invoice.isOverdue(clock.now())).toBe(true);
});
```

A persisting factory that creates required parents and unique values:

```ts
// Correct
export async function insertOrder(overrides: Partial<OrderRow> = {}): Promise<OrderRow> {
  const customerId = overrides.customerId ?? (await insertCustomer()).id;
  const row: OrderRow = {
    id: newTestId('ord'),
    orderNumber: `T-${workerId()}-${nextSequence()}`,
    customerId,
    status: 'placed',
    totalAmount: '12.90',
    currency: 'EUR',
    placedAt: '2026-03-01T10:00:00Z',
    ...overrides,
  };
  await testDatabase().insert('orders', row);
  return row;
}
```

## 8. Anti-Patterns

```ts
// Incorrect: shared mutable fixture. The second test fails or passes depending on whether the first ran.
const sharedOrder = anOrder().build();

it('can be paid', () => { sharedOrder.markPaid(paymentReference('pay_1')); expect(sharedOrder.status).toBe('paid'); });
it('can be cancelled while unpaid', () => { sharedOrder.cancel(); expect(sharedOrder.status).toBe('cancelled'); });
```

```ts
// Incorrect: the one relevant value (country) is buried in a full literal repeated in every test (TDATA-04).
const customer = { id: 'c1', firstName: 'John', lastName: 'Smith', email: 'john@gmail.com', phone: '+4915112345678',
  street: 'Hauptstr. 1', city: 'Berlin', postcode: '10115', country: 'CH', createdAt: new Date(), marketingOptIn: false,
  loyaltyTier: 'none', vatId: null };
// Also: a real mail domain and a plausible real phone number (TDATA-05), and an uncontrolled timestamp (TDATA-03).
```

```ts
// Incorrect: a time bomb. Passes until 1 January 2027.
const code = aDiscountCode({ validUntil: new Date('2027-01-01') });
expect(code.isValid()).toBe(true); // isValid() reads the system clock
```

```text
# Incorrect: production data in the repository.
tests/fixtures/customers-prod-export-2026-11.csv
tests/fixtures/prod-dump.sql
```

Other anti-patterns:

- **The general fixture.** A giant seed with "customer 7 has three orders, one refunded" that tests refer to by magic ID. Nobody knows which tests need which rows.
- **Depending on auto-increment IDs** (`expect(order.id).toBe(1)`).
- **Random data in assertions.** `faker.commerce.price()` as input and a hard-coded expected total.
- **Cleanup only in `afterEach`.** A crashed test leaves rows that break the next run. Clean before.
- **A builder that silently creates invalid objects** by setting fields directly past the domain's rules, so tests exercise states that cannot exist.
- **Copying a customer's real order into a fixture "just to reproduce"**, then committing it.

## 9. Exceptions

- Immutable reference data (country codes, currencies, a fixed tax table) may be loaded once per test run and shared.
- Read-only expensive resources (a started container, a compiled schema) are shared across tests; that is infrastructure, not data.
- Domain rules sometimes need invalid or legacy states that the domain's constructors refuse (data from before a rule existed). A builder may offer a clearly named escape hatch (`.reconstitutedFromLegacyRow(…)`) for those tests.
- Anonymised production-derived datasets are acceptable only when the anonymisation is irreversible, approved by the data owner, performed outside the repository, and recorded in `.ai/project/profile.md`. Pseudonymised data (names swapped, IDs kept) is still personal data and is not acceptable.
- There is no exception to TDATA-06 for debugging urgency.

## 10. Verification Checklist

- [ ] Each new test builds its own data; it passes alone, in any order and in parallel.
- [ ] No module-level or static mutable object is shared between tests.
- [ ] Setup shows only the values relevant to the assertion; the rest comes from a builder or factory.
- [ ] Every value the assertion depends on is stated in the test.
- [ ] Time, time zone, randomness and IDs that affect the result are fixed; no hard-coded "future" date.
- [ ] Unique fields are generated so parallel tests cannot collide; assertions are scoped to the test's own data.
- [ ] Emails, phones and domains are reserved test values; payment details are the provider's published test values.
- [ ] No production data, real personal data or real secret appears in tests, fixtures, seeds or snapshots.
- [ ] New entity fields got a default in the builder instead of edits across many tests.
- [ ] Fixture files are trimmed, scrubbed and stored next to the tests that use them.
