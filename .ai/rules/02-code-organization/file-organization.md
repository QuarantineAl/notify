# File Organization

> Scope: what goes in one source file, how big a file may get, the order of things inside it, imports, barrel/index files and colocated tests. Which folder a file goes in is in folder-conventions; what the file is called is in naming-conventions.
> Rule ID prefix: `FILEORG`
> Related: [folder-conventions](./folder-conventions.md), [naming-conventions](./naming-conventions.md), [modular-monolith](../01-architecture/modular-monolith.md), [clean-code](../00-foundation/clean-code.md), [coding-standards](../07-quality-and-maintainability/coding-standards.md)

## At a glance

- **FILEORG-01** A file has one primary export or declaration (a class, use case, component, or cohesive set of functions on one topic), and the file name names it.
- **FILEORG-02, FILEORG-04** Imports follow the project's dependency direction and reach other modules only through their public API. No circular imports between files, directly or through a chain.
- **FILEORG-03, FILEORG-05** Test files follow the project's one naming or location convention (`*.test.ts`, `*_test.go`, `tests/`). Production files never import from tests, fixtures or test support.
- **FILEORG-06** Same as CLEAN-03, CLEAN-04: no commented-out code or dead exports kept "in case".
- **Default:** Keep files under about 300 lines and split by topic, not length. Use barrel files only for a module's public API; import by file path inside a module.

## 1. Purpose

A file is the unit a reader opens, a reviewer diffs and version control merges. This file sets rules for what one file contains so that a file name predicts its content, changes to unrelated things do not collide in one file, and nobody has to scroll through 2,000 lines to find a function. It applies to all languages; where a language has its own rule (Java: one public class per file) that rule wins.

## 2. Core Principles

- **One file, one main thing.** A file has one reason to be opened. Its name is that thing's name.
- **Small things that only serve the main thing stay with it.** A private helper, the props type of a component, the error a function throws: splitting these into their own files makes the reader open three tabs to understand one idea.
- **Read top-down.** The public part comes first, details after, so a reader gets the answer to "what does this file offer?" without scrolling.
- **Imports show dependencies.** The import block is the file's dependency list; keep it honest and readable.

## 3. Mandatory Rules

**MUST**

- **FILEORG-01** A file MUST have one primary export or declaration (a class, a use case function, a component, a cohesive set of related functions on one topic), and the file name MUST name it, because search-by-file-name is how readers and agents navigate, and a file named `order.ts` that also defines the payment gateway cannot be found.
- **FILEORG-02** Imports MUST respect the dependency direction of the project (a domain file does not import from infrastructure or HTTP folders; a module imports another module only through its public API), because a single stray import is how layering erodes. The rules are in [dependency-management](../01-architecture/dependency-management.md) and [architectural-boundaries](../01-architecture/architectural-boundaries.md).
- **FILEORG-03** Test files MUST be recognisable by name or location using the project's one convention (`*.test.ts`, `*_test.go`, `test_*.py`, `*Test.java`, `tests/` tree), because test runners, coverage tools and production builds select files by that pattern.

**MUST NOT**

- **FILEORG-04** A file MUST NOT contain circular imports with another file (A imports B, B imports A, directly or through a chain), because the result depends on load order: values are `undefined` at start-up in JavaScript, partially initialised in Python, and the two files can no longer be understood or tested apart. Move the shared part into a third file or invert one dependency.
- **FILEORG-05** Production source files MUST NOT import from test files, fixtures or test support folders, because test code is excluded from production builds and carries test-only dependencies.
- **FILEORG-06** Same rule as CLEAN-03 and CLEAN-04 in [clean-code](../00-foundation/clean-code.md): a file MUST NOT keep commented-out code or dead exports "in case they are needed".

**SHOULD**

