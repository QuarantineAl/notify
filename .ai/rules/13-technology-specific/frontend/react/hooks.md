# React: Hooks

> Scope: the Rules of Hooks, when an Effect is and is not the right tool, Effect dependencies and cleanup, refs, and writing custom hooks. Which hook should own a piece of state is in state-management.md; memoisation hooks are in performance.md.
> Rule ID prefix: `RHOOK`
> Related: [general](./general.md), [components](./components.md), [state-management](./state-management.md), [performance](./performance.md), [JavaScript and TypeScript](../javascript-and-typescript/general.md)

## At a glance

- **RHOOK-01, RHOOK-05** Call hooks only at the top level of a component or custom hook: not in conditions, loops, nested functions, `try`/`catch` or after an early return (`use` excepted). A `use…` function calls a hook; hook callers are `use…` or components.
- **RHOOK-02, RHOOK-08** Dependency arrays list every reactive value the function reads. Never disable `exhaustive-deps` or `rules-of-hooks` to make an Effect run once or stop a loop; restructure the code.
- **RHOOK-03, RHOOK-04** An Effect that subscribes, sets a timer, opens a connection, adds a listener or starts a request returns a cleanup that undoes it. A request in an Effect aborts or ignores its result on cleanup.
- **RHOOK-06, RHOOK-07, RHOOK-09** Never use an Effect to compute state from props or state, to run logic of a specific user action (submit, notify, navigate), or to trigger other Effects through state. Calculate during render or act in the event handler.
- **RHOOK-10** Never read or write `ref.current` during rendering, except lazy one-time initialisation.
- **RHOOK-11** A promise read with `use` comes from outside the render (loader, cache, parent Server Component); never create it in the component body.

## 1. Purpose

Hooks are where React code most often goes wrong without failing loudly: an Effect that runs one render late, a dependency array that lies, a fetch that resolves out of order, a custom hook that hides a global side effect. This file sets the rules for calling hooks, for deciding whether an Effect is needed at all, and for extracting custom hooks. It applies to React 18 and 19; `use` needs React 19 and `useEffectEvent` needs React 19.2. Check the installed version first ([general](./general.md), REACT-02).

