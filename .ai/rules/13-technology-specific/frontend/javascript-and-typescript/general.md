# JavaScript and TypeScript on the Frontend

> Scope: language-level rules for browser code in any framework: type safety, modules, errors, talking to the API, kinds of state, async work and dependencies. Framework specifics live in the React, Next.js, Vue and Angular files; Node.js server code lives in the backend files.
> Rule ID prefix: `FETS`
> Related: [react/general](../react/general.md), [react/state-management](../react/state-management.md), [nextjs/general](../nextjs/general.md), [vue/general](../vue/general.md), [angular/general](../angular/general.md), [backend TypeScript](../../backend/nodejs/typescript.md), [error-handling](../../../07-quality-and-maintainability/error-handling.md), [dependency-management](../../../01-architecture/dependency-management.md)

## At a glance

- **FETS-01** Compile with `strict` enabled (set `"strict": true` on TypeScript 5.x and earlier; never `false`). In a legacy non-strict project, new files are strict and the gap is recorded as debt.
- **FETS-02** Parse outside data (HTTP responses, `localStorage`, URL parameters, `postMessage`, third-party scripts) with a runtime schema or type guard at the point of entry, and take the static type from that check. No `as Order` casts.
- **FETS-03, FETS-04** All HTTP goes through the project's API layer, which turns every failure into one error type with a closed set of kinds (network, timeout, unauthorised, not found, validation, conflict, server, contract).
- **FETS-05, FETS-07** Cancel, or ignore the result of, an async operation the view no longer wants (pass an `AbortSignal` to `fetch`). Every user-visible async operation has a designed loading state and error state.
- **FETS-06, FETS-08, FETS-14** Await, return or deliberately handle every promise. A `catch` treats the value as `unknown`, narrows it, and handles, rethrows or reports it. Throw only `Error` objects.
- **FETS-09, FETS-10** No `any`, except at the edge of an untyped library in one file with a comment. No `@ts-ignore`, `!` or `as` to silence an error the compiler is right about; use `@ts-expect-error` with the reason.
- **FETS-11** Never put secrets in frontend code or in environment variables the bundler inlines.
- **FETS-12** Never import from inside another feature's folder; import only from its public entry file.
- **FETS-13** Never store the same fact in two owners (a server response copied into a client store, a filter in both the URL and component state).

## 1. Purpose

This file covers what is true of frontend code whichever UI framework renders it. It prevents the usual frontend failures: data from the network trusted without a check, `fetch` calls copied into every screen, the same value stored in three places that drift apart, responses that arrive out of order, and a bundle that grows with every convenience package. It applies to every project that ships JavaScript or TypeScript to a browser.

**Versions.** Checked in December 2026: TypeScript 7.0 (the native compiler, July 2026) is the current stable release and 6.0 was the last JavaScript-based one. Compiler options removed in 7.0 (`baseUrl`, `moduleResolution: node10`) are listed in [Node.js TypeScript](../../backend/nodejs/typescript.md), which this file agrees with on strictness, `any` and boundary validation. Read `typescript` in the project's `package.json` and its `tsconfig.json` before applying a version-dependent point. New code is TypeScript; a JavaScript-only project follows the same rules with JSDoc types and `checkJs` where it has them.

## 2. Core Principles

- **The network is untyped.** A TypeScript type on a response is a claim, not a check. The only place a claim can be turned into a fact is the boundary where the data enters, so that is where validation goes.
- **One place talks to the server.** When every screen builds its own URL, headers and error handling, a change to authentication or error format means editing every screen.
- **Each fact has one owner.** Data from the server, state in the URL, values in a form and local UI state have different lifetimes. Copying a fact from one owner into another creates two versions that will disagree.
- **Derive, do not store.** Anything that can be computed from existing state is computed when needed. Stored copies need synchronising code, and synchronising code is where the bugs are.
- **Every async operation has three outcomes and can be overtaken.** Loading, success and failure are all states the user sees, and a slow response can arrive after a newer one.
- **Every kilobyte is paid by the user.** A backend dependency costs disk space. A frontend dependency is downloaded, parsed and run on the user's device on every cold visit.

## How this differs from the universal rules

The universal rules describe a server: controllers, services, repositories, entities. A browser application has different parts. Do not create the server's layers in the frontend to "match".

