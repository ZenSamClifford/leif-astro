---
title: "feat: Contensis-driven Astro routing core"
type: feat
date: 2026-06-18
deepened: 2026-06-18
origin: docs/brainstorms/2026-06-17-contensis-astro-routing-requirements.md
---

# feat: Contensis-driven Astro routing core

## Summary

Route the `astro-leif` site from the Contensis node tree through a single catch-all route, with the Delivery client, node-resolution logic, and content-type→component mapping split into separable, Astro-free modules so the pattern lifts cleanly into the next Astro project. Static generation is the live deliverable; an SSR/hybrid path is built into the same resolver and shipped as a verification-gated unit.

---

## Problem Frame

Astro is new in Professional Services and, unlike the react-crb stack, has no established pattern for putting Contensis content behind Astro routes. Without a known-good reference, each new Astro project hand-rolls its own URL handling and diverges in shape and quality. This plan solves routing once against the real `leif` sample project and structures the result so the next project copies a pattern rather than reinventing it.

Contensis ships a node tree where a path resolves directly to its entry (`nodes.get('/about/returns')`), so routing is simpler than the slug-query assembly used for sources without a URL tree (e.g. Sanity). The work owns the in-app layer (`path → nodes API → entry → render`); the Contensis renderer / `manifest.json` platform configuration is a deployment prerequisite, not application code.

All node-tree facts below were verified against the live `leif` project (`ALIAS=leif`, `PROJECT=test1`) on 2026-06-18 using `contensis-delivery-api@1.6.2` under Node.

---

## High-Level Technical Design

The reusable core is **two Astro-free modules** — the client singleton and the routing module. The content-type registry (a concrete `Record<ContentTypeId, Component>`) and the components it maps to are project-specific by design (R16): every adopting repo writes its own. The Astro-specific seams (reading env via `import.meta.env`, wiring `getStaticPaths`) live in the thin route shell. Both rendering modes obtain each page's entry through the same `resolveNode` call — static per canonical path at build time, SSR per request — so a component never observes a mode difference.

```mermaid
flowchart TB
  Env["env (ALIAS, PROJECT, ACCESS_TOKEN)"]
  Client["src/lib/contensis.ts<br/>createDeliveryClient(config) + singleton<br/>(Astro-free core)"]
  Routing["src/lib/routing.ts<br/>enumerateAllNodes(opts) · resolveNode(path, opts)<br/>path↔slug · 404 mapping · shared field/depth contract<br/>(Astro-free core)"]
  Reg["src/lib/contentTypeMap.ts<br/>contentTypeId → component (project-specific)<br/>resolveComponent(id, {strict})<br/>strict throw (dev/CI) | lenient placeholder (prod rebuild) | SSR catch→Response"]
  Env --> Client
  Client --> Routing
  Routing -->|build time| SSG["[...slug].astro<br/>getStaticPaths → one page per canonical node"]
  Routing -->|per request, gated| SSR["SSR shell, prerender=false<br/>+ @astrojs/node + per-request cache"]
  SSG --> Reg
  SSR --> Reg
  Reg -->|mapped| Comp["src/components/&lt;type&gt;.astro"]
  Reg -->|unmapped| Fail{"strict?"}
  Fail -->|"dev/CI: yes"| Err["build error<br/>names missing type"]
  Fail -->|"prod rebuild: no"| Ph["placeholder render<br/>+ developer warning"]
```

**Resolution shape (directional, not implementation spec):**

- `enumerateAllNodes(opts)` — one `nodes.getRoot({ depth })` call to get the canonical path set (flatten the tree, keep `isCanonical === true`, map each node `path` → a `slug` param; root `/` → `undefined`). `depth` is a parameter with a leif default.
- `resolveNode(path, opts)` — `nodes.get({ path, entryFields, entryLinkDepth, depth })`; leaf needs `depth 0`, listing/container needs `depth ≥ 1` to populate `node.children`; a thrown `status: 404` maps to not-found.
- **Shared node/entry contract — via resolve-one, not getRoot.** `getRoot` takes one tree-wide `entryFields`/`entryLinkDepth`, so it cannot realize per-content-type field contracts in a single call. Both modes therefore resolve each page's entry through `resolveNode` with that content type's field+link-depth contract: SSR per request, static per canonical path at build time (build-time fan-out, acceptable at leif scale — see the open question for the scale alternative). This is what makes a component never observe a mode difference; the contract lives in `resolveNode`, not in the enumeration call.
- Dispatch — `entry.sys.contentTypeId` indexes the project-specific registry; container/listing types render their `node.children`.

---

## Requirements

Carried from the origin brainstorm (R1–R18). **R10 is rewritten** to reflect the planning decision on unmapped-type failure behavior; all other R-IDs are preserved verbatim in intent.

### Node-driven routing

- R1. A single catch-all route (`src/pages/[...slug].astro`) resolves every Contensis-backed URL by matching the request path to a node in the node tree; the node's `path` is the canonical URL.
- R2. Node resolution lives in a framework-agnostic module (`src/lib/routing.ts`) exposing enumerate-all (every canonical node path, for static generation) and resolve-one (the node and its entry for a single path).
- R3. Enumerate-all fetches the tree via a single `nodes.getRoot({ depth })` call; `depth` must exceed the deepest node level (the leif tree is three levels deep — verified all 59 nodes returned at `depth: 10`, `childCount === children.length` throughout). Enumerate-all asserts `childCount === children.length` at every node while flattening and fails the build on a mismatch, so a tree that outgrows a single `getRoot` surfaces as a loud build error rather than silently missing pages.
- R4. Only canonical nodes (`isCanonical: true`) generate routes, so an entry surfaced at more than one path produces one page rather than duplicates.

### Rendering modes