Official docs: [Rules of Hooks](https://react.dev/reference/rules/rules-of-hooks), [You Might Not Need an Effect](https://react.dev/learn/you-might-not-need-an-effect), [Synchronizing with Effects](https://react.dev/learn/synchronizing-with-effects), [Lifecycle of Reactive Effects](https://react.dev/learn/lifecycle-of-reactive-effects), [Reusing Logic with Custom Hooks](https://react.dev/learn/reusing-logic-with-custom-hooks), [hook reference](https://react.dev/reference/react/hooks).

## 2. Core Principles

- **React identifies hooks by call order.** It has no names for them, only "the third hook this component called". If the order changes between renders, state is handed to the wrong hook. Every Rule of Hooks follows from this.
- **An Effect synchronises the component with something outside React.** A WebSocket, a browser API, a third-party widget, the document title. If no outside system is involved, an Effect is the wrong tool: the work belongs in rendering (a calculation) or in an event handler (a reaction to what the user did).
- **Code runs because of a render or because of an event.** "The customer clicked Place order" is an event; put the code in the handler. "This component is on screen showing order 42" is a render fact; that is what an Effect is for. Routing event logic through state and an Effect loses the cause and adds a render.
- **Dependencies describe the code; you do not choose them.** Every reactive value the Effect reads is a dependency. If the list makes the Effect run too often, change the code so it reads less, not the list.
- **Every Effect must be reversible.** React mounts, unmounts and remounts in development on purpose. Setup followed by cleanup followed by setup must leave the same result as setup once.
- **A custom hook shares logic, not state.** Each call gets its own state. The reason to write one is to give a piece of stateful logic a name and one home, not to make a function look like React.

## 3. Mandatory Rules

**MUST**

- **RHOOK-01** Hooks MUST be called at the top level of a function component or of a custom hook: not inside conditions, loops, nested functions, `try`/`catch`, or after an early return. React matches hooks to their state by call order, so a hook that is sometimes skipped shifts every hook after it onto the wrong state. (`use`, React 19+, is the one API that may be called conditionally.)
- **RHOOK-02** The dependency array of `useEffect`, `useLayoutEffect`, `useMemo` and `useCallback` MUST list every reactive value the function reads (props, state, and anything derived from them in the component body), as `react-hooks/exhaustive-deps` reports. A missing dependency means the function keeps using values from an old render: a stale cart, a stale customer ID.
- **RHOOK-03** An Effect that subscribes, starts a timer, opens a connection, adds a listener or starts a request MUST return a cleanup function that undoes it. Without cleanup, navigating between screens stacks up listeners and connections, and a late response updates a screen showing something else.
- **RHOOK-04** A request started in an Effect MUST ignore or abort its result when the Effect is cleaned up (an `AbortController` aborted in cleanup, or an `ignore` flag), because responses can arrive in a different order from the requests and the older one would overwrite the newer. This is FETS-05 in [JavaScript and TypeScript](../javascript-and-typescript/general.md) applied to Effects. Prefer not writing this code at all: use the server-state library ([state-management](./state-management.md)).
- **RHOOK-05** A function whose name starts with `use` MUST call at least one hook, and a function that calls hooks MUST be named `use…` or be a component. The linter and the React Compiler rely on the name to know where the Rules of Hooks apply.
- **RHOOK-11** On React 19+, a promise read with `use` MUST come from outside the render (a framework loader, a cache, a parent Server Component) and MUST NOT be created in the component body, because a promise created during render is new on every render and suspends forever.

**MUST NOT**

- **RHOOK-06** An Effect MUST NOT be used to compute state from other props or state (`useEffect(() => setSubtotal(sum(lines)), [lines])`). The component renders once with the stale value, then again with the right one, and the two can be seen disagreeing. Calculate the value during render.
- **RHOOK-07** An Effect MUST NOT be used to run logic that belongs to a specific user action (submit an order, show a "saved" notification, navigate after success). Put it in the event handler or the mutation's callback. An Effect watching a flag runs again on remount and loses which action caused it, which is how duplicate orders and repeated toasts happen.
- **RHOOK-08** The `react-hooks/exhaustive-deps` and `react-hooks/rules-of-hooks` lint rules MUST NOT be disabled to make an Effect "run only once" or to stop a loop. The suppression hides a stale-value bug and, with the React Compiler, causes the component to be skipped or miscompiled. Restructure using section 5.
- **RHOOK-09** Chains of Effects MUST NOT be used to trigger each other through state (Effect A sets state that Effect B watches, which sets state that Effect C watches). Each link is an extra render, and the flow cannot be followed. Compute everything in the event handler that started it, or in a reducer.
- **RHOOK-10** `ref.current` MUST NOT be read or written during rendering (except lazy one-time initialisation), because refs are not tracked: the output would depend on something React cannot see, and changes would not re-render. Read and write refs in event handlers and Effects.

**SHOULD**

- Before writing `useEffect`, the agent SHOULD go through the decision tree in section 6 and write the Effect only when it ends at "Effect".
- Each Effect SHOULD do one thing. Two unrelated synchronisations are two Effects, so each has its own dependencies and cleanup.
- Objects and functions used only by an Effect SHOULD be created inside it, so they are not dependencies.
- A value an Effect needs to read without re-running for it (the latest `onMessage` callback, a current theme for a log call) SHOULD be read through `useEffectEvent` on React 19.2 or later.
- A subscription to an external store (browser online status, `matchMedia`, a non-React store) SHOULD use `useSyncExternalStore` rather than `useEffect` + `useState`.
- A custom hook SHOULD return the smallest useful thing: a value, a tuple for a state-like pair (`[isOpen, setIsOpen]`), or an object with named fields when there are three or more.
- State that changes together or has several actions SHOULD use `useReducer` with a typed action union.

**SHOULD NOT**

- Logic SHOULD NOT be extracted into a custom hook on first use just to shorten a component. Extract when it is reused, when it wraps an Effect and deserves a name, or when it must be tested apart.
- A custom hook SHOULD NOT mirror a lifecycle (`useMount`, `useUpdateEffect`, `useDidMount`). react.dev advises against them: they hide dependencies from the linter and encourage thinking in lifecycles instead of synchronisation.
- A custom hook SHOULD NOT return JSX or take a dozen options. If it renders, it is a component.
- `useLayoutEffect` SHOULD NOT be used unless the code must measure or change layout before the browser paints (positioning a tooltip). It blocks painting.
- Data fetching SHOULD NOT be written by hand in `useEffect` in a project that has a server-state library or a framework data layer.

**MAY**

- On React 19+, a component MAY read a promise or context with `use`. The promise comes from outside the render (RHOOK-11).
- A hook MAY hold a mutable value that does not affect rendering (a timer ID, the previous scroll position) in `useRef`.

## 4. Responsibilities

| Hook | Use it for | Do not use it for |
| --- | --- | --- |
| `useState` | Independent local values | Values derivable from props or other state |
| `useReducer` | Several related values with named transitions (a checkout wizard) | One boolean |
| `useContext` / `use(Context)` | Reading a value provided above | Avoiding two levels of props |
| `useRef` | DOM nodes; mutable values that do not affect output | Anything the UI displays |
| `useEffect` | Synchronising with a system outside React | Derived state, event logic, data flow between components |
| `useLayoutEffect` | Measuring layout before paint | Everything else |
| `useEffectEvent` (19.2+) | Non-reactive logic called from an Effect | Silencing the dependency lint; event handlers passed to children |
| `useSyncExternalStore` | Subscribing to a store outside React | State React already owns |
| `useId` | IDs linking labels and descriptions to inputs | List keys |
| `useTransition`, `useDeferredValue` | Keeping input responsive during slow updates ([performance](./performance.md)) | Debouncing network requests |
| `useMemo`, `useCallback` | See [performance](./performance.md) | Default wrapping of every value |
| `useActionState`, `useOptimistic` (19+) | Forms and mutations ([components](./components.md)) | General state |
| `use` (19+) | Reading a promise or context, possibly conditionally | Promises created during render |

A custom hook is responsible for one named piece of stateful logic and its cleanup. It is not a place to hide app-wide side effects, and it is not a "service".

## 5. Implementation Guidelines

### You might not need an Effect

The cases from [react.dev](https://react.dev/learn/you-might-not-need-an-effect), with what to do instead:

| You want to | Do not | Do |
| --- | --- | --- |
| Compute something from props or state | Effect + `setState` | Calculate it during render. If the calculation is measured to be slow, see [performance](./performance.md). |
| Reset all state when a prop changes (another product selected) | Effect that clears each state | Give the component a `key`: `<ProductReviewForm key={productId} />` |
| Adjust part of the state when a prop changes | Effect | Derive it; store an ID instead of the object (`selectedLineId`, then find the line during render) |
| React to a user action (buy, save, add to cart) | Set a flag, Effect watches the flag | Do the work in the event handler |
| Send a request because the user submitted | Effect on `submitted` state | Call the mutation in the submit handler |
| Tell the parent that state changed | Effect calling `onChange` | Call `onChange` in the same handler that sets the state, or lift the state up |
| Pass data to a parent | Effect in the child calling a parent setter | Fetch or hold the data in the parent and pass it down |
| Run something once when the app starts | Effect with `[]` in the root | Module-level code, or a guard variable outside the component |
| Subscribe to a browser API or external store | Effect + `useState` | `useSyncExternalStore` |
| Fetch data for what is on screen | Hand-written Effect | The server-state library or framework loader; if you must write the Effect, add cleanup (RHOOK-04) |

### When the dependency list is a problem

Do not edit the list. Change what the Effect reads:

- **A function or object dependency changes every render:** move its creation inside the Effect, or move it outside the component if it uses no props or state.
- **The Effect sets state from previous state:** use the updater form (`setCount((count) => count + 1)`) and drop the state from what the Effect reads.
- **The Effect needs the latest value of something but must not re-run for it:** `useEffectEvent` (React 19.2+). On earlier versions, restructure, or keep the value in a ref that is updated in an Effect; verify against the installed version.
- **The Effect does two things with different triggers:** split it in two.
- **The Effect depends on an object prop:** read the primitive fields it needs (`const { currency } = options`) and depend on those.

### Writing a custom hook

- Name it for what the caller gets: `useCart`, `useOrder(orderId)`, `useOnlineStatus`, `useDebouncedValue(value, delayMs)`.
- One file per hook, named after it (`useCart.ts`), in the feature's `hooks/` folder, or `shared/hooks/` when it has no shop vocabulary.
- Parameters are reactive: the hook re-synchronises when they change, exactly like props.
- Type the return value. Return a tuple `as const` or an object; keep the shape stable between renders.
- A hook that wraps a query returns the query result as the library gives it. Do not rename `isPending` to `loading` in every hook.
- Hooks compose: `useCheckout` may call `useCart` and `usePlaceOrder`. Keep the nesting shallow enough to follow.

### Refs

- `useRef<HTMLInputElement>(null)` for a DOM node; with React 19 types `useRef` requires an initial argument.
- Move focus or scroll in the event handler that causes it, or in an Effect when it follows a render (a dialog just opened).
- A ref callback (`ref={(node) => { … }}`) is the way to run code when a node attaches; on React 19 it may return a cleanup function.

## 6. Decision Criteria

```text
I am about to write useEffect. What is this code for?
├─ Computing a value from props/state            → no Effect. Calculate during render.
├─ Responding to something the user just did     → no Effect. Event handler / mutation callback.
├─ Resetting state when an identity changes      → no Effect. `key` on the component.
├─ Loading remote data                           → server-state library or framework loader.
│                                                   (No library and adding one is out of scope →
│                                                    Effect with abort/ignore cleanup, RHOOK-04.)
├─ Subscribing to an external store/browser API  → useSyncExternalStore.
└─ Keeping an external system in step with what
   is rendered (connection, widget, title,
   analytics "screen viewed", listeners)         → Effect, with cleanup.
```

```text
Should this logic become a custom hook?
├─ It calls no hooks                              → no. A plain function in model/ or lib/.
├─ It is used in two or more components           → yes.
├─ It wraps an Effect or subscription             → yes: the name states the intent and hides the wiring.
├─ It is a query or mutation for a resource       → yes: useOrders, usePlaceOrder (state-management.md).
└─ It is used once and the component is readable  → no. Leave it inline.
```

```text
useState or useReducer?
├─ One or two independent values                         → useState.
├─ Next state depends on an action and current state,
│  or several values must change together                → useReducer.
└─ Shared by distant components                          → see state-management.md.
```

## 7. Recommended Examples

Derive during render; reset with a key:

```tsx
// Correct — features/cart/components/CartSummary.tsx
export function CartSummary({ lines, currency }: CartSummaryProps) {
  const subtotalInCents = cartSubtotalInCents(lines);                 // derived, not stored
  const qualifiesForFreeShipping = subtotalInCents >= FREE_SHIPPING_THRESHOLD_IN_CENTS;

  return (
    <section aria-label="Cart summary">
      <Price amountInCents={subtotalInCents} currency={currency} />
      {qualifiesForFreeShipping && <p>Free shipping applied</p>}
    </section>
  );
}

// Correct — the review form starts fresh for each product
<ProductReviewForm key={product.id} productId={product.id} />
```

A custom hook that wraps a real synchronisation, with cleanup, and a subscription through `useSyncExternalStore`:

```tsx
// Correct — shared/hooks/useOnlineStatus.ts
import { useSyncExternalStore } from 'react';

function subscribe(onChange: () => void) {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
}

export function useOnlineStatus(): boolean {
  return useSyncExternalStore(subscribe, () => navigator.onLine, () => true);
}
```

```tsx
// Correct — features/orders/hooks/useOrderStatusUpdates.ts (React 19.2+)
import { useEffect, useEffectEvent } from 'react';
import { openOrderStatusStream } from '../api/order-status-stream';
import type { OrderStatus } from '../api/orders.schemas';

export function useOrderStatusUpdates(orderId: string, onStatusChange: (status: OrderStatus) => void) {
  // Always sees the latest callback, and is not a dependency of the Effect.
  const handleStatusChange = useEffectEvent(onStatusChange);

  useEffect(() => {
    const stream = openOrderStatusStream(orderId);
    stream.subscribe((status) => handleStatusChange(status));
    return () => stream.close();                       // RHOOK-03
  }, [orderId]);                                       // reconnects only when the order changes
}
```

The connection is an external system, so this is a legitimate Effect. It reconnects when `orderId` changes and not when the parent passes a new callback.

A hand-written fetch, for a project with no server-state library:

```tsx
// Correct (when no library is available) — features/orders/hooks/useOrder.ts
import { useEffect, useState } from 'react';
import { getOrder } from '../api/orders.api';
import type { Order } from '../api/orders.schemas';

type OrderState =
  | { status: 'loading' }
  | { status: 'error'; error: unknown }
  | { status: 'success'; order: Order };

export function useOrder(orderId: string): OrderState {
  const [result, setResult] = useState<{ orderId: string; state: OrderState } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    getOrder(orderId, controller.signal)
      .then((order) => setResult({ orderId, state: { status: 'success', order } }))
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;         // superseded or unmounted
        setResult({ orderId, state: { status: 'error', error } });
      });
    return () => controller.abort();                   // RHOOK-04
  }, [orderId]);

  // A result for a previous order is not shown for the new one.
  return result?.orderId === orderId ? result.state : { status: 'loading' };
}
```

It handles races and unmounting, but still has no cache, deduplication, retry or background refresh. That list is the reason to use a library ([state-management](./state-management.md)).

Event logic in the handler:

```tsx
// Correct
function AddToCartButton({ product }: { product: Product }) {
  const addToCart = useAddToCart();
  const [announcement, setAnnouncement] = useState('');

  function handleClick() {
    addToCart.mutate(
      { productId: product.id, quantity: 1 },
      { onSuccess: () => setAnnouncement(`${product.name} added to cart`) },
    );
  }

  return (
    <>
      <button type="button" onClick={handleClick} disabled={addToCart.isPending}>
        Add {product.name} to cart
      </button>
      <p role="status">{announcement}</p>
    </>
  );
}
```

## 8. Anti-Patterns

```tsx
// Incorrect — derived state in an Effect (RHOOK-06)
const [subtotal, setSubtotal] = useState(0);
useEffect(() => {
  setSubtotal(cartSubtotalInCents(lines));
}, [lines]);
```

Renders once with the old subtotal next to the new lines, then again. Write `const subtotal = cartSubtotalInCents(lines);`.

```tsx
// Incorrect — event logic in an Effect (RHOOK-07)
const [submitted, setSubmitted] = useState(false);
useEffect(() => {
  if (submitted) {
    placeOrder(cart).then(() => navigate('/orders'));
  }
}, [submitted]);
```

Strict Mode runs it twice in development; a remount with `submitted` still true runs it again in production. Two orders. Call `placeOrder` in the submit handler.

```tsx
// Incorrect — conditional hook (RHOOK-01)
function OrderHistory({ customerId }: { customerId?: string }) {
  if (!customerId) return <SignInPrompt />;
  const orders = useOrders(customerId);   // skipped on some renders
  …
}
```

Call the hook first and let it take an `enabled` option, or split into `OrderHistory` (decides) and `OrderList` (always has a `customerId`).

```tsx
// Incorrect — fetch with no cleanup, and a suppressed dependency (RHOOK-04, RHOOK-08)
useEffect(() => {
  fetch(`/api/products?search=${search}`)
    .then((response) => response.json())
    .then(setProducts);
  // eslint-disable-next-line react-hooks/exhaustive-deps
}, []);
```

Never refetches when `search` changes; if the dependency is added, typing "gr" then "grinder" can show the results for "gr". It also breaks FETS-02 and FETS-03.

```tsx
// Incorrect — chain of Effects (RHOOK-09)
useEffect(() => { if (coupon) setDiscount(lookupDiscount(coupon)); }, [coupon]);
useEffect(() => { setTotal(subtotal - discount); }, [subtotal, discount]);
useEffect(() => { setCanCheckout(total > 0); }, [total]);
```

Three extra renders to compute three values that are all derivable: `const discount = …; const total = …; const canCheckout = total > 0;`.

```tsx
// Incorrect — hooks that are not hooks, and lifecycle wrappers
function useFormatPrice(cents: number) { return (cents / 100).toFixed(2); } // RHOOK-05: calls no hook
function useMount(callback: () => void) { useEffect(callback, []); }        // hides the dependency from the linter
```

```tsx
// Incorrect — reading a ref during render (RHOOK-10)
const renderCount = useRef(0);
renderCount.current++;
return <p>Rendered {renderCount.current} times</p>;
```

## 9. Exceptions

- **`use`** may be called inside conditions and loops (RHOOK-01); it still must be called from a component or hook.
- **Hand-written fetching Effects** are acceptable in a small project with no server-state library, with the cleanup in RHOOK-04. Once a second screen needs the same data, adopt a library ([state-management](./state-management.md)).
- **A dependency lint suppression** is allowed only when the rule is demonstrably wrong for the code (rare, usually around third-party APIs). The line carries a comment explaining why, and the reviewer checks it. "It caused a loop" is not a reason.
- **`useLayoutEffect`** for measuring before paint.
- **Projects below React 19.2** cannot use `useEffectEvent`; do not polyfill it with a library-specific copy without checking the installed version's guidance.

When deviating, name the rule ID and the reason, and record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] `eslint` passes with `react-hooks/rules-of-hooks` and `react-hooks/exhaustive-deps` enabled, and I added no suppression.
- [ ] No hook is called after an early return, or inside a condition, loop or callback.
- [ ] For each `useEffect` I added, I can name the external system it synchronises with. If I cannot, I removed it.
- [ ] No Effect only calls `setState` with a value computed from props or state.
- [ ] No Effect performs an action that a click or submit caused.
- [ ] Every Effect that subscribes, listens, times or fetches returns a cleanup, and the screen behaves the same under Strict Mode's double run.
- [ ] Changing the input quickly (another order, another search term) never shows the previous result.
- [ ] Each custom hook calls at least one hook, is named `use…`, lives in a file with the same name, and has a typed return value.
- [ ] No `ref.current` is read or written during render.
- [ ] I used `use`, `useEffectEvent`, `useActionState` or `useOptimistic` only after confirming the installed React version supports them.
