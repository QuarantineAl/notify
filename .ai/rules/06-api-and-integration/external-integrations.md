# External Integrations

> Scope: how the application calls systems it does not control (payment, shipping, email, tax, identity providers, partner APIs): one adapter per provider, translation at the edge, mandatory timeouts, testing; retries and circuit breakers are owned by resilience-and-retries.md and incoming provider calls by webhooks.md.
> Rule ID prefix: `EXTINT`
> Related: [resilience-and-retries](../10-performance-and-reliability/resilience-and-retries.md), [adapter-pattern](../04-design-patterns/adapter-pattern.md), [interfaces-and-abstractions](../03-components-and-responsibilities/interfaces-and-abstractions.md), [idempotency](./idempotency.md), [webhooks](./webhooks.md), [error-handling](../07-quality-and-maintainability/error-handling.md), [logging](../07-quality-and-maintainability/logging.md), [secrets-management](../08-security/secrets-management.md), [input-validation](../08-security/input-validation.md), [mocking-and-test-doubles](../09-testing/mocking-and-test-doubles.md), [dependency-management](../01-architecture/dependency-management.md)

## At a glance

- **EXTINT-01, EXTINT-09** All calls to one provider go through one application-owned adapter. No provider SDK types, DTOs, enums or exceptions outside it: not in use cases, entities, controllers or API responses.
- **EXTINT-02** Every outgoing call has an explicit connection timeout and total (or read) timeout, set for that call and shorter than the caller's deadline.
- **EXTINT-03, EXTINT-04** Validate the provider's response shape before mapping. Translate responses and errors into application types: business outcomes as values or domain errors, technical failures as retryable-flagged infrastructure errors with the cause.
- **EXTINT-05** Make state-changing calls that may be retried retry-safe with a persisted idempotency key, as idempotency defines.
- **EXTINT-06** Credentials, base URLs and per-environment settings come from configuration and the secrets store, never source code. Never use production credentials outside production.
- **EXTINT-07** Log failed calls with the fields logging requires. Never log whole requests or responses.
- **EXTINT-08** Tests never call a provider's production system, and the default suite never depends on a real external system being reachable.
- **EXTINT-10, EXTINT-11** No remote call while holding a database transaction or lock unless the project decided so for that case. Never call a URL taken from user input without the input-validation (SSRF) controls.
- **EXTINT-12** Never hand-write retries, backoff or circuit breaking per adapter. Use the project's shared resilience policy.
- **Default:** A concrete adapter class with business-level methods. Add an interface (port) only for a second provider, a Clean/Hexagonal module, or tests that cannot stub the class.

## 1. Purpose

An external system is slow sometimes, down sometimes, changes its API on its own schedule, and models the world in its own terms. This file keeps all of that at the edge of the application: one place per provider that speaks the provider's language and protects the rest of the code from its failures and its vocabulary. It applies to every outgoing call to a system the team does not deploy, including other teams' services.

## 2. Core Principles

- **The provider's model stops at the adapter.** Their field names, status codes, error formats and SDK types are translated into the application's own terms in one place. This is an anti-corruption layer: without it, the provider's concepts leak into business code, and replacing or upgrading the provider means editing everything.
- **Every remote call can fail, hang or lie.** It may time out, return an error, return success with an error inside, or return a shape nobody documented. The adapter plans for each.
- **A call without a timeout is a bug waiting for an outage.** One hung dependency holds threads and connections until the whole application stops answering.
- **The application asks for what it needs, in its own words.** The interface is `capture this payment`, not `POST /v3/charges`. Business code does not know which provider is behind it.
- **You do not control their uptime, only your reaction.** Decide for each integration what the application does when the provider is unavailable.

## 3. Mandatory Rules

**MUST**

