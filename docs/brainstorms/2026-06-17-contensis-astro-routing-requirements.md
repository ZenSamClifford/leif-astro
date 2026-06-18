---
date: 2026-06-17
topic: contensis-astro-routing
---

# Contensis → Astro Routing

## Summary

Route an Astro site from the Contensis node tree using a single catch-all route, with the Delivery client, node-resolution logic, and content-type→component mapping split into separable modules so the pattern lifts cleanly into other Astro repos. Static rendering by default on Contensis Blocks, with SSR and per-route hybrid available from the same routing core.

## Problem Frame

Astro is a newer technology in Professional Services, and unlike the react-crb stack there is no established pattern for putting Contensis content behind Astro routes. Each new Astro project would otherwise hand-roll its own URL handling, diverging in shape and quality. The goal is to solve routing once, cleanly, in `astro-leif` against a real (sample) Contensis project, and structure it so the next Astro project copies a known-good pattern rather than reinventing it.

The Sanity integration is often cited as the closest analog, but it only matches on *how you connect* (bring-your-own client). It breaks on routing itself: Sanity has no URL tree, so its routes are assembled from slug queries. Contensis ships a node tree where a path resolves directly to its entry — so Contensis routing is simpler, and copying Sanity's query-based routing wholesale would add machinery the platform makes unnecessary.

## Key Decisions

- **Node tree is the routing source of truth.** The Contensis Delivery `nodes` API maps URL paths to entries natively (`nodes.get('/about/returns')` returns the node and its entry; `nodes.getRoot({ depth })` returns the tree). One catch-all route reads this tree — no per-content-type route plumbing.
- **Two routing layers, kept separate.** Contensis Blocks runs a platform Request Handler (reverse proxy) that maps an incoming URL to a block via the node's `renderer` (renderers assign content types to a block + endpoint). The Request Handler resolves path→node for *dispatch* but does not inject the node or entry into the request it proxies — so the Astro block still performs its own `path → nodes API → entry → render`. This brainstorm owns that in-app layer; the renderer/`manifest.json` configuration is a deployment prerequisite, not application code.
- **Structured routing modules over an inline route or a content loader.** Three separable concerns — a client singleton, a framework-agnostic routing module, and a declarative content-type registry — wired by a thin `src/pages/[...slug].astro` shell. This keeps the reusable core (client + routing) cleanly extractable, which a single inlined route would not, and avoids the SSG-only / Astro-coupled lock-in of the Content Loader approach.
- **Static by default, dual-mode by design.** Static generation is the default for lowest carrying cost and maximum portability across hosts. The same framework-agnostic resolver feeds both modes; SSR and per-route hybrid reuse it unchanged, with only the route shell differing (per-route hybrid adds a more-specific `prerender = false` route file, since Astro resolves `prerender` per file — see R7).
- **Hosting on Contensis Blocks; freshness via publish webhook.** The static build is served as a Blocks deployment; a Contensis publish webhook triggers a rebuild/redeploy so editor changes go live without manual intervention. This model fits small-to-moderate trees with modest publish cadence: rebuild time grows with tree size and builds queue behind frequent publishes, so a site that is large or busy should switch to SSR/hybrid (R6) or incremental rebuilds. Adoption guidance (R16) carries this so the next project does not copy a freshness model unsuited to its scale.
- **Reuse as a lift-out reference implementation, not a package (yet).** The deliverable is a clean, documented pattern other Astro repos copy. A shared npm package and any non-Astro (JAMstack) port are deliberately deferred; the design only commits to leaving clean seams for them. The accepted cost: copies diverge over time and a routing fix in `astro-leif` does not propagate to them. The trigger to promote the copied core into a shared `@zengenti/contensis-astro` package is the second or third adopting repo, or the first routing bug found in a copy — whichever comes first.

