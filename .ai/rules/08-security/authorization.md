# Authorization

> Scope: deciding what an authenticated caller may do and to which object (deny by default, object-level checks, RBAC and ABAC, where checks live, tenant isolation); proving who the caller is belongs to authentication.md.
> Rule ID prefix: `AUTHZ`
> Related: [security-principles](./security-principles.md), [authentication](./authentication.md), [data-protection](./data-protection.md), [controllers](../03-components-and-responsibilities/controllers.md), [services-and-use-cases](../03-components-and-responsibilities/services-and-use-cases.md), [middleware](../03-components-and-responsibilities/middleware.md)

## At a glance

- **AUTHZ-01, AUTHZ-02** Deny unless a rule explicitly allows, including unknown role, missing policy or a failing check. Authorize every request for non-public data on the server, every time.
- **AUTHZ-03, AUTHZ-10** For every caller-supplied object ID, verify this caller may do this action on that specific object before returning or changing it. Never rely on hard-to-guess IDs instead.
- **AUTHZ-04, AUTHZ-11** Take user ID, tenant ID, roles and permissions from the authenticated context. Never decide from client-editable data (a role in `localStorage`, an `isAdmin` cookie, an unsigned token).
- **AUTHZ-05, AUTHZ-13** List, search, export and aggregate apply the single-object rule inside the query. No route to a privileged action without the check (other API version, bulk endpoint, GraphQL field, admin export, user-triggered job).
- **AUTHZ-06** Multi-tenant: scope every query and write on tenant-owned data by the context tenant, through a mechanism that applies automatically (tenant-scoped repository, query filter or row-level security).
- **AUTHZ-07** Enforce field-level restrictions on the server for read and write: responses hold only fields the caller may see, updates accept only fields the caller may change.
- **AUTHZ-08, AUTHZ-09** A change to an access rule includes refusal tests (another customer, and another tenant if multi-tenant, is denied). Record authorization failures in the audit trail with actor, action and target.
- **AUTHZ-12** Never serve non-public files (invoices, labels, exports) from a location that bypasses the access check. Use an authorized endpoint or a short-lived signed URL issued after the check.

## 1. Purpose