- **EXTINT-01** All communication with one external provider MUST go through one adapter (a class or small module) owned by the application. No other code calls the provider's API or SDK. A provider change, outage workaround or credential change is then made in one place.
- **EXTINT-02** Every outgoing call MUST have an explicit timeout: a connection timeout and a total (or read) timeout, set deliberately for that call and shorter than the caller's own deadline. Library defaults are often infinite or minutes long, and a hung provider then exhausts the application's threads and connections.
- **EXTINT-03** The adapter MUST translate the provider's responses and errors into the application's own types and error categories: business outcomes as values or domain errors (`declined`), technical failures as infrastructure errors with the cause attached and a retryable flag (see [error-handling](../07-quality-and-maintainability/error-handling.md), ERR-05). Callers must not need to know the provider's status codes.
- **EXTINT-04** The adapter MUST validate the shape of what the provider returns before mapping it, and treat an unexpected shape as an infrastructure error, because providers change payloads without notice and an unvalidated `undefined` fails far from its cause (see [validation](../07-quality-and-maintainability/validation.md), VALID-01).
- **EXTINT-05** Calls that create or change something at the provider and may be retried MUST be made retry-safe as defined in [idempotency](./idempotency.md) (IDEM-06), because a timeout does not tell you whether the provider acted.
- **EXTINT-06** Credentials, base URLs and per-environment settings for a provider MUST come from configuration and the secrets store, never from source code, and production credentials MUST NOT be used outside production, because a credential in source code leaks with the repository and cannot be rotated without a release, and production credentials used elsewhere act on real accounts. See [secrets-management](../08-security/secrets-management.md).
- **EXTINT-07** Failed calls MUST be logged with the fields in [logging](../07-quality-and-maintainability/logging.md) (LOG-06), and requests and responses MUST NOT be logged whole (LOG-13), because provider payloads contain personal and payment data.

**MUST NOT**

- **EXTINT-08** Automated tests MUST NOT call a provider's production system, and the default test suite MUST NOT depend on any real external system being reachable, because tests then fail for reasons unrelated to the code, cost money, or act on real accounts.
- **EXTINT-09** Provider SDK types, DTOs, enums and exceptions MUST NOT appear outside the adapter: not in use case signatures, entities, controllers or API responses. They couple the whole codebase to one vendor's release cycle.
- **EXTINT-10** A remote call MUST NOT be made while holding an open database transaction or lock, unless the project has decided so explicitly for that case, because a slow provider then holds rows and connections and stalls unrelated requests. Do the call before or after the transaction, or through an outbox or job. See [transactions](../05-data-and-persistence/transactions.md).
- **EXTINT-11** A URL to call MUST NOT be taken from user input without the controls in [input-validation](../08-security/input-validation.md), because the server can then be made to call internal systems (SSRF).
- **EXTINT-12** Retries, backoff and circuit breaking MUST NOT be hand-written differently in each adapter. Use the project's shared policy as defined in [resilience-and-retries](../10-performance-and-reliability/resilience-and-retries.md), because ad hoc retry loops retry non-retryable errors, have no backoff and multiply load during an outage.

**SHOULD**

- The adapter SHOULD implement an interface (port) named for the business capability (`PaymentGateway`, `ShippingRateProvider`, `EmailSender`) when the conditions in section 6 hold; otherwise a concrete adapter class with business-level method names is enough.
- Each integration SHOULD have a stated degradation behaviour: fail the request, queue the work for later, use a cached or default answer, or hide the feature.
- Work that does not need the provider's answer to respond to the user (sending email, syncing to a CRM, creating a shipping label) SHOULD run in a background job. See [background-processing](../10-performance-and-reliability/background-processing.md).
- The adapter SHOULD respect the provider's rate limits (honour `Retry-After`, limit concurrency) and reuse connections.
- The provider's API version SHOULD be pinned explicitly where the provider supports it, and upgrades made deliberately.
- Correlation IDs SHOULD be sent to the provider when it accepts a reference field, and the provider's request ID SHOULD be recorded.
- Provider identifiers SHOULD be stored beside the application's own (`providerReference`), never used as the application's primary key.
- Each adapter SHOULD have tests against recorded or stubbed provider responses, including error and malformed cases, and, where the provider offers a sandbox, a small separate suite that runs against it on demand or on a schedule.

**SHOULD NOT**

- A project SHOULD NOT build a generic "integration framework", plugin system or provider-agnostic abstraction for a capability that has one provider and no plan for a second.
- The adapter's interface SHOULD NOT mirror the provider's API one to one; expose only the operations the application uses, in its terms.
- Business rules SHOULD NOT live in the adapter. It translates and transports.
- The application SHOULD NOT poll a provider in a tight loop where the provider offers webhooks.

**MAY**

- The adapter MAY use the provider's official SDK internally instead of raw HTTP.
- A small project MAY keep the adapter as a single file without an interface (section 6).
- Results that change rarely (tax rates, shipping zones) MAY be cached, following [caching](../05-data-and-persistence/caching.md).

