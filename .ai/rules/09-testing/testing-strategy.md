# Testing Strategy

> Scope: what deserves a test and at which level (unit, integration, component, contract, end-to-end, architecture, regression), how the mix changes with project size, and why coverage percentages are not the goal; how to write each kind is in the other files of this folder.
> Rule ID prefix: `TSTRAT`
> Related: [unit-testing](./unit-testing.md), [integration-testing](./integration-testing.md), [end-to-end-testing](./end-to-end-testing.md), [mocking-and-test-doubles](./mocking-and-test-doubles.md), [test-data-management](./test-data-management.md), [test-organization](./test-organization.md), [bug-fixing](../12-agent-workflow/bug-fixing.md), [completion-checklist](../12-agent-workflow/completion-checklist.md)

## At a glance

- **TSTRAT-01, TSTRAT-02** A change that adds or alters behaviour adds or updates tests at the level section 4 assigns, in the same change. Every bug fix includes a regression test that fails before the fix and passes after, at the lowest level that reproduces it.
- **TSTRAT-03** Cover rules where an error loses money, corrupts data or grants access (price, tax, stock, payment states, refund limits, authorization) for the normal case, each boundary and each rejection path.
- **TSTRAT-04, TSTRAT-05** Run the relevant tests and see them pass before reporting done; say honestly when tests fail, were not run or could not run. Tests are deterministic on every run, machine and order.
- **TSTRAT-06** Never delete, skip, loosen or re-expect a failing test to make it pass, unless the change is intended and asked for, or it fails for a cause outside the change and is skipped with reason and issue (TORG-07), named in summary. Explain a wrong-seeming test first.
- **TSTRAT-07, TSTRAT-08** No tests written only to raise coverage (no meaningful assertion, getters, constructors, restated implementation). Never gate merges on an arbitrary coverage percentage as proof of quality; a floor as a tripwire is allowed.
- **TSTRAT-09** No branches in production code that exist only for tests (`if (isTest)`, test-only public methods that bypass rules); make the dependency replaceable instead.

## 1. Purpose

Tests exist so that a change can be made with confidence: they say whether the behaviour people rely on still works. This file tells the agent which behaviour to test, with which kind of test, and when not to write one. It prevents the two usual failures: code that ships with its important rules unverified, and test suites that are large, slow and brittle yet prove little. It applies to every project; the amount and mix scale with size.

## 2. Core Principles

- **Test behaviour, not implementation.** A test states what the system does for its caller ("an order over the credit limit is rejected"), through a public entry point. A test tied to private methods, call order or internal structure fails on every refactoring and catches no bugs.
- **Spend tests where mistakes cost most.** Business rules about money, stock and permissions; integrations that fail in ways the compiler cannot see; code that changes often; bugs that already happened. Trivial code with no logic gets no dedicated tests.
- **Use the cheapest test that can catch the mistake.** A pricing rule is a unit test in milliseconds. A wrong SQL join can only be caught against a real database. A broken checkout button can only be caught in a browser. Push each check down to the lowest level where it is still a true check.
- **Coverage measures what ran, not what was verified.** A suite can execute every line and assert nothing. Coverage reports are useful for finding untested areas and useless as a target.
- **A test must be able to fail.** A test that cannot fail when the behaviour breaks is cost without benefit. See it fail once.
- **Tests are code.** They are read, maintained and reviewed, and they follow the same clarity standards as production code.

## 3. Mandatory Rules

Words carry their RFC 2119 meaning. Every MUST and MUST NOT has an ID and a reason.

**MUST**

- **TSTRAT-01** A change that adds or alters behaviour MUST add or update tests that verify that behaviour at the level section 4 assigns, in the same change, because untested behaviour is broken silently by the next change and tests written "later" are not written.
- **TSTRAT-02** Every bug fix MUST include a regression test that fails before the fix and passes after it, at the lowest level that reproduces the bug, because a bug that happened once is the most likely one to happen again, and the failing test is the proof the fix addresses the real cause. The workflow is in [bug-fixing](../12-agent-workflow/bug-fixing.md).
- **TSTRAT-03** Business rules where an error loses money, corrupts data or grants access (price and tax calculation, stock reservation, payment state transitions, refund limits, authorization decisions) MUST be covered for the normal case, each boundary, and each rejection path, because these are the failures that reach customers and cannot be undone by a redeploy.
- **TSTRAT-04** The agent MUST run the relevant tests and see them pass before reporting a task as done, and MUST report honestly when tests fail, were not run, or could not be run, because a claim of "done" without verification transfers the risk to the user unannounced. See [completion-checklist](../12-agent-workflow/completion-checklist.md).
- **TSTRAT-05** Tests MUST be deterministic: the same code gives the same result on every run, on any machine, in any order, because a test that fails at random teaches the team to ignore failures. Time, randomness, network and ordering are controlled (see [test-data-management](./test-data-management.md) and [mocking-and-test-doubles](./mocking-and-test-doubles.md)).

