# Specification Pattern

> Scope: representing a business rule about an object as a named, reusable, combinable predicate that can check an object in memory and, where needed, select matching rows (Specification). Request filters for list endpoints are in pagination-filtering-sorting.
> Rule ID prefix: `SPEC`
> Related: [repositories](../03-components-and-responsibilities/repositories.md), [pattern-selection](./pattern-selection.md), [pagination-filtering-sorting](../05-data-and-persistence/pagination-filtering-sorting.md), [data-access](../05-data-and-persistence/data-access.md), [domain-driven-design](../01-architecture/domain-driven-design.md)

## At a glance

- **SPEC-01** Name a specification after the business concept it tests (`RefundableOrder`), not the columns it checks.
- **SPEC-02** A specification is a pure predicate: no I/O, no state changes, depends only on its inputs and constructor parameters (current time passed in).
- **SPEC-03** When it has both an in-memory check and a query translation, define both in the same unit and test the same cases through both.
- **SPEC-04** Never expose ORM, query-builder or SQL types to a persistence-free domain or application layer. Translate in the repository implementation.
- **SPEC-05, SPEC-06** Never build specifications from client-supplied field names, operators or values. No specification framework for rules each used in one place.
- **Default:** start with an entity method or a named predicate function plus a named repository method; use specification objects only when the same rule must also select rows and paired methods drift.

## 1. Purpose

**Problem it solves.** A business rule that classifies objects, such as "an order is eligible for a refund when it is paid, not yet refunded, and was delivered less than 30 days ago", is needed in several places: to validate a refund request, to show or hide a button, and to select all such orders for a report. Written three times (an `if`, a UI flag and a `WHERE` clause), the copies drift: someone changes 30 days to 14 in one place and the report now disagrees with the refund screen.

A specification gives the rule one name and one definition. It can answer "does this object satisfy the rule?" and, in its fuller form, "which stored objects satisfy it?". Specifications can be combined with and / or / not.

**Simplest alternative.** A named predicate function, or a method on the entity:

```ts
order.isRefundable(now)            // rule about one order, on the entity
```

plus a named repository or query method when rows must be selected (`findRefundable(now)`). This covers the large majority of cases. The Specification pattern is one of the least often needed patterns in this folder; most projects never need the class form.

## 2. Core Principles

- **A specification is a named business rule, not a query helper.** Its name comes from the business (`RefundableOrder`, `OverdueInvoice`). A "specification" called `OrderByStatusAndDateSpec` is a query in disguise.
- **Its value is one definition used in more than one way.** If the rule is used in one place, a function or method there is the definition, and nothing is gained by extracting it.
- **Functions compose too.** `and`, `or` and `not` over predicate functions take three lines. Classes are only needed when the specification must also translate itself into a query.
- **In-memory and in-database must mean the same thing.** A specification that checks one condition in code and another in SQL is worse than two honest separate implementations, because it claims they agree.
- **Combination is for the business, not for arbitrary filters.** User-driven filtering of a list is a filter object with an allow-list, not a tree of specifications.

## 3. Mandatory Rules

**MUST**

- **SPEC-01** A specification MUST be named after the business concept it tests (`RefundableOrder`), because its purpose is to give a rule one findable name; a name describing columns (`StatusPaidAndDeliveredAfter`) just restates the implementation.
- **SPEC-02** A specification MUST be a pure predicate: no I/O, no state changes, no dependence on anything but its inputs and constructor parameters (including the current time, which is passed in), because it is evaluated repeatedly, in any order, in memory and in queries, and must give the same answer each time.
- **SPEC-03** When a specification has both an in-memory check and a query translation, both MUST be defined in the same unit and covered by a test that runs the same cases through both, because the two forms silently diverging is the exact bug the pattern exists to prevent.

**MUST NOT**

