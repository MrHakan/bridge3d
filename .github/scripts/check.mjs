// Syntax-checks every module and verifies that the shared colreg3d copies are unedited.
import { readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { sha256 } from '../../scripts/sync-colreg.mjs';

const dirs = ['js', 'js/chart', 'js/areas', 'js/colreg', 'js/gmdss', 'js/net', 'tests', 'scripts', '.github/scripts'];
const files = ['sw.js', ...dirs.flatMap((d) => readdirSync(d).filter((n) => /\.m?js$/.test(n)).map((n) => `${d}/${n}`))];
for (const file of files) {
  const r = spawnSync(process.execPath, ['--check', file], { stdio: 'inherit' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}
const manifest = JSON.parse(readFileSync('js/colreg/MANIFEST.json', 'utf8'));
const drift = Object.entries(manifest.files).filter(([path, hash]) => sha256(path) !== hash);
if (drift.length) {
  console.error(`Shared colreg3d files were edited here: ${drift.map(([p]) => p).join(', ')}.\nChange them in colreg3d and run npm run sync:colreg.`);
  process.exit(1);
}
console.log(`Syntax checked ${files.length} modules; ${Object.keys(manifest.files).length} shared files match colreg3d ${manifest.commit.slice(0, 7)}.`);
