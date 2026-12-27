# Naming Conventions

> Scope: universal naming of files, folders, classes, interfaces, functions, methods, variables, constants, types, enums, DTOs, entities, database tables and columns, API endpoints, events, exceptions and tests. Framework-specific names (React components, hooks, Angular services, Vue components, Laravel classes) are in the technology files listed in section 5.9.
> Rule ID prefix: `NAME`
> Related: [clean-code](../00-foundation/clean-code.md), [folder-conventions](./folder-conventions.md), [file-organization](./file-organization.md), [coding-standards](../07-quality-and-maintainability/coding-standards.md), [database-design](../05-data-and-persistence/database-design.md), [rest-conventions](../06-api-and-integration/rest-conventions.md)

## At a glance

- **NAME-01** Follow the language's casing convention (section 5.1), and the project's where it is stricter.
- **NAME-02** One domain concept has one name across code, API, database and tests. Where an external contract uses another word, translate at the boundary.
- **NAME-03** A name tells the truth: `getOrder` only reads, `orders` holds orders. Rename the function or move the side effect.
- **NAME-04** Choose names in public contracts (API paths and fields, events and payloads, tables and columns, package exports) with care before release. Never rename them in passing.
- **NAME-05, NAME-06** No names distinguished only by a number, noise word or spelling (`order2`, `orderData` vs `orderInfo`, `tmp`). No abbreviations beyond universal ones (`id`, `url`, `dto`) and the business's own (`sku`, `vat`).

## 1. Purpose

Names are the documentation that is always read. A good name lets a reader skip the body; a bad one forces them to read it, and a misleading one makes them wrong. This file gives one vocabulary for every kind of thing an agent names, so that the same concept has the same name in the controller, the use case, the table and the test. It applies to every project; casing follows the language (section 5.1), meaning follows this file.

## 2. Core Principles

- **Say what it is in the business's words.** The shop says "order", "shipment", "refund". The code says `Order`, `Shipment`, `Refund`, not `Transaction`, `Package`, `ReverseOp`. One word per concept, everywhere.
- **The name states the intent, not the implementation or the type.** `overdueInvoices`, not `invoiceList2` or `filteredArr`.
- **Length follows scope.** A loop index may be `i`. A module-level export used across the project needs a full, unambiguous name.
- **Casing belongs to the language; meaning is universal.** Follow each language's established convention so the code looks native and tools work.
- **Consistency beats preference.** A project that says `fetch` everywhere should not gain a `retrieve`. Follow what exists.

## 3. Mandatory Rules

**MUST**

- **NAME-01** Names MUST follow the casing convention of the language (section 5.1) and of the existing project where it is stricter, because linters, autoloaders, framework discovery and case-sensitive file systems depend on it, and mixed conventions make every identifier a guess.
- **NAME-02** One domain concept MUST have one name across code, API, database and tests (an `Order` is not also a `Purchase`, a `Cart` and a `SalesDoc`), because synonyms make readers assume different things exist and make search unreliable. Where an existing external contract uses another word, translate at the boundary and keep one word inside.
- **NAME-03** A name MUST tell the truth about what the thing does or holds: a function named `getOrder` only reads (it does not create, modify or delete anything), and a variable named `orders` holds orders, because callers act on the name without reading the body; a `get` that writes causes bugs that are found in production. Rename the function or move the side effect.
- **NAME-04** Names in a public contract (API paths and fields, event names and payload fields, database tables and columns, published package exports) MUST be treated as hard to change and chosen with care before release, because renaming them later is a breaking change that needs a migration or a new version. See [api-versioning](../06-api-and-integration/api-versioning.md) and [migrations](../05-data-and-persistence/migrations.md).

**MUST NOT**

- **NAME-05** Names MUST NOT be distinguished only by a number, a noise word or a spelling variant (`order2`, `orderData` next to `orderInfo`, `newOrder1`, `tmp`, `Manager2`), because the reader cannot tell what differs. Name the difference: `draftOrder` and `placedOrder`.
- **NAME-06** Identifiers MUST NOT use abbreviations that are not universally understood in the domain or in programming (`custAddrLn`, `ordProcSvc`, `qtyRem`), because they must be decoded by every reader. Allowed without question: `id`, `url`, `http`, `api`, `db`, `dto`, `min`, `max`, `config`, loop indices, and abbreviations the business itself uses (`sku`, `vat`).

