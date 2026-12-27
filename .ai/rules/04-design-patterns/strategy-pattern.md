# Strategy Pattern

> Scope: selecting one of several interchangeable behaviours at run time (Strategy), in its function and object forms. Choosing between patterns is in pattern-selection.
> Rule ID prefix: `STRAT`
> Related: [pattern-selection](./pattern-selection.md), [factories](../03-components-and-responsibilities/factories.md), [solid-principles](../00-foundation/solid-principles.md), [interfaces-and-abstractions](../03-components-and-responsibilities/interfaces-and-abstractions.md), [anti-patterns](./anti-patterns.md)

## At a glance

- **STRAT-01** Every strategy for an operation accepts the same inputs and honours the same contract (return type, units, error behaviour).
- **STRAT-02, STRAT-03** Select the strategy in exactly one place (lookup table, resolver or DI configuration). An unknown key fails loudly: a thrown error naming it, or a compile-time exhaustive check. No silent default.
- **STRAT-04** No strategy for a single variant, or for variants that differ only by constant values. Use a table or configuration.
- **STRAT-05** A caller never inspects the concrete type or identity of its strategy (`instanceof`, a `name` check). Put the differing behaviour into the contract.

## 1. Purpose

**Problem it solves.** One operation has several variants, chosen by data: shipping cost depends on the carrier, payment capture depends on the payment method, invoice numbering depends on the country. When each variant is more than a line or two, or has its own dependencies, a growing `switch` mixes unrelated logic in one function, and every new variant means editing code that already works.

**Simplest alternative.** An `if` or `switch`, or a lookup table of values or functions keyed by the option. For two or three short variants this is better than a Strategy: all the logic is visible in one place and the compiler can check that every case is handled.

Strategy puts each variant behind the same signature, so the caller picks one and calls it without knowing which it got.

## 2. Core Principles

- **A strategy is a function with a name.** In a language with first-class functions the pattern is: a function type, several functions of that type, and a way to choose. Classes are needed only when a variant has its own dependencies or state.
- **The variation must be real and present.** Two or more variants that exist now, and that differ in behaviour, not only in a number. Differences in numbers are configuration.
- **Selection happens once, in one place.** If the `switch` that picks the strategy is repeated, the pattern has not removed the duplication it was meant to remove.
- **Strategies are interchangeable from the caller's view.** Same inputs, same kind of output, same error behaviour. If the caller must check which strategy it holds, they are not one abstraction.

## 3. Mandatory Rules

**MUST**

- **STRAT-01** Every strategy for an operation MUST accept the same inputs and honour the same contract (return type, units, error behaviour), because the caller treats them as interchangeable and a strategy that needs special handling brings the conditional back at every call site.
- **STRAT-02** Selection of the strategy MUST live in exactly one place (a lookup table, a resolver function or the DI configuration), because a selection `switch` repeated across callers is the shotgun-surgery problem the pattern is meant to end.
- **STRAT-03** Selection MUST fail loudly for an unknown key (a thrown error naming the key, or a compile-time exhaustive check), because silently falling back to a default strategy charges the wrong shipping cost or captures payment the wrong way without anyone noticing.

**MUST NOT**

- **STRAT-04** A strategy MUST NOT be introduced when there is a single variant, or when the variants differ only by constant values, because one implementation behind an interface is speculation and constants belong in a table or configuration.
- **STRAT-05** A caller MUST NOT inspect the concrete type or identity of the strategy it was given (`instanceof`, a `name` check) to change its own behaviour, because that couples the caller to each variant again; put the differing behaviour into the strategy contract.

**SHOULD**

- You SHOULD use the function form (a function type and a `Record` of functions) when variants are stateless and need no injected dependencies.
- You SHOULD use the object form (an interface and classes) when variants need their own dependencies (a carrier API client), or share a contract of several related operations.
- The strategy type SHOULD be named for the decision it makes (`ShippingCostPolicy`, `PaymentCapture`), not `XStrategy`, unless that is the project's established convention.
- Each strategy SHOULD be unit tested on its own, plus one test for the selection.

