# Dependency Security

> Scope: keeping third-party code from becoming the way in (lockfiles, pinning, vulnerability scanning, update cadence, supply-chain hygiene, security evaluation of a new dependency); whether to add a dependency at all is decided in 01-architecture/dependency-management.md.
> Rule ID prefix: `DEPSEC`
> Related: [dependency-management](../01-architecture/dependency-management.md), [security-principles](./security-principles.md), [secrets-management](./secrets-management.md), [ci-cd](../11-devops-and-delivery/ci-cd.md), [containers](../11-devops-and-delivery/containers.md)

## At a glance

- **DEPSEC-01, DEPSEC-02** Applications and services commit the lockfile. CI and production builds install in frozen mode (`npm ci`, `pnpm install --frozen-lockfile`, `composer install`, `uv sync --locked`, `dotnet restore --locked-mode`).
- **DEPSEC-03, DEPSEC-04** Scan dependencies in CI on every default-branch change and at least weekly for deployed projects. Before release, fix, mitigate or accept in writing (who, why, until when) each reachable high or critical finding.
- **DEPSEC-05, DEPSEC-06** Before adding a package, verify its exact name against the official source and that it is maintained and widely used. Review lockfile diffs like code: only intended packages, from the expected registry.
- **DEPSEC-07** With private packages, configure each private scope or name to resolve only from the private registry (dependency confusion).
- **DEPSEC-08, DEPSEC-09** Never install from mutable references (git branch, unhashed tarball URL, `latest`, wildcard in an app manifest). Never pipe a downloaded script into an interpreter or run a binary without verifying the vendor checksum or signature.
- **DEPSEC-10, DEPSEC-11** Never silence a finding by disabling the scanner, lowering the threshold globally or ignoring it without a recorded reason and expiry. Remove dependencies once no code uses them.
- **DEPSEC-12** Never cross a major version or swap a library as a side effect of an unrelated task; propose it as its own change. Fine when it is the task or the user asks; a major that fixes a high or critical finding is raised at once and done separately.

## 1. Purpose

Most of the code a typical application runs was written by strangers: direct dependencies, their dependencies, build tools, CI actions and base images. A vulnerability or a malicious release in any of them runs with the application's permissions, or with the developer's and the pipeline's. The [OWASP Top 10](https://owasp.org/Top10/) lists software supply chain failures among the top risks. This file sets the minimum hygiene. It applies to every project that has a package manifest.

The general question "should this project take on a new dependency?" (maintenance cost, size, alternatives, writing it yourself) is owned by [dependency-management](../01-architecture/dependency-management.md). This file adds the security checks to that decision and covers what happens after a dependency is in.