**SHOULD**

- Classes, types and entities SHOULD be nouns or noun phrases (`Order`, `ShipmentTracker`). Functions and methods SHOULD be verbs or verb phrases (`placeOrder`, `calculateShippingCost`).
- Booleans SHOULD read as a yes/no statement with `is`, `has`, `can`, `should` or `was` (`isPaid`, `hasShipped`, `canBeCancelled`), and SHOULD be positive (`isActive`, not `isNotDisabled`).
- Collections SHOULD be plural (`orders`); maps SHOULD say key and value (`ordersByCustomerId`).
- Quantities SHOULD carry their unit when the type does not (`timeoutMs`, `weightGrams`, `amountMinor`).
- Use cases SHOULD be named verb + noun for one business action: `PlaceOrder`, `CancelOrder`, `CapturePayment`, `IssueInvoice`.
- Verb pairs SHOULD be used consistently: `get` (must exist, else error) vs `find` (may be absent); `create`/`delete`; `add`/`remove`; `open`/`close`; `start`/`stop`.
- A name SHOULD NOT repeat its context: inside `Order`, the field is `status`, not `orderStatus`; in `orders/`, the file is `order.repository.ts`.

**SHOULD NOT**

- Names SHOULD NOT encode the type (`strName`, `orderArray`, `IOrderInterface`, `customerObj`).
- Classes SHOULD NOT be named `Manager`, `Helper`, `Handler`, `Processor`, `Util`, `Data`, `Info` or `Wrapper` unless that is the precise role (an event `Handler` handles an event). These words say "I did not decide what this is" and invite unrelated code.
- Names SHOULD NOT carry the pattern unless it aids the reader. `OrderRepository` and `PaymentGatewayAdapter` help; `OrderFactoryStrategyImpl` does not.
- An implementation SHOULD NOT be named `Impl` or `Default`. Name it for what makes it this implementation: `SqlOrderRepository`, `StripePaymentGateway`, `InMemoryOrderRepository`.

**MAY**

- A project MAY keep a short glossary of domain terms in `.ai/project/profile.md`; when one exists, it decides.
- Short names MAY be used in small scopes: `o` in a one-line lambda over orders, `i` in a loop, `e` or `err` in a catch.

## 4. Responsibilities

| This file decides | Decided elsewhere |
| --- | --- |
| What a thing is called and which role suffix it carries | Where its file goes → [folder-conventions](./folder-conventions.md) |
| Casing per language | Formatting, line length, braces → [coding-standards](../07-quality-and-maintainability/coding-standards.md) |
| Baseline names for tables, columns, endpoints, events | Full rules → [database-design](../05-data-and-persistence/database-design.md), [rest-conventions](../06-api-and-integration/rest-conventions.md), [messaging-and-events](../06-api-and-integration/messaging-and-events.md) |
| Test naming | Test structure → [test-organization](../09-testing/test-organization.md) |
| Nothing framework-specific | Section 5.9 lists the technology files |

## 5. Implementation Guidelines

### 5.1 Casing by language

Follow the language's convention. Do not carry one language's style into another.

| Thing | TypeScript / JavaScript | PHP | C# | Python | Java |
| --- | --- | --- | --- | --- | --- |
| Class, type, enum | `PascalCase` | `PascalCase` | `PascalCase` | `PascalCase` | `PascalCase` |
| Interface | `PascalCase`, no `I` prefix | `PascalCase`; `Interface` suffix only if the project uses it | `IPascalCase` | `PascalCase` (`Protocol`/ABC), no prefix | `PascalCase`, no `I` prefix |
| Function, method | `camelCase` | `camelCase` | `PascalCase` | `snake_case` | `camelCase` |
| Variable, parameter | `camelCase` | `$camelCase` | `camelCase` | `snake_case` | `camelCase` |
| Private field | `camelCase` (or `#field`) | `$camelCase` | `_camelCase` | `_snake_case` | `camelCase` |
| Constant | `UPPER_SNAKE_CASE` | `UPPER_SNAKE_CASE` | `PascalCase` | `UPPER_SNAKE_CASE` | `UPPER_SNAKE_CASE` |
| Enum member | `PascalCase` | `PascalCase` | `PascalCase` | `UPPER_SNAKE_CASE` | `UPPER_SNAKE_CASE` |
| File | `kebab-case.ts` | `PascalCase.php` (class name, PSR-4) | `PascalCase.cs` (type name) | `snake_case.py` | `PascalCase.java` (type name) |
| Folder / package | `kebab-case` | `PascalCase` (namespace) | `PascalCase` (namespace) | `snake_case` | `lowercase` |
| Async method | no suffix | no suffix | `Async` suffix | no suffix | no suffix |

