# Documentation

> Scope: what to document and where: READMEs, architecture decision records, API documentation, code comments and doc comments; the ADR template and the decision process live in their own files.
> Rule ID prefix: `DOC`
> Related: [coding-standards](./coding-standards.md), [technical-debt](./technical-debt.md), [request-response-contracts](../06-api-and-integration/request-response-contracts.md), [api-versioning](../06-api-and-integration/api-versioning.md), [architectural-decisions](../01-architecture/architectural-decisions.md), [architectural-decision-workflow](../12-agent-workflow/architectural-decision-workflow.md), [ADR template](../../templates/architecture-decision-record.md), [project profile template](../../templates/project-profile.md)

## At a glance

- **DOC-01** Every repository has a root README that gets a newcomer running and tested unaided: what it is, prerequisites with versions, install, configure, run, test, where other docs are.
- **DOC-02** A change that makes documentation false updates it in the same change: README steps, environment variable lists, API docs, ADR status, nearby comments.
- **DOC-03, DOC-08** Record a significant architectural decision (section 6) as an ADR from the template, before or with the change. Never rewrite an accepted ADR: write a new one and mark the old `Superseded by NNNN`.
- **DOC-04** An HTTP API or message contract used by another team, deployable or third party has reference docs generated from or validated against the code (OpenAPI for HTTP).
- **DOC-05** Code that is surprising on purpose carries a "why" comment: workaround with link or version, business rule with source, ordering dependency, rule deviation with its ID.
- **DOC-06** List every environment variable and configuration key in one place with purpose, required or not, and a safe example value.
- **DOC-07** No real secrets, tokens, passwords, credentialed hostnames or real personal data in docs, comments or example files.
- **DOC-09** Never create documentation files nobody asked for and no rule requires (summaries, change reports, file-listing folder READMEs).

## 1. Purpose

Documentation exists to carry what the code cannot say: why it is the way it is, how to run it, and what it promises to others. This file tells an agent which of those to write, where to put them, and when to write nothing. It prevents two opposite failures: a project nobody can start or reason about, and a project buried in stale prose that contradicts the code.

## 2. Core Principles

- **Document why, not what.** The code already says what it does, and says it accurately. The reason for a choice, the alternative that was rejected, the constraint that forced it: these exist nowhere else.
- **Documentation that is wrong is worse than none.** A reader trusts it and loses hours. So write less, keep it next to what it describes, and update it in the same change.
- **Prefer documentation that cannot drift.** Clear names, types, tests that read as examples, schemas, and docs generated from code stay true without anyone remembering to edit them.
- **Write for the newcomer.** Assume the reader is competent and has no context on this project. Short sentences, concrete commands, no in-jokes or unexplained abbreviations.
- **One fact, one place.** A fact copied into the README, the wiki and a comment will be updated in one of them.

## 3. Mandatory Rules

**MUST**

- **DOC-01** Every repository MUST have a root README that lets a new developer get the project running and tested without asking anyone: what the project is, prerequisites with versions, how to install, configure, run, test, and where further documentation is. A project that cannot be started from its README costs every new person and every agent the same lost time.
- **DOC-02** A change that makes existing documentation false MUST update that documentation in the same change: README steps, environment variable lists, API docs, ADR status, comments next to the changed code. Later never comes, and a wrong instruction is trusted until it fails.
- **DOC-03** A significant architectural decision MUST be recorded as an ADR using the [ADR template](../../templates/architecture-decision-record.md) before or with the change that implements it. "Significant" is defined in section 6. Without the record, the next person reverses the decision without knowing what it was protecting.
- **DOC-04** Every HTTP API or message contract consumed by another team, another deployable or a third party MUST have reference documentation that is generated from, or validated against, the implementation (for HTTP: an OpenAPI document; see [request-response-contracts](../06-api-and-integration/request-response-contracts.md)). Hand-written API docs drift from the code within weeks and consumers build against the wrong contract.
- **DOC-05** Code that is surprising on purpose MUST carry a comment saying why: a workaround for a library or provider bug (with a link or version), a non-obvious business rule (with its source), an ordering or timing dependency, a deliberate deviation from these rules (with the rule ID). Otherwise the next reader "fixes" it.
- **DOC-06** Every environment variable and configuration key the application reads MUST be listed in one place with its purpose, whether it is required, and a safe example value, normally an example environment file or the typed configuration definition. An undocumented required setting is a failed deployment.

