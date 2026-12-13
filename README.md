# Arcane RPG Toolkit

An experimental TypeScript rules engine for tabletop play. It models turn-independent
timing, resources, combat and noncombat tasks, and deterministic replay.

The bundled **Collapsing Ruin** is a standalone, original command-line example. It
uses synthetic characters, numbers and effects. This repository contains no
campaign saves, franchise source material or official tabletop rules.

## Run locally

Use Node.js 22 (see `.node-version`) and pnpm 10.12.4.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm typecheck
pnpm lint
pnpm test
pnpm play:ruin
```

The demo prints a local scene and accepts the listed choice numbers or IDs.
Type `quit` to stop.

## Scope

This is a local, headless prototype, not a finished game or multiplayer service.
The included checks validate test fixtures, not game balance or human playtesting.
Replay compatibility across editions is not promised. Do not import private
campaign data or expose this prototype as a public service.

Original source and the bundled example are available under Apache-2.0; see
[LICENSE](LICENSE) and [third-party notices](THIRD_PARTY_NOTICES.md).
