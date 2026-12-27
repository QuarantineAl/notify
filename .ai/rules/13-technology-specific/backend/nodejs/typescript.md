# Node.js: TypeScript Conventions

> Scope: how to configure and write TypeScript in a Node.js backend: compiler strictness, `any` and `unknown`, runtime validation at boundaries, unions, `type` versus `interface`, and module syntax; runtime behaviour is in general.md and browser-side TypeScript is in the frontend file.
> Rule ID prefix: `NODETS`
> Related: [general](./general.md), [express](./express.md), [nestjs](./nestjs.md), [frontend javascript-and-typescript](../../frontend/javascript-and-typescript/general.md), [dto-and-data-transfer](../../../03-components-and-responsibilities/dto-and-data-transfer.md), [validation](../../../07-quality-and-maintainability/validation.md)

## At a glance

- **NODETS-01** Set `strict: true` explicitly in every project and never turn off any of its member flags.
- **NODETS-02, NODETS-03** Type external data (HTTP input, env, queue messages, webhooks, files, API responses, `JSON.parse`, raw SQL rows) as `unknown` until a schema validates it. Derive the type from the schema (`z.infer`) or tie it with `satisfies`.
- **NODETS-04** Make every `switch` or `if` chain over a discriminated union exhaustive with a `never` check in the default branch.
- **NODETS-05** Use `import type` / `export type` for type-only imports and exports; enable `verbatimModuleSyntax`.
- **NODETS-06** Narrow a caught value before use (`err instanceof PaymentDeclinedError`).
- **NODETS-07, NODETS-08** No explicit `any` in application source. No `as T` or `!` to type unvalidated external data or silence a null check.
- **NODETS-09** Never `@ts-ignore` or `@ts-nocheck`. If unavoidable, use `@ts-expect-error` with the reason.
- **NODETS-10, NODETS-11** When Node's type stripping runs the code, no syntax needing transformation (`enum`, runtime `namespace`, parameter properties, `import x = require()`); set `erasableSyntaxOnly`, and still run `tsc --noEmit` in CI.

## 1. Purpose

TypeScript checks only what it can see at compile time. This file makes sure the types in a backend describe what is really there at runtime: that strictness is on, that data crossing a boundary is validated before it is given a type, and that the type system is used to make invalid states unrepresentable instead of being switched off with `any` and casts.