**MUST NOT**

- **TSTRAT-06** A failing test MUST NOT be made to pass by deleting it, skipping it, loosening its assertion, or editing the expected value to match the new output, unless the behaviour change is intended and the user's task asked for it, because that converts a detected defect into an undetected one. The second exception: the test fails for a reason outside the change (an external sandbox is down, a known flaky test), and it is skipped or quarantined with a reason and an issue reference as TORG-07 in [test-organization](./test-organization.md) and ETE-05 in [end-to-end-testing](./end-to-end-testing.md) require, and the skip is named in the summary. If a test seems wrong, say so and explain why before changing it.
- **TSTRAT-07** Tests MUST NOT be written only to raise a coverage number (tests without meaningful assertions, tests of getters and constructors, tests that restate the implementation), because they add maintenance cost, slow the suite and give false assurance.
- **TSTRAT-08** A project MUST NOT gate merges on an arbitrary coverage percentage such as 100% as proof of quality, because the number is reached most cheaply with assertion-free tests and says nothing about whether the important rules are checked. A coverage floor MAY be used as a tripwire against coverage dropping (see MAY).
- **TSTRAT-09** Production code MUST NOT contain branches that exist only for tests (`if (isTest)`, test-only public methods that bypass rules), because the code under test is then not the code that runs in production. Make the dependency replaceable instead ([dependency-injection](../03-components-and-responsibilities/dependency-injection.md)).

**SHOULD**

- Most checks SHOULD live in fast tests (unit, and integration tests against local infrastructure), with a small number of end-to-end tests for the critical journeys.
- Every integration point the project owns SHOULD have at least one integration test that exercises the real technology: each repository or query against a real database engine, each HTTP endpoint through the framework's request pipeline, each message consumer with a real message shape.
- The full fast suite SHOULD run in a few minutes at most; a developer or agent should be able to run the tests for the area being changed in seconds.
- When the code is hard to test, that SHOULD be treated as design feedback (hidden dependencies, mixed responsibilities) and fixed in the code, not worked around with heavier mocking.
- New tests SHOULD follow the style and tools already used in the project before introducing another framework.

**SHOULD NOT**

- The same behaviour SHOULD NOT be verified in detail at several levels. Test the pricing rules exhaustively in unit tests; the end-to-end test only needs to show that a total appears.
- Tests SHOULD NOT be written for framework or library behaviour (that the ORM saves a row, that the router routes), except where the project configures it in a non-obvious way.
- Snapshot tests SHOULD NOT be the main assertion for logic; they detect change, not correctness, and get approved without reading.

**MAY**

- A project MAY set a coverage floor a little under its current level to detect large untested additions, and MAY require high branch coverage for specific critical modules (pricing, payments) where the profile says so.
- A throwaway prototype or spike MAY have no tests; when it becomes the product, TSTRAT-01 applies from then on.
- Test-driven development MAY be used wherever it helps; it is recommended for bug fixes and for rule-heavy domain logic.

## 4. Responsibilities

### What belongs in each category