- **SPEC-04** A specification MUST NOT expose ORM, query-builder or SQL types to the domain or application layer in a project that keeps those layers persistence-free, because the specification is then a way of smuggling persistence into the domain. Keep the rule in the domain and its translation in the repository implementation.
- **SPEC-05** Specifications MUST NOT be built directly from request parameters (field names, operators and values supplied by a client), because that lets the caller compose arbitrary queries against the schema. Request filtering follows the allow-list rules in [pagination-filtering-sorting](../05-data-and-persistence/pagination-filtering-sorting.md).
- **SPEC-06** You MUST NOT introduce a specification framework (base classes, `and`/`or`/`not` combinators, query translation) for rules that are each used in one place, because it replaces readable conditionals with an indirection that has no reuse to pay for it.

**SHOULD**

- You SHOULD start with a method on the entity (`order.isRefundable(now)`) when the rule concerns one object and its own data.
- You SHOULD use a standalone predicate function when the rule needs data from outside the entity, or is combined with others.
- You SHOULD move to specification objects only when the same rule must also drive selection in the database and duplicating it as a query method has already caused, or will clearly cause, drift.
- Parameters such as thresholds and dates SHOULD be constructor arguments (`new OverdueInvoice(today, graceDays)`), so the rule is explicit and testable.

**SHOULD NOT**

- You SHOULD NOT use specifications to replace every finder method on a repository. Named methods are clearer for fixed questions.
- You SHOULD NOT combine more than a few specifications in one expression; name the combination as its own specification.

**MAY**

- A repository MAY accept a specification (`orders.findSatisfying(spec, limit)`) when the project uses them, with the translation to a query kept inside the repository implementation.

## 4. Responsibilities

| A specification does | It does not (and where that goes) |
| --- | --- |
| State one classification rule about an object | Change the object (entity methods) |
| Answer true/false for an object in memory | Load data to decide (the caller supplies what is needed) |
| Optionally describe itself so a repository can select matching rows | Execute queries (repository) |
| Combine with others by and / or / not | Represent paging, sorting or user-chosen filters (filter object) |

## 5. Implementation Guidelines

Three levels. Stop at the first that solves the problem.

**Level 1: method or function.**

```ts
class Order {
  isRefundable(now: Date): boolean {
    return this.status === 'delivered'
      && !this.refundedAt
      && daysBetween(this.deliveredAt!, now) <= 30;
  }
}
```

If rows must also be selected, add `findRefundable(now, limit)` to the repository and put a comment on both pointing at each other, plus one test that checks they agree on a sample. For one or two rules this is cheaper than the pattern.

**Level 2: composable predicates.** When rules are combined in different ways in memory only:

```ts
type Spec<T> = (candidate: T) => boolean;
const and = <T>(...specs: Spec<T>[]): Spec<T> => (c) => specs.every((s) => s(c));
const not = <T>(spec: Spec<T>): Spec<T> => (c) => !spec(c);
```

**Level 3: specification objects with query translation.** When the same rule must check objects and select rows, and there are enough such rules that paired methods are drifting. Each specification offers `isSatisfiedBy(candidate)` and a neutral description of its criteria that the repository implementation turns into a query. See section 7.

Location: with the domain of the feature (`src/orders/domain/specifications/refundable-order.ts`). The translation to SQL or ORM criteria lives in infrastructure next to the repository.

## 6. Decision Criteria

```text
Is the rule used in more than one place?
├─ no  → inline condition or a private function. Stop.
└─ yes → Is it only ever evaluated on objects in memory?
         ├─ yes → entity method or named predicate function. Stop.        (Level 1)
         │        Combined in varying ways? → predicate combinators.       (Level 2)
         └─ no  (also needed to select rows)
              → Are there only one or two such rules?
                ├─ yes → entity method + named repository method + agreement test. Stop.
                └─ no  → specification objects with query translation.     (Level 3)
```

**Use it when** the same classification rule drives validation, UI state and selection; rules are combined in several ways by business policy (`RefundableOrder` and not `FlaggedForFraud`); or the project has a rich domain model with repositories and several such rules.

**Do not use it when** the rule is used once; a named query method answers the question; the "rules" are user-selected list filters; the project uses the ORM directly and the ORM's own composable queries or scopes already give named, reusable conditions (use those); or the project is small. The pattern's machinery is heavier than a handful of duplicated conditions.

## 7. Recommended Examples

