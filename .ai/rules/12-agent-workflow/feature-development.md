# Feature Development

> Scope: the steps an agent takes to add new behaviour to a project, from clarifying the requirement to handing over; it specialises the master workflow and leaves component rules to their own files.
> Rule ID prefix: `FEAT`
> Related: [implementation-workflow](./implementation-workflow.md), [architectural-decision-workflow](./architectural-decision-workflow.md), [completion-checklist](./completion-checklist.md), [feature checklist template](../../templates/feature-implementation-checklist.md), [testing-strategy](../09-testing/testing-strategy.md), [architectural-decisions](../01-architecture/architectural-decisions.md), [deployment](../11-devops-and-delivery/deployment.md)

## At a glance

- **FEAT-01** Before coding, state the acceptance criteria: who can do what, with which inputs and result, and the main failure cases. Ask when an open point changes the design or data.
- **FEAT-02** Build the feature in the structure the project already uses for similar features: same folders, kinds of classes, data-access and validation approach.
- **FEAT-03** Every new endpoint, message handler, job or command validates its input and enforces authorisation, including ownership.
- **FEAT-04** Cover each acceptance criterion and the main failure cases with automated tests at the level the testing strategy assigns.
- **FEAT-05** Schema, contract and payload changes deploy without breaking the running version (expand first).
- **FEAT-06** Never build beyond the request: no extra endpoints, options, switches, generic versions or admin screens. Suggest them in the summary.
- **FEAT-07** Never introduce a layer, pattern, module or dependency the project does not use without the architectural-decision workflow.
- **FEAT-08** Never change existing features' behaviour as a side effect. Existing callers behave the same and their tests pass unedited.

## 1. Purpose

A feature is new behaviour a user or another system can observe: cancelling an order, exporting invoices, a new filter on the product list. This file is the step list for building one. It keeps the agent from the two common feature failures: building something other than what was asked, and building much more than what was asked. It applies whenever the task adds behaviour; bug fixes and structure-only changes have their own files.

## 2. Core Principles

- **Know what "done" looks like before writing code.** Acceptance criteria turn a wish into something testable.
- **Copy the neighbour.** The best guide to how a feature should be built in this project is the most similar feature already in it.
- **Build a thin vertical slice first.** One path working end to end (request to database to response) proves the design. Layers built one at a time, in isolation, meet late and fit badly.
- **Build what was asked.** Options, settings and extension points for needs nobody has stated are cost without benefit ([dry-kiss-yagni](../00-foundation/dry-kiss-yagni.md)).
- **A feature is not finished until it can be deployed safely.** Schema changes, configuration and rollout are part of the work.

## 3. Mandatory Rules

**MUST**

- **FEAT-01** Before writing code, the agent MUST be able to state the feature's acceptance criteria: who can do what, with which inputs, giving which result, and what happens in the main failure cases. Where the request does not settle something that changes the design or the data, the agent MUST ask rather than assume (WFLOW-05 in [implementation-workflow](./implementation-workflow.md)). Code written against a guessed requirement is rework.
- **FEAT-02** The feature MUST be built in the structure the project already uses for similar features (same folders, same kinds of classes, same data-access and validation approach), because a feature built in its own style doubles what every later reader must learn.
- **FEAT-03** Every new entry point (endpoint, message handler, job, command) MUST validate its input and enforce authorisation, including ownership ("is this the customer's own order?"), because a new entry point is new attack surface and the default of most frameworks is open. See [input-validation](../08-security/input-validation.md) and [authorization](../08-security/authorization.md).
- **FEAT-04** New behaviour MUST come with automated tests that cover each acceptance criterion and the main failure cases, at the level the project's strategy assigns ([testing-strategy](../09-testing/testing-strategy.md)), because untested behaviour is behaviour the next change can break unnoticed.
- **FEAT-05** Schema, contract and payload changes made for the feature MUST be deployable without breaking the running version ([deployment](../11-devops-and-delivery/deployment.md), DEPLOY-02 and DEPLOY-07), because the feature's first release happens while the old code is still serving.

**MUST NOT**

- **FEAT-06** The agent MUST NOT build beyond the request: no extra endpoints, options, configuration switches, generic versions "for later", or admin screens nobody asked for. Each is code to test, secure and maintain with no user. Suggest them in the summary instead.
- **FEAT-07** The agent MUST NOT introduce a layer, pattern, module or dependency the project does not already use without going through [architectural-decision-workflow](./architectural-decision-workflow.md), because a feature is the most common way unneeded architecture gets in.
- **FEAT-08** The agent MUST NOT change the behaviour of existing features as a side effect. If the new feature requires changing shared code, the existing callers' behaviour stays the same and their tests still pass unedited; anything else is a separate, stated change, because nobody reviews or tests a behaviour change they were not told about.

**SHOULD**

