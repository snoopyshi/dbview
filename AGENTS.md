# AGENTS.md

Guidance for coding agents working on **DBView**, a Tauri desktop database client for MySQL / MariaDB (and later PostgreSQL).

## Project overview

DBView is a personal desktop app: connect to databases, browse schemas, run SQL, and inspect results.

**v1**, **v1.1**, **v1.2**, **v1.3**, and **v1.4** are complete (`docs/v1/features.md`, `docs/v1.1/features.md`, `docs/v1.2/features.md`, `docs/v1.3/features.md`, `docs/v1.4/features.md`). New work should follow the current milestone docs; do not invent features outside them without asking.

**Stack:** TypeScript + React (Vite) frontend, Rust backend via Tauri 2, package manager `pnpm`.

## Setup

```bash
pnpm install
pnpm tauri dev
```

Frontend only: `pnpm dev`. Production build: `pnpm tauri build`.

## Build & test

- Typecheck / frontend build: `pnpm build` (`tsc && vite build`)
- Full app: `pnpm tauri build`
- Prefer verifying changes with the relevant check above before claiming done

## Code style

- Match existing TypeScript/React and Rust patterns in the repo
- Prefer small, focused modules; avoid drive-by refactors
- Do not invent APIs or features outside the agreed product docs / milestone without asking

## Safe vs ask first

**Do without asking:** read code/docs, run install/dev/build/tests, make scoped edits that implement the current task.

**Ask first:** dependency or Tauri/Rust major upgrades, deleting data or credentials, changing product scope beyond the current docs, force-push / destructive git, commits unless the user requested them.

## Domain notes

- Prefer documented product behavior in `docs/` over inventing UX
- Secrets stay in the app data directory (`passwords.json`), not in `connections.json` and not in the UI
- MCP token stays in `mcp-token`; it may appear in the local MCP dialog for copying, but never in connection records or agent SQL responses
- When docs and code disagree, call it out and align with the user

## Pull requests

Only create commits or PRs when the user asks. Follow the user’s git/PR rules when they do.
