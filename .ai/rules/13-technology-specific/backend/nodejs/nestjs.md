# NestJS Architecture

> Scope: how to structure a NestJS application: modules, controllers, providers and services, dependency injection and scopes, guards, interceptors, pipes, exception filters, custom decorators, configuration, when a repository layer over the ORM is worth it, and testing; runtime and typing rules are in general.md and typescript.md.
> Rule ID prefix: `NEST`
> Related: [general](./general.md), [typescript](./typescript.md), [express](./express.md), [modular-monolith](../../../01-architecture/modular-monolith.md), [dependency-injection](../../../03-components-and-responsibilities/dependency-injection.md), [controllers](../../../03-components-and-responsibilities/controllers.md), [services-and-use-cases](../../../03-components-and-responsibilities/services-and-use-cases.md), [data-access](../../../05-data-and-persistence/data-access.md)

## At a glance

- **NEST-01, NEST-13** Each feature lives in its own module that exports only the providers others should call. Never import another module's repository, ORM delegate or non-exported provider by path.
- **NEST-02, NEST-12** Inject dependencies through the constructor as `private readonly`. No `ModuleRef.get()`/`resolve()` or global app reference in ordinary services.
- **NEST-03, NEST-04** Validate every `@Body()`, `@Query()` and `@Param()` (global `ValidationPipe` with `whitelist` and `forbidNonWhitelisted`, or a schema pipe). ID and number params go through `ParseUUIDPipe`/`ParseIntPipe` or a validated DTO.
- **NEST-05, NEST-06** Authentication and authorisation are guards; authentication is global (`APP_GUARD`) with an explicit `@Public()` opt-out. Register global enhancers with dependencies via `APP_*` tokens, not `app.useGlobal*()`.
- **NEST-07, NEST-08** Load config through `@nestjs/config` (or one typed provider), validated at start-up. Call `app.enableShutdownHooks()` and release connections in `onModuleDestroy`/`onApplicationShutdown`.
- **NEST-09, NEST-14** Controllers hold no business rules, multi-step writes, transactions or external calls (a plain read or single-record write is allowed). No business logic in guards, interceptors, pipes or middleware.
- **NEST-10, NEST-11** No `Scope.REQUEST` or `@Inject(REQUEST)` unless per-request state truly cannot be an argument. Singletons never store request data in instance fields.
- **NEST-15** Never return an ORM entity as it is. Map to a response DTO, or in a small CRUD project `select` the response fields explicitly.

## 1. Purpose

NestJS is an opinionated framework: it already has a module system, a DI container, and a named place for each cross-cutting concern. Most NestJS problems come from fighting or duplicating those: a second layer of abstractions on top of the container, business logic in guards and interceptors, modules that export everything, request-scoped providers used by accident. This file says where each kind of code goes and when not to add more.

