# Unit Testing

> Scope: how to write unit tests (what a unit is, structure, assertions, speed and isolation, testing through public behaviour); what deserves a unit test is decided in testing-strategy.md and test doubles are detailed in mocking-and-test-doubles.md.
> Rule ID prefix: `UNIT`
> Related: [testing-strategy](./testing-strategy.md), [mocking-and-test-doubles](./mocking-and-test-doubles.md), [test-data-management](./test-data-management.md), [test-organization](./test-organization.md), [entities-and-models](../03-components-and-responsibilities/entities-and-models.md), [services-and-use-cases](../03-components-and-responsibilities/services-and-use-cases.md)

## At a glance

- **UNIT-01, UNIT-05** Run unit tests entirely in memory: no database, network, file system, broker or sleeping. Never depend on another test having run or on execution order.
- **UNIT-02, UNIT-07** Exercise code through the public interface a real caller uses and assert observable results. Never loosen access modifiers or reach private members by reflection or casts to test internals; extract the concept instead.
- **UNIT-03, UNIT-06** Every test has at least one assertion that fails when the behaviour is wrong. Never recompute the expected value with the production algorithm; state a literal worked out by hand.
- **UNIT-04** Control time, randomness, generated IDs and environment values that affect the result (fixed clock, seeded or stubbed generator).
- **UNIT-08** No branching or looping in tests that decides what is asserted (`if`, `try/catch` to assert, loops building expectations); use parameterised tests for tables of cases.

## 1. Purpose

Unit tests are the fastest and most precise check a project has: they run in milliseconds, need nothing installed, and point at the exact rule that broke. They are the right tool for business rules, calculations and decisions. This file defines how to write them so that they stay fast, readable and resistant to refactoring. It applies wherever the code contains logic; a project that is pure CRUD has few unit tests and that is correct (see [testing-strategy](./testing-strategy.md)).

## 2. Core Principles

- **A unit is a unit of behaviour, not a class.** "Placing an order reserves stock and computes the total" may involve an `Order`, its `OrderLine`s and a `Money` value object working together. Test them together through the entry point a caller would use. Isolating every class from its neighbours tests the wiring diagram instead of the behaviour.
- **Isolated from the outside world, not from the project's own code.** A unit test does not touch a database, the network, the file system, the real clock or other tests' state. It freely uses real domain objects.
- **Assert on outcomes.** Check the returned value, the resulting state, or the message sent across a boundary. Do not check how the code got there.
- **One reason to fail.** Each test checks one behaviour, so that its name says what broke when it fails.
- **Readable at a glance.** A reader sees the starting situation, the action and the expected result without scrolling to helpers or decoding loops.

## 3. Mandatory Rules

Words carry their RFC 2119 meaning. Every MUST and MUST NOT has an ID and a reason.

**MUST**

- **UNIT-01** A unit test MUST run entirely in memory: no database, network call, file system access, message broker or sleeping, because those make it slow and non-deterministic, and then it is an integration test with a misleading name. Tests that need them belong in [integration-testing](./integration-testing.md).
- **UNIT-02** A unit test MUST exercise the code through its public interface (the method a real caller uses) and assert on observable results, because tests bound to private methods, internal fields or call sequences break on every refactoring while the behaviour is unchanged, which makes refactoring expensive and the tests distrusted.
- **UNIT-03** Every unit test MUST contain at least one assertion that fails when the behaviour under test is wrong, because a test without a real assertion only proves the code does not throw.
- **UNIT-04** Time, randomness, generated identifiers and environment values that affect the result MUST be controlled by the test (a fixed clock, a seeded or stubbed generator), because otherwise the test passes today and fails at midnight, on the 31st, or in another time zone. See [test-data-management](./test-data-management.md).

**MUST NOT**

