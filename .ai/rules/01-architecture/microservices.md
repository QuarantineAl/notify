# Microservices

> Scope: microservice architecture: what it is, the distributed-systems costs it brings, what counts as a justification, and the rules a service must follow once it exists (data ownership, contracts, communication, failure handling); messaging mechanics are in messaging-and-events.md, resilience in resilience-and-retries.md, deployment in 11-devops-and-delivery.
> Rule ID prefix: `MICRO`
> Related: [architecture-principles](./architecture-principles.md), [modular-monolith](./modular-monolith.md), [architectural-decisions](./architectural-decisions.md), [architectural-boundaries](./architectural-boundaries.md), [messaging-and-events](../06-api-and-integration/messaging-and-events.md), [resilience-and-retries](../10-performance-and-reliability/resilience-and-retries.md), [idempotency](../06-api-and-integration/idempotency.md), [observability](../11-devops-and-delivery/observability.md)

## At a glance

- **MICRO-01** A new service, or starting as microservices, needs an ADR naming the concrete requirement (section 6) a module in the existing deployable cannot meet. Otherwise build a module.
- **MICRO-02** Each service owns its data store. No other service reads or writes it directly; use the owner's API or events.
- **MICRO-03, MICRO-04** Every call to another service has a timeout and a defined failure behaviour. Any operation that may be retried is idempotent.
- **MICRO-05** Service APIs and published events are versioned public contracts: backward compatible, or old and new run side by side until all consumers move.
- **MICRO-06** Every request carries a correlation or trace ID that each service logs and forwards.
- **MICRO-07** A process changing data in several services is designed for partial failure (saga with compensation, or outbox). Make a state change and its event atomic via an outbox.
- **MICRO-08, MICRO-10** Never share domain code (entities, rules, ORM models) through a common library; share contracts and small technical libraries only. Never split services by technical layer or by entity.
- **MICRO-09** Deploying one service never requires deploying another at the same time.

## 1. Purpose

Microservices trade the simplicity of one process for independent deployment, scaling and ownership. The trade is worth it for some systems and ruinous for most that make it early. This file states the costs plainly, defines what a concrete justification is, and gives the rules that keep a set of services from becoming a distributed monolith. It applies when deciding whether to split, and to any project already built from several services.

## 2. Core Principles

- **A microservice is an operational decision before it is a design decision.** Its benefits are about deploying, scaling and owning parts separately. If nobody needs those, the costs buy nothing.
- **The network changes everything.** A function call becomes a request that can be slow, fail, time out, arrive twice or arrive out of order. Every call between services must be designed for all of those.
- **There is no distributed transaction to rely on.** Data that was consistent in one database transaction becomes eventually consistent across services, and the business process must tolerate the gap.
- **Modularity first, distribution second.** A service boundary is a module boundary with a network in it. If the module boundary is not clean in a monolith, the service boundary will be worse. Prove the boundary as a module, then extract.
- **Services are independent or they are pointless.** A service that cannot be deployed, tested and run without coordinating with others gives the costs of both architectures.
- **Extract one at a time, for a reason.** The realistic shape for most organisations is a modular monolith plus a few services extracted where a requirement demanded it.

## 3. Mandatory Rules

**MUST**

- **MICRO-01** Creating a new service, or starting a project as microservices, MUST have a written justification in an ADR that names the concrete requirement a module inside the existing deployable cannot meet (section 6 lists what qualifies), because the costs in section 4 are certain and permanent while the benefits depend entirely on that requirement being real. Without it, build a module.
- **MICRO-02** Each service MUST own its data store, and no other service MUST read or write it directly, because a shared database couples services' schemas and release schedules, which removes independent deployability, and bypasses the owner's invariants. Data is obtained through the owner's API or events.
- **MICRO-03** Every call to another service MUST have a timeout and a defined behaviour for failure (fallback, error to the user, retry with backoff, queue for later), because without one a slow dependency exhausts the caller's resources and one outage cascades through the system. See [resilience-and-retries](../10-performance-and-reliability/resilience-and-retries.md).
- **MICRO-04** Any operation another service or a message consumer may retry MUST be idempotent, because networks and brokers deliver duplicates and a non-idempotent handler will charge twice or ship twice. See [idempotency](../06-api-and-integration/idempotency.md).
- **MICRO-05** A service's API and published events MUST be treated as versioned public contracts: changes are backward compatible, or old and new versions run side by side until every consumer has moved, because consumers deploy on their own schedule. See [api-versioning](../06-api-and-integration/api-versioning.md).
- **MICRO-06** Every request MUST carry a correlation or trace ID that each service logs and forwards, because without it a failure spanning services cannot be followed. See [observability](../11-devops-and-delivery/observability.md) and [logging](../07-quality-and-maintainability/logging.md).
- **MICRO-07** A business process that changes data in more than one service MUST be designed explicitly for partial failure (a saga with compensating actions, or an outbox with reliable event delivery), because there is no transaction to roll both back. A state change and the event announcing it MUST be made atomic through an outbox or equivalent, or one will eventually happen without the other. See [messaging-and-events](../06-api-and-integration/messaging-and-events.md).

