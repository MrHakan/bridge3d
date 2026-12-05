// Offline shell: every module the app can load is precached, versions agree, no third-party URLs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { dirname, join, normalize } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), 'utf8');
const sw = read('sw.js');
const shell = [...sw.matchAll(/'\.\/([^']*)'/g)].map((m) => m[1]);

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

test('the service worker precaches every reachable module and data file', () => {
  for (const file of reachable('js/main.js')) assert.ok(shell.includes(file), `${file} missing from sw.js APP_SHELL`);
  for (const f of readdirSync(join(root, 'data/areas'))) assert.ok(shell.includes(`data/areas/${f}`), `data/areas/${f} not precached`);
  for (const f of shell.filter(Boolean)) assert.ok(existsSync(join(root, f)), `precached ${f} does not exist`);
});

test('one version everywhere', () => {
  const pkg = JSON.parse(read('package.json')).version;
  assert.equal(sw.match(/APP_VERSION = '([^']+)'/)[1], pkg);
  assert.equal(read('js/main.js').match(/APP_VERSION = '([^']+)'/)[1], pkg);
  assert.match(read('index.html'), new RegExp(`v${pkg.replace(/\./g, '\\.')}<`));
});

test('no absolute third-party URLs in the shipped app', () => {
  for (const f of ['index.html', 'sw.js', 'manifest.json', ...shell.filter((p) => p.endsWith('.js') && p.startsWith('js/') && !p.startsWith('js/colreg/'))]) {
    assert.doesNotMatch(read(f), /\b(?:src|href)=["']https?:|fetch\(\s*['"]https?:|import\s[^;]*['"]https?:/, f);
  }
});
