# Mocking and Test Doubles

> Scope: when and how to replace a real collaborator in a test (dummy, stub, spy, mock, fake), where the replacement belongs, and how to avoid over-mocking; which level a test belongs at is in testing-strategy.md.
> Rule ID prefix: `MOCK`
> Related: [testing-strategy](./testing-strategy.md), [unit-testing](./unit-testing.md), [integration-testing](./integration-testing.md), [test-data-management](./test-data-management.md), [interfaces-and-abstractions](../03-components-and-responsibilities/interfaces-and-abstractions.md), [adapter-pattern](../04-design-patterns/adapter-pattern.md), [dependency-injection](../03-components-and-responsibilities/dependency-injection.md)

## At a glance

- **MOCK-01, MOCK-02, MOCK-03** Every port doubled in tests has its real implementation verified by integration or contract tests. Fakes honour the real contract tests rely on; stubbed responses use the shapes, error codes and failure modes the real collaborator produces.
- **MOCK-04** Reset or restore doubles and global patches (module mocks, patched clocks, environment overrides) after each test.
- **MOCK-05, MOCK-06** Never double the unit under test or part of it (partial mocks, stubbing its own method). Never assert interactions with collaborators queried for data; stub queries, verify only outgoing commands.
- **MOCK-07, MOCK-08** Never mock domain objects, value objects or DTOs; build them. Never mock types the project does not own (ORM, HTTP client, cloud SDK, framework request); double your own port or use an integration test.
- **MOCK-09** Never add an interface to a fast, deterministic class only so a mocking library can replace it.

## 1. Purpose

A test double stands in for a real collaborator so that a test can be fast, deterministic and able to simulate situations that are hard to produce for real (the payment gateway declines, the carrier API times out). Used at the right boundaries, doubles make tests better. Used everywhere, they produce suites that pass while the application is broken and that fail whenever code is reorganised. This file says which double to use, where, and when to use the real thing instead. It applies to all automated tests.

## 2. Core Principles

- **Real by default.** Use the real collaborator when it is fast and deterministic: domain objects, value objects, pure functions, in-process helpers. A double is justified by a concrete problem with the real thing (slow, non-deterministic, external, has side effects, hard to put into the needed state).
- **Replace at the edge of the system.** The right places are the ports to the outside world: payment gateway, email, clock, random source, message broker, third-party APIs, and sometimes persistence. Inside the edge, objects are real.
- **Double what you own.** Replace the project's own interface (`PaymentGateway`), not the vendor SDK or HTTP client behind it. The project controls its own interface; it does not control how a library behaves, and a hand-written imitation of the library encodes guesses.
- **State over interaction.** Prefer checking what resulted over checking which calls were made. Interaction checks are for outgoing commands whose only observable effect is the call itself.
- **A double is a claim about the real thing.** Every stubbed response says "the real collaborator behaves like this". Something else must prove that claim: an integration or contract test of the real implementation.

## 3. Mandatory Rules

Words carry their RFC 2119 meaning. Every MUST and MUST NOT has an ID and a reason.

**MUST**

- **MOCK-01** Every port that is replaced by a double in tests MUST have its real implementation verified by integration or contract tests, because otherwise nothing checks that the real collaborator behaves the way the double pretends, and the suite is green while production fails. See [integration-testing](./integration-testing.md).
- **MOCK-02** A hand-written fake MUST honour the same behavioural contract as the real implementation for the behaviour tests rely on (an in-memory `OrderRepository` returns what was saved, rejects a duplicate order number, returns nothing for an unknown ID), because a fake that is more forgiving than the real thing hides defects. Where practical, run one shared set of contract tests against both.
- **MOCK-03** Stubbed responses and fake behaviour MUST be realistic: the shapes, error codes and failure modes the real collaborator actually produces, because tests built on impossible responses verify code paths that never run and miss the ones that do.
- **MOCK-04** Doubles and any global patching (module mocks, patched clocks, environment overrides) MUST be reset or restored after each test, because leftover stubs change the behaviour of later tests and make failures depend on order.

**MUST NOT**