- The agent SHOULD implement one end-to-end slice of the happy path first, verify it, then add validation failures, edge cases and secondary paths.
- Business rules SHOULD go where the project keeps business rules (entity, domain service or application service), not in the controller or the UI.
- User-visible text, API documentation and the changelog SHOULD be updated in the same change when the project maintains them ([documentation](../07-quality-and-maintainability/documentation.md)).
- A feature that is risky or incomplete SHOULD ship behind a flag when the project uses flags ([configuration-management](../11-devops-and-delivery/configuration-management.md)).
- For a large feature, the agent SHOULD propose splitting it into separately mergeable steps.

**SHOULD NOT**

- The agent SHOULD NOT start with the database schema and work upward when the requirement is still unclear; start from the behaviour and let it decide the data.
- The agent SHOULD NOT write a new shared utility for something used once.

**MAY**

- The agent MAY use [the feature checklist template](../../templates/feature-implementation-checklist.md) to track a larger feature.

## 4. Responsibilities

| This file | Elsewhere |
| --- | --- |
| The order of work for a feature | The general three phases → [implementation-workflow](./implementation-workflow.md) |
| Clarifying and restating requirements | Whether to add a service, repository, interface, event → [architectural-decisions](../01-architecture/architectural-decisions.md) |
| Scope control for features | What each component may contain → section 03 files |
| Feature-specific hand-over content | The final gate → [completion-checklist](./completion-checklist.md) |

## 5. Implementation Guidelines

Run the Before phase of [implementation-workflow](./implementation-workflow.md), then:

**Step 1. Restate the requirement.** Write the acceptance criteria in the form the tests will take:

```text
Feature: cancel an order
- A signed-in customer can cancel their own order while its status is `placed` or `paid`.
- Cancelling sets status `cancelled` and records `cancelledAt`.
- Cancelling a paid order starts a refund of the full amount.
- Cancelling releases the reserved stock of each order line.
- Cancelling a `shipped`, `delivered` or already `cancelled` order is rejected (409).
- Another customer's order is not found (404). An anonymous request is rejected (401).
```

If any line is a guess that matters, ask. If it is a minor guess, proceed and list it as an assumption.

**Step 2. Find the closest existing feature.** For "cancel an order", look at how "place an order" or "update shipping address" is built: route, controller, request validation, service or use case, entity method, persistence, tests. Note the file names and shapes. This is your template (FEAT-02).

**Step 3. Decide where each piece goes.** Map the feature to the project's existing kinds of pieces. Typical mapping:

| Piece | Belongs in |
| --- | --- |
| Route, request parsing, status codes | Controller / handler |
| Shape and format of input | Request validator or DTO |
| "Who may do this" | Authorisation policy or guard, plus ownership check |
| Orchestration: load, call, save, trigger side effects | Service / use case |
| The rule "only placed or paid orders can be cancelled" | The `Order` entity (or the service, in projects with anaemic models) |
| Reading and writing data | The project's data-access approach |
| Refund, email | Existing gateway or notifier, usually via a job |

If a piece has no home in the project (first background job, first event), that is a decision point: go to [architectural-decision-workflow](./architectural-decision-workflow.md).

**Step 4. Plan or proceed.** Use the criteria in [implementation-workflow](./implementation-workflow.md) section 6. A feature with a schema change, a new job or a new external call is usually worth a short plan.

**Step 5. Build the thin slice.** A sensible order:

1. A failing test for the main acceptance criterion at the outermost practical level (an endpoint test, or a use-case test).
2. The domain rule and its unit tests.
3. The use case or service.
4. Persistence changes and the migration.
5. The entry point with validation and authorisation.
6. Make the outer test pass.

**Step 6. Fill in the rest.** Failure cases, authorisation cases, side effects (jobs, emails), each with its test. Then errors and logging: the feature's failures map to the project's error types and are logged once where handled.

**Step 7. Make it deployable.** Migration is additive. New configuration is typed, validated and in the example file ([environment-configuration](../11-devops-and-delivery/environment-configuration.md)). New outbound calls have timeouts ([resilience-and-retries](../10-performance-and-reliability/resilience-and-retries.md)). New lists are paginated ([performance-principles](../10-performance-and-reliability/performance-principles.md)).

**Step 8. Verify and hand over.** Run [completion-checklist](./completion-checklist.md). The summary for a feature also lists: the acceptance criteria and the test covering each; assumptions made; anything needed at deploy time (variables, migrations, flags); suggestions that were deliberately not built.

## 6. Decision Criteria

```text
Is the request a feature?
├─ It restores intended behaviour that is broken → bug-fixing.md.
├─ It changes structure without changing behaviour → refactoring-workflow.md.
└─ It adds or changes observable behaviour → this file.

How much structure does the feature get?
├─ The project has a feature like it → same structure. Stop.
└─ Nothing like it exists →
     Small project, simple CRUD → the framework's conventional pieces
       (controller, validation, model). No service layer just for this feature
       unless there is logic to put in it.
     Real business rules or several steps → a service / use case, and the rule
       on the entity where the project has domain models.
     Anything more (events, CQRS, new module) → architectural-decision-workflow.md.
```

