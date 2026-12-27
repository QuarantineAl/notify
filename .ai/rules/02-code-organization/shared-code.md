# Shared Code

> Scope: what may go in a project's shared/common area, the bar code has to clear to get there, how the area is organised, and how to keep it from becoming a dumping ground. Whether to abstract duplicated code at all is decided in dry-kiss-yagni and architectural-decisions.
> Rule ID prefix: `SHARED`
> Related: [project-structure](./project-structure.md), [modular-monolith](../01-architecture/modular-monolith.md), [folder-conventions](./folder-conventions.md), [dry-kiss-yagni](../00-foundation/dry-kiss-yagni.md), [architectural-decisions](../01-architecture/architectural-decisions.md), [dependency-management](../01-architecture/dependency-management.md)

## At a glance

- **SHARED-01** Move code to shared only with three real callers in different features. Until then keep it in the first feature or duplicate it. "Shared by nature" items (base errors, `Page<T>`, `Money`, `Clock`, logger) are exempt.
- **SHARED-02, SHARED-06** Every shared file sits under a topic folder or name (`shared/money/`). Never create a `utils`, `helpers`, `common`, `misc`, `tools` or `lib` file or folder of mixed functions.
- **SHARED-03** Shared code has its own tests, and a change to it is verified against all callers.
- **SHARED-04** Same as DEP-09: shared code never imports from a feature or module: only the standard library, approved packages and other shared code.
- **SHARED-05** Business rules owned by one area never go in shared (`calculateOrderTotal` belongs to orders).
- **SHARED-07** Shared code holds no mutable global state (module-level cache, "current user", singleton registry). Pass state in explicitly.

## 1. Purpose

Every codebase grows a folder called `shared`, `common`, `core`, `lib` or `utils`. Left alone it becomes the place where code goes when nobody decided where it belongs, and because everything depends on it, it becomes the part nobody dares to change. This file sets the entry bar for shared code and the shape of the shared area. It applies to every project that has more than one feature.

## 2. Core Principles

- **Shared code is a dependency of everything.** A change there can break every feature, so it must be the most stable, most boring code in the project.
- **Duplication is cheaper than the wrong abstraction.** Two similar blocks can be merged later in ten minutes. A shared function bent to serve five callers with five flags takes days to untangle. See [dry-kiss-yagni](../00-foundation/dry-kiss-yagni.md).
- **Looking alike is not the same as being the same.** Two features that both compute "a total" do not share a rule unless they must change together. Share knowledge, not coincidence.
- **Code with an owner is not shared.** If a business area owns the concept, the code lives in that area and others use it through that area's public API.
- **Dependencies point into shared, never out.** Shared code that imports a feature has pulled that feature into every other feature.

## 3. Mandatory Rules

**MUST**

- **SHARED-01** Code MUST have at least three real, existing callers in different features before it is moved to the shared area (the rule of three), because with one or two callers you do not yet know which parts are common and which are coincidence, and an abstraction built on a guess is shaped wrong. Until then: keep it in the first feature and import it from there, or duplicate it when it is small.
- **SHARED-02** Every file in the shared area MUST live under a folder or name that states its topic (`shared/money/`, `shared/pagination/`, `shared/dates/format-date.ts`), because a topic name gives a yes/no answer to "does this belong here?", and `utils` answers yes to everything.
- **SHARED-03** Shared code MUST be covered by its own tests, because it has many callers and none of their tests is responsible for it. A change to shared code is verified against all callers, not only the one that prompted it.

**MUST NOT**

- **SHARED-04** Same rule as DEP-09 in [dependency-management](../01-architecture/dependency-management.md): shared code MUST NOT import from any feature or module; it depends only on the standard library, approved third-party packages and other shared code.
- **SHARED-05** Business rules that belong to one business area MUST NOT be placed in the shared area, because the owning area can then no longer change its own rule without auditing every other feature. `calculateOrderTotal` belongs to orders even if invoicing also calls it; invoicing calls orders.
- **SHARED-06** A file or folder named only `utils`, `helpers`, `common`, `misc`, `tools` or `lib` MUST NOT be created to hold mixed, unrelated functions, because such a file has no criterion for what is excluded, grows without limit and becomes an import in every file of the project. (A top-level area called `shared/` or `common/` is fine as a *container*; the files inside it need topics, per SHARED-02.)
- **SHARED-07** Shared code MUST NOT hold mutable global state (a module-level cache, a "current user" variable, a singleton registry), because every feature and every test then shares hidden state and behaves differently depending on execution order. Pass state in explicitly; see [dependency-injection](../03-components-and-responsibilities/dependency-injection.md).

**SHOULD**

