# Integration Testing

> Scope: tests that run the project's code against real technology (database, HTTP pipeline, queue, cache, third-party adapters), backend component tests, and contract tests between services; browser journeys and UI component tests are in end-to-end-testing.md.
> Rule ID prefix: `INTEG`
> Related: [testing-strategy](./testing-strategy.md), [unit-testing](./unit-testing.md), [end-to-end-testing](./end-to-end-testing.md), [mocking-and-test-doubles](./mocking-and-test-doubles.md), [test-data-management](./test-data-management.md), [repositories](../03-components-and-responsibilities/repositories.md), [external-integrations](../06-api-and-integration/external-integrations.md), [request-response-contracts](../06-api-and-integration/request-response-contracts.md)

## At a glance

- **INTEG-01, INTEG-09** Test persistence code against the production database engine and major version, with the schema from the real migrations. Never mock the technology the test exists to verify (ORM in a repository test, HTTP client in an adapter test).
- **INTEG-02, INTEG-08** Each test starts from a known state and never depends on another test's data or on order. Never wait with fixed sleeps; await the operation or poll for the expected state with a timeout.
- **INTEG-03, INTEG-07** Never call live third parties or shared environments from the automated suite: stub at the HTTP boundary, or use a vendor sandbox in a separate non-gating suite. Use test-only credentials, databases and queues that cannot reach production or staging.
- **INTEG-04** Make integration tests runnable locally and in CI with one documented command that starts the needed infrastructure (containers or embedded server) automatically.
- **INTEG-05, INTEG-06** Endpoint tests go through the framework's real request pipeline, not the controller method. Endpoints needing authorization get at least one refusal test (unauthenticated, and wrong customer or tenant).

## 1. Purpose

A large share of real defects live where the project's code meets something else: a query that is valid in the ORM and wrong in SQL, a migration that does not match the mapping, a JSON field named differently than the client expects, a validation rule that was never registered, a transaction that does not roll back. Unit tests cannot see any of these. Integration tests can, because they run the real thing. This file defines how to write them so they stay trustworthy and reasonably fast. For small, CRUD-heavy projects they are the main kind of test.

## 2. Core Principles

- **Real where it matters.** The point of an integration test is that the technology on the other side of the boundary is the real one: the same database engine as production, the framework's real request pipeline, a real broker. Replacing it with an imitation removes the reason for the test.
- **Test your side of the boundary.** The test verifies that the project's code uses the technology correctly. It does not test the database or the framework themselves.
- **Outside the project's control means outside the test.** Third-party services over the internet are replaced at the network edge by a stub server or exercised in a separate, opt-in sandbox suite. A test that fails because a vendor is slow tells you nothing about your change.
- **Each test owns its data.** Tests create what they need and leave nothing that another test can trip over.
- **Narrow by default.** Test one integration at a time (this repository with the database; this endpoint through the stack). Broad tests that cross everything are few.

## 3. Mandatory Rules

Words carry their RFC 2119 meaning. Every MUST and MUST NOT has an ID and a reason.

**MUST**

- **INTEG-01** Persistence code (repositories, query services, ORM mappings, raw SQL) MUST be tested against the same database engine and major version as production, with the schema created by the project's real migrations, because in-memory substitutes and other engines differ in types, constraints, transactions, locking, JSON and date handling, and SQL dialect, so a pass there proves nothing about production.
- **INTEG-02** Each integration test MUST start from a known state and MUST NOT depend on data left by another test or on execution order, because shared leftovers make failures appear and disappear with ordering and parallelism. Isolation techniques are in section 5 and in [test-data-management](./test-data-management.md).
- **INTEG-04** Integration tests MUST be runnable locally and in CI with one documented command, with the infrastructure they need started automatically (containers or an embedded server), because tests that need manual setup are not run, by people or by agents.
- **INTEG-05** HTTP endpoint tests MUST go through the framework's real request pipeline (routing, middleware, authentication, validation, serialization, error translation), because calling the controller method directly skips exactly the parts that integration tests exist to check.
- **INTEG-06** Tests for an endpoint that requires authorization MUST include at least one refused case (unauthenticated, and wrong customer or tenant), because the permitted case is exercised by every other test and the refusal by none. See AUTHZ-08 in [authorization](../08-security/authorization.md).
- **INTEG-07** Test infrastructure MUST use credentials, databases and queues that exist only for tests, and MUST NOT be able to reach production or staging data, because a test suite that truncates tables will one day run with the wrong connection string. Fail fast if the configured database name does not look like a test database.

**MUST NOT**