- R5. Static rendering is the default: all canonical node paths are generated at build time via `getStaticPaths`.
- R6. On-demand (SSR) rendering is supported from the same resolver — `[...slug].astro` with `prerender = false` resolves the path per request, with `enableFullUriRouting: true` in `manifest.json`. SSR is gated on a prerequisite: verify the proxied request preserves the original path so `Astro.params.slug` populates. Treat SSR as deliverable only after that verification.
- R7. Rendering mode is selectable per route (hybrid). Because Astro resolves `prerender` per file, mixing modes means adding a more-specific route file that imports the same routing core; the core is reused unchanged, only the shell differs.

### Content-type dispatch

- R8. The resolved entry's content type (`entry.sys.contentTypeId`) selects a component via a declarative registry (`src/lib/contentTypeMap.ts`), not an inline switch. The leif project exercises eight types: `homepage`, `contentPage`, `landingPage`, `skeletonPage`, `blogListing`, `blogPost`, `plant`, `pot`.
- R9. Container and listing nodes are handled distinctly from leaf content pages. `skeletonPage` entries are metadata-only (`title`, `entryTitle`, `pageMetadata`, `entryThumbnail`, `entryDescription` — verified, no body): they render that metadata and, when the node has children, a listing of them. Listing nodes (`blogListing` at `/blog`) render from their node children, available in the tree response. Zero-child app shells (`/basket`, `/checkout`) render the shell only; interactive commerce behavior is out of scope.
- R10. A content type with no registry entry never renders blank. Behavior is selected by the `CONTENSIS_ROUTING_STRICT` env var, which **defaults to `true`** (an unset flag fails safe toward loud, never silent):
  - **Local and CI builds (strict, default):** fail loudly — a build error naming the missing content type.
  - **Publish-triggered production rebuild (lenient):** the unmapped page(s) render a documented placeholder and emit a developer warning; all mapped content still updates, so one new content type cannot freeze editorial publishing. This arm is reached only when the deferred publish-rebuild pipeline (F3) explicitly sets the flag off; until that wiring exists the static deliverable runs strict-only, so this guarantee is contingent on F3, not delivered by Phase A.
  - **SSR mode:** an unmapped type returns a handled error response, never a 500 or a blank render.

### Not found

- R11. A path with no matching node returns 404. In static mode the page is not generated; in SSR mode the resolver maps the Delivery API's thrown 404 (verified: `error.status === 404`, `error.statusText === 'Not Found'`, structured body at `error.data.message`) to Astro's 404, not a 500.

### Configuration

- R12. The Contensis connection is read from environment variables (`ALIAS`, `PROJECT`, `ACCESS_TOKEN`); the client `rootUrl` is derived as `https://api-${ALIAS}.cloud.contensis.com`. No credentials in source. `ACCESS_TOKEN` must be a read-only Delivery API token scoped to the project — never a management credential — with distinct tokens per environment and a defined rotation policy (a fixed cadence plus exposure-triggered rotation). The token must stay server/build-side: never `PUBLIC_`-prefixed, never read via `import.meta.env` in a client-hydrated component, and never passed as a prop into a `client:*` island (Astro serializes island props into the HTML payload). Since this is a copy-paste template (R16), these are explicit negative guardrails, not incidental properties.

### Blocks platform integration

- R13. The block ships a `manifest.json` declaring its routing surface. A static deployment relies on a Site View node existing for each generated path; an SSR deployment sets `enableFullUriRouting: true`.
- R14. End-to-end node routing is verifiable locally with `contensis dev requests <block-id> <local-uri>`, which emulates the production Request Handler and proxies to the local dev server.

### Reuse and extraction

- R15. The client singleton (`src/lib/contensis.ts`) and routing module contain no Astro-specific imports, so they lift into another repo — or a future package — unchanged. The Astro-specific seam (reading env via `import.meta.env`, wiring `getStaticPaths`) lives in the route shell, which injects config into the framework-agnostic factory.
- R16. Adopting the pattern in another Astro repo means copying the two core modules and the catch-all shell, then supplying env vars, writing a project-specific content-type registry, and setting `depth`/`entryFields` for the project's types — with no rewrite of the routing logic. The canonical filter is an inline constant an adopter edits if its scheme differs. No generic registry factory or version-stamp contract is built; those belong to the deferred shared package, not the reference implementation. Adoption guidance must carry the platform prerequisites (renderer wiring, R6 verification), the freshness-model caveat, and the tree-scale caveat (see Risks and U6).

### Security and reliability

- R17. An SSR deployment must protect the Delivery API from request fan-out and is not production-eligible without it. The protection must cover both attack shapes: repeated same-path requests (request-coalescing / positive cache) and a flood of distinct attacker-chosen paths (the dominant cost/DoS vector). Required properties: positive and negative (404) caching, each with a TTL; a bounded cache (LRU / max-entries) so unbounded distinct paths cannot exhaust memory; path normalization (trailing slash, case, percent-encoding, `..` segments) before cache-key and resolve; and a check against the enumerated canonical node set before calling the Delivery API, so most junk-path floods resolve to a zero-API-call 404. Static mode is unaffected — it makes no per-request API calls.
- R18. The publish-webhook receiver (deferred to follow-up) must authenticate inbound requests server-side before triggering a build; an unauthenticated rebuild endpoint must not be deployed. Contensis webhooks authenticate with a **static shared secret sent in a request header** (`X-Webhook-Secret`) — Contensis offers no HMAC signing, request signing, timestamp, or nonce, so cryptographic body-signing and timestamp-based replay protection are not available at this layer. The receiver therefore: verifies the header against an env-stored, high-entropy secret using constant-time comparison, rejecting mismatches with 401 in auth-first middleware (before any other handling); requires HTTPS so the secret is not sniffed in transit; treats the secret as a rotatable credential (never in source). Because a static secret is inherently replayable and Contensis provides no freshness signal, the compensating control against build-exhaustion is debounce/coalescing of rebuilds, so replayed or rapid triggers cannot queue unbounded builds.