| Universal concept | On the frontend |
| --- | --- |
| [Controller](../../../03-components-and-responsibilities/controllers.md) | A route or page component. It reads the URL, asks for data and composes UI. There is no controller class. |
| [Service / use case](../../../03-components-and-responsibilities/services-and-use-cases.md) | Business rules run on the server, which is the only place they can be enforced. The frontend holds presentation logic and, where it helps the user, a copy of a rule for instant feedback. Real client-side logic (a cart total preview, a multi-step checkout flow) goes in plain functions inside the feature folder. No `OrderService` class that forwards to `fetch`. |
| [Repository](../../../03-components-and-responsibilities/repositories.md) | The API module of a feature: a few typed functions such as `listOrders()` and `getOrder(id)`. It hides HTTP the way a repository hides SQL. It is not an interface with one implementation (`IFACE-04`). |
| [DTO](../../../03-components-and-responsibilities/dto-and-data-transfer.md) | The response and request types, inferred from the validation schema. Map to a separate view model only when the API shape is awkward for the UI or changes independently. |
| [Entity](../../../03-components-and-responsibilities/entities-and-models.md) | Plain immutable data. Invariants are the server's job, so frontend classes with behaviour are rarely worth it. |
| [Dependency injection](../../../03-components-and-responsibilities/dependency-injection.md) | ES module imports, function parameters, and the framework's own mechanism (React context, Vue `provide`, Angular DI). No DI container in a React or Vue app. This adapts `DI-01`: a module import replaces the constructor parameter. What a test must replace (the network, the clock) is still passed in or mocked at the boundary, not constructed deep inside a component (`DI-07`). |
| [Validation layers](../../../07-quality-and-maintainability/validation.md) | Client-side validation is for the user's convenience only. The server validates again, always (`VALID-05`). Responses are external input to the browser, so `VALID-01` applies to them: that is FETS-02. See [input-validation](../../../08-security/input-validation.md). |
| [Layered architecture](../../../01-architecture/layered-architecture.md) | Feature folders with a one-way import direction: `app → features → shared`. See section 5. |
| [Logging](../../../07-quality-and-maintainability/logging.md) | An error-reporting service receives unexpected errors. `console.log` is not a logging strategy in production code (`LOG-14`); the never-log list (`LOG-12`) applies to what is sent to the error-reporting service. |

Everything else in the universal rules applies as written: naming, small functions, [DRY, KISS and YAGNI](../../../00-foundation/dry-kiss-yagni.md), tests, security.

## What the framework already gives you

Here "framework" is the language and the browser platform; each framework file adds its own list.

Check this list before writing a helper or adding a package. Confirm support for the project's browser targets (its `browserslist` or build target) before relying on the newer entries.

| Need | Built in | So you do not need |
| --- | --- | --- |
| HTTP requests | `fetch`, `Request`, `Response`, `Headers` | An HTTP library, unless you need upload progress or interceptors you would otherwise rebuild |
| Cancellation and timeouts | `AbortController`, `AbortSignal.timeout(ms)`, `AbortSignal.any([...])` | Hand-written "is this still current" flags around every request |
| URLs and query strings | `URL`, `URLSearchParams` | A query-string package, string concatenation |
| Dates, numbers, money, plurals, lists | `Intl.DateTimeFormat`, `Intl.NumberFormat`, `Intl.RelativeTimeFormat`, `Intl.PluralRules` | A date library for formatting only |
| Deep copy | `structuredClone` | `JSON.parse(JSON.stringify(x))`, lodash `cloneDeep` |
| Non-mutating array updates, grouping | `toSorted`, `toSpliced`, `with`, `Object.groupBy`, `Array.prototype.at` | lodash for `sortBy`, `groupBy`, `last` |
| Unique IDs | `crypto.randomUUID()` | A UUID package for client-side temporary IDs |
| Modelling "one of these states" | Discriminated unions with exhaustive `switch` | State-machine libraries for simple flows, enum-plus-flags classes |
| Checking a literal against a type without widening it | `satisfies` | Type assertions |
| Lazy loading | Dynamic `import()` | A custom script loader |

## 3. Mandatory Rules

**MUST**

