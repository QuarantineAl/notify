# Adapter Pattern

> Scope: wrapping an external system, SDK or legacy API so the rest of the code depends on an interface shaped by the application (Adapter, including the anti-corruption layer idea). How to integrate with external services (timeouts, retries, contracts) is in external-integrations; Ports and Adapters as an architecture is in clean-architecture.
> Rule ID prefix: `ADAPT`
> Related: [external-integrations](../06-api-and-integration/external-integrations.md), [clean-architecture](../01-architecture/clean-architecture.md), [interfaces-and-abstractions](../03-components-and-responsibilities/interfaces-and-abstractions.md), [pattern-selection](./pattern-selection.md), [resilience-and-retries](../10-performance-and-reliability/resilience-and-retries.md), [mocking-and-test-doubles](../09-testing/mocking-and-test-doubles.md)

## At a glance

- **ADAPT-01, ADAPT-06** Express the adapter interface only in application types (`Money`, `OrderId`, `ChargeResult`), never vendor types. Expose only what a use case calls, not everything the vendor offers.
- **ADAPT-02** Translate external errors into application error types (`PaymentDeclined`, `PaymentProviderUnavailableError`), keeping the original as the cause.
- **ADAPT-03** All use of a given external SDK or API goes through its adapter (or, in the simple form, its single wrapper module).
- **ADAPT-04** Validate or defensively map external responses before returning them. An unexpected `null` or status fails at the boundary with a clear error.
- **ADAPT-05** No business rules in an adapter (free shipping, when to refund). It translates; the use case decides.
- **ADAPT-07** Never wrap the project's own code, the standard library or the framework's core abstractions in adapters "to stay independent" (narrow exceptions in section 9).

## 1. Purpose

**Problem it solves.** Your code needs something from a system you do not control: a payment provider, a carrier's shipping API, an email service, a legacy ERP. That system has its own types, names, error codes and versioning. If business code uses those directly, the vendor's model spreads through the codebase, use cases cannot be tested without the vendor, and a vendor change or replacement touches every feature.

**Simplest alternative.** Call the SDK directly, from one function in one file, and have everyone call that function. For a single trivial use (one call to send one kind of email in a small project) this is enough, and it already gives you the main benefit: one place to change.

An adapter goes one step further: the application defines the interface it wants (`PaymentGateway`), in its own terms, and the adapter implements it by translating to and from the vendor.

## 2. Core Principles

- **The application defines the interface; the vendor does not.** `PaymentGateway.charge(orderId, amount, token)` is shaped by what placing an order needs. It does not mirror the vendor's forty endpoints.
- **Translation happens at the edge, completely.** Vendor types, status strings and exceptions stop at the adapter. Inside, there are only the application's types and errors.
- **An adapter translates; it does not decide.** No business rules. If the adapter is deciding whether an order qualifies for something, that logic is in the wrong place.
- **An external boundary is a real reason for an interface with one implementation.** The second implementation is the fake used in tests, and the boundary pays for itself the first time the vendor changes its SDK.
- **Do not adapt what you own or what is already stable and neutral.** Wrapping your own classes, the standard library or the framework is indirection with no boundary behind it.

## 3. Mandatory Rules

**MUST**

- **ADAPT-01** An adapter's interface MUST be expressed only in the application's own types (`Money`, `OrderId`, `ChargeResult`), because a single vendor type in the signature (`Stripe.PaymentIntent`) makes every caller depend on the vendor and defeats the adapter. Same constraint as EXTINT-09 in [external-integrations](../06-api-and-integration/external-integrations.md).
- **ADAPT-02** An adapter MUST translate the external system's errors into the application's error types (`PaymentDeclined`, `PaymentProviderUnavailableError`), keeping the original error as the cause, because callers must be able to handle a declined card differently from an outage without knowing vendor error codes. Error categories are owned by [error-handling](../07-quality-and-maintainability/error-handling.md). Same constraint as EXTINT-03 in [external-integrations](../06-api-and-integration/external-integrations.md).
- **ADAPT-03** All use of a given external SDK or API MUST go through its adapter (or, in the simple form, its single wrapper module), because one stray direct call is enough to make a vendor upgrade a codebase-wide search. Same constraint as EXTINT-01 in [external-integrations](../06-api-and-integration/external-integrations.md).
- **ADAPT-04** An adapter MUST validate or defensively map the data it receives from the external system before returning it, because external responses change without notice and an unexpected `null` or new status string must fail at the boundary with a clear error, not deep inside order processing. Same constraint as EXTINT-04 in [external-integrations](../06-api-and-integration/external-integrations.md).