**MUST NOT**

- **DOC-07** Documentation, comments and example files MUST NOT contain real secrets, tokens, passwords, production hostnames with credentials, or real personal data, because repositories and wikis are copied and indexed far beyond the people entitled to those values. Use obviously fake values.
- **DOC-08** An accepted ADR MUST NOT be rewritten to describe a new decision. Write a new ADR and mark the old one `Superseded by NNNN`, because the history of why the thinking changed is the value of the record.
- **DOC-09** An agent MUST NOT create documentation files that were not asked for and are not required by a rule here (summary files, change reports, per-folder READMEs that list the files in the folder), because unrequested documents are never maintained and bury the ones that matter.

**SHOULD**

- A public function, type or module that other modules or teams call SHOULD have a doc comment when its name and signature do not already tell the caller what they need: units, valid ranges, what `null` means, which errors it raises, side effects.
- A module with real business rules SHOULD have a short README or header comment naming its responsibility, its public entry points and what must not depend on it, in medium and larger projects.
- Operational knowledge (how to deploy, roll back, rotate a key, replay a dead-lettered message) SHOULD be a runbook in the repository, written when the procedure is first carried out.
- User-visible or consumer-visible changes SHOULD be recorded in a changelog when the project publishes releases or has external API consumers.
- Diagrams SHOULD be kept as text (Mermaid or similar) in the repository so they are versioned and diffable.
- Examples in documentation SHOULD be runnable or taken from tests.

**SHOULD NOT**

- Comments SHOULD NOT restate the code, narrate obvious steps, or record who changed what and when.
- Doc comments SHOULD NOT be added to every private function, getter and trivially named method to satisfy a tool.
- Documentation SHOULD NOT duplicate what the framework's or library's official documentation says. Link to it.
- The README SHOULD NOT grow into the full manual. Past a few screens, move sections to `docs/` and link.

**MAY**

- A small project MAY keep all its documentation in the single root README.
- A project MAY keep lightweight decision notes in the README or the project profile for choices that do not reach ADR level.

## 4. Responsibilities

| Kind | Answers | Lives in | Updated when |
| --- | --- | --- | --- |
| **Root README** | What is this, how do I run and test it, where is everything else | `README.md` | Setup, commands or structure change |
| **Project profile** | Which rules, stack and deviations apply here | `.ai/project/profile.md` (from the [template](../../templates/project-profile.md)) | A lasting decision or deviation is made |
| **ADR** | Why was this significant decision made, what else was considered | `.ai/project/decisions/NNNN-short-title.md`. If the project already keeps ADRs elsewhere (for example `docs/adr/`), keep that location and record it in the profile | Once, when decided; status changes later |
| **API reference** | What does each endpoint or message accept and return | OpenAPI / schema document, generated or validated | With every contract change |
| **Module README / header** | What is this module responsible for, what is its public surface | Next to the module | Responsibility or public surface changes |
| **Doc comment** | What does a caller of this function need to know | On the declaration | Signature or behaviour changes |
| **Inline comment** | Why is this line the way it is | Next to the line | The reason stops being true |
| **Runbook** | How do I carry out this operational task | `docs/runbooks/` | The procedure changes |
| **Changelog** | What changed for consumers in each release | `CHANGELOG.md` | Each release |
| **Tests** | How is this meant to be used, what are the edge cases | Test files | With the code |

What documentation is not for: explaining code that should be rewritten to be clear, tracking tasks (use the issue tracker; see [technical-debt](./technical-debt.md) for debt markers), and storing secrets.

## 5. Implementation Guidelines

**README contents, in this order.**

