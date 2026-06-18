import { describe, expect, mock, test } from 'bun:test';
import type { ContensisClient, Node } from 'contensis-delivery-api';
import leifTree from './__fixtures__/leif-tree.json';
import {
  DEFAULT_ENUMERATE_DEPTH,
  enumerateAllNodes,
  pathToSlug,
  resolveNode,
  slugToPath,
} from './routing';

const tree = leifTree as unknown as Node;

/** Build a fake ContensisClient whose node operations are spyable mocks. */
function makeClient(opts: {
  root?: Node;
  get?: (options: { path: string }) => Node | Promise<Node>;
}): ContensisClient {
  const getRoot = mock(async () => opts.root ?? tree);
  const get = mock(async (options: { path: string }) => {
    if (!opts.get) throw new Error('get not stubbed');
    return opts.get(options);
  });
  return { nodes: { getRoot, get } } as unknown as ContensisClient;
}

function findNode(path: string): Node {
  let found: Node | undefined;
  const visit = (n: Node) => {
    if (n.path === path) found = n;
    n.children?.forEach(visit);
  };
  visit(tree);
  if (!found) throw new Error(`fixture has no node at ${path}`);
  return found;
}

describe('pathToSlug / slugToPath', () => {
  test('nested path strips the leading slash (R1, AE1)', () => {
    expect(pathToSlug('/products/plant/aloe-vera')).toBe('products/plant/aloe-vera');
  });

  test('root path maps to undefined slug (R1)', () => {
    expect(pathToSlug('/')).toBeUndefined();
  });

  test('slugToPath is the inverse, with the root round-tripping', () => {
    expect(slugToPath(undefined)).toBe('/');
    expect(slugToPath('products/plant/aloe-vera')).toBe('/products/plant/aloe-vera');
    expect(slugToPath(pathToSlug('/about'))).toBe('/about');
  });
});

describe('enumerateAllNodes', () => {
  test('returns every canonical node from a single getRoot call (R3)', async () => {
    const client = makeClient({});
    const descriptors = await enumerateAllNodes(client);
    // Fixture: 59 nodes, 57 canonical.
    expect(descriptors).toHaveLength(57);
    expect(client.nodes.getRoot).toHaveBeenCalledTimes(1);
    expect(client.nodes.getRoot).toHaveBeenCalledWith({ depth: DEFAULT_ENUMERATE_DEPTH });
  });

  test('excludes the non-canonical section containers but keeps their canonical leaves (R4, AE2)', async () => {
    const paths = (await enumerateAllNodes(makeClient({}))).map((d) => d.path);
    expect(paths).not.toContain('/products/plant');
    expect(paths).not.toContain('/products/pot');
    expect(paths).toContain('/products/plant/aloe-vera');
  });

  test('includes the root as an undefined slug (R1)', async () => {
    const descriptors = await enumerateAllNodes(makeClient({}));
    expect(descriptors).toContainEqual({ path: '/', slug: undefined });
  });

  test('throws a loud build error when the tree is truncated (R3 truncation guard)', async () => {
    const truncated: Node = {
      ...tree,
      // Claims 6 children but the array only carries 1 — a truncated getRoot response.
      childCount: 6,
      children: [{ path: '/about', childCount: 0, isCanonical: true } as Node],
    };
    await expect(enumerateAllNodes(makeClient({ root: truncated }))).rejects.toThrow(/truncated/i);
  });
});

describe('resolveNode', () => {
  test('returns the node on a hit', async () => {
    const aloe = findNode('/products/plant/aloe-vera');
    const result = await resolveNode(
      makeClient({ get: () => aloe }),
      '/products/plant/aloe-vera',
    );
    expect(result.found).toBe(true);
    if (result.found) {
      expect(result.node.entry?.sys.contentTypeId).toBe('plant');
    }
  });

  test('maps a thrown 404 to a typed not-found, not a re-throw or 500 (R11, AE5)', async () => {
    const client = makeClient({
      get: () => {
        throw Object.assign(new Error('Not Found'), { status: 404, statusText: 'Not Found' });
      },
    });
    const result = await resolveNode(client, '/does-not-exist');
    expect(result).toEqual({ found: false, status: 404 });
  });

  test('propagates a non-404 error rather than swallowing it as not-found', async () => {
    const client = makeClient({
      get: () => {
        throw Object.assign(new Error('Server Error'), { status: 500 });
      },
    });
    await expect(resolveNode(client, '/anything')).rejects.toThrow('Server Error');
  });

  test('defaults entryFields to ["*"] so entries arrive hydrated, not sys-only', async () => {
    const node = findNode('/about');
    const client = makeClient({ get: () => node });
    await resolveNode(client, '/about');
    expect(client.nodes.get).toHaveBeenCalledWith({
      path: '/about',
      depth: 0,
      entryFields: ['*'],
      entryLinkDepth: 1,
    });
  });

  test('passes depth / entryFields / entryLinkDepth through to nodes.get', async () => {
    const node = findNode('/blog');
    const client = makeClient({ get: () => node });
    await resolveNode(client, '/blog', { depth: 1, entryFields: ['title'], entryLinkDepth: 2 });
    expect(client.nodes.get).toHaveBeenCalledWith({
      path: '/blog',
      depth: 1,
      entryFields: ['title'],
      entryLinkDepth: 2,
    });
  });

  test('shared contract: same opts yield the same result whichever mode calls it', async () => {
    const plant = findNode('/products/plant/aloe-vera');
    const opts = { depth: 0, entryLinkDepth: 1 };
    const viaStatic = await resolveNode(makeClient({ get: () => plant }), plant.path, opts);
    const viaSsr = await resolveNode(makeClient({ get: () => plant }), plant.path, opts);
    expect(viaSsr).toEqual(viaStatic);
  });
});
