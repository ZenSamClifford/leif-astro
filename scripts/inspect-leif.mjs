// One-off live inspection of the leif project (read-only). Not part of the app.
// - dumps field id/dataType/dataFormat per content type (R19 HTML-field detection)
// - captures the getRoot tree as a U2 test fixture
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Client } from 'contensis-delivery-api';

const env = Object.fromEntries(
  readFileSync(new URL('../.env', import.meta.url), 'utf8')
    .split('\n')
    .filter((l) => l.includes('='))
    .map((l) => {
      const i = l.indexOf('=');
      return [l.slice(0, i).trim(), l.slice(i + 1).trim()];
    }),
);

const client = Client.create({
  rootUrl: `https://api-${env.ALIAS}.cloud.contensis.com`,
  accessToken: env.ACCESS_TOKEN,
  projectId: env.PROJECT,
  versionStatus: 'published',
});

const TYPES = [
  'homepage',
  'contentPage',
  'landingPage',
  'skeletonPage',
  'blogListing',
  'blogPost',
  'plant',
  'pot',
];

const out = {};
for (const id of TYPES) {
  try {
    const ct = await client.contentTypes.get(id);
    out[id] = ct.fields.map((f) => ({
      id: f.id,
      dataType: f.dataType,
      dataFormat: f.dataFormat,
    }));
  } catch (e) {
    out[id] = { error: e.status ?? String(e) };
  }
}

console.log('=== CONTENT TYPE FIELDS ===');
console.log(JSON.stringify(out, null, 2));

const root = await client.nodes.getRoot({ depth: 10 });
mkdirSync(new URL('../src/lib/__fixtures__/', import.meta.url), { recursive: true });
writeFileSync(
  new URL('../src/lib/__fixtures__/leif-tree.json', import.meta.url),
  JSON.stringify(root, null, 2),
);

let count = 0;
(function walk(n) {
  count++;
  (n.children ?? []).forEach(walk);
})(root);
console.log(`\n=== TREE: ${count} nodes captured to src/lib/__fixtures__/leif-tree.json ===`);
