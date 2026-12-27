# Test Organization

> Scope: where test files live, how tests and test files are named, how suites are grouped and run, and where shared test support code goes; what to test is in testing-strategy.md and framework naming conventions are in the technology files.
> Rule ID prefix: `TORG`
> Related: [testing-strategy](./testing-strategy.md), [unit-testing](./unit-testing.md), [integration-testing](./integration-testing.md), [end-to-end-testing](./end-to-end-testing.md), [test-data-management](./test-data-management.md), [naming-conventions](../02-code-organization/naming-conventions.md), [project-structure](../02-code-organization/project-structure.md), [ci-cd](../11-devops-and-delivery/ci-cd.md)

## At a glance

- **TORG-01, TORG-02** Use one placement scheme (co-located or mirrored tree) and one file-naming pattern per kind of test. New tests follow the placement, naming and tooling the project already uses; propose convention changes separately.
- **TORG-03** Keep unit tests runnable separately from tests that need infrastructure (folder, suffix, tag or project), with a documented command per group.
- **TORG-04** Every test name states the behaviour and expected outcome, so the failure line is understandable alone. No `test1`, `works` or `handles edge case`.
- **TORG-05, TORG-06** Exclude test code, fixtures and test-only dependencies from the production build and artefact. Production code never imports from test or test-support folders.
- **TORG-07, TORG-08** Never commit a disabled test (skipped, commented out, excluded) without a comment giving the reason and the issue that will re-enable it. Never commit focus markers (`it.only`, `fdescribe`, `@Only`).

## 1. Purpose