Frameworks adjust some rows (React component files are `PascalCase.tsx`; Laravel config and view files are `kebab-case` or `snake_case`). The technology file wins for its framework.

### 5.2 Role suffixes

Use a suffix when the role is not obvious from the name and the project uses suffixes for that role. Be consistent within the project.

| Role | Recommended | Avoid |
| --- | --- | --- |
| Controller | `OrdersController` | `OrderHandler`, `OrderApi`, `OrderCtrl` |
| Use case | `PlaceOrder`, `CancelOrder` (or `PlaceOrderUseCase` / `PlaceOrderHandler` if the project suffixes) | `OrderManager`, `OrderProcessor`, `DoOrder` |
| Application service | `OrderService` only when it groups a few closely related operations | `OrderHelper`, `OrderUtils`, `CommonService` |
| Repository (contract) | `OrderRepository` | `OrderDao` mixed with `OrderRepo`, `OrderDataAccess` |
| Repository (implementation) | `SqlOrderRepository`, `InMemoryOrderRepository` | `OrderRepositoryImpl`, `OrderRepository2` |
| Entity | `Order`, `OrderLine`, `Customer` | `OrderEntity`, `OrderModel`, `OrderObject` (unless needed to tell it from an ORM model of the same name) |
| Value object | `Money`, `EmailAddress`, `OrderId` | `MoneyVO`, `EmailString` |
| ORM / persistence model (when separate from the entity) | `OrderRecord` or `OrderModel`, one choice per project | `OrderTable`, `OrderDb` |
| DTO | `PlaceOrderRequest`, `OrderResponse`, `OrderSummary`, `PlaceOrderCommand` | `OrderDTO` for everything, `OrderData`, `OrderInfo`, `OrderPayload2` |
| Validator | `PlaceOrderValidator` | `OrderChecker`, `ValidateHelper` |
| Domain service | `ShippingCostCalculator`, `PricingPolicy` | `OrderDomainService`, `ShippingManager` |
| Factory | `InvoiceFactory`, or a named constructor `Order.place(...)` | `InvoiceBuilderFactoryHelper` |
| Port to an external system | `PaymentGateway`, `EmailSender`, `ShippingCarrier` | `IPaymentService`, `PaymentInterface` |
| Adapter | `StripePaymentGateway`, `SmtpEmailSender` | `PaymentGatewayImpl`, `StripeHelper` |
| Middleware | `RequestIdMiddleware`, `authenticate` | `Middleware1`, `CheckStuff` |

### 5.3 Functions, methods, variables, constants

| Kind | Recommended | Anti-pattern | Why |
| --- | --- | --- | --- |
| Function | `calculateShippingCost(order)` | `shipping(order)`, `process(order)`, `handle(o)` | No verb, or a verb that says nothing |
| Query method | `findByEmail(email)`, `getById(id)` | `email(e)`, `fetchOrderByIdOrNullIfNotFoundAsync` | Missing verb; or contract crammed into the name |
| Boolean | `isPaid`, `hasOpenShipments` | `paid` (noun? flag?), `flag`, `status2`, `notUnpaid` | Unclear or double negative |
| Collection | `overdueInvoices`, `linesByProductId` | `list`, `data`, `arr`, `invoiceList` | Type instead of content |
| Number with unit | `retryDelayMs`, `maxWeightGrams` | `delay`, `max` | Unit unknown |
| Constant | `MAX_ORDER_LINES`, `DEFAULT_CURRENCY` | `FIFTY = 50`, `CONSTANT_1`, `magic` | Names the value, not the meaning |
| Callback / handler | `onOrderPlaced`, `handlePaymentFailed` | `cb`, `fn2`, `doIt` | No event named |
| Generic type parameter | `T`, or `TItem`, `TKey` when more than one | `Type1`, `A`, `B` | |