- **UNIT-05** A unit test MUST NOT depend on another test having run, or on execution order, because runners parallelise and reorder, and a dependent test fails for reasons unrelated to its subject. Each test builds the state it needs.
- **UNIT-06** Test code MUST NOT reproduce the production algorithm to compute the expected value (`expect(total).toBe(lines.reduce(…) * (1 + TAX_RATE))`), because the test then repeats any mistake in the algorithm. State the expected value as a literal worked out by hand.
- **UNIT-07** Access modifiers MUST NOT be loosened, and private members MUST NOT be reached through reflection or casts, in order to test internals, because that couples tests to structure and weakens encapsulation in production code. If a private piece seems to need its own tests, it is a separate concept: extract it and test its public interface.
- **UNIT-08** Tests MUST NOT contain branching or looping logic that decides what is asserted (`if`, `try/catch` used to assert, loops building expectations), because logic in tests has bugs and nobody tests the tests. Use parameterised tests for tables of cases.

**SHOULD**

- A test SHOULD follow Arrange, Act, Assert (also known as Given, When, Then), with the three parts visually separated by a blank line and exactly one Act.
- The Arrange step SHOULD show only the values that matter to this test and take the rest from builders (see [test-data-management](./test-data-management.md)).
- Boundary values SHOULD be tested explicitly: zero, one, the limit, one past the limit, empty collections, the maximum.
- Rejection paths SHOULD assert the specific error type (and code, where there is one), not just that something was thrown.
- Tables of inputs and outputs for one rule SHOULD use the runner's parameterised form (`it.each`, data providers, theories), with each row readable in the report.
- Value comparisons SHOULD use value equality on domain types (`toEqual(money('72.00'))`), not string formatting or floating point.
- A unit test SHOULD run in a few milliseconds; a whole unit suite in seconds.

**SHOULD NOT**

- A test SHOULD NOT assert on several unrelated behaviours. Several assertions about one outcome (status, total and line count of the placed order) are fine.
- Tests SHOULD NOT share mutable fixtures through `beforeEach` when a builder call in the test would be as short; hidden setup makes tests hard to read.
- Unit tests SHOULD NOT be written for code without logic (plain data holders, pass-through methods, framework configuration).
- Error message text SHOULD NOT be asserted word for word unless the text is itself the requirement.

**MAY**

- A use case MAY be unit tested with in-memory fakes for its ports when it contains decisions worth checking in isolation (see [mocking-and-test-doubles](./mocking-and-test-doubles.md)).
- Property-based tests MAY be used for rules with clear invariants (a total is never negative; splitting and summing money loses no cents).
- Several `expect` calls MAY follow one Act when they describe the same result.

## 4. Responsibilities

| Unit tests are for | Unit tests are not for (and what to use instead) |
| --- | --- |
| Domain rules and invariants on entities and value objects | SQL, mappings, migrations: [integration-testing](./integration-testing.md) |
| Calculations: prices, tax, discounts, shipping cost | HTTP routing, serialization, validation wiring: integration tests through the endpoint |
| State transitions: an order moves from `placed` to `paid` to `shipped`, and refuses illegal moves | Third-party API behaviour: adapter integration or contract tests |
| Decisions in a use case: which path is taken, what is refused | That the pieces are wired together: one integration test per use case |
| Pure functions: parsing, formatting, mapping with rules | Whole user journeys: [end-to-end-testing](./end-to-end-testing.md) |
| Policies: `OrderPolicy.canRefund` | Framework and library behaviour: not tested |

A unit test may depend on: the code under test, the project's own domain types, test builders, fakes and stubs for ports. It may not depend on: the framework's application container, a running server, real infrastructure, global state.

## 5. Implementation Guidelines

### Structure

```ts
it('describes the expected behaviour in a sentence', () => {
  // Arrange: the situation, with only the relevant details visible
  // Act: one call
  // Assert: the outcome
});
```

The comments are not needed when blank lines separate the parts. Keep the Act a single statement; if two calls are needed to produce the behaviour, the first is part of the Arrange.

### Choosing what to assert

Prefer, in this order:

1. **Returned value.** The simplest and most stable.
2. **State of the object or of a fake** after the call (`order.status`, `orders.findById(id)` on an in-memory repository).
3. **A message sent across a boundary the code owns** (the `OrderPlaced` event that was published, the email handed to the mailer port), captured by a fake or spy.

Verifying that an internal collaborator was called with certain arguments is the last resort, for outgoing commands that leave no other trace. See [mocking-and-test-doubles](./mocking-and-test-doubles.md).

