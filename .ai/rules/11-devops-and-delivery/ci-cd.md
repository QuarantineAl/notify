# CI/CD

> Scope: the pipeline that checks, builds and promotes a change: stages, required checks, fast feedback, reproducible builds and artifact promotion; how a release is rolled out and rolled back is owned by the deployment file.
> Rule ID prefix: `CICD`
> Related: [deployment](./deployment.md), [containers](./containers.md), [environment-configuration](./environment-configuration.md), [testing-strategy](../09-testing/testing-strategy.md), [dependency-security](../08-security/dependency-security.md), [secrets-management](../08-security/secrets-management.md), [completion-checklist](../12-agent-workflow/completion-checklist.md)

## At a glance

- **CICD-01** Merge to main only after every required check the project has passes: format and lint, type check or compile, unit tests, integration tests, artifact build.
- **CICD-02, CICD-05** Build the deployable artifact once per commit and deploy that same digest everywhere. Every artifact and deployment carries its commit SHA.
- **CICD-03** Reproducible builds: commit the lockfile, install from it in strict mode, pin runtime and tool versions in the repository.
- **CICD-04** Pipeline secrets come from the CI secret store, scoped to the jobs and environments that need them, never printed. Fork-triggered runs get no deploy or publish secrets.
- **CICD-06** Pin third-party actions, orbs, plugins, templates and build images to an immutable version, preferably a commit SHA or digest.
- **CICD-07** Never bypass a failing required check: no skipped hooks, deleted tests, allowed-to-fail steps or forced merges. Fix the cause; quarantine a flaky test with a ticket and owner.
- **CICD-08** Never deploy to production from a developer machine or an unmerged branch.

## 1. Purpose

Continuous integration proves that every change still builds and passes its checks. Continuous delivery turns a passing commit into a deployable artifact and moves that artifact through the environments. This file defines what a pipeline must check, in what order, and how artifacts are built and promoted. It applies to every project with a shared repository; the number of stages scales with size. The agent uses it both when writing pipeline definitions and when deciding which checks to run locally before it reports a task as done.

## 2. Core Principles

- **The main branch is always releasable.** Checks run before merge, so a broken change never lands.
- **Fast feedback first.** The cheapest checks run first and fail first. A developer or agent should know within minutes that a change is wrong.
- **Build once, promote the same thing.** The artifact tested is the artifact deployed. Rebuilding per environment tests one thing and ships another.
- **Reproducible.** The same commit gives the same artifact, on any machine, next month. This needs locked dependencies and pinned tools.
- **The pipeline is code.** It lives in the repository, is reviewed like code, and can be run locally as far as possible.
- **A red pipeline is the top priority.** Checks that are routinely ignored or retried until green are worse than no checks, because they teach everyone to stop looking.

## 3. Mandatory Rules

**MUST**

- **CICD-01** Every change MUST pass the required checks before it is merged into the main branch. The required set is every one of these that exists for the project: formatting and lint, type check or compile, unit tests, integration tests, and a build of the deployable artifact. A small project with only a linter and one test suite requires those two; a project with no pipeline yet follows section 9. These are the checks that catch defects while they are cheap; anything merged without them is found later by users.
- **CICD-02** The deployable artifact MUST be built once per commit and that same artifact (same digest or checksum) MUST be the one deployed to every environment, because a rebuild can pick up different dependencies or base images and invalidates the testing done so far (ENV-01 in [environment-configuration](./environment-configuration.md)).
- **CICD-03** Builds MUST be reproducible: the lockfile is committed, dependencies are installed from it in strict mode, and the runtime and tool versions are pinned in the repository (version file, toolchain file or pinned build image). Otherwise "it passed yesterday" means nothing about today.
- **CICD-04** Pipeline secrets MUST come from the CI system's secret store, MUST be scoped to the jobs and environments that need them, and MUST NOT be printed. Pipelines triggered by untrusted contributions (forks) MUST NOT receive deployment or publishing secrets, because pipeline code in a pull request can be changed to exfiltrate them. See [secrets-management](../08-security/secrets-management.md).
- **CICD-05** Every artifact and every deployment MUST be traceable to the commit that produced it (commit SHA in the tag or metadata), because without that link nobody can tell what is running or what to roll back to.
- **CICD-06** Third-party pipeline components (actions, orbs, plugins, shared templates, build images) MUST be pinned to an immutable version, preferably a commit SHA or digest, because a moved tag lets someone else's change run with your secrets. See [dependency-security](../08-security/dependency-security.md).

**MUST NOT**

- **CICD-07** A failing required check MUST NOT be bypassed to merge or deploy: no skipping hooks, no commenting out or deleting the failing test, no marking the step as allowed to fail, no forcing the merge, because a check that can be skipped when it is inconvenient protects nothing and the skipped failure ships. Fix the cause. If the check itself is wrong, fix or remove the check in a reviewed change that says why. A flaky test is quarantined with a ticket and an owner, not retried until green.
- **CICD-08** Production deployments MUST NOT be made from a developer machine or from an unmerged branch, because that artifact skipped the checks and cannot be traced or reproduced.

