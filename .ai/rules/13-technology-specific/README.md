# Technology-specific rules

This section holds the rules for one language or framework at a time. The universal rules in sections 00 to 12 say what a controller, a service or a test is for. The files here say how that looks in NestJS, Laravel, Next.js or Angular, which framework features already do the job, and which version each piece of advice applies to.

Load only the files that match the stack you detected in the project. Do not read the Laravel file while working on a FastAPI service.

## How to detect the stack

Detect the stack from files in the repository, not from the task description. Check in this order:

1. Read `.ai/project/profile.md` if the project has one. It names the stack and any decisions that override these files.
2. Read the manifest files at the repository root and in each app or package folder (monorepos have several).
3. Read the framework version from the manifest or lock file. Many rules here depend on the major version.
4. Confirm with the folder layout and config files in the last column.

| Manifest | Dependency or marker | Technology | Also look for |
| --- | --- | --- | --- |
| `package.json` | `@nestjs/core` | Node.js + NestJS | `nest-cli.json`, `*.module.ts` |
| `package.json` | `express` (and no `@nestjs/core`) | Node.js + Express | `app.use(...)`, a `routes/` folder |
| `package.json` | a server entry point, no frontend framework | Node.js | `"type": "module"`, `engines.node` |
| `package.json` | `typescript`, or a `tsconfig.json` | TypeScript (backend or frontend, see the other rows) | `tsconfig.json` `strict` setting |
| `package.json` | `next` | Next.js (and React) | `next.config.*`, an `app/` or `pages/` folder |
| `package.json` | `expo` or `react-native` | Expo / React Native (and React) | `app.json` or `app.config.*`, `eas.json`, an `app/` folder with `_layout.tsx` |
| `package.json` | `react`, and none of `next`, `expo`, `react-native` | React | `vite.config.*`, `src/main.tsx` |
| `package.json` | `vue` version 3 | Vue | `*.vue` files, `vite.config.*` |
| `package.json` | `@angular/core` | Angular | `angular.json`, `src/main.ts` |
| `composer.json` | `laravel/framework` | PHP + Laravel | `artisan`, `app/Http/Controllers` |
| `composer.json` | no `laravel/framework` | PHP | `require.php` version |
| `*.csproj`, `*.sln`, `global.json` | `Microsoft.NET.Sdk.Web` or `Microsoft.AspNetCore.*` | .NET + C# + ASP.NET Core | `Program.cs`, `appsettings.json` |
| `*.csproj` | another SDK (worker, console, class library) | .NET + C# | `<TargetFramework>` |
| `pyproject.toml`, `requirements*.txt`, `uv.lock`, `poetry.lock` | `fastapi` | Python + FastAPI | `APIRouter`, `main.py` |
| `pyproject.toml`, `requirements*.txt` | no `fastapi` | Python | `requires-python` |
| `pom.xml`, `build.gradle`, `build.gradle.kts` | `spring-boot-starter-*` | Java + Spring Boot | `@SpringBootApplication`, `application.yml` |
| `pom.xml`, `build.gradle*` | no Spring Boot | Java | the Java release in the build file |

## Which files to load

| Detected | Load |
| --- | --- |
| Node.js service, JavaScript | `backend/nodejs/general.md` |
| Node.js service, TypeScript | `backend/nodejs/general.md`, `backend/nodejs/typescript.md` |
| Express | the Node.js files above, plus `backend/nodejs/express.md` |
| NestJS | the Node.js files above, plus `backend/nodejs/nestjs.md` |
| PHP | `backend/php/general.md` |
| Laravel | `backend/php/general.md`, `backend/php/laravel.md` |
| .NET | `backend/dotnet/general.md`, `backend/dotnet/csharp.md` |
| ASP.NET Core | the .NET files above, plus `backend/dotnet/aspnet-core.md` |
| Python | `backend/python/general.md` |
| FastAPI | `backend/python/general.md`, `backend/python/fastapi.md` |
| Java | `backend/java/general.md` |
| Spring Boot | `backend/java/general.md`, `backend/java/spring-boot.md` |
| Any browser or React Native code | `frontend/javascript-and-typescript/general.md` |
| React | the browser file above, plus `frontend/react/general.md`; open `components.md`, `hooks.md`, `state-management.md`, `performance.md` when the task touches that topic |
| Next.js | everything for React, plus `frontend/nextjs/general.md`; open `app-router.md`, `rendering.md`, `server-components.md`, `data-fetching.md` when the task touches that topic |
| Expo / React Native | the browser file above and `frontend/react/general.md`, plus `frontend/expo/general.md`, which says which React and browser rules change on native; open the React topic files as for React, and `builds-and-releases.md` when the task touches native config, builds, updates, releases or an API the app uses |
| Vue | the browser file above, plus `frontend/vue/general.md` |
| Angular | the browser file above, plus `frontend/angular/general.md` |