**MUST NOT**

- **MICRO-08** Services MUST NOT share domain code through a common library (entities, business rules, ORM models), because every change to that library forces coordinated releases. Share contracts (schemas, generated clients) and small technical libraries (logging, tracing setup) only.
- **MICRO-09** A deployment of one service MUST NOT require deploying another at the same time, because lock-step releases are the defining sign of a distributed monolith. If two services must always be released together, merge them or fix the contract.
- **MICRO-10** You MUST NOT split a service along technical layers (an "API service", a "business service", a "data service") or by entity (an "order-line service"), because every feature then spans all of them and each request becomes a chain of network calls.

**SHOULD**

- A service SHOULD correspond to a bounded context or business capability and be owned by one team.
- Services SHOULD prefer asynchronous events for things that have happened and synchronous calls only when the caller needs the answer now.
- A service SHOULD keep local copies of the data it needs from others, updated from events, in preference to calling them on every request.
- Synchronous call chains SHOULD be at most two hops deep.
- Each service SHOULD be runnable and testable locally with its dependencies replaced by fakes or contract stubs ([integration-testing](../09-testing/integration-testing.md)).
- Inside, each service SHOULD use whatever architecture its complexity needs; a small service is often plain layered.

**SHOULD NOT**

- You SHOULD NOT extract a service whose boundaries are still changing; stabilise it as a module first.
- You SHOULD NOT create "nano-services" that have one endpoint and no data of their own.
- You SHOULD NOT introduce microservices in a team that lacks automated deployment, centralised logging and monitoring; build those first.

**MAY**

- Services MAY use different languages or data stores when a requirement justifies it. Variety has its own cost; the default is one stack.

## 4. Responsibilities

### What it is

A system composed of small, independently deployable services, each built around a business capability, owning its data, and communicating over the network through APIs and messages.

### What it costs

State these in the ADR; every one applies to every system that adopts microservices.

| Cost | What it means in practice |
| --- | --- |
| **Network unreliability** | Every inter-service call needs timeouts, retries, circuit breaking and a failure path. Latency adds up across hops. |
| **No cross-service transactions** | "Place order and charge payment" can half-succeed. You need sagas, compensation, outbox, idempotency and reconciliation. |
| **Eventual consistency** | Users can see stale data (order placed, not yet in the list). Product behaviour and UI must be designed for it. |
| **Operational load** | N pipelines, N deployments, N sets of configuration and secrets, service discovery, a gateway, a broker, container orchestration. |
| **Observability becomes mandatory** | A stack trace no longer shows the whole story. Distributed tracing, central logs and per-service dashboards are required to debug anything. |
| **Testing gets harder** | End-to-end tests need many services running. Contract tests are needed to change APIs safely. |
| **Contract and version management** | Every API or event change is a compatibility exercise across teams. |
| **Data duplication and reporting** | No joins across services. Queries spanning services need API composition or replicated read models; reporting needs a data pipeline. |
| **Local development** | Running the system on a laptop takes orchestration, stubs or a shared environment. |
| **Security surface** | Service-to-service authentication, network policy and secrets for each service. |
| **Refactoring across boundaries** | Moving a responsibility between services is a migration project, not a rename. Wrong boundaries are very expensive. |
| **People** | Needs enough engineers to own services and operate the platform. A small team spends its time on plumbing. |

### When to use it

Only when at least one concrete requirement in section 6 is present and a module cannot meet it.

### When not to use it

- New products whose domain and boundaries are still being discovered.
- One team, or a few people. Team autonomy is the main benefit; one team gains none.
- To get "clean code" or "modularity". Those come from a modular monolith.
- Because of expected future scale without numbers. A monolith scales horizontally a long way.
- When the organisation cannot yet operate them (no automated delivery, no monitoring).

## 5. Implementation Guidelines

### Folder structure

One repository per service, or a monorepo with strict per-service folders. Either way, each service is self-contained:

