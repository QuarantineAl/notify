# Decorator Pattern

> Scope: adding behaviour around an existing component by wrapping it in another component with the same interface (Decorator), including the higher-order-function form. Request-pipeline middleware is in middleware; language-level annotation syntax (`@Something`) is a framework feature covered in the technology files.
> Rule ID prefix: `DECOR`
> Related: [middleware](../03-components-and-responsibilities/middleware.md), [pattern-selection](./pattern-selection.md), [caching](../05-data-and-persistence/caching.md), [resilience-and-retries](../10-performance-and-reliability/resilience-and-retries.md), [logging](../07-quality-and-maintainability/logging.md), [anti-patterns](./anti-patterns.md)

## At a glance

- **DECOR-01** A decorator implements exactly the wrapped component's interface and preserves its contract (same meaning of inputs, outputs and errors).
- **DECOR-02** Define decorator composition order in one place: the composition root or DI configuration.
- **DECOR-03** A decorator that can change the result must be safe for the operation: cache only reads whose staleness is acceptable, retry only idempotent operations.
- **DECOR-04** No business rules in a decorator (pricing, eligibility, order state changes).
- **DECOR-05** Never swallow errors or replace them with a default, unless fallback is the decorator's stated single purpose.
- **DECOR-06** Never enforce authorisation only in a decorator that some composition paths can omit.

## 1. Purpose

**Problem it solves.** A component does its job well, and you need something extra around it that is not its job: cache its results, measure how long it takes, retry it on a transient failure, check a permission before calling it. Writing that inside the component mixes two concerns; writing it at every call site repeats it. A decorator wraps the component, implements the same interface, does the extra thing, and delegates.

**Simplest alternatives.**

- Put the extra lines in the function. If only one component needs caching and it is five lines, that is clearer than a second class.
- Use what the framework has: HTTP middleware, interceptors, pipeline behaviours and filters are decorators the framework already wires for you.
- Wrap a function with a function: `const quote = withTiming('quote', quoteShipping)`.

Reach for a decorator class when the same cross-cutting behaviour is needed around an interface with several methods or several implementations, and you want to turn it on by wiring, not by editing.

## 2. Core Principles

- **Same interface in, same interface out.** The caller cannot tell whether it holds the real component or a decorated one. That is what makes decorators composable and removable.
- **One decorator, one concern.** Caching in one, metrics in another. A decorator that does three things cannot be reordered or removed in parts.
- **Decorators carry technical concerns, not business rules.** A business rule that only runs when a certain wrapper is wired in is a rule that silently disappears when wiring changes.
- **Order matters and must be visible.** Cache outside retry behaves differently from retry outside cache. The composition is written in one place where a reader can see the order.
- **Each wrapper is a hop.** Three decorators mean four classes to step through when debugging. That cost is only worth paying for behaviour that would otherwise be duplicated.

## 3. Mandatory Rules

**MUST**

- **DECOR-01** A decorator MUST implement exactly the interface of the component it wraps and preserve its contract (same meaning of inputs, outputs and errors), because callers are written against that contract and a decorator that changes it breaks them invisibly.
- **DECOR-02** The order in which decorators are composed MUST be defined in one place (the composition root or DI configuration), because behaviour depends on order and order scattered across files cannot be reasoned about.
- **DECOR-03** A decorator that can change the result seen by the caller (caching, fallback, retry) MUST be safe for the operation it wraps: caching only for reads whose staleness is acceptable, retry only for idempotent operations, because retrying a non-idempotent `charge` or serving a stale stock level causes double charges and overselling. See [caching](../05-data-and-persistence/caching.md), [idempotency](../06-api-and-integration/idempotency.md) and [resilience-and-retries](../10-performance-and-reliability/resilience-and-retries.md).

**MUST NOT**

- **DECOR-04** A decorator MUST NOT contain business rules (pricing, eligibility, order state changes), because whether the rule runs would then depend on wiring, and a reader of the use case or entity would not see it.
- **DECOR-05** A decorator MUST NOT swallow errors from the wrapped component or replace them with a default value unless providing a fallback is its stated single purpose, because the caller then proceeds on a failure it never hears about. See [error-handling](../07-quality-and-maintainability/error-handling.md).
- **DECOR-06** You MUST NOT enforce authorisation only in a decorator that some composition paths can omit, because a second way of obtaining the undecorated component bypasses the check. Authorisation placement is owned by [authorization](../08-security/authorization.md).