- **MOCK-05** A test MUST NOT replace the unit it is testing, or part of it, with a double (partial mocks, stubbing a method of the class under test), because the test then verifies the double. If part of a class needs replacing to test the rest, the class has two responsibilities: split it.
- **MOCK-06** Tests MUST NOT assert on interactions with collaborators that are queried for data (verifying that `orderRepository.findById` was called once), because how many times and in what order the code reads is implementation detail; such tests break on harmless changes such as caching or reordering and detect no defects. Stub queries; verify only outgoing commands.
- **MOCK-07** Domain objects, value objects and DTOs MUST NOT be mocked, because they are cheap to construct for real, and a mocked `Order` has none of the rules the test should be exercising. Build them with builders ([test-data-management](./test-data-management.md)).
- **MOCK-08** Tests MUST NOT mock types the project does not own (the ORM, the HTTP client, the cloud SDK, the framework's request object) to test code that uses them directly, because the mock encodes the author's belief about the library, which is the thing most likely to be wrong. Wrap the dependency behind an own interface and double that, or test against the real thing in an integration test.
- **MOCK-09** An interface MUST NOT be added to a class solely so that a mocking library can replace it, when the real class is fast and deterministic, because it adds an abstraction with no second implementation and no design purpose. See [interfaces-and-abstractions](../03-components-and-responsibilities/interfaces-and-abstractions.md).

**SHOULD**

- For a port used by many tests (repository, payment gateway, mailer, clock), the project SHOULD keep one hand-written fake in a shared test-support location instead of configuring a mock in each test.
- A test SHOULD use at most a couple of doubles. Needing five or more signals a unit with too many dependencies or a test at the wrong level.
- Doubles SHOULD be passed in through the constructor or parameters, the same way production wiring does it, not installed by patching module internals.
- Time SHOULD be controlled through an injected clock, or the runner's fake timers when the code uses timers directly.
- Outgoing HTTP in adapter tests SHOULD be intercepted at the network level by a stub server (see [integration-testing](./integration-testing.md)), not by mocking the client's methods.
- Interaction assertions SHOULD check the meaningful arguments (the recipient and template of the email), not every argument or the exact number of unrelated calls.

**SHOULD NOT**

- Mocking libraries' strict modes that fail on any unexpected call SHOULD NOT be the default; they couple the test to every interaction.
- Tests SHOULD NOT chain stubs several levels deep (`mock.a().b().c()` returning mocks); that mirrors structure the code should not depend on.
- A double SHOULD NOT contain business logic of its own beyond what the contract requires.

**MAY**

- A mocking library MAY be used for one-off stubs and spies where writing a fake class would be more code than it is worth.
- Framework-level module mocking MAY be used at the composition boundary of legacy code that has no injection point, as a step towards introducing one.
- A real implementation MAY be used instead of a fake whenever it is fast enough (an embedded key-value store, a real serializer).

## 4. Responsibilities

### The five kinds of double

| Kind | What it does | Use it when | Shop example |
| --- | --- | --- | --- |
| **Dummy** | Fills a parameter; never used | The signature needs a value the test does not care about | A `Logger` passed to a constructor |
| **Stub** | Returns canned answers to queries | The code needs input from a collaborator | An exchange-rate provider that returns `1.08` |
| **Spy** | Records the calls it receives so the test can inspect them afterwards | An outgoing command must be verified | A mailer that records sent messages |
| **Mock** | Pre-programmed with expectations; fails if they are not met | Rarely; the interaction itself is the contract and order or count matters | Verifying the gateway is charged exactly once per order |
| **Fake** | A working, simplified implementation | A port is used by many tests and state matters | `InMemoryOrderRepository`, `FakePaymentGateway`, `FixedClock` |

People say "mock" for all five. The distinction that matters in practice: stubs and fakes feed the code and support assertions on results; spies and mocks assert on calls.

### What to replace and what to keep real

| Collaborator | In unit tests | In integration / component tests |
| --- | --- | --- |
| Entities, value objects, domain services, policies | Real | Real |
| Pure helpers, mappers, validators | Real | Real |
| Clock, ID generator, random source | Fixed fake | Fixed fake where results depend on it |
| Repository / persistence port | In-memory fake (only when the use case has decisions worth unit testing) | Real database |
| Payment gateway, carrier, email, SMS (third parties) | Fake or spy of the project's own port | Stub server at the HTTP boundary |
| Message bus / event publisher | Recording fake | Real broker, or recording fake in component tests |
| Another module of the same application | Real, through its public API; fake only if it is slow or has side effects | Real |
| Framework, ORM, HTTP client, SDK | Never mocked directly | Real |

## 5. Implementation Guidelines

### Writing a fake

Keep it small, obvious and in the test-support folder (see [test-organization](./test-organization.md)). Give it the port's interface plus a few test-only helpers for arranging and inspecting (`decliningWith(reason)`, `charges`). It must not grow features the real implementation lacks.

For persistence fakes, write the behavioural checks once as a function that takes a repository factory, and run it for both the fake and the real implementation:

```ts
// Correct: one contract, two implementations
export function orderRepositoryContract(create: () => Promise<OrderRepository>) {
  it('returns a saved order by its ID', async () => {
    const repository = await create();
    const order = anOrder().build();

    await repository.save(order);

    expect(await repository.findById(order.id)).toEqual(order);
  });

  it('returns nothing for an unknown ID', async () => {
    const repository = await create();

    expect(await repository.findById(unknownOrderId())).toBeUndefined();
  });

  it('rejects a second order with the same order number', async () => {
    const repository = await create();
    await repository.save(anOrder().withNumber('2026-000123').build());

    await expect(repository.save(anOrder().withNumber('2026-000123').build())).rejects.toThrow(DuplicateOrderNumber);
  });
}

describe('InMemoryOrderRepository', () => orderRepositoryContract(async () => new InMemoryOrderRepository()));
describe('SqlOrderRepository', () => orderRepositoryContract(async () => new SqlOrderRepository(await testDatabase())));
```

### Commands and queries

- A **query** returns data and changes nothing (`findById`, `getRate`). Stub it or use a fake. Never verify it was called.
- A **command** changes something outside (`charge`, `send`, `publish`). When the effect is visible in a fake's state, assert on the state. When the call is the only evidence, use a spy and assert on what was sent.

### Do I need a double at all?

Many tests need none. Domain logic takes values in and gives values out. If a function needs five collaborators mocked to be tested, consider separating the decision (pure, no doubles) from the orchestration (thin, covered by an integration test).

### Small projects

A small CRUD project that uses the ORM directly in its services should not introduce repository interfaces in order to mock them. Test those services through integration tests against the real database, and keep doubles for the true externals (payment, email).

## 6. Decision Criteria

```text
The code under test uses a collaborator. What do I do with it in this test?
├─ Is it fast, deterministic and free of outside effects (domain object, pure function)?
│    → use the real one. Stop.
├─ Is it a type we do not own (ORM, HTTP client, SDK)?
│    → do not mock it. Either test this code in an integration test,
│      or put our own port in front of it and double the port.
├─ Is it our own port to something external or slow?
│    ├─ Does the test need it to hold state or is it used by many tests? → fake.
│    ├─ Does the test only need it to answer?                            → stub.
│    └─ Is the call itself the behaviour to verify?                      → spy (or mock if order/count is the contract).
└─ Is it only there to satisfy a signature?                               → dummy.

Fake or mocking library?
├─ Used in more than two or three tests, or has state → hand-written fake.
└─ One-off                                             → library stub or spy.
```

## 7. Recommended Examples

A fake for a port the project owns:

```ts
// Correct
class FakePaymentGateway implements PaymentGateway {
  readonly charges: Array<{ orderId: OrderId; amount: Money }> = [];
  private declineReason?: string;

  decliningWith(reason: string): this {
    this.declineReason = reason;
    return this;
  }

  async charge(orderId: OrderId, amount: Money): Promise<PaymentReference> {
    if (this.declineReason) throw new PaymentDeclined(this.declineReason); // same error type as the real adapter
    this.charges.push({ orderId, amount });
    return paymentReference(`fake_${this.charges.length}`);
  }
}
```

State verification with a fake, real domain objects throughout:

```ts
// Correct
it('sends an order confirmation to the customer after a successful payment', async () => {
  const mailer = new RecordingMailer();                       // spy: records, asserts nothing by itself
  const placeOrder = new PlaceOrder(new InMemoryOrderRepository(), new InMemoryStock({ 'MUG-01': 5 }),
    new FakePaymentGateway(), mailer, fixedClock('2026-03-01T10:00:00Z'));

  await placeOrder.execute({ customerId: 'cus_1', email: 'ada@example.test', lines: [{ sku: 'MUG-01', quantity: 1 }] });

  expect(mailer.sent).toEqual([expect.objectContaining({ to: 'ada@example.test', template: 'order-confirmation' })]);
});
```

A stub for a query, with no verification of the call:

```ts
// Correct
it('converts the order total to the customer currency at the current rate', () => {
  const rates: ExchangeRates = { rateFor: () => 1.08 };       // stub

  const total = convertTotal(money('100.00', 'EUR'), 'USD', rates);

  expect(total).toEqual(money('108.00', 'USD'));
});
```

## 8. Anti-Patterns

```ts
// Incorrect: over-mocking. Every collaborator is a mock, the domain object is a mock, and the assertions
// restate the implementation line by line. The test passes even if the total is wrong and fails if
// the code is reordered.
it('places an order', async () => {
  const order = { calculateTotal: fn().mockReturnValue(25.8), markPaid: fn() };
  orderFactory.create.mockReturnValue(order);
  orderRepository.save.mockResolvedValue(undefined);
  paymentGateway.charge.mockResolvedValue({ id: 'ch_1' });

  await placeOrder.execute(command);

  expect(orderFactory.create).toHaveBeenCalledWith(command);
  expect(order.calculateTotal).toHaveBeenCalledTimes(1);
  expect(paymentGateway.charge).toHaveBeenCalledWith(25.8);
  expect(order.markPaid).toHaveBeenCalledBefore(orderRepository.save);
});
```

```ts
// Incorrect: mocking a type we do not own, with an invented response shape (MOCK-08, MOCK-03).
httpClient.post.mockResolvedValue({ data: { ok: true } }); // the real gateway returns { id, status } and 402 on decline
```

```ts
// Incorrect: partial mock of the unit under test (MOCK-05).
const service = new InvoiceService(invoices);
spyOn(service, 'calculateTax').mockReturnValue(money('19.00'));
expect(service.createInvoice(order).total).toEqual(money('119.00'));
```

```ts
// Incorrect: verifying a query (MOCK-06). Adding a cache breaks the test; nothing is wrong.
expect(productRepository.findBySku).toHaveBeenCalledTimes(2);
```

Other anti-patterns:

- **Mocks returning mocks.** A sign the code reaches through objects it should not know about.
- **A fake that never fails.** The real repository enforces uniqueness; the fake accepts anything; the duplicate-order bug ships.
- **Global module mocks set once for a whole file**, silently affecting tests that did not ask for them.
- **Interfaces for everything "so we can mock".** The design now serves the mocking tool.
- **Asserting log calls**, unless the log entry is a requirement (an audit entry is; a debug line is not).
- **Stubbing the clock in some tests and not restoring it**, so later tests run in 1970.

## 9. Exceptions

- Legacy code with hard-wired dependencies may be tested with module-level mocking or partial mocks as a temporary seam while it is being made injectable; say so in the test and remove it when the refactoring lands.
- A mock with strict expectations is appropriate where the protocol is the requirement (exactly one charge per order; `begin` before `commit`).
- A third-party type that is itself a stable, narrow interface designed for substitution (a logger interface, a standard clock abstraction) may be doubled directly.
- Projects whose profile prescribes a specific mocking style follow the profile; MOCK-01 still holds.

## 10. Verification Checklist

- [ ] Each double replaces a collaborator that is external, slow, non-deterministic or has side effects; everything else in the test is real.
- [ ] No domain object, value object or DTO is mocked.
- [ ] No type owned by a library or framework is mocked; the project's own port is doubled instead, or the test is an integration test.
- [ ] The unit under test is not partially mocked.
- [ ] Assertions are on results and state; interaction assertions exist only for outgoing commands and check the meaningful arguments.
- [ ] No test verifies that a query method was called.
- [ ] Stubbed responses match what the real collaborator returns, including error shapes.
- [ ] The real implementation of every doubled port has integration or contract tests; shared fakes pass the same contract checks.
- [ ] Doubles, patched modules and fake timers are restored after each test.
- [ ] No interface was introduced only for mocking.