Version baseline, checked December 2026: **TypeScript 7.0** is the current stable release ([announcement](https://devblogs.microsoft.com/typescript/announcing-typescript-7.0/), July 2026). It is the native compiler; TypeScript 6.0 was the last JavaScript-based release. Check the installed version first (`npx tsc --version`, `package.json`) and read the project's `tsconfig.json` before changing anything. Where a point depends on the version, the version is stated.

## 2. Core Principles

- **A type is a claim; only validation makes it true.** `as Order` on an HTTP body proves nothing. Parse, then type.
- **`unknown` is the honest type for data you have not checked.** It forces a check before use. `any` switches the checker off and spreads to everything it touches.
- **Model the states, not the fields.** A union of exact shapes (`pending | paid | shipped`) lets the compiler reject an order that is "shipped" with no tracking number. One interface with eight optional fields does not.
- **Infer where the source is close, annotate at the edges.** Local variables infer. Exported functions and module boundaries state their types so a change inside cannot silently alter the contract.
- **Types are erased.** Nothing in this file adds a runtime class, layer or wrapper. If a rule here would lead you to one, the rule is being misapplied.

## 3. Mandatory Rules

Words carry their RFC 2119 meaning. Every MUST and MUST NOT has an ID and a reason.

**MUST**

- **NODETS-01** `strict` MUST be enabled, and none of its member flags (`strictNullChecks`, `noImplicitAny`, `useUnknownInCatchVariables`, `strictPropertyInitialization` and the rest) may be turned off individually, because without them `null` and `undefined` are assignable to everything and the checker misses the most common class of runtime error. TypeScript 6.0 and later enable `strict` by default; 5.x and earlier do not. Set it explicitly in every project so the setting does not depend on the installed compiler, and never set it to `false`. Same rule as `FETS-01` in the frontend file.
- **NODETS-02** Data that enters the process from outside (HTTP bodies, query strings, route parameters, headers, queue messages, webhook payloads, environment variables, files, third-party API responses, `JSON.parse` results, rows from a raw SQL query) MUST be typed `unknown` until it has been validated at runtime by a schema, because the compiler cannot check it and a wrong assumption becomes a crash or a security bug far from the entry point. Layers of validation are owned by [validation](../../../07-quality-and-maintainability/validation.md); the security side by [input-validation](../../../08-security/input-validation.md). Applies universal `VALID-01`.
- **NODETS-03** The static type of validated data MUST be derived from the schema (`z.infer<typeof schema>` or the library's equivalent), or the schema MUST be checked against the hand-written type (`satisfies z.ZodType<PlaceOrderInput>`), because a schema and a separately written interface drift apart and the drift is silent.
- **NODETS-04** A `switch` or `if` chain over a discriminated union MUST be exhaustive, proven by a `never` check in the default branch, because when someone adds a variant (`'refunded'`) the compiler then lists every place that must handle it instead of the case falling through at runtime.
- **NODETS-05** Type-only imports and exports MUST use `import type` / `export type` (enable `verbatimModuleSyntax`), because under ESM and under Node's type stripping an import of a type without the keyword is kept as a runtime import and fails or creates a circular load.
- **NODETS-06** A caught value MUST be narrowed before use (`if (err instanceof PaymentDeclinedError)`), because anything can be thrown and with `strict` the catch variable is `unknown`.
- **NODETS-11** A project whose `.ts` files Node.js runs directly through type stripping MUST still run `tsc --noEmit` in CI, because Node.js strips the types without checking them and nothing else would catch a type error.

**MUST NOT**

- **NODETS-07** Code MUST NOT use explicit `any` in application source, because one `any` disables checking for every value derived from it. Use `unknown` and narrow, a generic parameter, or the precise type. Enforce with `@typescript-eslint/no-explicit-any` and the `no-unsafe-*` rules. The one tolerated `any` is at the edge of an untyped third-party library, in one file, with a comment (section 9); this is the same allowance as `FETS-09` in the frontend file.
- **NODETS-08** Code MUST NOT use a type assertion (`as T`, `<T>value`) or a non-null assertion (`!`) to give a type to unvalidated external data or to silence a null check, because the assertion compiles to nothing and the error surfaces later with no context. Assertions are acceptable for `as const`, for narrowing the compiler cannot follow but a preceding check guarantees (with a comment), and in tests.
- **NODETS-09** Code MUST NOT use `// @ts-ignore` or `// @ts-nocheck`. When suppression is unavoidable, use `// @ts-expect-error` followed by the reason, because `@ts-expect-error` fails the build once the underlying error is fixed, while `@ts-ignore` stays forever and hides new errors on that line.
- **NODETS-10** A project whose code is executed by Node's built-in type stripping MUST NOT use syntax that needs transformation (`enum`, `namespace` with runtime code, constructor parameter properties, `import x = require()`), because Node.js rejects it at runtime with `ERR_UNSUPPORTED_TYPESCRIPT_SYNTAX`. Set `erasableSyntaxOnly` so the compiler reports it first. This does not apply to projects that compile with `tsc` or a bundler, such as NestJS.

**SHOULD**

- A project SHOULD enable, in addition to `strict`: `noUncheckedIndexedAccess` (array and record lookups are `T | undefined`), `exactOptionalPropertyTypes`, `noImplicitOverride`, `noFallthroughCasesInSwitch`, and `noImplicitReturns`. Turn them on at project start; adding them to an existing codebase is its own change.
- Exported functions and public methods SHOULD declare their return type, so an internal edit cannot change the contract unnoticed and compile errors point at the function rather than at its callers.
- A closed set of string values SHOULD be a union of literals, with an `as const` array or object when the values are also needed at runtime, rather than an `enum`. It is erasable, it needs no import to pass a value, and it works with schema libraries.
- Use `satisfies` to check an object literal against a type while keeping its narrow inferred type (`const routes = { … } satisfies Record<string, RouteConfig>`).
- Function parameters and data passed between layers SHOULD be `readonly` (`readonly OrderLine[]`, `Readonly<Order>`) when the callee does not mutate them.
- Identifiers that are easy to mix up (`OrderId`, `CustomerId`, both strings) SHOULD be branded types in a medium or large codebase with many ID kinds. In a small service plain `string` is fine.
- Prefer `undefined` for "absent" inside the application; `null` appears where the database or a JSON contract uses it. Do not make a field both optional and nullable unless the three states mean different things.

**SHOULD NOT**

- Code SHOULD NOT annotate what inference already gets right (`const total: number = 0`).
- Code SHOULD NOT use the types `Function`, `object`, `{}` or `Object`; they accept nearly anything. Write the function signature, `Record<string, unknown>`, or the real shape.
- Code SHOULD NOT build deep conditional or mapped type machinery in application code. If a type needs a comment to explain how it computes, write the plain types out. Library code is the exception.
- Code SHOULD NOT declare one interface with many optional fields to cover several cases; that is a discriminated union waiting to be written (see section 7).
- Code SHOULD NOT create a class only to carry data. A `type` plus functions is the idiom; classes are for things with behaviour and invariants, or where a framework (NestJS) needs them.

**MAY**

- A project MAY keep `tsc` for type-checking only (`noEmit`) and let Node.js run the `.ts` files directly (Node.js 22.18+ / 24+), when it uses only erasable syntax. See section 5.
- Code MAY model expected failures as a result union (`{ ok: true; value } | { ok: false; error }`) inside a module when callers must handle each failure kind. Unexpected failures are still exceptions, per [error-handling](../../../07-quality-and-maintainability/error-handling.md). Do not mix both styles for the same kind of failure in one codebase.

## 4. Responsibilities

| Belongs to the type layer | Does not belong here (and where it goes instead) |
| --- | --- |
| Describing shapes, states and contracts so wrong code does not compile | Checking values at runtime: schemas at the boundary (NODETS-02) |
| Input schemas and the types inferred from them, next to the route or handler that uses them | Business invariants ("an order has at least one line"): the domain code, see [entities-and-models](../../../03-components-and-responsibilities/entities-and-models.md) |
| Response types (DTOs) that name exactly what leaves the service | ORM model types leaking into responses: map them, see [dto-and-data-transfer](../../../03-components-and-responsibilities/dto-and-data-transfer.md) |
| Types generated by the ORM (Prisma client types, Drizzle `InferSelectModel`) used inside the data and service layers | Re-declaring those shapes by hand |

## 5. Implementation Guidelines

### tsconfig for a Node.js service

Baseline for a service that compiles with `tsc` (TypeScript 7.0; the options exist in 5.8 and later unless noted):

```jsonc
{
  "compilerOptions": {
    "target": "es2024",                 // what the project's Node.js version supports
    "module": "nodenext",               // follows package.json "type"; implies nodenext resolution
    "strict": true,                     // default in 7.0, still written out
    "noUncheckedIndexedAccess": true,
    "exactOptionalPropertyTypes": true,
    "noImplicitOverride": true,
    "noFallthroughCasesInSwitch": true,
    "noImplicitReturns": true,
    "verbatimModuleSyntax": true,       // NODETS-05
    "isolatedModules": true,
    "types": ["node"],                  // 6.0+: @types packages are no longer included automatically
    "skipLibCheck": true,
    "rootDir": "src",
    "outDir": "dist",
    "sourceMap": true
  },
  "include": ["src"]
}
```

For a project that Node.js runs directly through type stripping, replace the emit options with the set the [Node.js TypeScript docs](https://nodejs.org/api/typescript.html) recommend: `"noEmit": true`, `"erasableSyntaxOnly": true`, `"rewriteRelativeImportExtensions": true`, and write imports with the `.ts` extension. Node does not read `tsconfig.json` and does not type-check, so `tsc --noEmit` still has to run in CI (NODETS-11). `paths` aliases do not work in that mode; use `package.json` `imports` (`#orders/*`) instead.

Version notes to check against the installed compiler ([tsconfig reference](https://www.typescriptlang.org/tsconfig/)):

- TypeScript 7.0 removed `moduleResolution` `node`/`node10` and `classic`, `baseUrl`, `target: es5`, and the `amd`/`umd`/`systemjs` module formats. Do not add them; when you meet them in an older project, migrating is a separate change.
- TypeScript 7.0 ships without a programmatic API. Tools that need one, including `typescript-eslint`, run against the 6.0 API through the `@typescript/typescript6` compatibility package until 7.1. Follow the project's existing lint setup and verify against the installed versions.
- `module: nodenext` requires file extensions on relative imports in ESM projects (`./order.service.js`, which resolves to the `.ts` source).

### Runtime validation at boundaries

Use the schema library the project already has. For a new project, [Zod](https://zod.dev) is the common default; [Valibot](https://valibot.dev) and [ArkType](https://arktype.io) are alternatives that also implement [Standard Schema](https://standardschema.dev), which frameworks (NestJS 12, tRPC, Hono) accept directly. NestJS projects that use `class-validator` DTOs satisfy NODETS-02 through `ValidationPipe`; see [nestjs](./nestjs.md).

Where to validate:

| Boundary | Validate with |
| --- | --- |
| HTTP request body, query, params | A schema per route, run by middleware or a pipe before the handler |
| Environment variables | One schema in the config module, at start-up ([general](./general.md), NODE-09) |
| Third-party API response | A schema containing only the fields you use; unknown extra fields are ignored |
| Queue message, webhook | A schema in the consumer, before any business code |
| Database rows from the ORM | Nothing: the ORM's generated types are the contract. Validate only raw SQL results and JSON columns. |

Validate once, at the edge. Code inside the boundary receives typed values and does not re-check their shape; it checks business rules.

### `type` or `interface`

Both describe object shapes and are interchangeable for most uses. To keep a codebase consistent:

- Use `type` by default: it is the only one that can express unions, intersections, tuples, mapped and inferred types, so one keyword covers everything.
- Use `interface` when a class implements it as a contract (`interface PaymentGateway`), when you need declaration merging (augmenting `Express.Request`, a library's module types), or when the project's existing code uses interfaces for object shapes. Follow the existing convention over this preference.
- Do not prefix with `I` (`IOrderService`). Name the contract for what it is (`PaymentGateway`) and the implementation for how (`StripePaymentGateway`).

When to introduce an interface as an abstraction at all is decided in [interfaces-and-abstractions](../../../03-components-and-responsibilities/interfaces-and-abstractions.md), not here.

## 6. Decision Criteria

```text
You have a value and need to give it a type.
├─ Did it come from outside the process (request, env, file, API, queue, JSON.parse)?
│  └─ yes → unknown → parse with a schema → use the inferred type. Never `as`.
├─ Did it come from the ORM or another typed module?
│  └─ yes → use that type; derive variants with Pick / Omit, do not redeclare.
└─ Are you creating it? → let inference work; annotate exported signatures.

The compiler rejects something you believe is correct.
├─ Can a runtime check prove it (in, typeof, instanceof, a type guard)? → write the check.
├─ Is the type too wide (string instead of 'paid' | 'pending')?         → fix the type at its source.
├─ Is a library's type wrong?  → augment its declaration, or @ts-expect-error with the reason.
└─ never → reach for `any`.

A shape has fields that only exist in some states?
├─ no  → one object type.
└─ yes → discriminated union on a literal field (status, kind, type), exhaustive switch.
```

## 7. Recommended Examples

Schema as the source of the type, `unknown` at the boundary (NODETS-02, NODETS-03):

```ts
// Correct: orders/place-order.schema.ts
import { z } from 'zod';

export const placeOrderSchema = z.object({
  customerId: z.uuid(),
  lines: z
    .array(z.object({ productId: z.uuid(), quantity: z.number().int().min(1).max(100) }))
    .min(1),
  shippingAddressId: z.uuid(),
  couponCode: z.string().trim().max(32).optional(),
});

export type PlaceOrderInput = z.infer<typeof placeOrderSchema>;
```

```ts
// Correct: a consumer of an external API
export async function getPaymentStatus(paymentId: string): Promise<PaymentStatus> {
  const res = await fetch(`${config.paymentsApiUrl}/payments/${paymentId}`, {
    signal: AbortSignal.timeout(3_000),
  });
  const body: unknown = await res.json();
  return paymentStatusSchema.parse(body).status;
}
```

`z.uuid()` is the Zod 4 form; on Zod 3 it is `z.string().uuid()`. Check the installed major.

Discriminated union with an exhaustive check (NODETS-04):

```ts
// Correct
export type Order =
  | { status: 'pending'; id: string; lines: readonly OrderLine[] }
  | { status: 'paid'; id: string; lines: readonly OrderLine[]; paymentId: string; paidAt: Date }
  | { status: 'shipped'; id: string; lines: readonly OrderLine[]; paymentId: string; paidAt: Date; trackingNumber: string }
  | { status: 'cancelled'; id: string; lines: readonly OrderLine[]; cancelledAt: Date; reason: string };

export function describeOrder(order: Order): string {
  switch (order.status) {
    case 'pending':
      return 'Awaiting payment';
    case 'paid':
      return `Paid on ${order.paidAt.toISOString()}`;
    case 'shipped':
      return `Shipped, tracking ${order.trackingNumber}`; // only exists on this variant
    case 'cancelled':
      return `Cancelled: ${order.reason}`;
    default: {
      const unhandled: never = order;                      // compile error when a variant is added
      throw new Error(`Unhandled order status: ${JSON.stringify(unhandled)}`);
    }
  }
}
```

Literal union instead of an enum, with runtime values, and narrowing a caught error (NODETS-06):

```ts
// Correct
export const PAYMENT_METHODS = ['card', 'bank_transfer', 'cash_on_delivery'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export function isPaymentMethod(value: string): value is PaymentMethod {
  return (PAYMENT_METHODS as readonly string[]).includes(value);
}

try {
  await paymentGateway.charge(order.id, order.total);
} catch (err) {
  if (err instanceof PaymentDeclinedError) {
    return { ok: false, reason: err.declineCode };
  }
  throw err; // unknown failure: let the central handler deal with it
}
```

## 8. Anti-Patterns

```ts
// Incorrect: a cast pretends the body is valid (NODETS-02, NODETS-08)
app.post('/orders', async (req, res) => {
  const input = req.body as PlaceOrderInput;       // could be anything, including undefined in Express 5
  const order = await placeOrder(input);
  res.status(201).json(order);
});
```

The cast compiles and then `input.lines.map` throws on a request with no body, or a string `quantity` reaches the price calculation. Parse with `placeOrderSchema` first.

```ts
// Incorrect: any spreads, the assertion hides a missing row (NODETS-07, NODETS-08)
async function loadOrder(id: string): Promise<any> {
  return (await db.order.findUnique({ where: { id } }))!;
}
const total = (await loadOrder(id)).totl; // typo compiles; undefined at runtime
```

Return `Promise<Order | null>` and make the caller handle `null`, or throw `OrderNotFoundError` inside.

```ts
// Incorrect: optional-field soup instead of a union
interface Order {
  id: string;
  status: string;            // any string
  paymentId?: string;
  paidAt?: Date;
  trackingNumber?: string;   // is a "pending" order with a tracking number valid? The type says yes.
}
```

```ts
// Incorrect: suppression with no reason and no expiry (NODETS-09)
// @ts-ignore
order.total = req.body.total;
```

Also refuse: `catch (e: any)`; `Object.keys(x).forEach((k) => (x as any)[k])` to dodge index typing; `enum` used as a bag of unrelated constants; a `types.ts` file at the root that every module imports (put types next to the code that owns them, per [file-organization](../../../02-code-organization/file-organization.md)); a hand-written interface duplicating a Prisma model.

## 9. Exceptions

- **Third-party library with missing or wrong types.** Write a small declaration file (`src/types/vendor-name.d.ts`) or wrap the library in one typed function. A single `any` inside that wrapper is acceptable with a comment naming NODETS-07.
- **Tests** may use `as` and partial objects to build fixtures (`{ id: 'o1' } as Order`), though a factory function is better once a shape is used in several tests.
- **Generated code** (ORM client, OpenAPI client, GraphQL types) is excluded from lint rules; do not edit it by hand.
- **Migrating a JavaScript codebase.** During migration `strict` may be reached in steps with `allowJs`, but each converted file is fully strict and the remaining gap is recorded in `.ai/project/profile.md` with the rule ID (NODETS-01).
- **NestJS** uses classes, decorators and constructor parameter properties by design; NODETS-10 and the "no data classes" guidance do not apply to its DTOs and providers.

## 10. Verification Checklist

- [ ] `npx tsc --noEmit` passes with `strict` on and no strict member flag disabled.
- [ ] Searching the diff for `any`, `as ` (other than `as const`), `!.`, `!;`, `@ts-ignore`, `@ts-nocheck` finds nothing that lacks a stated reason.
- [ ] Every new entry point for external data (route, consumer, webhook, API client, env var) parses with a schema before the data is used.
- [ ] Input types are inferred from their schema or tied to it with `satisfies`; no parallel hand-written copy.
- [ ] Every `switch` over a union has a `never` default.
- [ ] Type-only imports use `import type`; relative imports carry the extension the module mode needs.
- [ ] No response returns an ORM model type directly where the API contract is narrower.
- [ ] If Node.js runs the `.ts` files directly: `erasableSyntaxOnly` is set and CI still runs `tsc --noEmit`.