### Content rendering safety

- R19. Entry content is rendered safely against stored XSS from a malicious or compromised editor. Plain fields rely on Astro's auto-escaping. HTML/rich-text fields (the only fields rendered via `set:html`) must pass through an allowlist-first sanitizer running against a real DOM parser — DOMPurify + a Node DOM shim (`jsdom`/`linkedom`) or `sanitize-html` with an explicit config, never regex/string-replace, which mutation-XSS payloads bypass. The allowlist is default-deny: enumerate the elements and per-tag attributes Contensis rich-text emits; deny `style`, `on*`, and unknown attributes by default; allow `href`/`src` only after the URL scheme-check. URL-type fields (links, image `src`, redirect targets) are scheme-checked to reject `javascript:`/`data:` and open-redirects. Field-limiting (`entryFields`) is scoped to the fields a component renders, so internal/unintended fields are never serialized into HTML or island props. A first step is to confirm which of the eight types actually have an HTML field rendered via `set:html`; if none do, the sanitizer is unneeded and all fields are plain.
- R20. Both deployment modes set security response headers including a Content-Security-Policy as defense-in-depth for the rich-text surface. The CSP must enumerate required source origins (at minimum the Contensis image/media delivery host in `img-src`/`media-src`) and handle Astro's inline hydration scripts and scoped styles via build-time hashes (static) or per-request nonces (SSR) rather than silently falling back to `unsafe-inline`. The static deployment sets headers via `manifest.json` / platform config (R13), the SSR deployment via the `@astrojs/node` adapter (U7). A CSP-violation check on a rendered page is part of verification.

---

## Key Technical Decisions

- **Pure factory + memoized singleton for the client.** `src/lib/contensis.ts` exports `createDeliveryClient(config)` (pure, fully typed, no Astro imports — satisfies R15) and a memoized accessor that resolves config from the environment. Lift-out consumers call the factory with their own config; the singleton is the convenience wrapper for this repo.
- **Env read in the route shell via `import.meta.env`; core stays config-injected.** The framework-agnostic factory takes config as an argument and reads no env (keeps R15 intact). The Astro route shell resolves config from `import.meta.env` — which Astro/Vite populates in both `astro dev` and `astro build` — and passes it into `createDeliveryClient`. `process.env` is *not* used for build/dev resolution: Astro's env plugin only populates `process.env` from `.env` during `build`, not `serve`, so a `process.env`-based core would break `astro dev` and the R14 `contensis dev requests` local-verification flow (which proxies to the dev server). Raw `process.env` is reserved for the SSR Node runtime (U7), where the Blocks runtime provisions real env.
- **No `window` polyfill.** Verified empirically: `contensis-delivery-api@1.6.2` imports and `Client.create` run clean under Node. The `window is not defined` crash documented for the *management* SDK does not affect the delivery SDK. No polyfill is carried.
- **Single deep `getRoot` for the path set, with a truncation guard.** Verified to return the whole leif tree (59 nodes, depth 3) with no truncation at `depth: 10`. The real failure mode at scale is silent: a truncated tree yields fewer `getStaticPaths` and pages vanish from a green build. So `enumerateAllNodes` asserts `childCount === children.length` at every node while flattening and fails the build loudly on a mismatch. The recursive `getChildren` fallback is deferred with a concrete trigger (node-count/depth threshold) rather than "much larger trees" (R16).
- **Concrete registry type, not a generic factory.** The registry is a concrete `Record<ContentTypeId, Component>` over the eight-value leif content-type union — this gives full compile-time type-safety today with no abstraction. An adopting repo copies the type and replaces the union with its own (one edit). A generic `defineRegistry<T>()` factory is deliberately *not* built: it only pays off for the deferred shared package (the brainstorm's "reference, not a package yet"), and building it now is the package machinery the brainstorm said to defer.
- **Strict/lenient/SSR resolution behind a `strict` flag held at the shell.** `resolveComponent(contentTypeId, { strict })` lives in the registry module but the flag is decided at the shell call site (where deployment context is known), keeping the registry free of env reads. The flag is read from `CONTENSIS_ROUTING_STRICT` and **defaults to `true`** so an unset/forgotten flag fails safe toward loud-in-CI, never silent placeholders. It encodes R10's three behaviors at one surface: strict `true` throws naming the missing type (dev/CI default, and SSR — where the shell catches the throw and returns a handled `Response`); strict `false` returns the placeholder (publish-triggered production rebuild). The lenient arm is only reached once the deferred publish-rebuild pipeline (F3) sets the flag off; until then the shipping static deliverable runs strict-only, so R10's "publishing never freezes" guarantee is contingent on that wiring, not delivered by Phase A.
- **Root node routes through the catch-all.** The root `/` resolves to a `homepage` entry (verified). The starter `src/pages/index.astro` is removed so `/` is served by `[...slug].astro` (slug `undefined`) through the registry, rather than the static starter silently winning the route.
- **Variable resolve depth.** `resolveNode` accepts a depth so leaf pages fetch shallow (`depth 0`) and listing/container pages fetch `depth ≥ 1` to populate `node.children` (verified: `/blog` returns 0 children at depth 0, 10 at depth 1).
- **One node/entry contract across modes, realized by `resolveNode`; SSR built-in but gated.** Both modes obtain each page's entry through `resolveNode(path, perTypeOpts)` — SSR per request, static per canonical path at build time — so the per-content-type `entryFields`/`entryLinkDepth`/`depth` contract is applied by one function in both modes and a component never sees a mode difference. `getRoot` is used only for the path set, not for entry hydration (it has a single tree-wide field set and cannot carry per-type contracts). The shared surface is the client singleton + slug transform + `resolveNode`. The SSR shell, `@astrojs/node` adapter, and R17 cache ship as one unit gated on the Request Handler path-preservation verification (R6), which cannot be performed until a renderer points at the block — until then SSR is designed-in but unvalidated end to end.
- **Minimal seams, not package machinery (R16).** The genuinely useful adoption seam is small: copy the two core modules + shell, supply env, write a project registry, set `depth`/`entryFields` for your types. The canonical filter (`isCanonical === true`) is an inline constant an adopter edits if needed, not a parameter; there is no version-stamp contract or generic registry factory. These were considered and rejected as premature — they rebuild the deferred package's drift-management surface before any second adopter exists (the brainstorm's explicit "seams, not machinery").

