# End-to-End and UI Component Testing

> Scope: tests that drive the running system the way a user does (browser or public API journeys) and tests of rendered UI components; backend integration and contract tests are in integration-testing.md.
> Rule ID prefix: `ETE`
> Related: [testing-strategy](./testing-strategy.md), [integration-testing](./integration-testing.md), [test-data-management](./test-data-management.md), [test-organization](./test-organization.md), [ci-cd](../11-devops-and-delivery/ci-cd.md), [deployment](../11-devops-and-delivery/deployment.md)

## At a glance

- **ETE-01, ETE-02** Each end-to-end test creates its own data (customer, cart, order) and never depends on state from another test. Wait on observable conditions (element visible, request done, URL changed), never fixed sleeps.
- **ETE-03, ETE-04** Run against a test environment with third parties sandboxed or stubbed; never create orders, charge payments or message real customers (production smoke checks per section 9 excepted). Use test-only credentials from env or secret store, never committed.
- **ETE-05** Fix or quarantine an intermittently failing test promptly, with a recorded reason and owner. Never leave it failing at random or hide it behind unlimited retries.
- **ETE-06, ETE-07** Never verify business-rule permutations, validation rules or authorization matrices in end-to-end tests. Never select elements by generated class names, deep CSS paths, layout XPath or element order.

## 1. Purpose

End-to-end tests answer the one question no other test can: does the assembled system let a customer do the thing the business depends on? They are also the slowest, most fragile and most expensive tests to keep. This file keeps them few, stable and aimed at the journeys that matter, and it covers UI component tests, which catch most frontend defects at a fraction of the cost. It applies to projects with a user interface or a public API; a small internal API may have no end-to-end tests at all.

## 2. Core Principles

- **Few and critical.** An end-to-end test earns its place when the journey failing would be an incident: a customer cannot check out, cannot log in, cannot see their order. Everything else is verified lower down.
- **Test like a user.** Find elements the way a person does, by role, label and visible text, and assert on what the person would see. A test bound to CSS classes and DOM structure breaks on every redesign and passes when the button is invisible.
- **Never wait for time, wait for the condition.** Flakiness in browser tests is almost always a race between the test and the page. Wait for the thing you need to be true.
- **Independent and repeatable.** Each test creates its own customer and data, so it can run alone, in parallel, and twice in a row.
- **A flaky test is a broken test.** A suite that sometimes fails for no reason is ignored, and then it protects nothing.
- **Component tests carry the detail.** States, validation messages and edge cases of a form are checked on the rendered component, where it takes milliseconds.

## 3. Mandatory Rules

Words carry their RFC 2119 meaning. Every MUST and MUST NOT has an ID and a reason.

**MUST**

- **ETE-01** Each end-to-end test MUST create the data it needs (its own customer, cart, order) and MUST NOT depend on data or state left by another test, because order-dependent tests cannot run in parallel, cannot be retried alone, and fail in ways unrelated to the defect.
- **ETE-02** Waiting MUST be done on an observable condition (an element is visible, a request completed, a URL changed) using the tool's automatic waiting or explicit condition waits, because fixed sleeps are simultaneously the main cause of flakiness and of slowness.
- **ETE-03** End-to-end tests MUST run against an environment made for testing, with test accounts and third parties in sandbox or stubbed mode, and MUST NOT create orders, charge payments or send messages to real customers, because a test that places real orders or emails real people is an incident. Read-only smoke checks after a production deployment are the single exception (section 9).
- **ETE-04** Credentials used by end-to-end tests MUST be test-only accounts supplied through the environment or secret store, never committed, because the test repository is widely readable. See [secrets-management](../08-security/secrets-management.md).
- **ETE-05** A test that fails intermittently MUST be fixed or quarantined promptly with a recorded reason and owner, and MUST NOT be left failing at random or hidden behind unlimited retries, because every unexplained red run trains people to ignore the suite, and retries hide real race conditions in the product.

**MUST NOT**

- **ETE-06** End-to-end tests MUST NOT be the place where business-rule permutations, validation rules or authorization matrices are verified, because each case costs seconds to minutes there and milliseconds in a unit or integration test, and the suite becomes too slow to run.
- **ETE-07** Tests MUST NOT select elements by generated class names, deep CSS paths, XPath through layout containers or element order, because these change with styling and structure while the behaviour is unchanged.

**SHOULD**

