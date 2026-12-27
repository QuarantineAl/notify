# React: General

> Scope: how a React application is structured, named, tested and made accessible, and how the universal rules map onto it. Component, hook, state and performance details are in the four sibling files; Next.js specifics are in the Next.js files.
> Rule ID prefix: `REACT`
> Related: [components](./components.md), [hooks](./hooks.md), [state-management](./state-management.md), [performance](./performance.md), [JavaScript and TypeScript](../javascript-and-typescript/general.md), [nextjs/general](../nextjs/general.md), [naming-conventions](../../../02-code-organization/naming-conventions.md), [testing-strategy](../../../09-testing/testing-strategy.md)

## At a glance

- **REACT-01** Same as RCOMP-08: new components are function components (error boundaries excepted).
- **REACT-11** No `forwardRef` on 19+ (RCOMP-09) and no other legacy APIs in new code: lifecycle methods, `defaultProps`/`propTypes` on functions, string refs, `ReactDOM.render`, `findDOMNode`, `react-test-renderer`.
- **REACT-02** Read the installed `react` version before using a version-dependent API (ref as a prop, `use`, form actions).
- **REACT-03** Render inside `<StrictMode>` in development and work under its double render and Effect run.
- **REACT-04** With ESLint, enable a recommended `eslint-plugin-react-hooks` preset; disable a rule on a line only when it is demonstrably wrong there, with a comment saying why, never to run an Effect once or stop a loop.
- **REACT-05, REACT-06** Interactive elements are native HTML (`<button>`, `<a href>`, `<input>`), or a custom widget follows its ARIA Authoring Practices pattern. Every control has a `<label>`; every icon-only button has an accessible name.
- **REACT-07** When the UI changes context (dialog opens or closes, route changes, the focused item is removed), move focus somewhere sensible and restore it afterwards.
- **REACT-08** Component tests exercise behaviour through roles, labels and text, never through state values, hook calls or child props.
- **REACT-09, REACT-10** Never read or write the DOM directly for what state and JSX can express; refs are for focus, measurement and third-party widgets. Never pass unsanitised data to `dangerouslySetInnerHTML`.
- **REACT-12** When the project has a server-state library, never call `fetch` or the HTTP client from a component body or an Effect; go through the feature's API functions and query hooks.

## 1. Purpose

This is the entry point for any task in a React codebase. It says where code goes, what things are called, which universal concepts do and do not translate to React, and what "tested" and "accessible" mean for a component. It applies to React web applications, with or without a framework. Read [JavaScript and TypeScript](../javascript-and-typescript/general.md) first; its rules (typed API layer, validated responses, kinds of state) apply here and are not repeated.

**Versions.** Checked against react.dev in December 2026, when the current stable release was React 19.3 (September 2026). Before applying anything marked with a version, read `react` and `react-dom` in the project's `package.json`:

| Installed | What changes in these rules |
| --- | --- |
| React 19.2 or later | Everything here applies, including `useEffectEvent` and `<Activity>`. |
| React 19.0 or 19.1 | As above, without `useEffectEvent` and `<Activity>`. |
| React 18 | No `ref` as a prop (use `forwardRef`), no `use`, no form actions, `useActionState` or `useOptimistic`; providers are written `<Context.Provider>`. Follow [18.react.dev](https://18.react.dev). |
| React 17 or earlier | Verify every point against the installed version's documentation, and propose an upgrade as separate work. |

Official reference: [react.dev/learn](https://react.dev/learn), [react.dev/reference/react](https://react.dev/reference/react), [Rules of React](https://react.dev/reference/rules).

## 2. Core Principles

- **UI is a function of state.** A component describes what the screen looks like for given props and state; React works out the changes. Code that reaches into the DOM or keeps state in step by hand fights this model and breaks under Strict Mode and concurrent rendering.
- **Rendering is pure.** A component may run several times, be paused, or be thrown away. Anything that changes the outside world goes in an event handler, or in an Effect when no event exists. See [Keeping Components Pure](https://react.dev/learn/keeping-components-pure).
- **Data flows down, events flow up.** Props go from parent to child and callbacks come back. This makes every value traceable to one owner.
- **Keep state close to where it is used.** State placed higher than needed re-renders more of the tree and couples components that have nothing to do with each other.
- **Compose instead of configuring.** Small components combined through `children` stay simpler than one component with a prop for every variation.
- **The platform comes first.** A `<button>` is focusable, keyboard-operable and announced correctly at no cost. A `<div onClick>` is none of those.
- **Use the least machinery that works.** Local state before context, context before a store, a function before a hook, a hook before a library.

## How this differs from the universal rules

A React app is a tree of components, not a stack of layers. Map the universal concepts as below and do not add the missing layers "for consistency".

| Universal concept | In React |
| --- | --- |
| [Controller](../../../03-components-and-responsibilities/controllers.md) | A page (route) component: reads route params and search params, starts data loading, composes feature components. Thin for the same reason a controller is. |
| [Service / use case](../../../03-components-and-responsibilities/services-and-use-cases.md) | Mostly on the server. Client-side, a use case is an event handler or a custom hook calling an API function. Logic that is more than a few lines and does not need React goes in a plain function under `model/`. No service classes, no `OrderService` singleton. |
| [Repository](../../../03-components-and-responsibilities/repositories.md) | The feature's `api/` functions plus the server-state library's cache. No repository interfaces (`IFACE-04`). |
| [Dependency injection](../../../03-components-and-responsibilities/dependency-injection.md) | Props for values, `children` for UI, context for values many components need, module imports for everything else. Tests replace the network with MSW, not with injected fakes. This adapts `DI-01` as described in [JavaScript and TypeScript](../javascript-and-typescript/general.md). |
| [Middleware](../../../03-components-and-responsibilities/middleware.md) | Router loaders, guards or layout routes for cross-cutting concerns such as "must be signed in"; error boundaries for failures. |
| [Clean Architecture](../../../01-architecture/clean-architecture.md) layers | Not applied inside a React app by default. Dependency direction is kept by folders: `app → pages → features → shared`. A domain layer of classes is justified only when the client has real rules of its own (an offline-capable editor, a pricing configurator), and then only in that feature. |
| [Modules](../../../01-architecture/modular-monolith.md) | Feature folders with one public `index.ts`. |
| Separation of UI and logic | A component may hold its own markup, state and handlers. Split when a part is reused, tested alone, or the file stops fitting in your head, not by a blanket "container vs presentational" rule. |
| [Unit vs integration tests](../../../09-testing/testing-strategy.md) | The default React test renders a component with its real children and hooks and a mocked network. That is an integration test in the universal vocabulary, and it is where most frontend test value is. |

Authorisation, validation and business rules stay enforced on the server; the React app only mirrors them for a better experience ([authorization](../../../08-security/authorization.md)).

## What the framework already gives you

| Need | Built in | So you do not need |
| --- | --- | --- |
| Local state, complex local state | `useState`, `useReducer` | A store for state one screen uses |
| Sharing a value with a subtree | `createContext` + `useContext` (or `use`, React 19+) | A store for theme, locale, current customer |
| Loading UI | `<Suspense>` | Passing `isLoading` flags through many levels |
| Lazy-loaded screens | `lazy` + `<Suspense>` | A custom chunk loader |
| Keeping the UI responsive during heavy updates | `useTransition`, `useDeferredValue` | Hand-written debounce around every state update |
| Form submission state, optimistic UI (React 19+) | `<form action>`, `useActionState`, `useFormStatus`, `useOptimistic` | A form library for a simple form |
| Passing a ref to a child (React 19+) | `ref` is an ordinary prop | `forwardRef` |
| Stable unique IDs for labels | `useId` | Counters, random IDs |
| Subscribing to an external source | `useSyncExternalStore` | A subscription in `useEffect` + `useState` |
| Automatic memoisation | React Compiler (see [performance](./performance.md)) | Blanket `useMemo`, `useCallback`, `memo` |
| `<title>` and `<meta>` from a component (React 19+) | Native metadata hoisting | A head-management package for simple cases |
| Finding impure components and missing cleanup | `<StrictMode>` | — keep it on |
| Hiding UI while keeping its state (React 19.2+) | `<Activity>` | Hand-rolled keep-alive with CSS and state lifting |

React does not include routing, a server-state cache, or a build tool. react.dev recommends [starting a new app with a framework](https://react.dev/learn/creating-a-react-app) (Next.js, React Router in framework mode and others), or a build tool such as Vite when you are assembling the pieces yourself. Create React App is no longer maintained; do not start anything on it. Follow whatever the project already uses.

## 3. Mandatory Rules

**MUST**

- **REACT-01** Same rule as RCOMP-08 in [components](./components.md): new components are function components; the only class allowed is an error boundary.
- **REACT-02** The agent MUST read the installed `react` version before using a version-dependent API, because code written for React 19 (ref as a prop, `use`, form actions) fails or silently misbehaves on React 18.
- **REACT-03** The app MUST render inside `<StrictMode>` in development, and code MUST work under its double rendering and double Effect run, because Strict Mode exists to expose impure rendering and missing cleanup before users meet them.
- **REACT-04** A project using ESLint MUST enable `eslint-plugin-react-hooks` with one of its recommended presets (`recommended`, or `recommended-latest` for the newest compiler-powered rules; the official pages differ on which preset carries which rules, so read the README of the installed version). Its rules MUST NOT be disabled for a line unless the rule is demonstrably wrong for that line, and then only with a comment explaining why; never to make an Effect run once or to stop a loop (RHOOK-08 in [hooks](./hooks.md), and its exceptions). The plugin checks the Rules of Hooks and Effect dependencies, and from version 6 it also carries the React Compiler's checks.
- **REACT-05** Interactive elements MUST be native interactive HTML (`<button>`, `<a href>`, `<input>`, `<select>`, `<summary>`) unless a custom widget is unavoidable, in which case it MUST implement the keyboard behaviour and roles of the matching [ARIA Authoring Practices pattern](https://www.w3.org/WAI/ARIA/apg/patterns/). Otherwise keyboard and screen-reader users cannot use the feature at all.
- **REACT-06** Every form control MUST have an accessible name from a `<label>` (linked with `htmlFor` and `useId`, or wrapping the control), and every icon-only button MUST have one from `aria-label` or visually hidden text, because an unnamed control is announced as just "edit text" or "button".
- **REACT-07** When the UI changes context (a dialog opens or closes, a route changes, an item the user was on is removed), focus MUST be moved to a sensible place and restored afterwards, because otherwise keyboard focus is left on an element that no longer exists.
- **REACT-08** Component tests MUST exercise behaviour through what the user perceives (roles, labels, text) and MUST NOT assert on component internals such as state values, hook calls or child component props, because tests tied to internals fail on every refactor and pass when the feature is broken.

**MUST NOT**

- **REACT-09** Components MUST NOT read or write the DOM directly (`document.querySelector`, `innerHTML`, manual class toggling) for anything React can express with state and JSX, because React will overwrite the change on the next render or crash on a node it no longer recognises. Refs are the escape hatch for focus, measurement and third-party widgets ([hooks](./hooks.md)).
- **REACT-10** Code MUST NOT pass unsanitised data to `dangerouslySetInnerHTML`, because it bypasses React's escaping and is a direct XSS hole. See [input-validation](../../../08-security/input-validation.md).
- **REACT-11** Class components and `forwardRef` on React 19+ are covered by RCOMP-08 and RCOMP-09 in [components](./components.md). Beyond those, new code MUST NOT use removed or legacy APIs: legacy lifecycle methods, `defaultProps` or `propTypes` on function components (removed in React 19), string refs, legacy context, `ReactDOM.render`, `findDOMNode` and `react-test-renderer`. They are gone or on the way out, and several block the React Compiler.
- **REACT-12** Feature code MUST NOT call `fetch` or the HTTP client from a component body or an Effect when the project has a server-state library; it goes through the feature's API functions and query hooks. This is FETS-03 in [JavaScript and TypeScript](../javascript-and-typescript/general.md) applied to React; the reasons and the alternative are in [state-management](./state-management.md).

**SHOULD**

- A project SHOULD be organised by feature once it has more than a few screens (section 5).
- A component SHOULD live in its own file named after it, with its test and styles beside it.
- Tests SHOULD mock the network with MSW rather than mocking hooks or API modules, so the code under test is the code that ships.
- A project SHOULD run `eslint-plugin-jsx-a11y` and an automated axe check on key screens. Automated checks find only a part of accessibility problems, so new interactive UI SHOULD also be tried with the keyboard alone.
- Text SHOULD be queried in tests in the order Testing Library recommends: role, label, placeholder, text, display value, then alt text and title, with `data-testid` last.

**SHOULD NOT**

- A small app SHOULD NOT have a `store/`, `services/`, `repositories/` or `domain/` folder created in advance. Add structure when code exists that needs it.
- ARIA attributes SHOULD NOT be added when a native element already carries the meaning: no `role="button"` on a `<button>`, no `aria-label` that repeats visible text.
- Tests SHOULD NOT use snapshot tests of rendered trees as the main assertion; they are approved without being read.

**MAY**

- A project MAY use Vitest or Jest; use the one installed. New Vite-based projects normally choose Vitest.
- A project MAY keep class components that already exist. Convert one only when the task needs to change it substantially.

## 4. Responsibilities

| Belongs in the React app | Does not belong here (and where it goes instead) |
| --- | --- |
| Rendering state as accessible UI | Business rules and invariants: the server |
| Turning user actions into API calls | Deciding whether the action is allowed: the server |
| Loading, empty, error and success states for every screen | Error semantics: the API ([error-handling](../../../07-quality-and-maintainability/error-handling.md)) |
| Instant validation feedback | Authoritative validation: the server |
| Route structure and navigation | Server rendering strategy: [nextjs/rendering](../nextjs/rendering.md) when on Next.js |

Within the app:

| Piece | Responsible for | May import |
| --- | --- | --- |
| `app/` | Providers, router, global error boundary, global styles | pages, features, shared |
| `pages/` (or the framework's route files) | One screen: read URL, compose features | features, shared |
| `features/<name>/` | Everything for one business capability | shared; other features through `index.ts` only |
| `shared/ui/` | Domain-free components: `Button`, `Dialog`, `Price` | shared only |
| `shared/api/`, `shared/lib/` | HTTP `request`, formatters, small utilities | nothing above shared |

## 5. Implementation Guidelines

### Folder structure

**Small app** (up to roughly ten screens, one developer or a small team). Flat, by kind. Do not add feature folders, barrels or layers yet.

```text
src/
├── main.tsx                  # createRoot, StrictMode, providers
├── App.tsx                   # routes
├── pages/                    # one file per screen
│   ├── ProductListPage.tsx
│   ├── CartPage.tsx
│   ├── CheckoutPage.tsx
│   └── OrderHistoryPage.tsx
├── components/               # shared between pages
│   ├── ProductCard.tsx
│   ├── CartLineItem.tsx
│   └── Price.tsx
├── hooks/                    # useCart.ts, useProducts.ts
├── api/                      # http.ts, products.api.ts, orders.api.ts
├── lib/                      # format-price.ts
└── test/                     # setup.ts, server.ts (MSW), render.tsx
```

**Larger app** (several feature areas, several developers). By feature, with the import direction `app → pages → features → shared`.

```text
src/
├── app/
│   ├── main.tsx
│   ├── providers.tsx         # QueryClientProvider, theme, auth
│   ├── router.tsx
│   └── AppErrorBoundary.tsx
├── pages/                    # thin route components
│   ├── ProductListPage.tsx
│   ├── CheckoutPage.tsx
│   └── OrderHistoryPage.tsx
├── features/
│   ├── catalog/
│   ├── cart/
│   ├── checkout/
│   └── orders/
│       ├── api/              # orders.api.ts, orders.schemas.ts, orders.queries.ts
│       ├── components/       # OrderList.tsx, OrderList.test.tsx, OrderStatusBadge.tsx
│       ├── hooks/            # useOrders.ts, useCancelOrder.ts
│       ├── model/            # order-status.ts (pure functions, no React)
│       └── index.ts          # public surface: OrderList, useOrders, type Order
├── shared/
│   ├── api/                  # http.ts
│   ├── ui/                   # Button.tsx, Dialog.tsx, Price.tsx
│   ├── hooks/                # useMediaQuery.ts
│   └── lib/                  # format-price.ts, format-date.ts
└── test/                     # setup.ts, server.ts, handlers/, render.tsx
```

A feature folder gets only the sub-folders it has files for. Move from the small layout to the large one when pages start sharing so much through `components/` and `hooks/` that you can no longer tell which screen owns what. With a framework, the route files live where the framework says; see [nextjs/app-router](../nextjs/app-router.md).

### Naming

This file owns React naming; [naming-conventions](../../../02-code-organization/naming-conventions.md) covers the rest. If the project already has a consistent convention, follow it.

| Thing | Convention | Good | Bad |
| --- | --- | --- | --- |
| Component | PascalCase noun, says what it shows | `ProductCard`, `OrderHistory`, `CheckoutForm` | `productCard`, `Card2`, `RenderProducts`, `ProductCardComponent` |
| Component file | Same name as the component, `.tsx`, one exported component per file | `ProductCard.tsx` | `product.tsx`, `index.tsx` holding the code |
| Page component | Suffix `Page` | `CheckoutPage` | `Checkout` (clashes with the feature) |
| Hook | `use` + what it gives or does, camelCase; the file has the same name | `useCart`, `useOrders`, `useDebouncedValue` in `useCart.ts` | `cartHook`, `getCart`, `useData`, `useHelper` |
| Only real hooks get the `use` prefix | A function that calls no hooks is a plain function | `formatPrice` | `useFormatPrice` that calls no hook |
| Props type | Component name + `Props` | `ProductCardProps` | `IProps`, `Props` exported from many files |
| Event-handler prop | `on` + event | `onAddToCart`, `onQuantityChange` | `addToCart`, `handleAdd` as a prop name |
| Handler inside a component | `handle` + event | `handleAddToCart` | `onClickFunction`, `click` |
| Boolean prop or state | `is`, `has`, `can`, `should` | `isOpen`, `hasDiscount`, `canCheckout` | `open` for state that could be read as a verb, `flag` |
| State pair | `[thing, setThing]` | `[quantity, setQuantity]` | `[quantity, updateQ]` |
| Context | Noun + `Context`; provider `XProvider`; reader hook `useX` | `CartContext`, `CartProvider`, `useCart` | `CartCtx`, reading with bare `useContext(CartContext)` across the app |
| Non-component file | kebab-case, with a role suffix where it helps | `format-price.ts`, `orders.api.ts`, `orders.schemas.ts` | `utils.ts`, `helpers.ts`, `misc.ts` |
| Test file | Same name + `.test.tsx`, beside the file | `ProductCard.test.tsx` | `__tests__/test1.tsx` |
| Feature folder | kebab-case business noun | `order-history/`, `checkout/` | `components2/`, `OrderHistoryFeature/` |
| Higher-order component (existing code only) | `with` prefix | `withAuth` | new HOCs: write a hook instead |

### API integration

The chain is always the same: component → query hook → API function → `request`. The API function and `request` are defined in [JavaScript and TypeScript](../javascript-and-typescript/general.md); the query hook, caching, mutations and invalidation are in [state-management](./state-management.md). A component never builds a URL.

### Testing

Official docs: [Testing Library guiding principles](https://testing-library.com/docs/guiding-principles), [query priority](https://testing-library.com/docs/queries/about#priority), [user-event](https://testing-library.com/docs/user-event/intro). The wider strategy is in [testing-strategy](../../../09-testing/testing-strategy.md) and [mocking-and-test-doubles](../../../09-testing/mocking-and-test-doubles.md).

- Render the component with its real children, hooks and providers through one shared `renderWithProviders` helper that creates a fresh `QueryClient` and router per test.
- Find elements the way a user does: `getByRole('button', { name: /place order/i })`, `getByLabelText('Email')`. If a role query cannot find the element, the markup is usually what needs fixing.
- Drive the UI with `@testing-library/user-event` (version 14: call `userEvent.setup()` before rendering and `await` every action). Use `fireEvent` only for events user-event does not cover.
- Mock HTTP at the network with MSW. Read the installed `msw` major first: 3.x imports `http` and `HttpResponse` from `msw/http`; 2.x imports them from `msw`; 1.x used `rest` and `res(ctx.json())` and is not for new code. Do not `vi.mock` your own hooks or API modules.
- Wait for results with `await screen.findBy…` or `waitFor`. No fixed sleeps.
- Test a custom hook through a component that uses it. Use `renderHook` only for a reusable hook with logic of its own.
- Pure functions in `model/` and `lib/` get plain unit tests without React.
- On React 19, `act` is imported from `react`, and `react-test-renderer` is deprecated; do not add it.
- Cover the states: loading, empty, error, success, and the main interaction. One end-to-end test per critical journey (browse → cart → checkout) belongs in [end-to-end-testing](../../../09-testing/end-to-end-testing.md).

### Accessibility

Official docs: [react.dev on accessibility attributes](https://react.dev/reference/react-dom/components/common), [WAI-ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/).

1. **Semantic HTML first.** Headings in order, `<nav>`, `<main>`, lists as `<ul>`/`<ol>`, data in `<table>`, actions as `<button type="button">`, navigation as links.
2. **Names.** Labels for inputs (REACT-06); `alt` text for meaningful images and `alt=""` for decorative ones.
3. **Keyboard.** Everything reachable with Tab in a logical order, operable with Enter and Space, dismissible with Escape where a user would expect it; a visible focus indicator is never removed.
4. **Focus.** For modal UI prefer the native `<dialog>` element with `showModal()`, or the project's component library, both of which trap and restore focus. After removing a list item, move focus to the next item or the list heading.
5. **Announcements.** Results of an action that do not move focus ("Added to cart", form errors) go in a live region: `role="status"` for polite messages, `role="alert"` for errors. Link an error to its field with `aria-describedby` and set `aria-invalid`.
6. **ARIA only when needed.** Use it to add state HTML cannot express (`aria-expanded`, `aria-current="page"`, `aria-busy`), never to repair a `<div>` that should have been a button.
7. **Checks.** Lint with `eslint-plugin-jsx-a11y`, run axe in component or end-to-end tests, and try the screen with the keyboard.

## 6. Decision Criteria

```text
Where does this new code go?
├─ It renders UI
│   ├─ used by one page/feature only   → that feature's components/ (or beside the page in a small app)
│   ├─ generic, no shop vocabulary     → shared/ui
│   └─ used by two features            → still in the owning feature, exported via index.ts;
│                                         move to shared only when it has no feature knowledge
├─ It calls React hooks                → a custom hook (see hooks.md for when to extract one)
├─ It talks to the server              → features/<name>/api
└─ It is plain logic                   → features/<name>/model, or shared/lib if domain-free
```

```text
Small or large layout?
├─ Fewer than ~10 screens and no feature has more than ~6 files → small (flat) layout.
└─ Otherwise → feature layout. Do not mix: migrate a feature at a time.
```

```text
Do I need a client-side "domain layer"?
├─ The rule is enforced by the server and the client only displays the result → no.
├─ The client previews a server rule (cart subtotal, "free shipping over 50 €") → a pure function in model/.
└─ The client owns complex rules that work offline or before any save → yes, in that feature only;
    record it with an ADR (architectural-decisions).
```

See [architectural-decisions](../../../01-architecture/architectural-decisions.md) for the general trees.

## 7. Recommended Examples

A thin page composing features (React 19, with a router that provides `useSearchParams`):

```tsx
// Correct — pages/ProductListPage.tsx
import { useSearchParams } from 'react-router';
import { ProductFilters, ProductGrid, parseProductFilters, toSearchParams } from '@/features/catalog';
import { CartSummary } from '@/features/cart';

export function ProductListPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const filters = parseProductFilters(searchParams); // URL is the owner of the filters

  return (
    <main>
      <h1>Products</h1>
      <ProductFilters
        value={filters}
        onChange={(next) => setSearchParams(toSearchParams(next))}
      />
      <ProductGrid filters={filters} />
      <CartSummary />
    </main>
  );
}
```

The page reads the URL and composes. It holds no fetching code and no business logic, and it imports features through their public entry only.

A behaviour test:

```tsx
// Correct — features/cart/components/AddToCartButton.test.tsx
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw/http'; // MSW 3.x; on MSW 2.x import from 'msw'
import { server } from '@/test/server';
import { renderWithProviders } from '@/test/render';
import { AddToCartButton } from './AddToCartButton';

const grinder = { id: 'prod_1', name: 'Espresso Grinder', priceInCents: 12900, currency: 'EUR' };

test('adds the product and announces it', async () => {
  const user = userEvent.setup();
  renderWithProviders(<AddToCartButton product={grinder} />);

  await user.click(screen.getByRole('button', { name: 'Add Espresso Grinder to cart' }));

  expect(await screen.findByRole('status')).toHaveTextContent('Added to cart');
});

test('shows an error and lets the customer retry when the request fails', async () => {
  server.use(http.post('*/cart/lines', () => HttpResponse.json({ title: 'Out of stock' }, { status: 409 })));
  const user = userEvent.setup();
  renderWithProviders(<AddToCartButton product={grinder} />);

  await user.click(screen.getByRole('button', { name: 'Add Espresso Grinder to cart' }));

  expect(await screen.findByRole('alert')).toHaveTextContent('no longer available');
  expect(screen.getByRole('button', { name: 'Add Espresso Grinder to cart' })).toBeEnabled();
});
```

The test would survive a rewrite from `useState` to a reducer or a different data library, and it fails if the button loses its accessible name.

An accessible quantity control:

```tsx
// Correct
import { useId } from 'react';

type QuantityInputProps = {
  productName: string;
  value: number;
  max: number;
  onChange: (quantity: number) => void;
};

export function QuantityInput({ productName, value, max, onChange }: QuantityInputProps) {
  const inputId = useId();
  return (
    <div>
      <label htmlFor={inputId}>Quantity for {productName}</label>
      <button type="button" onClick={() => onChange(value - 1)} disabled={value <= 1} aria-label={`Decrease quantity of ${productName}`}>
        −
      </button>
      <input
        id={inputId}
        type="number"
        min={1}
        max={max}
        value={value}
        onChange={(event) => onChange(event.target.valueAsNumber || 1)}
      />
      <button type="button" onClick={() => onChange(value + 1)} disabled={value >= max} aria-label={`Increase quantity of ${productName}`}>
        +
      </button>
    </div>
  );
}
```

## 8. Anti-Patterns

```tsx
// Incorrect — a div pretending to be a button
<div className="btn" onClick={() => removeLine(line.id)}>
  <TrashIcon />
</div>
```

Not focusable, not operable by keyboard, announced as nothing (REACT-05, REACT-06). Write `<button type="button" aria-label={`Remove ${line.productName} from cart`} onClick={…}><TrashIcon aria-hidden="true" /></button>`.

```tsx
// Incorrect — testing implementation
vi.mock('../hooks/useCart');
const { result } = renderHook(() => useCartInternalState());
expect(result.current.state.lines).toHaveLength(1);
expect(container.querySelector('.cart-line__qty')).toMatchSnapshot();
```

It mocks the code under test, asserts on private state and a CSS class, and approves whatever the markup happens to be (REACT-08). Render the cart, click with user-event, assert on what is on screen.

```text
# Incorrect — backend layers recreated in a five-screen app
src/
├── domain/entities/Order.ts            # a class wrapping the API response
├── application/usecases/GetOrdersUseCase.ts
├── infrastructure/repositories/OrderRepositoryImpl.ts
├── presentation/containers/OrderHistoryContainer.tsx
├── presentation/components/OrderHistoryView.tsx
└── store/                               # a global store holding the orders
```

Six files and a store to show a list from one endpoint. Every file forwards to the next. Use `orders.api.ts`, `useOrders.ts` and `OrderHistory.tsx`.

```tsx
// Incorrect — imperative DOM work React should own
function CartBadge({ count }: { count: number }) {
  useEffect(() => {
    document.querySelector('#cart-badge')!.textContent = String(count);
  }, [count]);
  return <span id="cart-badge" />;
}
```

Breaks REACT-09. Render `{count}` in the JSX.

Other things to refuse in new code: `class OrderHistory extends React.Component`, `ProductCard.defaultProps = …`, `ProductCard.propTypes = …`, `ReactDOM.render(…)`, `forwardRef` on React 19+ (REACT-11).

## 9. Exceptions

- **Existing conventions win** when they are consistent. In a project that names files `product-card.tsx` or keeps a layer-based layout that works, follow it ([scenario guidance](../../../../../scenarios/follow-existing.md)) and record the difference in `.ai/project/profile.md`.
- **Error boundaries** are class components, or the `react-error-boundary` package (REACT-01).
- **Third-party DOM widgets** (maps, charts, rich-text editors) need direct DOM access through a ref inside one wrapper component (REACT-09).
- **React Native** shares the component, hook and state rules; the HTML and accessibility specifics here do not apply as written. See [expo/general](../expo/general.md).
- **Legacy class components** stay until a task needs to change them substantially ([refactoring-workflow](../../../12-agent-workflow/refactoring-workflow.md)).

When deviating, name the rule ID and the reason, and record lasting deviations in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] I read the installed `react` version and used only APIs that exist in it.
- [ ] No new class component, `defaultProps`, `propTypes`, `forwardRef` (React 19+) or other legacy API.
- [ ] ESLint passes with `react-hooks` rules on, and I added no `eslint-disable` for them without a reason.
- [ ] New files are in the folder section 5 and the tree in section 6 point to, and are named per the naming table.
- [ ] Imports respect `app → pages → features → shared`, and cross-feature imports go through `index.ts`.
- [ ] No component builds a URL or calls `fetch`.
- [ ] Each new screen shows a loading, empty, error and success state.
- [ ] Every new interactive element is a native control or implements the matching ARIA pattern; I operated it with the keyboard only.
- [ ] Every new input has a label, every icon button has a name, and focus goes somewhere sensible after dialogs and removals.
- [ ] New tests query by role or label, use `userEvent.setup()`, mock the network with MSW, and assert on visible behaviour.
- [ ] The test suite, type check and linter pass.