- **FETS-01** A TypeScript project MUST compile with `strict` enabled, because without it `null`, `undefined` and implicit `any` pass the compiler and fail in the user's browser. TypeScript 6.0 and later enable `strict` by default; on 5.x and earlier set `"strict": true`; on any version, do not set it to `false`. In a legacy project that is not strict yet, new files are strict and the gap is recorded as debt.
- **FETS-02** Data that enters from outside the program (HTTP responses, `localStorage`, URL parameters, `postMessage`, third-party scripts) MUST be parsed with a runtime schema or type guard at the point of entry, and the static type MUST come from that check. A cast such as `as Order` on `await response.json()` tells the compiler to stop looking; when the backend renames a field the app renders `undefined` or throws three screens away from the cause. Applies universal `VALID-01`.
- **FETS-03** HTTP calls MUST go through the project's API layer (section 5), because base URL, credentials, headers, error normalisation and response validation must be the same for every request, and components that call `fetch` directly each get them slightly wrong.
- **FETS-04** The API layer MUST turn every failure into one error type with a small, closed set of kinds (network, timeout, unauthorised, not found, validation, conflict, server, contract), because UI code can then decide what to show with one `switch` instead of inspecting status codes and message strings.
- **FETS-05** An async operation started by a view MUST be cancelled, or its result ignored, when the view no longer wants it (the user navigated away, typed again, or changed a filter), because a late response otherwise overwrites newer data. Pass an `AbortSignal` through to `fetch`.
- **FETS-06** Every promise MUST be awaited, returned, or have its rejection handled on purpose, because an unhandled rejection is an error nobody sees. Enable `@typescript-eslint/no-floating-promises` where the project uses typescript-eslint.
- **FETS-07** Every user-visible async operation MUST have a designed loading state and a designed error state, because a blank area or a spinner that never stops is indistinguishable from a broken app.
- **FETS-08** A `catch` block MUST treat the caught value as `unknown` and narrow it before use, and MUST either handle the error, rethrow it, or report it. JavaScript can throw anything, and an empty `catch` hides the failure from the user and from the team. Applies universal `ERR-09`.

**MUST NOT**

- **FETS-09** Code MUST NOT use `any`, explicitly or through an untyped import, because `any` switches off checking for everything the value touches. Use `unknown` and narrow. The only allowed `any` is at the edge of an untyped third-party library, in one file, with a comment saying why.
- **FETS-10** Code MUST NOT use `// @ts-ignore`, or a non-null assertion (`!`) or type assertion (`as`) to silence an error the compiler is right about, because each one is a hidden runtime failure. When suppression is truly needed use `// @ts-expect-error` with the reason, which fails the build once the problem is gone.
- **FETS-11** Secrets (API keys with write access, private tokens, signing keys) MUST NOT be placed in frontend code or in environment variables that the bundler inlines, because everything shipped to the browser is public. Keep the secret on a server and call that server. See [secrets-management](../../../08-security/secrets-management.md).
- **FETS-12** A module MUST NOT import from inside another feature's folder; it imports from that feature's public entry file only. Deep imports couple features to each other's internals, and the feature can then no longer be changed or removed on its own. See [architectural-boundaries](../../../01-architecture/architectural-boundaries.md).
- **FETS-13** The same fact MUST NOT be stored in two owners (for example a server response copied into a client store, or a filter held in both the URL and component state), because nothing keeps the copies in step and the UI will show stale data.
- **FETS-14** Code MUST NOT throw values that are not `Error` objects, because strings and plain objects carry no stack trace and break every handler that reads `error.message`.

**SHOULD**

- Types SHOULD be inferred from the validation schema (`z.infer<typeof orderSchema>`) rather than written twice.
- State with several modes SHOULD be a discriminated union (`{ status: 'loading' } | { status: 'error'; error } | { status: 'success'; data }`) rather than independent booleans, which allow impossible combinations such as `isLoading && isError`.
- Projects SHOULD enable `noUncheckedIndexedAccess`, so that `lines[0]` is typed as possibly `undefined`.
- Code SHOULD use `import type` for type-only imports (and `verbatimModuleSyntax` where the toolchain supports it), so bundlers can drop them reliably.
- Code SHOULD prefer union literals (`'pending' | 'paid' | 'shipped'`) or `as const` objects over `enum`, because enums emit runtime code and do not work with type-stripping toolchains.
- An expected outcome the caller must handle (out of stock, coupon expired) SHOULD be a returned value in a typed union, and only unexpected failures thrown.
- A new dependency SHOULD be checked for bundle cost, maintenance and licence before it is added (section 6).