Version baseline, checked December 2026: **NestJS 12** is the current major ([migration guide](https://docs.nestjs.com/migration-guide)). It requires Node.js 20.19+ or 22.12+, its packages ship as ES modules, new ESM projects use Vitest by default, and it adds a Standard Schema validation pipe. Check `@nestjs/core` in `package.json` and whether the project is ESM (`"type": "module"`) before writing code: examples below use ESM imports with `.js` extensions, which a CommonJS Nest project does not need. Do not upgrade the major inside a feature change.

## 2. Core Principles

- **A module is a feature boundary.** It lists what the feature is made of (`providers`, `controllers`) and the small part other features may use (`exports`). This is the modular monolith from [modular-monolith](../../../01-architecture/modular-monolith.md) with compiler-visible seams.
- **The container wires; you do not.** Classes declare dependencies in the constructor and Nest supplies them. You never call `new OrdersService(...)` in application code and never look a dependency up at runtime.
- **Each request stage has one job.** Guards decide access. Pipes validate and transform input. Interceptors wrap the call for cross-cutting behaviour. Filters turn exceptions into responses. Business rules are in none of them.
- **Singletons by default.** A provider is created once. That is fast and it means providers hold no per-request state.
- **Nest gives you the layers; do not add more until the domain asks.** Controller plus service plus the ORM is a complete design for a CRUD module.

## 3. Mandatory Rules

Words carry their RFC 2119 meaning. Every MUST and MUST NOT has an ID and a reason.

**MUST**

- **NEST-01** Every feature MUST live in its own module, and a module MUST export only the providers other modules are meant to call, because `exports` is the module's public API and anything exported will be depended on. Controllers, repositories and internal helpers are not exported. A service with one or two controllers MAY keep them in `AppModule` until a second feature area appears; the rule is about not mixing features, not about a minimum number of modules.
- **NEST-02** Dependencies MUST be injected through the constructor as `private readonly` parameters, because constructor injection makes the dependency list visible, makes the class constructible in a test, and fails at start-up when something is missing. The general rule is in [dependency-injection](../../../03-components-and-responsibilities/dependency-injection.md). Applies universal `DI-01`; Nest decorators and tokens are the framework-mandated style that section 9 of that file allows.
- **NEST-03** Every controller input (`@Body()`, `@Query()`, `@Param()`) MUST be validated: by a DTO class with `class-validator` decorators under a global `ValidationPipe` configured with `whitelist: true` and `forbidNonWhitelisted: true`, or by a schema through the Standard Schema pipe (NestJS 12) or a Zod pipe, because TypeScript types on a handler parameter are erased and Nest passes through whatever JSON arrived. `whitelist` matters for security: without it, extra properties (`isAdmin`, `price`) reach the service. See [input-validation](../../../08-security/input-validation.md). Applies universal `CTRL-01`, `VALID-01`, `VALID-06`.
- **NEST-04** Route parameters that are IDs or numbers MUST go through a pipe (`ParseUUIDPipe`, `ParseIntPipe`) or a validated params DTO, because a path parameter is always a string at runtime whatever its declared type.
- **NEST-05** Authentication and authorisation MUST be implemented as guards, with authentication registered globally (`APP_GUARD`) and public routes opted out by an explicit decorator (`@Public()`), because a deny-by-default guard cannot be forgotten on a new controller, while a per-route `@UseGuards` can. Policy design is in [authorization](../../../08-security/authorization.md).
- **NEST-06** Global guards, pipes, interceptors and filters that have dependencies MUST be registered as providers with the `APP_GUARD`, `APP_PIPE`, `APP_INTERCEPTOR` and `APP_FILTER` tokens, because instances passed to `app.useGlobal*()` in `main.ts` are created outside the container, cannot inject anything, and are not applied in tests that build the module without `main.ts`.
- **NEST-07** Configuration MUST be loaded through `@nestjs/config` (or one equivalent typed config provider), validated at start-up, and injected, because an invalid or missing variable must stop the boot rather than fail on the first request that needs it. The general rule is [general](./general.md) NODE-09. Applies universal `DI-08`.
- **NEST-08** `app.enableShutdownHooks()` MUST be called in `main.ts` of a deployed service, and providers that hold connections MUST release them in `onModuleDestroy` / `onApplicationShutdown`, because Nest does not listen for `SIGTERM` unless asked and connections otherwise leak on every deploy.

**MUST NOT**

- **NEST-09** Controllers MUST NOT contain business rules, multi-step data changes, transactions or calls to external services, because that logic becomes unreachable from jobs, message handlers and other modules. A handler method validates (through pipes), calls one service or use-case method, and returns the result. This is [controllers](../../../03-components-and-responsibilities/controllers.md) CTRL-04, CTRL-05 and CTRL-06 applied to Nest. The relaxation CTRL-06 and `LAYER-04` allow holds here too: a handler MAY use the ORM directly for a plain read or a single-record write when there is no business rule, no second write, no transaction, no external call and no second entry point, and the module is not a Clean Architecture module. In Nest the usual form is still a thin service, because `nest g resource` generates one and the module needs a provider to export; do not add an empty pass-through service only to satisfy this rule (`ADEC-04`).
- **NEST-10** A provider MUST NOT be `Scope.REQUEST` or inject `REQUEST` unless it truly needs per-request state that cannot be passed as an argument, because request scope propagates up the injection chain: every provider and controller that depends on it is re-created per request, which costs latency and breaks code that assumed a singleton (module-level caches, `onModuleInit`). The Nest docs recommend the default singleton scope. Related: universal `DI-03`.
- **NEST-11** Singleton providers MUST NOT store request-specific data in instance fields, because one instance serves all concurrent requests and one customer's data will be read by another request. Applies universal `DI-04`.
- **NEST-12** Code MUST NOT resolve dependencies at runtime with `ModuleRef.get()` / `moduleRef.resolve()` or a global application reference in ordinary services, because that is the service-locator anti-pattern: dependencies become invisible and failures move from start-up to runtime. `ModuleRef` is acceptable in framework-level code (a strategy registry, a factory provider) with a comment saying why. Applies universal `DI-06`.
- **NEST-13** A module MUST NOT reach into another module's internals: no importing another feature's entity repository, ORM delegate or non-exported provider by file path, because that bypasses `exports` and couples two features at the table level. Call the other module's exported service, or publish an event. See [architectural-boundaries](../../../01-architecture/architectural-boundaries.md).
- **NEST-14** Guards, interceptors, pipes and middleware MUST NOT implement feature business logic (reserving stock in an interceptor, applying a discount in a pipe), because the rule then runs invisibly, outside the transaction and outside the service's tests.
- **NEST-15** A controller MUST NOT return an ORM entity serialised as it is, because every column, including ones added later (`passwordHash`), becomes part of the public API. Map to a response DTO, or in a small CRUD project select the response fields explicitly in the query (`select: { id: true, status: true }`), which is the form [dto-and-data-transfer](../../../03-components-and-responsibilities/dto-and-data-transfer.md) allows there. Applies universal `DTO-01` and `DTO-03`.

**SHOULD**

- Circular module dependencies SHOULD be removed by moving the shared piece into a third module or by replacing a call with an event. `forwardRef()` is a signal that the boundary is wrong; use it only as a temporary measure with a tracked follow-up.
- `@Global()` SHOULD be limited to true infrastructure modules (config, database, logger). A global feature module hides dependencies.
- Reusable infrastructure modules SHOULD expose `forRoot` / `forRootAsync` built with `ConfigurableModuleBuilder`, instead of hand-written dynamic module boilerplate.
- Services SHOULD throw domain or application errors, and one exception filter SHOULD map them to HTTP, which is how [services-and-use-cases](../../../03-components-and-responsibilities/services-and-use-cases.md) SVC-05 is met in Nest. Throwing `NotFoundException` from a service is common in Nest tutorials and is a deviation from SVC-05; see section 9 for when it is tolerated.
- Update DTOs SHOULD be derived with `PartialType`, `PickType`, `OmitType`. Import them from `@nestjs/swagger` when the project uses Swagger (or `@nestjs/graphql` for GraphQL), otherwise from `@nestjs/mapped-types`; the Nest docs warn that mixing the sources causes side effects.
- Database transactions SHOULD be opened in the service or use case that owns the workflow, using the ORM's transaction API, per [transactions](../../../05-data-and-persistence/transactions.md).

**SHOULD NOT**

- A project SHOULD NOT wrap every service in an interface with a string or symbol token (`IOrdersService` + `ORDERS_SERVICE`). A class is already an injection token and can be overridden in tests with `overrideProvider`. Use an interface plus token when there are two or more real implementations or the dependency crosses an architectural boundary (a `PaymentGateway` port), per [interfaces-and-abstractions](../../../03-components-and-responsibilities/interfaces-and-abstractions.md) `IFACE-04`.
- A project SHOULD NOT add `@nestjs/cqrs`, a use-case class per endpoint, or domain/application/infrastructure folders in every module by default. Add them to the modules whose rules justify it, per [cqrs](../../../04-design-patterns/cqrs.md) and [clean-architecture](../../../01-architecture/clean-architecture.md).
- Middleware SHOULD NOT be used where a guard, interceptor or pipe fits. Nest middleware has no access to the handler's metadata and runs before guards; keep it for raw request concerns (request ID, body-parser options, `helmet`).
- Custom decorators SHOULD NOT hide behaviour a reader needs to see. `@CurrentCustomer()` (extracts a value) and `@Roles('admin')` (sets metadata) are good; a decorator that silently opens a transaction and publishes events is not.

**MAY**

- A small module MAY be controller + service + DTOs with the service calling the ORM directly.
- A complex module MAY use Clean Architecture folders internally (`domain/`, `application/`, `infrastructure/`) while the rest of the app stays flat. Modules do not all have to look alike.

## 4. Responsibilities

Request path, in the order Nest runs it ([request lifecycle](https://docs.nestjs.com/faq/request-lifecycle)): middleware → guards → interceptors (before) → pipes → controller handler → service → interceptors (after) → exception filters (on any throw).

| Building block | Owns | Must not own |
| --- | --- | --- |
| [Module](https://docs.nestjs.com/modules) | Composition and the public API of a feature | Logic |
| [Controller](https://docs.nestjs.com/controllers) | Route, status code, binding inputs to DTOs, calling one service method, mapping to the response DTO | Rules, queries, try/catch for formatting errors |
| [Provider / service](https://docs.nestjs.com/providers) | The use case: rules, orchestration, transactions, emitting events | `Request`/`Response` objects, decorators from `@nestjs/common` that are HTTP-specific |
| [Guard](https://docs.nestjs.com/guards) | "May this caller run this handler?" Returns a boolean or throws | Loading and mutating business data, validation |
| [Pipe](https://docs.nestjs.com/pipes) | Validating and transforming one argument | Database lookups that are business decisions, side effects |
| [Interceptor](https://docs.nestjs.com/interceptors) | Wrapping the call: logging, timing, response envelope, cache, timeout | Business rules, authorisation |
| [Exception filter](https://docs.nestjs.com/exception-filters) | Error to transport response, logging once | Recovery of business operations |
| [Custom decorator](https://docs.nestjs.com/custom-decorators) | Extracting a value from the request, attaching metadata, composing other decorators | Hidden side effects |
| Middleware | Raw request concerns before routing | Anything that needs handler metadata |

## 5. Implementation Guidelines

### Folder structure

Small or medium module (the Nest CLI layout, `nest g resource orders`):

```text
src/
├─ main.ts                       # bootstrap: create app, shutdown hooks, listen
├─ app.module.ts                 # imports feature and infrastructure modules, global enhancers
├─ config/
│  ├─ database.config.ts         # registerAs('database', …)
│  └─ env.validation.ts
├─ common/                       # cross-cutting, no business rules
│  ├─ decorators/                # current-customer.decorator.ts, public.decorator.ts
│  ├─ guards/                    # jwt-auth.guard.ts, roles.guard.ts
│  ├─ filters/                   # domain-exception.filter.ts
│  └─ interceptors/
├─ database/                     # PrismaModule / TypeOrmModule setup (global)
└─ orders/
   ├─ orders.module.ts
   ├─ orders.controller.ts
   ├─ orders.service.ts
   ├─ dto/
   │  ├─ place-order.dto.ts
   │  └─ order-response.dto.ts
   ├─ entities/                  # TypeORM entities; absent with Prisma
   └─ orders.service.spec.ts
```

Large or rule-heavy module, only where the domain needs it:

```text
src/orders/
├─ orders.module.ts
├─ api/                          # controllers, DTOs, mappers
├─ application/                  # place-order.use-case.ts, cancel-order.use-case.ts
├─ domain/                       # order.ts, order-line.ts, errors, repository interface (port)
└─ infrastructure/               # prisma-order.repository.ts, payment gateway adapter
```

### Dependency injection and scopes

- A class provider (`providers: [OrdersService]`) is the default. Use `useFactory` when construction needs config or async set-up, `useValue` for constants and test doubles, `useExisting` for aliases. Reference: [custom providers](https://docs.nestjs.com/fundamentals/custom-providers).
- Inject by class. Use a token only for non-class values and for ports with several implementations: `export const PAYMENT_GATEWAY = Symbol('PAYMENT_GATEWAY')` and `@Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway`.
- Scopes ([injection scopes](https://docs.nestjs.com/fundamentals/injection-scopes)): `DEFAULT` (singleton) for nearly everything. `TRANSIENT` when each consumer needs its own instance (a logger carrying the consumer's name). `REQUEST` only under NEST-10. To get the current user or request ID deep in a call chain, pass it as a method argument or use `AsyncLocalStorage` (the `nestjs-cls` package) instead of request scope.
- NestJS 12 changed lifecycle hook ordering to follow the dependency hierarchy; do not rely on the order hooks run in across unrelated providers. Verify against the installed version.

### Validation

Two supported styles ([validation docs](https://docs.nestjs.com/techniques/validation)); use the one the project has:

- **DTO classes + `ValidationPipe`** (all versions): works with mapped types and the Swagger plugin. DTOs must be classes, not interfaces or types, because the pipe needs runtime metadata.
- **Schema-based** (NestJS 12: `StandardSchemaValidationPipe`, accepting Zod, Valibot or ArkType schemas through a `schema` option on `@Body()`, `@Query()`, `@Param()`): one schema gives both the runtime check and the static type. Verify the exact decorator form against the installed version. On NestJS 11 and earlier, a small custom Zod pipe does the same.

Both can coexist, so a project can move one module at a time. Validation here is input-shape validation; business rules ("the product is in stock") stay in the service, per [validation](../../../07-quality-and-maintainability/validation.md).

### Configuration

Use namespaced, typed config ([configuration docs](https://docs.nestjs.com/techniques/configuration)):

```ts
// src/config/payments.config.ts
import { registerAs } from '@nestjs/config';

export const paymentsConfig = registerAs('payments', () => ({
  apiUrl: process.env.PAYMENTS_API_URL!,
  timeoutMs: Number(process.env.PAYMENTS_TIMEOUT_MS ?? 3000),
}));
```

Inject it with `@Inject(paymentsConfig.KEY) private readonly config: ConfigType<typeof paymentsConfig>` so the consumer gets a typed object rather than `configService.get('SOME_STRING')`. Validate the environment in `ConfigModule.forRoot({ validate })` or `validationSchema` (NestJS 12 accepts any Standard Schema library there; Joi schemas need Joi 18+). The `!` above is safe only because validation has already run; these config files are the one place `process.env` is read.

### Repository layer over the ORM

Nest's ORM integrations already hand you a data-access object: `@InjectRepository(Order) Repository<Order>` with TypeORM, an injectable `PrismaService`, a Drizzle database provider. Whether to put your own `OrdersRepository` class on top is the decision in [data-access](../../../05-data-and-persistence/data-access.md); [repositories](../../../03-components-and-responsibilities/repositories.md) REPO-09 and REPO-11 forbid pass-through and generic repositories over an ORM (also `DACC-06`). The injected TypeORM `Repository<Order>` or Prisma delegate is the ORM-provided repository of section 9 in [repositories](../../../03-components-and-responsibilities/repositories.md): `REPO-01` is relaxed to that idiom inside the feature's services, and query builders still do not leave the service (`DACC-07`). In Nest terms:

| Add a custom repository provider when | Do not add one when |
| --- | --- |
| The same non-trivial query is needed by several services or use cases | Every method would forward one call (`findById` → `prisma.order.findUnique`) |
| The module keeps a domain model separate from the ORM model and something must map between them | The module is CRUD and the ORM type is the model |
| A rule-heavy use case needs fast unit tests with an in-memory fake | Tests run against a real database with Testcontainers anyway |
| The module must hide its tables from other modules behind a narrow API | Only one service touches the table |

When you add one, it is a plain `@Injectable()` class in the feature module, not exported, named for the aggregate (`OrdersRepository`), with methods named for intent (`findUnpaidOlderThan(date)`), not a generic `BaseRepository<T>`.

### Testing

Reference: [testing docs](https://docs.nestjs.com/fundamentals/testing). New NestJS 12 ESM projects use Vitest; CommonJS and older projects use Jest. Follow the project.

- **Unit**: a service with few dependencies can be constructed directly with fakes. Use `Test.createTestingModule` when you need the container (several providers, config, `useMocker` for auto-mocking).
- **Integration / e2e**: build the real `AppModule`, `overrideProvider` only for outbound adapters (payment gateway, mailer), run against a Testcontainers database, and drive it with supertest (`request(app.getHttpServer())`). Global enhancers registered with `APP_*` tokens (NEST-06) apply automatically; apply anything set in `main.ts` again in the test set-up, or move it into a shared `configureApp(app)` function used by both.
- Guards registered globally can be overridden only if they were registered with `useExisting` pointing at a separately provided class.
- Unit files are `*.spec.ts` next to the class; e2e files are `*.e2e-spec.ts` under `test/`.

## 6. Decision Criteria

```text
Cross-cutting behaviour: which building block?
├─ Allow or deny the request (authn, roles, ownership by ID in the token)? → guard
├─ Check or convert an input value?                                        → pipe / DTO
├─ Wrap every handler (log, time, cache, envelope, timeout)?               → interceptor
├─ Turn a thrown error into a response?                                    → exception filter
├─ Read something off the request for a handler argument?                  → param decorator
├─ Touch the raw request before routing (request ID, raw body)?            → middleware
└─ Anything that is a business rule                                        → service. Not here.

New provider scope?
├─ Holds no per-request state (almost always)  → default singleton.
├─ Needs per-consumer state                    → TRANSIENT.
└─ Needs the request deep in the graph         → pass an argument or use AsyncLocalStorage;
                                                 REQUEST scope only if neither works (NEST-10).

Module A needs something from module B?
├─ Is it part of B's exported API?  → import BModule, inject the exported service.
├─ Would it create a cycle?         → extract the shared part, or have B react to an event from A.
└─ never → import B's repository/entity directly (NEST-13).
```

## 7. Recommended Examples

Module, controller, DTO and service (NestJS 12, ESM, Prisma):

```ts
// Correct: src/orders/orders.module.ts
import { Module } from '@nestjs/common';
import { PaymentsModule } from '../payments/payments.module.js';
import { OrdersController } from './orders.controller.js';
import { OrdersService } from './orders.service.js';

@Module({
  imports: [PaymentsModule],          // uses PaymentsService, which PaymentsModule exports
  controllers: [OrdersController],
  providers: [OrdersService],
  exports: [OrdersService],           // the only thing other modules may use
})
export class OrdersModule {}
```

```ts
// Correct: src/orders/dto/place-order.dto.ts
import { Type } from 'class-transformer';
import { ArrayMinSize, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min, ValidateNested } from 'class-validator';

export class OrderLineDto {
  @IsUUID() productId!: string;
  @IsInt() @Min(1) @Max(100) quantity!: number;
}

export class PlaceOrderDto {
  @ValidateNested({ each: true }) @Type(() => OrderLineDto) @ArrayMinSize(1)
  lines!: OrderLineDto[];

  @IsUUID() shippingAddressId!: string;

  @IsOptional() @IsString() @MaxLength(32)
  couponCode?: string;
}
```

```ts
// Correct: src/orders/orders.controller.ts
import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { CurrentCustomer } from '../common/decorators/current-customer.decorator.js';
import type { AuthenticatedCustomer } from '../common/guards/jwt-auth.guard.js';
import { OrderResponseDto } from './dto/order-response.dto.js';
import { PlaceOrderDto } from './dto/place-order.dto.js';
import { OrdersService } from './orders.service.js';

@Controller({ path: 'orders', version: '1' })
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post()
  async place(@CurrentCustomer() customer: AuthenticatedCustomer, @Body() dto: PlaceOrderDto): Promise<OrderResponseDto> {
    const order = await this.ordersService.placeOrder(customer.id, dto);
    return OrderResponseDto.from(order);
  }

  @Get(':orderId')
  async getOne(
    @CurrentCustomer() customer: AuthenticatedCustomer,
    @Param('orderId', ParseUUIDPipe) orderId: string,
  ): Promise<OrderResponseDto> {
    return OrderResponseDto.from(await this.ordersService.getForCustomer(orderId, customer.id));
  }

  @Post(':orderId/cancel')
  @HttpCode(204)
  async cancel(@CurrentCustomer() customer: AuthenticatedCustomer, @Param('orderId', ParseUUIDPipe) orderId: string): Promise<void> {
    await this.ordersService.cancel(orderId, customer.id);
  }
}
```

The controller imports `PlaceOrderDto` and `OrdersService` as values, not `import type`, because Nest reads them from emitted decorator metadata at runtime.

```ts
// Correct: src/orders/orders.service.ts
import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import { PaymentsService } from '../payments/payments.service.js';
import { OrderNotFoundError, ProductOutOfStockError } from './orders.errors.js';
import type { PlaceOrderDto } from './dto/place-order.dto.js';

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
  ) {}

  async placeOrder(customerId: string, input: PlaceOrderDto) {
    const order = await this.prisma.$transaction(async (tx) => {
      const products = await tx.product.findMany({ where: { id: { in: input.lines.map((l) => l.productId) } } });
      const byId = new Map(products.map((p) => [p.id, p]));

      for (const line of input.lines) {
        const product = byId.get(line.productId);
        if (!product || product.stock < line.quantity) throw new ProductOutOfStockError(line.productId);
        await tx.product.update({ where: { id: product.id }, data: { stock: { decrement: line.quantity } } });
      }

      const totalCents = input.lines.reduce((sum, l) => sum + byId.get(l.productId)!.priceCents * l.quantity, 0);
      return tx.order.create({
        data: { customerId, status: 'pending', totalCents, lines: { create: input.lines } },
        include: { lines: true },
      });
    });

    await this.payments.createPaymentIntent(order.id, order.totalCents); // outside the DB transaction
    return order;
  }

  async getForCustomer(orderId: string, customerId: string) {
    const order = await this.prisma.order.findFirst({ where: { id: orderId, customerId }, include: { lines: true } });
    if (!order) throw new OrderNotFoundError(orderId);
    return order;
  }
}
```

The service uses Prisma directly: no repository, because nothing else needs these queries. Concurrent stock updates need a conditional update or a lock; see [transactions](../../../05-data-and-persistence/transactions.md).

Global enhancers through the container, an exception filter and a param decorator (NEST-05, NEST-06):

```ts
// Correct: src/app.module.ts (excerpt)
@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true, load: [paymentsConfig], validate: validateEnv }), DatabaseModule, OrdersModule],
  providers: [
    { provide: APP_GUARD, useClass: JwtAuthGuard },      // deny by default; @Public() opts out
    { provide: APP_PIPE, useValue: new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }) },
    { provide: APP_FILTER, useClass: DomainExceptionFilter },
  ],
})
export class AppModule {}
```

```ts
// Correct: src/common/filters/domain-exception.filter.ts
import { type ArgumentsHost, Catch, type ExceptionFilter, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import { DomainError } from '../errors/domain-error.js';

const STATUS_BY_CODE: Record<string, HttpStatus> = {
  order_not_found: HttpStatus.NOT_FOUND,
  product_out_of_stock: HttpStatus.CONFLICT,
  payment_declined: HttpStatus.PAYMENT_REQUIRED,
};

@Catch(DomainError)
export class DomainExceptionFilter implements ExceptionFilter<DomainError> {
  catch(error: DomainError, host: ArgumentsHost): void {
    const status = STATUS_BY_CODE[error.code] ?? HttpStatus.UNPROCESSABLE_ENTITY;
    host.switchToHttp().getResponse<Response>().status(status).json({ error: { code: error.code, message: error.message } });
  }
}
```

Anything that is not a `DomainError` or an `HttpException` falls through to Nest's built-in filter, which answers a generic 500 and logs it.

```ts
// Correct: src/common/decorators/current-customer.decorator.ts
import { createParamDecorator, type ExecutionContext } from '@nestjs/common';

export const CurrentCustomer = createParamDecorator((_data: unknown, ctx: ExecutionContext) => {
  return ctx.switchToHttp().getRequest().customer; // set by JwtAuthGuard
});
```

## 8. Anti-Patterns

```ts
// Incorrect: fat controller, unvalidated input, entity returned (NEST-03, NEST-09, NEST-15)
@Controller('orders')
export class OrdersController {
  constructor(@InjectRepository(Order) private readonly orders: Repository<Order>, private readonly http: HttpService) {}

  @Post()
  async place(@Body() body: any, @Req() req: Request) {
    const total = body.lines.reduce((s, l) => s + l.price * l.quantity, 0);   // client-supplied price
    const order = await this.orders.save({ ...body, customerId: req.user.id, total });
    await firstValueFrom(this.http.post('https://payments.internal/charge', { orderId: order.id, total }));
    return order;                                                              // whole entity, every column
  }
}
```

```ts
// Incorrect: request scope and per-request state for something an argument would do (NEST-10, NEST-11)
@Injectable({ scope: Scope.REQUEST })
export class OrdersService {
  constructor(@Inject(REQUEST) private readonly request: Request, private readonly prisma: PrismaService) {}
  listMine() { return this.prisma.order.findMany({ where: { customerId: this.request.user.id } }); }
}
```

Every controller that injects this service is now re-instantiated per request. Take `customerId` as a parameter.

```ts
// Incorrect: pass-through repository behind an interface and a token, for one implementation
export interface IOrdersRepository { findById(id: string): Promise<Order | null>; save(o: Order): Promise<Order>; }
export const ORDERS_REPOSITORY = 'ORDERS_REPOSITORY';

@Injectable()
export class OrdersRepository implements IOrdersRepository {
  constructor(private readonly prisma: PrismaService) {}
  findById(id: string) { return this.prisma.order.findUnique({ where: { id } }); }
  save(o: Order) { return this.prisma.order.upsert({ where: { id: o.id }, create: o, update: o }); }
}
```

Three declarations that add nothing the ORM does not already give. Remove them until one of the conditions in section 5 holds.

```ts
// Incorrect: business rule in an interceptor (NEST-14)
@Injectable()
export class ApplyLoyaltyDiscountInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler) {
    const req = ctx.switchToHttp().getRequest();
    if (req.customer.tier === 'gold') req.body.discountPercent = 10;   // pricing rule nobody will find
    return next.handle();
  }
}
```

Also refuse: `providers` arrays that re-declare another module's service (creates a second instance) instead of importing the module; a `SharedModule` that exports everything; `app.useGlobalGuards(new JwtAuthGuard())` when the guard needs `Reflector` or config; `synchronize: true` outside local development; `forwardRef` on both sides of two feature modules; `@Res()` used to send the response manually (it switches off interceptors and Nest's serialisation unless `passthrough: true` is set).

## 9. Exceptions

- **`@Res()` / raw response** is legitimate for streaming and file downloads; use `StreamableFile` first, and `@Res({ passthrough: true })` when you only need to set a header or cookie.
- **HTTP exceptions thrown from services.** In a small API whose only entry point is HTTP, a project may let services throw Nest's built-in exceptions (`NotFoundException`, `ConflictException`) instead of domain errors plus a filter. This deviates from universal rule SVC-05, so it must be a recorded project decision in `.ai/project/profile.md`, not something an agent introduces on its own, and it ends when a second transport (queue consumer, gRPC, CLI) calls the same services. Follow whichever style the project already uses consistently.
- **Request scope** is acceptable for multi-tenant connection selection when argument passing is impractical; consider durable providers and record the decision (NEST-10) in `.ai/project/profile.md`.
- **Returning a query result without a DTO class** is fine in a small CRUD project when the query selects the response fields explicitly (`select`), so a column added later does not appear in the response (universal `DTO-01`, `DTO-03`). Returning a whole entity because it "has no sensitive columns today" is not an exception.
- **Microservice and queue handlers** (`@MessagePattern`, `@EventPattern`, BullMQ processors) follow the controller rules: thin handler, call the same services. HTTP-specific exception classes do not apply there, which is the reason to prefer domain errors.
- **Legacy projects on NestJS 10 or 11 with CommonJS** keep their import style and Jest; the rules above apply unchanged except where a version is named.

## 10. Verification Checklist

- [ ] The `@nestjs/core` major and the module system (ESM or CommonJS) were checked, and imports match the project's style.
- [ ] `nest build` (or `tsc --noEmit`) passes and the app boots: no "Nest can't resolve dependencies" error.
- [ ] Each new provider is listed in exactly one module's `providers`; modules export only what others call.
- [ ] No controller method contains an external call, a rule, a transaction or more than a plain read or single-record write (NEST-09); no service imports `express` types.
- [ ] Every `@Body()`, `@Query()` and `@Param()` is bound to a validated DTO, schema or parse pipe; the global `ValidationPipe` has `whitelist` and `forbidNonWhitelisted`.
- [ ] New routes are covered by the global auth guard, or carry an explicit `@Public()` that was intended.
- [ ] No new `Scope.REQUEST`, `@Inject(REQUEST)`, `ModuleRef.get`, `forwardRef` or `@Global()` without a written reason.
- [ ] Responses are DTOs or mapped objects, not entities with private fields.
- [ ] A new repository class does more than forward calls to the ORM.
- [ ] Unit tests cover the service's rules; an e2e test drives the new route through the real module with guards, pipes and filters active.
