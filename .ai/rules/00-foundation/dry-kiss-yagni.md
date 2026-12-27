# DRY, KISS and YAGNI

> Scope: when to remove duplication and when to leave it, what "simple" means in practice, and how to avoid building for needs that do not exist (premature generalization); the step-by-step duplication decision tree lives in architectural-decisions.md and where shared code goes is in shared-code.md.
> Rule ID prefix: `DKY`
> Related: [engineering-principles](./engineering-principles.md), [complexity-management](./complexity-management.md), [solid-principles](./solid-principles.md), [shared-code](../02-code-organization/shared-code.md), [architectural-decisions](../01-architecture/architectural-decisions.md)

## At a glance

- **DKY-01, DKY-06** A business rule, calculation, constraint or constant that is one decision has a single source. Never hand-copy a schema, API contract, generated type or config value that can be generated or imported.
- **DKY-02, DKY-05** Extract duplicated code only when the copies change for the same reason. Never extract from two look-alike occurrences in different modules or bounded contexts.
- **DKY-03** When a shared abstraction needs a new flag, mode or type check for your caller, first consider inlining it or writing a separate function. Add the flag only if the variation is small and inherent.
- **DKY-04** No functionality, options, parameters, generic types, extension points or layers for requirements not in the current task or a confirmed, scheduled one.
- **Default:** Leave a second copy duplicated and extract on the third, unless it is an identical business rule. When unsure, leave it duplicated.

## 1. Purpose

These three principles are the main defence against both sloppy code and overbuilt code, and they are the three most often misread. DRY is read as "never repeat a line", KISS as "write less code", YAGNI as "never plan". This file gives the reading that works, with the trigger conditions for acting. It applies to every project; the smaller the project, the more weight KISS and YAGNI carry.

## 2. Core Principles