- Before writing a shared helper, check whether the language's standard library or a dependency the project already has provides it.
- A shared function SHOULD be small, pure where possible, and free of feature vocabulary: `formatMoney(amount, currency)` yes, `formatOrderTotalForInvoiceEmail(order)` no.
- When a shared function gains a boolean flag or an `options` field for the sake of one caller, it SHOULD be split back: that caller gets its own version. A parameter per caller is the sign that the callers did not share a concept.
- The shared area SHOULD stay small. As a guide, past roughly 10% of the application code it deserves a review for things that have an owner.
- Removing a shared item whose callers dropped below two SHOULD be done when noticed: move it back into its remaining caller.

**SHOULD NOT**

- Code SHOULD NOT be made shared because it "might be reused". Reuse that has not happened is a prediction, and most such predictions are wrong ([YAGNI](../00-foundation/dry-kiss-yagni.md)).
- The shared area SHOULD NOT hold base classes meant to be inherited by every service, repository or controller (`BaseService`, `BaseRepository<T>`, `AbstractController`). They couple every feature to one hierarchy and collect unrelated behaviour. Prefer composition and small functions.
- Shared code SHOULD NOT wrap a library only to rename its functions. Wrap when you need to swap it, restrict it, or add behaviour every caller needs; see [adapter-pattern](../04-design-patterns/adapter-pattern.md).

**MAY**

- Cross-cutting building blocks that are shared by nature MAY be placed in shared from their first use, without waiting for three callers, when the whole application is designed to use them: the base error type, the `Result` type if the project uses one, the pagination request/response shape, the logger interface, ID and `Money` value objects. List them in section 4; anything else goes through SHARED-01.
- A design system (shared UI components) MAY live in the shared area of a frontend from the start.

## 4. Responsibilities

| Belongs in shared | Does not belong (and where it goes instead) |
| --- | --- |
| Domain-neutral value objects used across areas: `Money`, `EmailAddress`, `DateRange`, typed IDs | A concept one area owns (`OrderStatus`, `ShippingRate`) → that area's module |
| Cross-cutting contracts: base error classes, `Page<T>`, `Clock`, `Logger` interface | Feature errors (`OrderAlreadyShippedError`) → the feature |
| Small pure helpers with three or more callers: date formatting, string slugging, array chunking | A helper with one caller → next to the caller |
| Framework glue used by every feature: validation pipe setup, a typed HTTP client wrapper | A client for one external system used by one feature (Stripe) → that feature's infrastructure |
| Design-system UI components: `Button`, `Modal`, `DataTable` | Feature components (`OrderSummaryCard`) → the feature |
| Test support shared by many test suites (in a test-only shared folder) | Production code |

Allowed dependencies: shared → standard library, vetted third-party packages, other shared code. Never shared → feature.

## 5. Implementation Guidelines

### 5.1 Layout

```text
src/shared/
├── money/
│   ├── money.ts               # value object
│   └── money.test.ts
├── pagination/
│   ├── page.ts                # Page<T>, PageRequest
│   └── page.test.ts
├── errors/
│   └── app-error.ts           # base error types
├── time/
│   ├── clock.ts               # Clock interface + SystemClock
│   └── format-date.ts
└── ui/                        # frontend only: design system
```

Topic folders, no file called `utils.ts` or `index.ts` that re-exports the lot. Callers import `shared/money/money`, so the import says what they depend on.

### 5.2 The path of a piece of code

1. **First use.** Write it in the feature that needs it, as a private helper.
2. **Second use, another feature.** Ask: is it the same *rule* (must change together) or the same *shape* (happens to look alike)? Same shape: duplicate. Same rule owned by one area: the other feature calls the owner. Same neutral helper: import from the first feature or duplicate if it is a few lines.
3. **Third use.** Now the common part is visible. Extract exactly that part to a topic folder in shared, with tests, and switch all three callers in the same change.

### 5.3 Shared kernel in a modular project

In a modular monolith, the shared area is the *shared kernel*: types that several modules agree on. Keep it minimal, because every module is coupled through it. Changing it needs the agreement of every module that uses it. See [modular-monolith](../01-architecture/modular-monolith.md) and [domain-driven-design](../01-architecture/domain-driven-design.md).

### 5.4 Shared across repositories or services

Sharing code between separately deployed services through a library couples their release cycles. Share only stable, versioned contracts (API clients, event schemas) and generic technical libraries. Never share domain models between services; see [microservices](../01-architecture/microservices.md).

## 6. Decision Criteria