Broken access control is the top category in the [OWASP Top 10](https://owasp.org/Top10/). The usual form is simple: the application checks that the caller is logged in, then loads whatever ID the request names. A customer changes `/orders/4812` to `/orders/4813` and reads someone else's order (an insecure direct object reference, IDOR). This file defines how to prevent that and where the checks go. It applies to every project with more than one user.

Sources: OWASP [Authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html), [Insecure Direct Object Reference Prevention](https://cheatsheetseries.owasp.org/cheatsheets/Insecure_Direct_Object_Reference_Prevention_Cheat_Sheet.html) and [Multi-Tenant Security](https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html) cheat sheets.

## 2. Core Principles

- **Deny by default.** Access exists only where a rule grants it. A missing rule, an unknown role and an error all mean "no".
- **Check the action and the object.** "May this caller refund orders?" and "may this caller refund *this* order?" are two questions. Most real breaches come from asking only the first.
- **Check on every request, on the server.** What the user interface hides is not protected. Each request is authorized again, because permissions change and requests can be crafted.
- **Identity comes from the authenticated context.** The customer ID, tenant ID and roles used in a decision come from the session or verified token, never from the body, query string or a header the client controls.
- **One place per rule.** The rule "a customer may read their own orders; staff may read any order in their tenant" is written once, in a policy, and called from wherever it is needed. Copies drift.
- **The simplest model that expresses the rules.** Ownership plus a few roles covers most applications. Attribute-based policies are for rules that roles cannot express.

## 3. Mandatory Rules

Words carry their RFC 2119 meaning. Every MUST and MUST NOT has an ID and a reason.

**MUST**

- **AUTHZ-01** Access MUST be denied unless a rule explicitly allows it, including when the role is unknown, the policy is missing, or the check fails with an error, because the alternative grants access through gaps nobody intended. (Same idea as SECP-02 and SECP-03 in [security-principles](./security-principles.md).)
- **AUTHZ-02** Every request that reads or changes non-public data MUST be authorized on the server, each time, because hidden buttons, disabled fields and client-side route guards do not stop a hand-written request.
- **AUTHZ-03** Every operation that takes an object identifier from the caller (path, query, body, message) MUST verify that this caller may perform this action on that specific object before returning or changing it, because checking only the role lets any customer reach any other customer's data by changing the ID.
- **AUTHZ-04** The acting user's ID, tenant ID, roles and permissions MUST be taken from the authenticated context established by [authentication](./authentication.md), because a `customerId` or `role` field in the request is whatever the sender typed.
- **AUTHZ-05** List, search, export and aggregate operations MUST apply the same access rule as the single-object operation, inside the query, because filtering after loading leaks through counts, pagination and timing, and forgetting it leaks everything.
- **AUTHZ-06** In a multi-tenant system, every query and every write on tenant-owned data MUST be scoped by the tenant from the authenticated context, through a mechanism that applies without each query remembering it (a tenant-scoped repository or query filter, or database row-level security), because one unscoped query exposes one tenant's data to another.
- **AUTHZ-07** Every field-level restriction MUST be enforced on the server for both reading and writing: responses include only the fields the caller may see, and updates accept only the fields the caller may change, because returning the whole record and hiding fields in the interface exposes them, and accepting the whole record lets a customer set `role` or `totalAmount` (see mass assignment in [input-validation](./input-validation.md)).
- **AUTHZ-08** A change that adds or modifies an access rule MUST include tests that prove refusal: at least one where another customer (and, if multi-tenant, another tenant) is denied, because the allowed path is exercised by every feature test and the denied path by none. See [testing-strategy](../09-testing/testing-strategy.md).
- **AUTHZ-09** Authorization failures MUST be recorded in the audit trail with the actor, action and target, because repeated failures are the visible sign of someone probing for IDORs. See [data-protection](./data-protection.md).

**MUST NOT**

- **AUTHZ-10** Authorization MUST NOT depend on identifiers being hard to guess. Random UUIDs are a reasonable choice for public identifiers, and they do not replace AUTHZ-03, because identifiers leak through links, logs, referrers and other API responses.
- **AUTHZ-11** Permission decisions MUST NOT be made from data the client stores and can edit (a role in `localStorage`, an `isAdmin` cookie, an unsigned token), because the client will edit it.
- **AUTHZ-12** Static files and uploaded documents that are not public (invoices, shipment labels, exports) MUST NOT be served from a location that bypasses the application's access check, because a direct storage URL has no idea who is asking. Serve through an authorized endpoint or a short-lived signed URL issued after the check.
- **AUTHZ-13** A privileged action MUST NOT be reachable through an alternative route that lacks the check (a second API version, a bulk endpoint, a GraphQL field, an admin export, a background job triggered by user input), because attackers look for the unguarded door, and each route is a separate door.

**SHOULD**

- A request for an object the caller may not access SHOULD be answered the same way as for an object that does not exist (`404 Not Found`), so the response does not confirm which IDs exist. Use `403 Forbidden` when the caller can already know the object exists.
- Permission checks SHOULD be written against permissions (`order:refund`), with roles mapped to permissions in one table, so that adding a role does not mean editing `if` statements across the code.
- The object-level rule for a resource SHOULD live in one policy function or class per resource (`OrderPolicy`) once more than one use case needs it.
- Multi-tenant systems on a relational database SHOULD add row-level security, or an equivalent database-level guard, as a second layer under the application's scoping.
- Staff access to customer data SHOULD be limited to what the task needs and logged (see [data-protection](./data-protection.md)).

**SHOULD NOT**

- Code SHOULD NOT compare role names inline in business logic (`if (user.role === 'manager')`) in more than a handful of places; move to permissions or a policy.
- A project SHOULD NOT introduce a policy engine or ABAC framework while ownership and a few roles express every rule it has.

**MAY**

- A small project MAY perform the ownership check directly in the service method or in the query (`WHERE id = :orderId AND customer_id = :customerId`) without a separate policy class.
- An external policy engine MAY be used in a large system where many services must share the same rules; the rule AUTHZ-01 applies to engine failures.

## 4. Responsibilities

Where each kind of check lives:

| Check | Where | Why there |
| --- | --- | --- |
| Is the caller authenticated? | Middleware / guard at the edge | Same for every protected route; must run before anything else |
| Does the caller hold the permission for this kind of action (`order:refund`)? | Edge (route declaration, guard) or first line of the use case | Needs only the identity and the route; cheap to reject early |
| May the caller act on *this* object? | The service / use case that loads the object, calling a policy; or the query itself | Needs the object's data (owner, tenant, status), which the edge does not have |
| Tenant scoping | Data access layer, applied automatically | Must not depend on each caller remembering |
| Which fields the caller sees | The mapping to the response DTO | The shape differs by audience |
| Business rule that happens to mention a role ("refunds above 500 need a manager") | The domain / use case, expressed as a business rule | It is part of the business process, tested with it |

Not here: who the caller is ([authentication](./authentication.md)); validating the shape of input ([validation](../07-quality-and-maintainability/validation.md)).

Controllers do not contain object-level rules; they pass the authenticated actor to the use case. See [controllers](../03-components-and-responsibilities/controllers.md). The use case receives the actor explicitly as a parameter, which also makes the rule testable without HTTP.

## 5. Implementation Guidelines

### RBAC and ABAC

- **Role-based access control (RBAC):** users have roles, roles have permissions, code checks permissions. Fits when access depends on the person's job: `customer`, `support-agent`, `warehouse`, `admin`. Easy to audit ("who can refund?").
- **Attribute-based access control (ABAC):** a decision is computed from attributes of the actor, the object, the action and the context. Fits when access depends on the data: "a support agent may refund orders of their own region, up to 200, within 30 days of delivery". Trying to express this with roles alone produces role explosion (`refund-eu-200`, `refund-us-500`).
- **Ownership** is the smallest ABAC rule (`order.customerId === actor.customerId`) and almost every application needs it alongside roles.

Most projects end up with RBAC for the action plus an attribute check for the object. That combination is the default.

### Steps for a new protected operation

1. Name the permission (`order:refund`) and decide which roles get it.
2. Declare it at the route or the start of the use case.
3. Load the object scoped to what the caller can see (tenant, and owner where the caller is a customer).
4. Call the policy with actor and object for anything the query cannot express.
5. Return `404` when nothing is found in scope.
6. Write the refusal tests (AUTHZ-08).

### Tenant isolation

- Resolve the tenant once, at authentication, into the request context. Never accept a tenant ID from the body or a client-set header for scoping. A subdomain or path may *select* the tenant only after the server verifies the authenticated user belongs to it.
- Put `tenant_id` on every tenant-owned table, include it in unique constraints and foreign keys, and index it (see [database-design](../05-data-and-persistence/database-design.md)).
- Apply the filter in one place: a base repository, an ORM global scope or filter, or row-level security with the tenant set per connection or transaction.
- Scope everything outside the database the same way: cache keys, file storage paths, search indexes, queue messages, and background jobs (carry the tenant ID in the job payload and re-establish the context when the job runs).
- Cross-tenant operations (platform admin, reporting) go through a separate, explicitly named code path with its own permission and audit entries.

## 6. Decision Criteria

```text
What does access depend on?
├─ Only on being logged in, and each user sees only their own data
│    → ownership check in the query. No roles needed. Stop.
├─ On the person's job function
│    → RBAC: roles → permissions, plus ownership/tenant scoping.
├─ On attributes of the object or context (region, amount, status, time)
│    → RBAC for the action + policy function per resource for the object (ABAC in code).
└─ On rules that many services share and that change without deployments
     → consider an external policy engine. Write down the justification first.

Where do I put the object-level check?
├─ The rule is "belongs to caller / caller's tenant" → in the query's WHERE clause.
└─ The rule needs logic on loaded data             → policy called from the use case.
```

When **not** to add machinery: no policy classes for a single-role application; no permission table when there are two roles and five endpoints (a small allowlist in code is fine); no ABAC engine for ownership checks.

## 7. Recommended Examples

Ownership enforced in the query, permission at the edge, `404` for out-of-scope:

```ts
// Correct
async function getOrder(actor: Actor, orderId: OrderId): Promise<OrderDetails> {
  const order = actor.isStaff
    ? await orders.findInTenant(actor.tenantId, orderId)
    : await orders.findForCustomer(actor.tenantId, actor.customerId, orderId);

  if (!order) throw new OrderNotFound(orderId); // same answer for "missing" and "not yours"
  return toOrderDetails(order, actor);          // mapping decides which fields this actor sees
}
```

A policy for rules the query cannot express:

```ts
// Correct
class OrderPolicy {
  canRefund(actor: Actor, order: Order): boolean {
    if (order.tenantId !== actor.tenantId) return false;
    if (!actor.permissions.has('order:refund')) return false;
    if (order.status !== 'delivered' && order.status !== 'paid') return false;
    if (order.total.amount > 200 && !actor.permissions.has('order:refund-large')) return false;
    return true;
  }
}

async function refundOrder(actor: Actor, orderId: OrderId, reason: string): Promise<void> {
  const order = await orders.findInTenant(actor.tenantId, orderId);
  if (!order) throw new OrderNotFound(orderId);
  if (!orderPolicy.canRefund(actor, order)) {
    audit.record('authorization.denied', { actorId: actor.id, action: 'order:refund', orderId });
    throw new Forbidden('You are not allowed to refund this order.');
  }
  await refunds.issue(order, reason, actor.id);
  audit.record('order.refunded', { actorId: actor.id, orderId, amount: order.total });
}
```

A refusal test (AUTHZ-08):

```ts
// Correct
it('does not let a customer read another customer\'s order', async () => {
  const alice = await aCustomer();
  const bob = await aCustomer();
  const bobsOrder = await anOrder({ customerId: bob.id });

  const response = await api.as(alice).get(`/orders/${bobsOrder.id}`);

  expect(response.status).toBe(404);
});
```

## 8. Anti-Patterns

```ts
// Incorrect: IDOR. Authenticated, but any customer can read any order by changing the ID.
async function getOrder(actor: Actor, orderId: OrderId): Promise<Order> {
  return orders.findById(orderId);
}
```

```ts
// Incorrect: trusts identity and price-relevant fields from the request body (AUTHZ-04, AUTHZ-07).
async function listOrders(request: { body: { customerId: string; role: string } }) {
  if (request.body.role === 'admin') return orders.findAll();
  return orders.findByCustomer(request.body.customerId);
}
```

```ts
// Incorrect: loads everything, filters in memory. Leaks totals and breaks pagination; one forgotten filter leaks all.
const all = await orders.findAll();
return all.filter((order) => order.customerId === actor.customerId).slice(offset, offset + limit);
```

```ts
// Incorrect: tenant taken from a client header. Changing the header changes the tenant.
const tenantId = request.headers['x-tenant-id'];
const invoices = await invoiceRepository.findByTenant(tenantId);
```

Other anti-patterns:

- **Check in the single endpoint, not in the export.** `GET /orders/:id` is guarded; `GET /orders/export.csv` returns every order.
- **Role checks scattered across controllers.** Changing who may refund means finding all of them. One permission, one policy.
- **Authorization in the frontend only.** Route guards and hidden menu items are user experience, not security.
- **Privilege by parameter.** `?admin=true`, `?debug=1`, `?asUser=…` without a check that the caller may use it.
- **Sequential IDs as the only difference between public and private documents.** `/invoices/1001.pdf` served straight from storage.

## 9. Exceptions

- Truly public data (the product catalogue, published prices) needs no authorization; mark the endpoint public explicitly (SECP-02).
- Returning `403` instead of `404` is fine where the caller legitimately knows the object exists (a shared order they were removed from).
- A single-tenant application has no tenant scoping; if it may become multi-tenant, say so in `.ai/project/profile.md` so tables get a tenant column early.
- Impersonation ("log in as customer" for support) is allowed only as a named feature with its own permission, a visible indicator, and an audit entry naming both the staff member and the customer.
- No exception permits skipping AUTHZ-03. If an object-level check seems impossible, stop and tell the user.

## 10. Verification Checklist

- [ ] Every new or changed endpoint that takes an ID verifies the caller's right to that specific object, in the query or through a policy.
- [ ] Actor ID, tenant ID and roles used in decisions come from the authenticated context; none is read from body, query or client-set headers.
- [ ] List, search, export and bulk variants apply the same scope as the single-object operation, inside the query.
- [ ] Every query on tenant-owned data is tenant-scoped by a shared mechanism; cache keys, files and jobs are scoped too.
- [ ] Responses contain only fields the caller may see; updates accept only fields the caller may change.
- [ ] There is a test where another customer (and another tenant, if applicable) is refused.
- [ ] Denials are deny-by-default: unknown roles and policy errors refuse.
- [ ] Non-public files are served only through an authorized endpoint or a short-lived signed URL.
- [ ] Authorization failures produce an audit entry.
- [ ] No access rule exists only in client-side code.