---

## Scope Boundaries

### Deferred to follow-up work

- **Publish-webhook rebuild wiring (F3).** The authenticated receiver and Blocks CD trigger are largely deployment/platform config, not Astro app code. R18 (auth requirement) is recorded now as a constraint on that work.
- **Recursive `getChildren` tree traversal.** A fallback for trees too large for a single `getRoot` call; unnecessary for leif, documented as the scale trigger.
- **Correcting the stale `CLAUDE.md` line** ("no test runner or linter configured yet" — Biome and Fallow now exist). Tangential cleanup, not part of routing.
- **Promoting the copied core into a shared `@zengenti/contensis-astro` package.** Trigger: the second/third adopting repo, or the first routing bug found in a copy.

### Deferred for later (from origin)

- A multi-framework / non-Astro JAMstack core.
- The Content Loader typed-collection approach (SSG-only; would close the SSR escape hatch).
- Interactive commerce behavior for app-shell nodes (`/basket`, `/checkout`).
- Designing the Contensis renderer (content-type→block assignment in Contensis admin). The repo's `manifest.json` stays in scope (R13).
- Preview/draft content, multi-language routing, taxonomy-driven routing, navigation/menu building from `includeInMenu`, and search.

### Outside this product's identity (from origin)

- Not a CRB-style bespoke SSR framework — this is plain Astro.
- Not a Contensis visual-editing / admin embed.

---

## Implementation Units

Phase A (U1–U6) is the live static-routing deliverable. Phase B (U7) is the verification-gated SSR enablement. Unit numbers are stable IDs, not build order: because U3's registry instance imports the U4 components (and its lenient path returns the U4 placeholder), the implementation order is **U1 → U2 → U4 → U3 → U5 → U6**, then U7.

### U1. Contensis Delivery client singleton

- Goal: a typed, memoized delivery client created from env config, with no Astro imports, that build-time `getStaticPaths` and SSR both consume.
- Requirements: R12, R15.
- Dependencies: none (`contensis-delivery-api@1.6.2` already installed).
- Files: `src/lib/contensis.ts`, `src/lib/contensis.test.ts`, `.env.example`.
- Approach: export `createDeliveryClient(config: ContensisConfig)` building the client with `rootUrl` derived from `ALIAS`, plus `accessToken` and `projectId`; pure, fully typed, no env read. Export a memoized `getDeliveryClient(config)` that caches one instance per process. Config is resolved by the caller (the route shell, from `import.meta.env`) and injected — the lib never reads env, so it lifts unchanged (R15). Add `.env.example` with the three vars redacted. No `window` polyfill (verified unnecessary).
- Execution note: do not read `process.env` for dev/build config — Astro populates `process.env` from `.env` only during `build`, not `dev`, so a `process.env` core breaks `astro dev` and the R14 local-verification flow. The shell reads `import.meta.env` (populated in both) and injects config; `process.env` is reserved for the SSR Node runtime (U7).
- Patterns to follow: per-environment read-only token discipline from `react-crb/st-marys-main/docs/solutions/integration-issues/contensis-management-api-nodejs-esm-integration-pitfalls-2026-05-18.md` (validate client config shape against the package `.d.ts`; SDKs fail quietly on bad config).
- Test scenarios:
  - `createDeliveryClient` with a known config produces a client whose `rootUrl` equals `https://api-leif.cloud.contensis.com` for `ALIAS=leif`.
  - `getDeliveryClient()` returns the same instance across two calls (memoization).
  - Missing `ACCESS_TOKEN` (or `ALIAS`/`PROJECT`) throws a clear configuration error rather than constructing a half-valid client.
- Verification: `bun astro check` passes; unit tests green; `.env.example` present and committed, real `.env` still gitignored; `ACCESS_TOKEN` is not `PUBLIC_`-prefixed (R12).

### U2. Framework-agnostic routing module

