/**
 * Node-tree routing — framework-agnostic core (R1, R2, R15, R16).
 *
 * Two public operations make the static and on-demand rendering modes interchangeable:
 *   - enumerateAllNodes — every canonical node path, for static generation (R3, R4).
 *   - resolveNode       — the node + entry for a single path, with the Delivery 404
 *                         mapped to a typed not-found (R11).
 *
 * The Contensis client is injected, not resolved here, so this module imports nothing
 * from `contensis.ts` and nothing from Astro — it lifts into another repo unchanged.
 */
import type { ContensisClient, Node } from 'contensis-delivery-api';

/**
 * Canonical filter (R4). Inline constant, not a parameter: an adopting repo whose
 * canonical scheme differs edits this one line (R16).
 */
const isCanonical = (node: Node): boolean => node.isCanonical === true;

/** Depth for the single enumeration `getRoot` call. Must exceed the deepest node level. */
export const DEFAULT_ENUMERATE_DEPTH = 10;

/** A canonical node reduced to what static generation needs. */
export interface NodeDescriptor {
  /** The node's canonical path, e.g. `/products/plant/aloe-vera`. The root is `/`. */
  path: string;
  /** The Astro rest-param: path without the leading slash; the root is `undefined`. */
  slug: string | undefined;
}

/** Options shared by both rendering modes for resolving a single node's entry. */
export interface ResolveOptions {
  /** Tree depth — leaf pages need `0`; listing/container pages need `>= 1` to populate `children`. */
  depth?: number;
  /**
   * Entry fields to fetch. Defaults to all fields (`['*']`) — `getRoot`/`get` return entries with
   * only `sys` otherwise. Scope per component to minimise the payload and the HTML surface (R19);
   * see todo.md for the field-limiting follow-up.
   */
  entryFields?: string[];
  /** How deep to resolve linked entries/assets (images, related content). */
  entryLinkDepth?: number;
}

/** Discriminated result for a single path resolution (R11): never a bare null, never a thrown 404. */
export type ResolveResult = { found: true; node: Node } | { found: false; status: 404 };

const DEFAULT_RESOLVE_DEPTH = 0;
const DEFAULT_RESOLVE_LINK_DEPTH = 1;
/** Without this, `nodes.get` hydrates only `entry.sys` and components have no fields to render. */
const DEFAULT_ENTRY_FIELDS = ['*'];

/** Path → Astro rest-param slug. `/` → `undefined`; `/a/b` → `a/b`. */
export function pathToSlug(path: string): string | undefined {
  const slug = path.replace(/^\/+/, '');
  return slug === '' ? undefined : slug;
}

/** Astro rest-param slug → path. `undefined`/`''` → `/`; `a/b` → `/a/b`. Inverse of pathToSlug. */
export function slugToPath(slug: string | undefined): string {
  if (!slug) return '/';
  return slug.startsWith('/') ? slug : `/${slug}`;
}

/** True when a Delivery API error represents a missing node (HTTP 404). */
function isNotFoundError(error: unknown): boolean {
  return (
    typeof error === 'object' && error !== null && (error as { status?: number }).status === 404
  );
}

/**
 * Walk the tree depth-first, asserting `childCount === children.length` at every node.
 * A mismatch means the single `getRoot` call truncated the tree (R3): pages would silently
 * vanish from a green build, so fail loudly instead.
 */
function flattenTree(root: Node): Node[] {
  const all: Node[] = [];
  const visit = (node: Node): void => {
    const childrenLength = node.children?.length ?? 0;
    if (childrenLength !== node.childCount) {
      throw new Error(
        `Node tree truncated at "${node.path}": childCount=${node.childCount} but ` +
          `${childrenLength} children returned. The single getRoot call did not reach the ` +
          'whole tree — increase depth or switch to recursive getChildren traversal.',
      );
    }
    all.push(node);
    node.children?.forEach(visit);
  };
  visit(root);
  return all;
}

/**
 * Every canonical node path, for static generation (R3, R4). One `getRoot({ depth })` call,
 * flattened with the truncation guard, filtered to canonical nodes.
 */
export async function enumerateAllNodes(
  client: ContensisClient,
  opts: { depth?: number } = {},
): Promise<NodeDescriptor[]> {
  const root = await client.nodes.getRoot({ depth: opts.depth ?? DEFAULT_ENUMERATE_DEPTH });
  return flattenTree(root)
    .filter(isCanonical)
    .map((node) => ({ path: node.path, slug: pathToSlug(node.path) }));
}

/**
 * Resolve a single path to its node + entry, applying the per-content-type field/link/depth
 * contract (R2). A thrown 404 becomes a typed not-found (R11); any other error propagates.
 * Both rendering modes call this, so a component never observes a mode difference.
 */
export async function resolveNode(
  client: ContensisClient,
  path: string,
  opts: ResolveOptions = {},
): Promise<ResolveResult> {
  try {
    const node = await client.nodes.get({
      path,
      depth: opts.depth ?? DEFAULT_RESOLVE_DEPTH,
      entryFields: opts.entryFields ?? DEFAULT_ENTRY_FIELDS,
      entryLinkDepth: opts.entryLinkDepth ?? DEFAULT_RESOLVE_LINK_DEPTH,
    });
    return { found: true, node };
  } catch (error) {
    if (isNotFoundError(error)) {
      return { found: false, status: 404 };
    }
    throw error;
  }
}
