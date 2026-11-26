# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Overview

Turborepo monorepo (scaffolded with `create-turbo`) using **Yarn 1 workspaces** (`apps/*`, `packages/*`), Node >= 24, TypeScript 7, Next.js 16 (App Router), React 19, ESLint 10 (flat config).

Before changing `turbo.json` or turbo CLI usage, follow `AGENTS.md`: read the docs bundled in the installed `turbo` package (`node_modules/turbo/docs/`), since behavior may differ from training data.

## Commands

Run from the repo root (all go through turbo):

```sh
yarn dev            # all apps: web on :3000, docs on :3001
yarn build
yarn lint           # eslint --max-warnings 0 (warnings fail)
yarn check-types    # apps run `next typegen && tsc --noEmit`
yarn format         # prettier on ts/tsx/md
```

Scope to one workspace with a filter, e.g. `yarn turbo dev --filter=web`, `yarn turbo lint --filter=@repo/ui`, or run a script directly with `yarn workspace web <script>`.

There is no test runner configured.

## Architecture

- `apps/web`, `apps/docs` — two independent Next.js App Router apps (`app/` directory), both consuming `@repo/ui`.
- `packages/ui` (`@repo/ui`) — shared React components. It has **no build step**: `package.json` `exports` maps `@repo/ui/*` straight to `src/*.tsx`, so apps import source directly (`import { Button } from "@repo/ui/button"`) and Next compiles it. Adding a file `src/foo.tsx` makes `@repo/ui/foo` importable. Its `generate:component` script expects `turbo gen` templates under `turbo/generators/`, which don't exist yet.
- `packages/eslint-config` (`@repo/eslint-config`) — flat configs exported as `./base`, `./next-js`, `./react-internal`. Includes `eslint-plugin-turbo` (flags env vars not declared in `turbo.json`) and `eslint-plugin-only-warn` (rules emit warnings, which `--max-warnings 0` turns into failures).
- `packages/typescript-config` (`@repo/typescript-config`) — shared `base.json`, `nextjs.json`, `react-library.json` that each workspace's `tsconfig.json` extends.

Turbo task graph (`turbo.json`): `build`, `lint`, and `check-types` depend on the same task in dependencies first (`^task`); `build` caches `.next/**` and treats `.env*` as inputs; `dev` is persistent and uncached.