- **DRY is about knowledge, not text.** The original statement (Hunt and Thomas) is that every piece of knowledge has one authoritative representation. Two blocks that look the same but encode different business decisions are not duplication. Two blocks that look different but encode the same decision are.
- **Duplication is cheaper than the wrong abstraction.** (Sandi Metz.) A wrong shared abstraction grows parameters and conditionals with each new caller until nobody can change it. Duplicated code can always be merged later with full knowledge; a bad abstraction is hard to take apart.
- **Wait for the third occurrence.** (The rule of three, from Fowler's Refactoring.) One case shows nothing. Two might be coincidence. Three show what is actually common and what only looked common.
- **Simple means few concepts, not few characters.** The simple solution is the one with the fewest moving parts a reader must understand, even if it has more lines.
- **You aren't gonna need it.** A feature, parameter, extension point or layer built for a requirement nobody has asked for costs now (build, test, read, maintain) and usually turns out to be the wrong shape when the real requirement arrives.
- **YAGNI covers capabilities, not quality.** It does not excuse skipping tests, validation, error handling or readable structure. Those are needed now.

## 3. Mandatory Rules

**MUST**

- **DKY-01** A business rule, calculation, validation constraint or constant that is the same decision in more than one place MUST have a single source that the other places call or derive from, because copies of a rule drift apart and the system then gives two answers to one question. This is a correctness rule: VAT rounding implemented twice will eventually differ.
- **DKY-02** Before extracting duplicated code into a shared function, class or module, you MUST check that the copies change for the same reason. If a change to one copy would not always apply to the others, leave them separate, because merging them couples unrelated features.
- **DKY-03** When an existing shared abstraction needs a new flag, mode parameter or type check to serve your caller, you MUST first consider inlining it back into its callers or writing a separate function, because each flag multiplies the paths every other caller must be tested against. Add the flag only if the variation is small and inherent to the shared idea.

**MUST NOT**

- **DKY-04** You MUST NOT add functionality, configuration options, parameters, generic type parameters, extension points or layers for requirements that are not in the current task or a confirmed, scheduled one, because unused capability is untested, misleads readers about what the system does, and must be maintained forever.
- **DKY-05** You MUST NOT extract an abstraction from two occurrences when the two are in different modules or bounded contexts and only resemble each other, because the shared code becomes a coupling point between parts that are meant to evolve separately. See [shared-code](../02-code-organization/shared-code.md).
- **DKY-06** You MUST NOT leave a schema, public API contract, generated type or configuration value hand-copied in several places when one can be generated or imported from the other, because hand-kept copies of a contract fall out of sync without any error.

**SHOULD**

- You SHOULD tolerate a second copy of structurally similar code and extract on the third, once the common shape is visible.
- You SHOULD solve the problem with what the language, standard library and framework already provide before writing or importing something new.
- You SHOULD choose the design that is easiest to change later over the one that anticipates a specific change.
- When choosing between two working designs, you SHOULD pick the one with fewer files, types and indirections.

**SHOULD NOT**

- You SHOULD NOT extract duplication from test setup when it makes a test unreadable on its own.
- You SHOULD NOT make something configurable that has had one value since the project began.
- You SHOULD NOT write a generic solution (`BaseCrudService<T>`, a rules engine, a plugin system) to save a small amount of specific code.

**MAY**

- You MAY extract on the second occurrence when the code is an identical business rule (DKY-01), is non-trivial, and both copies are in the same module.
- You MAY build a seam for a future need when it costs almost nothing now and retrofitting would be very expensive: a version prefix in a public URL, a UTC timestamp column, a tenant ID in a schema that is known to go multi-tenant.

## 4. Responsibilities

| This file decides | Other files decide |
| --- | --- |
| Whether two pieces of code are real duplication | Where extracted shared code is placed: [shared-code](../02-code-organization/shared-code.md) |
| When extraction is premature | The decision tree with examples: [Should I abstract duplicated code?](../01-architecture/architectural-decisions.md#should-i-abstract-duplicated-code) and [Should I create a shared utility?](../01-architecture/architectural-decisions.md#should-i-create-a-shared-utility) |
| What counts as speculative work | How much structure a project of a given size needs: [complexity-management](./complexity-management.md) |
| What "simple" means | Premature optimization: [complexity-management](./complexity-management.md), [performance-principles](../10-performance-and-reliability/performance-principles.md) |

## 5. Implementation Guidelines

### Telling real duplication from coincidence

Ask: "if the business changes this rule, must every copy change, always?"

- **Yes: same knowledge.** The VAT rate for a country, the definition of "order is cancellable", the maximum upload size checked in the client, the API and the worker. One source; others import or are generated from it.
- **No: coincidence.** `Customer.name` and `Product.name` are both "required, max 100 characters" today. Marketing may allow 200-character product names tomorrow. A shared `validateName()` would then need a parameter, then a flag. Keep them separate.
- **Not sure:** leave the duplication and add nothing. You lose a few lines; you keep the ability to decide later.

Structural repetition is often not duplication at all. Ten controllers that each parse input, call a use case and map the result look alike. That is a consistent shape, not repeated knowledge, and a `BaseController.handle()` that abstracts it usually obscures each endpoint for no gain.

### The duplication ladder

1. First time: write it inline.
2. Second time: copy it, note the resemblance, do not extract (unless DKY-01 applies).
3. Third time: compare the three. Extract only what is identical in all of them. What differs stays at the call sites as arguments or stays unextracted.
4. If the extraction needs more than one or two parameters to cover the differences, the three are less alike than they look. Extract a smaller piece or nothing.

### Undoing a wrong abstraction

When a shared function has accumulated flags (`formatAddress(address, forInvoice, short, includeCountry, legacy)`): inline it into each caller, delete in each copy the branches that caller never takes, then look at what is still common. This is a normal refactoring, not a failure.

### KISS in practice

- Prefer a function to a class, a class to a hierarchy, a hierarchy to a framework.
- Prefer data (a lookup table, a config object) to code that encodes the same table in branches.
- Prefer a boring, widely understood approach to a novel one.
- Prefer synchronous, in-process, single-database until a measured need says otherwise.
- A simple solution still handles errors, validates input and has tests. Leaving those out makes it incomplete, not simple.

### YAGNI in practice

The test for any piece of code in a change: "which requirement in this task needs this?" If the answer starts with "in case", "later", or "it would be nice", remove it.

YAGNI does not mean painting yourself into a corner. Keep code easy to change (small modules, clear boundaries, tests) so that the future requirement can be added when it is real. That is cheaper than guessing its shape now.

Do not confuse YAGNI with skipping things whose absence is costly to fix later and that are known requirements of the project type: authentication on a public API, migrations for a database, idempotency for a payment call.

### Premature generalization

Signs: a type parameter with one instantiation; an interface with one implementation and no boundary; a `type` column with one value; a "strategy" with one strategy; a module named after a pattern (`engine`, `framework`, `core`) in an application with one use for it. Write the specific version. Generalize when the second real case shows which parts vary.

## 6. Decision Criteria

```text
I see similar code in two or more places.
├─ Is it the same business rule or contract (one change must hit all copies)?
│  ├─ yes → single source now (DKY-01). Same module: extract. Across modules: the owning
│  │        module exposes it; others call it.
│  └─ no / unsure ↓
├─ Is this the third occurrence?
│  ├─ no  → leave it duplicated. Stop.
│  └─ yes → Do all occurrences live in one module?
│           ├─ yes → extract what is identical in all three.
│           └─ no  → is it generic and domain-free (date formatting, retry helper)?
│                    ├─ yes → shared utility, see shared-code.md.
│                    └─ no  → leave duplicated; module independence wins.

I am about to add something the task did not ask for.
├─ Is it quality the task implies (tests, validation, error handling)? → add it.
├─ Is it nearly free now and very expensive to retrofit (URL version, UTC, tenant column
│  for a known requirement)? → add it, say why in the change description.
└─ Anything else → do not add it. Mention it as a possible follow-up if it matters.
```

## 7. Recommended Examples

One source for a rule used in several places:

```ts
// Correct
// orders/domain/order.ts
class Order {
  canBeCancelled(): boolean {
    return this.status === 'placed' || this.status === 'paid';
  }
}

// Used by the cancel use case, the API response mapper (to show a button)
// and the customer-service screen. None of them re-implements the status check.
```

Leaving coincidental duplication alone:

```ts
// Correct
// customers/customer-input.ts
const customerNameSchema = z.string().trim().min(1).max(100);

// products/product-input.ts
const productNameSchema = z.string().trim().min(1).max(100);
```

Two lines, two owners, free to diverge. No shared `nameSchema` across modules.

The specific version, with no speculative parameters:

```ts
// Correct
async function exportInvoicesAsCsv(month: YearMonth): Promise<string> {
  const invoices = await invoiceQueries.findByMonth(month);
  const rows = invoices.map((i) => [i.number, i.customerName, i.total.format(), i.issuedOn.toISOString()]);
  return toCsv(['Number', 'Customer', 'Total', 'Issued'], rows);
}
```

## 8. Anti-Patterns

```ts
// Incorrect: the wrong abstraction, grown by flags (DKY-03)
function sendNotification(
  user: Customer,
  type: 'order' | 'invoice' | 'shipment',
  entity: Order | Invoice | Shipment,
  options: { skipEmail?: boolean; includePdf?: boolean; legacyTemplate?: boolean; urgent?: boolean },
) {
  if (type === 'order' && !options.skipEmail) { /* … */ }
  else if (type === 'invoice') { if (options.includePdf) { /* … */ } }
  // 80 more lines of branching
}
```

Three notifications that once shared a subject line were merged; every new need added a flag. Each caller uses one path. Split into `sendOrderConfirmation`, `sendInvoice`, `sendShipmentUpdate` and share only the mail transport.

```ts
// Incorrect: speculative generality (DKY-04)
interface ExportStrategy<T, TOptions extends ExportOptions = ExportOptions> {
  export(items: T[], options: TOptions): Promise<ExportResult>;
}
class ExporterFactory { /* registry of strategies keyed by format */ }
class CsvInvoiceExportStrategy implements ExportStrategy<Invoice> { /* the only one */ }
```

The requirement was "export invoices as CSV". Three types and a registry serve one format. The correct version above is ten lines.

```ts
// Incorrect: same rule in three places (DKY-01)
// api/orders.controller.ts
if (order.status === 'placed' || order.status === 'paid') { showCancel = true; }
// orders/cancel-order.ts
if (order.status !== 'placed') throw new CannotCancelError();   // forgot 'paid'
// support/support.service.ts
if (['placed', 'paid', 'packed'].includes(order.status)) { /* allows cancel */ }
```

Three answers to "can this order be cancelled?". The customer sees a button that fails.

Also wrong: a `common/` package that every module imports and that changes weekly (DKY-05); an abstract `BaseRepository<T>` with `findAll/findById/save/delete` when the ORM already provides exactly that; configuration keys nobody has ever set; a hand-written TypeScript type duplicating an OpenAPI schema that could be generated (DKY-06); "simple" code with no error handling.

## 9. Exceptions

- **Tests.** Repeating setup and literal values in tests is often right: each test should be readable alone. Extract builders for noise, not for the values the test is about ([test-data-management](../09-testing/test-data-management.md)).
- **Across service or deployable boundaries.** Two services SHOULD NOT share a domain library to avoid duplicating a DTO; they share a contract (schema) and each keeps its own types ([microservices](../01-architecture/microservices.md)).
- **Generated code and migrations.** Each migration is a historical record; do not factor shared helpers out of old migrations.
- **Known, scheduled requirements.** If the next confirmed milestone needs a second payment provider, building `PaymentGateway` as an interface now is planning, not speculation. "Confirmed" means written down by the product owner or in the project profile, not likely.
- **Libraries and public APIs.** A published contract is hard to change, so slightly more forethought (versioning, extensible response shapes) is justified than in internal code.

## 10. Verification Checklist

- [ ] No business rule, calculation or limit introduced by this change also exists in another place with its own implementation (DKY-01).
- [ ] Every extraction made in this change unified occurrences that change for the same reason (DKY-02), and there were three of them or it was an identical business rule.
- [ ] No new boolean or mode parameter was added to a shared function to serve one caller without considering a separate function (DKY-03).
- [ ] Every parameter, option, generic type, interface and file in the change is used by a requirement of the current task (DKY-04).
- [ ] No new code was placed in a cross-module shared folder to remove a two-occurrence resemblance (DKY-05).
- [ ] No contract or schema was hand-copied where it could be imported or generated (DKY-06).
- [ ] The solution uses language, standard-library or framework features where they exist instead of a custom equivalent.
- [ ] Error handling, validation and tests were not dropped in the name of simplicity.