```mermaid
flowchart TB
  Tree["Contensis node tree<br/>(Delivery nodes API)"]
  Core["routing module<br/>enumerate-all · resolve-one<br/>(framework-agnostic)"]
  Reg["content-type → component<br/>registry"]
  Tree --> Core
  Core -->|"build time"| SSG["getStaticPaths<br/>(one page per canonical node)"]
  Core -->|"per request"| SSR["[...slug].astro, prerender=false"]
  SSG --> Reg
  SSR --> Reg
  Reg --> Comp["rendered component"]
```

## Requirements

### Node-driven routing

- R1. A single catch-all route (`src/pages/[...slug].astro`) resolves every Contensis-backed URL by matching the request path to a node in the Contensis node tree; the node's `path` is the canonical URL.
- R2. Node resolution lives in a framework-agnostic module (`src/lib/routing.ts`) exposing two operations: enumerate-all (every canonical node path, for static generation) and resolve-one (the node and its entry for a single path).
- R3. Enumerate-all fetches the tree via a single `nodes.getRoot({ depth })` call; `depth` must exceed the deepest node level (the leif tree is three levels deep).
- R4. Only canonical nodes (`isCanonical: true`) generate routes, so an entry surfaced at more than one path produces one page rather than duplicates.

### Rendering modes