**MUST NOT**

- **ADAPT-05** An adapter MUST NOT contain business rules (which customers get free shipping, when to refund), because rules hidden in infrastructure are not found, not tested with the domain, and are lost when the vendor is replaced.
- **ADAPT-06** An adapter interface MUST NOT expose operations merely because the vendor offers them, because every exposed operation must be re-implemented by each future adapter and by the test fake. Expose what a use case calls.
- **ADAPT-07** You MUST NOT wrap the project's own code, the language's standard library or the framework's core abstractions in adapters "to stay independent", because there is no external change to isolate and the wrapper removes features while adding a layer to maintain. Narrow exceptions are in section 9.

**SHOULD**

- The interface SHOULD be named for the capability (`PaymentGateway`, `ShippingRateProvider`, `EmailSender`) and the implementation for the vendor (`StripePaymentGateway`).
- An adapter SHOULD be thin: map in, call, map out, map errors. Timeouts and retries follow [resilience-and-retries](../10-performance-and-reliability/resilience-and-retries.md).
- You SHOULD provide an in-memory fake of the interface for tests, and test the real adapter against the vendor's sandbox or recorded responses in integration tests.
- When the application needs a new capability from the vendor, you SHOULD add one method to the interface, not pass the vendor client through.

**SHOULD NOT**

- An adapter SHOULD NOT call another adapter. Combining two external systems is a use case's job.
- You SHOULD NOT design the interface as the lowest common denominator of several vendors you do not use. Shape it for the application and the one vendor you have.

**MAY**

- A small project with one trivial integration MAY use a single wrapper module with exported functions and no interface, as long as ADAPT-03 holds.

## 4. Responsibilities

| The adapter does | The adapter does not (and who does) |
| --- | --- |
| Convert application types to the vendor's request | Decide whether the call should be made (use case) |
| Call the SDK / HTTP API with configured credentials | Read secrets itself from arbitrary places ([secrets-management](../08-security/secrets-management.md), injected config) |
| Convert the response to application types, validating it | Apply business rules to the result (domain / use case) |
| Convert vendor errors to application errors | Decide the user-facing message or HTTP status (error handling at the edge) |
| Log the external failure once, with correlation ID | Persist business state (repository) |

## 5. Implementation Guidelines

1. Write the use case first and note exactly what it needs from the outside: "charge this amount for this order with this token; tell me if it was approved, declined or unknown".
2. Declare that as an interface in the application or domain layer of the feature.
3. Implement it in infrastructure. Keep vendor imports in that file only.
4. Map every vendor status you know to an application value, and make the unknown case explicit (throw or return an `unknown` outcome). Never pass an unmapped vendor string through.
5. Wire the implementation in the composition root / DI configuration.

```text
src/payments/
├─ application/
│  ├─ payment-gateway.ts            # interface + ChargeResult, in application terms
│  └─ capture-payment.ts            # use case, depends on PaymentGateway
└─ infrastructure/
   ├─ stripe-payment-gateway.ts     # adapter: the only file importing the Stripe SDK
   └─ fake-payment-gateway.ts       # in-memory implementation for tests
```

When integrating a legacy or partner system with a poor model, the adapter grows into an anti-corruption layer: a small set of translators that keep the other system's concepts (their "document type 7", their status codes) from entering your model. The rule is the same; there is more mapping.

## 6. Decision Criteria

```text
Is the thing external (another company's API/SDK, another team's service, a legacy system)?
├─ no  → no adapter. Use it directly. Stop.                              (ADAPT-07)
└─ yes → Is it a stable, neutral utility the whole codebase may use
         (a date library, a UUID generator, the ORM per data-access rules)?
         ├─ yes → use it directly; see dependency-management for when to isolate. Stop.
         └─ no  → Is it one trivial call in a small project?
                  ├─ yes → one wrapper function in one module. Stop.
                  └─ no  → adapter: application-shaped interface + vendor implementation
                           + test fake.
```

**Use it when** the external system has its own model that differs from yours; use cases must be testable without it; it can fail in ways the business handles differently; the vendor may change version or be replaced; or several features use it.

**Do not use it when** the dependency is yours; the "adapter" would expose the same types and methods as the thing it wraps; you are adapting between two internal classes that you could simply change; or you are wrapping the framework so the project "does not depend on the framework".

## 7. Recommended Examples

```ts
// Correct: the interface the application wants.
export type ChargeResult =
  | { outcome: 'approved'; providerReference: string }
  | { outcome: 'declined'; reason: DeclineReason };

export interface PaymentGateway {
  charge(orderId: OrderId, amount: Money, cardToken: string): Promise<ChargeResult>;
  refund(providerReference: string, amount: Money): Promise<void>;
}
```