- Elements SHOULD be located in this order of preference: accessible role with name (`button "Place order"`), form label, visible text, then a dedicated test attribute (`data-testid`) when nothing user-visible identifies the element.
- A test SHOULD follow one journey and assert at its meaningful points (order confirmation shown with the right total), not after every click.
- Setup that is not the subject of the test SHOULD be done through the API or a seeding endpoint available only in test environments, not by clicking through the UI (log in once through the API and reuse the session; create the product by API).
- The suite SHOULD record traces, screenshots or video on failure so a failure can be diagnosed without re-running.
- End-to-end tests SHOULD run in CI against a freshly deployed test environment before release, and a small smoke subset after each deployment.
- UI components with logic (forms, carts, filters) SHOULD have component tests covering their states: empty, loading, error, filled, disabled.
- Component and end-to-end tests SHOULD include basic accessibility assertions for key pages (controls have names, focus moves sensibly), since locating by role already depends on them.
- The whole end-to-end suite SHOULD finish in minutes, by running in parallel and by staying small.

**SHOULD NOT**

- A project SHOULD NOT grow the end-to-end suite past the critical journeys because a bug escaped once; add the regression test at the lowest level that reproduces it.
- Tests SHOULD NOT share one logged-in user account across parallel tests when the tests change that user's data.
- Visual snapshot comparisons SHOULD NOT cover whole pages by default; limit them to components where appearance is the requirement.

**MAY**

- Page objects or small helper functions MAY wrap repeated interaction sequences (`checkout.payWithTestCard()`); keep assertions in the tests.
- A limited number of automatic retries (one or two) MAY be configured in CI to absorb infrastructure hiccups, provided retried tests are reported and reviewed (ETE-05).
- A backend-only project MAY write its end-to-end tests as API journeys against the deployed service.

## 4. Responsibilities

| Belongs in end-to-end tests | Does not belong here (and where it goes instead) |
| --- | --- |
| Critical journeys: register and log in; search, add to cart, check out, pay; view order and invoice; cancel an order | Every validation rule of the address form: component test |
| That frontend, backend, database and configuration work together when deployed | Pricing and discount permutations: [unit-testing](./unit-testing.md) |
| Smoke check after deployment | Query correctness, status codes, authorization refusals: [integration-testing](./integration-testing.md) |
| One or two failure journeys that matter (payment declined shows a usable message) | Third-party behaviour |

| Belongs in UI component tests | Does not belong here |
| --- | --- |
| What a component renders for given props and state | Styling details, unless appearance is the requirement |
| How it responds to user interaction (typing, clicking, keyboard) | Internal state, hooks or methods of the component |
| Loading, empty and error states; validation messages | Real network calls: intercept at the network layer |
| That it calls back or sends the right request | Navigation across the whole application |

## 5. Implementation Guidelines

### Choosing the journeys

List what the business cannot tolerate being broken. For the shop: a customer can log in; can find a product and buy it; receives a confirmation; can see the order; staff can mark it shipped. That is five to ten tests. Add a journey when a new capability reaches that level of importance, not for each feature.

### Environment and data

- Run against a dedicated environment or one started for the run (containers). The payment provider is in test mode or replaced by a stub; email goes to a capture service the test can query.
- Create a unique customer per test (random email on a reserved test domain such as `example.test`). Seed through the API.
- Do not rely on cleaning up afterwards; design tests so leftover data is harmless, and reset the environment periodically.

### Stability

- Use the tool's auto-waiting assertions (`expect(locator).toBeVisible()`), which retry until a timeout.
- Wait for the application's own signals: the confirmation heading, the disabled button becoming enabled, the network response.
- Disable animations in the test configuration. Fix the browser locale and time zone.
- When a test flakes, reproduce it by running it many times in a loop, find the race, fix the test or the product. A product race found this way is a real bug.

### Component tests

Render the component with the testing library for the framework, interact through simulated user events, and assert on the rendered output. Intercept HTTP at the network layer with a mock server so the component's real data-fetching code runs. Framework specifics are in the technology files: [React](../13-technology-specific/frontend/react/general.md), [Next.js](../13-technology-specific/frontend/nextjs/general.md), [Vue](../13-technology-specific/frontend/vue/general.md), [Angular](../13-technology-specific/frontend/angular/general.md).

### Tools

Playwright and Cypress are the usual choices for browser journeys; Testing Library (in its React, Vue and Angular variants) with Jest or Vitest for components. Use what the project has.

## 6. Decision Criteria

```text
Should this be an end-to-end test?
├─ Is it one of the journeys whose failure would be an incident?
│   ├─ no  → Is it UI behaviour (states, validation, interaction)?
│   │        ├─ yes → component test.
│   │        └─ no  → unit or integration test.
│   └─ yes → Is the journey already covered?
│            ├─ yes → extend the assertion only if the new step is critical.
│            └─ no  → add one end-to-end test for the happy path
│                     (+ one failure path if the failure is common and costly).
```

By size:

| Size | End-to-end | Component |
| --- | --- | --- |
| Small | One to three smoke journeys if there is a UI; none for a plain API | For the few interactive components with logic |
| Medium | Five to fifteen critical journeys, run before release; smoke subset after deployment | Standard for forms and stateful components |
| Large / complex domain | Critical cross-system journeys only, each with a named owning team; parallelised | Extensive; plus contract tests between frontend and backend |