**SHOULD NOT**

- A strategy SHOULD NOT know about the other strategies or about how it was selected.
- You SHOULD NOT add a strategy interface with many methods where each variant implements only some. Split the contract.

**MAY**

- You MAY keep a `switch` inside the single selection point. One `switch` that maps a key to a strategy is fine; that is the place it belongs.
- You MAY register strategies through the DI container when variants have dependencies; see [dependency-injection](../03-components-and-responsibilities/dependency-injection.md).

## 4. Responsibilities

| Part | Responsible for | Not responsible for |
| --- | --- | --- |
| Strategy (function or class) | One variant of the behaviour, complete | Deciding whether it applies; calling other variants |
| Selector (table / resolver) | Mapping a business key to a strategy; failing on unknown keys | Any of the behaviour |
| Caller (use case, entity, domain service) | Asking the selector, invoking the strategy, using the result | Knowing which variant ran |

A strategy that contains business rules is domain or application code and lives with its feature. A strategy that talks to an external system is also an adapter; see [adapter-pattern](./adapter-pattern.md).

## 5. Implementation Guidelines

1. Write the direct `switch` first, or keep the one that exists.
2. When it meets the trigger in section 6, define the function type or interface from what the caller needs, not from what one variant happens to offer.
3. Move each case into its own function or class, unchanged in behaviour. Keep the tests passing after each move.
4. Replace the `switch` body with a lookup. Type the lookup so a missing key is a compile error where the language allows (`Record<Carrier, ShippingCostPolicy>`).
5. Give the caller the selected strategy, or the selector. Do not give it the key and all the strategies.

Folder location:

```text
src/shipping/
├─ shipping-cost-policy.ts        # the type and the selector
├─ policies/
│  ├─ postal-cost-policy.ts       # one variant per file when they are substantial
│  ├─ courier-cost-policy.ts
│  └─ pickup-cost-policy.ts
└─ quote-shipping.ts              # use case: selects and calls
```

When variants are a few lines each, keep them all in one file next to the type.

## 6. Decision Criteria

```text
Does the behaviour vary by a key (carrier, payment method, country)?
├─ no  → no Strategy. Stop.
└─ yes → Do the variants differ only by values (a rate, a limit, a label)?
         ├─ yes → lookup table of values or configuration. Stop.
         └─ no  → Are there 2–3 variants of a few lines each, selected in one place?
                  ├─ yes → if / switch, with an exhaustive check. Stop.
                  └─ no  → Do variants need their own dependencies or state?
                           ├─ no  → Strategy as functions in a typed lookup.
                           └─ yes → Strategy as classes behind one interface,
                                    selected in one resolver.
```

**Use it when**

- There are several variants now, each with real logic, and a new one arrives regularly.
- Variants need different collaborators (one calls a rate API, one reads a price table).
- The same selection would otherwise be repeated in several functions.
- A variant must be replaceable in tests (a deterministic policy in place of a live rate API).

**Do not use it when**

- There is one variant, "and more might come" (STRAT-04).
- The whole variation fits in a table of numbers.
- The `switch` is short, appears once and reads clearly.
- The variants do not share a contract and the caller would need to know which one it has.
- The variation is by status of the same object over time. That is a state machine; a transition table is usually enough.

## 7. Recommended Examples

Function form: stateless variants.

```ts
// Correct
type Carrier = 'postal' | 'courier' | 'pickup';
type ShippingCostPolicy = (parcel: Parcel, destination: Address) => Money;

const postalCost: ShippingCostPolicy = (parcel) =>
  Money.cents(390 + Math.ceil(parcel.weightKg) * 80);

const courierCost: ShippingCostPolicy = (parcel, destination) => {
  const base = Money.cents(690 + Math.ceil(parcel.weightKg) * 120);
  return isRemoteArea(destination.postalCode) ? base.add(Money.cents(450)) : base;
};

const pickupCost: ShippingCostPolicy = () => Money.zero();

const SHIPPING_COST: Record<Carrier, ShippingCostPolicy> = {
  postal: postalCost,
  courier: courierCost,
  pickup: pickupCost,
};

export function quoteShipping(carrier: Carrier, parcel: Parcel, destination: Address): Money {
  return SHIPPING_COST[carrier](parcel, destination);
}
```

