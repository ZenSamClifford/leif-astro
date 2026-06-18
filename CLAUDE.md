# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Overview

`astro-leif` is an Astro 6 site scaffolded from the minimal starter template. It is currently a single static page (`src/pages/index.astro`) with default Astro configuration — no integrations, no UI framework, no content collections yet.

## Package manager

This project uses **bun** (see `bun.lock`), not npm. Run scripts with `bun run <script>` and the Astro CLI with `bun astro ...`. Requires Node >= 22.12.0.

## Commands

| Command | Action |
| --- | --- |
| `bun install` | Install dependencies |
| `bun dev` | Dev server with HMR at `localhost:4321` |
| `bun build` | Production build to `./dist/` |
| `bun preview` | Preview the production build locally |
| `bun astro check` | Type-check `.astro` files (Astro's diagnostic CLI) |
| `bun astro add <integration>` | Add an integration and wire up config |

There is no test runner or linter configured yet.

## Architecture

- **Routing is file-based.** Each `.astro` or `.md` file under `src/pages/` becomes a route from its filename (`src/pages/index.astro` → `/`).
- **Config** lives in `astro.config.mjs` (currently empty `defineConfig({})`). Integrations added via `bun astro add` register here.
- **TypeScript** extends `astro/tsconfigs/strict` — strict mode is on. `.astro/types.d.ts` provides generated types; do not edit `.astro/`.
- **Static assets** go in `public/` and are served from the site root.
- Components (Astro/React/Vue/etc.) conventionally live in `src/components/`, which does not exist yet.
