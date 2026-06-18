# TODO — deferred from the Contensis-Astro routing core

The shipped scope is **static node-driven routing** (plan units U1–U6). The items below were
deliberately deferred — most are tracked in the plan's "Scope Boundaries" / "Open Questions" /
"Risks" sections (`docs/plans/2026-06-18-001-feat-contensis-astro-routing-plan.md`).

## HTML / rich-text fields + sanitiser (R19, R20)

Routing was the core requirement, so rich-text/HTML rendering was scoped out.

- Across the eight leif content types, exactly **one** field is HTML: `plant.careAdvice`
  (`dataType: string`, `dataFormat: html`). It is currently rendered as **injection-safe stripped
  plain text** in `src/components/Plant.astro` — **not** `set:html`.
- To render it as real rich text safely: add an allowlist-first sanitiser running against a real DOM
  parser (`sanitize-html`, or DOMPurify + a Node DOM shim) — never regex. Default-deny: enumerate the
  elements/attributes Contensis rich-text emits; deny `style`, `on*`, unknown attributes; scheme-check
  `href`/`src` to reject `javascript:`/`data:`. Only then switch `careAdvice` to `set:html`.
- Composer fields (`bodyContent`, `postBody` — `objectArray/field`) are not rendered yet either; rich
  block rendering is a separate piece of the same follow-up.
- **Security headers / CSP (R20):** configure response headers and a Content-Security-Policy
  (enumerating the Contensis image/media host; Astro inline-script hashes for static, nonces for SSR).
  These are platform/renderer config (static) or `@astrojs/node` adapter config (SSR) — **not**
  `manifest.json` (no real block manifest carries headers). Tie this to the rich-text surface above.
- **Field-limiting (R19):** `resolveNode` currently defaults `entryFields` to `['*']`. Scope per
  content type to the fields each component renders, so internal/unintended fields are never
  serialised into HTML.

## Section listing pages for `/products/plant` and `/products/pot`

These container nodes are **non-canonical**, so under R4 they generate no page: `/products/plant/
aloe-vera` resolves but its parent `/products/plant` 404s (a truncated-URL dead end).

- **Live consequence already visible:** the `/products` listing (`SkeletonPage`) links to
  `/products/plant` and `/products/pot`, which are **broken links** until this lands.
- Both containers *do* carry entries (verified — they are `skeletonPage` with `displayName`
  "Plants"/"Pots"), so making them listing pages is feasible: relax the canonical filter for these
  paths (or add explicit handling) and dispatch them through `SkeletonPage` with their children.

## SSR / hybrid enablement (plan U7) — gated on R6

The routing core is mode-agnostic and SSR reuses it unchanged, but SSR is **blocked on** verifying
the production Request Handler preserves the original request path (R6) — not verifiable until a
renderer points at the block. See the R6 procedure in `docs/contensis-astro-routing.md`. U7 also adds
`@astrojs/node`, a bounded request cache with positive/negative TTLs and path normalisation (R17),
and `enableFullUriRouting: true` in `manifest.json`.

## Single-`getRoot` scale fallback

`enumerateAllNodes` uses one `getRoot({ depth })` call with a `childCount === children.length`
truncation guard. For trees too large for a single call, add the recursive `getChildren` traversal
(documented scale escape hatch).

## Publish-webhook rebuild wiring (plan F3)

The authenticated webhook receiver + Blocks CD trigger that flips `CONTENSIS_ROUTING_STRICT=false`
for production rebuilds. Contensis webhooks authenticate with a static `X-Webhook-Secret` header
(no HMAC/signing/replay protection) — verify constant-time against an env secret, require HTTPS,
debounce rebuilds. Until this exists the lenient (placeholder) arm of R10 is unreachable.

## Manifest schema confirmation

`manifest.json` (static) could not be validated against the Blocks schema in this environment (no
authed push, no CLI validator; all available real manifests are SSR blocks). Confirm the static-block
manifest against Contensis Blocks docs / a real `contensis push block` when the renderer is wired.

## Promote the core to a shared package

Trigger: the second/third adopting repo, or the first routing bug found in a copy. Then lift
`contensis.ts` + `routing.ts` (+ `resolveComponent.ts`) into `@zengenti/contensis-astro`.

## Biome is installed but unconfigured

`@biomejs/biome` is a devDependency but there is no `biome.json` and no lint/format script. Run with
defaults, Biome wants tabs + double-quotes (not what this repo is written in) and reports false
"unused import/variable" errors in `.astro` files (it parses frontmatter but not template usage —
applying its fixes would delete used imports). Decide a project Biome config (e.g. `indentStyle:
space`, `quoteStyle: single` to match the current code) and wire a `lint`/`format` script, or remove
Biome if it isn't going to be used. Until then, rely on `bun astro check` + `bun test`.

## Tidy: stale `CLAUDE.md` line

`CLAUDE.md` says "There is no test runner or linter configured yet" — Biome (linter) and `bun test`
(this repo's runner) now exist. Update when convenient.
