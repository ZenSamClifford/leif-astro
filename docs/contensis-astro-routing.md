# Contensis-driven Astro routing

A reference pattern for routing an Astro site from a Contensis node tree. The whole site is served
by one catch-all route that maps a request path to a node, resolves the node's entry, and renders a
component chosen by content type. The reusable core is two framework-agnostic modules plus a thin
Astro shell; everything project-specific (the content-type registry and the components) is written
per repo.

This document is both the **runbook** for this repo and the **adoption guide** for the next Astro
project. It deliberately covers the parts a code copy alone does not: the platform prerequisites and
the verification gates.

## Architecture

```
env (ALIAS, PROJECT, ACCESS_TOKEN)
  └─ src/lib/contensis.ts      createDeliveryClient(config) + memoized singleton   ← Astro-free core
       └─ src/lib/routing.ts   enumerateAllNodes(client) · resolveNode(client,…)   ← Astro-free core
            ├─ src/lib/resolveComponent.ts   selectComponent(...)  (pure dispatch, R10)
            ├─ src/lib/contentTypeMap.ts     contentTypeId → component (PROJECT-SPECIFIC)
            └─ src/pages/[...slug].astro     getStaticPaths + dispatch              ← Astro seam
```

- **`contensis.ts`** — a pure `createDeliveryClient(config)` (derives `rootUrl` from the alias) and a
  memoized `getDeliveryClient`. Reads no environment; config is injected by the caller.
- **`routing.ts`** — `enumerateAllNodes(client)` returns every canonical node path for static
  generation; `resolveNode(client, path, opts)` returns a single path's node + entry and maps the
  Delivery 404 to a typed not-found. The client is injected, so this module imports nothing from
  `contensis.ts` or Astro.
- **`resolveComponent.ts` / `contentTypeMap.ts`** — the registry and its dispatch. The map is a
  concrete, exhaustive `Record<ContentTypeId, Component>`; the dispatch logic is pure and injected.
- **`[...slug].astro`** — the only Astro-specific file: it reads `import.meta.env`, injects config,
  wires `getStaticPaths`, and dispatches through the registry.

Both rendering modes obtain each page's entry through the same `resolveNode` call (static per
canonical path at build time; SSR per request), so a component never observes a mode difference.

## Environment contract

Configuration is read from environment variables. Copy `.env.example` to `.env` and fill in:

| Var | Example | Notes |
| --- | --- | --- |
| `ALIAS` | `leif` | Cloud alias; `rootUrl` is derived as `https://api-${ALIAS}.cloud.contensis.com`. |
| `PROJECT` | `test1` | Project API id. |
| `ACCESS_TOKEN` | *(secret)* | **Read-only** Delivery API token, scoped to the project. |
| `CONTENSIS_ROUTING_STRICT` | `true` | Unmapped-type behaviour (see below). Defaults to `true`. |

Token discipline (R12):

- `ACCESS_TOKEN` must be a **read-only, published-content-only** Delivery token — never a management
  credential, never with draft/preview access.
- Use **distinct tokens per environment**. Rotate on a fixed cadence and on any suspected exposure.
- Keep it **server/build-side only**: never `PUBLIC_`-prefixed, never read in a client-hydrated
  component, never passed as a prop into a `client:*` island (Astro serialises island props into the
  HTML payload). A build-output grep for the token value (`grep -rF "$ACCESS_TOKEN" dist/`) should
  return nothing — this repo's build passes that check.

The shell reads `import.meta.env` (not `process.env`): Astro/Vite populates `import.meta.env`
server-side in both `astro dev` and `astro build`, whereas Astro fills `process.env` from `.env`
only at build — a `process.env`-based core would break `astro dev` and the local-verification flow
below. `getStaticPaths` is hoisted by the Astro compiler into a scope that keeps only module
imports, so the config read and any options must be **inlined inside `getStaticPaths`**, not lifted
to frontmatter consts/helpers (those are dropped and surface as `X is not defined` at build).

## Unmapped content types (`CONTENSIS_ROUTING_STRICT`)

A content type with no registry entry never renders blank (R10):

- **`true` (local + CI, default):** the build fails, naming the missing content type.
- **`false` (publish-triggered production rebuild):** unmapped pages render a documented placeholder
  and emit a warning; mapped content still updates, so one new content type cannot freeze editorial
  publishing. **This arm is only reached once the publish-rebuild pipeline explicitly sets the flag
  off** — until that wiring exists the static deliverable runs strict-only.

## Commands

| Command | Action |
| --- | --- |
| `bun install` | Install dependencies |
| `bun dev` | Dev server at `localhost:4321` |
| `bun build` | Static build to `./dist/` (resolves every canonical node against Contensis) |
| `bun preview` | Preview the production build |
| `bun astro check` | Type-check (`.astro` + shipping `.ts`) |
| `bun test src/` | Unit tests for the framework-agnostic core (`bun:test`) |

## Local end-to-end verification (R14)