## 7. Recommended Examples

A checkout journey with user-facing locators, API setup and condition waits (Playwright-style syntax; the ideas apply to any tool):

```ts
// Correct
test('a customer can buy a product and sees the order confirmation', async ({ page, shopApi }) => {
  const customer = await shopApi.createCustomer();                    // unique per test
  await shopApi.createProduct({ sku: 'MUG-01', name: 'Blue mug', price: '12.90', stock: 5 });
  await shopApi.logInAs(page, customer);                              // session set without using the login form

  await page.goto('/products/MUG-01');
  await page.getByRole('button', { name: 'Add to cart' }).click();
  await page.getByRole('link', { name: 'Cart (1)' }).click();
  await page.getByRole('button', { name: 'Check out' }).click();

  await page.getByLabel('Card number').fill('4242 4242 4242 4242');   // the provider's published test card
  await page.getByLabel('Expiry date').fill('12/30');
  await page.getByLabel('Security code').fill('123');
  await page.getByRole('button', { name: 'Place order' }).click();

  await expect(page.getByRole('heading', { name: 'Thank you for your order' })).toBeVisible();
  await expect(page.getByText('Total: €12.90')).toBeVisible();
});
```

A component test covering states and interaction:

```ts
// Correct
describe('CartSummary', () => {
  it('shows the total and enables checkout when the cart has items', async () => {
    render(<CartSummary lines={[{ sku: 'MUG-01', name: 'Blue mug', quantity: 2, unitPrice: '12.90' }]} />);

    expect(screen.getByText('Total: €25.80')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Check out' })).toBeEnabled();
  });

  it('disables checkout and explains why when the cart is empty', () => {
    render(<CartSummary lines={[]} />);

    expect(screen.getByText('Your cart is empty.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Check out' })).toBeDisabled();
  });

  it('asks the parent to remove a line when its remove button is pressed', async () => {
    const onRemove = spy();
    render(<CartSummary lines={[{ sku: 'MUG-01', name: 'Blue mug', quantity: 1, unitPrice: '12.90' }]} onRemove={onRemove} />);

    await user.click(screen.getByRole('button', { name: 'Remove Blue mug' }));

    expect(onRemove.calls).toEqual([['MUG-01']]);
  });
});
```

## 8. Anti-Patterns

```ts
// Incorrect: fixed sleeps, structural selectors, and dependence on an order created by an earlier test.
test('order shows in history', async ({ page }) => {
  await page.goto('/account/orders');
  await page.waitForTimeout(5000);
  await page.click('div.sc-bdnylx > ul > li:nth-child(1) > a');
  expect(await page.locator('.css-1x2y3z').innerText()).toContain('MUG-01');
});
```

```ts
// Incorrect: business permutations through the browser. Forty slow tests that a table-driven unit test covers in 50 ms.
for (const [country, total, expectedShipping] of shippingMatrix) {
  test(`shipping to ${country} for ${total}`, async ({ page }) => { /* full checkout each time */ });
}
```

Other anti-patterns:

- **Logging in through the form in every test.** Slow, and one login bug fails the whole suite. Test the login form once; elsewhere establish the session directly.
- **One long test that walks the entire application.** The first failure hides everything after it.
- **A shared `test@shop.example` account** whose cart is modified by parallel tests.
- **Asserting on implementation**: component state, store contents, the number of renders.
- **Retrying three times and calling it green.**
- **Tests against production that write data**, "cleaned up" by a script.
- **A `data-testid` on everything** while the buttons have no accessible names. Fix the accessibility; the locator follows.

## 9. Exceptions

- Post-deployment smoke checks may run against production when they are read-only or use a designated test account whose activity is excluded from business reporting and creates no real charge or shipment. Record the account and its limits in `.ai/project/profile.md` (ETE-03).
- A dedicated test attribute is acceptable where no user-visible text or role identifies the element (ETE-07 is about structural selectors).
- Projects without a UI and with only internal consumers may have no end-to-end tests; their component tests through the API serve the purpose.
- When browsers or the test environment are not available to the agent, it writes or updates the tests, states that they were not run, and gives the command.

## 10. Verification Checklist

- [ ] The new end-to-end test covers a critical journey that no existing test covers; detail cases are in lower-level tests.
- [ ] The test creates its own customer and data and passes when run alone, repeatedly and in parallel.
- [ ] No fixed sleeps; all waits are on conditions.
- [ ] Elements are located by role, label or visible text, or a test attribute where none exists; no structural selectors.
- [ ] The run targets a test environment; payments are in test mode; no real messages are sent.
- [ ] No credentials are committed.
- [ ] Failure artefacts (trace, screenshot) are produced by the configuration.
- [ ] UI components with logic have component tests for their empty, loading, error and filled states.
- [ ] Any test found flaky during the work was fixed or reported, not retried into passing.