A function name that needs `And` (`validateAndSaveAndNotify`) is describing two or more jobs; split it or name the business action (`placeOrder`).

### 5.4 Types, interfaces, enums

- Name an interface for the role it plays for its caller: `PaymentGateway`, `Clock`, `OrderRepository`. In C# use the `I` prefix because the whole ecosystem does; elsewhere do not.
- Do not name the interface after its only implementation plus a prefix (`IOrderService` for `OrderService`). If you cannot think of a second, different name for the implementation, the interface probably should not exist; see [interfaces-and-abstractions](../03-components-and-responsibilities/interfaces-and-abstractions.md).
- Enum types are singular (`OrderStatus`, not `OrderStatuses`); members are states or kinds (`Pending`, `Paid`, `Shipped`, `Cancelled`), not sentences.
- Stored and transmitted enum values are stable strings (`"pending"`, `"paid"`), not ordinals, so reordering the enum does not corrupt data.

### 5.5 Database tables and columns

Baseline; the full rules are in [database-design](../05-data-and-persistence/database-design.md). If the ORM or the existing schema has a convention, follow it and be consistent.

| Thing | Recommended | Anti-pattern |
| --- | --- | --- |
| Table | `orders`, `order_lines`, `customers` (`snake_case`, plural) | `tblOrder`, `Order_Data`, `ORDERS2`, mixed singular/plural |
| Join table | `product_categories` (both names) or a domain name (`enrolments`) | `map1`, `product_category_rel_tbl` |
| Primary key | `id` | `order_pk`, `ID_ORDER`, `orderid` in one table and `id` in another |
| Foreign key | `customer_id`, `shipping_address_id` | `customer`, `cust`, `fk1` |
| Boolean | `is_paid`, `has_backorder` | `paid_flag`, `flag1`, `paid_yn` |
| Timestamp | `created_at`, `updated_at`, `shipped_at` | `date`, `timestamp`, `created`, `dt_ship` |
| Date only | `due_on`, `birth_date` | `due` |
| Money | `total_cents` or `total_amount_minor` (integer minor units; one suffix per schema) + `currency`, or `total_amount` as exact decimal + `currency` | `total` as float, `price_usd_cents_int` |
| Index | `ix_orders_customer_id`, `ux_customers_email` | `index1`, auto-names you cannot recognise in an error message |
| Constraint | `fk_orders_customer_id`, `ck_order_lines_quantity_positive` | unnamed |

Avoid reserved words as names (`order`, `user`, `group` as singular table names are the common trap; another reason for plural tables).

### 5.6 API endpoints

Baseline; the full rules are in [rest-conventions](../06-api-and-integration/rest-conventions.md) and [api-design](../06-api-and-integration/api-design.md).

| Recommended | Anti-pattern | Why |
| --- | --- | --- |
| `GET /orders`, `GET /orders/{orderId}` | `GET /getOrders`, `GET /order/list` | The HTTP method is the verb; resources are plural nouns |
| `POST /orders` | `POST /orders/create`, `POST /createNewOrder` | |
| `GET /orders/{orderId}/lines` | `GET /orderLines?order=…` for a strict child | Nesting shows ownership; keep it to one level |
| `POST /orders/{orderId}/cancellation` or `POST /orders/{orderId}/cancel` | `GET /orders/{orderId}/cancel`, `POST /cancelOrder` | Actions that are not CRUD get a sub-resource or a verb under the resource, never a `GET` |
| `/shipping-rates` | `/shippingRates`, `/shipping_rates`, `/ShippingRates` | Paths are lowercase `kebab-case` |
| `?status=paid&sort=-createdAt&page=2` | `?Status=PAID&sortby=created_desc&p=2` | One casing and one style for query parameters |
| JSON fields in one casing for the whole API (`camelCase` or `snake_case`) | `orderId` and `customer_name` in one response | |

