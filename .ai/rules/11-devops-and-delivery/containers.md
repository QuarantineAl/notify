# Containers

> Scope: building and running application container images: base images, multi-stage builds, users, processes, secrets, health checks and signals; orchestration platforms and rollout strategy are outside this file.
> Rule ID prefix: `CNTR`
> Related: [deployment](./deployment.md), [ci-cd](./ci-cd.md), [environment-configuration](./environment-configuration.md), [observability](./observability.md), [secrets-management](../08-security/secrets-management.md), [dependency-security](../08-security/dependency-security.md), [resource-management](../10-performance-and-reliability/resource-management.md)

## At a glance

- **CNTR-01** Pin base images to a specific version tag (at least runtime `major.minor` and a named OS variant). Never `latest` or untagged.
- **CNTR-02** The final image runs the application as a non-root user.
- **CNTR-03** Use the exec-form start command so the app is PID 1 (or a minimal init) and receives signals; implement graceful shutdown.
- **CNTR-04** Have a `.dockerignore` that excludes `.git`, local env files, local dependency folders, build output and test artefacts.
- **CNTR-05** Install dependencies from the lockfile in a mode that fails on mismatch (`npm ci`, `dotnet restore --locked-mode`).
- **CNTR-06** Never put secrets in an image: not via `COPY`, `ENV`, `ARG` or a later-deleted layer. Use build secret mounts and inject runtime secrets at start.
- **CNTR-07, CNTR-08** A container never downloads code or dependencies at start-up, and never keeps persistent data on its own writable filesystem.

## 1. Purpose

A container image packages the application with its runtime so that what was tested is what runs. A careless image is large, slow to deploy, runs as root, carries build tools and secrets, and ignores the stop signal. This file sets the rules for writing container definitions (Dockerfiles and equivalents). It applies to projects that ship as containers, and section 6 says when a project should not bother.

## 2. Core Principles

- **An image is an immutable release artifact.** Built once, identified by digest, run unchanged in every environment ([environment-configuration](./environment-configuration.md), ENV-01).
- **Small images are safer and faster.** Every package in the image is something to patch and something an attacker can use. Ship the application and its runtime, not the compiler.
- **Reproducible inputs.** The same commit should produce the same image next month. That requires pinned bases and locked dependencies.
- **Containers are disposable.** They are killed and replaced at any time. They keep no state inside and stop cleanly when asked.
- **Least privilege.** The process needs no root, no shell tools and no write access to its own code.

## 3. Mandatory Rules

**MUST**

- **CNTR-01** Base images MUST be pinned to a specific version tag (at least `major.minor` of the runtime and a named OS variant). `latest` or an untagged base changes under you, so builds stop being reproducible and a rebuild can ship an untested runtime.
- **CNTR-02** The final image MUST run the application as a non-root user, because a process that is compromised as root inside a container has a far shorter path to the host and to mounted volumes.
- **CNTR-03** The application process MUST receive termination signals and exit promptly: use the exec form of the start command so the application is PID 1 (or run under a minimal init), and implement graceful shutdown (RSRC-05 in [resource-management](../10-performance-and-reliability/resource-management.md)). A shell-form command leaves the shell as PID 1, the signal never reaches the application, and every deploy waits for the kill timeout and drops in-flight requests.
- **CNTR-04** A `.dockerignore` (or equivalent) MUST exclude version-control data, local environment files, local dependency folders, build output and test artefacts from the build context, because whatever is in the context can be copied into the image, including `.env` files and `.git` history.
- **CNTR-05** Dependencies MUST be installed from the lockfile in a mode that fails if the lockfile and manifest disagree (`npm ci`, `composer install` with the lock, `pip install --require-hashes` or a locked tool, `dotnet restore --locked-mode`, a Maven or Gradle build with locked versions), because an unlocked install resolves different versions on each build.

**MUST NOT**