To exercise node routing against the production Request Handler locally:

1. `bun dev` (dev server on `localhost:4321`).
2. `contensis dev requests <block-id> <local-uri>` — emulates the production Request Handler and
   proxies to the local dev server, so you can request a real node path end to end.

This requires a Contensis **renderer pointing at the block** (a platform prerequisite, below).

## Platform prerequisites (not covered by copying the code)

The lib copy routes requests *inside* the app. For the block to receive any request at all:

1. **Renderer + block.** A Contensis renderer must point at this block (a container image pushed via
   `contensis push block <block-id> <image-uri>`). Designing the renderer is out of scope for this
   reference.
2. **Static serving.** A static deployment relies on a **Site View node existing for each generated
   path**. The built `dist/` is served as static content; there is no per-request API call.
3. **Manifest.** `manifest.json` is minimal. The shipped file sets `enableFullUriRouting: false`
   (static). For SSR/hybrid (see below) set `enableFullUriRouting: true`. The platform *discovers*
   `staticPaths`/`endpoints` from the running block — they are not hand-authored.

> **Manifest schema is platform-gated.** The exact static-block manifest fields could not be
> validated in this reference's environment (no authed `contensis push`, no schema validator in the
> CLI; every available real-world manifest is an SSR block). Confirm the static manifest against the
> Contensis Blocks documentation / a real `contensis push block` when wiring the renderer.

## Security headers / CSP (R20) — deferred

Contrary to an early assumption, security response headers and the Content-Security-Policy are **not
set in `manifest.json`** (no real block manifest carries them). They are configured at the
platform/renderer level for static, or via the `@astrojs/node` adapter for SSR. Header/CSP work —
including a CSP that enumerates the Contensis image/media host and handles Astro's inline hydration
scripts via hashes/nonces — is tracked in `todo.md`, alongside the rich-text/HTML-field handling it
protects.

## Adopting this pattern in another Astro repo (R16)

1. Copy the core: `src/lib/contensis.ts`, `src/lib/routing.ts`, `src/lib/resolveComponent.ts`, and
   the shell `src/pages/[...slug].astro` (plus `404.astro` and `src/layouts/BaseLayout.astro`).
2. Supply env vars (`ALIAS`, `PROJECT`, `ACCESS_TOKEN`).
3. Write a project-specific `src/lib/contentTypeMap.ts`: replace the `ContentTypeId` union and the
   `registry` record with your project's types and components. The exhaustive `Record` gives you a
   compile error for any unmapped type.
4. Write your components (props-in/render-out over the resolved `node`).
5. Tune `depth` / `entryFields` / `entryLinkDepth` in the shell for your content types if the leif
   defaults (`depth 1`, all fields, link depth 1) do not fit.

The canonical filter (`isCanonical === true` in `routing.ts`) is an inline constant — edit it if your
scheme differs. There is **no** generic registry factory or version-stamp contract; those belong to a
future shared package, not this reference (promotion trigger: the second/third adopter, or the first
routing bug found in a copy).

## Rendering-mode maturity

- **Static (this deliverable): verified end-to-end against leif.** `bun build` generates one page per
  canonical node (57 pages + 404), `/` and nested leaves resolve, non-canonical containers are
  excluded, and the access token does not appear in `dist/`.
- **SSR / hybrid: designed-in but unvalidated.** The routing core is mode-agnostic and SSR reuses it
  unchanged, but SSR is gated on verifying that the production Request Handler preserves the original
  request path (so `Astro.params.slug` populates). That verification (R6) cannot be performed until a
  renderer points at the block. See `todo.md`.

### R6 verification procedure (before enabling SSR)

Once a renderer points at the block, confirm path preservation before building SSR on top of the
resolver:

1. Run the block behind the Request Handler (`contensis dev requests <block-id> <local-uri>`).
2. Request a known nested node path (e.g. `/products/plant/aloe-vera`).
3. Inspect the proxied request reaching the app: the **original path must be preserved** (the handler
   must not strip/rewrite it or inject the resolved node/entry).
4. If preserved, `Astro.params.slug` populates and the SSR shell (`prerender = false`) can resolve per
   request. If not, the SSR approach must return to planning — the static deliverable is unaffected.

## Caveats to carry to the next project

- **Freshness model.** Rebuild time grows with tree size, and builds queue behind frequent publishes.
  The static + webhook-rebuild model suits small-to-moderate, modestly-published sites. Larger/busier
  sites should use SSR/hybrid or incremental rebuilds.
- **Single `getRoot` tree scale.** The path set comes from one `getRoot({ depth })` call. Verified
  safe for leif (59 nodes, depth 3). `enumerateAllNodes` asserts `childCount === children.length` at
  every node, so a tree that outgrows a single call fails the build loudly rather than silently
  dropping pages. A recursive `getChildren` fallback is the documented scale escape hatch.
- **Copy divergence.** This is a reference, not a package: a routing fix here does not propagate to
  copies until the pattern is promoted to a shared package.