- Goal: the reusable core — enumerate every canonical node path for static generation, resolve a single path to its node+entry, and map the Delivery 404 cleanly, with one node/entry contract shared across both rendering modes.
- Requirements: R1, R2, R3, R4, R11, R16.
- Dependencies: U1.
- Files: `src/lib/routing.ts`, `src/lib/routing.test.ts`.
- Approach: `enumerateAllNodes(opts)` calls `getDeliveryClient(config).nodes.getRoot({ depth })`, flattens the tree, asserts `childCount === children.length` at each node (fail loudly on mismatch — truncation guard), filters `isCanonical === true` (inline constant), and returns one descriptor per canonical node (`{ path, slug }`). Path→slug strips the leading `/`; root `/` maps to `slug: undefined`. `resolveNode(path, opts)` calls `nodes.get({ path, entryFields, entryLinkDepth, depth })`, returns the node, maps a thrown `status === 404` to a typed not-found result (discriminated, not a bare null), and re-throws other errors. `depth`/`entryFields`/`entryLinkDepth` are options with leif defaults. No Astro imports.
- Technical design (directional): the enumerate/resolve split is the only public surface. Two invariants make modes interchangeable: (1) the slug transform is the single source of path↔param truth shared by `getStaticPaths` and the SSR shell (its SSR half is provisional until R6 confirms the Request Handler preserves the path); (2) the per-content-type `entryFields`/`entryLinkDepth`/`depth` contract is realized by `resolveNode`, which **both** modes call to fetch a page's entry — static per canonical path at build time, SSR per request — so a component never sees a mode difference. `getRoot` carries one tree-wide field set and so is used only for the path set, not for per-type entry hydration.
- Patterns to follow: framework-agnostic, pure where possible; smoke-test the path-resolution branch (per `react-crb/ui/docs/solutions/logic-errors/inverted-routing-guard-link-component-20260411.md` — path-prefix logic fails silently, so assert resolution paths in tests).
- Test scenarios:
  - Covers R4 / AE2. `enumerateAllNodes()` excludes the non-canonical section containers `/products/plant` and `/products/pot` (verified non-canonical) while including their canonical leaves.
  - Covers R1 / AE1. Path→slug: `/products/plant/aloe-vera` → `slug: 'products/plant/aloe-vera'`; root `/` → `slug: undefined`.
  - Covers R3. `enumerateAllNodes()` returns all canonical nodes from a single `getRoot` call (against a captured tree fixture: 59 nodes total, canonical subset).
  - Covers R11 / AE5. `resolveNode('/does-not-exist')` maps a thrown 404 to not-found (not a re-throw, not a 500).
  - A non-404 error (e.g. 500/network) from `nodes.get` propagates rather than being swallowed as not-found.
  - `resolveNode` passes the requested `depth`/`entryFields`/`entryLinkDepth` through to `nodes.get` (leaf depth 0 vs listing depth ≥ 1).
  - Covers R3. `enumerateAllNodes` throws a build error when a fixture node reports `childCount` greater than its returned `children.length` (truncation guard), rather than silently emitting fewer paths.
  - Shared contract: a `plant` entry (which has a linked field) resolved via the static build path and via the SSR path produces the same prop shape, including linked-entry/image resolution at the same `entryLinkDepth` — so a component fed either is indistinguishable.
- Verification: unit tests green against a captured tree fixture; `bun astro check` passes.

### U3. Content-type → component registry

- Goal: a concrete, type-safe `contentTypeId → component` registry for leif, with strict/lenient/SSR resolution implementing R10.
- Requirements: R8, R10.
- Dependencies: U2 (consumes resolved entries), U4 (the registry references the components — hence U4 builds first).
- Files: `src/lib/contentTypeMap.ts`, `src/lib/contentTypeMap.test.ts`.
- Approach: export a `ContentTypeId` union of the eight leif types and a `Record<ContentTypeId, Component>` registry — full compile-time type-safety with no abstraction (an adopter copies the union and the record, swapping in their own types). `resolveComponent(contentTypeId, { strict })` encodes R10's three behaviors at one surface: strict `true` throws a clear error naming the missing type (dev/CI default; the SSR shell catches this throw and returns a handled `Response`); strict `false` returns the placeholder component and emits a developer warning (publish rebuild). The flag is decided at the shell call site, not read inside the registry.
- Technical design (directional): the record is data; `resolveComponent` is the only behavior. No generic `defineRegistry` factory and no version stamp — those are deferred package machinery (R16).
- Patterns to follow: declarative registry over inline switch (R8).
- Test scenarios:
  - Covers R8. Each of the eight known `contentTypeId`s resolves to a component.
  - Covers R10 (dev/CI + SSR). `resolveComponent('unknownType', { strict: true })` throws an error whose message names `unknownType`.
  - Covers R10 (prod rebuild) / AE6. `resolveComponent('unknownType', { strict: false })` returns the placeholder component and emits a developer warning.
- Verification: unit tests green; `bun astro check` passes.

### U4. Page components for the eight content types

- Goal: render each content type safely, with container/listing nodes handled distinctly from leaf pages, plus the unmapped-type placeholder.
- Requirements: R8, R9, R19.
- Dependencies: U2 (node/entry shape).
- Files: `src/components/Homepage.astro`, `src/components/ContentPage.astro`, `src/components/LandingPage.astro`, `src/components/SkeletonPage.astro`, `src/components/BlogListing.astro`, `src/components/BlogPost.astro`, `src/components/Plant.astro`, `src/components/Pot.astro`, `src/components/Placeholder.astro`, a shared `src/layouts/BaseLayout.astro`, and a `src/lib/sanitize.ts` helper.
- Approach: each component takes the resolved `node`/`entry` as props and renders its fields. Leaf components (`blogPost`, `plant`, `pot`, `landingPage`, `contentPage`) render entry fields. `skeletonPage` renders metadata (`title`/`entryTitle`, `pageMetadata`, `entryThumbnail`, `entryDescription`) and, when `node.children` is present, a listing of them; zero-child shells (`/basket`, `/checkout`) render metadata only. `blogListing` renders its `node.children` as a post list. `Placeholder` renders the documented unmapped-type fallback. Keep markup minimal — this is a routing reference, not a design pass.
- Content safety (R19): first enumerate, per content type, which fields are HTML/rich-text vs. plain vs. URL — if no type renders an HTML field via `set:html`, drop `sanitize.ts` entirely and rely on auto-escaping. Where HTML fields exist: plain fields use Astro `{expr}` auto-escaping; HTML fields pass through `sanitize.ts` (DOMPurify + a Node DOM shim, or `sanitize-html`, allowlist-first against a real parser — not regex) before `set:html`; the allowlist is default-deny (deny `style`/`on*`/unknown attributes). URL fields (links, image `src`, redirect targets) are scheme-checked to reject `javascript:`/`data:` and open-redirects.
- Patterns to follow: establish the convention from scratch (no existing components); props-in, render-out; explicit prop types (strict mode).
- Test scenarios:
  - Covers R9 / AE3. `BlogListing` given a `/blog` node with 10 `blogPost` children renders a list of the children (not a single leaf page).
  - Covers R9. `SkeletonPage` given `/products` (2 children) renders the child listing; given `/basket` (0 children) renders the shell metadata only without an empty listing.
  - Covers R8 / AE1. `Plant` given the `/products/plant/aloe-vera` entry renders its `entryTitle` ("Aloe vera").
  - Covers R19. A rich-text field containing a mutation-XSS payload (e.g. `<p><img src=x onerror=alert(1)>`), not only a bare `<script>`, is stripped by the sanitizer and does not survive into rendered output; a field with a `javascript:` URL is rejected/neutralized.
  - `Placeholder` renders a visible, non-blank fallback identifying the unmapped type.