1. Name and one paragraph on what the project does and for whom.
2. Prerequisites with versions (runtime, database, tools).
3. Setup: clone, install, copy the example environment file, start dependencies, migrate, seed.
4. How to run it locally, and the URL or command to check it works.
5. How to run tests, linting and type checks. These are the commands the agent itself uses to verify work.
6. Project structure in a few lines, with a link to the architecture notes or ADRs.
7. Configuration: where variables are listed.
8. Deployment in brief, with a link to the runbook.
9. Where to ask and how to contribute, if relevant.

Every command is in a code block and can be copied as is. Test the steps on a clean checkout when you change them.

**ADRs.** Number them sequentially, one decision per file, short. File naming and the statuses (`Proposed`, `Accepted`, `Rejected`, `Superseded by NNNN`, `Deprecated`) are defined in the [ADR template](../../templates/architecture-decision-record.md); an ADR written by an agent stays `Proposed` until a human accepts it. State the context and the options honestly, including the downsides of the chosen one. The decision trees that lead to these choices are in [architectural-decisions](../01-architecture/architectural-decisions.md); the agent's steps are in [architectural-decision-workflow](../12-agent-workflow/architectural-decision-workflow.md).

**API documentation.** For each operation: purpose in one sentence, parameters with types and constraints, request and response examples, every error status with its `code` values (see [error-handling](../07-quality-and-maintainability/error-handling.md)), authentication, idempotency and pagination behaviour. Mark deprecated operations with the removal date (see [api-versioning](../06-api-and-integration/api-versioning.md)).

**Comments policy.**

| Write the comment | Do not write it |
| --- | --- |
| Why a non-obvious approach was chosen | What the next line does |
| A business rule's source ("VAT rule for digital goods, see ADR-0007") | A restatement of the function name |
| A workaround, with a link and the condition for removing it | Section dividers inside a long function |
| A warning ("order matters: reservation must precede capture") | Commented-out code |
| Units, ranges and formats not expressed by the type | Author, date, change history |
| The rule ID when deviating from these standards | Apologies and jokes |

Before writing a "what" comment, try renaming or extracting so the code says it. Marker comments follow [technical-debt](./technical-debt.md), DEBT-01.

**Doc comments.** Use the language's standard format so tools pick them up. Describe the contract, not the implementation. Do not repeat types the signature already shows.

## 6. Decision Criteria

```text
Does this decision need an ADR?
├─ Is it hard or expensive to reverse (architecture style, monolith vs services,
│  persistence strategy, messaging/broker, CQRS, module boundaries, auth approach,
│  a major framework or database)?                                   → ADR.
├─ Does it deviate lastingly from a MUST in these standards?          → note in the project profile;
│                                                                       ADR if it is also architectural.
├─ Will a competent newcomer ask "why on earth is it like this?"      → ADR, or a comment if it is local.
└─ Is it a local, easily changed choice (a helper, a library for
   one feature, a naming choice, a refactor)?                         → no ADR. Commit message is enough.
```

```text
Does this code need a comment?
├─ Can a better name or a small extraction make it clear?  → do that instead.
├─ Is the "why" non-obvious, or is it surprising on purpose? → comment (DOC-05).
└─ Otherwise → no comment.
```

Size guidance: a **small** project needs a README, an example environment file and, when it has consumers, generated API docs. ADRs start when the first significant decision is made, not before. **Medium and large** projects add ADRs, module notes and runbooks as those things come into existence. Never write documentation for a structure that does not exist yet.

## 7. Recommended Examples

```ts
// Correct: comments that carry what the code cannot.

// The payment provider reports amounts in minor units for most currencies but in
// major units for zero-decimal ones (JPY, KRW). See provider docs, "Currency handling".
const providerAmount = isZeroDecimalCurrency(total.currency) ? total.amountMajor : total.amountMinor;

// Reservation must happen before capture: if capture succeeds and stock is gone,
// we have charged for goods we cannot ship (ADR-0012).
await inventory.reserve(order.lines);
await paymentGateway.capture(order.paymentId, order.total);
```

```ts
// Correct: a doc comment that states the contract the signature cannot show.
/**
 * Calculates the refundable amount for a returned order line.
 *
 * Shipping fees are refunded only when every line of the order is returned.
 * Returns zero, never a negative amount, when the line was already refunded.
 *
 * @throws DomainError `order.return_window_closed` when `now` is more than 30 days after delivery.
 */
function calculateRefund(order: Order, lineId: OrderLineId, now: Date): Money { /* … */ }
```