| Category | What it verifies | Runs against | Owner file |
| --- | --- | --- | --- |
| **Unit** | One unit of behaviour: a domain rule, a calculation, a state transition, a use case's decisions | Code in memory; no database, network, file system or clock | [unit-testing](./unit-testing.md) |
| **Integration** | That the project's code works with a real technology it depends on: SQL and mappings, HTTP pipeline, serialization, queue, cache, file storage | Real local infrastructure (containers, in-process server) | [integration-testing](./integration-testing.md) |
| **Component** | One deployable or one UI component as a whole through its public interface, with outside systems replaced | Backend: the service over HTTP with real database and faked third parties. Frontend: a rendered component with user interaction | [integration-testing](./integration-testing.md), [end-to-end-testing](./end-to-end-testing.md) |
| **Contract** | That a provider and a consumer agree on the shape and meaning of an API or message | Recorded expectations verified on both sides | [integration-testing](./integration-testing.md) |
| **End-to-end** | That a critical user journey works through the deployed system | Browser or API client against a running environment | [end-to-end-testing](./end-to-end-testing.md) |
| **Architecture** | That dependency rules and module boundaries hold | The code structure itself (imports, packages) | section 5 below |
| **Regression** | That a specific past bug stays fixed | Whichever level reproduces it; it is a purpose, not a level | section 5 below |

### Kind of code → kind of test

| Kind of code | Test with | Notes |
| --- | --- | --- |
| Domain entity, value object, domain service with rules (`Order.addLine`, `Money`, discount calculation) | Unit | Exhaustive on boundaries and rejections. No mocks needed. |
| Use case / application service with decisions (`PlaceOrder`) | Unit with fakes for ports, plus one integration test for the wired-up path | Assert outcomes and state, not which methods were called. |
| Use case that only delegates (load, call, save) | Integration test of the endpoint | A unit test would only restate the code. |
| Repository, query, ORM mapping, migration | Integration against the real database engine | Never against a mock of the ORM or a different engine. |
| Controller / HTTP endpoint | Integration through the framework's test client | Status codes, validation, authorization refusals, response shape. |
| Authorization rule | Unit for the policy; integration for "other customer gets 404" | Refusal tests are mandatory: see AUTHZ-08 in [authorization](../08-security/authorization.md). |
| Adapter to a third-party API (`PaymentGateway` implementation) | Integration against a stub server or the vendor sandbox; contract test where both sides are yours | Include timeouts and error responses. |
| Message producer / consumer | Integration with a real message shape; contract test between services | Include duplicate delivery. |
| UI component with logic | Component test (render, interact, assert on what the user sees) | Query by role and text, not by CSS class. |
| Critical journey (browse → cart → checkout → payment) | End-to-end, a handful | Happy path plus the one or two failures that matter. |
| Mapper, DTO, configuration object, plain getter/setter, constant | No dedicated test | Covered by the tests of whatever uses them. |
| Generated code, framework glue, third-party library | No test | Not your behaviour. |
| Layer and module dependency rules | Architecture test | Once boundaries exist that must not erode. |

## 5. Implementation Guidelines

### Deciding whether something deserves a test

Ask these in order; stop at the first "yes".