```text
services/
├─ orders/
│  ├─ src/                    # internal architecture as its complexity needs
│  │  ├─ api/                 # HTTP controllers, message consumers
│  │  ├─ application/
│  │  ├─ domain/
│  │  └─ infrastructure/      # own DB access, clients for other services, outbox
│  ├─ contracts/              # OpenAPI / event schemas this service PUBLISHES
│  ├─ migrations/             # this service's database only
│  ├─ test/
│  ├─ Dockerfile
│  └─ README.md               # purpose, owner, dependencies, how to run
├─ payments/
└─ shipping/
libs/                         # technical only: logging/tracing setup, generated clients
```

There is no shared `domain` or `models` library (MICRO-08).

### Boundaries and dependency direction

- The boundary is the service's published contract: its API and its event schemas. Everything else is private.
- Dependencies between services follow the same rule as modules: acyclic, with upstream services unaware of downstream ones ([dependency-management](./dependency-management.md)). `orders` publishes `OrderPlaced`; `shipping` and `invoicing` consume it; `orders` does not call them.
- A consumer protects itself from a provider's model with an adapter that translates the provider's contract into its own terms (an anti-corruption layer; see [domain-driven-design](./domain-driven-design.md)).

### Communication between services

| Need | Mechanism | Notes |
| --- | --- | --- |
| Caller needs an answer now (price, authorisation) | Synchronous request (HTTP/gRPC) | Timeout, bounded retries on idempotent calls, circuit breaker, fallback. Caller's availability now depends on the callee's. |
| Something happened that others may care about | Asynchronous event via broker | Published through an outbox. Consumers idempotent. Publisher does not know consumers. |
| Ask another service to do work, result not needed immediately | Asynchronous command/queue | Retries and a dead-letter queue. |
| Client needs data from several services | API gateway or backend-for-frontend composition, or a read model built from events | Avoid deep synchronous fan-out. |

Full treatment: [messaging-and-events](../06-api-and-integration/messaging-and-events.md), [external-integrations](../06-api-and-integration/external-integrations.md).

### Extracting a service from a modular monolith

1. Confirm the justification and write the ADR (MICRO-01).
2. Make the module boundary clean first: public API only, no shared tables, no cross-module transactions, events for reactions ([modular-monolith](./modular-monolith.md)).
3. Separate the data: move the module's tables to its own schema, remove foreign keys and joins that cross the boundary.
4. Replace in-process calls with a client behind the same interface; make them tolerate failure (MICRO-03, MICRO-04).
5. Replace in-process events with brokered events through an outbox (MICRO-07).
6. Put delivery, logging, tracing and alerts in place for the new service.
7. Deploy it alongside the monolith, switch traffic gradually, then delete the module's code from the monolith.

If step 2 is hard, the boundary is wrong or not ready. Stop there; you have improved the monolith at no distributed cost.

## 6. Decision Criteria

What counts as a concrete justification (MICRO-01). At least one must be true, stated with specifics, and not achievable as a module:

- **Independent scaling with evidence.** One capability has a load profile so different (numbers stated) that scaling the whole application for it is wasteful or impossible.
- **Team autonomy at scale.** Several teams are blocked by one release train and merge queue, and module boundaries plus better pipelines have not solved it.
- **Hard isolation.** A regulatory, security or reliability requirement that a part run separately (card data scope, a component that must not take the rest down, tenant isolation).
- **A technology the capability truly requires** that cannot live in the main application's runtime (a model-serving stack, a legacy system).
- **Different availability or release cadence** that is a business requirement (the checkout must stay up while the back office is redeployed many times a day).
- **Integrating an existing separate system** that is already a service.

What does not count: "it's best practice", "for scalability" with no numbers, "to enforce boundaries", "to use a new technology", "big companies do it", "the module is large".