```ts
// Correct (Level 3): one definition, two uses, translation kept out of the domain.
export interface Specification<T, Criteria> {
  isSatisfiedBy(candidate: T): boolean;
  toCriteria(): Criteria;
}

// A neutral, closed description of what an order query may ask for.
export type OrderCriteria = {
  status?: OrderStatus;
  refunded?: boolean;
  deliveredOnOrAfter?: Date;
};

export class RefundableOrder implements Specification<Order, OrderCriteria> {
  private static readonly WINDOW_DAYS = 30;

  constructor(private readonly now: Date) {}

  isSatisfiedBy(order: Order): boolean {
    return order.status === 'delivered'
      && order.refundedAt === null
      && order.deliveredAt !== null
      && order.deliveredAt >= this.windowStart();
  }

  toCriteria(): OrderCriteria {
    return { status: 'delivered', refunded: false, deliveredOnOrAfter: this.windowStart() };
  }

  private windowStart(): Date {
    return addDays(this.now, -RefundableOrder.WINDOW_DAYS);
  }
}
```

```ts
// Use 1: validating a request.
if (!new RefundableOrder(clock.now()).isSatisfiedBy(order)) throw new OrderNotRefundableError(order.id);

// Use 2: selecting rows. The repository implementation turns OrderCriteria into SQL.
const refundable = await orders.findSatisfying(new RefundableOrder(clock.now()), 100);
```

`OrderCriteria` is a closed set of fields the repository knows how to translate, so no persistence type reaches the domain (SPEC-04), and both forms derive from `windowStart()` so they cannot disagree on the window. A test builds orders on each side of every boundary, saves them, and asserts `isSatisfiedBy` and `findSatisfying` select the same ones (SPEC-03).

## 8. Anti-Patterns

**The pattern where it was not needed.**

```ts
// Incorrect: a framework for one-off conditions.
class OrderStatusSpecification extends CompositeSpecification<Order> {
  constructor(private readonly status: OrderStatus) { super(); }
  isSatisfiedBy(order: Order) { return order.status === this.status; }
}
class OrderCustomerSpecification extends CompositeSpecification<Order> { /* … */ }
class OrderCreatedAfterSpecification extends CompositeSpecification<Order> { /* … */ }

const spec = new OrderStatusSpecification('paid')
  .and(new OrderCustomerSpecification(customerId))
  .and(new OrderCreatedAfterSpecification(since));
const orders = await repo.find(spec);
```

None of these names a business rule; they name columns. The combination is used once. `orders.findPaidByCustomerSince(customerId, since)` says the same thing in one line and one query. Breaks SPEC-01 and SPEC-06.

**Specification built from the request.**

```ts
// Incorrect
const spec = req.query.filters.map((f) => new FieldSpecification(f.field, f.op, f.value));
```

The client chooses fields and operators. Breaks SPEC-05.

**Other forms:**

- `isSatisfiedBy` that loads the customer from the database to decide (SPEC-02).
- `toQuery()` returning an ORM query builder from a domain class (SPEC-04).
- An in-memory check that uses `<= 30 days` and a query that uses `< 30 days` (SPEC-03).
- Loading every order and filtering with `isSatisfiedBy` in memory because no query translation exists. If rows must be selected, select them in the database.
- A generic repository whose only method is `find(spec)`, making specifications the only way to ask for anything.

## 9. Exceptions

- **ORM-native composition.** Where the project uses the ORM directly and the ORM offers named, reusable query fragments (scopes, composable expressions, query objects), using those for selection plus an entity method for the in-memory check is acceptable. SPEC-03's agreement test still applies.
- **Rule engines and configurable policies.** When business users configure rules as data (promotions, pricing tiers), that is a rules feature with its own design and validation, not this pattern.

Name the rule ID and the reason when deviating; record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] The rule is used in at least two places, or it is not a specification.
- [ ] An entity method or predicate function was considered first.
- [ ] Each specification is named for a business concept.
- [ ] `isSatisfiedBy` is pure; the current time and thresholds are passed in.
- [ ] If there is a query form, one test proves both forms agree on boundary cases.
- [ ] No ORM or SQL type appears in a domain-layer specification.
- [ ] No specification is built from client-supplied field names or operators.
- [ ] Matching rows are selected in the database, not by loading everything and filtering.