- Verification: components render under `astro build` for the real leif paths without runtime errors; `bun astro check` passes; the sanitizer test proves no script markup reaches `dist/`. Test expectation for purely-presentational shells: behavioral scenarios above cover the branch logic; static markup needs no separate assertion.

### U5. Catch-all route shell and homepage migration

- Goal: wire `getStaticPaths` to enumerate-all, resolve the entry, dispatch through the registry, render 404 for unknown paths, and remove the starter homepage.
- Requirements: R1, R5, R8, R10, R11, R12.
- Dependencies: U2, U3, U4.
- Files: `src/pages/[...slug].astro`, `src/pages/404.astro`, delete `src/pages/index.astro`.
- Approach: `getStaticPaths` calls `enumerateAllNodes()` for the canonical path set, then resolves each path's entry via `resolveNode(path, perTypeOpts)` (the shared contract), returning `{ params: { slug }, props: { node } }` (root → `slug: undefined`). The shell selects the component with `resolveComponent(entry.sys.contentTypeId, { strict })` where `strict` reads `CONTENSIS_ROUTING_STRICT` (default `true`), and renders it inside the layout. Add `src/pages/404.astro` for unmatched paths. Delete `index.astro` so `/` routes through the catch-all. This file is the Astro-specific seam (R15): it reads `import.meta.env` and injects config into `createDeliveryClient`. The shell must never pass the access token or raw client config as props into a `client:*` island (R12).
- Execution note: start with a failing build assertion that `/` and `/products/plant/aloe-vera` generate, to prove the homepage migration and nested-leaf resolution before fleshing out components.
- Test scenarios:
  - Covers R5 / R1. `astro build` generates one page per canonical node, including `/` (homepage) and `/products/plant/aloe-vera`.
  - Covers R4 / AE2. `astro build` does not generate `/products/plant` or `/products/pot` (non-canonical containers).
  - Covers R11 / AE5. A request for `/does-not-exist` yields the 404 page, not a 500 or blank page.
  - Covers R10 / AE4 (dev/CI). With strict on, a node whose `contentTypeId` is absent from the registry fails the build with a message naming the type.
  - The deleted `index.astro` no longer shadows `/`; `/` renders the `homepage` component.
- Verification: `bun build` succeeds and emits the expected page set; `bun astro check` passes; manual spot-check of `/`, a listing, and a nested leaf in `bun preview`.

### U6. Blocks manifest, env docs, and local verification

- Goal: declare the routing surface and security headers to the Blocks platform and document the connection + local end-to-end verification.
- Requirements: R12, R13, R14, R16, R20.
- Dependencies: U5.
- Files: `manifest.json`, `.env.example` (extend from U1), `docs/` adoption/runbook note (e.g. `docs/contensis-astro-routing.md`).
- Approach: author `manifest.json` declaring the static routing surface (`staticPaths`/`endpoints`) and the static-mode security headers (R20) — a CSP enumerating the Contensis image/media host and using build-time hashes for Astro's inline scripts/styles. Document the env contract (R12), the read-only-token requirement and rotation policy, and the `contensis dev requests <block-id> <local-uri>` local verification flow (R14). Write the adoption guide (R16): copy the two lib modules + shell, supply env, write a project registry, set `depth`/`entryFields`. Crucially, document the **platform prerequisites the lib copy alone does not cover** — how to configure a Contensis renderer to point a new block at the adopting repo, the minimum manifest/Site View setup for static, and the R6 path-preservation verification procedure (what to inspect in the proxied request, what to do if it fails). Carry the freshness-model caveat (rebuild time grows with tree size; large/busy sites should use SSR/hybrid or incremental rebuilds) and the single-`getRoot` tree-scale caveat. Label mode maturity honestly: static is verified end-to-end against leif; SSR/hybrid is designed-in but unvalidated until an adopter completes R6.
- Patterns to follow: none in-repo; this establishes the manifest/adoption convention.
- Test scenarios: Test expectation: none — configuration and documentation. Verification is structural (below).
- Verification: `manifest.json` validates against the Blocks schema and sets the security headers/CSP; `contensis dev requests` against the local dev server resolves a known node path end to end; a grep of built `dist/` confirms the `ACCESS_TOKEN` string appears nowhere (R12); adoption guide names every step a second repo needs.

### U7. SSR / hybrid enablement (verification-gated)