```ts
// Correct: the adapter translates in, out and errors. Vendor types stay inside.
export class StripePaymentGateway implements PaymentGateway {
  constructor(private readonly stripe: StripeClient) {}

  async charge(orderId: OrderId, amount: Money, cardToken: string): Promise<ChargeResult> {
    try {
      const intent = await this.stripe.paymentIntents.create(
        {
          amount: amount.cents,
          currency: amount.currency.toLowerCase(),
          payment_method: cardToken,
          confirm: true,
          metadata: { orderId },
        },
        { idempotencyKey: `charge-${orderId}` },
      );
      if (intent.status === 'succeeded') {
        return { outcome: 'approved', providerReference: intent.id };
      }
      throw new UnexpectedPaymentStatusError(intent.status);       // ADAPT-04: unknown is explicit
    } catch (error) {
      if (isCardError(error)) {
        return { outcome: 'declined', reason: toDeclineReason(error.code) };
      }
      if (isConnectionError(error)) {
        throw new PaymentProviderUnavailableError({ cause: error });
      }
      throw error;
    }
  }

  async refund(providerReference: string, amount: Money): Promise<void> {
    await this.stripe.refunds.create({ payment_intent: providerReference, amount: amount.cents });
  }
}
```

A declined card is an expected business outcome, so it is a return value. An outage is an application error with the vendor error as cause. The idempotency key follows [idempotency](../06-api-and-integration/idempotency.md).

## 8. Anti-Patterns

**The pattern where it was not needed.**

```ts
// Incorrect: adapters around things the project owns or that are already neutral.
interface DateProvider { parse(value: string): Date; format(date: Date): string; }
class DateFnsAdapter implements DateProvider { /* forwards to the date library */ }

interface OrderServiceAdapter { placeOrder(cmd: PlaceOrderCommand): Promise<OrderId>; }
class OrderServiceAdapterImpl implements OrderServiceAdapter {
  constructor(private readonly placeOrderUseCase: PlaceOrder) {}
  placeOrder(cmd: PlaceOrderCommand) { return this.placeOrderUseCase.execute(cmd); }
}
```

The first wraps a pure utility that has no I/O and no reason to be swapped. The second wraps the project's own use case in the same shape. Neither has an external boundary behind it. Breaks ADAPT-07.

**Leaky adapter.**

```ts
// Incorrect
interface PaymentGateway {
  createPaymentIntent(params: Stripe.PaymentIntentCreateParams): Promise<Stripe.PaymentIntent>;
}
```

The interface is the vendor's API with a different name. Callers build Stripe parameters and read Stripe statuses. Breaks ADAPT-01 and ADAPT-06.

**Business rules in the adapter.**

```ts
// Incorrect
async charge(order: Order, cardToken: string) {
  const amount = order.customer.isGold ? order.total.minusPercent(10) : order.total; // pricing rule
  if (order.total.cents > 500_000) await this.fraud.review(order);                   // policy
  …
}
```

Breaks ADAPT-05. The use case computes the amount and decides on fraud review; the adapter charges what it is told.

**Other forms:** a second file that imports the vendor SDK "just for one call" (ADAPT-03); returning `response.data` typed as `any`; mapping every vendor failure to a generic `Error('payment failed')` (ADAPT-02); a "universal" gateway interface with 30 methods copied from the vendor's documentation.

## 9. Exceptions

- **Non-deterministic or environment utilities.** A clock, a random ID generator or the file system MAY sit behind a tiny interface when tests need to control them. This is a test seam, kept to one or two methods.
- **Framework-as-detail modules.** In a Clean Architecture module the project has decided to keep framework-free, framework services used by the domain are reached through ports. That decision is recorded in the project profile; it does not apply to the rest of the codebase.
- **Vendor SDK that is already the abstraction.** If the project uses a library whose whole purpose is to abstract providers (a storage library with pluggable back ends), a second abstraction over it is usually not needed. One wrapper module that configures it is enough.

Name the rule ID and the reason when deviating; record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] What is being adapted is external and has its own model.
- [ ] The interface uses only application types; no vendor type appears in any signature.
- [ ] Vendor imports exist only in the adapter file(s).
- [ ] Every vendor status and error is mapped, and the unknown case fails clearly.
- [ ] The adapter contains no business decisions.
- [ ] Each interface method is called by at least one use case.
- [ ] There is a fake for unit tests and an integration test for the real adapter.
- [ ] No adapter wraps the project's own code or a neutral utility without a stated test-seam reason.