**SHOULD NOT**

- Application code SHOULD NOT use `export *` or nested barrel files. One explicit `index.ts` per feature is the limit (section 5).
- Code SHOULD NOT wrap `fetch` in more layers than the project needs. A three-screen app needs one `request` function and a few API functions, not a client class, an interceptor chain and a repository interface.
- Code SHOULD NOT mix `.then()` chains and `async`/`await` in the same function.
- Code SHOULD NOT use `Promise.all` when one failure must not discard the other results; use `Promise.allSettled`.

**MAY**

- A small project MAY skip schema validation for a response whose types are generated from the backend's OpenAPI or GraphQL schema in the same build pipeline. Record this under FETS-02 in `.ai/project/profile.md`; the generated types then carry the guarantee.
- A project MAY use an HTTP library instead of `fetch` when it is already installed. Follow what exists.

## 4. Responsibilities

| Belongs in frontend JavaScript/TypeScript | Does not belong here (and where it goes instead) |
| --- | --- |
| Presenting data and collecting input | Enforcing business rules: the server ([services-and-use-cases](../../../03-components-and-responsibilities/services-and-use-cases.md)) |
| Validating input for fast feedback | Validation as a security control: the server ([input-validation](../../../08-security/input-validation.md)) |
| Hiding buttons the user may not use | Deciding what the user may do: the server ([authorization](../../../08-security/authorization.md)) |
| Parsing and typing API responses | Defining the API contract ([request-response-contracts](../../../06-api-and-integration/request-response-contracts.md)) |
| Showing a total preview from cart lines | The price the customer is charged: computed and stored by the server |
| Normalising transport errors for the UI | Error semantics and status codes ([error-handling](../../../07-quality-and-maintainability/error-handling.md)) |
| One retry policy in the API layer or query library | Retry design and idempotency rules ([resilience-and-retries](../../../10-performance-and-reliability/resilience-and-retries.md), [idempotency](../../../06-api-and-integration/idempotency.md)) |

## 5. Implementation Guidelines

### Module organisation

Organise by feature once the app has more than a handful of screens; see [folder-conventions](../../../02-code-organization/folder-conventions.md) for the general trade-off and [react/general](../react/general.md) for complete React trees.

```text
src/
├── app/                # start-up: router, providers, global styles. Imports from features and shared.
├── features/
│   ├── catalog/        # product list, product detail
│   ├── cart/
│   ├── checkout/
│   └── orders/         # order history
│       ├── api/        # orders.api.ts, orders.schemas.ts
│       ├── components/
│       ├── model/      # pure functions and types: order-status.ts
│       └── index.ts    # the only file other features may import
└── shared/
    ├── api/            # http.ts (request, ApiError)
    ├── ui/             # Button, Dialog, generic and domain-free
    └── lib/            # format-price.ts, format-date.ts
```

Import direction is one way: `app → features → shared`. `shared` never imports from a feature. A feature imports another feature only through its `index.ts`, and if two features need each other the common part moves to `shared` or one of them is in the wrong place. Enforce the direction with a lint rule (`no-restricted-imports`, `eslint-plugin-boundaries` or dependency-cruiser) because conventions without a check do not survive.

**Barrel files.** An `index.ts` that re-exports is useful once, as a feature's public surface. More than that costs: a barrel that re-exports a whole folder makes the bundler and the test runner load every module behind it to use one, it defeats tree shaking when any module has side effects, and it is the most common source of circular imports. So: one barrel per feature, explicit named exports, no `export *`, no barrel per sub-folder, and code inside a feature imports its own files by path, not through its own barrel.

### The API layer

Two levels, and no more until something forces a third:

1. `shared/api/http.ts`: one `request` function that owns base URL, credentials, headers, error normalisation and schema parsing.
2. `features/<name>/api/*.api.ts`: one small function per endpoint, each accepting an optional `AbortSignal`.

Components and hooks call level 2. Nothing else calls `fetch`. See section 7 for the code. Retries, caching and deduplication belong to the server-state library ([react/state-management](../react/state-management.md)), not to hand-written code in this layer.

### Kinds of state