The `Record<Carrier, …>` type makes a missing carrier a compile error (STRAT-03). Adding a carrier is one function and one table entry.

Object form: variants with their own dependencies.

```ts
// Correct
export interface PaymentCapture {
  capture(payment: Payment): Promise<CaptureResult>;
}

export class CardCapture implements PaymentCapture {
  constructor(private readonly gateway: PaymentGateway) {}
  capture(payment: Payment) { return this.gateway.charge(payment.token, payment.amount); }
}

export class BankTransferCapture implements PaymentCapture {
  constructor(private readonly transfers: BankTransferRegistry) {}
  async capture(payment: Payment) {
    await this.transfers.expect(payment.reference, payment.amount);
    return CaptureResult.pending();
  }
}

export class PaymentCaptureResolver {
  constructor(private readonly byMethod: Map<PaymentMethod, PaymentCapture>) {}

  for(method: PaymentMethod): PaymentCapture {
    const capture = this.byMethod.get(method);
    if (!capture) throw new UnsupportedPaymentMethodError(method);
    return capture;
  }
}
```

## 8. Anti-Patterns

**The pattern where it was not needed.**

```ts
// Incorrect: one variant, wrapped "for the future".
interface InvoiceNumberStrategy {
  next(lastNumber: number): string;
}
class SequentialInvoiceNumberStrategy implements InvoiceNumberStrategy {
  next(lastNumber: number): string { return `INV-${lastNumber + 1}`; }
}
class InvoiceNumberStrategyResolver {
  resolve(): InvoiceNumberStrategy { return new SequentialInvoiceNumberStrategy(); }
}
```

There is one way to number invoices. Three types wrap one line. Breaks STRAT-04. Write `function nextInvoiceNumber(last: number): string` and add a strategy when a second numbering scheme is actually required.

**The caller peeks.**

```ts
// Incorrect
const capture = resolver.for(payment.method);
const result = await capture.capture(payment);
if (capture instanceof BankTransferCapture) {
  await sendBankDetailsEmail(order);     // the variant's behaviour, leaked into the caller
}
```

Breaks STRAT-05. Either the email is part of what `BankTransferCapture` does, or `CaptureResult` carries a "customer action required" field every variant can set.

**Other forms:**

- The selecting `switch` copied into three use cases (STRAT-02).
- `?? defaultStrategy` for an unknown carrier (STRAT-03).
- Strategies that take a `type` parameter and branch on it internally: the conditional has moved, not gone.
- A strategy interface with `calculate`, `validate`, `format` and `notify`, where most variants leave three of them empty.
- A separate factory class whose only job is the lookup a `Record` would do.

## 9. Exceptions

- **Plug-in points.** When third parties or other teams add variants without changing your code, a strategy interface with one built-in implementation is legitimate, because the variation is real even if you ship only one.
- **Test seam on a non-deterministic rule.** A single production policy that depends on time, randomness or a remote call may sit behind a function type so tests can substitute it. Keep it to a function type; no resolver is needed.

Name the rule ID and the reason when deviating, and record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] There are at least two real variants now, and they differ in behaviour, not only in values.
- [ ] A lookup table or short `switch` was considered and rejected for a stated reason.
- [ ] All variants share one contract and can be swapped without the caller changing.
- [ ] Selection happens in exactly one place.
- [ ] An unknown key fails at compile time or with a clear error; there is no silent default.
- [ ] No caller checks the concrete type of the strategy.
- [ ] Each variant has its own test, and the selection has one.