- R5. Static rendering is the default: all canonical node paths are generated at build time via `getStaticPaths`.
- R6. On-demand (SSR) rendering is supported from the same resolver — `[...slug].astro` with `prerender = false` resolves the path per request. An SSR deployment sets `enableFullUriRouting: true` in `manifest.json` so the Request Handler proxies every URL to the running block. SSR is gated on a prerequisite: verify that the proxied request preserves the original path so `Astro.params.slug` populates (the Request Handler's no-inject behavior is inferred, not confirmed — see Dependencies). Treat SSR as deliverable only after that verification.
- R7. Rendering mode is selectable per route (hybrid). Because Astro resolves `prerender` per file, the single `[...slug].astro` catch-all has one mode; mixing modes means adding a more-specific route file (e.g. a `prerender = false` route for a dynamic prefix) that imports the same routing core. The core is reused unchanged across modes; only the route shell differs.

### Content-type dispatch

- R8. The resolved entry's content type (`entry.sys.contentTypeId`) selects a component via a declarative content-type→component registry (`src/lib/contentTypeMap.ts`), not an inline switch. The leif project exercises eight types: `homepage`, `contentPage`, `landingPage`, `skeletonPage`, `blogListing`, `blogPost`, `plant`, `pot`.
- R9. Container and listing nodes are handled distinctly from leaf content pages. `skeletonPage` entries are metadata-only (`title`, `pageMetadata`, `entryThumbnail`, `entryDescription` — no body): they render that metadata and, when the node has children, a listing of those children (`/products` → its sub-sections). Listing nodes (`blogListing` at `/blog`) likewise render from their node children, which are available in the tree response. Zero-child app shells (`/basket`, `/checkout`) render the shell only; their interactive commerce behavior is out of scope for this routing pass.
- R10. A content type with no registry entry fails visibly — a build error in static mode, a handled error response in SSR — never a blank render.

### Not found

- R11. A path with no matching node returns 404. In static mode the page is not generated; in SSR mode the resolver maps the Delivery API's not-found (HTTP 404 with a structured error body) to Astro's 404, not a 500.

### Configuration

- R12. The Contensis connection is read from environment variables (`ALIAS`, `PROJECT`, `ACCESS_TOKEN`); the Delivery client `rootUrl` is derived as `https://api-${ALIAS}.cloud.contensis.com`. No credentials in source. `ACCESS_TOKEN` must be a read-only Delivery API access token scoped to the project — never a management API credential — with distinct tokens per environment (dev/staging/production) and a rotation policy.

### Blocks platform integration

- R13. The block ships a `manifest.json` declaring its routing surface (`staticPaths` / `endpoints`). A static deployment relies on a Site View node existing for each generated path; an SSR deployment sets `enableFullUriRouting: true`.
- R14. End-to-end node routing is verifiable locally with `contensis dev requests <block-id> <local-uri>`, which emulates the production Request Handler against the live project and proxies to the local dev server.

### Reuse and extraction

- R15. The client singleton (`src/lib/contensis.ts`) and routing module contain no Astro-specific imports, so they lift into another repo — or a future package — unchanged.
- R16. Adopting the pattern in another Astro repo means copying the lib modules and the catch-all shell, then supplying env vars and a project-specific content-type registry — with no rewrite of the routing logic.

### Security and reliability

- R17. An SSR deployment must define a caching or request-coalescing layer (e.g. `Cache-Control` headers, an in-process path-keyed cache, or an edge cache) so repeated requests for the same path do not fan out one-to-one to the Delivery API. An SSR deployment is not production-eligible without one. (Static mode is unaffected — it makes no per-request API calls.)
- R18. The publish-webhook receiver (F3) must authenticate inbound requests — a shared secret or HMAC signature verified server-side — before triggering a build. An unauthenticated rebuild endpoint must not be deployed, since it would let any caller trigger build-exhaustion.

## Key Flows

- F1. Static build (default)
  - **Trigger:** `astro build`.
  - **Steps:** `getStaticPaths` calls enumerate-all → routing module fetches the tree via `getRoot({ depth })` → returns one entry per canonical node → each page renders its entry through the content-type registry.
  - **Outcome:** One static page per canonical node, served as a Blocks deployment.
  - **Covered by:** R1, R2, R3, R4, R5, R8.

- F2. On-demand request (SSR / hybrid)
  - **Trigger:** A request to a route with `prerender = false`.
  - **Steps:** Shell reads `Astro.params.slug` → routing module resolve-one calls `nodes.get('/' + slug)` → on hit, render via the registry; on the API's 404, return Astro's 404.
  - **Outcome:** Live content reflecting the latest published state.
  - **Covered by:** R6, R7, R8, R11.

- F3. Editor publish → rebuild
  - **Trigger:** A content editor publishes in Contensis.
  - **Steps:** Contensis publish webhook → rebuild/redeploy the static Blocks deployment.
  - **Outcome:** Published changes appear on the static site after the build completes.
  - **Covered by:** R5.

## Acceptance Examples

- AE1. Nested leaf path renders its mapped component
  - **Covers R1, R8.** **Given** a request for `/products/plant/aloe-vera`, **when** the route resolves the node, **then** the `plant` entry renders through the `plant` component.
- AE2. Non-canonical alias does not duplicate a page
  - **Covers R4.** **Given** an entry reachable at a canonical path and a non-canonical alias, **when** static paths are enumerated, **then** only the canonical path is generated.
- AE3. Listing node renders its children
  - **Covers R9.** **Given** `/blog` (`blogListing`) with ten `blogPost` children, **when** the page renders, **then** it lists the child nodes rather than treating `/blog` as a leaf page.
- AE4. Unmapped content type fails loudly
  - **Covers R10.** **Given** a node whose `contentTypeId` has no registry entry, **when** the page is built, **then** the build fails with a clear message naming the missing type — it does not render blank.
- AE5. Unknown path is a 404
  - **Covers R11.** **Given** a request for `/does-not-exist`, **when** the resolver finds no node, **then** the site returns 404 (not a 500, and not a blank page).

## Scope Boundaries

### Deferred for later
- A shared npm package (e.g. `@zengenti/contensis-astro`) — seams are left clean, but no package is built in this pass.
- A multi-framework / non-Astro JAMstack core — considered only as a future extraction, not designed now.
- The Content Loader typed-collection approach — a possible future evolution for build-time Zod validation; SSG-only, so it would close the SSR escape hatch.
- Interactive commerce behavior for app-shell nodes (`/basket`, `/checkout`) — the routing pass renders their shell only; client-island interactivity is later work.
- Designing the Contensis renderer (content-type→block assignment, configured in Contensis admin) — a deployment prerequisite handled outside this routing brainstorm. The repo's `manifest.json` stays in scope (R13), since it declares the routing surface.
- Preview/draft content rendering, multi-language (`language`) routing, taxonomy-driven routing, navigation/menu building from `includeInMenu`, and search.

### Outside this product's identity
- Not a CRB-style bespoke SSR framework — this is plain Astro.
- Not a Contensis visual-editing / admin embed (the `@sanity/astro` Studio-embed equivalent).

## Dependencies / Assumptions

- The `contensis-delivery-api` npm package is added as a dependency (not yet installed).
- The sample-project connection is wired and verified working: `ALIAS=leif`, host `api-leif.cloud.contensis.com`, `accessToken` accepted, node tree and per-path resolution return 200, unknown paths return 404.
- A Contensis **renderer** is configured to route the relevant content types (or node subtree) to this block — a platform-config prerequisite for the block to receive any requests. Designing that renderer is outside this brainstorm.
- The Request Handler routes the request but does **not** inject the resolved node/entry into it, so the app must call the `nodes` API itself. This is inferred from the `contensis/cli` source, not confirmed by a definitive doc — verify by inspecting the proxied request (headers/body) once a renderer points at the block.
- Contensis webhooks can trigger a rebuild/redeploy on Blocks (assumed; webhook capability confirmed to exist, wiring not yet built).
- SSR mode uses Astro's Node adapter (`@astrojs/node`). Runtime is treated as Node; the Bun-vs-Node runtime question is set aside.
- A single `getRoot({ depth })` returns the full tree with no truncation — verified for the leif project (`depth=50` returned all 59 nodes across three levels, `childCount` matching returned children everywhere). The `getChildren` endpoint exists (HTTP 200) as a recursive fallback. Whether a single call truncates on a much larger tree is unverified (leif is small).

## Outstanding Questions

### Resolve before planning
- None — the open scope decisions were resolved during the brainstorm.

### Deferred to planning
- Fail-loud (R10) vs fail-safe under publish-triggered rebuild (F3): when an editor publishes an entry of an unmapped content type, R10's build error means the rebuild fails and *no* content updates reach the live site until a developer adds a registry entry. Decide the failure behavior — keep the prior deployment live and alert a developer (fail-safe), and/or degrade unmapped types to a placeholder render in static builds while still surfacing a developer warning — so one new content type cannot freeze all editorial publishing. (Raised by 2026-06-17 review.)
- Whether a single deep `getRoot` call still returns the whole tree on a much larger site, or whether the `getChildren` recursive-traversal fallback is needed (verified safe for leif; unverified at scale).
- `entryFields` / `entryLinkDepth` needed per content type to render each component.
- Caching strategy for SSR mode to protect the Delivery API.
- Exact webhook → rebuild wiring on Contensis Blocks.
- Treatment of `includeInMenu` for site navigation (separate concern from routing).

## Sources / Research

- Contensis JS Delivery API reference (`nodes` operations: `getRoot`, `get` by path, `getChildren`, canonical handling) — `~/zengenti/contensis-js-delivery-api.md`.
- Contensis REST API reference (delivery node endpoints, `accessToken`) — `~/zengenti/contensis-rest-api-reference.md`.
- Astro routing, on-demand rendering, and CMS guides: <https://docs.astro.build/en/guides/routing/>, <https://docs.astro.build/en/guides/on-demand-rendering/>, <https://docs.astro.build/en/guides/cms/>, <https://docs.astro.build/en/guides/cms/sanity/>.
- Live verification against the leif sample project (2026-06-17): tree shape and depth, eight content types, `isCanonical` field, per-path resolution, and 404 behavior.
- Contensis Request Handler / renderer / Blocks routing model, from `contensis/cli` source (`DevRequests-to-RequestHanderCliArgs.ts`, `RequestHandlerFactory.ts`, `ContensisDevService.ts`) and Contensis docs (renderers overview, block-version model, CI/CD deployment guide). `zengenti/contensis-svc-request-handler` is private/inaccessible.
