# React: Components

> Scope: writing a React component: purity, props, children and composition, refs, lists and keys, error boundaries, and forms. Hooks and Effects are in hooks.md, where state lives is in state-management.md, and render cost is in performance.md.
> Rule ID prefix: `RCOMP`
> Related: [general](./general.md), [hooks](./hooks.md), [state-management](./state-management.md), [performance](./performance.md), [JavaScript and TypeScript](../javascript-and-typescript/general.md), [server-components](../nextjs/server-components.md)

## At a glance

- **RCOMP-01, RCOMP-04** Render is pure: no mutating props, state, context or outer variables, no requests, timers, subscriptions or storage writes in the body. Update state immutably with new arrays and objects (`[...lines, line]`, `toSorted()`).
- **RCOMP-02** Type props (`<Component>Props`, or inline when trivial) and give optional props defaults through destructuring (`{ size = 'medium' }`), not `defaultProps`.
- **RCOMP-03, RCOMP-10** Every list element has a stable, sibling-unique `key` from the data (`product.id`). Never generate keys during render, and never use the index as key for a list that can reorder, filter, insert or remove.
- **RCOMP-05** Have an error boundary at the root that reports to the error-reporting service and shows a fallback that tells the user what happened and offers a way forward.
- **RCOMP-06, RCOMP-12** A submit handler blocks duplicate submits while pending and shows server validation errors next to the fields. Client-side validation is never the only validation.
- **RCOMP-07, RCOMP-11** Never define a component inside another component's body. Never copy a prop into state to keep it in sync; use the prop, derive from it, or name it `initialX` and reset with a `key`.
- **RCOMP-08, RCOMP-09** No class components in new code except error boundaries. On React 19 or later, no `forwardRef` in new components: take `ref` as a prop (React 18 still needs `forwardRef`).

## 1. Purpose

Most React bugs and most unreadable React code come from a small set of component-level mistakes: impure rendering, components defined inside components, props that copy into state, one component with fifteen boolean props, and forms that keep every keystroke in a global store. This file gives the rules that prevent them. It applies to every function component in a React 18 or 19 codebase; points that need React 19 say so. Check the installed version first ([general](./general.md), REACT-02).

