/* ==========================================================================
   Bridge 3D — what stands on the land (no DOM, no three.js)
   --------------------------------------------------------------------------
   Homes, works and woods as OpenStreetMap has them, in cells of 100 m within
   a few kilometres of the water (data/areas/<id>-cover.json, built by
   scripts/build-cover.mjs), and the buildings and trees the 3D window lays
   on them (js/cover3d.js). Scenery only: no rule, radar echo or sight line
   of the exercise asks for it.

   Navigation coordinates (e, n) map to the scene as x = −e, z = n.
   ========================================================================== */

import { mulberry32, valueNoise } from './colreg/sim-core.js';
import { againstQuay } from './berths.js';

export const HOMES = 1, WORKS = 2, WOODS = 3;

/** The raster out of its file: `cells` row by row from the south-west, `at` what stands at a place (0 outside it). */
export function decodeCover({ e0, n0, step, cols, rows, runs }) {
  const cells = new Uint8Array(cols * rows);
  let c = 0;
  for (let i = 0; i < runs.length; i += 2) { cells.fill(runs[i], c, c + runs[i + 1]); c += runs[i + 1]; }
  if (c !== cells.length) throw new Error(`Land cover has ${c} cells for ${cols}×${rows}`);
  return {
    e0, n0, step, cols, rows, cells,
    at(e, n) {
      const i = Math.floor((e - e0) / step), j = Math.floor((n - n0) / step);
      return i < 0 || j < 0 || i >= cols || j >= rows ? 0 : cells[j * cols + i];
    }
  };
}

/** An area's land cover, or null: an area without one, or a file that does not come, has bare hills. */
export async function loadCover(id, { base = 'data/areas/', fetchImpl = globalThis.fetch } = {}) {
  try {
    const res = await fetchImpl(`${base}${id}-cover.json`);
    return res.ok ? decodeCover(await res.json()) : null;
  } catch {
    return null;
  }
}

const TILES = [0xa4472d, 0xb35a36, 0x8f3b26, 0x9c5a3c];
/**
 * An area's buildings: storeys from–to, the share under a pitched roof, of towers (12 to 24 storeys), and the
 * walls' and roofs' colours. Exercise scenery, not surveyed.
 */
const TOWNS = {
  istanbul: { storeys: [3, 7], pitched: 0.45, towers: 0.012, walls: [0xd9cdb8, 0xe3d8c6, 0xcdb79a, 0xd6c0a4, 0xc4bcb0, 0xdccbb0, 0xc7a88c, 0xb9bdba], roofs: TILES },
  izmit: { storeys: [3, 7], pitched: 0.4, towers: 0.006, walls: [0xd9cdb8, 0xe3d8c6, 0xcdb79a, 0xc4bcb0, 0xc7a88c], roofs: TILES },
  canakkale: { storeys: [2, 5], pitched: 0.6, towers: 0, walls: [0xe0d6c4, 0xe6dccb, 0xcdb79a, 0xcfc6b8], roofs: TILES },
  gibraltar: { storeys: [2, 6], pitched: 0.35, towers: 0.004, walls: [0xe9e4da, 0xe6dcc8, 0xe0d2b4, 0xd8cdbb], roofs: TILES },
  dover: { storeys: [2, 3], pitched: 0.92, towers: 0.002, walls: [0xa5694f, 0xb27a5e, 0xd9d2c4, 0xc9bda8, 0x96604a], roofs: [0x5a4a44, 0x6b4a3c, 0x4e4b4a, 0x7a4b38] },
  singapore: { storeys: [6, 16], pitched: 0.05, towers: 0.12, walls: [0xe2e0da, 0xd5d8da, 0xe6dfd2, 0xc9cdd0], roofs: TILES },
  zhoushan: { storeys: [2, 6], pitched: 0.35, towers: 0.03, walls: [0xd8d6d0, 0xe2ded6, 0xc9c6be, 0xd3cbbd], roofs: [0x565a5e, 0x6b4a3c, 0x48525c] },
  suez: { storeys: [2, 6], pitched: 0, towers: 0, walls: [0xd2bd98, 0xc9b28c, 0xdccaa8, 0xbfa37d], roofs: TILES }
};
const SHEDS = [0xb9bfc2, 0xa7afb4, 0xc8c4bb, 0x9aa7ae, 0xb0a99c];
const CROWNS = {
  default: [0x33502a, 0x2b4524, 0x3d5a2e, 0x27401f], canakkale: [0x3a5030, 0x334829, 0x465a35], gibraltar: [0x3f5232, 0x48573a, 0x36482b],
  dover: [0x3d5a2c, 0x476633, 0x34502a], singapore: [0x24481f, 0x2c5525, 0x1f3f1c], zhoushan: [0x2d4d29, 0x355730, 0x284523]
};

