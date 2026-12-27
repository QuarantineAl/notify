# React: State Management

> Scope: deciding where each piece of state lives in a React app (local, lifted, URL, form, context, server-state cache, external store), and how remote data is fetched, cached and changed. Hook mechanics are in hooks.md; render cost is in performance.md; Next.js server-side data is in the Next.js files.
> Rule ID prefix: `RSTATE`
> Related: [general](./general.md), [components](./components.md), [hooks](./hooks.md), [performance](./performance.md), [JavaScript and TypeScript](../javascript-and-typescript/general.md), [nextjs/data-fetching](../nextjs/data-fetching.md), [caching](../../../05-data-and-persistence/caching.md)

## At a glance

- **RSTATE-01, RSTATE-06** Remote data has one owner: the server-state cache or the framework's data layer, never also `useState`, context or a client store. Never store what can be computed from props, state, the URL or the cache.
- **RSTATE-02, RSTATE-03** After a successful mutation, invalidate or update every affected query (placing an order: cart and order list). A query key includes every variable the query function uses (IDs, filters, page, sort).
- **RSTATE-04** State that should survive a reload, a shared link or the back button (search, filters, sort, page, selected tab, open order) lives in the URL, through the router.
- **RSTATE-05** Without the React Compiler, keep a context value referentially stable when its content has not changed (`useMemo`, or pass state directly).
- **RSTATE-07** Never add an external client-state library (Redux Toolkit, Zustand, Jotai, MobX) unless the section 6 tree ends there and the reason is recorded in `.ai/project/profile.md` or an ADR.
- **RSTATE-08, RSTATE-09** Never persist secrets or long-lived credentials in client state saved to `localStorage` or `sessionStorage`. Never mutate state in place.

## 1. Purpose

"State management" in React is mostly a question of ownership: who holds this value, who may change it, and how long it lives. The common failures are a global store adopted on day one and filled with everything, server data copied into client state where it goes stale, context used as a store until the whole tree re-renders, and filters kept in component state so that a shared link opens a different page. This file gives a decision tree that ends in the simplest owner that works. It applies to every React app; in Next.js, read [nextjs/data-fetching](../nextjs/data-fetching.md) first because much of the remote data never reaches client state at all.

**Versions.** Checked in December 2026 against react.dev (React 19.3) and the TanStack Query v5 documentation (latest release 5.108). TanStack Query is the example server-state library throughout; SWR, RTK Query and Apollo Client fill the same role. Use what the project has, and check its installed major version before copying an API from here.