### Testing use cases

When a use case has decisions (check stock, check credit limit, choose a payment path), unit test it with fakes for its ports: an in-memory `OrderRepository`, a `FakePaymentGateway` that can be told to decline. Assert on what ends up in the repository and what the gateway recorded. When a use case is three lines of load, call, save, skip the unit test and cover it with an integration test.

### Designing for testability without over-building

- Pass dependencies in (constructor or parameter). That is all a unit test needs; an interface is required only where a double must replace something slow or external. Do not introduce an interface per class "for testing". See [interfaces-and-abstractions](../03-components-and-responsibilities/interfaces-and-abstractions.md).
- Pass the current time in, or inject a `Clock`. Do not call the system clock inside domain logic.
- Keep logic out of constructors, static initialisers and framework callbacks, where tests cannot reach it easily.
- Separate decisions from effects: a pure function that decides ("which lines can ship today?") and a thin shell that performs the effects is easy to unit test without any doubles.

### Names

A test name is a sentence stating the behaviour: subject in the `describe`, expectation in the `it`. Conventions are in [test-organization](./test-organization.md).

## 6. Decision Criteria

```text
Should this be a unit test?
├─ Does the code contain a rule, calculation, branch or state transition?
│   ├─ no  → no unit test. Cover through an integration test. Stop.
│   └─ yes → Can it be exercised without real I/O?
│            ├─ yes → unit test.
│            └─ no  → Can the decision be separated from the I/O (pure function + thin shell)?
│                     ├─ yes, cheaply → separate, unit test the decision.
│                     └─ no           → integration test.

How big is the unit?
├─ Domain objects that collaborate → test them together, real objects, no doubles.
├─ Use case with ports             → real domain objects, fakes for the ports.
└─ Never smaller than something a caller would actually call.
```

When **not** to unit test: getters and setters, DTOs, constructors that assign fields, one-line delegations, framework configuration, code that is only a query (test the query against the database instead).

## 7. Recommended Examples

A value object and its boundaries:

```ts
// Correct
describe('Money', () => {
  it('adds amounts in the same currency', () => {
    expect(money('19.99', 'EUR').add(money('0.01', 'EUR'))).toEqual(money('20.00', 'EUR'));
  });

  it('refuses to add different currencies', () => {
    expect(() => money('10.00', 'EUR').add(money('10.00', 'USD'))).toThrow(CurrencyMismatch);
  });

  it('splits an amount without losing cents', () => {
    const parts = money('10.00', 'EUR').splitInto(3);

    expect(parts).toEqual([money('3.34', 'EUR'), money('3.33', 'EUR'), money('3.33', 'EUR')]);
  });
});
```

A parameterised table for one rule:

```ts
// Correct
describe('shippingCostFor', () => {
  it.each([
    { orderTotal: '0.01',  country: 'DE', expected: '4.90' },
    { orderTotal: '49.99', country: 'DE', expected: '4.90' },
    { orderTotal: '50.00', country: 'DE', expected: '0.00' }, // free shipping starts exactly at 50
    { orderTotal: '50.00', country: 'CH', expected: '12.00' }, // no free shipping outside the EU
  ])('charges $expected for an order of $orderTotal to $country', ({ orderTotal, country, expected }) => {
    expect(shippingCostFor(money(orderTotal), country)).toEqual(money(expected));
  });
});
```

A use case with fakes, asserting on outcomes:

```ts
// Correct
describe('PlaceOrder', () => {
  it('stores a paid order and reserves stock when the payment is accepted', async () => {
    const orders = new InMemoryOrderRepository();
    const stock = new InMemoryStock({ 'MUG-01': 5 });
    const payments = new FakePaymentGateway();
    const placeOrder = new PlaceOrder(orders, stock, payments, fixedClock('2026-03-01T10:00:00Z'));

    const result = await placeOrder.execute({ customerId: 'cus_1', lines: [{ sku: 'MUG-01', quantity: 2 }] });

    const stored = await orders.getById(result.orderId);
    expect(stored.status).toBe('paid');
    expect(stock.available('MUG-01')).toBe(3);
    expect(payments.charges).toEqual([{ orderId: result.orderId, amount: money('25.80') }]);
  });

  it('does not store the order or reserve stock when the payment is declined', async () => {
    const orders = new InMemoryOrderRepository();
    const stock = new InMemoryStock({ 'MUG-01': 5 });
    const payments = new FakePaymentGateway().decliningWith('insufficient_funds');
    const placeOrder = new PlaceOrder(orders, stock, payments, fixedClock('2026-03-01T10:00:00Z'));

    await expect(placeOrder.execute({ customerId: 'cus_1', lines: [{ sku: 'MUG-01', quantity: 2 }] }))
      .rejects.toThrow(PaymentDeclined);

    expect(await orders.count()).toBe(0);
    expect(stock.available('MUG-01')).toBe(5);
  });
});
```