/** The square of the culling grid (js/cull3d.js) the instances are packed by (m). */
export const COVER_CELL = 1200;
/** Buildings and trees to a cell of the raster: near her, and the fewer and larger ones that stand for them farther off. */
const DENSITY = {
  full: { homes: 8, works: 2, woods: 9, farHomes: 2, farWorks: 1, farWoods: 2 },
  lite: { homes: 4, works: 1, woods: 3, farHomes: 1, farWorks: 1, farWoods: 1 }
};
/** At most so many buildings, and trees, in all near her and far: an area with more ground has fewer to a cell. */
const MOST_HOMES = { full: [80000, 24000], lite: [36000, 6000] };
const MOST_TREES = { full: [90000, 24000], lite: [16000, 9000] };
/** A building against its true size, near her and far, and a crown's radius (m), so that they cover the like share of the ground however few there are. */
const SIZE = { full: [1, 1.9], lite: [1.4, 2.5] };
const CROWN = { full: [12, 24], lite: [20, 32] };

/** Packs instances as they come, for `addPacked`: a turn about the vertical, a size, a place and a colour. */
function packer() {
  const matrices = [], colours = [], runs = [];
  let run = null;
  return {
    open(x, z) { run = { x, z, from: matrices.length / 16, n: 0, y0: Infinity, y1: -Infinity }; },
    put(x, y, z, turn, sx, sy, sz, hex, shade) {
      const c = Math.cos(turn), s = Math.sin(turn);
      matrices.push(sx * c, 0, -sx * s, 0, 0, sy, 0, 0, sz * s, 0, sz * c, 0, x, y, z, 1);
      // Colours are given in sRGB; instance colours are linear.
      for (const k of [16, 8, 0]) colours.push((((hex >> k) & 255) / 255 * shade) ** 2.2);
      run.n++;
      run.y0 = Math.min(run.y0, y);
      run.y1 = Math.max(run.y1, y + sy);
    },
    close() { if (run.n) runs.push(run); },
    get done() { return { matrices: new Float32Array(matrices), colours: new Float32Array(colours), runs }; }
  };
}

/**
 * The buildings and trees of an area: `near` her in full, `far` off fewer and larger, each as packed `walls`,
 * `roofs` and `crowns` for js/cull3d.js. Homes stand along the slope, as streets do; nothing stands in the water,
 * on a berth's quay or over a light. The same every time for an area.
 * @param {(e:number, n:number) => number} groundAt the 3D ground's height
 * @param {{ houses?: number[] }} opts `houses`: e and n of those the area has already, left standing free
 */
