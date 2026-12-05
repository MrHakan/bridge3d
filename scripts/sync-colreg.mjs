// Copies the shared simulation modules from a colreg3d checkout into js/colreg/ and records
// their source commit and SHA-256 in js/colreg/MANIFEST.json. The copies are never edited
// here: change them in colreg3d and run this again (`npm run sync:colreg -- ../colreg3d`).
import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

export const SHARED = Object.freeze([
  'js/sim-core.js', 'js/navigation.js', 'js/encounter.js', 'js/imazu.js', 'js/domain.js', 'js/debrief.js',
  'js/sim-world.js', 'js/ship-models.js', 'js/lights.js', 'js/scene.js', 'data/colreg-rules.json'
]);

export const target = (file) => (file.startsWith('js/') ? `js/colreg/${file.slice(3)}` : file);
export const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

if (import.meta.url === `file://${process.argv[1]}`) {
  const source = resolve(process.argv[2] ?? '../colreg3d');
  const commit = execFileSync('git', ['-C', source, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const files = {};
  for (const file of SHARED) {
    copyFileSync(resolve(source, file), target(file));
    files[target(file)] = sha256(target(file));
  }
  writeFileSync('js/colreg/MANIFEST.json', `${JSON.stringify({ source: 'https://github.com/MrHakan/colreg3d', commit, files }, null, 2)}\n`);
  console.log(`Synced ${SHARED.length} files from colreg3d ${commit.slice(0, 7)}.`);
}