### 5.7 Events and exceptions

**Events** are facts that already happened: past tense, named for the business fact.

| Recommended | Anti-pattern | Why |
| --- | --- | --- |
| `OrderPlaced`, `PaymentCaptured`, `ShipmentDelivered` | `PlaceOrder` (a command), `OrderEvent`, `OrderUpdated` for everything | Present tense is a request; `Updated` hides what happened |
| `InvoiceIssued` | `SendInvoiceEmail`, `NotifyAccounting` | Name the fact, not what a listener will do with it |
| Wire name `orders.order-placed` or `order.placed`, with a version (`v1`) | `evt_17`, `ORDER_PLACED_NEW` | Stable, namespaced, versioned |

Commands (requests to do something) are imperative: `PlaceOrder`, `CapturePayment`. See [observer-and-events](../04-design-patterns/observer-and-events.md) and [messaging-and-events](../06-api-and-integration/messaging-and-events.md).

**Exceptions** name what went wrong in domain terms, with the language's suffix (`Error` in TypeScript/JavaScript and Python, `Exception` in C#, Java and PHP).

| Recommended | Anti-pattern | Why |
| --- | --- | --- |
| `OrderNotFoundError`, `InsufficientStockError`, `OrderAlreadyShippedError` | `OrderError` for every case, `MyException`, `Error1`, `BadThingHappened` | The catcher must be able to tell cases apart |
| `PaymentDeclinedError` | `StripeCardError` leaking into the application layer | Name the meaning, not the vendor |
| `ValidationError` with field details | `InvalidInputException1`, `BadRequestException` thrown from the domain | HTTP words belong at the HTTP boundary |

See [error-handling](../07-quality-and-maintainability/error-handling.md).

### 5.8 Tests

| Thing | Recommended | Anti-pattern |
| --- | --- | --- |
| Test file | Same base name as the subject, with the project's test marker: `place-order.test.ts`, `PlaceOrderTest.java`, `test_place_order.py` | `test1.ts`, `misc.test.ts`, `orderTestsNew.ts` |
| Suite | The unit or behaviour: `describe("PlaceOrder")` | `describe("tests")` |
| Test case | A sentence stating behaviour and condition: `rejects an order with no lines`, `PlaceOrder_WithUnknownCustomer_ThrowsCustomerNotFound` | `test1`, `works`, `should work correctly`, `testPlaceOrder` |
| Test data | Names that say why the value matters: `customerWithUnpaidInvoices`, `expiredCard` | `customer1`, `data`, `mock2` |
| Test doubles | By kind: `InMemoryOrderRepository` (fake), `paymentGatewayStub` | `MockRepo`, `fakeThing` |

A failing test's name should tell the reader what is broken without opening the test. See [unit-testing](../09-testing/unit-testing.md).

### 5.9 Framework-specific names

Not covered here. Read the technology file for the stack in use:

| Naming of | File |
| --- | --- |
| React components, props, hooks (`useX`), files and folders | [react/general](../13-technology-specific/frontend/react/general.md), section 5 |
| Next.js route files and special files | [nextjs/app-router](../13-technology-specific/frontend/nextjs/app-router.md) |
| Vue components and composables | [vue/general](../13-technology-specific/frontend/vue/general.md) |
| Angular components, services, selectors | [angular/general](../13-technology-specific/frontend/angular/general.md) |
| NestJS providers, modules, file suffixes | [nestjs](../13-technology-specific/backend/nodejs/nestjs.md) |
| Laravel classes (Form Requests, Actions, Jobs, Policies) | [laravel](../13-technology-specific/backend/php/laravel.md) |
| ASP.NET Core and C# | [aspnet-core](../13-technology-specific/backend/dotnet/aspnet-core.md), [csharp](../13-technology-specific/backend/dotnet/csharp.md) |
| FastAPI, Pydantic schemas | [fastapi](../13-technology-specific/backend/python/fastapi.md) |
| Spring Boot | [spring-boot](../13-technology-specific/backend/java/spring-boot.md) |

## 6. Decision Criteria