These tests survive any internal reorganisation of `PlaceOrder` as long as the outcome is the same.

## 8. Anti-Patterns

```ts
// Incorrect: tests a private method through a cast. Renaming or inlining it breaks the test; behaviour is unchanged.
it('calculates the line subtotal', () => {
  expect((order as any).calculateLineSubtotal(line)).toBe(25.8);
});
```

```ts
// Incorrect: the expected value is computed with the same formula as the production code (UNIT-06).
it('adds tax', () => {
  const net = 100;
  expect(invoice.totalFor(net)).toBe(net + net * TAX_RATE);
});
// Correct form: expect(invoice.totalFor(money('100.00'))).toEqual(money('119.00'));
```

```ts
// Incorrect: logic in the test, several behaviours, and a name that says nothing.
it('works', () => {
  for (const status of ['placed', 'paid', 'shipped', 'cancelled']) {
    const order = anOrder().withStatus(status).build();
    try {
      order.cancel();
      if (status === 'shipped') fail('should not cancel');
    } catch (error) {
      if (status !== 'shipped') throw error;
    }
  }
});
```

```ts
// Incorrect: depends on the real date. Fails every year on 1 January and in other time zones.
it('marks last year\'s invoice as overdue', () => {
  const invoice = anInvoice().dueOn(new Date('2026-01-31')).build();
  expect(invoice.isOverdue()).toBe(true); // isOverdue() calls new Date() inside
});
```

Other anti-patterns:

- **One test class per production class, one test method per production method**, regardless of behaviour. Organise by behaviour.
- **Mock-heavy "unit" tests of a pass-through service** that assert `repository.save` was called. They cost effort and catch nothing.
- **Giant setup blocks** shared by all tests in a file, where each test uses a tenth of it and none shows what matters.
- **Asserting too much**: comparing the whole object including generated IDs and timestamps, so the test breaks whenever a field is added.
- **Asserting too little**: `expect(result).toBeDefined()`.
- **Sleeping** to wait for something. In a unit test nothing is asynchronous beyond what you can await.

## 9. Exceptions

- Legacy code that cannot be reached through a public interface may be given temporary characterisation tests at whatever seam exists before it is refactored; replace them with behaviour tests afterwards (see [refactoring](../07-quality-and-maintainability/refactoring.md)).
- A unit test may read a small static file shipped next to it (a sample invoice XML to parse) when the file is the input being tested; this does not make it an integration test.
- A loop in a test is acceptable for a property-style check with a single assertion in its body, when the runner has no parameterised form.
- Lasting deviations (for example a project that deliberately isolates every class) are recorded in `.ai/project/profile.md` with the rule ID.

## 10. Verification Checklist

- [ ] The test runs with no database, network, file system or real clock, and finishes in milliseconds.
- [ ] It calls the code through the interface a real caller would use.
- [ ] It asserts on a returned value, resulting state or a message at a boundary, not on internal calls.
- [ ] The expected value is a literal, not recomputed with the production formula.
- [ ] The name states the behaviour; a failure message alone tells what broke.
- [ ] Arrange shows only relevant values; there is one Act.
- [ ] Boundaries and rejection paths of the rule are covered, with the specific error asserted.
- [ ] There is no `if`, `try/catch` or hand-rolled loop deciding the assertion.
- [ ] The test passes alone, in any order, and when run repeatedly.
- [ ] The test was seen to fail when the behaviour was broken (or was written before the code).
