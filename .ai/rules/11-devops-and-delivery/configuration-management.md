# Configuration Management

> Scope: loading configuration once at startup into a typed, validated object, feature flags, and keeping configuration in version control; which environments and variables exist is owned by environment-configuration, and secrets by secrets-management.
> Rule ID prefix: `CONFIG`
> Related: [environment-configuration](./environment-configuration.md), [secrets-management](../08-security/secrets-management.md), [deployment](./deployment.md), [ci-cd](./ci-cd.md), [dependency-injection](../03-components-and-responsibilities/dependency-injection.md), [authorization](../08-security/authorization.md), [technical-debt](../07-quality-and-maintainability/technical-debt.md)

## At a glance

- **CONFIG-01** Read, parse and validate all configuration at startup. On failure, exit with a message naming every missing or invalid key (not its value).
- **CONFIG-02, CONFIG-05** Expose configuration as one typed object with parsed values. No code outside the configuration module reads environment variables or config files directly.
- **CONFIG-03** When the flag provider is unreachable or a flag is undefined, return a default written in code that is the safe (normally existing) behaviour.
- **CONFIG-04** Keep infrastructure, pipeline, container definitions and non-secret runtime settings in version control, changed through review.
- **CONFIG-06** Never mutate configuration after startup. Runtime-changeable settings are feature flags or stored settings.
- **CONFIG-07** No secret values in startup logs, validation errors, health endpoints or config dumps. Print the key name and whether it is set.
- **CONFIG-08** A feature flag is never the only control on data access or a privileged action.

## 1. Purpose

Configuration read as loose strings wherever it is needed fails late: the missing `PAYMENT_GATEWAY_URL` is discovered when the first customer checks out, not when the application starts. This file defines how configuration enters the code (once, typed, validated), how feature flags are used and retired, and how configuration changes are tracked. It applies to every project; the feature flag and config-as-code parts scale with size.

## 2. Core Principles

- **Fail fast.** A process with wrong configuration should refuse to start and say why. A crash at deploy time is caught by the rollout; a crash at 3 a.m. on a rare code path is not.
- **One door.** Configuration enters through one module. The rest of the code receives typed values and does not know whether they came from the environment, a file or a secret store.
- **Typed and immutable.** A timeout is a number, not the string `"5000"`. Once loaded, configuration does not change under running code.
- **Flags are temporary branches.** Every flag doubles the paths through the code it guards. A flag that outlives its purpose is debt.
- **If it is not in version control, it did not happen.** Anything that shapes how the system runs should be reviewable and reproducible.

## 3. Mandatory Rules

**MUST**

- **CONFIG-01** All configuration MUST be read, parsed and validated at process startup, and the process MUST exit with a message naming every missing or invalid key (not its value) when validation fails, because late discovery turns a configuration typo into a production failure on a customer's request.
- **CONFIG-02** Configuration MUST be exposed to the rest of the code as a typed object with parsed values (numbers, booleans, URLs, enumerations, durations), because every string parsed at the point of use is a chance to parse it differently or not at all.
- **CONFIG-03** When a feature flag provider is unreachable or a flag is undefined, evaluation MUST return a default written in code, and that default MUST be the safe behaviour (normally the existing one), because a flag service outage must not switch unfinished features on or take checkout down.
- **CONFIG-04** Infrastructure definitions, pipeline definitions, container definitions and non-secret runtime settings MUST be kept in version control and changed through the normal review process, because a setting changed by hand in a console cannot be reviewed, reproduced or rolled back.

**MUST NOT**

- **CONFIG-05** Code outside the configuration module MUST NOT read environment variables or configuration files directly, because scattered reads bypass validation, hide the full list of settings and make code untestable without mutating the process environment.
- **CONFIG-06** Configuration MUST NOT be mutated after startup, because code that read the old value and code that reads the new one then disagree within one process. Settings that must change at runtime are feature flags or stored settings with their own access path.
- **CONFIG-07** Secret values MUST NOT appear in startup logs, validation errors, health endpoints or configuration dumps, because those outputs are read by far more people and systems than the secret store. Print the key name and whether it is set. Secret handling is defined in [secrets-management](../08-security/secrets-management.md).
- **CONFIG-08** A feature flag MUST NOT be the only control on who may access data or perform a privileged action, because flags are operational toggles with weak audit and are evaluated outside the authorisation model. Authorisation is defined in [authorization](../08-security/authorization.md); a flag may hide the feature in addition.