```text
Naming something new:
1. Does the project already name this kind of thing?        → copy the pattern. Stop.
2. Does the business have a word for it?                    → use that word.
3. Is there a framework convention?                         → apply it (technology file).
4. Apply the language's casing (5.1) and a role suffix if the project uses one (5.2).
5. Read the call site aloud: `orders.findByCustomer(customerId)`.
   If it does not read as a sentence, or needs a comment, rename.
```

```text
Renaming something existing:
├─ Private or internal, all uses in this codebase → rename when the name is wrong and you are in the file anyway.
└─ Part of a public contract (API, event, column, package export) → do not rename in passing (NAME-04);
   propose a versioned or migrated change.
```

## 7. Recommended Examples

```ts
// Correct
const MAX_ORDER_LINES = 100;

export class OrderNotCancellableError extends Error {
  constructor(readonly orderId: string, readonly status: OrderStatus) {
    super(`Order ${orderId} cannot be cancelled in status ${status}`);
  }
}

export class CancelOrder {
  constructor(private readonly orders: OrderRepository, private readonly clock: Clock) {}

  async execute(orderId: string): Promise<void> {
    const order = await this.orders.getById(orderId);      // get: must exist
    if (!order.canBeCancelled()) {
      throw new OrderNotCancellableError(order.id, order.status);
    }
    order.cancel(this.clock.now());
    await this.orders.save(order);
  }
}
```

The use case is a business action, the boolean reads as a question, the error says what happened, and `getById` versus `findBy…` tells the caller whether absence is an error.

## 8. Anti-Patterns

```ts
// Incorrect
const LIMIT = 100;                                   // limit of what?

export class OrderManager {                          // manages what, how?
  async process(id: string, flag: boolean) {         // process? flag?
    const data = await this.repo.getOrder(id);       // `data`, and `repo` hides which one
    const tmp = data.items.filter((x: any) => !x.del);
    if (flag) await this.repo.getOrder2(id, tmp);    // a "get" that writes (NAME-03), and a "2" (NAME-05)
  }
}
```

Nothing here can be understood without reading every body. Compare with section 7.

Further anti-patterns:

- **Synonym drift**: `Customer` in the API, `Client` in the service, `users` in the table, `buyer` in the event (NAME-02).
- **Hungarian and type suffixes**: `strEmail`, `ordersArray`, `customerObject`.
- **Vendor names in the core**: `StripeService` called from a use case; it should be `PaymentGateway` with a `StripePaymentGateway` adapter, if an abstraction is warranted at all.
- **Negated booleans**: `if (!isNotEligible)`.
- **`Impl` pairs**: `OrderService` / `OrderServiceImpl`, which signals an interface with one implementation.
- **Language transplant**: `get_order_by_id` in TypeScript, `GetOrderById` in Python.

## 9. Exceptions

- **Existing project convention** differs from this file and is consistent: follow the project (rule priority in [instructions](../../instructions.md)), and record it in `.ai/project/profile.md`.
- **External contracts** (a partner API with `cust_no`, a legacy column `ORD_STAT`): keep their name at the boundary, map to the project's name inside.
- **Framework conventions** override the tables here for their own artefacts.
- **Mathematical or algorithmic code** may use the notation of its source (`x`, `y`, `dx`) with a reference to it.
- **Generated code** keeps the generator's names.

When deviating, name the NAME rule and the reason.

## 10. Verification Checklist

- [ ] New names follow the language's casing and the project's existing patterns for the same kind of thing.
- [ ] Each domain concept I touched has one name across code, API, database and tests.
- [ ] No function named `get`, `find`, `is`, `has` or `calculate` changes state.
- [ ] No new name is distinguished by a number or noise word, and no unexplained abbreviations were added.
- [ ] No new class is named `Manager`, `Helper`, `Util`, `Processor` or `Impl`.
- [ ] Booleans read as positive yes/no statements; quantities carry units where the type does not.
- [ ] Events are past-tense facts; exceptions name the failure in domain terms.
- [ ] New tables, columns and endpoints match the project's existing schema and API conventions.
- [ ] Test names state the behaviour and the condition.
- [ ] I did not rename anything in a public contract as a side effect.
- [ ] For framework artefacts, I used the technology file's naming.