Sources: OWASP [Vulnerable Dependency Management](https://cheatsheetseries.owasp.org/cheatsheets/Vulnerable_Dependency_Management_Cheat_Sheet.html), [Software Supply Chain Security](https://cheatsheetseries.owasp.org/cheatsheets/Software_Supply_Chain_Security_Cheat_Sheet.html) and [NPM Security](https://cheatsheetseries.owasp.org/cheatsheets/NPM_Security_Cheat_Sheet.html) cheat sheets; the [OpenSSF Scorecard](https://securityscorecards.dev/) checks.

## 2. Core Principles

- **What was tested is what ships.** The exact versions that passed tests are the versions installed in production. Anything that resolves versions freshly at build time breaks that.
- **Known vulnerabilities are found by machines.** No one reads advisory feeds by hand reliably. A scanner in the pipeline does, on every change and on a schedule.
- **Small, frequent updates beat rare, large ones.** A project one minor version behind applies a security patch in an hour. A project three major versions behind cannot apply it at all without a migration.
- **Every dependency extends trust to its maintainers and their accounts.** Fewer dependencies, from well-maintained sources, means fewer people who can ship code into your system.
- **The build is part of the attack surface.** Install scripts, CI actions and base images execute with access to source code and secrets.

## 3. Mandatory Rules

Words carry their RFC 2119 meaning. Every MUST and MUST NOT has an ID and a reason.

**MUST**

- **DEPSEC-01** Applications and services MUST commit the package manager's lockfile (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`, `composer.lock`, `poetry.lock`, `uv.lock`, `packages.lock.json`, Gradle lockfiles or verified Maven versions, `go.sum`), because without it every install may resolve different transitive versions, including one published an hour ago by an attacker.
- **DEPSEC-02** CI and production builds MUST install exactly what the lockfile says, in the mode that refuses to re-resolve when the lockfile and manifest disagree (`npm ci`, `pnpm install --frozen-lockfile`, `yarn install --immutable`, `composer install` and never `composer update`, `poetry sync` or `uv sync --locked`, `pip install --require-hashes`, `dotnet restore --locked-mode`), because a build that silently re-resolves versions ships untested code.
- **DEPSEC-03** A dependency vulnerability scan MUST run in CI on every change to the default branch and on a schedule (at least weekly) for projects that are deployed, because new advisories appear for code that has not changed. Tools are in section 5.
- **DEPSEC-04** A known vulnerability of high or critical severity in a dependency that is reachable in production MUST be fixed, mitigated or explicitly accepted in writing (who, why, until when) before release, because shipping with a known exploitable flaw is a decision and must be made by someone, not by default.
- **DEPSEC-05** Before adding a dependency, the agent MUST verify the exact package name against the official source (project site or repository), and check that the package is maintained and widely used (section 5), because typosquatted and abandoned-then-hijacked packages are the most common supply-chain attack, and an AI agent can produce a plausible package name that does not exist or belongs to someone else.
- **DEPSEC-06** Lockfile changes MUST be reviewed like code: the diff should contain the packages the change intended, from the expected registry, and nothing else, because a malicious transitive dependency arrives as an unremarkable lockfile line.
- **DEPSEC-07** When private packages are used, the package manager MUST be configured so each private scope or name resolves only from the private registry, because otherwise an attacker who publishes the same name publicly with a higher version gets installed instead (dependency confusion).

**MUST NOT**

- **DEPSEC-08** Dependencies MUST NOT be installed from unpinned or mutable references: a git branch, a URL to a tarball without an integrity hash, `latest`, or a wildcard range in an application manifest, because the content behind those references changes without the project noticing.
- **DEPSEC-09** Build, CI or setup steps MUST NOT pipe a downloaded script straight into an interpreter (`curl … | sh`) or run downloaded binaries without verifying a checksum or signature published by the vendor, because the download is then trusted with everything the build can access.
- **DEPSEC-10** A vulnerability finding MUST NOT be silenced by disabling the scanner, lowering its threshold globally, or adding an ignore entry without a recorded reason and an expiry date, because an ignored finding with no owner is never looked at again.
- **DEPSEC-11** Unused dependencies MUST NOT be left in the manifest once the code that needed them is gone, because they are still installed, still scanned, still exploitable and still run their install scripts.
- **DEPSEC-12** The agent MUST NOT upgrade a dependency across a major version, or replace one library with another, as a side effect of an unrelated task, because a new major version or a new library brings new code and new transitive packages that need their own check (DEPSEC-05) and their own lockfile review (DEPSEC-06), and that check does not happen when the upgrade hides in an unrelated diff. Propose it to the user as its own change. This rule is about hiding, not about upgrading: it does not apply when the upgrade is the task or the user asks for it, and when a major upgrade is the only fix for a high or critical vulnerability (DEPSEC-04) the agent raises it at once and does it as a separate change. (Patch and minor updates that fix a flagged vulnerability in the code being worked on are in scope when tests pass.)

**SHOULD**

- An automated update tool (Renovate, Dependabot or equivalent) SHOULD open update pull requests, grouped sensibly, so that updating is routine.
- Security patches SHOULD be applied within days for critical, within two weeks for high, and in the normal update cycle for the rest; the project profile may set stricter targets.
- Third-party CI actions and reusable workflows SHOULD be pinned to a full commit SHA, and container base images to a digest, with the update tool keeping them current. See [ci-cd](../11-devops-and-delivery/ci-cd.md) and [containers](../11-devops-and-delivery/containers.md).
- Package install scripts SHOULD be disabled by default where the package manager supports it, and allowed per package when needed.
- New package versions SHOULD be given a short cooling-off period (a few days) before automated adoption, except for security fixes, because malicious releases are usually detected and removed quickly.
- Development-only dependencies SHOULD be declared as such and kept out of production installs and images.
- Medium and large projects SHOULD produce a software bill of materials (CycloneDX or SPDX) per release, so that "are we affected by this new advisory?" is a lookup.
- Runtimes, frameworks and base images SHOULD be on a supported version that still receives security fixes.
- Licences SHOULD be checked against the organisation's policy when a dependency is added.

**SHOULD NOT**

- A project SHOULD NOT depend on a package to do something trivial (a few lines of code); every package is a trust relationship. The decision is in [dependency-management](../01-architecture/dependency-management.md).
- A project SHOULD NOT vendor (copy in) a library's source to avoid updating it; copied code is invisible to scanners.

**MAY**

- A library (as opposed to an application) MAY declare version ranges for its dependencies, so its consumers can resolve them; it still commits a lockfile for its own development and CI.
- A finding MAY be accepted when the vulnerable code path is provably not used; record the analysis with the ignore entry (DEPSEC-10).

## 4. Responsibilities

| Belongs here | Does not belong here (and where it goes instead) |
| --- | --- |
| Lockfiles, pinning, reproducible installs | Whether a dependency is worth having; wrapping it behind an interface: [dependency-management](../01-architecture/dependency-management.md) |
| Vulnerability scanning and what to do with findings | Pipeline design and stages: [ci-cd](../11-devops-and-delivery/ci-cd.md) |
| Security evaluation of a new package | Image hardening and base image choice: [containers](../11-devops-and-delivery/containers.md) |
| Supply-chain attacks: typosquatting, dependency confusion, install scripts | Registry tokens and publishing credentials: [secrets-management](./secrets-management.md) |
| Update cadence | Vulnerabilities in the project's own code: the other files in this folder |

## 5. Implementation Guidelines

### Scanning tools by ecosystem

Use the one the ecosystem ships, plus a cross-ecosystem scanner when the repository mixes languages or builds images.

| Ecosystem | Built-in or usual tool |
| --- | --- |
| Node.js | `npm audit` / `pnpm audit` / `yarn npm audit` |
| PHP | `composer audit` |
| Python | `pip-audit`, or `uv`/Poetry audit plugins |
| .NET | `dotnet list package --vulnerable --include-transitive`, NuGet audit during restore |
| Java | OWASP Dependency-Check, or the build platform's dependency graph |
| Any, plus container images | OSV-Scanner, Trivy, Grype; the hosting platform's alerts (Dependabot alerts and similar) |

Fail the pipeline on high and critical findings in production dependencies. Report lower severities without failing, and review them with the regular updates.

### Evaluating a new dependency (security part)

Spend five minutes before installing:

1. **Right package?** Copy the name from the project's official documentation or repository. Compare character by character with what you are about to install. Check the registry page links back to that repository.
2. **Alive?** A release within roughly the last year, issues being answered, more than one maintainer for anything important.
3. **Used?** Download counts and dependents in the range of established packages for that ecosystem, not a few hundred.
4. **Clean?** No open high or critical advisories for the version you will install; no history of unfixed ones.
5. **Proportionate?** How many transitive dependencies does it add? Does it run install scripts or ship native binaries? Does it need network or file access that its job does not explain?
6. **Privileged?** If it touches authentication, cryptography, parsing of untrusted input or serialization, hold it to a higher standard: prefer the option the framework's own documentation recommends.

If any answer is unsatisfactory, tell the user what you found and offer the alternative (a better-established package, the standard library, a few lines of own code).

### Handling a finding

```text
Scanner reports a vulnerability
├─ Is a fixed version available within the current major?
│    └─ yes → update, run tests, ship. Done.
├─ Fix only in a new major version?
│    └─ assess exposure (below); propose the upgrade to the user as its own task.
├─ No fix available?
│    └─ assess exposure; mitigate (configuration, input restriction, remove the feature,
│       replace the package) or accept in writing with an expiry date.
└─ Assessing exposure: is the package in production (not dev-only)? Is the vulnerable
   function called? Can untrusted input reach it? Record the answers.
```

For a transitive dependency, first update the direct dependency that brings it in. Use the package manager's override or resolution feature only when that is not possible, with a comment saying why and when it can be removed.

### Routine

- Merge patch and minor update pull requests weekly when CI passes; schedule majors deliberately.
- After removing a feature, remove its packages and run the install to update the lockfile.
- Keep the registry configuration (`.npmrc`, `nuget.config`, `pip.conf`, Maven settings) in the repository without credentials; tokens come from the environment (see [secrets-management](./secrets-management.md)).

## 6. Decision Criteria

How much process, by project size:

| Size | Baseline |
| --- | --- |
| Small | Committed lockfile, frozen install in CI, the ecosystem's audit command in CI, hosting-platform alerts on, monthly updates. |
| Medium | The above, plus an update bot, a weekly scheduled scan, pinned CI actions and base image digests, image scanning. |
| Large / complex domain | The above, plus a bill of materials per release, an internal registry or proxy with an allowlist, signed artefacts and provenance, defined fix deadlines with tracking. |

```text
Should I pin exactly or use a range?
├─ Application or service → the lockfile pins everything. Ranges in the manifest are fine
│                            only because the lockfile fixes the resolution; never `*` or `latest`.
└─ Published library      → ranges in the manifest (so consumers can deduplicate), lockfile for own CI.
```

## 7. Recommended Examples

A CI job that installs reproducibly and scans (shown as plain steps; adapt to the pipeline in use):

```text
# Correct
steps:
  - checkout
  - run: npm ci                                    # fails if package-lock.json and package.json disagree
  - run: npm audit --omit=dev --audit-level=high   # fails on high/critical in production dependencies
  - run: npm test
```

A private scope bound to the private registry, so the public registry is never asked for it:

```text
# Correct  (.npmrc, committed; the token comes from the environment)
@shop:registry=https://packages.shop.example/npm/
//packages.shop.example/npm/:_authToken=${SHOP_REGISTRY_TOKEN}
```

An accepted finding with owner, reason and expiry:

```text
# Correct  (scanner ignore file)
- id: GHSA-xxxx-xxxx-xxxx
  package: markdown-renderer
  reason: Vulnerable function renders user-supplied HTML; we only render product descriptions
          written by staff and pass them through the sanitiser first. No untrusted input reaches it.
  acceptedBy: project owner
  expires: 2027-03-01
```

A pinned third-party CI action:

```text
# Correct
uses: some-org/deploy-action@3f1c9b2e7a4d5c6b8e9f0a1b2c3d4e5f6a7b8c9d   # v4.2.1
```

## 8. Anti-Patterns

```text
# Incorrect: mutable references. Tomorrow's build may contain different code.
"dependencies": {
  "payment-sdk": "*",
  "invoice-pdf": "github:someone/invoice-pdf#main",
  "shipping-rates": "latest"
}
```

```text
# Incorrect: re-resolves on every build and ignores the lockfile's guarantees.
RUN npm install
```

```text
# Incorrect: executes whatever the server returns, with the pipeline's secrets in the environment.
- run: curl -sSL https://example.com/install.sh | bash
```

```text
# Incorrect: the finding is hidden, not handled.
- run: npm audit || true
```

Other anti-patterns:

- **Installing the package the error message or an AI suggested without checking it exists under that exact name.** Attackers register commonly hallucinated and misspelled names.
- **Lockfile in `.gitignore`** "to avoid merge conflicts".
- **A giant yearly upgrade.** By then a security patch requires crossing several breaking releases under pressure.
- **Deleting and regenerating the lockfile to fix a conflict**, which silently updates hundreds of transitive packages in an unrelated change. Resolve the conflict, or regenerate in a dedicated update change.
- **Running on an end-of-life runtime or framework version** that no longer receives fixes.
- **Overrides that are never removed**, pinning a transitive package to a version that later becomes the vulnerable one.

## 9. Exceptions

- A critical vulnerability under active exploitation justifies an immediate update outside the normal cycle, including a major upgrade; tell the user and keep the change focused on it.
- Findings in development-only tools that never process untrusted input and never ship may be handled in the normal update cycle.
- Where no fixed version exists and the package cannot be replaced quickly, a written acceptance with mitigation and expiry satisfies DEPSEC-04.
- Ecosystems without a lockfile mechanism pin exact versions with hashes in the manifest instead (for example a hashed requirements file).
- Lasting deviations are recorded in `.ai/project/profile.md` with the rule ID.

## 10. Verification Checklist

- [ ] The lockfile is committed and updated together with the manifest; its diff contains only the intended packages.
- [ ] CI and image builds install with the frozen / locked mode.
- [ ] The vulnerability scan passes, or each remaining high / critical finding has a recorded decision with owner and expiry.
- [ ] Every dependency added in this change was checked: exact name against the official source, maintained, widely used, no open serious advisories.
- [ ] No dependency points at a branch, an unhashed URL, `latest` or `*`.
- [ ] No new `curl | sh` style step or unverified binary download was added.
- [ ] Dependencies made unused by this change were removed.
- [ ] No major upgrade or library swap was slipped into an unrelated change.
- [ ] Private packages resolve only from the private registry.
