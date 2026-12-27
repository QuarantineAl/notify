# Feature implementation checklist

Copy this list into your working notes or the pull request description and tick each line as you go. Mark a line `n/a` with a few words when it does not apply; do not delete it. The steps behind the list are in [feature-development](../rules/12-agent-workflow/feature-development.md) and [implementation-workflow](../rules/12-agent-workflow/implementation-workflow.md). Each group names the rule files that own the detail.

Feature: _name_ · Date: _YYYY-MM-DD_

## 1. Understand before writing

- [ ] I can state what the feature does, for whom, and how I will know it works, in two or three sentences.
- [ ] I read `.ai/project/profile.md`: stack, size, architecture, kept conventions, agreed deviations.
- [ ] I read the rule files the task table in `.ai/instructions.md` lists for this work, and the technology file for the code I will touch.
- [ ] I found the module or feature folder this belongs in, and read how a similar existing feature is built.
- [ ] I searched for existing code that already does part of this (helpers, services, components, validators) and will reuse it.
- [ ] Unclear requirements are written down as questions and asked, not guessed.

## 2. Decide the shape

Owners: [architectural-decisions](../rules/01-architecture/architectural-decisions.md), [pattern-selection](../rules/04-design-patterns/pattern-selection.md), [dry-kiss-yagni](../rules/00-foundation/dry-kiss-yagni.md).

- [ ] The design is the smallest one that does what was asked. Nothing is added "for later".
- [ ] Every new service, repository, interface, factory, event, module or shared utility passed its decision tree. Those that did not are not created.
- [ ] No new third-party dependency, or the dependency passed the checks in [dependency-management](../rules/01-architecture/dependency-management.md) and [dependency-security](../rules/08-security/dependency-security.md).
- [ ] If the feature needs a material architectural decision (new module boundary, new persistence strategy, messaging, CQRS), I stopped, proposed an ADR from [the template](./architecture-decision-record.md), and have agreement.
- [ ] For a complex feature, I gave a short plan before changing code. For a simple one, I skipped the plan.

## 3. Structure and naming

Owners: [project-structure](../rules/02-code-organization/project-structure.md), [naming-conventions](../rules/02-code-organization/naming-conventions.md), [architectural-boundaries](../rules/01-architecture/architectural-boundaries.md).

- [ ] New files are in the folders the project already uses for that kind of code.
- [ ] Names of files, classes, functions, tables, columns and endpoints follow the project's conventions.
- [ ] Dependencies point the allowed way: no inner layer imports an outer one, no module reaches into another module's internals.
- [ ] Code is moved to a shared place only if it meets [shared-code](../rules/02-code-organization/shared-code.md).

## 4. Each piece does its own job

Owners: the files in [03-components-and-responsibilities](../rules/03-components-and-responsibilities/controllers.md).

- [ ] Controllers (or route handlers) only translate HTTP to a call and the result back. No business rules, no queries.
- [ ] Business rules live in the service, use case or entity the project uses for them, and are callable without HTTP.
- [ ] Requests and responses use DTOs or schemas; persistence models are not exposed directly. See [dto-and-data-transfer](../rules/03-components-and-responsibilities/dto-and-data-transfer.md).
- [ ] Dependencies are injected through constructors (or the framework's equivalent), not fetched from a locator. See [dependency-injection](../rules/03-components-and-responsibilities/dependency-injection.md).

## 5. Data

Owners: [data-access](../rules/05-data-and-persistence/data-access.md), [transactions](../rules/05-data-and-persistence/transactions.md), [migrations](../rules/05-data-and-persistence/migrations.md), [query-optimization](../rules/05-data-and-persistence/query-optimization.md).

- [ ] Data access uses the approach recorded in the profile (direct ORM, repositories, query services). I did not introduce a second one.
- [ ] Every operation that writes more than one thing and must succeed or fail together runs in one transaction.
- [ ] Schema changes are migrations, are safe to run against live data, and can be deployed before the code that needs them.
- [ ] Lists are paginated and their sort order is stable. See [pagination-filtering-sorting](../rules/05-data-and-persistence/pagination-filtering-sorting.md).
- [ ] I checked new queries for N+1 access and for a supporting index.

## 6. API and integrations

Owners: [api-design](../rules/06-api-and-integration/api-design.md), [request-response-contracts](../rules/06-api-and-integration/request-response-contracts.md), [external-integrations](../rules/06-api-and-integration/external-integrations.md), [idempotency](../rules/06-api-and-integration/idempotency.md).

- [ ] New endpoints follow the project's URL, method, status-code and error-body conventions.
- [ ] Existing clients keep working: no field removed or renamed, no meaning changed, without a version change.
- [ ] Calls to external services go through one adapter, with a timeout, and retries only where the call is safe to repeat. See [resilience-and-retries](../rules/10-performance-and-reliability/resilience-and-retries.md).
- [ ] Operations a client or queue may repeat (payments, webhooks, job handlers) are idempotent.

## 7. Validation, errors, logging

Owners: [validation](../rules/07-quality-and-maintainability/validation.md), [error-handling](../rules/07-quality-and-maintainability/error-handling.md), [logging](../rules/07-quality-and-maintainability/logging.md).

- [ ] All external input is validated at the boundary; business invariants are enforced where the business rule lives.
- [ ] Failures raise the project's error types and are translated to responses in one central place. No exception is swallowed.
- [ ] Each error is logged once, at the place that handles it, with the request or correlation ID.
- [ ] No password, token, secret or sensitive personal data is written to a log or an error response.

## 8. Security

Owners: [authentication](../rules/08-security/authentication.md), [authorization](../rules/08-security/authorization.md), [input-validation](../rules/08-security/input-validation.md), [secrets-management](../rules/08-security/secrets-management.md), [data-protection](../rules/08-security/data-protection.md).

- [ ] Every new endpoint or action checks that the caller is authenticated and is allowed to act on *this* record, not only this type of record.
- [ ] No query, command, HTML or URL is built by concatenating user input.
- [ ] No secret is in source code, a committed config file, a test fixture or a log.
- [ ] New personal or sensitive data is stored and returned only where the feature needs it.

## 9. Tests

Owners: [testing-strategy](../rules/09-testing/testing-strategy.md), [unit-testing](../rules/09-testing/unit-testing.md), [integration-testing](../rules/09-testing/integration-testing.md).

- [ ] The feature's business rules have tests that would fail if a rule were broken, including the edge and failure cases.
- [ ] Code that crosses a boundary (database, HTTP, queue) has an integration test at the level the strategy calls for.
- [ ] Tests assert behaviour, not implementation details, and do not depend on each other or on execution order.
- [ ] I did not add tests only to raise a coverage number.

## 10. Before saying it is done

Owner: [completion-checklist](../rules/12-agent-workflow/completion-checklist.md). Commands are in `.ai/project/profile.md`.

- [ ] Tests pass. I ran them and read the output.
- [ ] Lint passes.
- [ ] Type check passes.
- [ ] Build passes, when the change touches build configuration, dependencies or code the tests do not compile.
- [ ] Architecture checks pass, where the project has them.
- [ ] I re-read every changed file. No debug output, commented-out code, leftover TODO or unrelated change.
- [ ] Configuration the feature needs is documented and has a value, or a documented default, in every environment. See [environment-configuration](../rules/11-devops-and-delivery/environment-configuration.md).
- [ ] Every deviation from a MUST or MUST NOT is listed with its rule ID and reason; lasting ones are proposed for the profile.
- [ ] My summary says what was built, the decisions made, what was verified with which command, and what was left out.