**SHOULD**

- Configuration SHOULD be grouped by concern (`config.database`, `config.payment`, `config.email`), and a component SHOULD receive only the group it needs, through its constructor.
- Cross-field rules SHOULD be validated at startup too (if `EMAIL_DELIVERY=smtp`, the SMTP settings are required).
- Every flag SHOULD have a recorded owner, purpose and removal condition when it is created, and release flags SHOULD be removed within a few weeks of full rollout.
- A flag SHOULD be evaluated once per request or operation, at the outermost sensible point, and the decision passed down.
- Both sides of a flag SHOULD be covered by tests while the flag exists.
- Flag names SHOULD say what is enabled: `new-checkout-flow`, not `flag-42` or `disable-old-thing`.

**SHOULD NOT**

- A project SHOULD NOT adopt a feature flag service when configuration booleans are enough (section 6).
- Flags SHOULD NOT be nested or combined. Two interacting flags give four states to test.
- Business rules that are permanent SHOULD NOT be modelled as flags. They are code or domain data.

**MAY**

- Optional settings MAY have defaults in code when the default is safe in production (see ENV-04 in [environment-configuration](./environment-configuration.md)).
- Tests MAY build the configuration object directly with test values.

## 4. Responsibilities

| Belongs here | Does not belong here (and where it goes instead) |
| --- | --- |
| The configuration module: load, parse, validate, expose | Naming and documenting variables, environments → [environment-configuration](./environment-configuration.md) |
| Feature flag usage and lifecycle | Storing and rotating secrets → [secrets-management](../08-security/secrets-management.md) |
| Config and infrastructure in version control | Per-customer settings, prices, tax rates → domain data in the database |
| Safe defaults | Permissions and roles → [authorization](../08-security/authorization.md) |

## 5. Implementation Guidelines

**The configuration module**

1. One module (`config/` or `config.ts`) declares the schema, reads the sources, validates, and exports the typed, frozen object.
2. It runs first in the composition root, before any client is created.
3. Validation collects all problems and reports them together, so one start reveals every missing key.
4. Use the framework's mechanism where it has one (options binding, settings classes, configuration properties, a schema-validation library). Do not hand-write a framework.
5. Components take their group as a constructor parameter ([dependency-injection](../03-components-and-responsibilities/dependency-injection.md)); they do not import a global.

**Kinds of feature flag**

| Kind | Purpose | Lifetime |
| --- | --- | --- |
| Release flag | Merge and deploy unfinished work dark; roll out gradually | Days to weeks; remove after 100% |
| Kill switch (ops flag) | Turn off a non-essential feature under load or failure | Long-lived; few; documented |
| Experiment flag | A/B test | Until the experiment is decided |
| Entitlement | Feature available to a plan or customer | Permanent: model it as domain data, not as a flag |

**Flag lifecycle.** Create it with owner and removal condition. Default off. Guard the new path at one place. Test both sides. Roll out. When fully on and stable: delete the flag, the old path and its tests in one change. Track open flags where the team tracks debt ([technical-debt](../07-quality-and-maintainability/technical-debt.md)).

**Config as code.** In the repository: container and compose files, pipeline definitions, infrastructure definitions, the configuration schema and example file, non-secret per-environment values. Outside the repository: secret values (their names and where they live are documented in it). A manual emergency change in a console is followed by the same change in the repository the same day.

## 6. Decision Criteria

```text
Do I need to switch behaviour without changing code?
├─ no  → no setting and no flag. Write the code. Stop.
└─ yes → Does it differ only per environment and change only at deploy time?
         ├─ yes → a typed configuration value. Stop.
         └─ no  → Is it who-may-do-what, or what a customer has bought?
                  ├─ yes → authorisation or domain data, not a flag.
                  └─ no  → Must it change at runtime, gradually, or per user group?
                           ├─ no  → a boolean configuration value is a perfectly
                           │        good feature flag. Stop.
                           └─ yes → runtime flag: a database-backed table for
                                    simple on/off; a flag service when percentage
                                    rollouts, targeting or experiments are needed.
```

By size: **small** projects need the typed configuration module and nothing else; a flag is a boolean in it. **Medium** projects add a simple runtime flag store when they release behind flags regularly. **Large** projects use a flag service with audit history, and treat infrastructure as code throughout.

## 7. Recommended Examples

