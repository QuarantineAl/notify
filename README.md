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

Node 26 (`.nvmrc`) and npm workspaces: `service/` is the notify service.

```sh
npm ci
npm test
npm run lint && npm run typecheck && npm run build
npm run dev -w notify-service   # http://localhost:3000/v1/health
```

Coding agents and people follow the engineering standards in `.ai/`
(start with `.ai/instructions.md`); this project's stack, commands and
decisions are in `.ai/project/profile.md`.