1. Would a mistake here lose money, corrupt data, expose data, or block a customer? → Test thoroughly.
2. Is there a conditional, a calculation, a loop with rules, or a state machine? → Test each branch that means something to the business.
3. Does it cross a boundary to something that can disagree with the code (database, HTTP, queue, another team's API)? → Integration or contract test.
4. Was there a bug here? → Regression test.
5. Does it change often, or is it about to be refactored? → Pin its behaviour first.
6. None of the above (pass-through code, simple mapping, wiring)? → No dedicated test; make sure some higher-level test passes through it.

### Regression tests

A regression test is named for the behaviour that broke, not for the ticket alone: `it('keeps the discount when a line quantity is reduced to one')`, with the ticket reference in a comment if useful. Write it first, watch it fail for the right reason, then fix. Put it next to the other tests of that unit; do not create a separate "regression" folder that nobody runs.

### Architecture tests

When the project has boundaries worth protecting (domain must not import infrastructure; module `orders` may use `payments` only through its public API), encode them as executable rules with the ecosystem's tool so that violations fail CI instead of relying on review. See [architectural-boundaries](../01-architecture/architectural-boundaries.md) for the rules themselves.

```ts
// Correct: an architecture rule expressed as a test
describe('architecture', () => {
  it('keeps the domain free of infrastructure and framework imports', () => {
    const violations = findImports({ from: 'src/**/domain/**', to: ['src/**/infrastructure/**', 'node_modules/@framework/**'] });
    expect(violations).toEqual([]);
  });

  it('lets other modules reach orders only through its public API', () => {
    const violations = findImports({ from: 'src/modules/!(orders)/**', to: 'src/modules/orders/!(index).ts' });
    expect(violations).toEqual([]);
  });
});
```

A small layered project does not need architecture tests; the linter's import rules, if anything, are enough.

### Tools by ecosystem

| Purpose | Node.js / TypeScript | PHP | .NET | Python | Java |
| --- | --- | --- | --- | --- | --- |
| Unit and integration runner | Jest, Vitest | PHPUnit, Pest | xUnit, NUnit | pytest | JUnit |
| Test doubles | Built into Jest / Vitest | Mockery, PHPUnit mocks | NSubstitute, Moq | `unittest.mock`, pytest fixtures | Mockito |
| Real infrastructure in tests | Testcontainers | Framework test database, Testcontainers | Testcontainers, `WebApplicationFactory` | Testcontainers, pytest fixtures | Testcontainers |
| Architecture rules | dependency-cruiser, ESLint import rules | Deptrac, Pest arch tests | NetArchTest, ArchUnitNET | import-linter | ArchUnit |
| Contract | Pact | Pact | Pact | Pact | Pact, Spring Cloud Contract |
| Browser end-to-end and UI components | Playwright, Cypress; Testing Library for components | (same browser tools) | (same browser tools) | (same browser tools) | (same browser tools) |

Use what the project already has. Framework-specific testing detail (test modules, HTTP test clients, database refresh strategies) is in the technology files under [13-technology-specific](../13-technology-specific/README.md): for example [NestJS](../13-technology-specific/backend/nodejs/nestjs.md), [Laravel](../13-technology-specific/backend/php/laravel.md), [ASP.NET Core](../13-technology-specific/backend/dotnet/aspnet-core.md), [FastAPI](../13-technology-specific/backend/python/fastapi.md), [Spring Boot](../13-technology-specific/backend/java/spring-boot.md), [React](../13-technology-specific/frontend/react/general.md), [Vue](../13-technology-specific/frontend/vue/general.md) and [Angular](../13-technology-specific/frontend/angular/general.md).

## 6. Decision Criteria

```text
What level does this check belong at?
├─ Pure logic, no I/O needed to exercise it            → unit.
├─ Correctness depends on a real database / HTTP stack / broker → integration.
├─ Two separately deployed parts must agree on a format → contract.
├─ Only observable through the assembled UI + backend   → end-to-end (keep it few).
└─ A structural rule about who may depend on whom       → architecture test.
```

How the mix shifts with project size:

| Size | Typical mix | What to skip |
| --- | --- | --- |
| **Small** (mostly CRUD, few rules) | Mostly integration tests through the HTTP endpoints against a real database, because the risk is in wiring, validation and queries. Unit tests for the few real rules. One to three end-to-end smoke journeys if there is a UI. | Unit tests of pass-through services with mocked repositories. Architecture tests. Contract tests. |
| **Medium** (real business rules, several feature areas) | A solid base of unit tests on domain and use-case logic. Integration tests per repository, endpoint and adapter. Component tests for interactive UI. A handful of end-to-end journeys. Contract tests where another team or service consumes the API. | Exhaustive end-to-end permutations. |
| **Large / complex domain** | All of the above, plus architecture tests guarding module and layer boundaries, contract tests on every inter-service interface, and end-to-end tests limited to critical cross-system journeys with clear ownership. | End-to-end tests as the main safety net; they are too slow and too flaky at this scale. |

The shape is a consequence, not a goal. A CRUD application with a wide base of mocked unit tests has followed a picture of a pyramid instead of its own risks.

## 7. Recommended Examples

A business rule covered for the normal case, the boundary and the rejection:

```ts
// Correct
describe('Order.applyDiscountCode', () => {
  it('reduces the total by the percentage of the code', () => {
    const order = anOrder().withLine({ unitPrice: money('40.00'), quantity: 2 }).build();

    order.applyDiscountCode(aDiscountCode({ percent: 10, minimumTotal: money('50.00') }));

    expect(order.total).toEqual(money('72.00'));
  });

  it('accepts an order exactly at the minimum total', () => {
    const order = anOrder().withLine({ unitPrice: money('50.00'), quantity: 1 }).build();

    order.applyDiscountCode(aDiscountCode({ percent: 10, minimumTotal: money('50.00') }));

    expect(order.total).toEqual(money('45.00'));
  });

  it('rejects a code when the order is below the minimum total', () => {
    const order = anOrder().withLine({ unitPrice: money('49.99'), quantity: 1 }).build();

    expect(() => order.applyDiscountCode(aDiscountCode({ minimumTotal: money('50.00') })))
      .toThrow(DiscountNotApplicable);
  });

  it('rejects a second code on the same order', () => {
    const order = anOrder().withLine({ unitPrice: money('80.00'), quantity: 1 }).build();
    order.applyDiscountCode(aDiscountCode());

    expect(() => order.applyDiscountCode(aDiscountCode())).toThrow(DiscountAlreadyApplied);
  });
});
```

A regression test that names the behaviour:

```ts
// Correct
// Regression: SHOP-482. Cancelling a partially shipped order released stock for shipped lines too.
it('releases stock only for lines that have not shipped when an order is cancelled', async () => {
  const order = await aPlacedOrder({ lines: [{ sku: 'MUG-01', quantity: 2, shipped: true }, { sku: 'TEE-07', quantity: 1 }] });

  await cancelOrder.execute({ orderId: order.id });

  expect(await stock.available('MUG-01')).toBe(initialStock('MUG-01') - 2);
  expect(await stock.available('TEE-07')).toBe(initialStock('TEE-07'));
});
```

## 8. Anti-Patterns

```ts
// Incorrect: written for coverage. Executes the code, verifies nothing.
it('places an order', async () => {
  await placeOrder.execute(command);
  expect(true).toBe(true);
});
```

```ts
// Incorrect: restates the implementation. Fails on any refactoring, passes when the total is wrong.
it('calls the repository and the gateway', async () => {
  await placeOrder.execute(command);
  expect(orderRepository.save).toHaveBeenCalledTimes(1);
  expect(paymentGateway.charge).toHaveBeenCalledTimes(1);
});
```

```ts
// Incorrect: the test was "fixed" by weakening it after a change broke the rounding.
expect(invoice.total.amount).toBeCloseTo(107.1, 0); // was: toEqual(money('107.10'))
```

Other anti-patterns:

- **The inverted pyramid ("ice-cream cone").** Most verification in slow end-to-end tests, little below. Feedback takes an hour and failures do not say where the fault is.
- **The mocked-everything suite.** Hundreds of green unit tests, and the application fails on the first real query. See [mocking-and-test-doubles](./mocking-and-test-doubles.md).
- **Coverage as a goal.** A rule of "100% or the build fails" yields tests of constructors and getters and leaves the refund limit unchecked.
- **Skipped tests that stay skipped.** A skip without a linked reason and date is a deleted test that still looks alive.
- **Retry-until-green.** Automatic retries hide real race conditions. Find the cause of the flakiness.
- **Testing through the user interface what a unit test can state in five lines.**

## 9. Exceptions

- Spikes and prototypes that will be thrown away need no tests. Say so in the summary.
- A bug that can only be reproduced with infrastructure the project cannot run in tests (a specific production data volume, a vendor outage) may be fixed without an automated regression test; describe how it was verified by hand and record why no test exists (TSTRAT-02).
- Legacy code without tests: do not attempt to cover it all. Add characterisation tests around the part being changed before changing it; see [refactoring-workflow](../12-agent-workflow/refactoring-workflow.md).
- When the project profile sets a coverage threshold or a mandatory test level, follow the profile. A threshold recorded in the profile is a level 2 project decision and wins over TSTRAT-08, which is not level 1. It never justifies assertion-free tests (TSTRAT-07).
- If tests cannot be run in the agent's environment, state exactly which were not run and why (TSTRAT-04).

## 10. Verification Checklist

- [ ] Each new or changed behaviour has a test at the level the "kind of code → kind of test" table assigns.
- [ ] Money, stock, payment-state and authorization rules touched by the change are covered for normal, boundary and rejection cases.
- [ ] A bug fix comes with a test that was seen failing before the fix.
- [ ] Every new test has at least one assertion that would fail if the behaviour broke.
- [ ] No test was deleted, skipped or weakened to get to green without an intended behaviour change, and any such change is reported.
- [ ] No test was added only to raise coverage; trivial code has no dedicated tests.
- [ ] No production code contains test-only branches.
- [ ] The relevant tests were run and passed, or the summary says precisely what was not run and why.
- [ ] The new tests pass when run alone and when run with the whole suite.
