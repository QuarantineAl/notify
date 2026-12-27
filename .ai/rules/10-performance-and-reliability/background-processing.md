# Background Processing

> Scope: jobs, queues, workers and scheduled tasks: when to use them, idempotent jobs, retries, dead letters and failure handling; cross-service messaging and the outbox pattern are owned by the messaging file, and what to log is owned by the logging file.
> Rule ID prefix: `BGJOB`
> Related: [messaging-and-events](../06-api-and-integration/messaging-and-events.md), [idempotency](../06-api-and-integration/idempotency.md), [resilience-and-retries](./resilience-and-retries.md), [resource-management](./resource-management.md), [concurrency-and-parallelism](./concurrency-and-parallelism.md), [logging](../07-quality-and-maintainability/logging.md), [transactions](../05-data-and-persistence/transactions.md), [observability](../11-devops-and-delivery/observability.md)

## At a glance

- **BGJOB-01, BGJOB-10** Make every job handler idempotent (state check, unique constraint or downstream idempotency key). Never catch an error and report success; let it propagate after clean-up, or mark the job permanently failed on purpose.
- **BGJOB-02** Enqueue a job that depends on transactional data so it cannot run before the commit and is not lost after it: enqueue after commit, or write it in the same transaction (database-backed queue or outbox).
- **BGJOB-03, BGJOB-04** Bound retries with backoff; exhausted jobs land in a kept, visible store (dead-letter queue, failed-jobs table). Record failures with job name, identifiers, attempt and error; exhausted jobs raise a signal someone sees.
- **BGJOB-05, BGJOB-07** Every job has a maximum run time shorter than the queue's visibility or lock timeout. On shutdown, workers stop taking jobs and finish the current one within the grace period or release it.
- **BGJOB-06** Scheduled tasks are safe under overlap and missed runs: take a lock or use no-overlap, and select work by state ("invoices not yet sent"), not by clock window.
- **BGJOB-08, BGJOB-09** Never start work that must not be lost as in-process fire-and-forget after the response. Payloads carry identifiers, never secrets, unneeded personal data or snapshots of mutable entities.

## 1. Purpose

Background processing moves work out of the request: sending the order confirmation, generating an invoice PDF, syncing a shipment with a carrier, running the nightly stock report. Done well it makes requests fast and failures recoverable. Done badly it creates work that runs twice, never runs, or fails where nobody looks. This file applies to any project that has a job queue, a scheduler or a worker process, and tells projects that have none when they do not need one.

## 2. Core Principles

- **A job will run more than once.** Queues deliver at least once: a worker can crash after doing the work and before acknowledging it. Correctness comes from idempotent jobs, not from hoping for exactly-once delivery.
- **A job runs later, in another process.** The data may have changed, the code may be a newer version, and there is no user to show an error to. Jobs must load current state and must be observable on their own.
- **Failure is a normal state.** Every job needs an answer to: how many retries, how long apart, and where does it go when they run out?
- **A queue is infrastructure with a cost.** It needs a broker or table, a worker process, monitoring and deployment. Inline code needs none of that.

## 3. Mandatory Rules

Words carry their RFC 2119 meaning. Every MUST and MUST NOT has an ID and a reason.

**MUST**

- **BGJOB-01** A job handler MUST be idempotent: running it twice with the same payload has the same effect as running it once. Achieve this with a state check ("invoice already generated? stop"), a unique constraint, or an idempotency key passed to the downstream system. The queue will deliver duplicates, and without this customers get two emails or two charges. See [idempotency](../06-api-and-integration/idempotency.md).
- **BGJOB-02** A job that depends on data written in a database transaction MUST be enqueued so that it cannot run before that transaction commits and is not lost if it commits: enqueue after commit, or write the job in the same transaction (a database-backed queue or an outbox, see [messaging-and-events](../06-api-and-integration/messaging-and-events.md)). Otherwise the worker looks up an order that does not exist yet, or an order exists whose confirmation is never sent.
- **BGJOB-03** Job retries MUST be bounded and spaced with backoff, and a job that exhausts its retries MUST end in a place where it is kept and visible (a dead-letter queue or failed-jobs table), because a job that retries forever blocks the queue and a job that is dropped is lost work nobody knows about.
- **BGJOB-04** A failed job MUST be recorded with the job name, its identifiers, the attempt number and the error, and exhausted jobs MUST raise a signal someone will see (alert, dashboard count, error tracker), because a job has no user waiting on it and a failure nobody is told about is found weeks later as missing invoices. The log fields are defined in [logging](../07-quality-and-maintainability/logging.md).
- **BGJOB-05** Every job MUST have a maximum run time, and the queue's visibility or lock timeout MUST be longer than it, because a job with no limit holds a worker forever and a lock shorter than the run time makes a second worker start the same job while the first is still running.
- **BGJOB-06** A scheduled task MUST be safe when two runs overlap and when a run is missed: take a lock or use the scheduler's no-overlap option, and select work by state ("invoices not yet sent") rather than by clock ("orders from the last hour"). Deploys, restarts and multiple instances all cause overlapping and skipped runs.
- **BGJOB-07** A worker MUST stop taking new jobs on a shutdown signal and either finish the job in hand within the grace period or release it back to the queue, because killing a worker mid-job on every deploy otherwise leaves half-done work. See RSRC-05 in [resource-management](./resource-management.md).

