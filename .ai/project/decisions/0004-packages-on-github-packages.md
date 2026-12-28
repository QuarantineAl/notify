# 0004. Publish the client packages on GitHub Packages

- **Status:** Accepted
- **Date:** 2026-12-28
- **Deciders:** project owner (2026-12-28)
- **Supersedes:** [0003](0003-packages-on-npmjs.md)

## Context

ADR 0003 put `@quarantineal/notify-client` and `@quarantineal/notify-react` on npmjs.org, so any organization could install them without a token. That needed an npm organization `quarantineal`, which was never created, so v0.1.0 published the image but not the packages. The owner chose to keep everything on GitHub, next to the image and QuarantineAl/toolkit.

## Problem

Where do the two packages get published, now that the owner wants them on GitHub?

## Decision

We will publish both packages to GitHub Packages' npm registry (`npm.pkg.github.com`) under the `@quarantineal` scope, from the release workflow on a version tag, with the workflow's own `GITHUB_TOKEN`. They are linked to this public repository. The image stays on `ghcr.io/quarantineal/notify`, public.

## Alternatives considered

- **npmjs.org (ADR 0003)** — no token to install, but needs an npm organization and a second place to look after.
- **Bundling the clients into each app** — copies drift; the point of the packages is one contract.

## Advantages

- No setup and no stored secret: the release publishes as soon as it runs.
- One place for the image and the packages, with GitHub's access controls.

## Disadvantages

- Installing needs a token with `read:packages`, even for a public package. Each consumer adds an `.npmrc` line for the scope (`@quarantineal:registry=https://npm.pkg.github.com`) and a token: `GITHUB_TOKEN` (`packages: read`) in its CI, a build secret in its image build, a personal token on a laptop.
- No npm provenance: npm signs provenance for npmjs.org only.

## Consequences

- The release workflow requests `packages: write` for both the image and the packages; nothing else.
- Consumers in another organization (Wishora, in QualitechAl) check in W-B1 that their CI token can read the packages; if not, they use a read-only token stored as a secret.
- Revisit if consumers outside GitHub need the packages, or the token for installing becomes a burden.
