# React: Performance

> Scope: making a React UI fast enough, in order of pay-off: measuring, the React Compiler and manual memoisation, render scope, long lists, code splitting, and responsiveness during heavy updates. General performance method is in the universal performance files; server rendering and caching strategy are in the Next.js files.
> Rule ID prefix: `RPERF`
> Related: [general](./general.md), [components](./components.md), [hooks](./hooks.md), [state-management](./state-management.md), [performance-principles](../../../10-performance-and-reliability/performance-principles.md), [nextjs/rendering](../nextjs/rendering.md)

## At a glance

- **RPERF-01, RPERF-02** Add a speed-only optimisation (`memo`, `useMemo`, `useCallback`, virtualisation, a state-library change) only with evidence, measured in a production or profiling build with CPU throttling. Put the evidence and the result in the change description.
- **RPERF-03** Paginate, load incrementally or virtualise any list that can render more than a few hundred rows at once.
- **RPERF-04, RPERF-06, RPERF-07** With the React Compiler enabled: follow the Rules of React, add no `useMemo`, `useCallback` or `memo` by default (only for precise control), and never remove existing memoisation in bulk.
- **RPERF-05** Same as RHOOK-06: never compute derived data in an Effect and store it in state.
- **RPERF-08** Never rely on `useMemo` or `useCallback` for correctness.
- **RPERF-09** Same as RCOMP-03, RCOMP-10: never use unstable or index-based keys on dynamic lists.

## 1. Purpose

React is fast by default for most screens. Performance work goes wrong in two directions: none at all until a product list with two thousand rows freezes the page, or `useMemo`, `useCallback` and `memo` wrapped around everything "to be safe", which adds code, hides bugs and often makes nothing faster. This file tells the agent what to do before there is a problem (cheap structural habits), what to do when there is one (measure, then fix the cause), and what not to do at all. It applies to React 18 and 19; the React Compiler section depends on whether the project has it enabled.

**Versions.** Checked against react.dev in December 2026 (React 19.3). At that time react.dev describes the React Compiler as stable, designed to work best with React 19 and also supporting React 17 and 18. Check the project: the installed `react` version, whether `babel-plugin-react-compiler` is in `package.json` and enabled in the build config, and the version of `eslint-plugin-react-hooks`.