```text
Should this code go in shared?
├─ Does a business area own the concept (orders, payments, catalog …)?
│  └─ yes → it lives in that area; others call that area. Stop.
├─ Is it on the "shared by nature" list (base errors, Page<T>, Money, Clock, logger, design system)?
│  └─ yes → shared, in a topic folder. Stop.
├─ Does it have three real callers in different features today?
│  └─ no  → keep it local, or duplicate it. Stop.
├─ Must all callers change together when it changes?
│  └─ no  → the similarity is coincidence; keep the copies. Stop.
├─ Does the standard library or an existing dependency already do it?
│  └─ yes → use that. Stop.
└─ otherwise → extract to shared/<topic>/, with tests, no feature imports.
```

The full "should I create a shared utility?" and "should I abstract duplicated code?" trees are in [architectural-decisions](../01-architecture/architectural-decisions.md).

## 7. Recommended Examples

```ts
// Correct: shared/money/money.ts — neutral, small, used by orders, payments and invoices
export class Money {
  private constructor(
    readonly amountMinor: number, // integer minor units, e.g. cents
    readonly currency: string,
  ) {}

  static of(amountMinor: number, currency: string): Money {
    if (!Number.isInteger(amountMinor)) throw new Error("Money amount must be an integer of minor units");
    return new Money(amountMinor, currency);
  }

  add(other: Money): Money {
    if (other.currency !== this.currency) throw new Error("Cannot add different currencies");
    return new Money(this.amountMinor + other.amountMinor, this.currency);
  }

  multiply(quantity: number): Money {
    return new Money(Math.round(this.amountMinor * quantity), this.currency);
  }
}
```

It has no feature vocabulary, imports nothing from features, and every caller needs the same behaviour.

```ts
// Correct: two totals that look alike stay separate
// orders/order.ts
total(): Money {
  return this.lines.reduce((sum, l) => sum.add(l.unitPrice.multiply(l.quantity)), Money.of(0, this.currency));
}

// invoices/invoice.ts
total(): Money {
  return this.lines.reduce((sum, l) => sum.add(l.netAmount).add(l.taxAmount), Money.of(0, this.currency));
}
```

Both sum lines, but an invoice total follows tax law and an order total follows pricing. They change for different reasons, so merging them into `shared/calculateTotal` would be wrong even if they were identical today.

## 8. Anti-Patterns

```ts
// Incorrect: shared/utils.ts (SHARED-05, SHARED-06)
export function formatDate(d: Date): string { /* … */ }
export function calculateOrderTotal(order: Order): number { /* … */ }   // orders' rule
export function isVipCustomer(c: Customer): boolean { /* … */ }         // customers' rule
export function retry<T>(fn: () => Promise<T>): Promise<T> { /* … */ }
export function sendSlackAlert(text: string) { /* … */ }                // infrastructure
```

Four unrelated topics, two of them business rules with an owner, and an import of `Order` and `Customer` that makes shared depend on features (SHARED-04). Move the rules to their areas, `retry` to `shared/resilience/` if it has three callers, the alert to infrastructure.

```ts
// Incorrect: one caller's needs leaking into a shared function
export function formatAddress(
  address: Address,
  opts: { forInvoice?: boolean; uppercaseCountry?: boolean; omitNameForShippingLabel?: boolean } = {},
): string { /* 60 lines of branches */ }
```

Each flag exists for one caller. Three callers with three formats are three functions; only the truly common core (joining non-empty lines) is shared, if anything.

```ts
// Incorrect: premature sharing (SHARED-01)
// shared/order-number-generator.ts — used only by orders, "in case invoices need it"
```

One caller. It belongs in `orders/`.

```ts
// Incorrect: hidden global state (SHARED-07)
let currentTenant: string | undefined;
export const setTenant = (t: string) => { currentTenant = t; };
export const getTenant = () => currentTenant!;
```

Concurrent requests overwrite each other's tenant. Pass the tenant through the request context.

## 9. Exceptions

- **Shared by nature** items (section 3, MAY) skip the rule of three.
- **Framework conventions** that name a folder `utils` or `lib` (Next.js `lib/`, Laravel `Support/`) keep the name; the files inside still need topic names (SHARED-02).
- **Existing `utils` files** in a legacy project: do not add to them; put new helpers in topic files, and split the old file when a task touches it and allows it.
- **Very small projects** (a handful of files) may keep two or three helpers in one file named for what they have in common.

When deviating, name the SHARED rule and the reason; record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] Anything I moved to shared has three existing callers in different features, or is on the shared-by-nature list.
- [ ] I checked the standard library and existing dependencies before writing a shared helper.
- [ ] No file I added to shared imports from a feature or module.
- [ ] No business rule owned by one area was placed in shared.
- [ ] I did not create or add to a `utils` / `helpers` / `common` grab-bag file; new shared files have topic names.
- [ ] New or changed shared code has its own tests, and I ran the tests of its callers.
- [ ] I did not add a flag or option to a shared function to serve one caller.
- [ ] No module-level mutable state was added to shared code.
- [ ] Where two blocks merely looked alike, I left them separate.