export function layCover(area, cover, groundAt, { lite = false, houses = [] } = {}) {
  const town = TOWNS[area.id] ?? TOWNS.canakkale, crownsOf = CROWNS[area.id] ?? CROWNS.default;
  const chart = area.chart, berths = chart.berths ?? [];
  const rng = mulberry32(0xc07e5 + area.id.length * 7919);
  const pick = (list) => list[Math.floor(rng() * list.length) % list.length];
  const fx = lite ? 'lite' : 'full', D = DENSITY[fx];
  const { cells, cols, rows, step, e0, n0 } = cover;
  const sum = [0, 0, 0, 0];
  for (const kind of cells) sum[kind]++;
  /** How many stand in a cell of each kind, near her (0) and far (1). */
  const most = (list, at, kind, each) => Math.min(each, list[fx][at] / Math.max(1, sum[kind]));
  const counts = [0, 1].map((at) => [0, most(MOST_HOMES, at, HOMES, at ? D.farHomes : D.homes), at ? D.farWorks : D.works, most(MOST_TREES, at, WOODS, at ? D.farWoods : D.woods)]);
  // A light, a beacon or a landmark is seen from the sea: nothing within 50 m of it.
  const kept = new Set();
  for (const mark of [...(chart.lights ?? []), ...(chart.beacons ?? []), ...(chart.landmarks ?? [])]) {
    const i = Math.round(mark.e / 50), j = Math.round(mark.n / 50);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) kept.add((i + a) * 100003 + j + b);
  }
  const plots = new Set();
  for (let k = 0; k < houses.length; k += 2) {
    const i = Math.floor(houses[k] / 14), j = Math.floor(houses[k + 1] / 14);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) plots.add((i + a) * 100003 + j + b);
  }
  const free = (e, n) => {
    if (plots.has(Math.floor(e / 14) * 100003 + Math.floor(n / 14))) return false;
    if (kept.has(Math.round(e / 50) * 100003 + Math.round(n / 50))) return false;
    for (const b of berths) { const q = againstQuay(b, e, n); if (q.along > -60 && q.along < q.L + 60 && q.off > -140 && q.off < 60) return false; }
    return true;
  };
  const near = { walls: packer(), roofs: packer(), crowns: packer() }, far = { walls: packer(), roofs: packer(), crowns: packer() };

  function building(out, e, n, kind, size, turn, steep) {
    const h = groundAt(e, n);
    if (!(h > 1.2) || !free(e, n)) return;
    const works = kind === WORKS;
    const w = (works ? 28 + 34 * rng() : 15 + 15 * rng()) * size, d = (works ? 18 + 20 * rng() : 11 + 6 * rng()) * size;
    const tower = !works && rng() < town.towers;
    // Taller blocks keep together, as districts do.
    const k = Math.min(1, Math.max(0, valueNoise(e / 900 + 5, n / 900) * 0.6 + 0.5 + (rng() - 0.5) * 0.5));
    const storeys = tower ? 12 + Math.floor(rng() * 13) : works ? 2 + Math.floor(rng() * 3) : town.storeys[0] + Math.round(k * (town.storeys[1] - town.storeys[0]));
    const H = storeys * (works ? 3.6 : 3.1) + 0.6;
    // Down past the lowest of its corners, so that no wall hangs over a slope.
    const foot = Math.min(steep * (w + d) * 0.7, 12) + 1.2;
    const x = -e, shade = 0.86 + 0.2 * rng();
    out.walls.put(x, h - foot, n, turn, w, H + foot, d, pick(works ? SHEDS : town.walls), shade);
    if (!works && !tower && rng() < town.pitched) out.roofs.put(x, h + H - 0.05, n, turn, w * 1.06, Math.min(w, d) * 0.34, d * 1.08, pick(town.roofs), shade);
  }
  function crown(out, e, n, r) {
    const h = groundAt(e, n);
    if (!(h > 1) || !free(e, n)) return;
    const s = r * (0.75 + 0.5 * rng());
    out.crowns.put(-e, h - 0.2 * s, n, rng() * Math.PI, s, s * (0.75 + 0.35 * rng()), s * (0.85 + 0.3 * rng()), pick(crownsOf), 0.8 + 0.4 * rng());
  }

  // By the squares of the culling grid, so each square's instances lie together.
  const squares = new Map();
  for (let j = 0, c = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++, c++) {
      if (!cells[c]) continue;
      const x = -(e0 + (i + 0.5) * step), z = n0 + (j + 0.5) * step;
      const key = `${Math.floor(x / COVER_CELL)},${Math.floor(z / COVER_CELL)}`;
      (squares.get(key) ?? squares.set(key, []).get(key)).push(c);
    }
  }
  const whole = (v) => Math.floor(v) + (rng() < v % 1 ? 1 : 0);
  for (const list of squares.values()) {
    const mid = list[0], x = -(e0 + ((mid % cols) + 0.5) * step), z = n0 + (Math.floor(mid / cols) + 0.5) * step;
    for (const out of [near, far]) for (const p of Object.values(out)) p.open(x, z);
    for (const c of list) {
      const e1 = e0 + ((c % cols) + 0.5) * step, n1 = n0 + (Math.floor(c / cols) + 0.5) * step, kind = cells[c];
      // Its streets run along the slope, or on flat ground the way they do round about.
      const ge = groundAt(e1 + 50, n1) - groundAt(e1 - 50, n1), gn = groundAt(e1, n1 + 50) - groundAt(e1, n1 - 50), steep = Math.hypot(ge, gn) / 100;
      if (kind !== WOODS && steep > 0.6) continue;
      const turn = steep > 0.03 ? Math.atan2(-ge, gn) : valueNoise(e1 / 700, n1 / 700) * Math.PI;
      const c1 = Math.cos(turn), s1 = Math.sin(turn);
      for (const [out, at] of [[near, 0], [far, 1]]) {
        const count = whole(counts[at][kind]);
        // In rows along the street, three to a row at most.
        const across = Math.min(3, count), down = Math.ceil(count / Math.max(1, across)), loose = kind === WOODS || at ? 0.9 : 0.25;
        for (let i = 0; i < count; i++) {
          const u = (((i % across) + 0.5 + (rng() - 0.5) * loose) / across - 0.5) * step;
          const v = ((Math.floor(i / across) + 0.5 + (rng() - 0.5) * loose) / down - 0.5) * step;
          // Along the wall: x = −e, so a turn of the box is one the other way in e and n.
          const e = e1 - (u * c1 + v * s1), n = n1 - u * s1 + v * c1;
          if (kind === WOODS) crown(out, e, n, CROWN[fx][at]);
          else building(out, e, n, kind, SIZE[fx][at] * (at && kind === WORKS ? 0.7 : 1), turn, steep);
        }
      }
    }
    for (const out of [near, far]) for (const p of Object.values(out)) p.close();
  }
  const done = (out) => ({ walls: out.walls.done, roofs: out.roofs.done, crowns: out.crowns.done });
  return { near: done(near), far: done(far) };
}