- **CNTR-06** Secrets MUST NOT be written into an image: not with `COPY`, not in `ENV`, not in `ARG`, not in a layer that a later layer deletes. Layers and build arguments are readable by anyone who can pull the image. Use the builder's secret mounts for build-time credentials and inject runtime secrets at start ([secrets-management](../08-security/secrets-management.md)).
- **CNTR-07** A container MUST NOT download or install application code or dependencies at start-up, because the running artifact then differs from the tested one and start depends on a registry being reachable.
- **CNTR-08** A container MUST NOT keep data that has to persist on its own writable filesystem. Use a database, object storage or a declared volume, because the filesystem is discarded with the container (SCALE-02 in [scalability](../10-performance-and-reliability/scalability.md)).

**SHOULD**

- Production images SHOULD also pin the base image digest.
- Builds SHOULD be multi-stage: a build stage with compilers and dev dependencies, and a final stage with only the runtime, production dependencies and build output.
- The final stage SHOULD use a slim or distroless variant of the official runtime image.
- A container SHOULD run one concern (the web process, or the worker, or the scheduler), each as its own container from the same image with a different command.
- Instructions SHOULD be ordered from least to most frequently changing (base, system packages, dependency manifests and install, then source) so the dependency layer is cached.
- Logs SHOULD go to stdout and stderr, not files inside the container ([logging](../07-quality-and-maintainability/logging.md)).
- The image SHOULD define a health check, or the platform SHOULD be configured with probes, using the endpoints from [observability](./observability.md).
- Images SHOULD be scanned for known vulnerabilities in the pipeline ([dependency-security](../08-security/dependency-security.md)) and rebuilt regularly to pick up base-image patches.
- Images SHOULD be tagged with the commit SHA or release version, and deployed by digest.
- The root filesystem SHOULD be read-only at runtime where the platform allows, with explicit writable temp mounts.

**SHOULD NOT**

- The final image SHOULD NOT contain compilers, package-manager caches, test files, documentation or dev dependencies.
- A container SHOULD NOT run a process supervisor to host several services, unless the exception in section 9 applies.

**MAY**

- Local development MAY use a different, heavier image or compose setup (with hot reload and debuggers), as long as CI builds and tests the production image.

## 4. Responsibilities

| Belongs here | Does not belong here (and where it goes instead) |
| --- | --- |
| Content and structure of the image | Rollout strategy, draining → [deployment](./deployment.md) |
| User, process model, signals | What the health endpoints check → [observability](./observability.md) |
| Build context hygiene | Building, scanning, pushing in the pipeline → [ci-cd](./ci-cd.md) |
| No secrets or state in the image | Where secrets live → [secrets-management](../08-security/secrets-management.md) |

## 5. Implementation Guidelines

**Structure of a production container definition**

1. Build stage from a pinned full image: copy manifests and lockfile, install all dependencies from the lockfile, copy source, build.
2. Final stage from a pinned slim image: set the working directory, copy production dependencies and build output with ownership of the non-root user, switch to that user, declare the port, set the start command in exec form.
3. Nothing else.

**`.dockerignore` starting point**

```text
.git
.env
.env.*
!.env.example
node_modules
vendor
dist
build
coverage
**/*.log
.idea
.vscode
Dockerfile*
docker-compose*.yml
```

Adapt the dependency and output folder names to the ecosystem.

**Health checks.** Point the container or platform probe at the readiness endpoint for traffic decisions and the liveness endpoint for restarts. If the slim image has no `curl`, use a small check built into the application (`node healthcheck.js`, a `--health` flag) rather than installing extra packages.

**Signals.** `CMD ["node", "dist/main.js"]` (exec form) makes the application PID 1. If the runtime does not handle PID 1 duties well, or the start needs a wrapper script, run under a minimal init (`--init`, `tini`) and `exec` the application from the script. Running through a package-manager script (`npm start`) often swallows signals; call the runtime directly.

**Run-time configuration.** Everything environment-specific arrives as environment variables or mounted files at start. The image holds only defaults that are safe everywhere.

**Architecture.** Build for the architecture production runs on. An image built and tested only on an arm64 laptop can fail on amd64 servers; let the pipeline build the release image.

**Local development.** A compose file with the application's backing services (database, cache, mail catcher) at the same major versions as production gives parity cheaply.

## 6. Decision Criteria

