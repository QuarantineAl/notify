# Node.js: General Backend Rules

> Scope: the Node.js runtime, JavaScript conventions, async code, error handling, dependency management, module organisation, ORM choice and test tooling for backend services; TypeScript typing, Express and NestJS each have their own file.
> Rule ID prefix: `NODE`
> Related: [typescript](./typescript.md), [express](./express.md), [nestjs](./nestjs.md), [error-handling](../../../07-quality-and-maintainability/error-handling.md), [concurrency-and-parallelism](../../../10-performance-and-reliability/concurrency-and-parallelism.md), [data-access](../../../05-data-and-persistence/data-access.md)

## At a glance

- **NODE-01, NODE-02, NODE-03** Declare the Node.js version in `engines.node` and `.nvmrc`/`.node-version`, used by image and CI. Commit one lockfile, install frozen (`npm ci`), and record one package manager in `packageManager`.
- **NODE-04** Every promise is awaited, returned or given a `.catch(...)`. Enforce with `no-floating-promises` and `no-misused-promises`.
- **NODE-05** Throw and reject only `Error` instances; when wrapping, pass the original as `cause`.
- **NODE-06, NODE-07** The entry point's `uncaughtException` and `unhandledRejection` handlers log fatal and exit non-zero. On `SIGTERM`, stop new work, finish in-flight work within a bound, close pools and connections, exit.
- **NODE-08** Every outbound network call has a timeout (`AbortSignal.timeout(ms)` for `fetch`, driver options for databases and queues).
- **NODE-09** Read and validate environment variables in one config module at start-up; the rest of the code imports typed values from it.
- **NODE-10, NODE-11** No synchronous I/O or long CPU work on request or job paths (`readFileSync`, `execSync`, huge JSON). No unbounded concurrency over caller-sized collections; batch or limit.
- **NODE-12** No empty `catch`, or one that only logs and continues as if it succeeded. Handle with a real fallback or rethrow.
- **NODE-13** Never store request-specific data in module-level variables or shared singletons. Use parameters or `AsyncLocalStorage`.
- **NODE-14, NODE-15** No deprecated or unsafe APIs (`new Buffer()`, `url.parse()`, `fs.exists()`, `util.is*`, `crypto.createCipher()`). Never mix `require` and `import` in one package's source.

## 1. Purpose

This file says how to write backend code on Node.js whatever framework sits on top. It prevents the failures that are specific to this runtime: a blocked event loop, a promise nobody awaited, a process that keeps serving after an unknown error, and a dependency tree that differs between a laptop and production.