**SHOULD**

- The pull-request pipeline SHOULD finish in about ten minutes. When it grows beyond that, parallelise, cache dependencies, or move slow suites to a later stage before accepting the wait.
- Stages SHOULD be ordered cheapest first, and the pipeline SHOULD stop at the first failed stage.
- The same commands SHOULD run locally and in CI, exposed as named scripts (`lint`, `typecheck`, `test`, `build`) so the pipeline definition contains no logic a developer cannot run.
- Dependency and image vulnerability scans SHOULD run in the pipeline; severity thresholds for blocking are set in [dependency-security](../08-security/dependency-security.md).
- Database migrations SHOULD be exercised in CI by applying them to an empty database and, in medium and large projects, to a copy of the previous schema.
- Deployment to production SHOULD be an explicit promotion of an artifact that already passed staging (manual approval or automatic gate, by project choice).
- Pipelines for the same branch SHOULD cancel superseded runs, and deployments to one environment SHOULD run one at a time.

**SHOULD NOT**

- A pipeline SHOULD NOT depend on mutable external state (a shared test database, a service on someone's machine).
- End-to-end suites SHOULD NOT block every pull request when they take long; run a small smoke subset there and the full suite before promotion ([end-to-end-testing](../09-testing/end-to-end-testing.md)).
- A small project SHOULD NOT build a multi-stage promotion pipeline with approval gates it has nobody to operate.

**MAY**

- Documentation-only changes MAY skip build and test stages through path filters, provided the required checks still report a result so merge protection works.

## 4. Responsibilities

| Belongs here | Does not belong here (and where it goes instead) |
| --- | --- |
| Which checks are required and in what order | What to test and how much → [testing-strategy](../09-testing/testing-strategy.md) |
| Building, versioning and storing the artifact | How the image is written → [containers](./containers.md) |
| Promotion of one artifact through environments | Rollout strategy, migrations at deploy, rollback → [deployment](./deployment.md) |
| Pipeline secrets and supply-chain pinning | Vulnerability policy → [dependency-security](../08-security/dependency-security.md) |

## 5. Implementation Guidelines

**Stages, in order**

| # | Stage | Contains | Runs on |
| --- | --- | --- | --- |
| 1 | Static checks | Format check, lint, type check or compile, secret scan | Every push and pull request |
| 2 | Unit tests | Fast tests, no external services | Every push and pull request |
| 3 | Integration tests | Tests against a real database and other backing services started for the run | Every pull request |
| 4 | Build | Build the artifact (image or package), tag with commit SHA, scan it | Every pull request (build only); main (build and push) |
| 5 | Deploy to staging | Run migrations, deploy the artifact, smoke or end-to-end tests | Merge to main |
| 6 | Deploy to production | Promote the same artifact; run post-deploy checks | Approval, tag, or automatic after stage 5 |

Architecture checks (dependency rules, forbidden imports) belong in stage 1 where the project has them.

**Typical commands per ecosystem.** Use the project's own scripts when they exist; these are the usual equivalents:

| Step | Node.js / TypeScript | PHP | .NET | Python | Java |
| --- | --- | --- | --- | --- | --- |
| Install (locked) | `npm ci` | `composer install --no-interaction` | `dotnet restore --locked-mode` | `uv sync --locked` or `pip install -r requirements.txt` | `./mvnw -B dependency:go-offline` |
| Lint / format | `npm run lint` | `vendor/bin/pint --test`, `vendor/bin/phpstan` | `dotnet format --verify-no-changes` | `ruff check`, `ruff format --check` | `./mvnw spotless:check` |
| Type check | `npx tsc --noEmit` | `vendor/bin/phpstan analyse` | `dotnet build -warnaserror` | `mypy .` or `pyright` | compile step |
| Tests | `npm test` | `vendor/bin/phpunit` or `php artisan test` | `dotnet test` | `pytest` | `./mvnw test` |
| Build | `npm run build` | (package or image) | `dotnet publish -c Release` | (wheel or image) | `./mvnw package` |

**A neutral pipeline outline**

```yaml
# Illustrative structure; translate to the CI system in use.
on: [pull_request, push-to-main]

jobs:
  static:        # ~1–2 min
    steps: [checkout, setup-runtime(pinned), install(locked, cached), lint, typecheck]
  unit:          # ~2–3 min, parallel with static
    steps: [checkout, setup-runtime, install, test:unit]
  integration:   # needs: static, unit
    services: [postgres:17]
    steps: [checkout, setup-runtime, install, migrate, test:integration]
  build:         # needs: integration
    steps: [checkout, build-image(tag = commit SHA), scan-image, push (main only)]
  deploy-staging:      # main only; needs: build
    steps: [migrate(staging), deploy(image digest), smoke-test]
  deploy-production:   # needs: deploy-staging; gated
    steps: [migrate(production), deploy(same image digest), post-deploy-check]
```

**Versioning the artifact.** Tag with the full or short commit SHA always; add a human version (`2026.12.1`, `v1.4.0`) on release if the project uses one. Never reuse a tag for different content.

**Branch protection.** Configure the repository so the main branch requires the pipeline's checks and a review. The rule is enforced by the platform, not by good intentions.

**When the pipeline fails for the agent.** Read the log, reproduce locally with the same command, fix the cause, push. Do not re-run hoping for green unless the failure is clearly infrastructure (runner lost, registry timeout); if a test is flaky, say so in the summary.

## 6. Decision Criteria

```text
How much pipeline does this project need?

Small (one deployable, one team):
  stages 1–4 on pull requests, then deploy on merge to main. One workflow file.
  Staging only if environment-configuration.md says the project needs one. Stop.

Medium:
  all six stages, staging before production, migration check in CI,
  image and dependency scanning, manual or automatic production gate.

Large:
  the above, plus per-module or affected-only test selection to keep feedback
  fast, contract tests between services, progressive delivery gates
  (deployment.md), and signed artifacts or provenance.
```

Add a stage only when it catches a class of defect that has actually escaped, or one a rule in this set requires. Remove a stage that has never failed for a real reason and costs minutes on every run.

## 7. Recommended Examples

```json
// Correct: package.json scripts — the pipeline calls these, and so does a developer.
{
  "scripts": {
    "lint": "eslint . && prettier --check .",
    "typecheck": "tsc --noEmit",
    "test": "vitest run",
    "test:integration": "vitest run --config vitest.integration.config.ts",
    "build": "tsc -p tsconfig.build.json",
    "verify": "npm run lint && npm run typecheck && npm test && npm run build"
  }
}
```

One `verify` command reproduces the required checks locally before pushing. Other ecosystems get the same effect with a `Makefile`, Composer scripts or build-tool tasks.

```text
# Correct: traceable promotion.
commit 9c1e7d2  →  registry.example/shop-api:9c1e7d2  (sha256:4f2a…)
staging:     deployed sha256:4f2a…  at 10:02, smoke tests passed
production:  deployed sha256:4f2a…  at 10:31, approved by release owner
```

## 8. Anti-Patterns

```yaml
# Incorrect
jobs:
  test:
    steps:
      - uses: some-org/setup-thing@main          # moving reference (CICD-06)
      - run: npm install                         # ignores the lockfile (CICD-03)
      - run: npm test || true                    # failure cannot fail the job (CICD-07)
  deploy-production:
    steps:
      - run: npm run build:prod                  # rebuilt for production (CICD-02)
      - run: echo "Deploying with $DEPLOY_TOKEN" # secret in the log (CICD-04)
```

Other anti-patterns:

- **Merging with `--no-verify` or an admin override** because "it is only the linter" (CICD-07).
- **Deleting or skipping the failing test** to make the pipeline green, without fixing the behaviour.
- **Deploying from a laptop** with `docker build && docker push` to fix something quickly (CICD-08).
- **A forty-minute pull-request pipeline** that everyone works around by batching changes.
- **Logic in the pipeline file** (inline scripts of fifty lines) that cannot be run or tested locally.
- **A flaky suite with automatic triple retry**, hiding real race conditions.
- **Tests against a shared, long-lived database**, failing depending on who ran what before.

## 9. Exceptions

- An urgent production fix follows the same pipeline; speed comes from the pipeline being fast, not from skipping it. If the pipeline itself is down, a documented break-glass procedure may be used, with the change pushed through the normal pipeline afterwards.
- Libraries publish a package instead of deploying; stages 5 and 6 become "publish", and CICD-02 means the published package is the one that was tested.
- A project with no pipeline yet: the agent runs the required checks locally ([completion-checklist](../12-agent-workflow/completion-checklist.md)), reports that no CI exists, and proposes the small pipeline from section 6 rather than adding one unasked.

## 10. Verification Checklist

- [ ] The pull-request pipeline runs lint, type check, unit tests, integration tests and a build.
- [ ] The main branch is protected by those checks.
- [ ] Dependencies install from the committed lockfile in strict mode; runtime and tool versions are pinned.
- [ ] The artifact is built once and promoted by digest; nothing is rebuilt per environment.
- [ ] Artifacts and deployments carry the commit SHA.
- [ ] Third-party pipeline components are pinned to an immutable version.
- [ ] No secret is hard-coded or echoed; fork-triggered runs have no deploy secrets.
- [ ] No step is allowed to fail silently; no test was skipped or deleted to get green.
- [ ] The checks can be run locally with the same commands.
