// Offline shell: every module the app can load is precached, versions agree, no third-party URLs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { dirname, join, normalize } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), 'utf8');
const sw = read('sw.js');
// The worker's precache lists (APP_SHELL and the vendor files), not every path in sw.js.
const lists = [...sw.matchAll(/^const (?:APP_SHELL|VENDOR_ASSETS) = \[\n([\s\S]*?)^\];/gm)].map((m) => m[1]);
const shell = lists.flatMap((list) => [...list.matchAll(/'\.\/([^']*)'/g)].map((m) => m[1]));

function reachable(entry) {
  const seen = new Set();
  const walk = (file) => {
    if (seen.has(file)) return;
    seen.add(file);
    const src = read(file);
    for (const m of src.matchAll(/(?:import|export)\s[^'"]*?from\s+'(\.[^']+)'|import\(\s*'(\.[^']+)'\s*\)/g)) {
      walk(normalize(join(dirname(file), m[1] ?? m[2])));
    }
  };
  walk(entry);
  return [...seen];
}

test('the service worker precaches every reachable module, and the areas are cached on first use', () => {
  // The page starts at the loading screen's module, which starts the app.
  assert.match(read('index.html'), /<script type="module" src="\.\/js\/loader\.js"><\/script>/);
  const modules = reachable('js/loader.js');
  assert.ok(modules.includes('js/main.js'));
  for (const file of modules) assert.ok(shell.includes(file), `${file} missing from sw.js APP_SHELL`);
  for (const f of shell.filter(Boolean)) assert.ok(existsSync(join(root, f)), `precached ${f} does not exist`);
  // Every stylesheet the page links is precached.
  const sheets = [...read('index.html').matchAll(/<link\b[^>]*>/g)].map((m) => m[0]).filter((l) => /\brel=["']?stylesheet\b/.test(l));
  assert.ok(sheets.length >= 3, `${sheets.length} stylesheets`);
  for (const l of sheets) {
    const f = l.match(/\bhref=["']\.\/([^"']+)["']/)?.[1];
    assert.ok(f && shell.includes(f), `${l} missing from sw.js APP_SHELL`);
  }
});

test('the site is built with every file the service worker precaches (one missing fails its install: no update ever)', () => {
  const cp = read('.github/workflows/deploy.yml').match(/cp -R ([^\n]*) _site\//)?.[1].split(/\s+/);
  assert.ok(cp?.length, 'the site build copies its files');
  for (const f of shell.filter(Boolean)) assert.ok(cp.includes(f.split('/')[0]), `${f}: ${f.split('/')[0]} is not copied into the site (deploy.yml)`);
});

test('the areas are cached on first use, kept until their data changes', () => {
  const shell = [...sw.matchAll(/'\.\/([^']*)'/g)].map((m) => m[1]);
  // The start chart is in the shell; each area's chart and grid are not (they grow with every area).
  assert.ok(shell.includes('data/areas/previews.json'), 'the start chart is precached');
  const files = readdirSync(join(root, 'data/areas')).filter((f) => f !== 'previews.json').sort();
  for (const f of files) assert.ok(!shell.includes(`data/areas/${f}`), `data/areas/${f} is precached; areas are cached on first use`);
  // The areas cache is kept across app versions until the data changes: its version is the data's hash.
  // The Mediterranean's tiles (data/med/) are kept with them, fetched as she nears each, never precached.
  const med = ['manifest.json', 'overview.bin', 'folio.bin', 'lights.json', ...readdirSync(join(root, 'data/med/t')).sort().map((f) => `t/${f}`)];
  for (const f of med) assert.ok(!shell.includes(`data/med/${f}`), `data/med/${f} is precached; its tiles are fetched as she nears them`);
  const h = createHash('sha256');
  for (const f of files) h.update(`${f}\0`).update(readFileSync(join(root, 'data/areas', f)));
  for (const f of med) h.update(`med/${f}\0`).update(readFileSync(join(root, 'data/med', f)));
  const version = h.digest('hex').slice(0, 12);
  assert.equal(sw.match(/const AREAS_VERSION = '([0-9a-f]+)';/)?.[1], version, `the area data changed: set AREAS_VERSION in sw.js to '${version}'`);
});

test('the textured models: every manifest file is a GLB within its budget, shipped and cached on use', () => {
  const models = JSON.parse(read('models/manifest.json'));
  // Kept across app versions, the list too: a changed list has to have a new cache, or who has been here before goes on with the old one.
  const version = createHash('sha256').update(read('models/manifest.json')).digest('hex').slice(0, 12);
  assert.equal(sw.match(/const MODELS_VERSION = '([0-9a-f]+)';/)?.[1], version, `the model list changed: set MODELS_VERSION in sw.js to '${version}'`);
  // The standard set (Lite FX) and the HD one (full FX, models/hd/), each within its budget.
  const sets = {
    std: { budget: { ships: 1.2e6, bridge: 0.4e6, shore: 0.35e6 }, total: 18e6, file: (m) => [m.file, m.bytes] },
    hd: { budget: { ships: 1.8e6, bridge: 0.5e6, shore: 0.7e6 }, total: 20e6, file: (m) => [m.hd?.file, m.hd?.bytes] }
  };
  for (const [name, set] of Object.entries(sets)) {
    let total = 0;
    for (const m of models) {
      const [file, size] = set.file(m);
      assert.ok(file, `${m.key}: no ${name} file`);
      if (name === 'hd') assert.equal(file, m.file.replace(/^models\//, 'models/hd/'), file);
      const bytes = readFileSync(join(root, file));
      assert.equal(bytes.subarray(0, 4).toString('latin1'), 'glTF', file);
      assert.equal(bytes.length, size, file);
      assert.ok(bytes.length <= set.budget[m.group], `${file}: ${bytes.length} B`);
      assert.doesNotMatch(bytes.toString('latin1'), /https?:\/\/|KHR_draco|EXT_meshopt/, file);
      total += bytes.length;
    }
    assert.ok(total <= set.total, `${total} B of ${name} models`);
  }
  // A cleaned deck comes with the profile its gear is laid along.
  for (const m of models.filter((x) => x.deck)) {
    assert.ok(m.deck.from < m.deck.to && m.deck.profile.length > 10, m.key);
    for (const [z, y, h] of m.deck.profile) assert.ok(z >= m.deck.from && z <= m.deck.to && y > 0 && h > 0 && h <= m.widthM / 2 + 0.2, `${m.key} deck ${z}`);
  }
  const keys = new Set(models.map((m) => m.key));
  const types = [...read('js/colreg/sim-core.js').matchAll(/^  (\w+): \{ label: '[^']*', L: \[/gm)].map((m) => m[1]);
  assert.ok(types.length >= 13);
  for (const t of types) assert.ok(keys.has(t), `no model for ship type ${t}`);
  assert.match(read('.github/workflows/deploy.yml'), /cp -R [^\n]* models _site\//);
  assert.match(sw, /MODELS_ROOT/);
});

test('one version everywhere', () => {
  const pkg = JSON.parse(read('package.json')).version;
  assert.equal(sw.match(/APP_VERSION = '([^']+)'/)[1], pkg);
  assert.equal(read('js/main.js').match(/APP_VERSION = '([^']+)'/)[1], pkg);
  // The header's version is the page's (main.js holds its scripts to it before it starts), and the
  // loading screen's.
  const v = pkg.replace(/\./g, '\\.');
  assert.match(read('index.html'), new RegExp(`<h1 class="brand">Bridge 3D <span class="version">v${v}</span></h1>`));
  assert.match(read('index.html'), new RegExp(`<div class="boot-head"><span>[^<]*</span><span>v${v}</span></div>`));
});

// Outbound links a reader may follow in a new tab (nothing the app loads itself).
const OUTBOUND = Object.freeze(['https://buymeacoffee.com/mrhakan']);

test('no absolute third-party URLs in the shipped app', () => {
  const outbound = new RegExp(`<a href="(?:${OUTBOUND.map((u) => u.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')).join('|')})" target="_blank" rel="noopener">`, 'g');
  for (const f of ['index.html', 'sw.js', 'manifest.json', ...shell.filter((p) => p.endsWith('.js') && p.startsWith('js/') && !p.startsWith('js/colreg/'))]) {
    assert.doesNotMatch(read(f).replace(outbound, ''), /\b(?:src|href)=["']https?:|fetch\(\s*['"]https?:|import\s[^;]*['"]https?:/, f);
  }
  // Each outbound link opens in a new tab, without the opener.
  assert.equal((read('index.html').match(outbound) ?? []).length, OUTBOUND.length);
});