- A file SHOULD stay under about 300 lines of code. Past 500, look for a second responsibility; that is usually what the length is telling you. Data tables, generated code, migrations and long test files with many small cases are exempt.
- A file SHOULD order its content: imports, then exported constants and types, then the primary export, then private helpers. In languages where definition order matters, keep the same order as far as the language allows.
- Imports SHOULD be grouped: standard library, third-party packages, other modules of this project, then the same folder; and the project's formatter or linter SHOULD enforce it so nobody does it by hand.
- Types, errors and small helpers used by only one file SHOULD live in that file. Move them out when a second file needs them.
- A unit test SHOULD sit beside its subject or in the mirrored location, with the same base name (`place-order.ts` / `place-order.test.ts`).

**SHOULD NOT**

- A file SHOULD NOT be a grab-bag named after its kind: `types.ts`, `constants.ts`, `interfaces.ts`, `enums.ts`, `helpers.ts` at project level. They grow without limit, every feature depends on them, and every change collides. Put each type next to what it describes (`order-status.ts` in `orders/`).
- Barrel files (`index.ts` that re-exports) SHOULD NOT be added to every folder. They are for a module's public API (see [modular-monolith](../01-architecture/modular-monolith.md)); inside a module, import the file directly. Extra barrels create import cycles and slow tooling.
- A file SHOULD NOT export something only so a test can reach it. Test through the public behaviour, or accept that the helper is a unit of its own and give it a file.
- Wildcard imports and exports (`import *`, `export *`) SHOULD NOT be used across module boundaries, because they hide what is depended on.

**MAY**

- A file MAY hold several small, closely related declarations when they are always used together: a discriminated union and its variants, a DTO and its nested parts, a family of two- or three-line error classes for one feature.
- A feature-level `types` or `errors` file MAY exist when the feature has many of them and they are shared across the feature's files (`orders/order-errors.ts`).

## 4. Responsibilities

| Belongs in the file | Does not belong (and where it goes instead) |
| --- | --- |
| The primary export named by the file | A second primary thing → its own file |
| Private helpers used only here | Helpers used by other files → the feature folder, or shared under [shared-code](./shared-code.md) |
| Types and errors that describe only this file's API | Types used across a feature → a feature-level file |
| Constants used only here | Configuration values → [configuration-management](../11-devops-and-delivery/configuration-management.md) |
| A short doc comment where the purpose is not obvious | Change history, author names, commented-out code → version control |

## 5. Implementation Guidelines

### 5.1 Layout of a file

```ts
// place-order.ts

// 1. Imports: platform, third-party, project, local
import { randomUUID } from "node:crypto";

import { CustomerRepository } from "../customers/customer.repository";
import { Order } from "./order";
import { OrderRepository } from "./order.repository";

// 2. Exported types that describe this file's API
export interface PlaceOrderInput {
  customerId: string;
  lines: Array<{ productId: string; quantity: number }>;
}

// 3. The primary export
export class PlaceOrder {
  constructor(
    private readonly orders: OrderRepository,
    private readonly customers: CustomerRepository,
  ) {}

  async execute(input: PlaceOrderInput): Promise<Order> {
    const customer = await this.customers.getById(input.customerId);
    const order = Order.place(randomUUID(), customer.id, input.lines.map(toLine));
    await this.orders.save(order);
    return order;
  }
}

// 4. Private helpers
function toLine(line: { productId: string; quantity: number }) {
  return { productId: line.productId, quantity: line.quantity };
}
```

### 5.2 Splitting a file that grew

Split along responsibilities, not along line count. Signs of a second responsibility: a group of functions that never touches the others; a comment banner dividing the file into sections; imports that only one half uses; changes that always touch one half only. Name each new file for what it holds; do not produce `order.service.part2.ts` or `order-helpers.ts`.

### 5.3 One type per file, by language

| Language | Convention |
| --- | --- |
| Java | One public top-level type per file, file named after it (enforced by the compiler). |
| C# | One public type per file, file named after it. Small related records or enums may share a file when the project already does this. |
| PHP | One class, interface, trait or enum per file (PSR-4 autoloading requires it). |
| TypeScript / JavaScript | One primary export per file; closely related small types may share it. |
| Python | A module may hold several related classes and functions; split when it passes the size guideline or holds two topics. |

### 5.4 Barrel files