**SHOULD**

- You SHOULD prefer the framework's pipeline (middleware, interceptors, behaviours) for concerns that apply to every request or every use case.
- You SHOULD prefer a higher-order function when wrapping a single function.
- A decorator SHOULD be stateless apart from its own concern's state (the cache, the counters).
- Decorator class names SHOULD say what they add and to what: `CachingProductCatalog`, `MeteredPaymentGateway`.

**SHOULD NOT**

- You SHOULD NOT stack more than two or three decorators on one component. Past that, use a pipeline mechanism or reconsider whether the concerns belong in infrastructure configuration (a proxy, a client library's built-in retry).
- You SHOULD NOT write a decorator for an interface with many methods when only one needs the behaviour; the pass-through methods are noise. Wrap the one function, or split the interface.
- You SHOULD NOT create an interface for a class solely to make it decoratable when no decorator is needed today.

**MAY**

- You MAY decorate conditionally by environment in the composition root (metrics in production, none in tests).

## 4. Responsibilities

| Belongs in a decorator | Does not belong (and where it goes) |
| --- | --- |
| Caching of read results | Deciding what data is correct (the wrapped component) |
| Timing, metrics, tracing spans | Business validation and rules (entity / use case) |
| Retry, timeout, circuit breaking around an external call | The only authorisation check for an operation (use case / policy layer) |
| Logging of calls at a boundary | Transaction management for a use case, unless the framework's pipeline does it for all use cases |

## 5. Implementation Guidelines

- Constructor takes the inner component, typed by the interface, plus what the concern needs (a cache client, a metrics registry).
- Every interface method is implemented. Methods the concern does not apply to delegate directly.
- Compose in the composition root, innermost first: `new MeteredProductCatalog(new CachingProductCatalog(new SqlProductCatalog(db), cache), metrics)`. Add a one-line comment when the order is not obvious.
- Typical safe order from outside to inside: metrics/logging → cache → circuit breaker → retry → timeout → real component. Metrics outside the cache count every call; inside, only misses. Choose deliberately.
- Test a decorator against a fake inner component: assert it delegates, and assert its one concern.

Location: next to the implementation it decorates, in infrastructure (`src/catalog/infrastructure/caching-product-catalog.ts`). Function wrappers that are generic (`withTiming`) live in shared infrastructure; see [shared-code](../02-code-organization/shared-code.md).

## 6. Decision Criteria

```text
Is the extra behaviour a business rule?
├─ yes → it belongs in the entity / use case. No decorator. Stop.
└─ no  → Does the framework's middleware / interceptor / pipeline cover it?
         ├─ yes → use that. Stop.
         └─ no  → Is it needed around exactly one function or one implementation?
                  ├─ yes → Is it a few lines?
                  │        ├─ yes → write it inline, or wrap the function. Stop.
                  │        └─ no  → higher-order function or one decorator class.
                  └─ no  (several implementations / call sites need it)
                           → decorator over the shared interface, composed in one place.
```

**Use it when** the same technical behaviour is needed around several implementations of an interface; you need to switch it on and off by configuration; the wrapped component is third-party or must stay free of the concern; or the concern is substantial enough to deserve its own tests.

**Do not use it when** the behaviour is a business rule; one component needs it and a few inline lines do it; the framework pipeline already provides the hook; the interface would have to be invented just to allow wrapping; or the stack of wrappers would make a failure hard to trace.

## 7. Recommended Examples

```ts
// Correct: a function wrapper for a single function.
export function withTiming<A extends unknown[], R>(
  name: string,
  metrics: Metrics,
  fn: (...args: A) => Promise<R>,
): (...args: A) => Promise<R> {
  return async (...args) => {
    const start = performance.now();
    try {
      return await fn(...args);
    } finally {
      metrics.observe(`${name}.duration_ms`, performance.now() - start);
    }
  };
}

const quoteShippingTimed = withTiming('shipping.quote', metrics, quoteShipping);
```

```ts
// Correct: a class decorator over an interface used by several features.
export interface ProductCatalog {
  findById(id: ProductId): Promise<Product | null>;
  listByCategory(categoryId: CategoryId, page: PageRequest): Promise<Page<ProductSummary>>;
}

export class CachingProductCatalog implements ProductCatalog {
  constructor(
    private readonly inner: ProductCatalog,
    private readonly cache: Cache,
    private readonly ttlSeconds = 60,
  ) {}

  async findById(id: ProductId): Promise<Product | null> {
    const key = `product:v1:${id}`;
    const cached = await this.cache.get<Product>(key);
    if (cached) return cached;
    const product = await this.inner.findById(id);
    if (product) await this.cache.set(key, product, this.ttlSeconds);
    return product;
  }

  listByCategory(categoryId: CategoryId, page: PageRequest) {
    return this.inner.listByCategory(categoryId, page);      // not cached: delegates unchanged
  }
}

// Composition root: order visible in one place.
const catalog: ProductCatalog =
  new CachingProductCatalog(new SqlProductCatalog(db), cache);
```

Product descriptions tolerate 60 seconds of staleness, so caching is safe here (DECOR-03). Stock levels used to accept an order are read from the database, not through this cache.

## 8. Anti-Patterns

**The pattern where it was not needed.**

```ts
// Incorrect: an interface and a decorator created to add one log line to one class.
interface OrderPlacer { place(cmd: PlaceOrderCommand): Promise<OrderId>; }

class LoggingOrderPlacer implements OrderPlacer {
  constructor(private readonly inner: OrderPlacer, private readonly log: Logger) {}
  async place(cmd: PlaceOrderCommand): Promise<OrderId> {
    this.log.info('placing order');
    return this.inner.place(cmd);
  }
}
```

One implementation, one extra line, a new interface and a new class. Put the log line in `PlaceOrder.execute`, or log all use cases through the framework's pipeline.

**Business rule in a decorator.**

```ts
// Incorrect
class DiscountingPriceCalculator implements PriceCalculator {
  constructor(private readonly inner: PriceCalculator) {}
  total(order: Order): Money {
    const total = this.inner.total(order);
    return order.customerTier === 'gold' ? total.minusPercent(10) : total;
  }
}
```

Whether gold customers get a discount now depends on DI wiring. Breaks DECOR-04. The discount belongs in the pricing logic itself.

**Unsafe wrapper.**

```ts
// Incorrect
class RetryingPaymentGateway implements PaymentGateway {
  async charge(orderId: OrderId, amount: Money, token: string) {
    return retry(3, () => this.inner.charge(orderId, amount, token));  // no idempotency key
  }
}
```

A timeout after the provider accepted the charge leads to a second charge. Breaks DECOR-03. Retry only with an idempotency key the provider honours.

**Other forms:** a decorator that catches every error and returns `null` (DECOR-05); composition done in three different modules with different orders (DECOR-02); a `SecuredOrderRepository` as the only permission check while jobs inject the plain repository (DECOR-06); five wrappers around one repository.

## 9. Exceptions

- **Fallback decorators.** A decorator whose named purpose is fallback (`FallbackShippingRateProvider` returning table rates when the live API is down) may replace an error with a value. It must log the failure and expose a metric, so the degradation is visible.
- **Framework decorators and annotations.** Syntax such as `@Transactional` or `@Cacheable` is the framework applying this pattern for you. Using it is following the framework; the safety rule DECOR-03 still applies to what you annotate.
- **Defence in depth.** An authorising decorator is fine as an additional layer when the primary check is elsewhere.

Name the rule ID and the reason when deviating; record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] The added behaviour is technical, not a business rule.
- [ ] The framework pipeline, an inline implementation and a function wrapper were considered first.
- [ ] The decorator implements the full interface and changes no contract.
- [ ] Each decorator has exactly one concern.
- [ ] Composition and order are in one place.
- [ ] Caching wraps only reads that tolerate staleness; retry wraps only idempotent operations.
- [ ] No error is swallowed, unless the decorator is a named, logged fallback.
- [ ] No interface was created only to make decoration possible.
