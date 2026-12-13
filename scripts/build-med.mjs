// Builds the Mediterranean folio (js/areas/med.js) into data/med/:
//
//   node scripts/build-med.mjs --src ~/Projects/_work/bridge3d/src-med
//
// The sources come from scripts/fetch-med.sh: GEBCO_2026 at 15 arc-seconds, one degree of latitude per
// file, and the coast's lights from OpenStreetMap. The folio is the sea reached from the middle of the
// basin without crossing its three limits (the meridian of 6°W west of Gibraltar, the Dardanelles'
// entrance and Port Said), and the land beside it. Out of it:
//
//   manifest.json      the box, the basin's frame, the tiles, the files and the attribution
//   overview.bin       heights at 1′ (the highest of each 4 × 4 block of cells), the whole box
//   folio.bin          1′ cells in the folio (its water and the land within some 5 km of it)
//   t/<row>-<col>.bin  heights at 15″ for each degree square with coast or water under 500 m
//   lights.json        the lights of 10 nm and more round the folio, in latitude and longitude
//
// Heights are metres (negative under water), coarser away from the coast (`quantise`), each grid
// predicted from its west, south and south-west neighbours and deflated (raw): `unpack` in
// js/areas/med.js reverses it. Depths are GEBCO's, interpolated: approximate, never for navigation.
import { readFileSync, writeFileSync, mkdirSync, rmSync, renameSync } from 'node:fs';
import { resolve } from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { readGebcoAscii } from './gebco.mjs';
import { lightCharacter } from './build-areas.mjs';
import { MED_BOX, MED_LIMITS, packGrid } from '../js/areas/med.js';

// Built into a staging folder beside data/med, which replaces it only once the whole build is written:
// a build that fails leaves the folio as it was.
const DEST = resolve('data/med'), OUT = resolve('data/.med-build');
const { lat0: LAT0, lon0: LON0, rows: TR, cols: TC, cells: C, overview: OV } = MED_BOX;
const W = TC * C, H = TR * C;

/** Coarser steps away from the coast, where nothing reads them closely: land over 30 m to 4 m, deep water to 5 and 20 m. */
export const quantise = (v) => (v >= 0 ? (v < 30 ? v : Math.round(v / 4) * 4) : v > -100 ? v : v > -500 ? Math.round(v / 5) * 5 : Math.round(v / 20) * 20);

function readHeights(src) {
  const grid = new Int16Array(W * H);   // row 0 is the south edge
  for (let b = 0; b < TR; b++) {
    const g = readGebcoAscii(readFileSync(`${src}/gebco-${LAT0 + b}.ascii`, 'utf8'));
    if (g.width !== W || g.height !== C) throw new Error(`gebco-${LAT0 + b}: ${g.width}×${g.height}, not ${W}×${C}`);
    if (Math.abs(g.bbox[0] - (LAT0 + b)) > 1e-6 || Math.abs(g.bbox[1] - LON0) > 1e-6) throw new Error(`gebco-${LAT0 + b}: box ${g.bbox}`);
    for (let j = 0; j < C; j++) for (let i = 0; i < W; i++) grid[(b * C + j) * W + i] = quantise(Math.round(g.data[(C - 1 - j) * W + i]));
  }
  return grid;
}

const cellOf = (lat, lon) => [Math.floor((lat - LAT0) * C), Math.floor((lon - LON0) * C)];

/** The folio's water: flooded from the middle of the basin, never across a limit. */
function floodFolio(grid) {
  const wall = new Uint8Array(W * H);
  for (const { from: a, to: b } of MED_LIMITS) {
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * C * 3);
    for (let k = 0; k <= steps; k++) {
      const t = k / steps, [j, i] = cellOf(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) wall[(j + dj) * W + i + di] = 1;
    }
  }
  const folio = new Uint8Array(W * H), stack = new Int32Array(W * H);
  let sp = 0;
  const [sj, si] = cellOf(MED_BOX.seed[0], MED_BOX.seed[1]);
  folio[sj * W + si] = 1; stack[sp++] = sj * W + si;
  while (sp) {
    const k = stack[--sp], j = (k / W) | 0, i = k - j * W;
    for (const [dj, di] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const jj = j + dj, ii = i + di;
      if (jj < 0 || jj >= H || ii < 0 || ii >= W) throw new Error(`The folio's water reaches the box's edge at ${LAT0 + jj / C}, ${LON0 + ii / C}`);
      const q = jj * W + ii;
      if (folio[q] || wall[q] || grid[q] >= 0) continue;
      folio[q] = 1; stack[sp++] = q;
    }
  }
  return folio;
}

/** A tile's heights, with the next tile's first row and column (the box's edge repeats its own): bilinear across seams. */
function tileHeights(grid, r, c) {
  const n = C + 1, out = new Int16Array(n * n);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) out[j * n + i] = grid[Math.min(H - 1, r * C + j) * W + Math.min(W - 1, c * C + i)];
  return out;
}