Official docs: [React Compiler](https://react.dev/learn/react-compiler/introduction), [compiler installation](https://react.dev/learn/react-compiler/installation), [`useMemo`](https://react.dev/reference/react/useMemo), [`memo`](https://react.dev/reference/react/memo), [`lazy`](https://react.dev/reference/react/lazy), [`useTransition`](https://react.dev/reference/react/useTransition), [`useDeferredValue`](https://react.dev/reference/react/useDeferredValue), [`<Profiler>`](https://react.dev/reference/react/Profiler), [React Performance Tracks](https://react.dev/reference/dev-tools/react-performance-tracks).

## 2. Core Principles

- **Measure before and after.** Intuition about what is slow in a React tree is usually wrong. A change with no measurement is a guess that costs readability. This is the universal rule in [performance-principles](../../../10-performance-and-reliability/performance-principles.md) applied to rendering.
- **Structure first, memoisation last.** Most unnecessary rendering comes from state placed too high, context that changes too often, or Effects that set state. Fixing the structure removes the work; memoisation only hides it.
- **Do less work rather than the same work faster.** Rendering 20 visible rows instead of 2,000, loading the checkout code only on the checkout route, and not computing what is not shown beat any micro-optimisation.
- **Re-rendering is not the problem; slow rendering is.** React re-running a cheap component is normal and costs microseconds. Chase renders only when the profiler shows they are slow or very frequent.
- **Memoisation is a contract you must keep.** `memo` works only if every prop is stable; one inline object breaks it silently. The compiler keeps that contract mechanically, which is why manual memoisation is now the exception.
- **The user's experience is the metric.** Interaction latency, time to content and bundle size on a mid-range phone, not render counts on a developer laptop.

## 3. Mandatory Rules

**MUST**

- **RPERF-01** Before adding an optimisation whose only purpose is speed (`memo`, `useMemo`, `useCallback`, virtualisation, a state-library change), the agent MUST have evidence of the problem: a profiler recording, a measured interaction, a Web Vitals regression, or a list whose size is known to be large. The evidence, and the result after the change, go in the change description. Without it there is no way to tell whether the added complexity bought anything.
- **RPERF-02** Performance MUST be measured in a production build (or the profiling build) with CPU throttling, not in development mode, because development mode double-renders under Strict Mode and runs extra checks, so its timings are not representative.
- **RPERF-03** A list that can render more than a few hundred rows at once MUST be paginated, loaded incrementally, or virtualised (windowed), because DOM size, not React, becomes the cost: thousands of nodes slow layout, scrolling and memory on every device. Prefer server-side pagination ([pagination-filtering-sorting](../../../05-data-and-persistence/pagination-filtering-sorting.md)); virtualise when the design requires one long scroll.
- **RPERF-04** In a project with the React Compiler enabled, components and hooks MUST follow the [Rules of React](https://react.dev/reference/rules) (pure render, no mutation of props or state, hooks at the top level), because the compiler skips any component it cannot prove safe, and a lint suppression can make it optimise code that is not safe.

**MUST NOT**

- **RPERF-05** Same rule as RHOOK-06 in [hooks](./hooks.md): never compute derived data in an Effect and store it in state; compute it during render.
- **RPERF-06** In a project with the React Compiler enabled, new code MUST NOT add `useMemo`, `useCallback` or `memo` as a default. react.dev recommends relying on the compiler for new code and using `useMemo`/`useCallback` only as an escape hatch for precise control (for example a memoised value used as an Effect dependency). Blanket manual memoisation there is noise that hides the cases that matter.
- **RPERF-07** Existing `useMemo`, `useCallback` and `memo` MUST NOT be removed in bulk when a project adopts the compiler. react.dev advises leaving existing memoisation in place or testing carefully before removing it, because removal can change the compiler's output and Effect behaviour.
- **RPERF-08** `useMemo` and `useCallback` MUST NOT be relied on for correctness. React may discard a memoised value, so code that breaks without the cache (for example an Effect that must not re-run) is a bug. Fix the dependency structure instead ([hooks](./hooks.md)).
- **RPERF-09** Same rule as RCOMP-03 and RCOMP-10 in [components](./components.md): list keys are stable and from the data, never generated during render or index-based on dynamic lists.

**SHOULD**

- State SHOULD live as low in the tree as possible, and components that change often SHOULD be separated from expensive siblings, so a change re-renders a small subtree ([state-management](./state-management.md)).
- Expensive subtrees that do not depend on a parent's changing state SHOULD be passed as `children`, which React does not re-render when only the parent's own state changes.
- Routes and heavy, rarely used components (a rich-text editor, a chart, an admin section) SHOULD be code-split with `lazy` and `<Suspense>`.
- Updates that make typing or clicking feel slow SHOULD be marked non-urgent with `useTransition` or `useDeferredValue` before any memoisation is tried.
- Images SHOULD have explicit `width` and `height`, `loading="lazy"` below the fold, and appropriately sized sources.
- A new dependency SHOULD be checked for its bundle cost ([JavaScript and TypeScript](../javascript-and-typescript/general.md), section 6).
- A new project on React 19 SHOULD enable the React Compiler and its lint rules from the start.

**SHOULD NOT**

- Code SHOULD NOT wrap a cheap calculation in `useMemo`. Filtering a 50-item array is faster than the bookkeeping.
- Components SHOULD NOT be wrapped in `memo` when their props are new objects, arrays, functions or `children` on every render; the comparison then always fails and only adds cost.
- Context SHOULD NOT carry rapidly changing values ([state-management](./state-management.md)).
- A network request SHOULD NOT be fired on every keystroke; debounce the value that feeds the query, and let the server-state library cancel superseded requests.
- Code SHOULD NOT split bundles so finely that a single screen needs many sequential chunk requests. Split by route and by heavy feature.

**MAY**

- Without the compiler, a component MAY be wrapped in `memo`, and values in `useMemo`/`useCallback`, when RPERF-01 evidence shows the re-render is slow and its props can be made stable.
- With the compiler, a component or hook MAY opt out with the `"use no memo"` directive as a temporary measure when the compiler output is wrong; the line carries a comment and a follow-up issue.
- On React 19.2+, `<Activity mode="hidden">` MAY be used to keep the state of hidden UI (a tab, a previous step) and pre-render it at low priority.

## 4. Responsibilities

| Concern | Owner |
| --- | --- |
| Not re-fetching the same data; background refresh | Server-state cache ([state-management](./state-management.md)) |
| How much is rendered at once | Pagination or virtualisation in the list component |
| How much JavaScript is downloaded per route | Route-level `lazy`, the bundler, dependency choices |
| Which components re-render | State placement and composition first; the compiler or manual memoisation second |
| Responsiveness during heavy updates | `useTransition`, `useDeferredValue` |
| Server rendering, streaming, static generation | The framework ([nextjs/rendering](../nextjs/rendering.md)) |
| API response time, query count | The backend ([query-optimization](../../../05-data-and-persistence/query-optimization.md)); do not hide a slow endpoint behind frontend tricks |

## 5. Implementation Guidelines

### Measuring

1. Reproduce the slow interaction in a production build with 4x–6x CPU throttling in the browser's Performance panel.
2. Record with the React DevTools Profiler: which components rendered, how long each took, and why (enable "record why each component rendered").
3. On React 19.2 or later, read the React Performance Tracks in the Chrome Performance panel: the Scheduler track shows what React was working on by priority, and the Components track shows the rendered tree and timing.
4. Check the user-facing numbers: Core Web Vitals (INP for interactions, LCP for loading, CLS for layout shift) from field data when the project collects them.
5. For download cost, run the bundler's analyser and look at the largest modules per route.
6. Change one thing, measure again, and keep the change only if the number moved.

### The React Compiler

What it does: at build time it memoises components, hooks, values and callbacks automatically, more precisely than hand-written `useMemo`/`useCallback`/`memo` in most cases. What it does not do: it does not virtualise lists, split bundles, fix state placed too high, or make a slow calculation fast the first time it runs.

- **Is it on?** Look for `babel-plugin-react-compiler` in the build config (for Vite, in the React plugin's Babel setup; for Next.js, the `reactCompiler` option, see [nextjs/general](../nextjs/general.md)). In React DevTools, compiled components show a "Memo ✨" badge.
- **Compiler on, new code:** write plain code. No `useMemo`, `useCallback` or `memo` unless you need precise control, and then say why in a comment (RPERF-06).
- **Compiler on, existing code:** leave existing manual memoisation alone unless you test the removal (RPERF-07).
- **Compiler off (React 18 without it, or not adopted):** the manual tools still apply, under RPERF-01. Do not enable the compiler as a side effect of another task; propose it separately, because the rollout depends on how well the codebase follows the Rules of React.
- **Linting:** `eslint-plugin-react-hooks` version 6 and later carries the compiler-powered rules. Which preset includes them depends on the plugin version, so check the installed version's README. A violation means the compiler skips that component, not that the build fails.
- **React 17 and 18:** the compiler supports them through its `target` option and a runtime package. Verify the setup against the [compiler documentation](https://react.dev/reference/react-compiler/target) for the installed version.

### Reducing render scope by structure

In order of preference:

1. **Move state down** into the component that uses it. An `isHovered` state in `ProductGrid` re-renders every card; in `ProductCard` it re-renders one.
2. **Lift content up** and pass it as `children`. The parent that owns fast-changing state receives already-created elements, which React skips.
3. **Split the component** so the part that changes often is small.
4. **Split or narrow context** so consumers subscribe only to what they read.
5. **Derive during render** instead of syncing with Effects.
6. Only then, without the compiler: `memo` on the expensive child, with stable props.

### Long lists

- First choice: the server pages the data and the UI shows a page or uses "load more".
- When the design needs a long continuous list (order history with hundreds of rows, a large catalogue grid), virtualise with the library the project has, or a maintained one such as TanStack Virtual or `react-window`. Check its current API against the installed version.
- Virtualised lists still need stable keys, a fixed or measured row height, and accessible semantics: test keyboard navigation and screen-reader row counts, because only visible rows are in the DOM.
- CSS `content-visibility: auto` is a cheaper option for moderately long static content; verify browser support against the project's targets.

### Code splitting

```tsx
const CheckoutPage = lazy(() => import('@/pages/CheckoutPage'));
```

- `lazy` must be called at module level, never inside a component, or the component is recreated on every render and loses its state.
- Wrap lazy routes in `<Suspense>` with a fallback that matches the layout, and in an error boundary that offers a reload when a chunk fails to load (a deploy may have replaced it).
- Split at routes first, then at heavy components that most visits do not open.
- Preload on intent when it helps: start the `import()` when the customer hovers or focuses the "Checkout" link.
- With a framework, route-level splitting is automatic; see [nextjs/app-router](../nextjs/app-router.md).

### Responsiveness

- `useDeferredValue(value)`: the input updates at once while the expensive part of the tree renders with the previous value, then catches up. Good for filtering a large client-side list while typing.
- `useTransition`: mark a state update as non-urgent (`startTransition(() => setTab('reviews'))`) so React keeps the current UI interactive and can interrupt the render.
- Neither reduces network traffic. Debounce the query input for that.

## 6. Decision Criteria

```text
Something feels slow. What do I do?
1. Measure in a production build (section 5). What is slow?
   ├─ Download/startup (large bundle, slow LCP)
   │    → analyse the bundle; code-split routes and heavy components; replace or lazy-load large dependencies.
   ├─ Waiting for data
   │    → not a React problem. Cache/prefetch (state-management.md), fix the endpoint, show a skeleton.
   ├─ One interaction renders too much of the tree
   │    → move state down / pass children / split context. Re-measure.
   │      Still slow and no compiler? → memo the expensive child with stable props.
   ├─ One component's render is slow
   │    ├─ too many DOM nodes   → paginate or virtualise.
   │    └─ heavy calculation    → move it to the server or out of render; with no compiler, useMemo it.
   ├─ Typing or clicking is janky while results update
   │    → useDeferredValue / useTransition.
   └─ Nothing measurable
        → stop. Do not optimise.
```

```text
Should I write useMemo / useCallback / memo here?
├─ Compiler enabled?
│   ├─ yes → no, unless you need precise control (e.g. an Effect dependency that must be stable). Comment why.
│   └─ no  → Is there profiler evidence this render or calculation is slow?
│            ├─ no  → no.
│            └─ yes → Can the structure be fixed instead (state down, children, derive)?
│                     ├─ yes → do that.
│                     └─ no  → yes: memoise, make sure every dependency/prop is stable, and re-measure.
```

```text
Should this list be virtualised?
├─ Can the server page it and the design accepts pages / "load more"? → paginate. Stop.
├─ Fewer than a few hundred simple rows, measured fine on a throttled CPU? → render normally.
└─ Otherwise → virtualise.
```

## 7. Recommended Examples

State moved down, expensive content passed as children:

```tsx
// Correct — the drawer's open state re-renders only the drawer shell
function CartDrawer({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button type="button" aria-expanded={isOpen} onClick={() => setIsOpen((open) => !open)}>
        Cart
      </button>
      {isOpen && <aside aria-label="Cart">{children}</aside>}
    </>
  );
}

// The page creates <CartContents /> once; toggling the drawer does not re-render ProductGrid.
export function ProductListPage() {
  return (
    <main>
      <CartDrawer>
        <CartContents />
      </CartDrawer>
      <ProductGrid />
    </main>
  );
}
```

Keeping typing responsive while a large client-side list filters:

```tsx
// Correct — features/orders/components/OrderSearch.tsx
import { useDeferredValue, useState } from 'react';

export function OrderSearch({ orders }: { orders: Order[] }) {
  const [term, setTerm] = useState('');
  const deferredTerm = useDeferredValue(term);
  const isStale = term !== deferredTerm;

  // Derived during render. With the React Compiler this is memoised automatically.
  const matches = orders.filter((order) => matchesOrder(order, deferredTerm));

  return (
    <>
      <label>
        Search orders
        <input type="search" value={term} onChange={(event) => setTerm(event.target.value)} />
      </label>
      <div aria-busy={isStale} style={{ opacity: isStale ? 0.6 : 1 }}>
        <OrderList orders={matches} />
      </div>
    </>
  );
}
```

Route-level code splitting with a boundary:

```tsx
// Correct — app/router.tsx
import { lazy, Suspense } from 'react';
import { ErrorBoundary } from 'react-error-boundary';

const CheckoutPage = lazy(() => import('@/pages/CheckoutPage'));
const OrderHistoryPage = lazy(() => import('@/pages/OrderHistoryPage'));

export function LazyRoute({ children }: { children: ReactNode }) {
  return (
    <ErrorBoundary FallbackComponent={RouteLoadError}>
      <Suspense fallback={<PageSkeleton />}>{children}</Suspense>
    </ErrorBoundary>
  );
}
```

Manual memoisation where it is justified (project without the compiler; profiler showed the 400-row table re-rendering in 180 ms on every keystroke of an unrelated notes field):

```tsx
// Correct — measured, stable props, comment states the evidence
const OrderTable = memo(function OrderTable({ orders, onSelect }: OrderTableProps) {
  /* renders ~400 rows */
});

function OrderAdminPage() {
  const { data: orders = EMPTY_ORDERS } = useOrders();   // module-level constant: stable when undefined
  const [notes, setNotes] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<string>();

  // Stable identity so memo(OrderTable) can skip; without it the table re-rendered on each keystroke (180 ms → 2 ms).
  const handleSelect = useCallback((orderId: string) => setSelectedOrderId(orderId), []);

  return (
    <>
      <textarea value={notes} onChange={(event) => setNotes(event.target.value)} aria-label="Notes" />
      <OrderTable orders={orders} onSelect={handleSelect} />
    </>
  );
}
```

Moving the notes field into its own component would remove the need for all three memoisation calls, and is the better fix when the layout allows it.

## 8. Anti-Patterns

```tsx
// Incorrect — memoisation by reflex (RPERF-01, RPERF-06)
const ProductCard = memo(function ProductCard({ product, onAdd }: ProductCardProps) {
  const name = useMemo(() => product.name.trim(), [product.name]);
  const price = useMemo(() => formatPrice(product.priceInCents, product.currency), [product]);
  const handleClick = useCallback(() => onAdd(product.id), [onAdd, product.id]);
  …
});

// …and the parent defeats it anyway:
<ProductCard product={product} onAdd={(id) => addToCart.mutate({ productId: id, quantity: 1 })} />
```

Three caches for string operations, and `memo` never hits because `onAdd` is a new function each render. More code, no gain. Write the plain component.

```tsx
// Incorrect — derived state through an Effect (RPERF-05)
const [visibleProducts, setVisibleProducts] = useState<Product[]>([]);
useEffect(() => {
  setVisibleProducts(products.filter((product) => product.category === category));
}, [products, category]);
```

Two renders per change, one of them showing the wrong list. `const visibleProducts = products.filter(…)`.

```tsx
// Incorrect — rendering everything (RPERF-03) with unstable keys (RPERF-09)
<ul>
  {allOrders.map((order) => (            // 5,000 orders
    <OrderRow key={crypto.randomUUID()} order={order} />
  ))}
</ul>
```

Five thousand rows are created and destroyed on every render. Page the query; key by `order.id`.

```tsx
// Incorrect — lazy inside a component
function App() {
  const CheckoutPage = lazy(() => import('@/pages/CheckoutPage')); // new component type each render
  …
}
```

```tsx
// Incorrect — "optimising" in development mode, by counting renders
console.log('ProductCard rendered');   // and then adding memo until the log is quiet
```

Render counts in development (doubled by Strict Mode) say nothing about speed (RPERF-02). Use the profiler on a production build.

```tsx
// Incorrect — mutation that silently disables the compiler for this component (RPERF-04)
function CartTotals({ lines }: { lines: CartLine[] }) {
  lines.sort((a, b) => a.productName.localeCompare(b.productName)); // mutates a prop
  …
}
```

Use `lines.toSorted(…)`.

## 9. Exceptions

- **Known-large data.** A list or table that is large by requirement (RPERF-03) is designed with pagination or virtualisation from the start; the requirement is the evidence for RPERF-01.
- **Library and design-system code** that will be used in unknown contexts MAY memoise more defensively when the compiler is not guaranteed in consumers' builds.
- **Stable identity for non-performance reasons.** A function passed to a third-party API that subscribes by identity may need `useCallback` or `useEffectEvent` regardless of speed; say so in a comment.
- **Animation and canvas code** often works outside React's render cycle with refs and `requestAnimationFrame`; that is an accepted escape hatch inside one wrapper component.
- **Compiler opt-outs** (`"use no memo"`) are temporary and tracked.

When deviating, name the rule ID and the reason, and record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] I checked whether the React Compiler is enabled in this project before deciding how to write memoisation.
- [ ] Every `memo`, `useMemo` or `useCallback` I added has evidence (compiler off) or a stated need for precise control (compiler on), written in a comment or the change description.
- [ ] I removed no existing memoisation without testing the result.
- [ ] Measurements were taken in a production build with CPU throttling, before and after.
- [ ] No derived value is stored in state via an Effect.
- [ ] No list renders an unbounded number of rows; large lists are paged or virtualised and still keyboard-accessible.
- [ ] All list keys are stable IDs from the data.
- [ ] New routes and heavy optional components are lazy-loaded, with a Suspense fallback and an error boundary; `lazy` is called at module level.
- [ ] State I added lives in the lowest component that needs it; no fast-changing value went into context.
- [ ] Any new dependency's bundle cost was checked.
- [ ] Lint passes, including the compiler-powered rules where the project enables them.