**MUST NOT**

- **BGJOB-08** Work that must not be lost MUST NOT be started as an in-process fire-and-forget task after the response is sent (an unawaited promise, a detached thread, a timer), because a restart or crash drops it with no record and no retry.
- **BGJOB-09** A job payload MUST NOT contain secrets or unneeded personal data, and MUST NOT carry a snapshot of a mutable entity for the handler to act on. Payloads sit in the queue store and its logs, and by the time the job runs the snapshot is stale. Carry identifiers and load current state in the handler.
- **BGJOB-10** A job handler MUST NOT catch an error and report success, because the queue then never retries and the failure is invisible. Let the error propagate after any clean-up, or mark the job as permanently failed on purpose.

**SHOULD**

- A job handler SHOULD be thin: load, call the same service or use case a controller would call, done. Business logic does not live in the job class.
- Errors that can never succeed (the order was deleted, the payload is invalid) SHOULD skip the remaining retries and go straight to the failed store.
- A job SHOULD do one unit of work. A job over many items SHOULD fan out into one job per item or small batch, so one bad item does not fail the rest.
- Payloads SHOULD carry a version or stay backward compatible, because jobs enqueued by the old code are run by the new code during every deploy.
- Urgent and bulk work SHOULD use separate queues, so a 50 000-email campaign does not delay password-reset emails.
- The correlation ID of the request that enqueued the job, which LOG-03 in [logging](../07-quality-and-maintainability/logging.md) requires on every enqueued job, SHOULD travel in the job's metadata or headers rather than among its business fields.

**SHOULD NOT**

- A small project SHOULD NOT add a message broker for jobs when the framework's built-in or database-backed queue is enough.
- A job SHOULD NOT wait synchronously for another job.

**MAY**

- Best-effort work whose loss is acceptable (warming a cache) MAY run in-process without a queue, with an error handler attached.

## 4. Responsibilities

| Belongs here | Does not belong here (and where it goes instead) |
| --- | --- |
| Deciding inline versus job versus schedule | Events between services, brokers, outbox mechanics → [messaging-and-events](../06-api-and-integration/messaging-and-events.md) |
| Job idempotency, retries, dead letters, timeouts | Retry rules for synchronous calls → [resilience-and-retries](./resilience-and-retries.md) |
| Scheduled task safety | Log format and redaction → [logging](../07-quality-and-maintainability/logging.md) |
| Worker shutdown behaviour | The business logic the job triggers → services and use cases |

## 5. Implementation Guidelines

**Anatomy of a job**

1. Payload: identifiers and small immutable facts (`{ orderId, requestedAt }`), plus metadata (correlation ID, attempt).
2. Handler: load current state by ID. If the entity is gone or the work is already done, return successfully.
3. Do the work through the application service.
4. Record completion in a way the idempotency check in step 2 can see.

**Retry settings.** A reasonable default: 5 attempts, exponential backoff starting at 30 s, with jitter, capped at 1 hour. Jobs calling a rate-limited third party need longer delays. Do not also retry inside the handler (RESIL-07 in [resilience-and-retries](./resilience-and-retries.md)).

**Dead letters.** For each queue decide who looks at failed jobs and how they are replayed after a fix. A failed store nobody reads is the same as dropping the job. A count above zero is worth an alert in medium and large projects.

**Scheduling.** Use the platform's or framework's scheduler. With more than one instance, exactly one of these must hold: a single dedicated scheduler process, a scheduler with a distributed lock, or the scheduled task only enqueues an idempotent job. Write schedules in UTC and state the intended time zone for business schedules ("invoices at 06:00 shop time").

**Monitoring.** Track queue depth, age of the oldest job, failure count and run duration. A growing "oldest job age" is the earliest sign workers are down or too few. See [observability](../11-devops-and-delivery/observability.md).

**Layout.** Jobs live with their feature (`orders/jobs/send-order-confirmation.job.ts`), named for what they do: `SendOrderConfirmation`, `GenerateInvoicePdf`, `SyncShipmentStatus`.

## 6. Decision Criteria

```text
Does the user need the result in the response?
├─ yes → do it inline. (If it is too slow, fix that first: performance-principles.md.)
└─ no  → Is it fast and reliable (no network call, a few milliseconds)?
         ├─ yes → do it inline. A queue adds nothing. Stop.
         └─ no  → Is it acceptable to lose it on a crash?
                  ├─ yes → in-process best effort is allowed (with an error handler).
                  └─ no  → background job.
                           Does the project already have a queue?
                           ├─ yes → use it.
                           └─ no  → use the framework's built-in or a database-backed
                                    queue. A broker only when volume or cross-service
                                    needs are measured.

Does work need to happen at a time, not after an event? → scheduled task (BGJOB-06).
```