- **INTEG-03** The automated integration suite MUST NOT call live third-party services (payment gateway, email provider, carrier API) or any shared environment other tests or people use, because results then depend on someone else's uptime, rate limits and data, and tests may trigger real effects. Replace them at the HTTP boundary with a stub server, or use the vendor's sandbox in a separate suite that does not gate ordinary changes.
- **INTEG-08** Integration tests MUST NOT wait with fixed sleeps for asynchronous work, because a fixed delay is either too short (flaky) or too long (slow). Await the operation, or poll for the expected state with a timeout.
- **INTEG-09** An integration test MUST NOT mock the technology it exists to verify (a mocked ORM in a repository test, a mocked HTTP client in an adapter test), because the result is a unit test of the mock setup.

**SHOULD**

- Every repository or query method with non-trivial SQL (filters, joins, aggregates, pagination, locking) SHOULD have a test that exercises it with data that distinguishes right from wrong (rows that must be excluded as well as rows that must be included).
- Every endpoint SHOULD have tests for: the successful case, validation failure, not found, and the authorization refusals. Assert status code and the relevant parts of the body.
- Adapters for third-party APIs SHOULD be tested against a stub server for: success, a business error response, a server error, a timeout, and malformed data.
- Message consumers SHOULD be tested with the same message delivered twice, since brokers redeliver (see [idempotency](../06-api-and-integration/idempotency.md)).
- Database constraints the code relies on (unique order number, foreign keys) SHOULD be exercised by a test that violates them.
- The suite SHOULD start infrastructure once per run and isolate tests by transaction rollback or by cleaning tables, not by recreating the database per test.
- Where two separately deployed services owned by the organisation talk to each other, consumer-driven contract tests SHOULD verify the agreement on both sides.

**SHOULD NOT**

- Business-rule permutations SHOULD NOT be tested through HTTP and the database; keep them in unit tests and let the integration test cover one representative path.
- Integration tests SHOULD NOT assert on entire response bodies or database rows byte for byte; assert the fields that matter, so adding a field does not break unrelated tests.
- A test SHOULD NOT reach into the database to set up state that the application's own API or use cases can create cheaply, when the aim is to test behaviour across steps.

**MAY**

- A small project MAY make endpoint-level integration tests its primary safety net and have few unit tests.
- A separate, scheduled suite MAY run adapters against real vendor sandboxes to detect drift in the vendor's API.
- An in-memory fake of infrastructure MAY be used in *other* tests (unit tests of use cases), provided the real implementation has its own integration tests and both pass the same behavioural checks.

## 4. Responsibilities

| Belongs in integration tests | Does not belong here (and where it goes instead) |
| --- | --- |
| Queries return the right rows; mappings round-trip; migrations apply | Business-rule permutations: [unit-testing](./unit-testing.md) |
| Transactions commit and roll back as intended; optimistic locking detects conflicts | Journeys across the UI and several services: [end-to-end-testing](./end-to-end-testing.md) |
| Endpoints: routing, validation wiring, auth, status codes, response shape, error translation | Visual and interaction behaviour of UI components: [end-to-end-testing](./end-to-end-testing.md) |
| Adapters translate to and from a third party's format, and handle its failures | The third party's own correctness |
| Messages are published and consumed in the agreed shape; redelivery is safe | Load and performance characteristics: [performance-principles](../10-performance-and-reliability/performance-principles.md) |
| Cache, file storage, search index used correctly | |
| Contract between services the organisation owns | |

### Three shapes

- **Narrow integration test.** One piece of the project's code plus one real technology: `SqlOrderRepository` with a real database; `HttpPaymentGateway` with a stub HTTP server.
- **Backend component test.** The whole service started in-process, driven through its HTTP API (or message interface), with its real database and with third parties stubbed at the network edge. This is the best value test for most backends: it checks everything the service owns in one go and is still fast.
- **Contract test.** A check that a consumer's expectations and a provider's behaviour match, without running both together.

## 5. Implementation Guidelines

### Infrastructure