Official docs: [Your First Component](https://react.dev/learn/your-first-component), [Passing Props](https://react.dev/learn/passing-props-to-a-component), [Keeping Components Pure](https://react.dev/learn/keeping-components-pure), [Rules of React](https://react.dev/reference/rules).

## 2. Core Principles

- **A component is a pure function of props, state and context.** Same inputs, same JSX, no side effects during render. React relies on this to render twice in Strict Mode, to pause and resume, and to let the React Compiler memoise. An impure component is wrong in ways that only show under load.
- **Props are read-only and are the component's whole public API.** A narrow, well-typed props list is what makes a component reusable and testable. Every extra prop is another combination to support.
- **Composition beats configuration.** Passing JSX through `children` or a named slot lets the caller decide what goes inside. A boolean prop per variation makes the component decide for everyone and grow without limit.
- **Identity matters.** React keeps state by position and key. A component type created during render, or an unstable key, is a different component each time, and its state is thrown away.
- **Forms belong to the platform first.** A `<form>` with named inputs, a submit button and native validation attributes works with the keyboard, password managers and assistive technology. Add control only where the UI needs to react while the user types.

## 3. Mandatory Rules

**MUST**

- **RCOMP-01** A component MUST be pure during render: it MUST NOT mutate props, state, context values, or variables declared outside it, and MUST NOT start requests, timers or subscriptions, or write to storage, in the function body. React may call the body more than once or discard the result, so side effects there run an unpredictable number of times. Put them in event handlers, or in an Effect when nothing the user did causes them ([hooks](./hooks.md)).
- **RCOMP-02** Props MUST be typed, with a type or interface named `<Component>Props` or inline for a trivial component, and optional props MUST get their defaults through destructuring (`{ size = 'medium' }`). `defaultProps` on function components was removed in React 19, and untyped props move every mistake from compile time to the browser.
- **RCOMP-03** Each element in a rendered list MUST have a `key` that is stable, unique among its siblings, and taken from the data (`product.id`, `line.productId`). React uses the key to match an element to its state and DOM node; a wrong key shows one row's input value, focus or animation on another row.
- **RCOMP-04** State updates MUST treat state as immutable: create a new array or object (`[...lines, line]`, `lines.map(…)`, `toSorted()`) instead of mutating the existing one, because React compares by reference and a mutated object looks unchanged, so the screen does not update.
- **RCOMP-05** The application MUST have an error boundary at the root, with a fallback that tells the user what happened and offers a way forward. Without a boundary, one render error removes the whole UI and leaves a blank page. The boundary MUST report the error to the error-reporting service ([error-handling](../../../07-quality-and-maintainability/error-handling.md)).
- **RCOMP-06** A submit handler MUST prevent duplicate submissions while the request is pending (disable the button or ignore the second submit) and MUST show the server's validation errors next to the fields, because double-clicks otherwise place two orders and silent failures leave the customer guessing. Payment and order endpoints also need server-side [idempotency](../../../06-api-and-integration/idempotency.md).

**MUST NOT**

- **RCOMP-07** A component MUST NOT be defined inside another component's body. The inner function is a new component type on every render, so React unmounts and remounts it, losing its state and focus and redoing its DOM work. Define it at module level and pass what it needs as props.
- **RCOMP-08** New code MUST NOT use class components, with one exception: an error boundary, which React can only express as a class (`static getDerivedStateFromError`, `componentDidCatch`). Write that class once, or use the `react-error-boundary` package as react.dev suggests.
- **RCOMP-09** On React 19 or later, new components MUST NOT use `forwardRef`; accept `ref` as a normal prop. react.dev states that `forwardRef` is no longer necessary in React 19 and will be deprecated. On React 18, `forwardRef` is still required.
- **RCOMP-10** List keys MUST NOT be generated during render (`Math.random()`, `crypto.randomUUID()`), and the array index MUST NOT be the key for a list that can be reordered, filtered, or have items inserted or removed. Random keys remount every row on every render; index keys attach row state to the wrong item after a change.
- **RCOMP-11** A component MUST NOT copy a prop into state to "keep it in sync" (`useState(props.quantity)` followed by an Effect that sets it again). The copy lags one render behind and breaks when the parent changes the prop. Use the prop directly, derive from it during render, or, when the copy is an intentional editable draft, name the prop `initialQuantity` and reset with a `key`.
- **RCOMP-12** Client-side form validation MUST NOT be the only validation. It can be bypassed by anyone with a browser console, so the server validates again ([validation](../../../07-quality-and-maintainability/validation.md), [input-validation](../../../08-security/input-validation.md)). Applies universal `VALID-05`.

**SHOULD**

- The application SHOULD have an error boundary around each independently failing region (a route, a widget such as recommendations), with the same kind of fallback as RCOMP-05.
- A component SHOULD do one thing you can name without "and". Split it when it has several unrelated pieces of state, when a part is reused, when a part has its own loading or error state, or when you need a comment to mark its regions.
- A component SHOULD accept `children` (or a named slot prop such as `footer`) instead of props that describe its content.
- A wrapper around a native element SHOULD extend that element's props (`React.ComponentProps<'button'>`) and pass the rest through, so `disabled`, `aria-*`, `type` and `ref` keep working.
- Variants SHOULD be one union prop (`variant: 'primary' | 'secondary' | 'danger'`) rather than several booleans that can contradict each other.
- Conditional rendering SHOULD use early returns for whole-component states (loading, error, empty) and `condition ? <A /> : <B />` or `condition && <A />` inline; guard `&&` against numbers (`lines.length > 0 && …`, not `lines.length && …`, which renders `0`).
- Simple forms SHOULD use uncontrolled inputs read through `FormData`, with native constraint attributes (`required`, `type="email"`, `min`, `pattern`).
- A button inside a form that does not submit SHOULD declare `type="button"`, because the default type is `submit`.

**SHOULD NOT**

- A component SHOULD NOT take more than about seven props or more than two boolean flags. That is the sign to split it or to move content into `children`.
- Props SHOULD NOT be spread blindly (`<ProductCard {...product} />`) onto a component that does not own that shape; it hides which fields are used and passes unknown attributes to the DOM.
- A component SHOULD NOT expose imperative methods through `useImperativeHandle` when a prop can express the same thing (`isOpen` instead of `ref.current.open()`).
- Code SHOULD NOT reach for a form library for a form with a few fields and no cross-field rules.

**MAY**

- A component MAY keep small private helper components in the same file when they are not used elsewhere, as long as they are declared at module level.
- React 19 projects MAY use `<form action>`, `useActionState`, `useFormStatus` and `useOptimistic` for mutations (section 5).

## 4. Responsibilities

| A component is responsible for | Not responsible for (and where it goes instead) |
| --- | --- |
| Returning JSX for its props and state | Fetching with raw `fetch`: API functions and query hooks ([state-management](./state-management.md)) |
| Local UI state (open, selected, draft input) | Remote data caching: the server-state library |
| Event handlers that call props or mutations | Multi-step business logic: a plain function in `model/` or a custom hook ([hooks](./hooks.md)) |
| Accessible markup and names ([general](./general.md)) | App-wide concerns (auth, theme): providers in `app/` |
| Its own loading, empty and error presentation | Catching its own render errors: the nearest error boundary |

| Kind of component | Where | Knows about the shop? | Fetches data? |
| --- | --- | --- | --- |
| Page | `pages/` or route files | Yes | Through feature hooks |
| Feature component (`OrderList`, `CheckoutForm`) | `features/<name>/components/` | Yes | Through its feature's hooks |
| Shared UI (`Button`, `Dialog`, `Price`) | `shared/ui/` | No | Never |

## 5. Implementation Guidelines

### Shape of a component file

Naming: components are PascalCase nouns in a file of the same name (`ProductCard.tsx`), the props type is `<Component>Props`, and handler props start with `on` (`onAddToCart`). The full React naming table is in [general](./general.md), section 5.

Imports, the props type, the component, then private helpers. One exported component per file. Inside the component: hooks first (always at the top level), then derived values, then handlers, then early returns, then the main JSX. Hooks come before any early return because of the Rules of Hooks ([hooks](./hooks.md), RHOOK-01).

### Props

- Type callbacks by what they mean, not by the DOM event: `onQuantityChange: (quantity: number) => void`, not `onChange: (e: ChangeEvent<HTMLInputElement>) => void`.
- Type `children` as `React.ReactNode`. Do not use `React.FC`; a plain function with typed props is simpler and is what react.dev shows.
- Pass the narrowest data that works. A `Price` takes `amountInCents` and `currency`, not the whole `Order`.
- Prefer required props. Each optional prop doubles the states to think about.

### Composition before prop drilling, and both before a store

Prop drilling is passing a prop through components that do not use it. Try these in order:

1. **Do nothing** if it is two levels. Explicit props are easy to follow.
2. **Lift the content up, pass it down as `children`.** If `CheckoutLayout` passes `customer` through only so that a deep `OrderSummary` gets it, let the page render `<CheckoutLayout summary={<OrderSummary customer={customer} />} />`. The layout no longer knows about `customer`.
3. **Move the state down** to the component that uses it, if only one subtree needs it.
4. **Context**, when many components at different depths need the same rarely changing value ([state-management](./state-management.md)).
5. **An external store**, only with a reason from the decision tree in [state-management](./state-management.md).

### Refs

- React 19+: declare `ref?: React.Ref<HTMLInputElement>` in the props and put it on the element. A ref callback may return a cleanup function.
- Use refs for focus, scroll, measurement, media playback and third-party widgets. If a prop can express it, use a prop.

### Lists and keys

Keys come from the data. If the data has no ID (lines the customer is adding to a not-yet-saved form), create one when the item is created (`crypto.randomUUID()` in the event handler) and store it with the item. An index key is acceptable only for a static list that never reorders and whose rows hold no state. Changing a component's `key` on purpose is the correct way to reset its state (`<ShippingAddressForm key={selectedAddressId} … />`).

### Error boundaries

Official docs: [Catching rendering errors with an Error Boundary](https://react.dev/reference/react/Component#catching-rendering-errors-with-an-error-boundary).

- Place one at the root (last resort: "Something went wrong", reload), one per route, and one around any widget that should fail alone.
- A boundary catches errors thrown while rendering, in Effects, and (React 19) in Actions and transitions. It does not catch errors in ordinary event handlers or in async code outside a transition; handle those where they happen and show them in the UI.
- Give the fallback a retry. With a server-state library, reset its failed queries on retry (TanStack Query: `QueryErrorResetBoundary`).
- Expected failures (404 for an order, validation errors) are states the component renders, not errors for a boundary.
- React 19: `createRoot` accepts `onCaughtError`, `onUncaughtError` and `onRecoverableError`; wire error reporting there once.

### Forms

Official docs: [`<form>`](https://react.dev/reference/react-dom/components/form), [`useActionState`](https://react.dev/reference/react/useActionState), [`useOptimistic`](https://react.dev/reference/react/useOptimistic), [`useFormStatus`](https://react.dev/reference/react-dom/hooks/useFormStatus).

| | Uncontrolled | Controlled |
| --- | --- | --- |
| Who holds the value | The DOM; read on submit via `FormData` | React state (`value` + `onChange`) |
| Use when | Values are only needed on submit | The UI reacts while typing: live validation, formatting, dependent fields, a disabled submit |
| Cost | None | A render per keystroke; more code |

- An input is one or the other for its whole life. `value` without `onChange`, or switching between `undefined` and a string, is a bug React warns about.
- Form state is not global state. Keep it in the form; do not mirror keystrokes into a store or the server-state cache.
- **React 19 form actions.** Pass an async function to `<form action={…}>`. React runs it in a transition, gives it the `FormData`, and tracks the pending state. `useActionState(action, initialState)` returns `[state, formAction, isPending]`, where `state` is what the action last returned, which is the place for server errors. `useFormStatus()` reads the pending state of the parent form from a child such as a submit button. `useOptimistic(state, reducer)` shows the expected result while the request runs and falls back to the real state when it settles. React resets uncontrolled fields when the action completes, so return the submitted values in the action state and feed them back through `defaultValue` if the form must keep them after a failed submit (verify the reset behaviour against the installed version).
- **Without form actions (React 18, or by choice):** `onSubmit` with `event.preventDefault()`, read `new FormData(event.currentTarget)`, and call the mutation from the server-state library, whose `isPending` and `error` replace `useActionState`.
- **A form library** (React Hook Form, TanStack Form) earns its place when the form has many fields, field arrays, cross-field or async validation, or multi-step state. Use the same schema for client validation as for the API request type so they cannot drift. Use what the project already has.
- In Next.js, Server Actions and their security rules are covered in [nextjs/server-components](../nextjs/server-components.md) and [nextjs/data-fetching](../nextjs/data-fetching.md).

## 6. Decision Criteria

```text
Should I split this component?
├─ A part is used elsewhere                               → extract to its own file.
├─ A part has its own state, data or error handling       → extract; it can load and fail alone.
├─ The file needs comments to separate regions, or the
│  JSX nests so deep you scroll to match tags             → extract at those regions.
└─ None of these                                          → leave it. Do not split by line count alone,
                                                            and do not create a "View" + "Container" pair by default.
```

```text
Controlled or uncontrolled input?
├─ Value needed only on submit                            → uncontrolled + FormData.
├─ UI reacts to the value while typing                    → controlled.
└─ Many fields / field arrays / cross-field rules         → the project's form library.
```

```text
How do I submit?
├─ React 19+, and the project uses form actions           → <form action> + useActionState.
├─ Project has a server-state library                     → onSubmit + its mutation hook.
└─ Neither                                                → onSubmit + local pending/error state.
(Next.js Server Actions: see the Next.js files.)
```

```text
A deep component needs a value from the top.
├─ ≤ 2 levels                                             → pass the prop.
├─ Middle components only forward it                      → pass JSX as children/slot instead.
├─ Many consumers, value changes rarely                   → context.
└─ Many consumers, changes often, needs selectors         → see state-management.md.
```

## 7. Recommended Examples

A typed, composable card (React 19: `ref` is a prop):

```tsx
// Correct — features/catalog/components/ProductCard.tsx
import type { ReactNode, Ref } from 'react';
import { Price } from '@/shared/ui/Price';
import type { Product } from '../api/products.schemas';

type ProductCardProps = {
  product: Product;
  /** Buttons or links shown under the price; the caller decides what the card can do. */
  actions?: ReactNode;
  ref?: Ref<HTMLElement>;
};

export function ProductCard({ product, actions, ref }: ProductCardProps) {
  return (
    <article ref={ref} aria-labelledby={`product-${product.id}`}>
      <img src={product.imageUrl} alt="" loading="lazy" width={320} height={320} />
      <h3 id={`product-${product.id}`}>{product.name}</h3>
      <Price amountInCents={product.priceInCents} currency={product.currency} />
      {product.stock === 0 ? <p>Out of stock</p> : actions}
    </article>
  );
}
```

```tsx
// Correct — the list decides what each card can do
export function ProductGrid({ filters }: { filters: ProductFilters }) {
  const { data: products, isPending, error, refetch } = useProducts(filters);

  if (isPending) return <ProductGridSkeleton />;
  if (error) return <ErrorMessage error={error} onRetry={() => refetch()} />;
  if (products.length === 0) return <p>No products match these filters.</p>;

  return (
    <ul className="product-grid">
      {products.map((product) => (
        <li key={product.id}>
          <ProductCard product={product} actions={<AddToCartButton product={product} />} />
        </li>
      ))}
    </ul>
  );
}
```

`ProductCard` has three props and no knowledge of the cart. The same card works in search results, in order history with a "Buy again" action, and in a story or test with no actions.

Error boundaries by region, with `react-error-boundary`:

```tsx
// Correct — pages/ProductDetailPage.tsx
import { ErrorBoundary } from 'react-error-boundary';

export function ProductDetailPage() {
  const { productId } = useProductRouteParams();
  return (
    <main>
      <ProductDetails productId={productId} />
      <ErrorBoundary
        resetKeys={[productId]}
        onError={(error, info) => reportError(error, { componentStack: info.componentStack })}
        fallback={<p>Recommendations are unavailable right now.</p>}
      >
        <Recommendations productId={productId} />
      </ErrorBoundary>
    </main>
  );
}
```

If recommendations fail, the customer can still buy the product. The route-level boundary above this page catches everything else.

A checkout form with a form action (React 19+):

```tsx
// Correct — features/checkout/components/CheckoutForm.tsx
import { useActionState, useId } from 'react';
import { useFormStatus } from 'react-dom';
import { ApiError } from '@/shared/api/http';
import { placeOrder } from '../api/checkout.api';
import { parseShippingAddress, type ShippingAddressErrors } from '../model/shipping-address';

type CheckoutState = {
  message?: string;
  fieldErrors: ShippingAddressErrors;
  values: Record<string, string>;
};

const initialState: CheckoutState = { fieldErrors: {}, values: {} };

type CheckoutFormProps = { cartId: string; onOrderPlaced: (orderId: string) => void };

export function CheckoutForm({ cartId, onOrderPlaced }: CheckoutFormProps) {
  const emailId = useId();
  const emailErrorId = useId();

  const [state, submitAction] = useActionState(
    async (_previous: CheckoutState, formData: FormData): Promise<CheckoutState> => {
      const values = Object.fromEntries(formData) as Record<string, string>;
      const parsed = parseShippingAddress(values); // same schema as the API request type
      if (!parsed.ok) return { message: 'Please check the highlighted fields.', fieldErrors: parsed.errors, values };

      try {
        const order = await placeOrder({ cartId, shippingAddress: parsed.value });
        onOrderPlaced(order.id);
        return initialState;
      } catch (error: unknown) {
        if (error instanceof ApiError && error.kind === 'validation') {
          return { message: error.message, fieldErrors: error.fieldErrors ?? {}, values };
        }
        return { message: checkoutErrorMessage(error), fieldErrors: {}, values };
      }
    },
    initialState,
  );

  return (
    <form action={submitAction} noValidate>
      {state.message && <p role="alert">{state.message}</p>}

      <label htmlFor={emailId}>Email</label>
      <input
        id={emailId}
        name="email"
        type="email"
        autoComplete="email"
        required
        defaultValue={state.values.email}
        aria-invalid={state.fieldErrors.email ? true : undefined}
        aria-describedby={state.fieldErrors.email ? emailErrorId : undefined}
      />
      {state.fieldErrors.email && <p id={emailErrorId}>{state.fieldErrors.email[0]}</p>}

      {/* street, city, postal code, country follow the same pattern */}
      <PlaceOrderButton />
    </form>
  );
}

function PlaceOrderButton() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending}>
      {pending ? 'Placing order…' : 'Place order'}
    </button>
  );
}
```

Inputs are uncontrolled, pending state comes from React, the button cannot be pressed twice, server field errors land next to their fields, and the values survive a failed submit.

An optimistic quantity change (React 19+):

```tsx
// Correct — features/cart/components/CartLineItem.tsx
import { startTransition, useOptimistic } from 'react';

export function CartLineItem({ line }: { line: CartLine }) {
  const updateQuantity = useUpdateCartLineQuantity(); // mutation hook; refreshes the cart on success
  const [optimisticQuantity, setOptimisticQuantity] = useOptimistic(line.quantity);

  function handleQuantityChange(quantity: number) {
    startTransition(async () => {
      setOptimisticQuantity(quantity);            // shown at once
      await updateQuantity.mutateAsync({ productId: line.productId, quantity });
    });                                           // on failure React falls back to line.quantity
  }

  return (
    <li>
      <span>{line.productName}</span>
      <QuantityInput productName={line.productName} value={optimisticQuantity} max={line.maxQuantity} onChange={handleQuantityChange} />
      {updateQuantity.isError && <p role="alert">Could not update the quantity. Please try again.</p>}
    </li>
  );
}
```

## 8. Anti-Patterns

```tsx
// Incorrect — component defined inside a component, index key, mutation, prop copied to state
function Cart({ lines }: { lines: CartLine[] }) {
  const [items, setItems] = useState(lines);            // RCOMP-11: stale when `lines` changes
  useEffect(() => setItems(lines), [lines]);            // …patched with an Effect, one render late

  const Row = ({ line }: { line: CartLine }) => (       // RCOMP-07: new type each render, remounts
    <li><QuantityInput value={line.quantity} … /></li>
  );

  function handleRemove(index: number) {
    items.splice(index, 1);                             // RCOMP-04: mutates state
    setItems(items);                                    // same reference: no re-render
  }

  return <ul>{items.map((line, i) => <Row key={i} line={line} />)}</ul>;  // RCOMP-10
}
```

After removing the first line, the second line's quantity input shows the first line's draft value, and every keystroke elsewhere remounts all rows. Use `lines` directly, declare `CartRow` at module level, key by `line.productId`, and remove through the mutation that owns the cart.

```tsx
// Incorrect — configuration instead of composition
<ProductCard
  product={product}
  showAddToCart
  showBuyAgain={false}
  showWishlistButton
  isCompact
  isInOrderHistory={false}
  onAddToCart={…} onBuyAgain={…} onWishlist={…}
/>
```

Every new screen adds a flag, and the card must know about the cart, orders and wishlist. Pass `actions` as JSX.

```tsx
// Incorrect — impure render
let renderedProducts = 0;
function ProductCard({ product }: ProductCardProps) {
  renderedProducts++;                                   // RCOMP-01: mutates outside state
  product.name = product.name.trim();                   // RCOMP-01: mutates a prop
  localStorage.setItem('lastViewed', product.id);       // RCOMP-01: side effect in render
  …
}
```

```tsx
// Incorrect on React 19+ — legacy patterns
const TextInput = forwardRef<HTMLInputElement, TextInputProps>((props, ref) => <input ref={ref} {...props} />); // RCOMP-09
TextInput.defaultProps = { type: 'text' };              // RCOMP-02: removed for function components
class OrderHistory extends React.Component { … }        // RCOMP-08
```

```tsx
// Incorrect — every keystroke of a checkout form in a global store
<input value={checkoutStore.email} onChange={(e) => dispatch(setCheckoutEmail(e.target.value))} />
```

The whole app re-renders per keystroke for a value only this form needs. Keep it in the form.

## 9. Exceptions

- **Error boundary classes** (RCOMP-08), and existing class components that are not being changed.
- **React 18 projects** keep `forwardRef` (RCOMP-09) and `<Context.Provider>`.
- **Index keys** for static, never-reordered, stateless lists such as a fixed set of skeleton placeholders (RCOMP-10).
- **Draft state initialised from a prop** is legitimate when the user edits a copy and saves or cancels. Name the prop `initial…` and reset with `key` (RCOMP-11).
- **Design-system components** may have more props than feature components, because they wrap native elements and pass their attributes through.
- **Third-party widgets** may need `useImperativeHandle` to expose a small imperative API.

When deviating, name the rule ID and the reason, and record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] No component is declared inside another component's body.
- [ ] No side effect, mutation of props or state, or module-level write happens during render; the app behaves the same under `<StrictMode>`.
- [ ] Props are typed; no `defaultProps`, `propTypes`, `React.FC`, or (React 19+) `forwardRef` in new code.
- [ ] Every list has keys from data IDs; no random keys, no index keys on dynamic lists.
- [ ] No `useState(prop)` plus syncing Effect; state updates create new objects and arrays.
- [ ] No component has grown past about seven props or two boolean flags without being split or switched to `children`.
- [ ] The root and each route have an error boundary with a useful fallback, and errors are reported.
- [ ] Each form: labelled inputs, submit disabled while pending, server errors shown by field, double submit impossible, works with the keyboard and Enter.
- [ ] Form state lives in the form, not in a global store.
- [ ] Buttons inside forms that do not submit have `type="button"`.