```text
Does the deployment target run containers (orchestrator, container platform)?
├─ yes → containerise, following this file.
└─ no  → Does the target build and run the app itself (a PaaS buildpack,
         serverless functions, a static host, a managed app service)?
         ├─ yes → do not add a container. Use the platform's mechanism. Stop.
         └─ no (plain servers) → containerise if the team wants reproducible
                  deploys and parity; otherwise a versioned package plus
                  a documented runtime is acceptable.

Is a container definition only wanted for local backing services?
└─ a compose file for the database and cache is enough; the app can run natively.
```

Do not add Kubernetes manifests, Helm charts or a service mesh because a Dockerfile exists. The orchestration choice is a separate, recorded decision.

## 7. Recommended Examples

```dockerfile
# Correct
# --- build stage: has dev dependencies and the compiler ---
FROM node:24.11-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev

# --- final stage: runtime, production dependencies, build output ---
FROM node:24.11-bookworm-slim
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD ["node", "dist/healthcheck.js"]
CMD ["node", "dist/main.js"]
```

Pinned base, lockfile install, cached dependency layer, no compiler or dev dependencies in the final stage, non-root user, exec-form command so `SIGTERM` reaches the application. Node is only the illustration; the shape is the same for every runtime. Check the current supported runtime version before pinning.

```dockerfile
# Correct: a build-time credential that never lands in a layer.
RUN --mount=type=secret,id=npm_token \
    NPM_TOKEN="$(cat /run/secrets/npm_token)" npm ci
```

## 8. Anti-Patterns

```dockerfile
# Incorrect
FROM node:latest
WORKDIR /app
COPY . .
ARG NPM_TOKEN
ENV DATABASE_URL=postgres://shop:s3cret@prod-db/shop
RUN npm install
CMD npm start
```

Everything is wrong here: unpinned base (CNTR-01); `COPY . .` with no `.dockerignore` brings in `.env` and `.git` (CNTR-04); a token in `ARG` and a password in `ENV` are stored in the image (CNTR-06); `npm install` ignores the lockfile (CNTR-05); it runs as root (CNTR-02); shell-form `CMD` through `npm` means the application never sees `SIGTERM` (CNTR-03); and the image ships dev dependencies and source.

Other anti-patterns:

- **`git pull && npm install && npm start` as the entrypoint**: the image is a launcher, not an artifact (CNTR-07).
- **Uploads written to `/app/uploads` inside the container**, gone at the next deploy (CNTR-08).
- **Web server, worker, cron and database in one container** under a supervisor: they cannot be scaled, restarted or observed separately.
- **Deleting a secret in a later layer**: `COPY id_rsa … RUN rm id_rsa` still leaves it in the earlier layer.
- **Installing debugging tools "just in case"** in the production image.
- **Running migrations in the container start command of every replica**: see DEPLOY-03 in [deployment](./deployment.md).

## 9. Exceptions

- A runtime that needs a tightly coupled helper in the same container (for example a PHP process manager behind a small web server, where the platform has no sidecar concept) may run both under a minimal supervisor that forwards signals. Record it with the reason in `.ai/project/profile.md`.
- Images used only in CI or for development tooling are not bound by the size and stage guidance, but CNTR-06 always applies.
- A base image the organisation maintains and rebuilds itself may be referenced by a moving internal tag if the organisation's process pins and scans it.

## 10. Verification Checklist

- [ ] Every `FROM` has a specific version tag; no `latest`.
- [ ] The final stage switches to a non-root user before the start command.
- [ ] The start command is in exec form and runs the application directly (or under a minimal init).
- [ ] `.dockerignore` exists and excludes `.git`, `.env*`, dependency folders and build output.
- [ ] Dependencies are installed from the lockfile in strict mode.
- [ ] No secret appears in `ARG`, `ENV`, `COPY` or any layer; check with the image history.
- [ ] The final image has no compiler, dev dependencies or test files.
- [ ] The container stops within a few seconds of `docker stop` (not at the kill timeout).
- [ ] A health check or platform probe is configured.
- [ ] The image builds from a clean checkout and the application starts from it.