Rules for loading:

- **Only matching files.** A file for a technology the project does not use is noise, and its rules do not apply.
- **All matching files.** A full-stack repository usually matches several rows. A Next.js frontend with a NestJS API loads the React, Next.js, Node.js, TypeScript and NestJS files. A monorepo is detected per app folder: load the Angular file when working in `apps/admin` and the FastAPI file when working in `services/billing`.
- **The `general.md` of a technology first.** It carries the two sections every other file of that technology relies on: "How this differs from the universal rules" and "What the framework already gives you".
- **Topic files on demand.** For React, Next.js and Expo, read `general.md` always and the topic files when the change touches their subject.
- **Check the installed version before applying a version-dependent rule.** The files state the version each point applies to. If the project is on an older major, follow the convention for that major and do not upgrade the project as a side effect of another task.

## How these rules relate to the universal rules

- Universal rules apply to every project. Technology rules **extend** them: they show the framework's idiom for the same idea, or name the built-in feature that replaces an abstraction.
- A technology rule may **narrow or adapt** a universal rule. When it does, it says so in its "How this differs from the universal rules" section or in the rule itself, and names the universal rule ID it adapts (for example `REPO-01`, `DI-01`, `ENT-06`). It never contradicts one silently. A technology rule that ends with "Applies universal `X-00`" is the framework form of that rule, not a second rule: fixing one fixes both.
- When a technology rule and a universal rule still seem to conflict, follow the priority order in [`.ai/instructions.md`](../../instructions.md): security, correctness and data integrity first, then documented project decisions, then universal rules, then technology rules, then local conventions. State the conflict in your summary instead of picking one quietly.
- Framework naming (React components and hooks, Vue components, Angular classes and files, Laravel classes) is owned by the technology file. Everything else about naming is in [naming-conventions](../02-code-organization/naming-conventions.md).
- The "should I add a service, repository, interface, store …" decisions are owned by [architectural-decisions](../01-architecture/architectural-decisions.md). Technology files only say what the framework already provides, so the answer is more often "no".

## A stack with no file here

When the project uses a language or framework that has no file in this section (Go, Ruby on Rails, Django, Svelte, Kotlin, Rust and so on):

1. Apply the universal rules in sections 00 to 12 in full. They are written without framework assumptions.
2. Follow the conventions of the framework's official documentation for the installed version, and the conventions already present in the project, as long as they do not break a universal MUST.
3. Use the nearest file here only for ideas, never as rules. The Laravel file is not a Rails rule set.
4. Tell the user in your summary that no technology-specific rules exist for this stack. If the project will keep using it, suggest recording the main conventions in `.ai/project/profile.md` (template: [project-profile](../../templates/project-profile.md)).

The same applies to a library inside a covered stack that these files do not mention (an ORM, a state library, a test runner): follow its official documentation and the universal rule that owns the topic.

## Files in this section

### Backend