- Goal: serve routes per request from the same resolver, with the Node adapter and a bounded cache, once the Request Handler path-preservation prerequisite is verified.
- Requirements: R6, R7, R17, R19, R20; and R10 (SSR arm), R11.
- Dependencies: U2, U5; **blocked on** the R6 verification (Request Handler preserves the original path so `Astro.params.slug` populates).
- Files: a more-specific SSR route shell (e.g. `src/pages/[...slug].astro` switched to `prerender = false`, or a prefixed dynamic route per R7), `astro.config.mjs` (register `@astrojs/node`), `src/lib/cache.ts`, `manifest.json` (`enableFullUriRouting: true`, security headers/CSP).
- Approach: add `@astrojs/node` adapter (ask-first dependency + adapter change). The SSR shell normalizes the incoming path (trailing slash, case, percent-encoding, `..`), checks it against the enumerated canonical node set before any API call (so junk-path floods resolve to a zero-API-call 404), then calls `resolveNode('/' + slug, { depth })`, rendering via the registry on hit. Guard the dispatch: a node that resolves with no `entry` (e.g. a structural-only container) returns a handled 404 rather than dereferencing `entry.sys` on undefined. On the mapped not-found it returns Astro's 404; on an unmapped type it catches the strict throw and returns a handled error response. Responses must never echo the Delivery API error body or `rootUrl` — return a generic message. Set the R20 headers via the adapter, using per-request CSP nonces for inline scripts/styles. Add the R17 cache (`src/lib/cache.ts`): bounded (LRU/max-entries), with positive and negative (404) TTLs, keyed on the normalized path. The routing core (U2) is reused unchanged; only the shell and config differ (R7). For hybrid (R7), the static catch-all's `enumerateAllNodes` must exclude the SSR-owned subtree so the two routes partition the path space rather than both emitting it.
- Execution note: do not start until the R6 prerequisite is verified by inspecting the proxied request once a renderer points at the block. If verification fails, this unit's approach changes and should return to planning.
- Patterns to follow: reuse U2 resolver verbatim; mirror U5 dispatch.
- Test scenarios:
  - Covers R6. SSR shell resolves a known path per request and renders the mapped component.
  - Covers R11. SSR resolve of an unknown path returns Astro 404, not 500.
  - Covers R10 (SSR). An unmapped content type returns a handled error response, not a 500 or blank render.
  - Covers R17. A second request for the same path within the cache window issues no second Delivery API call (assert against a spy); a flood of distinct unknown paths is bounded — the cache does not grow without limit and a path not in the canonical set short-circuits to 404 with no API call.
  - Covers R17. Path normalization collapses `/About/`, `/about`, and `/about/../about` to one cache key.
  - SSR error responses do not contain the Delivery API error body or `rootUrl`.
  - A node that resolves with no `entry` returns a handled 404, not a crash dereferencing `entry.sys`.
  - Covers R7. The static catch-all and the SSR route both import the same resolver; the resolver module has no mode-specific branching.
- Verification: with the adapter configured, `bun build` + `bun preview` (or the Node server) serves a live path; cache bound and negative-cache behavior demonstrated; SSR responses set the R20 headers; `bun astro check` passes.

---

## Open Questions

- **Non-canonical section containers have no page.** `/products/plant` and `/products/pot` are non-canonical (verified), so under R4 they generate no listing page even though they have 21 and 14 children — `/products/plant/aloe-vera` resolves but its parent `/products/plant` 404s (a truncated-URL dead end). Making them landing pages is *not* content-config alone: it needs the container node to carry a renderable entry, plus a listing component and registry dispatch (code). First confirm whether these nodes carry entries at all; if structural-only, the SSR no-entry guard (U7) and the equivalent static handling are required regardless. Confirm whether leif needs these section pages.
- **Per-content-type field reconciliation under a single `getRoot`.** `getRoot` carries one tree-wide `entryFields`/`entryLinkDepth`, so it cannot realize per-type contracts. The recommended approach: enumerate the path set from `getRoot`, then resolve each canonical path's entry via `resolveNode` with that type's field/link-depth contract (build-time fan-out — fine at leif scale, exact fields, satisfies R19 minimization). The scale alternative (one tree-wide union `entryFields` in `getRoot` plus render-time field scoping) trades field precision for fewer build-time calls; choose it only if build-time fan-out becomes the bottleneck. The specific field set per type is an execution-time decision; "resolved per path, conservative fields, same both modes" is pinned.
- **Test runner.** The repo has no test runner; the framework-agnostic core (U1–U3) is highly unit-testable. Adding `vitest` is an ask-first dev dependency (see Dependencies). If declined, the lib test scenarios convert to build-based assertions, which is weaker for the pure-logic branches.
- **Strict-flag pipeline wiring.** The env var is `CONTENSIS_ROUTING_STRICT`, default `true` (resolved). What remains deferred: the publish-rebuild pipeline (F3) must explicitly set it off, and CI must assert it is on — both land with the deferred webhook/CD work. Until then the lenient arm is unreachable.

---

## Risks & Dependencies

### Dependencies / prerequisites

- `contensis-delivery-api@1.6.2` — installed and verified working against leif.
- `@astrojs/node` — **not installed**; required for U7 only. Adding it and registering the adapter is an "ask first" change (SSR/adapter configuration).
- `vitest` (or chosen runner) — **not installed**; ask-first dev dependency for U1–U3 unit tests.
- A Contensis **renderer** pointing at this block — platform-config prerequisite for the block to receive any request, and for the R6 SSR verification. Designing it is out of scope.
- The verified leif connection: `ALIAS=leif`, `PROJECT=test1`, node tree and per-path resolution return 200, unknown paths return 404.

### Risks