```ts
// Correct: config/config.ts — one door, typed, validated at startup, immutable.
const schema = object({
  appEnv: oneOf(['development', 'staging', 'production']),
  database: object({
    url: url(),
    poolMax: integer({ min: 1, max: 50, default: 10 }),
  }),
  payment: object({
    gatewayUrl: url(),
    apiKey: secret(),                       // redacted when printed
    timeoutMs: integer({ min: 100, default: 5_000 }),
  }),
  features: object({
    newCheckoutFlow: boolean({ default: false }),
  }),
});

export type AppConfig = Readonly<Infer<typeof schema>>;

export function loadConfig(env: Record<string, string | undefined>): AppConfig {
  const result = schema.parse({
    appEnv: env.APP_ENV,
    database: { url: env.DATABASE_URL, poolMax: env.DATABASE_POOL_MAX },
    payment: { gatewayUrl: env.PAYMENT_GATEWAY_URL, apiKey: env.PAYMENT_GATEWAY_API_KEY, timeoutMs: env.PAYMENT_TIMEOUT_MS },
    features: { newCheckoutFlow: env.FEATURE_NEW_CHECKOUT_FLOW },
  });
  if (!result.ok) {
    // "Invalid configuration: DATABASE_URL is required; PAYMENT_TIMEOUT_MS must be an integer"
    throw new ConfigurationError(result.problems.map((problem) => problem.message));
  }
  return deepFreeze(result.value);
}

// main.ts
const config = loadConfig(process.env);     // exits here if anything is wrong
const paymentGateway = new HttpPaymentGateway(config.payment);
```

The `object`, `url`, `integer` helpers stand for whichever validation library the project uses.

```ts
// Correct: flag evaluated once at the edge, safe default, both paths are whole units.
class CheckoutController {
  async checkout(request: CheckoutRequest): Promise<CheckoutResponse> {
    const useNewFlow = await this.flags.isEnabled('new-checkout-flow', { customerId: request.customerId }, false);
    return useNewFlow
      ? this.newCheckout.execute(request)
      : this.legacyCheckout.execute(request);
  }
}
```

## 8. Anti-Patterns

```ts
// Incorrect: read at the point of use, as a string, with no validation.
class HttpPaymentGateway {
  async capture(order: Order): Promise<PaymentResult> {
    const timeout = process.env.PAYMENT_TIMEOUT;            // "5000" or undefined
    return this.http.post(process.env.PAYMENT_URL + '/capture', order, { timeout });
  }
}
```

Violates CONFIG-01, CONFIG-02 and CONFIG-05. A missing URL becomes a request to `undefined/capture` during a customer's checkout.

```ts
// Incorrect: startup log that leaks secrets.
logger.info('Loaded configuration', { config }); // prints the payment API key
```

Violates CONFIG-07.

```ts
// Incorrect: a flag as the access check, scattered and nested.
if (flags.isEnabled('admin-refunds')) {
  if (flags.isEnabled('refunds-v2') && !flags.isEnabled('legacy-refund-path')) {
    await refundService.refund(orderId); // any user reaches this when the flag is on
  }
}
```

Violates CONFIG-08; three interacting flags give eight states nobody tested.

Other anti-patterns: flags from two years ago still in the code with the old path long dead; a `settings` table edited by hand in production with no history (CONFIG-04); mutating `config.payment.timeoutMs` in a test and leaking it into the next test (CONFIG-06); a "configuration service" abstraction with providers and hot reload for an app with six settings.

## 9. Exceptions

- Build tools, framework bootstrap files and the configuration module itself read the environment directly; CONFIG-05 covers application code.
- Short scripts and one-off tools may read a few variables inline, but still validate them at the top before doing work.
- Platforms that reload configuration by restarting the process satisfy CONFIG-06 as written. True hot reload, where a project needs it, goes behind an explicit accessor so readers always get a consistent snapshot; record it with CONFIG-06 in `.ai/project/profile.md`.

## 10. Verification Checklist

- [ ] Every setting added in the change is in the typed schema with validation, and in the example file.
- [ ] Starting the app with the new required setting missing fails immediately with a message naming the key.
- [ ] No environment or config-file read was added outside the configuration module.
- [ ] No secret value is logged or returned by any endpoint.
- [ ] Each new flag has an owner, a removal condition, a safe in-code default and tests for both sides.
- [ ] No flag is the sole guard on access to data or a privileged action.
- [ ] Flags made obsolete by this change were removed together with the dead path.
- [ ] Infrastructure, pipeline and non-secret settings touched by the change are in the repository.