The decision tree is at [Should I create a separate microservice?](./architectural-decisions.md#should-i-create-a-separate-microservice).

## 7. Recommended Examples

Placing an order across `orders` and `payments` services with an outbox and an idempotent consumer:

```ts
// Correct
// orders service: state change and event stored atomically (MICRO-07)
async function placeOrder(command: PlaceOrderCommand): Promise<{ orderId: string }> {
  const order = Order.place(command.customerId, command.lines);     // status: 'pending_payment'
  await db.transaction(async (tx) => {
    await orderRepository.save(order, tx);
    await outbox.add(tx, {
      type: 'orders.order-placed.v1',
      key: order.id,
      payload: { orderId: order.id, customerId: order.customerId, total: order.total.toJSON() },
    });
  });
  return { orderId: order.id };   // a relay process publishes outbox rows to the broker
}

// payments service: idempotent consumer (MICRO-04)
async function onOrderPlaced(message: Message<OrderPlacedV1>): Promise<void> {
  const { orderId, total } = message.payload;
  if (await paymentRepository.existsForOrder(orderId)) return;      // duplicate delivery: nothing to do
  const result = await paymentProvider.charge({ idempotencyKey: orderId, amount: total });
  await db.transaction(async (tx) => {
    await paymentRepository.save(Payment.fromResult(orderId, result), tx);
    await outbox.add(tx, { type: result.succeeded ? 'payments.payment-captured.v1' : 'payments.payment-failed.v1', key: orderId, payload: { orderId } });
  });
}

// orders service: reacts to the outcome; failure path is a compensating action
async function onPaymentFailed(message: Message<PaymentFailedV1>): Promise<void> {
  const order = await orderRepository.getById(message.payload.orderId);
  order.cancelBecausePaymentFailed();                                // safe to repeat
  await orderRepository.save(order);
}
```

A synchronous call with its failure behaviour defined (MICRO-03, MICRO-06):

```ts
// Correct
async function getShippingQuote(orderId: string, address: Address, ctx: RequestContext): Promise<ShippingQuote> {
  try {
    return await shippingClient.quote({ orderId, address }, { timeoutMs: 800, headers: ctx.traceHeaders() });
  } catch (error) {
    if (isTimeoutOrUnavailable(error)) return ShippingQuote.standardFallback(address.country);
    throw error;
  }
}
```

In the monolith the first example is one function and one transaction. That difference is the cost in section 4, made visible.

## 8. Anti-Patterns

- **Distributed monolith.** Services that share a database, must be deployed together, or call each other in long synchronous chains. All the operational cost, none of the independence (MICRO-02, MICRO-09).
- **Shared database "for now".** Two services reading the same `orders` table. The schema is now a public contract nobody versions.
- **Shared domain library (MICRO-08).** `@shop/domain` with `Order`, `Customer` and validation rules imported by six services. One change, six releases.
- **Entity services / layer services (MICRO-10).** `customer-service`, `order-service`, `order-line-service` exposing CRUD, with business logic in an "orchestrator". A database with HTTP in front.
- **Chatty calls.** Rendering one page makes thirty calls between services, or a loop calls another service per item. Batch, or keep a local read model.
- **Synchronous chain.** `gateway → orders → pricing → catalog → inventory`. Availability multiplies down; latency adds up. One slow service stalls all.
- **Dual write.**

```ts
// Incorrect: no atomicity between the write and the publish (MICRO-07)
await orderRepository.save(order);
await broker.publish('orders.order-placed.v1', payload);   // process dies here → order exists, nobody knows
```

- **Call with no timeout or failure path (MICRO-03).**

```ts
// Incorrect
const quote = await fetch(`${SHIPPING_URL}/quotes`, { method: 'POST', body }).then((r) => r.json());
```

- **Microservices first.** A new product split into eight services by a team of four before the first customer. Boundaries are guesses; every correction is a cross-service migration.
- **Breaking contract change.** Renaming an event field in place because "we control all consumers" (MICRO-05).

## 9. Exceptions

- **Existing microservice systems.** MICRO-01 governs new services. In a system already built this way, follow its conventions (ARCH-01 in [architecture-principles](./architecture-principles.md)); MICRO-02 to MICRO-10 apply to all new work. If an existing service is too small or too coupled, propose merging it; that is a legitimate outcome.
- **Operational components that are not business microservices.** A separately deployed worker running the same codebase, a scheduled job container, a static front end, a managed third-party service. Deploying the same modular monolith in several roles (web, worker) is not microservices and needs no MICRO-01 justification.
- **Backend-for-frontend and gateways** hold no business data and are exempt from MICRO-02; they must hold no business rules either.
- **Shared read replicas or data warehouses** fed by each service's published data are permitted for analytics; they are not a path for services to read each other's operational data.

Deviations from MICRO-02 to MICRO-07 are data-integrity and correctness risks; they need an ADR with an end date.

## 10. Verification Checklist

- [ ] For a new service: an ADR names the specific requirement from section 6 and why a module cannot meet it (MICRO-01).
- [ ] The service reads and writes only its own data store; no connection string to another service's database exists in its configuration (MICRO-02).
- [ ] Every outbound call added has a timeout and a coded failure path (MICRO-03).
- [ ] Every new message handler and retryable endpoint is idempotent, with a test that delivers the same message twice (MICRO-04).
- [ ] No API or event contract changed incompatibly; new versions sit beside old ones (MICRO-05).
- [ ] Trace/correlation IDs are read from inbound requests and messages and forwarded on outbound ones (MICRO-06).
- [ ] No code writes to the database and publishes to the broker as two independent steps; multi-service processes have a defined compensation path (MICRO-07).
- [ ] No domain types are imported from a shared library (MICRO-08).
- [ ] The change can be deployed without deploying another service at the same moment (MICRO-09).