A small project often needs no queue at all: sending one email inline with a timeout, and telling the user to retry on failure, is a legitimate design. Add the queue when a slow or flaky dependency starts hurting requests.

## 7. Recommended Examples

```ts
// Correct: enqueued after the order is committed; payload carries only the ID.
class PlaceOrder {
  async execute(command: PlaceOrderCommand): Promise<Order> {
    const order = await this.unitOfWork.run(async () => {
      const placed = Order.place(command);
      await this.orders.save(placed);
      return placed;
    });
    await this.jobs.enqueue('SendOrderConfirmation', { orderId: order.id });
    return order;
  }
}

// Correct: idempotent, loads current state, lets failures propagate to the queue's retry.
class SendOrderConfirmationHandler {
  async handle(payload: { orderId: string }): Promise<void> {
    const order = await this.orders.findById(payload.orderId);
    if (!order) return;                              // deleted since: nothing to do
    if (order.confirmationSentAt) return;            // duplicate delivery: already done

    await this.mailer.send(
      OrderConfirmationEmail.for(order),
      { idempotencyKey: `order-confirmation-${order.id}` },
    );
    await this.orders.markConfirmationSent(order.id, this.clock.now());
  }
}
```

If the worker crashes between sending and marking, the retry sends again with the same idempotency key and the provider discards the duplicate. If "enqueue after commit" losing a job on a crash between the two lines is not acceptable, write the job in the transaction instead (database-backed queue or outbox).

```ts
// Correct: scheduled task that selects by state and cannot overlap.
scheduler.daily('06:00', { timezone: 'Europe/Tirane', withoutOverlapping: true }, async () => {
  const dueInvoiceIds = await invoices.findIdsDueAndNotSent({ limit: 1_000 });
  for (const invoiceId of dueInvoiceIds) {
    await jobs.enqueue('SendInvoice', { invoiceId });
  }
});
```

A missed run is caught up by the next one, because "due and not sent" does not depend on when the task runs.

## 8. Anti-Patterns

```ts
// Incorrect: enqueued inside the transaction on a separate broker, with a full snapshot.
await db.transaction(async (tx) => {
  const order = await orderRepository.save(Order.place(command), tx);
  await queue.enqueue('SendOrderConfirmation', { order, customer, cardLast4: payment.last4 });
});
```

The worker can pick the job up before the commit (BGJOB-02), the snapshot goes stale and carries personal data into the queue store (BGJOB-09).

```ts
// Incorrect: not idempotent, and swallows the failure.
class SendOrderConfirmationHandler {
  async handle(payload: { order: Order }): Promise<void> {
    try {
      await this.mailer.send(OrderConfirmationEmail.for(payload.order));
    } catch (error) {
      console.log('email failed', error); // job reports success; no retry, no dead letter
    }
  }
}
```

Violates BGJOB-01 and BGJOB-10.

Other anti-patterns:

- **Fire-and-forget for important work**: `void generateInvoicePdf(order)` after responding (BGJOB-08).
- **Clock-window schedules**: "process orders created in the last 60 minutes" every hour. A run that starts late or is skipped loses orders; overlapping runs process them twice.
- **Infinite retries** on a job whose payload is invalid, blocking the queue behind it.
- **One giant job** that emails 20 000 customers in a loop and restarts from zero when number 19 000 fails.
- **Business logic in the job class**, duplicated from the service that the controller calls.
- **A queue for everything**: wrapping a 2 ms database write in a job "for scalability", which makes the operation asynchronous, harder to test and harder to report errors from.

## 9. Exceptions

- Platform-triggered functions (serverless queue or timer triggers) follow the same rules; the platform supplies the retry and dead-letter mechanics, which must be configured rather than left at defaults.
- A job that is naturally not idempotent and cannot be made so (calling a third party with no idempotency support) must record "started" before the call and require manual review on an uncertain outcome instead of retrying automatically. Record this with BGJOB-01 in `.ai/project/profile.md`.
- Development-only or one-off maintenance scripts are not jobs and are not bound by this file, though BGJOB-01 is still good practice for anything re-runnable.

## 10. Verification Checklist

- [ ] The handler can run twice with the same payload without a second visible effect (there is a test for this where practical).
- [ ] The job cannot run before the data it needs is committed.
- [ ] Payload contains identifiers, not entity snapshots, secrets or unneeded personal data.
- [ ] Retries are bounded with backoff; exhausted jobs land in a visible failed store.
- [ ] The handler does not swallow errors.
- [ ] The job has a run-time limit shorter than the queue's lock or visibility timeout.
- [ ] Scheduled tasks select by state and cannot overlap.
- [ ] The worker handles the shutdown signal.
- [ ] No queue or broker was introduced where inline code meets the need.