## 4. Responsibilities

| The adapter does | The adapter does not (and who does) |
| --- | --- |
| Build the provider request from application types | Decide whether to charge, ship or notify → use case |
| Authenticate; set timeouts; send idempotency keys | Define retry and circuit-breaker policy → [resilience-and-retries](../10-performance-and-reliability/resilience-and-retries.md), applied around the adapter |
| Validate and map the response to application types | Hold business state → entities and repositories |
| Translate provider errors to application error categories | Translate errors to HTTP for our own clients → central error handler |
| Log failed calls with safe fields | Receive the provider's callbacks → [webhooks](./webhooks.md) (it may share mapping code with the adapter) |
| Hide the SDK and the provider's vocabulary | Store secrets → secrets store |

**Dependencies.** Use cases depend on the port (or the adapter's business-level interface). The adapter depends on the HTTP client or SDK, configuration, and the application's types. Nothing in the domain depends on the adapter. In a layered project the adapter lives in the infrastructure or integrations folder; see [dependency-management](../01-architecture/dependency-management.md).

```text
src/
  payments/
    application/
      capture-order-payment.ts        # use case; knows PaymentGateway only
      ports/payment-gateway.ts        # the capability, in the application's words
    infrastructure/
      acme-pay/
        acme-pay-gateway.ts           # the adapter: the only code that talks to AcmePay
        acme-pay-mapper.ts            # provider payload ⇄ application types
        acme-pay-schemas.ts           # shape checks for provider responses
        acme-pay-config.ts            # base URL, timeouts, API version (secrets from the store)
      fake-payment-gateway.ts         # in-memory fake for tests and local development
```

## 5. Implementation Guidelines

**Design the interface from the use case.** Write the calls the application needs (`authorize`, `capture`, `refund`) with the application's types (`Money`, `PaymentId`). Then implement them for the provider. Do not start from the provider's documentation and wrap each endpoint.

**Model outcomes explicitly.** Distinguish three results for every call:

| Result | Example | Representation |
| --- | --- | --- |
| Success | Payment captured | Return value |
| Business refusal by the provider | Card declined, address not serviceable | Return value the caller branches on, or a domain error |
| Technical failure | Timeout, 5xx, malformed response, auth failure | Infrastructure error, `retryable` set, cause attached |

A timeout on a state-changing call is an **unknown** outcome, not a failure: the provider may have acted. Resolve it by retrying with the same idempotency key or by querying the provider for the operation's status, and never by assuming it did not happen.

**Timeouts.** Set per call type: a few seconds for interactive calls in a user request, longer for batch calls in a job. The total time including retries must fit inside the caller's deadline. Timeout values are configuration.

**Resilience.** Wrap the adapter with the shared retry and circuit-breaker policy. Only retry what is safe: reads, and writes that carry an idempotency key. Policy, backoff and breaker thresholds are in [resilience-and-retries](../10-performance-and-reliability/resilience-and-retries.md).

**Order of operations with the database.** Typical safe sequence for "capture payment for an order": (1) in a transaction, record the intent with the idempotency key and commit; (2) call the provider; (3) in a second transaction, record the outcome. A crash between steps leaves a recorded intent that a retry or reconciliation job completes. For calls that need not be synchronous, write an outbox row or enqueue a job in step 1 instead (see [messaging-and-events](./messaging-and-events.md)).

**Reconciliation.** For money and stock, do not rely on every call and webhook arriving. Run a periodic job that compares the application's records with the provider's and repairs or reports differences.

**Testing.** Unit-test use cases with an in-memory fake of the port. Test the adapter against stubbed HTTP responses captured from the provider (success, each business refusal, 4xx, 5xx, timeout, malformed body). Keep sandbox tests in a separate, opt-in suite. See [mocking-and-test-doubles](../09-testing/mocking-and-test-doubles.md) and [integration-testing](../09-testing/integration-testing.md).

**Local development.** The fake (or the provider's sandbox) is the default locally, selected by configuration, so the application runs without production access.

## 6. Decision Criteria

```text
Do I need an interface (port) in front of the adapter?
├─ Is there, or will there concretely be, more than one provider for this capability
│  (two carriers, a payment provider per country)?                         → yes, interface.
├─ Does the project use Clean/Hexagonal architecture in this module, so the
│  application layer must not depend on infrastructure?                    → yes, interface.
├─ Do use-case tests need a fake because the language or test tools cannot
│  substitute a concrete class easily?                                     → yes, interface.
└─ None of these (small project, one provider, tests can stub the class)   → a concrete adapter class
                                                                             with business-level methods. Stop.
```

Either way the adapter exists (EXTINT-01) and the provider's types stay inside it (EXTINT-09). The interface is the optional part, not the adapter. The general decision is in [architectural-decisions](../01-architecture/architectural-decisions.md) and [interfaces-and-abstractions](../03-components-and-responsibilities/interfaces-and-abstractions.md).

```text
Synchronous call in the request, or background job?
├─ Does the user's response depend on the provider's answer (payment authorisation,
│  live shipping quote)?                    → synchronous, short timeout, clear failure message.
└─ Otherwise (email, label creation, CRM sync, analytics) → job or outbox; the request does not wait.
```

```text
What happens when the provider is down?
├─ The operation cannot proceed without it (payment)   → fail fast with 503; tell the user to retry.
├─ It can be done later (email, sync)                  → queue and retry.
├─ A slightly stale answer is acceptable (rates, tax)  → serve cached value, flag as estimated.
└─ The feature is optional (recommendations)           → hide it; log at WARN.
```

## 7. Recommended Examples

```ts
// Correct: the capability in the application's words. No provider type appears here (EXTINT-09).
export interface PaymentGateway {
  capture(input: { providerReference: string; amount: Money; idempotencyKey: string }): Promise<CaptureOutcome>;
}

export type CaptureOutcome =
  | { status: 'captured'; providerReference: string; capturedAt: Date }
  | { status: 'declined'; reason: 'insufficient_funds' | 'card_expired' | 'suspected_fraud' | 'other' };
```

```ts
// Correct: one adapter. Timeout, idempotency key, response validation, translation of outcomes and errors.
export class AcmePayGateway implements PaymentGateway {
  constructor(private readonly http: HttpClient, private readonly config: AcmePayConfig) {}

  async capture(input: { providerReference: string; amount: Money; idempotencyKey: string }): Promise<CaptureOutcome> {
    let response: HttpResponse;
    try {
      response = await this.http.post(`${this.config.baseUrl}/v3/charges/${input.providerReference}/capture`, {
        headers: {
          Authorization: `Bearer ${this.config.apiKey}`,            // from the secrets store (EXTINT-06)
          'Idempotency-Key': input.idempotencyKey,                  // same key on every retry (EXTINT-05)
          'AcmePay-Version': this.config.apiVersion,
        },
        body: { amount: input.amount.amountMinor, currency: input.amount.currency.toLowerCase() },
        connectTimeoutMs: this.config.connectTimeoutMs,             // explicit (EXTINT-02)
        timeoutMs: this.config.captureTimeoutMs,
      });
    } catch (error) {
      throw this.unavailable('capture', input.providerReference, error, { retryable: true });
    }

    if (response.status === 402) {
      return { status: 'declined', reason: toDeclineReason(response.body) };   // business outcome, not an exception
    }
    if (response.status >= 500 || response.status === 429) {
      throw this.unavailable('capture', input.providerReference, undefined, { retryable: true, status: response.status });
    }
    if (response.status >= 400) {
      throw this.rejected('capture', input.providerReference, response);        // our bug or bad config: not retryable
    }

    const parsed = acmePayChargeSchema.safeParse(response.body);                // validate before mapping (EXTINT-04)
    if (!parsed.success) {
      throw new InfrastructureError('payment_gateway.unexpected_response',
        'Payment provider returned an unexpected response.', { operation: 'capture' });
    }
    return { status: 'captured', providerReference: parsed.data.id, capturedAt: new Date(parsed.data.captured_at * 1000) };
  }
}
```

```ts
// Correct: the provider call is outside the database transaction (EXTINT-10); the unknown outcome is resolvable.
class CaptureOrderPayment {
  async execute(orderId: OrderId): Promise<void> {
    const payment = await this.payments.getByOrder(orderId);                    // holds captureKey, saved at creation
    if (payment.isCaptured) return;

    const outcome = await this.paymentGateway.capture({
      providerReference: payment.providerReference, amount: payment.amount, idempotencyKey: payment.captureKey,
    });

    await this.unitOfWork.run(async (tx) => {
      payment.recordCapture(outcome, this.clock.now());
      await this.payments.save(tx, payment);
    });
  }
}
```

If the process dies after the provider call, running the use case again sends the same key; the provider returns the original result and the outcome is recorded.

## 8. Anti-Patterns

```ts
// Incorrect: provider SDK used straight from a use case; SDK types leak; no timeout; call inside a transaction;
// provider errors unhandled (EXTINT-01, 02, 03, 09, 10).
import AcmePay, { Charge } from 'acme-pay-sdk';

class PlaceOrder {
  async execute(command: PlaceOrderCommand): Promise<Charge> {
    return this.db.transaction(async (tx) => {
      const order = await tx.orders.insert(command);
      const charge = await new AcmePay(process.env.ACME_KEY!).charges.create({
        amount: order.total * 100, currency: 'eur', source: command.cardToken,
      });
      if (charge.status !== 'succeeded') throw new Error(charge.failure_message ?? 'failed');
      return charge;
    });
  }
}
```

A slow provider now holds a database transaction open; a second provider means rewriting the use case; the API response exposes the provider's object.

```ts
// Incorrect: hand-rolled retry in the adapter (EXTINT-12, IDEM-06). No backoff, retries a declined card,
// and without an idempotency key may capture three times.
for (let attempt = 0; attempt < 3; attempt++) {
  try { return await this.http.post(url, body); } catch { /* try again */ }
}
```

Other anti-patterns:

- **Pass-through wrapper.** An "adapter" whose methods and types are the provider's, renamed. It isolates nothing.
- **Provider vocabulary in the domain.** `order.acmePayChargeStatus === 'requires_action'` in business rules.
- **Timeout treated as failure.** Marking a payment failed after a timeout and letting the customer pay again, while the first capture succeeded.
- **Treating 200 as success.** Not checking the body of a provider that reports errors inside a 200.
- **Tests that hit the real thing.** A CI run that sends real emails or creates real shipments (EXTINT-08).
- **Shared production key in development.** One leaked laptop away from an incident (EXTINT-06).
- **One abstraction to rule them all.** A generic `ExternalServiceClient<TRequest, TResponse>` with a plugin registry, for two integrations.
- **Speculative multi-provider layer.** `PaymentProviderFactory`, strategy selection and configuration for providers that do not exist.
- **Logging the payload.** Full request and response bodies at DEBUG, with card and address data.
- **No answer for "provider down".** Discovered during the outage.

## 9. Exceptions

- **Infrastructure the framework already abstracts** (database driver, cache, the framework's mail or storage facade) does not need another adapter on top; the framework's abstraction is the adapter. Timeouts still apply.
- **One-off scripts and migrations** may call a provider's SDK directly; they are not application code. Use non-production credentials unless the script's purpose requires otherwise.
- **Deliberate call inside a transaction.** Allowed when the call is fast, bounded by a short timeout, and consistency truly requires it; state the reason in a comment and record it per EXTINT-10.
- **Provider-specific features with no general meaning** (a provider's hosted checkout page) may be exposed through a provider-named method on the adapter, as long as SDK types still do not leak.
- **Streaming or long-lived connections** (server-sent events, sockets) use idle and heartbeat timeouts in place of a total timeout.

When deviating, name the rule ID and the reason in the change description, and record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] Only the adapter imports the provider's SDK or calls its URLs; a search for the SDK package name finds no other importer.
- [ ] No provider type, enum or exception appears in use cases, entities, controllers or API contracts.
- [ ] Every outgoing call sets connection and total timeouts from configuration.
- [ ] Each call distinguishes success, business refusal and technical failure, and maps them to application types and error categories with the cause attached.
- [ ] Provider responses are shape-checked before mapping.
- [ ] State-changing calls send a persisted idempotency key; a timeout is handled as an unknown outcome.
- [ ] No provider call runs inside an open database transaction (or the exception is recorded).
- [ ] Retries and circuit breaking use the shared policy, not a local loop.
- [ ] Credentials and URLs come from configuration and the secrets store; nothing is hard-coded.
- [ ] Failures are logged with provider, operation, status, duration and attempt; no payloads or secrets are logged.
- [ ] Tests cover success, refusal, 4xx, 5xx, timeout and malformed response using stubs or a fake; no test calls production.
- [ ] The behaviour when the provider is unavailable is defined and implemented.
- [ ] No interface, factory or multi-provider layer was added without one of the reasons in section 6.