Version baseline, checked December 2026 against the [Node.js release page](https://nodejs.org/en/about/previous-releases): **Node.js 26 is the Active LTS line**, 24 and 22 are still supported LTS lines, 20 and older are end-of-life. Before applying anything here, read the project's `package.json` (`engines`, `packageManager`, `type`), `.nvmrc` or `.node-version`, and the lockfile. The installed version wins over this file; where a point depends on the version, the version is stated.

## 2. Core Principles

- **One thread runs your JavaScript.** Every request shares it. Anything that holds the thread for tens of milliseconds delays every other request, so CPU work and synchronous I/O are a correctness concern for latency, not a micro-optimisation.
- **A promise is a value you are responsible for.** If nothing awaits or returns it, its failure is invisible until the process dies or, worse, does not.
- **Fail loudly, exit cleanly.** After an unexpected error the process state is unknown. Log, stop taking work, finish what is in flight, exit, and let the supervisor (container runtime, systemd, PM2) start a new one.
- **The platform is large now.** Node ships `fetch`, a test runner, a watcher, env-file loading and TypeScript type stripping. Reach for a package only when the built-in does not do the job.
- **Reproducible installs.** The lockfile is the dependency list. `package.json` ranges are only the input to it.

## How this differs from the universal rules

The universal rules are written in TypeScript as a neutral language and assume nothing about the runtime. On Node.js:

- **Layers are folders and modules, not assemblies or packages.** Nothing in the language stops `orders/order.service.ts` from importing `payments/internal/stripe-client.ts`. The boundaries in [architectural-boundaries](../../../01-architecture/architectural-boundaries.md) hold only if you enforce them with a lint rule (`no-restricted-imports`, `eslint-plugin-boundaries`, or `dependency-cruiser`) or with workspace packages. Add the lint rule once a project has more than a handful of feature folders.
- **A module is already a singleton and a unit of encapsulation.** What a file does not export is private. The universal rule "introduce an interface when you need substitutability" ([interfaces-and-abstractions](../../../03-components-and-responsibilities/interfaces-and-abstractions.md)) is met in plain Node.js by passing a function or object as a parameter; you do not need a class, an interface and a container to do it. `IFACE-01` and `IFACE-04` apply unchanged: a TypeScript `interface` for a single in-module implementation is still not justified.
- **Dependency injection is optional outside NestJS.** [dependency-injection](../../../03-components-and-responsibilities/dependency-injection.md) asks for explicit dependencies. In an Express or plain Node.js service that means factory functions or constructors that receive their collaborators (`DI-01`, in its function-parameter form), wired once in a composition root (`src/app.ts`, `DI-02`). `DI-06` and `DI-07` hold as written: a module that imports and constructs its own database client or payment client is the hard-wired collaborator those rules forbid. Adding a DI container library to a small service is the kind of abstraction the rule set tells you to avoid.
- **Concurrency means interleaving, not threads.** The data-race rules in [concurrency-and-parallelism](../../../10-performance-and-reliability/concurrency-and-parallelism.md) still apply across `await` points: any two `await`s in a function can be separated by another request's code touching the same module-level state.

## What the framework already gives you

Check the installed version before relying on any of these; all are present and stable in Node.js 22 and later unless a version is given. Reference: [Node.js API docs](https://nodejs.org/api/).

| Built into Node.js | Makes this unnecessary |
| --- | --- |
| Global `fetch`, `Request`, `Response`, `AbortSignal.timeout(ms)` | `node-fetch`, `axios` for plain HTTP calls. Keep a client library only if the project already uses its interceptors or retries. |
| `node --env-file=.env`, `process.loadEnvFile()` | `dotenv` in new code. |
| `node --watch` | `nodemon` for restart-on-change. |
| `node:test` and `node:assert/strict` | A test framework in a small library or script. Application projects normally still use Vitest or Jest; see section 5. |
| Type stripping: `node file.ts` runs erasable TypeScript directly (on by default from 22.18 / 23.6, stable from 24.12 / 25.2) | `ts-node`, `tsx` for scripts and simple services. It does not type-check, does not read `tsconfig.json`, and rejects enums, parameter properties and decorators, so NestJS still needs a build. See [typescript](./typescript.md). |
| `node:async_hooks` `AsyncLocalStorage` | Passing a request ID through every function signature, or a "context" library. |
| `crypto.randomUUID()`, `crypto.timingSafeEqual()`, `crypto.scrypt` | `uuid` (for v4), hand-written constant-time compare. |
| `structuredClone`, `Array.prototype.toSorted`, `Object.groupBy`, `Promise.withResolvers` | `lodash.clonedeep`, `lodash.groupby` and similar single-function packages. |
| `node:timers/promises` (`setTimeout` as a promise), `node:events` `once` | `delay`, `p-event` helpers. |
| `node:util` `parseArgs`, `styleText` | A CLI argument parser for a script with three flags. |
| `node:worker_threads` | A native addon or a child process for CPU-bound work in the same deployable. |
| ES modules with top-level `await` | An `async function main()` wrapper only to await start-up. |

## 3. Mandatory Rules

Words carry their RFC 2119 meaning. Every MUST and MUST NOT has an ID and a reason.

**MUST**

- **NODE-01** A project MUST declare the Node.js version it runs on in `package.json` `engines.node` and in a version file (`.nvmrc` or `.node-version`), and the container image and CI MUST use that same major, because behaviour and built-ins differ between majors and a mismatch shows up only in production.
- **NODE-02** The lockfile (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock` or `bun.lock`) MUST be committed, and CI and image builds MUST install with the frozen command (`npm ci`, `pnpm install --frozen-lockfile`, `yarn install --immutable`), because an install that resolves ranges again can pull a different, untested or compromised version.
- **NODE-03** A repository MUST use exactly one package manager, recorded in the `packageManager` field of `package.json`, because two lockfiles drift apart and nobody knows which one production used.
- **NODE-04** Every promise MUST be awaited, returned, or explicitly handed to a handler (`.catch(...)`), because a rejected promise that nobody observes either crashes the process (the default since Node.js 15) or, when a global handler swallows it, hides a failed write. Enforce it with `@typescript-eslint/no-floating-promises` and `no-misused-promises`.
- **NODE-05** Code MUST throw and reject only with `Error` instances (or subclasses), and when it wraps an error it MUST pass the original as `cause` (`new Error('…', { cause: err })`), because strings and plain objects have no stack trace and a dropped cause removes the only pointer to what failed. The error taxonomy itself is in [error-handling](../../../07-quality-and-maintainability/error-handling.md). Applies universal `ERR-13`.
- **NODE-06** The process entry point MUST register `uncaughtException` and `unhandledRejection` handlers that log at fatal level and then exit with a non-zero code, because after either event the application state is undefined and continuing to serve can corrupt data. Do not use these handlers to keep the process alive.
- **NODE-07** A long-running service MUST handle `SIGTERM` (and `SIGINT` in development) by stopping new work, letting in-flight requests and jobs finish within a bounded time, closing database pools and queue connections, and then exiting, because orchestrators send `SIGTERM` on every deploy and an abrupt exit drops requests and leaves transactions open. See [deployment](../../../11-devops-and-delivery/deployment.md).
- **NODE-08** Every outbound network call MUST have a timeout (`AbortSignal.timeout(ms)` for `fetch`, the driver's own option for databases and queues), because Node.js has no default request timeout for `fetch` and one hung upstream otherwise holds sockets and memory until the process is killed. Retry policy is owned by [resilience-and-retries](../../../10-performance-and-reliability/resilience-and-retries.md).
- **NODE-09** Environment variables MUST be read and validated in one configuration module at start-up, and the rest of the code MUST import typed values from that module, because `process.env.X` scattered through the code is always `string | undefined`, fails late, and cannot be listed. See [configuration-management](../../../11-devops-and-delivery/configuration-management.md). Applies universal `DI-08`.

**MUST NOT**

- **NODE-10** Code on a request or job path MUST NOT call synchronous I/O or long CPU-bound functions (`fs.readFileSync`, `child_process.execSync`, `crypto.pbkdf2Sync`, `zlib.gzipSync`, parsing or stringifying multi-megabyte JSON, loops over hundreds of thousands of items), because they block the only thread and stall every concurrent request. Synchronous calls are fine at start-up before the server listens. Move CPU work to `worker_threads` or a job queue.
- **NODE-11** Code MUST NOT start an unbounded number of concurrent operations from a collection whose size the caller controls (`Promise.all(orders.map(sendInvoice))` over ten thousand orders), because it exhausts the connection pool, file descriptors or the upstream's rate limit. Process in batches or with a concurrency limit.
- **NODE-12** A `catch` block MUST NOT be empty or only log and continue as if the operation succeeded, because the caller then reports success for work that did not happen. Either handle the error with a real fallback, or rethrow. Applies universal `ERR-09`, `LOG-11`.
- **NODE-13** Request-specific data MUST NOT be stored in module-level variables or on shared singletons, because the module is shared by all in-flight requests and one customer's data will be read by another's request after an `await`. Use function parameters or `AsyncLocalStorage`. Applies universal `DI-04`.
- **NODE-14** Code MUST NOT use deprecated or unsafe runtime APIs: `new Buffer()` (use `Buffer.from` / `Buffer.alloc`), `url.parse()` (use `new URL()`), `fs.exists()`, `util.isArray()` and the other `util.is*` helpers, `crypto.createCipher()`, because they are removed or scheduled for removal and several have known security defects. Run with `--pending-deprecation` in CI to find others.
- **NODE-15** A package MUST NOT mix `require` and `import` styles in its own source, because the two module systems resolve files, default exports and `__dirname` differently and the mix produces errors that only appear at runtime. Follow what `"type"` in `package.json` declares.

**SHOULD**

- New services SHOULD use ES modules (`"type": "module"`). ESM is the standard, top-level `await` works, and since Node.js 22.12 a CommonJS consumer can `require()` an ESM package that has no top-level `await`, so the old interop argument for CommonJS is gone. Keep an existing CommonJS project on CommonJS until there is a reason to migrate it as its own change.
- Imports of built-ins SHOULD use the `node:` prefix (`import { readFile } from 'node:fs/promises'`), so a dependency cannot shadow a core module name.
- Independent async operations SHOULD run concurrently with `Promise.all`; use `Promise.allSettled` when each result must be reported even if others fail (bulk notifications, fan-out health checks).
- Dependencies SHOULD be split correctly between `dependencies` and `devDependencies`, and production images SHOULD install without dev dependencies.
- A service SHOULD use a structured logger (`pino` is the common choice) rather than `console.log`, following [logging](../../../07-quality-and-maintainability/logging.md).
- `const` SHOULD be the default, `let` only when the binding is reassigned.

**SHOULD NOT**

- Code SHOULD NOT `await` inside a loop when the iterations are independent; that turns N parallel calls into N sequential ones. Awaiting in a loop is correct when order matters or when you are deliberately limiting concurrency.
- A project SHOULD NOT add a dependency for something in the table above or for a function of fewer than about twenty lines. The decision rule is in [dependency-management](../../../01-architecture/dependency-management.md) and the supply-chain rules in [dependency-security](../../../08-security/dependency-security.md).
- New code SHOULD NOT use callbacks or `.then()` chains where `async`/`await` reads linearly. Use `node:util` `promisify` or the `promises` variant of the API to wrap callback APIs.
- Code SHOULD NOT use `var`, `==` (except `== null` to test for null-or-undefined), `arguments`, or default exports for anything other than a framework-required entry (named exports rename safely and grep well).

**MAY**

- A script, CLI or small internal tool MAY be plain JavaScript with JSDoc types and `// @ts-check`. Anything that serves production traffic or has more than one maintainer SHOULD be TypeScript.
- A project MAY run TypeScript directly with Node's type stripping (Node.js 22.18+ / 24+) instead of a build step when it uses only erasable syntax; see [typescript](./typescript.md).

## 4. Responsibilities

| Belongs in the Node.js layer of the project | Does not belong here (and where it goes instead) |
| --- | --- |
| Process lifecycle: start-up, signal handling, shutdown order | Business rules: services and domain code, see [services-and-use-cases](../../../03-components-and-responsibilities/services-and-use-cases.md) |
| The composition root that builds the config, the database client, services and the HTTP app | HTTP routing and middleware details: [express](./express.md) or [nestjs](./nestjs.md) |
| The configuration module (reads `process.env` once) | Secret values themselves: [secrets-management](../../../08-security/secrets-management.md) |
| Database client or ORM instance, created once and shared | Query design, N+1, indexes: [orm-guidelines](../../../05-data-and-persistence/orm-guidelines.md), [query-optimization](../../../05-data-and-persistence/query-optimization.md) |
| Worker threads and queue consumers for CPU or slow work | Job design, retries, idempotency: [background-processing](../../../10-performance-and-reliability/background-processing.md) |

## 5. Implementation Guidelines

### Folder structure

Small service (one deployable, mostly CRUD). Layered, no extra abstractions:

```text
shop-api/
├─ package.json            # engines, packageManager, "type": "module"
├─ .nvmrc
├─ src/
│  ├─ server.ts            # entry point: load config, start listening, signals
│  ├─ app.ts               # composition root: builds and returns the HTTP app
│  ├─ config.ts            # the only file that reads process.env
│  ├─ db.ts                # ORM / database client instance
│  ├─ routes/              # one router file per resource
│  ├─ services/            # order.service.ts, payment.service.ts
│  ├─ errors.ts            # application error classes
│  └─ lib/                 # logger, small helpers with no business meaning
└─ test/                   # integration tests; unit tests sit next to the code
```

Medium or large service (real business rules, several feature areas). Organise by feature; each feature exposes one `index.ts` and keeps the rest private:

```text
src/
├─ server.ts
├─ app.ts
├─ config/                 # schema + loader, split by concern when it grows
├─ modules/
│  ├─ orders/
│  │  ├─ index.ts          # the module's public API; other modules import only this
│  │  ├─ orders.routes.ts
│  │  ├─ place-order.ts    # one use case per file once a service grows past ~300 lines
│  │  ├─ order.ts          # domain types and rules
│  │  ├─ order.repository.ts   # only if it earns its place, see "Database integration"
│  │  └─ place-order.test.ts
│  ├─ payments/
│  └─ customers/
├─ platform/               # db, logger, queue, http client: technical, no business rules
└─ shared/                 # only code two or more modules really use
```

Module rules are in [modular-monolith](../../../01-architecture/modular-monolith.md). File names are `kebab-case` with a role suffix (`order.service.ts`, `place-order.ts`); universal naming is in [naming-conventions](../../../02-code-organization/naming-conventions.md).

### JavaScript conventions

These apply to JavaScript and TypeScript sources alike; the typing rules are in [typescript](./typescript.md).

- `const` by default, `let` when reassigned, never `var`. `===` everywhere except `== null`.
- Named exports; one module per concept, file named in `kebab-case` for what it exports (`order.service.js`).
- `async`/`await` over callbacks and `.then()` chains; errors are `Error` subclasses with a `cause` (NODE-05).
- Use `?.` and `??` instead of `&&` chains and `||` defaults, because `||` also replaces `0` and `''`.
- Do not extend built-in prototypes or rely on `this` in free functions; pass what a function needs as arguments.
- A plain JavaScript project keeps type information with JSDoc and `// @ts-check` (or `checkJs` in a `jsconfig.json`), so the editor and CI still catch wrong arguments.

### Dependency management

- Choose the package manager the repository already uses. For a new project, npm is the zero-setup default; pnpm is a good choice for monorepos because of its strict, non-hoisted `node_modules` and workspace support. Enable it through [Corepack](https://nodejs.org/api/corepack.html) or the manager's own installer and pin it with `packageManager`. Corepack's bundling status has changed between Node.js majors: verify against the installed version.
- Add a dependency with the manager (`npm install zod`), never by editing `package.json` by hand, so the lockfile changes in the same commit.
- Version ranges: keep the default caret range and rely on the lockfile for exactness. Upgrade through a bot (Renovate, Dependabot) or a deliberate `npm update` in its own pull request.
- Run `npm audit --omit=dev` (or the manager's equivalent) in CI and fail on high severity.
- Publishing a package: declare `exports` in `package.json`, ship ESM, and do not rely on deep imports.

### ESM and CommonJS

| | ES modules | CommonJS |
| --- | --- | --- |
| Selected by | `"type": "module"` or `.mjs` | `"type": "commonjs"` / absent, or `.cjs` |
| Relative imports | Need the file extension (`./order.service.js`, or `.ts` when Node runs the TypeScript directly) | Extension optional |
| Current file path | `import.meta.dirname`, `import.meta.filename` (Node.js 20.11+) | `__dirname`, `__filename` |
| Loading the other kind | `import` works for CommonJS | `require()` of ESM works from Node.js 22.12 when the ESM graph has no top-level `await`; otherwise `await import()` |

Official reference: [ECMAScript modules](https://nodejs.org/api/esm.html), [Modules: packages](https://nodejs.org/api/packages.html).

### Database integration

Follow what the project already uses. Do not introduce a second ORM, and do not swap the ORM as part of a feature. For a new project, the trade-offs in brief:

| | Strength | Cost | Fits |
| --- | --- | --- | --- |
| [Prisma](https://www.prisma.io/docs) | Schema file as the single source of truth, generated fully typed client, managed migrations | A generation step; complex SQL goes through raw queries or typed SQL; models are plain data, not classes | Small and medium CRUD-heavy services; teams that want the least hand-written data code |
| [Drizzle](https://orm.drizzle.team/docs/overview) | Schema defined in TypeScript, query builder close to SQL, no generation step, thin runtime | You write joins yourself; fewer guard rails; migration tooling is lighter | Teams comfortable with SQL; performance-sensitive or serverless services |
| [TypeORM](https://typeorm.io) | Decorator entities, Data Mapper repositories and Active Record, first-class NestJS integration (`@nestjs/typeorm`) | Weaker type inference on partial selects and relations; lazy relations and `synchronize: true` are common sources of production bugs | Existing NestJS codebases that already use it; domain models that need class entities |

All three give you a typed query API, so in a small project the service calls the ORM directly, which is the default in [data-access](../../../05-data-and-persistence/data-access.md). A repository module on top is worth adding when a query is reused in several places, when a use case needs unit tests without a database, or when a module must hide its tables from other modules. Whatever the ORM: create one client per process, never `synchronize` or `db push` against production, and run generated migrations per [migrations](../../../05-data-and-persistence/migrations.md). ORM APIs change between majors: verify against the installed version.

### Testing

- Runner: [Vitest](https://vitest.dev/guide/) for new ESM and TypeScript projects; [Jest](https://jestjs.io/docs/getting-started) where the project already uses it. Do not migrate runners inside a feature change. `node:test` is enough for a library or script.
- HTTP tests: [supertest](https://github.com/forwardemail/supertest) against the app object, without opening a port. This requires `app.ts` to export the app and `server.ts` to call `listen` (see [express](./express.md)).
- Integration tests against real infrastructure: [Testcontainers for Node.js](https://node.testcontainers.org/) starts the real database or broker in Docker for the test run. Prefer it to an in-memory substitute or a mocked ORM, because the substitute does not have the same constraints, types or transaction behaviour. Start one container per test run (global setup), isolate tests with a transaction rollback or truncation, not a container per test.
- Unit tests sit next to the file (`place-order.test.ts`). Fake timers (`vi.useFakeTimers()`) for anything time-based; never `setTimeout` to "wait for" async work in a test.
- What to test and how much is owned by [testing-strategy](../../../09-testing/testing-strategy.md) and [mocking-and-test-doubles](../../../09-testing/mocking-and-test-doubles.md).

## 6. Decision Criteria

```text
Two or more async operations in one function?
├─ Does one need the result of another?            → await them in sequence.
├─ Independent, and any failure fails the whole?   → Promise.all
├─ Independent, and you need every outcome?        → Promise.allSettled, then inspect each result
└─ Is the collection size unbounded or caller-controlled?
   └─ yes → batch it or use a concurrency limit (NODE-11)

Work takes more than a few tens of milliseconds of pure CPU?
├─ Can it wait until after the response?  → enqueue a job.
└─ Needed in the response?                → worker_threads pool (e.g. piscina).

Need a new npm package?
├─ Is it in the built-ins table above?    → use the built-in.
├─ Fewer than ~20 lines to write and test? → write it.
└─ otherwise → follow dependency-management.md, then add it with the package manager.
```

## 7. Recommended Examples

Entry point with fatal handlers and graceful shutdown (NODE-06, NODE-07):

```ts
// Correct: src/server.ts
import { createApp } from './app.js';
import { config } from './config.js';
import { db } from './db.js';
import { logger } from './lib/logger.js';

const app = createApp({ db, logger });
const server = app.listen(config.port, () => logger.info({ port: config.port }, 'listening'));

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'shutting down');
  const forceExit = setTimeout(() => process.exit(1), 10_000);
  forceExit.unref();
  await new Promise<void>((resolve) => server.close(() => resolve())); // waits for in-flight requests
  await db.$disconnect();
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'uncaught exception');
  process.exit(1);
});
process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason }, 'unhandled rejection');
  process.exit(1);
});
```

`void shutdown(...)` marks the promise as deliberately not awaited, which satisfies NODE-04 because `shutdown` handles its own failures by exiting.

Concurrency, timeout and error cause (NODE-04, NODE-05, NODE-08, NODE-11):

```ts
// Correct
export async function getOrderSummary(orderId: string): Promise<OrderSummary> {
  // Independent reads: run together, fail together.
  const [order, payments] = await Promise.all([
    orders.findById(orderId),
    payments.listForOrder(orderId),
  ]);
  if (!order) throw new OrderNotFoundError(orderId);
  return toSummary(order, payments);
}

export async function fetchShippingQuote(order: Order): Promise<ShippingQuote> {
  try {
    const res = await fetch(`${config.shippingApiUrl}/quotes`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ postcode: order.shippingAddress.postcode, weightGrams: order.weightGrams }),
      signal: AbortSignal.timeout(3_000),
    });
    if (!res.ok) throw new Error(`shipping API responded ${res.status}`);
    return shippingQuoteSchema.parse(await res.json());
  } catch (err) {
    throw new ShippingUnavailableError(order.id, { cause: err });
  }
}

// Bounded fan-out: 20 invoices at a time, every outcome reported.
export async function sendInvoices(orderIds: string[]): Promise<{ sent: number; failed: string[] }> {
  const failed: string[] = [];
  for (let i = 0; i < orderIds.length; i += 20) {
    const batch = orderIds.slice(i, i + 20);
    const results = await Promise.allSettled(batch.map((id) => invoices.send(id)));
    results.forEach((r, j) => {
      if (r.status === 'rejected') failed.push(batch[j]!);
    });
  }
  return { sent: orderIds.length - failed.length, failed };
}
```

Configuration read once (NODE-09):

```ts
// Correct: src/config.ts
import { z } from 'zod';

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']),
  PORT: z.coerce.number().int().default(3000),
  DATABASE_URL: z.string().url(),
  SHIPPING_API_URL: z.string().url(),
});

const env = schema.parse(process.env); // throws at start-up with a readable message

export const config = {
  env: env.NODE_ENV,
  port: env.PORT,
  databaseUrl: env.DATABASE_URL,
  shippingApiUrl: env.SHIPPING_API_URL,
} as const;
```

## 8. Anti-Patterns

```ts
// Incorrect: floating promise and swallowed error
export async function placeOrder(input: PlaceOrderInput): Promise<Order> {
  const order = await orders.create(input);
  emailService.sendOrderConfirmation(order);          // not awaited: a rejection is unobserved (NODE-04)
  try {
    await inventory.reserve(order.lines);
  } catch (e) {
    console.log(e);                                    // order is returned as placed with no stock reserved (NODE-12)
  }
  return order;
}
```

Decide what the confirmation email is: part of the operation (await it) or a side effect that may fail (enqueue a job, or `.catch` it into the logger on purpose). A failed reservation must fail the order or trigger a compensating action.

```ts
// Incorrect: blocks the event loop on every request (NODE-10)
app.get('/products/export', (req, res) => {
  const products = JSON.parse(fs.readFileSync('./data/products.json', 'utf8'));
  res.send(zlib.gzipSync(JSON.stringify(products)));
});
```

Stream the file through `zlib.createGzip()` with `node:stream/promises` `pipeline`, or pre-compute the export in a job.

```ts
// Incorrect: request data on a module-level variable (NODE-13)
let currentCustomer: Customer;
export async function loadCustomer(id: string) { currentCustomer = await customers.findById(id); }
export async function customerDiscount() { return discounts.for(currentCustomer); } // may be another request's customer
```

```ts
// Incorrect: sequential awaits for independent work, and a thrown string (NODE-05)
for (const line of order.lines) {
  const product = await products.findById(line.productId);   // N round trips; use one query with all IDs
  if (!product) throw 'product missing';
}
```

Other patterns to refuse: `process.on('uncaughtException', () => {})` to "keep the server up"; `async` functions passed to `Array.prototype.forEach` (nothing awaits them); `new Promise(async (resolve) => …)` (errors in the executor are lost); `require()` inside a function to dodge a circular import (fix the dependency direction instead).

## 9. Exceptions

- **Fire-and-forget on purpose.** A non-critical side effect (cache warm-up, metrics flush) may be left un-awaited if it is written as `void task().catch((err) => logger.warn({ err }, '…'))`. Name NODE-04 in a short comment.
- **Synchronous I/O** is allowed in start-up code, CLI scripts, migrations and tests (NODE-10 covers request and job paths only).
- **Legacy CommonJS or callback code** stays as it is until a dedicated refactoring; new files in that codebase follow the existing module system (NODE-15) but use `async`/`await`.
- **A second package manager** inside a vendored subtree or a generated sub-project is tolerated when it has its own `package.json` and lockfile and is not part of the root workspace.

For a lasting deviation, name the rule ID and the reason in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] `package.json` has `engines.node` and `packageManager`; a version file exists; CI and the Dockerfile use the same Node.js major.
- [ ] Exactly one lockfile is committed and it changed in the same commit as any `package.json` dependency change.
- [ ] The linter runs with `no-floating-promises` and `no-misused-promises` and reports nothing; no `forEach(async …)`.
- [ ] No `*Sync` call, large `JSON.parse`/`stringify`, or unbounded loop on a request or job path.
- [ ] Every `fetch` and outbound client call has a timeout; every `Promise.all` over a collection has a known upper bound.
- [ ] Every `catch` either rethrows (with `cause`) or implements a real fallback; nothing throws a non-`Error`.
- [ ] `process.env` appears only in the config module (search the diff).
- [ ] `SIGTERM` handling closes the server and the database pool; fatal handlers exit non-zero.
- [ ] No new dependency duplicates a Node.js built-in; no deprecated API from NODE-14 in the diff.
- [ ] Tests ran with the project's runner, and integration tests hit a real database rather than a mocked ORM.