Official docs: [Managing State](https://react.dev/learn/managing-state), [Choosing the State Structure](https://react.dev/learn/choosing-the-state-structure), [Sharing State Between Components](https://react.dev/learn/sharing-state-between-components), [Passing Data Deeply with Context](https://react.dev/learn/passing-data-deeply-with-context), [Scaling Up with Reducer and Context](https://react.dev/learn/scaling-up-with-reducer-and-context), [TanStack Query](https://tanstack.com/query/latest/docs/framework/react/overview).

## 2. Core Principles

- **Different kinds of state have different owners.** Server state is a cached copy of something the server owns. URL state is what a link should restore. Form state is a draft. UI state belongs to one screen. The table is in [JavaScript and TypeScript](../javascript-and-typescript/general.md#kinds-of-state). Treating them all as "app state" in one store is the root of most state bugs.
- **Server state is not yours.** It can change without the app doing anything, so it needs things client state does not: caching, deduplication, staleness, background refresh, retry, invalidation after a change. A server-state library provides these; a hand-rolled reducer does not.
- **Start local, move up only when forced.** State in the component that uses it is the easiest to read, test and delete. Each step outward (lifted, context, store) widens who can depend on it and who re-renders.
- **Store the minimum; derive the rest.** Keep IDs rather than copies of objects, and compute totals, filtered lists and flags during render. Redundant state needs syncing, and syncing is where it breaks.
- **A global store is a dependency with a cost.** It adds concepts, boilerplate and a place where anything can change anything. It is justified by a named requirement, not by project size or habit.

## 3. Mandatory Rules

**MUST**

- **RSTATE-01** Remote data MUST be owned by exactly one mechanism: the server-state library's cache, or the framework's data layer (router loaders, Server Components). It MUST NOT also be copied into `useState`, context or a client store, because the copy does not update when the cache does and screens show different versions of the same order. This applies FETS-13 from [JavaScript and TypeScript](../javascript-and-typescript/general.md).
- **RSTATE-02** After a successful mutation, every cached query the change affects MUST be invalidated or updated (for example placing an order invalidates the cart and the order list), because otherwise the UI keeps showing the state from before the change until a manual reload.
- **RSTATE-03** A query key MUST include every variable the query function uses (IDs, filters, page, sort), because the key is the cache identity: a key that omits the filter returns the previous filter's products.
- **RSTATE-04** State that a customer would expect to survive a reload, a shared link, or the back button (search term, filters, sort, page, selected tab, open order) MUST live in the URL, read and written through the router. In component state it is lost, and the back button does nothing useful.
- **RSTATE-05** A context value object MUST be referentially stable when its content has not changed, on projects without the React Compiler (wrap it in `useMemo`, or pass state directly), because every consumer re-renders when the `value` identity changes, which is on every provider render if the object is created inline. With the compiler enabled this memoisation is automatic ([performance](./performance.md)).

**MUST NOT**

- **RSTATE-06** State MUST NOT be stored if it can be computed from props, other state, the URL or the query cache during render. Stored derived state must be kept in sync by hand and eventually is not. See [Choosing the State Structure](https://react.dev/learn/choosing-the-state-structure).
- **RSTATE-07** A project MUST NOT introduce an external client-state library (Redux Toolkit, Zustand, Jotai, MobX and similar) unless the decision tree in section 6 ends there, and the reason is recorded in `.ai/project/profile.md` or an ADR. A store added "because apps need one" becomes a second home for server data and form drafts, and the overengineering it starts is expensive to remove. Follow [architectural-decisions](../../../01-architecture/architectural-decisions.md) for adding a dependency.
- **RSTATE-08** Secrets and long-lived credentials MUST NOT be kept in client state that is persisted to `localStorage` or `sessionStorage`, because any script on the page can read them. Token handling is defined in [authentication](../../../08-security/authentication.md).
- **RSTATE-09** State MUST NOT be mutated in place, in `useState`, reducers or stores that expect immutable updates, because change detection is by reference ([components](./components.md), RCOMP-04).

**SHOULD**

- A project that reads remote data on more than one screen SHOULD use a server-state library or the framework's data layer rather than Effects.
- Query keys and query functions SHOULD be defined once per feature (TanStack Query v5: with `queryOptions`) and reused by hooks, prefetching and invalidation, so keys cannot be mistyped.
- State shared by two components SHOULD be lifted to their closest common parent and passed down, before context is considered.
- A context SHOULD hold one concern, and state and its updater functions SHOULD be in separate contexts when many consumers only dispatch.
- Each context SHOULD be read through a custom hook (`useCart`) that throws a clear error when the provider is missing.
- Server-state defaults (`staleTime`, retry) SHOULD be set once on the `QueryClient`, and overridden per query only with a reason. Decide `staleTime` per kind of data: a product catalogue can be minutes stale; stock at checkout cannot.
- Optimistic updates SHOULD be used only where the action nearly always succeeds and a rollback is not alarming (cart quantity: yes; payment: no).

**SHOULD NOT**

- Context SHOULD NOT hold values that change many times a second (pointer position, text being typed, a ticking timer), because every consumer re-renders on each change.
- A single "app context" holding everything SHOULD NOT exist; it makes every consumer depend on every value.
- Form field values SHOULD NOT be placed in a global store or the URL while being typed ([components](./components.md)).
- Components SHOULD NOT call `queryClient` methods directly all over the tree. Keep invalidation inside the feature's mutation hooks.
- `useEffect` SHOULD NOT copy query data into local state "to edit it". Initialise a form from the data (`defaultValue`, or a `key` on the form) instead.

**MAY**

- A small app with one or two read-only fetches MAY use a hand-written hook with proper cleanup ([hooks](./hooks.md), RHOOK-04) instead of adding a library.
- UI state that must survive a reload but is not shareable (theme, collapsed sidebar, a not-yet-saved guest cart) MAY be persisted to `localStorage`, parsed with a schema when read back (FETS-02).

## 4. Responsibilities

| Owner | Holds | Does not hold |
| --- | --- | --- |
| Component (`useState`, `useReducer`) | Open/closed, selected item ID, hover, draft text, wizard step | Server data, values other screens need |
| Closest common parent | State two or more siblings share | State only one child uses |
| URL (router) | Filters, sort, page, search, selected entity, active tab | Secrets, large objects, per-keystroke input |
| Form (DOM or form library) | Field values, touched and dirty flags, validation errors | Data already saved on the server |
| Server-state cache | Products, orders, saved cart, customer profile, their loading and error status | UI-only state, drafts |
| Context | Low-frequency values many components read: theme, locale, current customer, feature flags, a scoped reducer's dispatch | Frequently changing values, server data |
| External store | App-wide client state with frequent updates or complex transitions, per section 6 | Server data, form drafts, anything one screen owns |

## 5. Implementation Guidelines

### Local state and lifting

Declare state in the component that renders it. When a sibling needs it, move it to the closest common parent and pass the value and an `on…` callback down. When state has several related values and named transitions (a checkout wizard: step, shipping method, coupon), use `useReducer` with a typed action union and keep the reducer a pure function in `model/` so it can be unit-tested without React.

Structure rules from react.dev: group values that always change together; avoid contradictions (use a `status` union rather than two booleans); avoid redundancy (derive); avoid duplication (store `selectedOrderId`, not a copy of the order); keep state flat.

### URL state

Parse search params into a typed object with defaults in one function per screen (`parseProductFilters`), validate them (they are user input, FETS-02), and write changes through the router's navigation API. Use `replace` navigation for changes that should not add history entries (typing in a search box) and `push` for ones that should (changing page). The URL-derived object then feeds the query key.

### Server state with TanStack Query (v5)

Official docs: [Query Keys](https://tanstack.com/query/latest/docs/framework/react/guides/query-keys), [Query Options](https://tanstack.com/query/latest/docs/framework/react/guides/query-options), [Invalidation from Mutations](https://tanstack.com/query/latest/docs/framework/react/guides/invalidations-from-mutations), [Optimistic Updates](https://tanstack.com/query/latest/docs/framework/react/guides/optimistic-updates), [Important Defaults](https://tanstack.com/query/latest/docs/framework/react/guides/important-defaults).

- Create one `QueryClient` for the app in `app/providers.tsx`, and a new one per test.
- Per feature, one `*.queries.ts` file defines keys and options. Keys go from general to specific (`['orders', 'list', filters]`, `['orders', 'detail', orderId]`) so a prefix invalidates a group.
- The query function receives `{ signal }`; pass it to the API function so the library can cancel superseded requests (FETS-05).
- One custom hook per query and per mutation (`useOrders`, `usePlaceOrder`). Components use the hooks, never `useQuery` with an inline key.
- Render from the status the library gives: `isPending`, `error`, `data`. With TypeScript, after checking `isPending` and `error`, `data` is defined.
- Know the defaults before changing them: in v5 cached data is considered stale immediately (`staleTime: 0`), stale queries refetch on mount, window focus and reconnect, failed queries retry three times, and unused data is garbage-collected after five minutes (`gcTime`). Verify against the installed version.
- Do not retry errors that will not change: configure `retry` to skip `ApiError` kinds `validation`, `unauthorized`, `not-found` and `conflict`. Mutations are not retried by default; keep it that way unless the endpoint is idempotent ([resilience-and-retries](../../../10-performance-and-reliability/resilience-and-retries.md)).
- For pagination and infinite lists, see the library's `placeholderData` and `useInfiniteQuery`, and the API side in [pagination-filtering-sorting](../../../05-data-and-persistence/pagination-filtering-sorting.md).
- For Suspense-based loading use `useSuspenseQuery` with a `<Suspense>` boundary and an error boundary ([components](./components.md)).

### Context

- Create the context with `createContext<CartContextValue | null>(null)`, export a provider component and a `useX` hook, and do not export the context object itself.
- React 19+: render the context as the provider, `<CartContext value={…}>`. React 18: `<CartContext.Provider value={…}>`. Read with `useContext`, or `use` on React 19 when the read is conditional. Do not use `Context.Consumer` in new code.
- Split by concern and by change rate. A common split is one context for state and one for `dispatch`: components that only dispatch do not re-render when state changes.
- Place the provider as low as it can go. A provider for the checkout wizard belongs around the checkout route, not around the app.
- Context is dependency injection, not a store: it has no selectors. If consumers need to subscribe to slices of a large, fast-changing value, that is a signal for an external store, or for restructuring so the value is not shared.

### External stores

When section 6 ends at a store, use the one the project already has; for a new choice prefer a small one (Zustand) for modest shared UI state and Redux Toolkit when the team needs strict conventions, devtools time-travel and a large ecosystem. Either way:

- Keep server data out of it (RSTATE-01).
- Read with selectors that return the smallest slice, so components re-render only for what they use.
- One store slice per feature, in that feature's folder; no cross-feature reach into another slice's internals (FETS-12).
- Keep update logic in the store's actions or reducers, as pure functions.

## 6. Decision Criteria

```text
Where does this state live?

Is it data from the server?
├─ yes → Is the project on Next.js or a router with loaders, and is this data read at route level?
│        ├─ yes → the framework's data layer (see ../nextjs/data-fetching.md). Stop.
│        └─ no  → the server-state library (TanStack Query or the project's equivalent). Stop.
│                 (One or two read-only fetches in a tiny app → a hand-written hook is allowed.)
└─ no  → Can it be computed from props, other state, the URL or cached data?
         ├─ yes → do not store it. Compute it during render. Stop.
         └─ no  → Should a reload, shared link or back button restore it?
                  ├─ yes → the URL. Stop.
                  └─ no  → Is it the value of a form field being edited?
                           ├─ yes → the form (uncontrolled, controlled, or form library). Stop.
                           └─ no  → Is it used by one component?
                                    ├─ yes → useState / useReducer in that component. Stop.
                                    └─ no  → Are the users close together in the tree?
                                             ├─ yes → lift to the closest common parent; pass props
                                             │        (or pass JSX as children to skip levels). Stop.
                                             └─ no  → Does it change rarely (theme, locale, current customer,
                                                      feature flags, a wizard's reducer)?
                                                      ├─ yes → context, split by concern. Stop.
                                                      └─ no  → Do at least one of these hold?
                                                               · many distant components read different
                                                                 slices of frequently changing client state
                                                               · complex client-only transitions that need
                                                                 devtools, undo/redo or middleware
                                                               · state must be read or changed outside React
                                                               ├─ yes → external store; record the reason
                                                               │        (RSTATE-07).
                                                               └─ no  → re-check the earlier branches;
                                                                        the state is probably server,
                                                                        URL or local state in disguise.
```

Typical results for the shop: product list and order history → server-state cache; category, sort and page → URL; shipping address form → form state; cart drawer open → `useState` in the header; signed-in customer and locale → context; saved cart → server-state cache; a guest cart that only exists in the browser → context with a reducer, persisted to `localStorage`, and a store only if it outgrows that.

## 7. Recommended Examples

Query definitions in one place, and hooks over them (TanStack Query v5):

```ts
// Correct — features/orders/api/orders.queries.ts
import { queryOptions } from '@tanstack/react-query';
import { getOrder, listOrders } from './orders.api';

export const orderQueries = {
  all: ['orders'] as const,
  list: () =>
    queryOptions({
      queryKey: [...orderQueries.all, 'list'] as const,
      queryFn: ({ signal }) => listOrders(signal),
    }),
  detail: (orderId: string) =>
    queryOptions({
      queryKey: [...orderQueries.all, 'detail', orderId] as const,
      queryFn: ({ signal }) => getOrder(orderId, signal),
    }),
};
```

```tsx
// Correct — features/orders/hooks/useOrders.ts
import { useQuery } from '@tanstack/react-query';
import { orderQueries } from '../api/orders.queries';

export function useOrders() {
  return useQuery(orderQueries.list());
}

// Correct — features/orders/components/OrderHistory.tsx
export function OrderHistory() {
  const { data: orders, isPending, error, refetch } = useOrders();

  if (isPending) return <OrderHistorySkeleton />;
  if (error) return <ErrorMessage error={error} onRetry={() => refetch()} />;
  if (orders.length === 0) return <p>You have not placed any orders yet.</p>;

  return (
    <ul>
      {orders.map((order) => (
        <li key={order.id}>
          <OrderSummaryRow order={order} />
        </li>
      ))}
    </ul>
  );
}
```

A mutation that keeps the cache honest:

```tsx
// Correct — features/checkout/hooks/usePlaceOrder.ts
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { placeOrder } from '../api/checkout.api';
import { orderQueries } from '@/features/orders';
import { cartQueries } from '@/features/cart';

export function usePlaceOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: placeOrder,
    onSuccess: async () => {
      // RSTATE-02: everything the new order changes
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: cartQueries.all }),
        queryClient.invalidateQueries({ queryKey: orderQueries.all }),
      ]);
    },
  });
}
```

Filters in the URL, feeding the query key:

```tsx
// Correct — features/catalog/model/product-filters.ts
export type ProductFilters = { category?: string; sort: 'newest' | 'price-asc' | 'price-desc'; page: number };

const SORTS = ['newest', 'price-asc', 'price-desc'] as const;

export function parseProductFilters(params: URLSearchParams): ProductFilters {
  const sort = SORTS.find((candidate) => candidate === params.get('sort')) ?? 'newest';
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  return { category: params.get('category') ?? undefined, sort, page };
}

// Correct — features/catalog/api/products.queries.ts
export const productQueries = {
  all: ['products'] as const,
  list: (filters: ProductFilters) =>
    queryOptions({
      queryKey: [...productQueries.all, 'list', filters] as const, // RSTATE-03: every variable is in the key
      queryFn: ({ signal }) => listProducts(filters, signal),
      staleTime: 60_000,                                            // the catalogue may be a minute old
      placeholderData: keepPreviousData,                            // keep the old page visible while the next loads
    }),
};
```

A scoped context with a reducer, split into state and dispatch (React 19 syntax):

```tsx
// Correct — features/checkout/CheckoutWizardProvider.tsx
import { createContext, use, useReducer, type Dispatch, type ReactNode } from 'react';
import { checkoutWizardReducer, initialWizardState, type WizardAction, type WizardState } from './model/checkout-wizard';

const WizardStateContext = createContext<WizardState | null>(null);
const WizardDispatchContext = createContext<Dispatch<WizardAction> | null>(null);

export function CheckoutWizardProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(checkoutWizardReducer, initialWizardState);
  return (
    <WizardStateContext value={state}>
      <WizardDispatchContext value={dispatch}>{children}</WizardDispatchContext>
    </WizardStateContext>
  );
}

export function useWizardState(): WizardState {
  const state = use(WizardStateContext);
  if (!state) throw new Error('useWizardState must be used inside <CheckoutWizardProvider>');
  return state;
}

export function useWizardDispatch(): Dispatch<WizardAction> {
  const dispatch = use(WizardDispatchContext);
  if (!dispatch) throw new Error('useWizardDispatch must be used inside <CheckoutWizardProvider>');
  return dispatch;
}
```

The provider wraps the checkout route only. `state` and `dispatch` are passed directly, so there is no inline object to destabilise (RSTATE-05), and the "Next" button, which only dispatches, does not re-render when the state changes. On React 18 write `<WizardStateContext.Provider value={state}>` and read with `useContext`.

## 8. Anti-Patterns

```tsx
// Incorrect — server data copied into a store (RSTATE-01)
function OrderHistory() {
  const dispatch = useDispatch();
  const orders = useSelector((state: RootState) => state.orders.items);
  const loading = useSelector((state: RootState) => state.orders.loading);

  useEffect(() => {
    dispatch(ordersLoading());
    listOrders().then((result) => dispatch(ordersLoaded(result)));
  }, [dispatch]);
  …
}
```

A slice, three actions, a reducer and an Effect to rebuild a worse cache: no deduplication, no refresh, no cancellation, no error state, and the list stays stale after an order is placed. Use `useOrders()`.

```tsx
// Incorrect — query data mirrored into local state
const { data } = useOrders();
const [orders, setOrders] = useState<Order[]>([]);
useEffect(() => { if (data) setOrders(data); }, [data]);
```

Two owners; a background refetch and the local copy now disagree. Use `data` directly, and derive sorted or filtered views during render.

```tsx
// Incorrect — one context for everything, with an inline value (RSTATE-05)
<AppContext.Provider value={{ customer, theme, cart, setCart, searchTerm, setSearchTerm, isCartOpen, setIsCartOpen }}>
```

Every keystroke in the search box re-renders every consumer, including those that only read `theme`. Split: customer and theme in their own contexts, `searchTerm` in the URL, `cart` in the server-state cache, `isCartOpen` in the header.

```tsx
// Incorrect — filters in component state (RSTATE-04), key missing a variable (RSTATE-03)
const [category, setCategory] = useState<string>();
const [page, setPage] = useState(1);
const { data } = useQuery({ queryKey: ['products'], queryFn: () => listProducts({ category, page }) });
```

Reloading loses the filter, the back button leaves the page, and changing `category` returns the cached products of the previous category.

```tsx
// Incorrect — redundant and contradictory state (RSTATE-06)
const [lines, setLines] = useState<CartLine[]>([]);
const [itemCount, setItemCount] = useState(0);            // derivable
const [selectedLine, setSelectedLine] = useState<CartLine>(); // a copy that goes stale; store selectedLineId
const [isEmpty, setIsEmpty] = useState(true);             // derivable, and can contradict lines
```

```text
// Incorrect — a store on day one
"New three-screen shop admin: install Redux Toolkit, create store/, slices for products,
orders, ui and forms, typed hooks, and a persistence middleware."
```

Nothing in the requirements asked for it (RSTATE-07). Start with the server-state library, the URL and `useState`.

## 9. Exceptions

- **Existing global store.** In a project already built on Redux or similar, follow it for client state, and do not migrate inside an unrelated task. New remote data SHOULD still go through the project's server-state mechanism (RTK Query in a Redux Toolkit project) rather than hand-written thunks. Record the convention in `.ai/project/profile.md`.
- **Offline-first or real-time collaborative apps** legitimately keep a normalised client copy of server data with their own sync engine. That is an architectural decision with an ADR, not a default.
- **Seeding the cache.** Writing a mutation's response into the cache with `setQueryData` is an update of the single owner, not a copy (RSTATE-01).
- **Draft editing.** Initialising a form from server data creates a draft, which is form state; it is discarded or saved, never synced back by Effect.
- **Tiny apps** may skip the server-state library (section 3, MAY).

When deviating, name the rule ID and the reason, and record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] For each new piece of state I can say which kind it is and why its owner is the first matching branch of the decision tree.
- [ ] No server data is stored in `useState`, context or a client store.
- [ ] No stored value is computable from other state, props, the URL or cached data.
- [ ] Every query key contains every variable its query function uses.
- [ ] Every mutation invalidates or updates the queries it affects; after the action the screen is correct without a reload.
- [ ] Filters, sort, page and selection survive a reload and the back button.
- [ ] Each new context holds one concern, has a `useX` reader hook, and its value is stable (or the compiler is enabled).
- [ ] No new state library was added; or the reason is recorded per RSTATE-07.
- [ ] Queries pass the `signal` to the API function; retries skip errors that cannot succeed.
- [ ] Nothing sensitive is persisted to web storage.
- [ ] Tests create a fresh `QueryClient` per test.