Use a barrel for exactly one purpose: declaring what a module or package exposes. Everything else imports by file path. Never re-export a barrel from another barrel inside the same module.

## 6. Decision Criteria

```text
Does this new declaration need its own file?
├─ Is it used outside the file where it would otherwise live?
│  ├─ yes → own file, named after it.
│  └─ no  → Is it more than about 40 lines or independently testable?
│           ├─ yes → own file.
│           └─ no  → keep it in the file that uses it. Stop.
```

```text
Should I split this file?
├─ Under ~300 lines and one topic → no.
├─ Two topics, whatever the length → yes, by topic.
└─ One topic, long → look for private helpers that form a unit; extract that unit. If none, leave it.
```

## 7. Recommended Examples

```ts
// Correct: order-status.ts — a union and the functions that only make sense with it
export type OrderStatus = "pending" | "paid" | "shipped" | "cancelled";

const allowedTransitions: Record<OrderStatus, OrderStatus[]> = {
  pending: ["paid", "cancelled"],
  paid: ["shipped", "cancelled"],
  shipped: [],
  cancelled: [],
};

export function canTransition(from: OrderStatus, to: OrderStatus): boolean {
  return allowedTransitions[from].includes(to);
}
```

One topic, found by its name, small enough to read in one screen. The transition table is private because nothing else needs it.

## 8. Anti-Patterns

```ts
// Incorrect: src/types.ts — every type in the project
export interface Order { /* … */ }
export interface Customer { /* … */ }
export interface StripeWebhookPayload { /* … */ }
export type ShipmentStatus = "label_created" | "in_transit" | "delivered";
// … 900 more lines
```

Every feature imports this file, so every feature depends on every other feature's types, and every pull request edits it. Put `Order` in `orders/order.ts`, `ShipmentStatus` in `shipments/shipment-status.ts`.

```ts
// Incorrect: circular import (FILEORG-04)
// order.ts
import { Invoice } from "./invoice";
export class Order { createInvoice(): Invoice { return new Invoice(this); } }

// invoice.ts
import { Order } from "./order";
export class Invoice { constructor(readonly order: Order) {} }
```

Whichever file loads first sees the other as undefined. Decide the direction: an invoice is created from an order, so `invoice.ts` imports `Order` and `Order` knows nothing about invoices (`Invoice.forOrder(order)`).

```ts
// Incorrect: order.service.ts, 1,800 lines
export class OrderService {
  placeOrder() { /* … */ }
  cancelOrder() { /* … */ }
  exportOrdersToCsv() { /* … */ }
  sendOrderConfirmationEmail() { /* … */ }
  recalculateLoyaltyPoints() { /* … */ }
  // 40 more methods
}
```

Five unrelated reasons to change in one file. Split by operation (`place-order.ts`, `cancel-order.ts`, `export-orders.ts`); see [services-and-use-cases](../03-components-and-responsibilities/services-and-use-cases.md).

## 9. Exceptions

- **Framework file conventions** fix file names and contents (Next.js `page.tsx`, `layout.tsx`; Laravel migrations; Angular's component file sets). Follow the framework.
- **Generated files, migrations, fixtures, translation tables and schema files** are exempt from the size guideline.
- **Scripts and small tools** (a 60-line CLI script) may keep everything in one file.
- **Language idiom** wins over the one-primary-export rule where the language groups differently (a Python module of related functions, a Go package file).

When deviating, name the FILEORG rule and the reason; record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] Each new file has one primary export and its name says what that is.
- [ ] No new project-level `types`, `constants`, `helpers` or `interfaces` grab-bag file was created or grown.
- [ ] No file I touched has a circular import (run the project's cycle check or linter if it has one).
- [ ] No production file imports from tests or fixtures.
- [ ] No commented-out code or unused exports are left behind.
- [ ] Imports respect layer and module direction.
- [ ] Any file I pushed past about 300 lines still has a single topic, or I split it by topic.
- [ ] New tests follow the project's naming and placement pattern and are picked up by the test runner.
- [ ] Barrel files were added only for a module's public API.