function build(src) {
  const t0 = Date.now();
  const grid = readHeights(src);
  const folio = floodFolio(grid);
  rmSync(OUT, { recursive: true, force: true });
  mkdirSync(`${OUT}/t`, { recursive: true });
  const meta = JSON.parse(readFileSync(`${src}/meta.json`, 'utf8'));
  if (!meta.fetched) throw new Error('build-med: the sources\' meta.json has no fetch date (an unfinished fetch-med.sh)');
  // Tiles: every degree square with land and folio water, or folio water under 500 m.
  const tiles = [];
  let tileBytes = 0;
  for (let r = 0; r < TR; r++) {
    for (let c = 0; c < TC; c++) {
      let water = 0, land = 0, shoal = Infinity;
      for (let j = r * C; j < r * C + C; j++) {
        for (let i = c * C; i < c * C + C; i++) {
          const k = j * W + i;
          if (folio[k]) { water++; shoal = Math.min(shoal, -grid[k]); }
          if (grid[k] >= 0) land++;
        }
      }
      if (!water || (!land && shoal > 500)) continue;
      const bytes = deflateRawSync(packGrid(tileHeights(grid, r, c), C + 1, C + 1), { level: 9 });
      writeFileSync(`${OUT}/t/${r}-${c}.bin`, bytes);
      tiles.push([r, c]);
      tileBytes += bytes.length;
    }
  }
  // The overview: each 1′ cell the highest of its 4 × 4 (the shoalest water, the highest land).
  const k4 = C / OV, ow = TC * OV, oh = TR * OV;
  const over = new Int16Array(ow * oh), cover = new Uint8Array(ow * oh);
  for (let J = 0; J < oh; J++) {
    for (let I = 0; I < ow; I++) {
      let top = -32768, f = 0;
      for (let j = J * k4; j < J * k4 + k4; j++) for (let i = I * k4; i < I * k4 + k4; i++) { top = Math.max(top, grid[j * W + i]); f |= folio[j * W + i]; }
      over[J * ow + I] = top; cover[J * ow + I] = f;
    }
  }
  // The folio covers its water and the land within 3 cells (about 5 km) of it: a ship ashore is on the chart.
  const water = cover.slice();
  const REACH = 3;
  for (let J = 0; J < oh; J++) {
    for (let I = 0; I < ow; I++) {
      if (water[J * ow + I] || over[J * ow + I] < 0) continue;
      search: for (let dj = -REACH; dj <= REACH; dj++) {
        for (let di = -REACH; di <= REACH; di++) {
          const jj = J + dj, ii = I + di;
          if (jj >= 0 && jj < oh && ii >= 0 && ii < ow && water[jj * ow + ii]) { cover[J * ow + I] = 1; break search; }
        }
      }
    }
  }
  // Away from the folio the overview is only land or sea: no one reads it there but the start chart.
  const AWAY = 2;
  for (let J = 0; J < oh; J++) {
    for (let I = 0; I < ow; I++) {
      let near = false;
      for (let dj = -AWAY; dj <= AWAY && !near; dj++) {
        for (let di = -AWAY; di <= AWAY; di++) {
          const jj = J + dj, ii = I + di;
          if (jj >= 0 && jj < oh && ii >= 0 && ii < ow && cover[jj * ow + ii]) { near = true; break; }
        }
      }
      if (!near) over[J * ow + I] = over[J * ow + I] >= 0 ? 50 : -1000;
    }
  }
  const overBytes = deflateRawSync(packGrid(over, ow, oh), { level: 9 });
  const coverBytes = deflateRawSync(Buffer.from(cover.buffer), { level: 9 });
  // The basin's water's extent: [west, south, east, north] (deg), whole minutes.
  let fw = Infinity, fs = Infinity, fe = -Infinity, fn = -Infinity;
  for (let J = 0; J < oh; J++) {
    for (let I = 0; I < ow; I++) {
      if (!water[J * ow + I]) continue;
      fw = Math.min(fw, I); fe = Math.max(fe, I + 1); fs = Math.min(fs, J); fn = Math.max(fn, J + 1);
    }
  }
  const frame = [LON0 + fw / OV, LAT0 + fs / OV, LON0 + fe / OV, LAT0 + fn / OV].map((v) => Math.round(v * 1e4) / 1e4);
  writeFileSync(`${OUT}/overview.bin`, overBytes);
  writeFileSync(`${OUT}/folio.bin`, coverBytes);
  const covered = (lat, lon) => {
    const J = Math.floor((lat - LAT0) * OV), I = Math.floor((lon - LON0) * OV);
    return J >= 0 && J < oh && I >= 0 && I < ow && cover[J * ow + I] === 1;
  };
  // Lights of 10 nm and more on the folio's coasts: the landfall and coasting lights.
  const osm = JSON.parse(readFileSync(`${src}/lights.json`, 'utf8'));
  if (!Array.isArray(osm.elements) || !osm.elements.length || osm.remark) throw new Error(`med: lights.json is not a whole answer${osm.remark ? `: ${osm.remark}` : ''}`);
  const lights = [], dropped = [];
  const seen = new Set();
  for (const el of osm.elements) {
    const t = el.tags ?? {}, type = t['seamark:type'];
    if (!['light_major', 'light_minor'].includes(type) || !covered(el.lat, el.lon)) continue;
    // A sector is one with both its bearings given: a directional record without them is left out (and
    // reported), never made a light all round; one all round (no bearings at all) is the light itself.
    // An indexed record with no bearings is the light all round only where it is the only kind: alone, or
    // its fellows the same character and colour. With sectors beside it, or another all round different
    // (a red and a green with no bearings), which is which is not known: left out (and reported).
    const sectors = [], bare = [];
    let partial = false;
    for (let s = 1; t[`seamark:light:${s}:character`]; s++) {
      const c = lightCharacter(t, `seamark:light:${s}:`);
      if (!c) continue;
      const a = t[`seamark:light:${s}:sector_start`], b = t[`seamark:light:${s}:sector_end`];
      const from = Number(a), to = Number(b);
      if (a === undefined && b === undefined) { bare.push(c); continue; }
      if (a === undefined || b === undefined || a.trim() === '' || b.trim() === '' || !Number.isFinite(from) || !Number.isFinite(to)) { partial = true; continue; }
      sectors.push({ ...c, from, to });
    }
    const same = bare.every((c) => c.chart === bare[0].chart && c.colour === bare[0].colour);
    const ambiguous = bare.length > 0 && (sectors.length > 0 || !same);
    const allRound = bare.length && !ambiguous ? bare[0] : null;
    if (partial || ambiguous) dropped.push(`${t['seamark:name'] ?? t.name ?? el.id} (${el.lat.toFixed(5)}, ${el.lon.toFixed(5)})`);
    const top = lightCharacter(t);
    if (ambiguous && !top && !sectors.length) continue;
    const light = top ?? allRound ?? (sectors.length ? { ...sectors[0], range: null } : null);
    if (!light) continue;
    const range = Math.max(light.range ?? 0, ...sectors.map((s) => s.range ?? 0));
    if (range < 10) continue;
    if (sectors.length) {
      light.sectors = sectors.map(({ chart, colour, range: r, from, to, sequence }) => ({ chart, colour, range: r, from, to, ...(sequence ? { sequence } : {}) }));
      light.height ??= sectors[0].height;
      delete light.from; delete light.to;
    }
    const key = `${el.lat.toFixed(4)},${el.lon.toFixed(4)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    lights.push({ name: t['seamark:name'] ?? t.name ?? null, lat: Number(el.lat.toFixed(5)), lon: Number(el.lon.toFixed(5)), ...light,
      sectors: light.sectors ?? [], major: type === 'light_major', reference: t['seamark:light:reference'] ?? null, structure: 'lighthouse' });
  }
  lights.sort((a, b) => a.lat - b.lat || a.lon - b.lon);
  writeFileSync(`${OUT}/lights.json`, JSON.stringify(lights));
  const manifest = {
    version: 1, fetched: meta.fetched,
    box: { lat0: LAT0, lon0: LON0, rows: TR, cols: TC, cells: C, overview: OV }, frame,
    tiles, files: { overview: 'overview.bin', folio: 'folio.bin', tile: 't/{r}-{c}.bin', lights: 'lights.json' },
    attribution: [
      'Depths and land heights: GEBCO Compilation Group (2026) GEBCO 2026 Grid (doi:10.5285/4f68d5c7-45eb-f999-e063-7086abc036fa).',
      'Lights: © OpenStreetMap contributors, ODbL 1.0 (openstreetmap.org/copyright).',
      'Depths from GEBCO_2026\'s 15″ cells (some 460 m), interpolated; the coast is where they turn to land.'
    ]
  };
  writeFileSync(`${OUT}/manifest.json`, `${JSON.stringify(manifest)}\n`);
  // Swapped in whole: the old folio set aside, the new renamed into its place, the old back if that fails.
  const OLD = `${DEST}.old`;
  rmSync(OLD, { recursive: true, force: true });
  let had = false;
  try { renameSync(DEST, OLD); had = true; } catch (err) { if (err.code !== 'ENOENT') throw err; }
  try {
    renameSync(OUT, DEST);
  } catch (err) {
    if (had) renameSync(OLD, DEST);
    throw err;
  }
  rmSync(OLD, { recursive: true, force: true });
  if (dropped.length) console.log(`med: records without both bearings, or all round but which is which unknown, left out of ${dropped.length} lights: ${dropped.join('; ')}`);
  const kb = (n) => `${(n / 1024).toFixed(0)} KB`;
  console.log(`med: ${tiles.length} tiles ${kb(tileBytes)}, overview ${ow}×${oh} ${kb(overBytes.length)}, folio ${kb(coverBytes.length)}, `
    + `${lights.length} lights ${kb(JSON.stringify(lights).length)}; ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const at = args.indexOf('--src');
  build(resolve(at >= 0 ? args[at + 1] : `${process.env.HOME}/Projects/_work/bridge3d/src-med`));
}