| File | What it covers |
| --- | --- |
| [backend/nodejs/general.md](./backend/nodejs/general.md) | Node.js services: module system, async/await, error handling, dependency management, project layout, testing. |
| [backend/nodejs/typescript.md](./backend/nodejs/typescript.md) | TypeScript on the server: compiler strictness, types at boundaries, runtime validation, build and run setup. |
| [backend/nodejs/express.md](./backend/nodejs/express.md) | Express: routers, middleware order, error middleware, request validation, keeping handlers thin. |
| [backend/nodejs/nestjs.md](./backend/nodejs/nestjs.md) | NestJS: modules, providers and dependency injection, controllers, guards, interceptors, filters, pipes, database integration, testing. |
| [backend/php/general.md](./backend/php/general.md) | Modern PHP: strict types, PSR standards, Composer, static analysis, project layout. |
| [backend/php/laravel.md](./backend/php/laravel.md) | Laravel: controllers, Form Requests, services and actions, Eloquent, policies, middleware, jobs, events, service providers, migrations, testing. |
| [backend/dotnet/general.md](./backend/dotnet/general.md) | .NET solutions: project layout, dependency injection, options pattern, logging, background services, testing. |
| [backend/dotnet/csharp.md](./backend/dotnet/csharp.md) | Modern C#: nullable reference types, records, async, pattern matching, naming. |
| [backend/dotnet/aspnet-core.md](./backend/dotnet/aspnet-core.md) | ASP.NET Core: middleware pipeline, controllers and Minimal APIs, EF Core and `DbContext` lifetime, DTOs, validation, error handling. |
| [backend/python/general.md](./backend/python/general.md) | Python: PEP 8, type hints, packaging, project layout, logging, pytest. |
| [backend/python/fastapi.md](./backend/python/fastapi.md) | FastAPI: routers, dependencies, Pydantic schemas, SQLAlchemy, async versus sync, exception handlers, testing. |
| [backend/java/general.md](./backend/java/general.md) | Java: language conventions, package organisation, records, exceptions, build setup, testing. |
| [backend/java/spring-boot.md](./backend/java/spring-boot.md) | Spring Boot: controllers, services, repositories, JPA/Hibernate, transactions, validation, exception handling, testing. |

### Frontend

| File | What it covers |
| --- | --- |
| [frontend/javascript-and-typescript/general.md](./frontend/javascript-and-typescript/general.md) | Browser JavaScript and TypeScript: type safety, modules, API communication, async work, state principles, dependencies. |
| [frontend/react/general.md](./frontend/react/general.md) | React: architecture, folder structure, API integration, forms, error boundaries, accessibility, testing, naming. |
| [frontend/react/components.md](./frontend/react/components.md) | React components: function components, props, composition, when to split. |
| [frontend/react/hooks.md](./frontend/react/hooks.md) | React hooks: rules of hooks, effects, custom hooks and their naming. |
| [frontend/react/state-management.md](./frontend/react/state-management.md) | React state: local state, context, server state and caching, when a store is justified. |
| [frontend/react/performance.md](./frontend/react/performance.md) | React performance: measuring first, memoisation, the React Compiler, lists, code splitting. |
| [frontend/nextjs/general.md](./frontend/nextjs/general.md) | Next.js: version checks, project structure, environment variables, proxy/middleware, authentication, Route Handlers versus Server Actions, testing. |
| [frontend/nextjs/app-router.md](./frontend/nextjs/app-router.md) | App Router: file conventions, layouts, route groups, loading/error/not-found files, parallel and intercepting routes, async request APIs, metadata, Route Handler files. |
| [frontend/nextjs/rendering.md](./frontend/nextjs/rendering.md) | Rendering and caching: static, dynamic, streaming, Partial Prerendering, Cache Components and `use cache`, the previous caching model, revalidation. |
| [frontend/nextjs/server-components.md](./frontend/nextjs/server-components.md) | Server and Client Components: the boundary, `'use client'`, serialisable props, `server-only`, composition, Server Functions and Server Actions. |
| [frontend/nextjs/data-fetching.md](./frontend/nextjs/data-fetching.md) | Data fetching: the data access layer, DTOs, authorisation at the data layer, parallel versus sequential, request memoisation, mutations, client-side fetching. |
| [frontend/expo/general.md](./frontend/expo/general.md) | Expo and React Native: structure, Expo Router, session storage, sign-in, links, permissions, push, lists, native accessibility, testing. |
| [frontend/expo/builds-and-releases.md](./frontend/expo/builds-and-releases.md) | Expo delivery: generated native projects, build profiles, runtime versions, updates, credentials, supporting old app versions. |
| [frontend/vue/general.md](./frontend/vue/general.md) | Vue 3: Composition API with `<script setup>`, components, composables, reactivity pitfalls, Pinia, Vue Router, API integration, TypeScript, testing, naming. |
| [frontend/angular/general.md](./frontend/angular/general.md) | Angular: standalone components, control flow, dependency injection, signals and RxJS, change detection, routing, forms, HTTP client, state, `@defer`, testing, naming. |
