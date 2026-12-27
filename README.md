# notify

One notification service for every app on the Quarantine platform: the
bell and its unread count, live updates in the browser and the phone app,
phone push, and email, with read state shared across web and phone.

Apps decide *who* is told *what*; notify stores, delivers, retries and
tracks. Each organization runs its own copy next to its apps, as a catalog
app of [the platform](https://github.com/QuarantineAl/platform).

Being built (roadmap steps N-1 and N-2). Start here:

- [docs/ROADMAP.md](docs/ROADMAP.md): every step across all repositories,
  in order, with what is done.
- [docs/plans/2026-12-26-notify-service.md](docs/plans/2026-12-26-notify-service.md):
  how this repository is built.
- The design: QuarantineAl/platform
  `docs/superpowers/specs/2026-12-26-notify-design.md`.

## Development

Node 26 (`.nvmrc`) and npm workspaces:

| Folder | What |
|---|---|
| `service/` | The notify service: one image, `ROLE=api` or `ROLE=worker` |
| `packages/client/` | [`@quarantineal/notify-client`](packages/client/README.md): outbox, relay and typed events for an app's back end |
| `packages/react/` | [`@quarantineal/notify-react`](packages/react/README.md): headless hooks for the bell on web and Expo |

```sh
npm ci
npm test                                     # unit tests, every workspace
TEST_DATABASE_URL=postgres://postgres@localhost:5432/postgres npm run test:db   # on a real Postgres 17
npm run lint && npm run typecheck && npm run build
cp service/.env.example service/.env && npm run dev -w notify-service   # http://localhost:3000/v1/health
```

## Releasing

The image and both packages share one version. Bump `version` in `service/package.json`,
`packages/client/package.json` and `packages/react/package.json`, merge, then push a tag
`vX.Y.Z` on `main`. `.github/workflows/release.yml` pushes `ghcr.io/quarantineal/notify:X.Y.Z`
(and `:X.Y`) and publishes both packages to npmjs.org with provenance.

Packages are published with npm's trusted publishing, so no npm token is stored. Once, before the
first release, an owner of the npm organization `quarantineal`:

1. creates the organization on npmjs.org (free for public packages);
2. for the first version only, adds a repository secret `NPM_TOKEN`: a granular access token that
   may publish to `@quarantineal`;
3. after that release, on each package's settings page on npmjs.org, adds a trusted publisher:
   GitHub Actions, `QuarantineAl/notify`, workflow `release.yml`. Then deletes the `NPM_TOKEN`
   secret and the token.

Coding agents and people follow the engineering standards in `.ai/`
(start with `.ai/instructions.md`); this project's stack, commands and
decisions are in `.ai/project/profile.md`.