````markdown
<!-- Correct: the part of a README that gets someone running.
     The commands are an illustration from a Node.js project; use your project's own. -->
## Run locally

Requires Node.js 22 and Docker.

```bash
cp .env.example .env        # defaults work for local development
docker compose up -d db     # starts PostgreSQL on port 5432
npm install
npm run db:migrate
npm run dev                 # http://localhost:3000/health should return {"status":"ok"}
```

## Test

```bash
npm test            # unit and integration tests
npm run lint
npm run typecheck
```
````

```markdown
<!-- Correct: the heart of an ADR. Full structure is in the template. -->
# 0012. Reserve stock before capturing payment

- **Status:** Accepted
- **Date:** 2026-02-11

Context: Capturing first led to 14 orders in January that were paid but could not be shipped.
Decision: PlaceOrder reserves stock, then captures payment, and releases the reservation if capture fails.
Alternatives: capture first and refund on stock failure (rejected: refunds take days and cost fees).
Consequences: stock is briefly held for payments that fail; reservations need an expiry job.
```

## 8. Anti-Patterns

```ts
// Incorrect: comments that restate, narrate and record history.
/**
 * Gets the order.
 * @param id the id
 * @returns the order
 */
function getOrder(id: string): Order { /* … */ }

// loop through lines
for (const line of order.lines) {
  // add line total to total
  total = total.add(line.total); // changed by Ana 12/03, was subtotal
}
```

None of it tells the reader anything the code does not; all of it must be maintained.

```ts
// Incorrect: a comment used to excuse unclear code.
// check if customer can order (active, not blocked, verified email, credit ok)
if (c.s === 1 && !c.b && c.ev && c.cl > t) { /* … */ }
```

Rename and extract: `if (customer.canPlaceOrder(total))`.

Other anti-patterns:

- **The README that lies.** Setup steps from two years ago; a required variable nobody listed (DOC-02, DOC-06).
- **Hand-maintained API docs.** A wiki page of endpoints that matches the code from last spring (DOC-04).
- **ADR for everything.** A record for choosing a date library or renaming a folder. The real decisions get lost among them.
- **ADR after the fact, edited to fit.** Rewriting an accepted record so the history looks tidy (DOC-08).
- **Agent leftovers.** `SUMMARY.md`, `CHANGES.md`, `IMPLEMENTATION_NOTES.md` created at the end of a task (DOC-09). Put the summary in the pull request description.
- **Folder READMEs that list files.** The file tree already does that.
- **Real values in examples.** A working API key in `.env.example` (DOC-07).
- **Duplicated facts.** The same port number in the README, the wiki and three comments.

## 9. Exceptions

- **Prototypes and spikes** that will be thrown away need only a README line saying so and how to run them.
- **Published libraries and SDKs** go further than this file: every public symbol is documented, because the reader cannot see the callers or ask the team.
- **Regulated projects** may require additional documents (data flow records, validation documents). Those requirements come from the project profile and take priority.
- **Existing conventions.** If a project keeps ADRs or runbooks in another location or tool, follow it; record the location in the project profile (and the README, for humans).

When deviating from a MUST, name the rule ID and the reason in the change description.

## 10. Verification Checklist

- [ ] The README commands for install, run and test still work after this change; any changed step was updated.
- [ ] Every environment variable or configuration key added or renamed is in the documented list with an example value.
- [ ] No secret, token or real personal data appears in docs, comments or example files.
- [ ] If the change made a significant architectural decision (section 6), an ADR exists and is linked from the change description.
- [ ] No accepted ADR was edited to change its decision; superseded ones point to their replacement.
- [ ] If an API or message contract changed, the schema document was regenerated or updated and matches the implementation.
- [ ] Each surprising piece of new code has a "why" comment; no new comment restates code or records history.
- [ ] Doc comments exist on new public functions whose contract is not obvious from the signature.
- [ ] Comments and docs next to changed code are still true.
- [ ] No unrequested documentation files were created.
