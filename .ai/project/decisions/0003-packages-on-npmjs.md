# 0003. Publish the client packages on npmjs.org, the image on ghcr.io

- **Status:** Superseded by [0004](0004-packages-on-github-packages.md) (2026-12-28)
- **Date:** 2026-12-27
- **Deciders:** project owner (2026-12-27)

## Context

The design's decision 1 (2026-12-26) says notify's image and its two packages are public, "so another organization's builds and servers need no token to use them". The plan named GitHub Packages for the packages, as QuarantineAl/toolkit uses. But GitHub Packages' npm registry needs an access token to install any package, public ones included. `ghcr.io` serves public images without a token.

## Problem

Where do `@quarantineal/notify-client` and `@quarantineal/notify-react` get published, so that any organization can install them without a token?

## Decision

We will publish both packages to npmjs.org under the `@quarantineal` scope, public, from the release workflow on a version tag, using npm's trusted publishing (GitHub's OIDC) so no npm token is stored. The image goes to `ghcr.io/quarantineal/notify`, public, from the same workflow.

## Alternatives considered

- **GitHub Packages (as planned)** — publishing needs no setup, but every consumer needs a token with `read:packages`, which breaks the owner's decision.
- **Bundling the clients into each app** — copies drift; the point of the packages is one contract.

## Advantages

- Any build installs the packages with plain `npm install`, no `.npmrc` token.
- No long-lived publishing secret in the repository.

## Disadvantages

- One owner step before the first publish: the npm organization `quarantineal`, and the trusted publisher set for each package.
- Two registries to look at (npmjs.org for packages, ghcr.io for the image).

## Consequences

- The release workflow requests `id-token: write` for npm and `packages: write` for ghcr.io; nothing else.
- QuarantineAl/toolkit stays on GitHub Packages; this decision is only for notify.
- Revisit if npm's trusted publishing or scope ownership changes, or the owner wants all QuarantineAl packages on one registry.