A test suite is used in three moments: finding the tests for the code being changed, running the right subset quickly, and reading a failure report to learn what broke. Organisation decides whether each of those takes seconds or minutes. This file sets conventions for placement, naming, grouping and shared support code. It applies to every project; where the ecosystem or the existing project has a firm convention (Java's mirrored `src/test`, .NET's separate test projects, Python's `tests/` package), that convention is followed and these rules are applied within it.

## 2. Core Principles

- **Follow the ecosystem, then the project, then this file.** Tools discover tests by convention. Fighting the convention costs configuration and surprises newcomers.
- **A test is easy to find from the code and the code from the test.** Either they sit side by side or the test tree mirrors the source tree exactly.
- **Speed classes are separable.** Fast tests can be run without starting anything; slower suites can be run alone. This is what makes running tests during a change practical.
- **The failure report is the user interface.** Suite and test names, read together, state the broken behaviour in plain language without opening the file.
- **Test support code is real code with a home.** Builders, fakes and helpers are shared from one place, not copied between test files, and never shipped in the production artefact.

## 3. Mandatory Rules

Words carry their RFC 2119 meaning. Every MUST and MUST NOT has an ID and a reason.

**MUST**

- **TORG-01** A project MUST use one placement scheme for each kind of test (co-located or mirrored tree; see section 5) and one file-naming pattern per kind, consistently, because a mixed layout means tests are missed by the runner's discovery patterns and by people looking for them.
- **TORG-02** New tests MUST follow the placement, naming and tooling the project already uses, even where this file would choose differently for a new project, because two conventions in one code base are worse than either. Propose a change of convention to the user separately if the existing one causes real problems.
- **TORG-03** Unit tests MUST be runnable separately from tests that need infrastructure (by folder, file suffix, tag or project), with a documented command for each group, because otherwise nobody can get fast feedback and the slow suite is skipped altogether.
- **TORG-04** Every test name MUST state the behaviour and the expected outcome so that the failure line is understandable by itself, because names like `test1`, `works` or `handles edge case` force the reader to open the code to learn what failed.
- **TORG-05** Test code, fixtures and test-only dependencies MUST be excluded from the production build and artefact (container image, package), because they add attack surface and size, and test helpers in production code paths get called by accident. See [containers](../11-devops-and-delivery/containers.md).

**MUST NOT**

- **TORG-06** Production code MUST NOT import from test code or test-support folders, because the production build then depends on files that are excluded from it, and test shortcuts leak into runtime behaviour.
- **TORG-07** Tests MUST NOT be committed in a disabled state (skipped, commented out, excluded by pattern) without a comment giving the reason and a reference to the issue that will re-enable them, because silent skips are deleted tests that still appear in the count.
- **TORG-08** Focus markers that restrict a run to one test (`it.only`, `fdescribe`, `@Only`) MUST NOT be committed, because they silently turn the rest of the suite off in CI.

**SHOULD**

- Unit tests SHOULD sit next to the code they test when the ecosystem allows it; integration tests SHOULD sit with the adapter or module they exercise; end-to-end tests SHOULD have their own top-level folder, since they belong to no single module.
- A test file SHOULD cover one unit of behaviour (one class, one use case, one endpoint) and be named after it.
- Inside a file, tests SHOULD be grouped by the operation or scenario (`describe` per method or situation), not listed flat.
- Shared builders, fakes and helpers SHOULD live in one test-support location per module (or per project for a small one), with test-only utilities for another module's types provided by that module.
- CI SHOULD run the groups as separate stages, fastest first, so that a unit failure is reported in a minute (see [ci-cd](../11-devops-and-delivery/ci-cd.md)).
- The commands to run each group, and to run a single file or test, SHOULD be in the README or the project profile, so an agent does not have to guess.
- Setup shared by all tests in a file SHOULD be limited to things every test needs (creating the unit under test); data specific to a test stays in the test.

**SHOULD NOT**

- A project SHOULD NOT have catch-all test files (`misc.test.ts`, `utils.test.ts`, `regression.test.ts`); put each test with the behaviour it checks.
- Helper layers in tests SHOULD NOT be deep. A helper that hides the Act or the assertion makes the test unreadable; helpers are for arranging and for domain-specific matchers.
- Nesting of `describe` blocks SHOULD NOT exceed two or three levels.
- Test files SHOULD NOT grow far beyond what one screenful of names can summarise; split by operation when they do.

**MAY**

- A project MAY use tags or annotations instead of folders to mark slow tests when the ecosystem prefers it.
- A large modular project MAY give each module its own test-support package and its own test commands.
- Characterisation tests for legacy code MAY be grouped separately while a refactoring is in progress.

## 4. Responsibilities

| Belongs here | Does not belong here (and where it goes instead) |
| --- | --- |
| Folder placement of each kind of test | Which kind of test to write: [testing-strategy](./testing-strategy.md) |
| File and test naming | Naming of production code: [naming-conventions](../02-code-organization/naming-conventions.md) |
| Grouping, tagging and commands | Pipeline stages and caching: [ci-cd](../11-devops-and-delivery/ci-cd.md) |
| Location of builders, fakes, fixtures | How to write builders and fixtures: [test-data-management](./test-data-management.md) |
| Rules on skipped and focused tests | Framework-specific test file conventions: the technology file |

## 5. Implementation Guidelines

### Placement schemes

**Co-located** (usual in TypeScript and JavaScript, Go, Rust): the test sits beside the file it tests.

```text
src/
  modules/
    orders/
      domain/
        order.ts
        order.test.ts                    unit test, next to the entity
        money.ts
        money.test.ts
      application/
        place-order.ts
        place-order.test.ts              unit test with fakes
      infrastructure/
        sql-order-repository.ts
        sql-order-repository.integration.test.ts   needs the database; separate suffix
      api/
        orders.routes.ts
        orders.api.integration.test.ts   endpoint tests through the request pipeline
      testing/                           test support owned by this module
        order-builder.ts
        in-memory-order-repository.ts
        fake-payment-gateway.ts
  testing/                               cross-module test support
    fixed-clock.ts
    test-database.ts
    api-client.ts
e2e/                                     browser journeys, own configuration
  checkout.spec.ts
  account.spec.ts
  support/
    shop-api.ts
architecture/
  boundaries.test.ts                     architecture rules
```

**Mirrored tree** (usual in Java, .NET, PHP, Python): a parallel tree with the same structure as the source.

```text
src/                                     production code
  Orders/
    Domain/Order
    Application/PlaceOrder
    Infrastructure/SqlOrderRepository
tests/
  Unit/
    Orders/
      Domain/OrderTest                   mirrors src/Orders/Domain/Order
      Application/PlaceOrderTest
  Integration/
    Orders/
      Infrastructure/SqlOrderRepositoryTest
      Api/PlaceOrderEndpointTest
  EndToEnd/
    CheckoutJourneyTest
  Architecture/
    LayerDependencyTest
  Support/                               builders, fakes, fixtures
    Builders/OrderBuilder
    Fakes/FakePaymentGateway
    Fixtures/carrier-label-created.json
```

Choose by ecosystem convention. Do not combine both for the same kind of test.

### File naming

| Kind | Co-located pattern | Mirrored pattern |
| --- | --- | --- |
| Unit | `order.test.ts` (or `.spec.ts`; pick one) | `OrderTest`, `test_order.py` |
| Integration | `sql-order-repository.integration.test.ts` | `tests/Integration/…/SqlOrderRepositoryTest`, or a tag/marker |
| End-to-end | `e2e/checkout.spec.ts` | `tests/EndToEnd/CheckoutJourneyTest` |
| Architecture | `architecture/boundaries.test.ts` | `tests/Architecture/LayerDependencyTest` |
| Builder | `order-builder.ts` exposing `anOrder()` | `OrderBuilder` |
| Fake | `in-memory-order-repository.ts`, `fake-payment-gateway.ts` | `InMemoryOrderRepository`, `FakePaymentGateway` |
| Fixture file | `carrier-label-created.json` (named for the situation) | same |

The base name matches the unit under test, in the file-name casing the project uses.

### Test naming

The suite names the subject; the test names the behaviour and outcome, as a sentence in the present tense. Read together they form a specification line:

```text
Order › cancel › refuses to cancel an order that has shipped
PlaceOrder › does not store the order when the payment is declined
POST /orders › returns 422 when a line has zero quantity
```

Patterns that work:

- `it('<does something> when <condition>')`: `it('applies free shipping when the total reaches 50.00')`.
- `it('refuses / rejects / returns <outcome> when <condition>')` for failure paths.
- In ecosystems with method-name tests, use the project's convention consistently, for example `cancel_refuses_when_order_has_shipped` or `Cancel_WhenOrderHasShipped_Throws`.

Avoid: names that repeat the method name only (`it('cancel')`), names that describe the implementation (`it('calls repository.save')`), "should work", "handles edge cases", ticket numbers as the whole name, and "and" joining two behaviours (split the test).

Name builders after what they produce with an article (`anOrder()`, `aCustomer()`), fakes with `InMemory…` or `Fake…`, spies with `Recording…`, stubs with what they return (`fixedClock`, `alwaysDecliningGateway`).

### Structure inside a file

```ts
describe('Order', () => {
  describe('addLine', () => {
    it('adds the line and increases the total', () => { /* … */ });
    it('merges quantities when the product is already on the order', () => { /* … */ });
    it('rejects a quantity of zero', () => { /* … */ });
  });

  describe('cancel', () => {
    it('cancels a placed order and releases its stock reservation', () => { /* … */ });
    it('refuses to cancel an order that has shipped', () => { /* … */ });
  });
});
```

Order tests from the normal case to boundaries to rejections. Keep helper functions for the file at the bottom, or move them to test support when a second file needs them.

### Groups and commands

Define and document a command per group. The names differ by ecosystem; the set is the same:

| Group | Contains | When it runs |
| --- | --- | --- |
| Unit | In-memory tests | On every save or before every commit; first CI stage |
| Integration | Tests needing database, broker, stub servers | Before pushing; second CI stage |
| End-to-end | Browser or API journeys against a deployed test environment | Before release; smoke subset after deployment |
| Architecture | Dependency and boundary rules | With unit tests (they are fast) |

An agent working on a change runs the single file first, then the unit group, then the integration tests for the touched area, and reports which groups were run.

## 6. Decision Criteria

```text
Where does this new test go?
├─ Does the project already have tests of this kind?
│    → put it where they are, named like they are (TORG-02). Stop.
└─ New project or first test of its kind:
     ├─ Ecosystem has a strong convention (Java, .NET, PHP, Python) → mirrored tests/ tree, by kind.
     ├─ Otherwise                                                   → co-locate unit and integration
     │                                                                tests with the code; suffix marks the kind.
     └─ End-to-end                                                  → top-level e2e folder (or its own project).

Where does this helper go?
├─ Used by one test file            → in that file.
├─ Used by tests of one module      → that module's testing/ folder.
└─ Used across modules              → the shared test-support folder.
```

By size: a small project may have a single `tests/` folder (or co-located tests), one support file with factories, and two commands (fast and all). A medium project separates the groups and gives each module its builders and fakes. A large one adds per-module test commands, tags for ownership, and an architecture test folder.

## 7. Recommended Examples

A failure report that explains itself, produced by good suite and test names:

```text
FAIL  src/modules/orders/domain/order.test.ts
  Order › applyDiscountCode › rejects a code when the order is below the minimum total

    Expected: throws DiscountNotApplicable
    Received: function did not throw
```

Runner configuration that makes the groups separable by file suffix (shown generically):

```ts
// Correct
export const testProjects = [
  { name: 'unit',         include: ['src/**/*.test.ts', 'architecture/**/*.test.ts'], exclude: ['src/**/*.integration.test.ts'] },
  { name: 'integration',  include: ['src/**/*.integration.test.ts'], globalSetup: 'src/testing/start-infrastructure.ts' },
];
// package scripts:  test:unit   test:integration   test:e2e   test (unit + integration)
```

A disabled test with a reason and a way back:

```ts
// Correct
// Skipped: the carrier sandbox returns 500 for label creation since 2026-11-28. Re-enable when SHOP-611 is closed.
it.skip('creates a shipment label for a paid order', async () => { /* … */ });
```

## 8. Anti-Patterns

```ts
// Incorrect: names that say nothing; the report reads "OrderService › test 3 › should work".
describe('OrderService', () => {
  it('test 1', () => { /* … */ });
  it('should work', () => { /* … */ });
  it('edge case', () => { /* … */ });
});
```

```ts
// Incorrect: committed focus marker. CI now runs one test and reports success (TORG-08).
it.only('refuses to cancel an order that has shipped', () => { /* … */ });
```

```ts
// Incorrect: production code importing a test helper (TORG-06).
import { InMemoryOrderRepository } from '../testing/in-memory-order-repository';

export const orderRepository = config.useDatabase ? new SqlOrderRepository(db) : new InMemoryOrderRepository();
```

```text
# Incorrect: mixed layouts and catch-all files. Nobody knows where the tests for Order are.
src/orders/order.ts
src/orders/order.spec.ts
src/orders/__tests__/order-more.test.ts
tests/orders.test.ts
tests/regression.test.ts
tests/misc.test.ts
```

Other anti-patterns:

- **Integration tests mixed into the unit group**, so "run the unit tests" needs a database and takes minutes.
- **Copy-pasted builders in every test file**, each slightly different.
- **A `helpers.ts` of two thousand lines** that every test imports.
- **Helpers that assert.** `await placeValidOrderAndCheckEverything()` hides what the test verifies.
- **Tests organised by ticket number** (`SHOP-482.test.ts`). The ticket goes in a comment; the test goes with the behaviour.
- **Test-only packages in production dependencies**, shipping the mocking library to production.

## 9. Exceptions

- Existing projects keep their conventions (TORG-02), including ones this file advises against, unless the user asks for a reorganisation; do that as its own change, moving files without editing tests.
- Ecosystem rules win where they are fixed by tooling: Go's `_test.go` files in the same package, Rust's inline test modules, .NET's separate test projects.
- A deliberately in-memory implementation that production also uses (a development mode without a database) is production code, lives outside the test-support folder, and is tested like any other.
- Lasting project-specific conventions (naming pattern, group names, commands) are recorded in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] New test files are placed and named the way existing tests of the same kind are.
- [ ] The file name matches the unit under test and carries the suffix or folder of its kind.
- [ ] Suite and test names read together as a sentence stating behaviour and outcome.
- [ ] Unit tests run without infrastructure; tests needing infrastructure are in the integration group.
- [ ] No `only` / focus marker is left in the diff.
- [ ] Any skipped test has a reason and an issue reference.
- [ ] New builders, fakes and fixtures are in the test-support location, not copied into the test file from elsewhere.
- [ ] No production file imports from test or test-support folders; test-only packages are development dependencies.
- [ ] The commands for each group still work and are documented.
- [ ] The summary to the user states which groups were run.
