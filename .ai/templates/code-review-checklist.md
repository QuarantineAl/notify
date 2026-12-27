# Code review checklist

Copy this list into your review notes and tick each line against the change in front of you. Mark a line `n/a` when the change does not touch that topic. What a good review looks for is in [code-reviews](../rules/07-quality-and-maintainability/code-reviews.md); the steps an agent takes are in [code-review-workflow](../rules/12-agent-workflow/code-review-workflow.md).

Review of: _branch or PR_ · Date: _YYYY-MM-DD_

**How to report a finding.** Give the file and line, what is wrong, why it matters, and a suggested fix. Cite the rule ID for a broken MUST or MUST NOT. Grade each finding:

| Grade | Meaning |
| --- | --- |
| Blocking | Breaks a MUST or MUST NOT, or is a bug. Must be fixed before merge. |
| Should fix | Goes against a SHOULD without a stated reason, or will cost the next reader time. |
| Suggestion | An optional improvement or a question. The author may decline. |

Review the change that was made, against the project's recorded conventions (`.ai/project/profile.md`). Do not ask for a redesign of code the change did not touch, and do not flag an agreed deviation.

## 1. Scope and intent

- [ ] I know what the change is meant to do, from the description, the ticket or the author.
- [ ] The change does that, and only that. Unrelated edits are flagged to be split out.
- [ ] The change is small enough to review properly. If not, I say so before reviewing in detail.

## 2. Correctness

- [ ] The logic does what is intended for the normal case, for empty and boundary values, and when something fails halfway.
- [ ] Concurrent requests cannot corrupt data or apply an action twice. See [concurrency-and-parallelism](../rules/10-performance-and-reliability/concurrency-and-parallelism.md), [idempotency](../rules/06-api-and-integration/idempotency.md).
- [ ] Writes that belong together are in one transaction. See [transactions](../rules/05-data-and-persistence/transactions.md).
- [ ] Existing behaviour and public contracts are unchanged unless the change says it changes them. See [request-response-contracts](../rules/06-api-and-integration/request-response-contracts.md), [api-versioning](../rules/06-api-and-integration/api-versioning.md).

## 3. Security

Owners: the files in [08-security](../rules/08-security/security-principles.md). Findings here are Blocking.

- [ ] Every new entry point checks authentication and checks authorization for the specific record. See [authorization](../rules/08-security/authorization.md).
- [ ] External input is validated; nothing user-supplied is concatenated into SQL, shell commands, HTML, file paths or outbound URLs. See [input-validation](../rules/08-security/input-validation.md).
- [ ] No secret, key or credential appears in code, config, tests or logs. See [secrets-management](../rules/08-security/secrets-management.md).
- [ ] Sensitive data is not logged, not returned to callers who should not see it, and not stored without need. See [data-protection](../rules/08-security/data-protection.md).
- [ ] New dependencies are justified, maintained and free of known vulnerabilities. See [dependency-security](../rules/08-security/dependency-security.md).

## 4. Architecture and boundaries

Owners: [architectural-boundaries](../rules/01-architecture/architectural-boundaries.md), [dependency-management](../rules/01-architecture/dependency-management.md), [architectural-decisions](../rules/01-architecture/architectural-decisions.md).

- [ ] Dependencies point the allowed way between layers and between modules.
- [ ] Each piece of code is in the component that owns that responsibility: no business rules in controllers or middleware, no HTTP concerns in services, no queries outside the project's data-access approach.
- [ ] The change fits the architecture recorded in the profile. A change of architecture comes with an ADR.

## 5. Simplicity

Owners: [dry-kiss-yagni](../rules/00-foundation/dry-kiss-yagni.md), [complexity-management](../rules/00-foundation/complexity-management.md), [anti-patterns](../rules/04-design-patterns/anti-patterns.md).

- [ ] No interface with a single implementation and no stated reason, no wrapper that only forwards calls, no layer that adds nothing.
- [ ] No option, parameter, extension point or generalisation that nothing uses yet.
- [ ] No pattern heavier than the problem. I can name what each new abstraction buys.
- [ ] Duplicated code was merged only where it is the same knowledge, not two things that happen to look alike.
- [ ] The opposite also holds: no function or class has grown to do several unrelated things.

## 6. Readability and naming

Owners: [clean-code](../rules/00-foundation/clean-code.md), [naming-conventions](../rules/02-code-organization/naming-conventions.md), [coding-standards](../rules/07-quality-and-maintainability/coding-standards.md).

- [ ] I could follow the code without the author explaining it.
- [ ] Names say what a thing is or does, and match the project's conventions and the business vocabulary.
- [ ] New files are where the project puts that kind of code.
- [ ] Comments explain why, not what. No commented-out code, no stale TODO. See [documentation](../rules/07-quality-and-maintainability/documentation.md).

## 7. Errors and logging

Owners: [error-handling](../rules/07-quality-and-maintainability/error-handling.md), [logging](../rules/07-quality-and-maintainability/logging.md).

- [ ] No exception is caught and ignored, or caught only to be logged and rethrown at every level.
- [ ] Errors use the project's error types and reach the central handler; responses do not leak stack traces or internals.
- [ ] Logs are structured, at a sensible level, and carry the request or correlation ID.

## 8. Data and performance

Owners: [query-optimization](../rules/05-data-and-persistence/query-optimization.md), [migrations](../rules/05-data-and-persistence/migrations.md), [performance-principles](../rules/10-performance-and-reliability/performance-principles.md).

- [ ] No query inside a loop (N+1); no unbounded list load.
- [ ] Migrations are safe on live data, reversible or explicitly one-way, and compatible with the previous version of the code.
- [ ] External calls have timeouts. See [resilience-and-retries](../rules/10-performance-and-reliability/resilience-and-retries.md).
- [ ] No optimisation was added without a measured need.

## 9. Tests

Owners: [testing-strategy](../rules/09-testing/testing-strategy.md), [mocking-and-test-doubles](../rules/09-testing/mocking-and-test-doubles.md), [test-organization](../rules/09-testing/test-organization.md).

- [ ] New behaviour and each fixed bug has a test that would fail without the change.
- [ ] Tests check behaviour through the public surface; they would survive a refactor.
- [ ] Mocks replace real boundaries (network, clock, third parties), not the code under test.
- [ ] Tests, lint, type check and build pass. I ran them or saw the CI result; I did not take it on trust.

## 10. Delivery

Owners: [environment-configuration](../rules/11-devops-and-delivery/environment-configuration.md), [deployment](../rules/11-devops-and-delivery/deployment.md).

- [ ] New configuration is documented and set for every environment.
- [ ] The change can be deployed without downtime and rolled back, or the description says why not.
- [ ] Documentation that the change makes wrong is updated.

## Verdict

- [ ] **Approve** — no Blocking findings.
- [ ] **Request changes** — Blocking findings listed, each with file, line, rule ID where one applies, and a suggested fix.

Also say what is good about the change, in one or two specific lines. A review that lists only faults teaches half of what it could.