- **SSR path-preservation is inferred, not confirmed (R6).** The Request Handler is believed to route without injecting the node/entry and to preserve the original path; verified only from `contensis/cli` source, not a definitive doc. U7 is explicitly gated on confirming this against a live proxied request. Mitigation: static path (U1–U6) carries no dependency on it.
- **Single-`getRoot` tree scale.** Verified safe for leif (59 nodes); unverified for much larger trees, where truncation would otherwise silently drop pages. Mitigation: the `childCount === children.length` build-time guard (R3) turns truncation into a loud failure; scale caveat in the adoption guide (R16); `getChildren` recursive fallback deferred with a concrete trigger.
- **Freshness model fit.** Rebuild time grows with tree size and builds queue behind frequent publishes; the static+webhook model suits small-to-moderate, modestly-published sites. Mitigation: adoption guide (R16) carries the caveat so the next project does not copy a freshness model unsuited to its scale.
- **Copy-divergence over time.** The reference-implementation (not package) decision means a routing fix here does not propagate to copies. Accepted; promotion trigger recorded in Scope Boundaries.
- **Env resolution across dev and build.** Astro populates `process.env` from `.env` only during `build`, not `dev`; a `process.env`-based core would silently break `astro dev` and the R14 local-verification flow. Mitigated by resolving config from `import.meta.env` in the route shell (populated in both) and injecting it into the pure factory; `process.env` is reserved for the SSR Node runtime (U7).
- **Live token hygiene.** The working `.env` carries a live read-only Delivery token (correctly gitignored and absent from history). As precautionary hygiene it should be rotated before this ships, and the rotation cadence from R12 established. Confirm the token's scope is read-only and published-only (no draft/preview access) at rotation time.
- **Stored XSS from CMS rich-text.** The dominant attack surface for a CMS-rendered site: a malicious/compromised editor injects script into a rich-text field that `set:html` bakes into `dist/` (static does not help). Mitigated by R19 (allowlist sanitizer on HTML fields, scheme-checked URLs, field-limiting) and the U4 sanitizer test.
- **Upstream error-detail leak (SSR).** A handled SSR error that echoes the Delivery API body or derived `rootUrl` leaks infrastructure detail. Mitigated by U7's generic-error requirement and test.
- **Token leaking into the client bundle.** A copy-paste adopter could read the token at the wrong layer or pass it to a `client:*` island. Mitigated by R12's explicit negative guardrails and the U6 `dist/` grep verification.

---

## Acceptance Examples

- AE1. Nested leaf renders its mapped component. **Covers R1, R8.** Given a request for `/products/plant/aloe-vera`, when the route resolves the node, then the `plant` entry (`entryTitle: "Aloe vera"`) renders through the `Plant` component. (Verified the path resolves to `ct: plant`.)
- AE2. Non-canonical container does not duplicate a page. **Covers R4.** Given the non-canonical `/products/plant` container alongside canonical leaves under it, when static paths are enumerated, then `/products/plant` is not generated and only the canonical leaves are.
- AE3. Listing node renders its children. **Covers R9.** Given `/blog` (`blogListing`) with ten `blogPost` children, when the page renders, then it lists the child nodes rather than treating `/blog` as a leaf. (Verified 10 children at depth ≥ 1.)
- AE4. Unmapped content type fails loudly in dev/CI. **Covers R10.** Given a node whose `contentTypeId` has no registry entry, when the page is built with strict on (local/CI default), then the build fails with a clear message naming the missing type — it does not render blank.
- AE5. Unknown path is a 404. **Covers R11.** Given a request for `/does-not-exist`, when the resolver finds no node, then the site returns 404 (not a 500, not a blank page). (Verified the API throws `status 404`.)
- AE6. Unmapped content type degrades gracefully in production rebuild. **Covers R10.** Given a publish-triggered production rebuild with strict off and a node of an unmapped `contentTypeId`, when the build runs, then mapped pages still update, the unmapped page renders the placeholder, and a developer warning is emitted — editorial publishing is not frozen.

---

## Sources / Research

- Origin brainstorm: `docs/brainstorms/2026-06-17-contensis-astro-routing-requirements.md` (R1–R18, F1–F3, AE1–AE5, decisions and scope). Planning adds R19–R20 (content-rendering safety and security headers) and AE6 (production-rebuild graceful degradation); R10 is rewritten from the origin's single fail-loud rule into the three-way strict/lenient/SSR behavior.
- Contensis JS Delivery API reference (`nodes` operations: `getRoot`, `get` by path, `getChildren`, `isCanonical`, error shape) — `~/zengenti/contensis-js-delivery-api.md`.
- Live verification against leif (2026-06-18, `contensis-delivery-api@1.6.2`, Node): no `window` crash; `getRoot({ depth: 10 })` returns 59 nodes, depth 3, no truncation; 8 content types and their real paths; `isCanonical` excludes `/products/plant` and `/products/pot`; root `/` is `homepage`; listing children depth-dependent; 404 throws with `status`/`data.message`.
- Contensis SDK-in-Node integration learning — `~/zengenti/departments/professional-services/react-crb/st-marys-main/docs/solutions/integration-issues/contensis-management-api-nodejs-esm-integration-pitfalls-2026-05-18.md` (validate config against `.d.ts`; per-environment tokens). The `window` polyfill it documents applies to the management SDK only — verified not needed here.
- Silent path-prefix routing-logic learning — `~/zengenti/departments/professional-services/react-crb/ui/docs/solutions/logic-errors/inverted-routing-guard-link-component-20260411.md` (assert resolution branches in tests).
- Astro 6.4.8 routing facts confirmed from installed `node_modules`: `output: 'static'` default; `prerender` resolved per file as a static literal; `getStaticPaths` rest-param `slug` can be `undefined` for the root; adapter required for on-demand rendering.
- Contensis Request Handler / renderer / Blocks routing model — `contensis/cli` source and Contensis docs (renderers, block-version model, CI/CD deployment).
- Contensis webhook authentication (R18) — <https://www.contensis.com/help-and-docs/guides/integrating-with-other-platforms/webhooks/authenticate-a-contensis-webhook>: a static shared secret sent in the `X-Webhook-Secret` header, verified server-side; no HMAC/signing/timestamp/nonce.