## 7. Recommended Examples

```ts
// Correct: the rule lives on the entity; the use case orchestrates; the controller translates.

// orders/domain/order.ts
class Order {
  cancel(now: Date): void {
    if (this.status !== 'placed' && this.status !== 'paid') {
      throw new OrderNotCancellableError(this.id, this.status);
    }
    this.wasPaid = this.status === 'paid';
    this.status = 'cancelled';
    this.cancelledAt = now;
  }
}

// orders/application/cancel-order.ts
class CancelOrder {
  constructor(
    private readonly orders: OrderRepository,
    private readonly stock: StockService,
    private readonly unitOfWork: UnitOfWork,
    private readonly jobs: JobQueue,
    private readonly clock: Clock,
  ) {}

  async execute(command: { orderId: string; customerId: string }): Promise<void> {
    const order = await this.orders.findByIdForCustomer(command.orderId, command.customerId);
    if (!order) throw new OrderNotFoundError(command.orderId);   // not owned → looks the same as missing

    order.cancel(this.clock.now());
    await this.unitOfWork.run(async () => {
      await this.orders.save(order);
      await this.stock.release(order.lines);
    });
    if (order.wasPaid) {
      await this.jobs.enqueue('RefundPayment', { orderId: order.id });
    }
  }
}

// orders/http/orders.controller.ts
class OrdersController {
  async cancel(request: AuthenticatedRequest): Promise<HttpResponse> {
    await this.cancelOrder.execute({ orderId: request.params.id, customerId: request.user.customerId });
    return HttpResponse.noContent();
  }
}
```

It mirrors how the project's `PlaceOrder` is built, adds one use case and one entity method, and nothing else. In a small CRUD project without use cases or repositories, the same feature is a controller action calling a model method: follow what is there.

```ts
// Correct: tests named after the acceptance criteria.
describe('CancelOrder', () => {
  it('cancels a paid order and enqueues a refund', async () => { /* … */ });
  it('releases reserved stock for every order line', async () => { /* … */ });
  it('rejects cancelling a shipped order', async () => { /* … */ });
  it('does not find an order owned by another customer', async () => { /* … */ });
});
```

## 8. Anti-Patterns

```ts
// Incorrect: everything in the controller, no ownership check, behaviour beyond the request.
class OrdersController {
  async cancel(request: Request): Promise<HttpResponse> {
    const order = await db.orders.findById(request.params.id);          // any customer's order
    if (request.query.force === 'true' || order.status !== 'shipped') {  // "force" was never requested
      order.status = 'cancelled';
      await db.orders.save(order);
      await paymentGateway.refund(order.paymentId, request.body.amount ?? order.total); // partial refunds: not requested
      await emailService.send(order.customerEmail, 'Your order was cancelled');
    }
    return HttpResponse.ok(order);                                       // returns the persistence model
  }
}
```

Violates FEAT-03 (no authorisation or ownership), FEAT-06 (`force`, partial refunds), FEAT-02 (ignores the project's use-case structure), and has no tests (FEAT-04). An inline refund also blocks the request on the gateway.

Other anti-patterns:

- **Generic from day one.** Asked for CSV export of orders, the agent builds an `ExportEngine` with pluggable formats and entities.
- **The speculative setting.** `ORDER_CANCELLATION_WINDOW_HOURS` when the requirement has no time window.
- **Layer by layer.** All repositories, then all services, then all controllers, with the first end-to-end run on the last day.
- **A new style for a new feature.** The project uses services and direct ORM calls; the new feature arrives with commands, handlers, a mediator and repositories (FEAT-07).
- **Changing a shared function's behaviour** to suit the new feature, breaking invoices (FEAT-08).
- **Destructive migration** shipped with the feature (FEAT-05).
- **Happy-path tests only.**

## 9. Exceptions

- A spike or prototype explicitly requested as throwaway may skip FEAT-04 and the deployability steps; FEAT-03 still applies if it is reachable by others or touches real data. Say in the summary that it is not production-ready.
- When the closest existing feature is itself built against the rules (business logic in controllers, no validation), do not copy its defects: follow its location and naming, apply the rules for security and correctness, and mention the difference. Do not rewrite the old feature (WFLOW-08).
- A requirement that cannot be met without breaking a MUST rule is raised with the human before any code is written.

## 10. Verification Checklist

- [ ] Acceptance criteria were written down and each has a passing test.
- [ ] The feature's files sit and are named like the closest existing feature's.
- [ ] Every new entry point validates input and checks authorisation and ownership.
- [ ] Main failure cases are handled, mapped to the project's error types, and tested.
- [ ] Nothing was built that the request did not ask for; extras are listed as suggestions.
- [ ] No new layer, pattern or dependency entered without the decision workflow.
- [ ] Existing tests pass with their expectations unchanged.
- [ ] Migrations are additive; new configuration is validated and documented.
- [ ] The summary lists assumptions and deploy-time needs.
- [ ] [completion-checklist](./completion-checklist.md) passed.