Decide which kind a value is before deciding where to keep it.

| Kind | What it is | Owner | Examples |
| --- | --- | --- | --- |
| Server state | A copy of data the server owns; can be stale | A server-state cache (TanStack Query, the framework's data layer) | Products, orders, the saved cart |
| URL state | What the user would expect a shared link or the back button to restore | The router (path and query string) | Category filter, sort order, page number, selected order ID |
| Form state | Values being edited, not yet submitted | The form (DOM, or a form library) | Shipping address fields in checkout |
| Client UI state | Belongs to this session and this screen only | The component, or a small store when truly app-wide | Cart drawer open, selected tab, theme |
| Derived values | Computable from the above | Nobody: compute it | Cart subtotal, "is the form valid", filtered list |

### Async operations

- Pass the signal: every API function takes `signal?: AbortSignal` and hands it to `request`.
- An aborted request rejects with a `DOMException` named `AbortError`. That is not a failure to show; let it propagate to whoever aborted.
- For a timeout use `AbortSignal.timeout(ms)`, combined with the caller's signal through `AbortSignal.any([...])`. Timeout policy is in [resilience-and-retries](../../../10-performance-and-reliability/resilience-and-retries.md).
- Run independent requests together with `Promise.all`; do not `await` them one after another.
- Disable or debounce a submit control while its request is in flight, and make the request itself safe to repeat where money is involved ([idempotency](../../../06-api-and-integration/idempotency.md)).

### Error handling

Three groups, three treatments:

| Error | Treatment |
| --- | --- |
| Expected and local (validation failed, coupon expired, 409 conflict) | Show it next to the thing the user did, in their language. Do not report it. |
| Expected and global (offline, session expired) | One app-wide handler: a banner, or a redirect to sign-in. |
| Unexpected (contract mismatch, 500, a thrown `TypeError`) | Show a generic message with a retry, and send the error with its `cause` to the error-reporting service. |

Register `window.addEventListener('unhandledrejection', …)` and `'error'` once at start-up to report what slipped through. Never show a raw server message or stack trace to the user ([error-handling](../../../07-quality-and-maintainability/error-handling.md)).

## 6. Decision Criteria

**Adding a dependency.** The general tree is in [architectural-decisions](../../../01-architecture/architectural-decisions.md) and security checks in [dependency-security](../../../08-security/dependency-security.md). The frontend adds bundle cost:

```text
Does the platform or the framework already do this? (see the table above)
├─ yes → use it. Stop.
└─ no  → Is it under ~30 lines that you fully understand and can test?
         ├─ yes → write it in shared/lib. Stop.
         └─ no  → Check the package:
                  ├─ minified+gzipped size, and whether it tree-shakes (ESM, "sideEffects": false)
                  ├─ maintained (release in the last year, issues answered), licence acceptable
                  ├─ ships its own TypeScript types
                  └─ number of transitive dependencies
                  Acceptable? ├─ yes → add it; import only what you use; lazy-load it if only one route needs it.
                              └─ no  → look for a smaller alternative, or reduce the requirement.
```

**Validating a response.**

```text
Are the types generated from the backend schema in this build pipeline?
├─ yes → generated types are enough (record it, FETS-02 MAY).
└─ no  → parse with a schema at the API function. Infer the type from the schema.
```

**Where does this value live?** Use the table in section 5; the React decision tree is in [react/state-management](../react/state-management.md).

## 7. Recommended Examples

The API layer. Zod is used here as one example of a schema library; use the one the project has.

```ts
// Correct — shared/api/http.ts
import type { z } from 'zod';

export type ApiErrorKind =
  | 'network' | 'timeout' | 'unauthorized' | 'not-found'
  | 'validation' | 'conflict' | 'server' | 'contract';

export class ApiError extends Error {
  readonly kind: ApiErrorKind;
  readonly status?: number;
  readonly fieldErrors?: Record<string, string[]>;

  constructor(
    kind: ApiErrorKind,
    message: string,
    details: { status?: number; fieldErrors?: Record<string, string[]>; cause?: unknown } = {},
  ) {
    super(message, { cause: details.cause });
    this.name = 'ApiError';
    this.kind = kind;
    this.status = details.status;
    this.fieldErrors = details.fieldErrors;
  }
}

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL; // public by definition (FETS-11)

export async function request<T>(
  path: string,
  schema: z.ZodType<T>,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  if (init.body) headers.set('Content-Type', 'application/json');

  let response: Response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, { ...init, headers, credentials: 'include' });
  } catch (cause) {
    if (cause instanceof DOMException && cause.name === 'AbortError') throw cause; // the caller cancelled
    if (cause instanceof DOMException && cause.name === 'TimeoutError') {
      throw new ApiError('timeout', 'The server took too long to answer', { cause });
    }
    throw new ApiError('network', 'Could not reach the server', { cause });
  }

  if (!response.ok) throw await toApiError(response);

  const parsed = schema.safeParse(await response.json());
  if (!parsed.success) {
    throw new ApiError('contract', `Unexpected response shape from ${path}`, {
      status: response.status,
      cause: parsed.error,
    });
  }
  return parsed.data;
}

async function toApiError(response: Response): Promise<ApiError> {
  const body: unknown = await response.json().catch(() => null);
  const problem = problemSchema.safeParse(body); // the backend's error format, e.g. RFC 9457
  const message = problem.success ? problem.data.title : response.statusText;
  const details = {
    status: response.status,
    fieldErrors: problem.success ? problem.data.errors : undefined,
  };
  switch (response.status) {
    case 401: return new ApiError('unauthorized', message, details);
    case 404: return new ApiError('not-found', message, details);
    case 409: return new ApiError('conflict', message, details);
    case 400:
    case 422: return new ApiError('validation', message, details);
    default:  return new ApiError(response.status >= 500 ? 'server' : 'validation', message, details);
  }
}
```

```ts
// Correct — features/orders/api/orders.schemas.ts
import { z } from 'zod';

export const orderLineSchema = z.object({
  productId: z.string(),
  productName: z.string(),
  quantity: z.number().int().positive(),
  unitPriceInCents: z.number().int().nonnegative(),
});

export const orderSchema = z.object({
  id: z.string(),
  status: z.enum(['pending', 'paid', 'shipped', 'delivered', 'cancelled']),
  placedAt: z.string(), // ISO 8601; format it at the edge with Intl.DateTimeFormat
  currency: z.string().length(3),
  lines: z.array(orderLineSchema),
  totalInCents: z.number().int().nonnegative(),
});

export type Order = z.infer<typeof orderSchema>;
export type OrderLine = z.infer<typeof orderLineSchema>;
```

```ts
// Correct — features/orders/api/orders.api.ts
import { z } from 'zod';
import { request } from '@/shared/api/http';
import { orderSchema, type Order } from './orders.schemas';

export function listOrders(signal?: AbortSignal): Promise<Order[]> {
  return request('/orders', z.array(orderSchema), { signal });
}

export function getOrder(orderId: string, signal?: AbortSignal): Promise<Order> {
  return request(`/orders/${encodeURIComponent(orderId)}`, orderSchema, { signal });
}
```

The type and the runtime check cannot drift because the type is inferred from the schema. Every caller gets the same errors, and every call can be cancelled.

Latest request wins, without a framework:

```ts
// Correct — features/catalog/model/product-search.ts
let inFlight: AbortController | undefined;

export async function searchProducts(term: string): Promise<Product[] | undefined> {
  inFlight?.abort();                       // the previous search is no longer wanted
  inFlight = new AbortController();
  try {
    return await listProducts({ search: term }, inFlight.signal);
  } catch (error: unknown) {
    if (error instanceof DOMException && error.name === 'AbortError') return undefined; // overtaken
    throw error;
  }
}
```

Deriving instead of storing, and handling an error by kind:

```ts
// Correct
export function cartSubtotalInCents(lines: readonly CartLine[]): number {
  return lines.reduce((sum, line) => sum + line.unitPriceInCents * line.quantity, 0);
}

export function checkoutErrorMessage(error: unknown): string {
  if (!(error instanceof ApiError)) return 'Something went wrong. Please try again.';
  switch (error.kind) {
    case 'conflict':     return 'An item in your cart is no longer available.';
    case 'validation':   return 'Please check the highlighted fields.';
    case 'unauthorized': return 'Please sign in again to finish your order.';
    case 'network':
    case 'timeout':      return 'We could not reach the shop. Check your connection and try again.';
    default:             return 'Something went wrong. Please try again.';
  }
}
```

## 8. Anti-Patterns

```ts
// Incorrect — fetch in the view, a cast instead of a check, no cancel, no error path
async function loadOrders() {
  const res = await fetch('https://api.shop.example/orders', {
    headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
  });
  const orders = (await res.json()) as Order[];
  renderOrders(orders);
}
```

Breaks FETS-02, FETS-03, FETS-05 and FETS-07: a 500 response is parsed as if it were orders, the base URL and auth header are repeated in every screen, a slow response can render after the user has left, and a failure shows nothing. Call `listOrders(signal)` from the API layer.

```ts
// Incorrect — booleans that allow impossible states, and a stored value that can be derived
type CartState = {
  lines: CartLine[];
  subtotalInCents: number;   // must be updated on every change to lines, and one day will not be
  isLoading: boolean;
  isError: boolean;          // isLoading && isError is representable and meaningless
};
```

Remove `subtotalInCents` and call `cartSubtotalInCents(lines)`. Replace the flags with a discriminated union.

```ts
// Incorrect — swallowed error, thrown string, floating promise
try {
  await placeOrder(cart);
} catch (e) {}                                   // FETS-08: the user sees nothing, nobody is told

if (!cart.lines.length) throw 'Cart is empty';   // FETS-14: no stack, breaks error.message

trackCheckoutStarted(cart);                      // FETS-06: returns a promise nobody handles
```

```ts
// Incorrect — a barrel that pulls in everything
// features/index.ts
export * from './catalog';
export * from './cart';
export * from './checkout';
export * from './orders';
```

Importing `formatOrderStatus` now loads every feature, invites circular imports, and erases the boundary FETS-12 protects. Import from `@/features/orders`.

```ts
// Incorrect — a layer per backend habit, for an app with three screens
interface IOrderRepository { findAll(): Promise<Order[]> }
class HttpOrderRepository implements IOrderRepository { /* calls HttpClient */ }
class OrderService { constructor(private readonly repo: IOrderRepository) {} /* forwards to repo */ }
class HttpClient { /* wraps fetch, with an interceptor registry */ }
```

Four types to call one endpoint, each with a single implementation and no logic. Two functions do the same job: `request` and `listOrders`. See [interfaces-and-abstractions](../../../03-components-and-responsibilities/interfaces-and-abstractions.md).

## 9. Exceptions

- **Generated clients.** When the API client and its types are generated from an OpenAPI or GraphQL schema, the generated client is the API layer. Do not wrap it in a second one; FETS-02 is met by the generator.
- **Framework data layers.** In Next.js Server Components, data is fetched on the server and FETS-03 applies to the server-side data functions instead; see [nextjs/data-fetching](../nextjs/data-fetching.md).
- **Prototypes and throwaway scripts** may skip schemas and the API layer. They are deleted, not promoted: once the code is kept, it follows the rules.
- **Untyped third-party code** may need one `any` or assertion at the edge (FETS-09). Keep it in one adapter file ([adapter-pattern](../../../04-design-patterns/adapter-pattern.md)).
- **Legacy code** that is not strict: do not fix the whole codebase inside an unrelated task. Follow [refactoring-workflow](../../../12-agent-workflow/refactoring-workflow.md).

When deviating, name the rule ID and the reason in the change description, and record a lasting deviation in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] `tsc --noEmit` passes, and `strict` is not disabled in `tsconfig.json`.
- [ ] Searching the changed files for `: any`, `as any`, `@ts-ignore` and `!.` finds nothing new without a written reason.
- [ ] Searching for `fetch(` outside the API layer finds nothing new.
- [ ] Every new API function parses its response with a schema (or uses generated types) and accepts an `AbortSignal`.
- [ ] Every new async UI path has a loading state and an error state, and I triggered both (throttle the network; make the request fail).
- [ ] Changing the input quickly (typing in search, switching filters) never shows results for an older input.
- [ ] No `catch` block is empty; unexpected errors reach the error reporter.
- [ ] No new value is stored that could be computed from existing state, and no fact has two owners.
- [ ] New imports cross feature boundaries only through the feature's `index.ts`; the boundary lint rule passes.
- [ ] No secret appears in client code or in a bundled environment variable.
- [ ] Any new dependency was checked for size, maintenance and licence, and the reason for adding it is in the change description.