Start the real dependencies in containers from the test setup (Testcontainers or the project's compose file), pinned to the production major version. Run migrations once. Read connection details from the started container, not from a developer's environment. The technology files in [13-technology-specific](../13-technology-specific/README.md) describe each framework's test client and database helpers.

### Isolation between tests

Pick one strategy per suite, in this order of preference:

1. **Transaction per test, rolled back at the end.** Fastest. Not usable when the code under test manages its own transactions, commits, or uses several connections.
2. **Clean before each test** by truncating the tables the suite uses (or a fast per-test reset the framework provides). Works with everything; slightly slower.
3. **Unique data per test** (fresh customer, fresh tenant ID for every test) with assertions scoped to that data. Allows parallel execution without cleaning; requires that no assertion counts "all rows".
4. **Database per worker** when tests run in parallel processes.

Clean *before* a test, not only after, so a crashed run does not poison the next one.

### Arranging data

Insert through builders or factories that produce valid rows with sensible defaults (see [test-data-management](./test-data-management.md)). Include the rows that should *not* match: another customer's order, a cancelled order, an order just outside the date range.

### Third parties

Run a stub HTTP server on a local port and point the adapter's base URL at it. Program it per test with the responses the vendor documents, including error bodies. Record real sandbox responses once as the source for stubs when the format is complex. Do not stub the HTTP client inside the adapter; the adapter's use of the client (URL, headers, serialization, timeout) is what is being tested.

### Asynchronous work

For jobs and message handlers, either invoke the handler directly with a real message payload (narrow), or publish to the real broker and poll for the observable outcome with a timeout (component). In component tests, prefer running background workers in-process so the test can await completion.

### Contract tests

Use them when a consumer and a provider are deployed separately and changed by different people. The consumer's tests record what it sends and what it needs back; the provider's pipeline replays those expectations against the real provider. A contract covers what the consumer actually uses, not the provider's full API, so the provider stays free to change the rest. Inside a single deployable (a modular monolith) they are unnecessary: the compiler and ordinary integration tests cover module interfaces. For a public API consumed by unknown clients, test against the published schema (OpenAPI) instead; see [request-response-contracts](../06-api-and-integration/request-response-contracts.md) and [api-versioning](../06-api-and-integration/api-versioning.md).

### Speed

Keep integration tests in a separately runnable group (see [test-organization](./test-organization.md)). Reuse containers across the run. Run in parallel once isolation strategy 3 or 4 is in place. If the suite exceeds roughly ten minutes, look for business permutations that belong in unit tests.

## 6. Decision Criteria

```text
Do I need an integration test for this change?
├─ It adds or changes a query, mapping, migration, transaction boundary  → yes, against the real database.
├─ It adds or changes an endpoint, middleware, validation or error mapping → yes, through the request pipeline.
├─ It adds or changes an adapter to an external system                    → yes, against a stub server.
├─ It adds or changes a message producer or consumer                      → yes, with a real payload; twice.
├─ It only changes domain logic behind existing, tested wiring            → no; unit tests are enough.
└─ It changes an API another service of ours consumes                     → run / update the contract test.

Narrow or component?
├─ The risk is in one query or one adapter                → narrow.
├─ The risk is in how the pieces of this service combine  → component test through the API.

Contract test?
├─ Consumer and provider deploy separately, owned by different people → yes.
├─ Same deployable                                                    → no.
└─ Unknown external consumers                                         → schema-based checks instead.
```

When **not** to write one: for pure logic; to re-test every validation message (one per endpoint is enough to show validation is wired); for the framework's own features.

## 7. Recommended Examples

A repository test with rows that must be excluded:

```ts
// Correct
describe('SqlOrderRepository.findUnpaidOlderThan', () => {
  it('returns only unpaid orders placed before the cutoff', async () => {
    const customer = await insert(aCustomer());
    const oldUnpaid = await insert(anOrder({ customerId: customer.id, status: 'placed', placedAt: '2026-03-01T09:00:00Z' }));
    await insert(anOrder({ customerId: customer.id, status: 'paid',   placedAt: '2026-03-01T09:00:00Z' })); // paid: excluded
    await insert(anOrder({ customerId: customer.id, status: 'placed', placedAt: '2026-03-03T09:00:00Z' })); // too recent: excluded

    const result = await orderRepository.findUnpaidOlderThan(new Date('2026-03-02T00:00:00Z'));

    expect(result.map((order) => order.id)).toEqual([oldUnpaid.id]);
  });
});
```

A component test through the HTTP API, with the payment gateway stubbed at the network edge:

```ts
// Correct
describe('POST /orders', () => {
  it('creates a paid order and returns 201 with its location', async () => {
    const customer = await insert(aCustomer());
    await insert(aProduct({ sku: 'MUG-01', price: '12.90', stock: 5 }));
    paymentGatewayStub.onCharge().respondWith(200, { id: 'ch_1', status: 'succeeded' });

    const response = await api.as(customer).post('/orders', { lines: [{ sku: 'MUG-01', quantity: 2 }] });

    expect(response.status).toBe(201);
    expect(response.headers.location).toMatch(/^\/orders\/[\w-]+$/);
    expect(response.body).toMatchObject({ status: 'paid', total: { amount: '25.80', currency: 'EUR' } });
    expect(paymentGatewayStub.receivedCharges()).toHaveLength(1);
  });

  it('returns 422 and creates nothing when a quantity is zero', async () => {
    const customer = await insert(aCustomer());

    const response = await api.as(customer).post('/orders', { lines: [{ sku: 'MUG-01', quantity: 0 }] });

    expect(response.status).toBe(422);
    expect(response.body.errors[0]).toMatchObject({ field: 'lines[0].quantity' });
    expect(await countRows('orders', { customerId: customer.id })).toBe(0);
  });

  it('returns 401 without a session', async () => {
    const response = await api.anonymous().post('/orders', { lines: [{ sku: 'MUG-01', quantity: 1 }] });

    expect(response.status).toBe(401);
  });
});
```

An adapter test for failure handling:

```ts
// Correct
describe('HttpPaymentGateway.charge', () => {
  it('reports a declined card as PaymentDeclined with the provider reason', async () => {
    paymentGatewayStub.onCharge().respondWith(402, { error: { code: 'card_declined', decline_code: 'insufficient_funds' } });

    await expect(gateway.charge(aChargeRequest())).rejects.toMatchObject({ name: 'PaymentDeclined', reason: 'insufficient_funds' });
  });

  it('fails with PaymentGatewayUnavailable when the provider does not answer in time', async () => {
    paymentGatewayStub.onCharge().delay(6_000);

    await expect(gateway.charge(aChargeRequest())).rejects.toThrow(PaymentGatewayUnavailable);
  });
});
```

Polling instead of sleeping:

```ts
// Correct
await eventually(async () => {
  expect(await shipments.findByOrderId(order.id)).toMatchObject({ status: 'label-created' });
}, { timeoutMs: 5_000 });
```

## 8. Anti-Patterns

```ts
// Incorrect: a "repository test" that mocks the ORM. It verifies the mock, not the query (INTEG-09).
orm.orders.findMany.mockResolvedValue([order]);
expect(await orderRepository.findUnpaidOlderThan(cutoff)).toEqual([order]);
```

```ts
// Incorrect: depends on data from another test and on order; sleeps for async work.
it('lists the order created above', async () => {
  await sleep(2000);
  const response = await api.get('/orders');
  expect(response.body).toHaveLength(1);
});
```

```ts
// Incorrect: calls the controller method directly. Routing, auth, validation and serialization are skipped (INTEG-05).
const result = await new OrdersController(placeOrder).create({ lines: [] } as any);
```

Other anti-patterns:

- **A different engine in tests** (an embedded or in-memory database standing in for the production one). Passing tests, failing production.
- **A shared, long-lived test database** that developers and CI all write to.
- **Seeding one big dataset for all tests.** Every test depends on all of it, and nobody dares change it. Build per test.
- **Calling the vendor's sandbox from every pull request.** Slow, rate-limited, flaky.
- **Only the happy path.** No refusal, no validation failure, no error from the gateway.
- **Asserting only the status code.** A `200` with the wrong body passes.
- **Leaving containers, files or queues behind** after the run.

## 9. Exceptions

- When the production engine cannot be run locally or in CI at all (a managed-only cloud database), test against the vendor's emulator or the closest engine, list the known differences in `.ai/project/profile.md` under INTEG-01, and cover the difference-prone queries in a scheduled suite against a real instance.
- A scheduled or pre-release suite may call vendor sandboxes (INTEG-03); it must not block ordinary changes and must use sandbox credentials only.
- Read-only reference data that never changes (country list) may be seeded once for the whole run.
- Where infrastructure cannot be started in the agent's environment, the agent writes the tests, says clearly that they were not run, and gives the command to run them.

## 10. Verification Checklist

- [ ] Persistence tests run against the production database engine with the real migrations.
- [ ] Each test creates its own data and passes alone, in any order, and in parallel if the suite runs in parallel.
- [ ] Data includes rows that must be excluded, not only rows that must match.
- [ ] Endpoint tests go through the real request pipeline and assert status and relevant body fields.
- [ ] Protected endpoints have refusal tests: unauthenticated and wrong customer or tenant.
- [ ] No live third-party service or shared environment is called; third parties are stubbed at the HTTP boundary.
- [ ] Adapter tests cover an error response and a timeout.
- [ ] No fixed sleeps; asynchronous outcomes are awaited or polled with a timeout.
- [ ] The technology under test is not mocked.
- [ ] The suite starts its own infrastructure with one command and cannot point at a non-test database.
- [ ] Contract tests were run or updated if the change touches an API or message another service consumes.
