// Copies the site's netplay (mrhakan.github.io games/netplay.js) into tests/vendor/ for the tests, and
// records its source commit and SHA-256 in tests/vendor/MANIFEST.json. The page itself loads the live
// file from the site (/games/netplay.js); this copy only pins what the tests run against. Refresh it
// after a netplay change on the site: `npm run sync:netplay -- ../mrhakan.github.io`.
import { createHash } from 'node:crypto';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';

export const VENDOR = 'tests/vendor/netplay.js';
export const MANIFEST = 'tests/vendor/MANIFEST.json';
export const sha256 = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');

if (import.meta.url === `file://${process.argv[1]}`) {
  const source = resolve(process.argv[2] ?? '../mrhakan.github.io');
  const commit = execFileSync('git', ['-C', source, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  // The commit recorded must be the file copied: not a copy with changes of its own.
  if (execFileSync('git', ['-C', source, 'status', '--porcelain', '--', 'games/netplay.js'], { encoding: 'utf8' }).trim()) {
    console.error(`games/netplay.js in ${source} has uncommitted changes: commit them, or sync from a clean tree.`);
    process.exit(1);
  }
  copyFileSync(resolve(source, 'games/netplay.js'), VENDOR);
  const manifest = { source: 'https://github.com/MrHakan/mrhakan.github.io', commit, files: { [VENDOR]: sha256(VENDOR) } };
  writeFileSync(MANIFEST, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Synced netplay from mrhakan.github.io ${commit.slice(0, 7)}.`);
}
