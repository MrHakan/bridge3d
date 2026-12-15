/* ==========================================================================
   Bridge 3D — The Mediterranean: the whole basin as one sea
   --------------------------------------------------------------------------
   From the Strait of Gibraltar to Port Said and the Çanakkale Strait, on
   GEBCO's 15″ heights in one-degree tiles (scripts/build-med.mjs, data/med/)
   with the coast's lights from OpenStreetMap. A tile is fetched as she nears
   it; where one has not come yet the 1′ overview stands in for it, and its
   cells are each the highest of sixteen, so it is shoaler, never safer.

   The session's frame moves with her (js/rebase.js). The chart (land, depth
   areas, contours, soundings and lights) is drawn again in each frame from
   the tiles round her: `refresh` rebuilds `chart` in place and counts the
   rebuilds in `chart.rev`.

   The coast is where GEBCO's cells turn to land. They are some 460 m across,
   so a harbour, a breakwater or a narrow channel is not there. The passages
   and their waypoints are the exercise's own. Approximate; not for navigation.
   ========================================================================== */

import { metresPerDegree } from '../chart/geo.js';
import { rebaseFrame } from '../rebase.js';
import { OCEAN_SCENARIO } from './ocean.js';
import { ROUTE_GUIDE } from '../route.js';

const NM_M = 1852;

/** The tiles' box: its south-west corner (deg), rows and columns of one-degree tiles, 15″ cells to a degree, the overview's 1′ cells to a degree, and a point in the basin's open water. */
export const MED_BOX = Object.freeze({ lat0: 30, lon0: -6.5, rows: 16, cols: 43, cells: 240, overview: 60, seed: Object.freeze([35, 18]) });

/** Where the basin's water ends (lat, lon): the chart covers the water reached from the basin without crossing these. */
export const MED_LIMITS = Object.freeze([
  Object.freeze({ name: 'the meridian of 6°W', from: Object.freeze([35.3, -6.0]), to: Object.freeze([36.6, -6.0]) }),
  Object.freeze({ name: 'the Çanakkale Strait\'s entrance', from: Object.freeze([40.10, 26.16]), to: Object.freeze([39.95, 26.24]) }),
  Object.freeze({ name: 'Port Said', from: Object.freeze([31.10, 31.85]), to: Object.freeze([31.10, 32.60]) })
]);

/** The depth contours drawn (m). */
export const MED_LEVELS = Object.freeze([2, 5, 10, 20, 30, 50, 100, 200]);

/**
 * The exercise's guide: tiles fetched this many either side of the frame's (`near`), the overview's coast
 * drawn this many (`far`), and at most `keep` tiles held beyond those wanted now; contours simplified to this
 * share of a cell; a sounding every `soundEvery` cells; the shallowest water an encounter's ship is sent
 * through (m) and how far her route is looked along (m); and how long a voyage's start waits for its tiles
 * (`tileWaitMs`: one that comes later is drawn when it comes).
 */
export const MED_GUIDE = Object.freeze({ near: 1, far: 4, keep: 16, simplify: 0.2, soundEvery: 6, trafficDepth: 15, routeM: 60000, terrainM: 40000, terrainStep: 250, tileWaitMs: 8000, tileExpireMs: 30000 });

/**
 * The passage plan's guide (js/route.js `ROUTE_GUIDE`): an open-sea passage's cross-track limits, a mile
 * down to a cable, and its check every 400 m (the tiles' cells are some 460 m).
 */
export const MED_ROUTE_GUIDE = Object.freeze({ ...ROUTE_GUIDE, xtdM: NM_M, radiusM: 1500, checkStepM: 400, xtdSteps: Object.freeze([NM_M, NM_M / 2, NM_M / 4, NM_M / 10]) });

const NM = 1852;
const RAD = Math.PI / 180;
const { lat0: LAT0, lon0: LON0, rows: TR, cols: TC, cells: C, overview: OV } = MED_BOX;
const N = C + 1;                 // a tile's samples a side: its own and the next tile's first
const W = TC * C, H = TR * C;    // the 15″ samples of the box
const OW = TC * OV, OH = TR * OV;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * The voyages: a start (lat, lon, heading) and, for a passage, its waypoints (the exercise's, round the
 * capes and islands at some miles off). Free sailing has none: she goes where she likes.
 */
export const MED_VOYAGES = Object.freeze([
  { id: 'gibraltar-portsaid', label: 'Passage: Gibraltar to Port Said', start: [36.0, -5.25, 75],
    route: [[36.0, -5.25], [36.55, -2.0], [37.4, 3.0], [37.75, 8.0], [37.55, 10.8], [37.2, 11.9], [35.6, 14.3], [34.45, 24.1], [31.55, 32.3]] },
  { id: 'gibraltar-canakkale', label: 'Passage: Gibraltar to the Çanakkale Strait', start: [36.0, -5.25, 75],
    route: [[36.0, -5.25], [36.55, -2.0], [37.4, 3.0], [37.75, 8.0], [37.55, 10.8], [37.2, 11.9], [36.75, 12.6], [36.3, 15.4], [36.1, 22.45], [36.0, 23.15], [36.5, 23.4], [37.0, 23.75], [37.45, 24.15], [37.68, 24.2], [37.8, 24.35], [37.97, 24.64], [38.12, 24.78], [39.3, 25.4], [39.75, 25.75], [39.98, 26.02]] },
  { id: 'free-gibraltar', label: 'Free sailing from the Strait of Gibraltar', start: [36.0, -5.25, 75], route: null },
  { id: 'free-marseille', label: 'Free sailing off Marseille', start: [43.12, 5.25, 150], route: null },
  { id: 'free-malta', label: 'Free sailing off Malta', start: [36.0, 14.65, 90], route: null },
  { id: 'free-heraklion', label: 'Free sailing in the Sea of Crete, off Heraklion', start: [35.55, 25.15, 270], route: null },
  { id: 'free-canakkale', label: 'Free sailing off the Çanakkale Strait', start: [39.75, 25.8, 230], route: null },
  { id: 'free-portsaid', label: 'Free sailing off Port Said', start: [31.8, 32.35, 300], route: null }
].map((v) => Object.freeze(v)));

export const findVoyage = (id) => MED_VOYAGES.find((v) => v.id === id) ?? MED_VOYAGES[0];

/** The ports a voyage log names as she passes them (js/voyage.js): their harbour entrances, roughly. */
export const MED_PORTS = Object.freeze([
  ['Gibraltar', 36.13, -5.36], ['Tanger Med', 35.89, -5.5], ['Ceuta', 35.9, -5.31], ['Valencia', 39.44, -0.31],
  ['Barcelona', 41.34, 2.17], ['Marseille', 43.31, 5.35], ['Genoa', 44.4, 8.91], ['Algiers', 36.78, 3.07],
  ['Tunis (La Goulette)', 36.81, 10.31], ['Naples', 40.83, 14.26], ['Messina', 38.19, 15.57], ['Valletta', 35.9, 14.52],
  ['Piraeus', 37.94, 23.62], ['Heraklion', 35.35, 25.14], ['Çanakkale', 40.15, 26.4], ['Limassol', 34.64, 33.02],
  ['Haifa', 32.83, 35.0], ['Alexandria', 31.2, 29.87], ['Port Said', 31.27, 32.31]
].map(([name, lat, lon]) => Object.freeze({ name, lat, lon })));

/* ── Packed heights ─────────────────────────────────────────────────── */

/** Heights (Int16, `w` × `rows`, row 0 south) as residuals from their west, south and south-west neighbours: little-endian Int16. */
export function packGrid(h, w, rows) {
  const out = new Uint8Array(w * rows * 2), v = new DataView(out.buffer);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      const p = i && j ? h[k - 1] + h[k - w] - h[k - w - 1] : i ? h[k - 1] : j ? h[k - w] : 0;
      v.setInt16(2 * k, h[k] - p, true);
    }
  }
  return out;
}

/** The heights back from `packGrid`'s bytes. */
export function unpackGrid(bytes, w, rows) {
  if (bytes.byteLength !== w * rows * 2) throw new Error(`A packed grid of ${bytes.byteLength} bytes for ${w}×${rows}`);
  const h = new Int16Array(w * rows), v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < w; i++) {
      const k = j * w + i;
      const p = i && j ? h[k - 1] + h[k - w] - h[k - w - 1] : i ? h[k - 1] : j ? h[k - w] : 0;
      h[k] = v.getInt16(2 * k, true) + p;
    }
  }
  return h;
}

async function inflate(buf) {
  const stream = new Blob([buf]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/* ── Contours: marching squares over a tile ─────────────────────────── */

/** Douglas–Peucker over points [x0, y0, x1, y1, …]; the ends stay. */
function simplify(pts, tol) {
  const m = pts.length / 2;
  if (m < 3) return pts;
  const keep = new Uint8Array(m);
  keep[0] = keep[m - 1] = 1;
  const stack = [0, m - 1];
  while (stack.length) {
    const j = stack.pop(), i = stack.pop();
    const ax = pts[2 * i], ay = pts[2 * i + 1], dx = pts[2 * j] - ax, dy = pts[2 * j + 1] - ay, L = Math.hypot(dx, dy);
    let worst = -1, at = -1;
    for (let k = i + 1; k < j; k++) {
      const px = pts[2 * k] - ax, py = pts[2 * k + 1] - ay;
      const d = L > 1e-9 ? Math.abs(dy * px - dx * py) / L : Math.hypot(px, py);
      if (d > worst) { worst = d; at = k; }
    }
    if (worst > tol) { keep[at] = 1; stack.push(i, at, at, j); }
  }
  const out = [];
  for (let k = 0; k < m; k++) if (keep[k]) out.push(pts[2 * k], pts[2 * k + 1]);
  return out;
}

const PAD = -32768;

/** A tile's contours (`squareContours`) from its 15″ heights. */
export const tileContours = (h, r, c, thresholds, tol = MED_GUIDE.simplify) => squareContours(h, N, C, r, c, thresholds, tol);

/**
 * The areas at or above each threshold in a degree square's heights (`n` × `n` samples, `per` to a degree,
 * the last row and column the next square's first), as closed rings, and the lines of their edges that are
 * contours (not the square's edge). Outside the square counts as below every threshold, so every ring
 * closes along the square's edge where it must. The samples are cell centres, half a cell inside the
 * square's degree lines at its south and west and half a cell past them at its north and east: a ring's
 * points are drawn on the degree lines there (the outermost samples moved out to them, the last half cell
 * in to them), so a fill of neighbouring squares' rings meets on the degree line whatever the grids' cells
 * (a tile's 15″ and the overview's 1′). Rings and lines are [lon, lat, …]. `thresholds` are heights (m);
 * `tol` is in samples.
 */
export function squareContours(h, n, per, r, c, thresholds, tol = MED_GUIDE.simplify) {
  return gridContours(h, n, n, per, r, c, thresholds, tol);
}

/** `squareContours` over `w` × `rows` samples, from degree row `r` and column `c` of the box. */
export function gridContours(h, w, rows, per, r, c, thresholds, tol = MED_GUIDE.simplify) {
  const P = w + 2, Q = rows + 2, g = new Int16Array(P * Q).fill(PAD);
  for (let j = 0; j < rows; j++) for (let i = 0; i < w; i++) g[(j + 1) * P + i + 1] = h[j * w + i];
  const startAt = new Int32Array(2 * P * Q);
  // Grid units of the padded square (sample k at k + 1) to degrees, on the square's edges at its first and
  // last samples (gridContours' doc).
  const edge = (v, n) => (v <= 1 ? 0.5 : Math.min(v, n - 0.5));
  const lonOf = (x) => LON0 + (c * per + edge(x, w) - 0.5) / per, latOf = (y) => LAT0 + (r * per + edge(y, rows) - 0.5) / per;
  const out = [];
  for (const t of thresholds) {
    const segA = [], segB = [], segPad = [];
    const seg = (a, b, pad) => { segA.push(a); segB.push(b); segPad.push(pad); };
    for (let j = 0; j < Q - 1; j++) {
      for (let i = 0; i < P - 1; i++) {
        const k = j * P + i;
        const sw = g[k], se = g[k + 1], ne = g[k + P + 1], nw = g[k + P];
        const code = (sw >= t ? 1 : 0) | (se >= t ? 2 : 0) | (ne >= t ? 4 : 0) | (nw >= t ? 8 : 0);
        if (code === 0 || code === 15) continue;
        const B = 2 * k, T = 2 * (k + P), L = 2 * k + 1, R = 2 * (k + 1) + 1;
        const pad = i === 0 || j === 0 || i === P - 2 || j === Q - 2;
        switch (code) {
          case 1: seg(B, L, pad); break;
          case 2: seg(R, B, pad); break;
          case 3: seg(R, L, pad); break;
          case 4: seg(T, R, pad); break;
          case 6: seg(T, B, pad); break;
          case 7: seg(T, L, pad); break;
          case 8: seg(L, T, pad); break;
          case 9: seg(B, T, pad); break;
          case 11: seg(R, T, pad); break;
          case 12: seg(L, R, pad); break;
          case 13: seg(B, R, pad); break;
          case 14: seg(L, B, pad); break;
          case 5:
            if ((sw + se + ne + nw) / 4 >= t) { seg(B, R, pad); seg(T, L, pad); } else { seg(B, L, pad); seg(T, R, pad); }
            break;
          case 10:
            if ((sw + se + ne + nw) / 4 >= t) { seg(L, B, pad); seg(R, T, pad); } else { seg(R, B, pad); seg(L, T, pad); }
            break;
        }
      }
    }
    // Where an edge's crossing is (grid units of the padded square): at the sample itself where the
    // other end is outside the square.
    const px = (id) => {
      const k = id >> 1, i = k % P, j = (k - i) / P, v0 = g[k], v1 = id & 1 ? g[k + P] : g[k + 1];
      const f = v0 === PAD ? 1 : v1 === PAD ? 0 : (t - v0) / (v1 - v0);
      return id & 1 ? [i, j + f] : [i + f, j];
    };
    startAt.fill(-1);
    for (let s = 0; s < segA.length; s++) startAt[segA[s]] = s;
    const used = new Uint8Array(segA.length);
    const rings = [], lines = [];
    const toLL = (pts) => { const o = new Array(pts.length); for (let k = 0; k < pts.length; k += 2) { o[k] = lonOf(pts[k]); o[k + 1] = latOf(pts[k + 1]); } return o; };
    for (let s0 = 0; s0 < segA.length; s0++) {
      if (used[s0]) continue;
      const pts = [], pads = [];
      let s = s0;
      while (s >= 0 && !used[s]) {
        used[s] = 1;
        const [x, y] = px(segA[s]);
        pts.push(x, y);
        pads.push(segPad[s]);
        s = startAt[segB[s]];
      }
      const m = pads.length;
      if (m < 3) continue;
      // Runs of contour and of tile edge, each simplified with its ends kept.
      let first = pads.findIndex((p, k) => p !== pads[(k + m - 1) % m]);
      if (first < 0) {
        // All contour (a closed line) or all tile edge.
        const closed = simplify([...pts, pts[0], pts[1]], tol);
        if (closed.length < 8) continue;
        const ring = closed.slice(0, -2);
        rings.push(toLL(ring));
        if (!pads[0]) lines.push(toLL(closed));
        continue;
      }
      const ring = [];
      for (let k = 0; k < m;) {
        const at = (first + k) % m, pad = pads[at];
        let len = 1;
        while (len < m - k && pads[(at + len) % m] === pad) len++;
        const run = [];
        for (let q = 0; q <= len; q++) { const idx = (at + q) % m; run.push(pts[2 * idx], pts[2 * idx + 1]); }
        const simple = simplify(run, tol);
        ring.push(...simple.slice(0, -2));
        if (!pad) lines.push(toLL(simple));
        k += len;
      }
      if (ring.length >= 6) rings.push(toLL(ring));
    }
    out.push({ t, rings, lines });
  }
  return out;
}

/* ── The basin's data ───────────────────────────────────────────────── */

const DATA = new WeakMap();

/**
 * The basin's manifest, overview, coverage and lights, once per `base` and `fetchImpl`; and its tiles,
 * fetched on demand (`want`) and kept while wanted, with up to the guide's `keep` more.
 *
 * Each user of the tiles (an area: a session's, or a bubble of a shared sea's) has a window of them, the
 * squares round its frame's origin. A tile fetched is held back until its batch is in (or the guide's
 * `tileWaitMs` has gone, for one that hangs), then the batch is published at once: `heightLL` reads it
 * from then, and every user whose window has one of its squares is told (`listen`), to draw its chart
 * again in the same turn. So the chart, the 3D ground and the keel always read the same heights. A tile
 * that comes after its batch is published when it comes; one no window wants any more is dropped.
 */
export function loadMedData({ base = 'data/med/', fetchImpl = globalThis.fetch, waitMs = MED_GUIDE.tileWaitMs, expireMs = MED_GUIDE.tileExpireMs } = {}) {
  let byBase = DATA.get(fetchImpl);
  if (!byBase) DATA.set(fetchImpl, byBase = new Map());
  if (!byBase.has(base)) {
    const p = openData(base, fetchImpl, { waitMs, expireMs });
    byBase.set(base, p);
    p.catch(() => byBase.delete(base));
  }
  return byBase.get(base);
}

async function openData(base, fetchImpl, { waitMs, expireMs }) {
  const get = async (file, json) => {
    const res = await fetchImpl(`${base}${file}`);
    if (!res.ok) throw new Error(`Mediterranean ${file}: HTTP ${res.status}`);
    return json ? res.json() : new Uint8Array(await res.arrayBuffer());
  };
  const manifest = await get('manifest.json', true);
  const b = manifest.box;
  if (b.lat0 !== LAT0 || b.lon0 !== LON0 || b.rows !== TR || b.cols !== TC || b.cells !== C || b.overview !== OV) throw new Error('Mediterranean: the manifest\'s box is not this build\'s');
  const [ov, folio, lights] = await Promise.all([get(manifest.files.overview), get(manifest.files.folio), get(manifest.files.lights, true)]);
  const overview = unpackGrid(await inflate(ov), OW, OH);
  const cover = await inflate(folio);
  if (cover.length !== OW * OH) throw new Error('Mediterranean: the coverage is not the overview\'s size');
  // Each square: 2 a tile, 1 the basin's deep water (no tile: the overview is all there is), 0 neither.
  const squares = new Uint8Array(TR * TC);
  for (const [r, c] of manifest.tiles) squares[r * TC + c] = 2;
  for (let J = 0; J < OH; J++) {
    for (let I = 0; I < OW; I++) {
      const q = Math.floor(J / OV) * TC + Math.floor(I / OV);
      if (cover[J * OW + I] && !squares[q] && overview[J * OW + I] < 0) squares[q] = 1;
    }
  }
  const tiles = new Map(), pending = new Map(), staged = new Map(), coarse = new Map(), outside = new Map(), blocks = new Map();
  /** Each user's window (owner → the keys of its squares with tiles), and who is told of new tiles. */
  const windows = new Map(), listeners = new Set();
  let clock = 0;
  const pinned = () => { const s = new Set(); for (const w of windows.values()) for (const k of w) s.add(k); return s; };
  // A sample of the 15″ grid bounded by the overview: its 4 × 4 block's highest (heightLL).
  const Q = C / OV;
  const block = (j, i) => overview[Math.min(OH - 1, Math.floor(j / Q)) * OW + Math.min(OW - 1, Math.floor(i / Q))];
  const data = {
    manifest, overview, cover, lights, squares, tiles,
    /** Counts each change of the heights `heightLL` reads: tiles published, or let go. */
    rev: 0,
    /**
     * A degree square's coast and depth contours from the overview's 1′ heights (`squareContours`: the land,
     * then each of `MED_LEVELS`), kept once made. Each 1′ cell is its 15″ samples' highest, so its depth
     * areas are never deeper than the tile's; and each area holds the whole of every cell in it (its edge
     * drawn some way into the next cell, not where the heights cross between the cells' centres), so an
     * islet or a shoal of a single cell is drawn round all of it.
     */
    overviewContours(r, c) {
      const key = r * TC + c;
      let v = coarse.get(key);
      if (!v) {
        const n = OV + 1, h = new Int16Array(n * n), up = new Int16Array(n * n);
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) h[j * n + i] = overview[Math.min(OH - 1, r * OV + j) * OW + Math.min(OW - 1, c * OV + i)];
        // Per threshold: in or out, 99 against −1, so the edge is 0.99 of the way to the next cell's centre.
        v = [0, ...MED_LEVELS.map((l) => -l)].map((t) => {
          for (let k = 0; k < h.length; k++) up[k] = h[k] >= t ? 99 : -1;
          return squareContours(up, n, OV, r, c, [0], 0.35)[0];
        });
        coarse.set(key, v);
      }
      return v;
    },
    /**
     * A degree square's rings of what the chart does not cover (null when it covers it all), kept once made:
     * its 1′ cells' own edges (coversLL's), as rectangles of runs of cells, a run carried on while the rows
     * below have the same.
     */
    outsideRings(r, c) {
      const key = r * TC + c;
      if (outside.has(key)) return outside.get(key);
      const rings = [], open = new Map();
      const close = (i0, i1, j0, j1) => {
        const w0 = LON0 + (c * OV + i0) / OV, w1 = LON0 + (c * OV + i1) / OV, s0 = LAT0 + (r * OV + j0) / OV, s1 = LAT0 + (r * OV + j1) / OV;
        rings.push([w0, s0, w1, s0, w1, s1, w0, s1]);
      };
      for (let j = 0; j <= OV; j++) {
        const runs = new Map();
        for (let i = 0; j < OV && i < OV;) {
          const J = r * OV + j, off = (I) => J >= OH || c * OV + I >= OW || !cover[J * OW + c * OV + I];
          if (!off(i)) { i++; continue; }
          const i0 = i;
          while (i < OV && off(i)) i++;
          runs.set(`${i0},${i}`, [i0, i]);
        }
        for (const [k, [i0, i1, j0]] of open) if (!runs.has(k)) { close(i0, i1, j0, j); open.delete(k); }
        for (const [k, [i0, i1]] of runs) if (!open.has(k)) open.set(k, [i0, i1, j]);
      }
      const v = rings.length ? rings : null;
      outside.set(key, v);
      return v;
    },
    /**
     * A degree square's contours as heightLL has it where its tile has not come: each 15″ sample its overview
     * block's highest, contoured as a tile is, so the chart's land and shoals are where she would find them
     * (an isolated peak of the overview included). Kept once made.
     */
    blockContours(r, c) {
      const key = r * TC + c;
      let v = blocks.get(key);
      if (!v) {
        const h = new Int16Array(N * N);
        for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) h[j * N + i] = block(r * C + j, c * C + i);
        v = tileContours(h, r, c, [0, ...MED_LEVELS.map((l) => -l)]);
        blocks.set(key, v);
      }
      return v;
    },
    /**
     * Height (m, negative under water) at a latitude and longitude: the tile's where it has come. Else each
     * of the four 15″ samples round her reads its overview block's highest, with the same weights, so it is
     * never deeper than the tile would be (the overview's own blend between block centres could be).
     */
    heightLL(lat, lon) {
      const y = clamp((lat - LAT0) * C - 0.5, 0, H - 1.000001), x = clamp((lon - LON0) * C - 0.5, 0, W - 1.000001);
      const r = Math.floor(y / C), c = Math.floor(x / C);
      const t = tiles.get(r * TC + c);
      if (t) {
        const ly = y - r * C, lx = x - c * C, j = Math.floor(ly), i = Math.floor(lx), fy = ly - j, fx = lx - i, k = j * N + i, a = t.h;
        return (a[k] * (1 - fx) + a[k + 1] * fx) * (1 - fy) + (a[k + N] * (1 - fx) + a[k + N + 1] * fx) * fy;
      }
      const j = Math.floor(y), i = Math.floor(x), fy = y - j, fx = x - i;
      return (block(j, i) * (1 - fx) + block(j, i + 1) * fx) * (1 - fy) + (block(j + 1, i) * (1 - fx) + block(j + 1, i + 1) * fx) * fy;
    },
    /**
     * Whether the tiles within `m` metres of a latitude and longitude are here (where the chart has
     * tiles at all): until they are, only the overview's coarse, shoal-side heights are.
     */
    readyLL(lat, lon, m = 2000) {
      const dLat = m / 110574, dLon = m / (111320 * Math.max(0.1, Math.cos(lat * Math.PI / 180)));
      for (const la of [lat - dLat, lat + dLat]) {
        for (const lo of [lon - dLon, lon + dLon]) {
          const r = Math.floor(la - LAT0), c = Math.floor(lo - LON0);
          if (r < 0 || r >= TR || c < 0 || c >= TC || squares[r * TC + c] !== 2) continue;
          if (!tiles.has(r * TC + c)) return false;
        }
      }
      return true;
    },
    /** Whether the chart covers a latitude and longitude: the basin's water and the land within some 5 km of it. */
    coversLL(lat, lon) {
      const J = Math.floor((lat - LAT0) * OV), I = Math.floor((lon - LON0) * OV);
      return J >= 0 && J < OH && I >= 0 && I < OW && cover[J * OW + I] === 1;
    },
    /**
     * `owner`'s window: the tiles round a latitude and longitude (the guide's `near` either side), fetched
     * if they have not been. Null when all are here already, else a promise that resolves once they are
     * published, or the guide's `tileWaitMs` has gone (a late one is published when it comes).
     */
    want(lat, lon, near = MED_GUIDE.near, owner = data) {
      const r0 = Math.floor(lat - LAT0), c0 = Math.floor(lon - LON0), keys = [];
      clock++;
      for (let r = r0 - near; r <= r0 + near; r++) {
        for (let c = c0 - near; c <= c0 + near; c++) {
          if (r < 0 || r >= TR || c < 0 || c >= TC || squares[r * TC + c] !== 2) continue;
          const key = r * TC + c;
          keys.push(key);
          const t = tiles.get(key);
          if (t) t.used = clock;
        }
      }
      windows.set(owner, new Set(keys));
      const missing = keys.filter((key) => !tiles.has(key));
      evict();
      if (!missing.length) return null;
      const fetches = missing.map(fetchTile), batch = Promise.all(fetches);
      let timer = null;
      const waited = new Promise((done) => { timer = setTimeout(done, waitMs); });
      return Promise.race([batch, waited]).then(() => {
        clearTimeout(timer);
        publish();
        // The ones still on their way are published each as it comes.
        for (const p of fetches) p.then(publish);
      });
    },
    /** Whether `owner`'s window has the square of `key` (r × cols + c). */
    wants: (owner, key) => !!windows.get(owner)?.has(key),
    /** `f(keys)` with the keys of every batch of tiles published; returns the call that stops it. */
    listen(f) { listeners.add(f); return () => listeners.delete(f); },
    /** `owner` wants no tiles any more (its session or bubble is over). */
    release(owner) { windows.delete(owner); evict(); }
  };
  /** A tile fetched and decoded, held back until its batch is published; nothing when it does not come. */
  function fetchTile(key) {
    // One that has hung past the guide's `tileExpireMs` is asked for again.
    const was = pending.get(key);
    if (was && Date.now() - was.at < expireMs) return was.p;
    const r = Math.floor(key / TC), c = key % TC;
    const entry = { at: Date.now(), p: null };
    entry.p = get(manifest.files.tile.replace('{r}', r).replace('{c}', c))
      .then(inflate)
      .then((bytes) => { if (!tiles.has(key)) staged.set(key, { r, c, h: unpackGrid(bytes, N, N), used: clock, contours: null }); })
      // A tile that does not come leaves the overview in its place; the next want tries again.
      .catch(() => {})
      .finally(() => { if (pending.get(key) === entry) pending.delete(key); });
    pending.set(key, entry);
    return entry.p;
  }
  /** The tiles held back that a window still wants, into use at once; every user told. */
  function publish() {
    if (!staged.size) return false;
    const want = pinned(), keys = [];
    for (const [key, t] of staged) {
      if (!want.has(key)) continue;
      t.used = clock;
      tiles.set(key, t);
      keys.push(key);
    }
    staged.clear();
    evict();
    if (keys.length) data.rev++;
    if (keys.length) for (const f of [...listeners]) f(keys);
    return keys.length > 0;
  }
  /** Beyond the guide's `keep` more than the windows want, the least lately wanted tiles go. */
  function evict() {
    const want = pinned(), cap = MED_GUIDE.keep + want.size;
    if (tiles.size <= cap) return;
    const old = [...tiles.entries()].filter(([k]) => !want.has(k)).sort((a, b) => a[1].used - b[1].used);
    for (const [k] of old.slice(0, tiles.size - cap)) { tiles.delete(k); data.rev++; }
  }
  return data;
}

/* ── The area ───────────────────────────────────────────────────────── */

/** Whether `atSea` holds every `step` m along a line from (e0, n0), and at its far end (e1, n1) itself. */
export function lineAtSea(atSea, e0, n0, e1, n1, step = 25) {
  const L = Math.hypot(e1 - e0, n1 - n0);
  for (let d = 0; d < L; d += step) if (!atSea(e0 + (e1 - e0) * d / L, n0 + (n1 - n0) * d / L)) return false;
  return atSea(e1, n1);
}

/** Metres along a route of [lat, lon] waypoints, each leg on its own mid-latitude's scale. */
function routeLegs(route) {
  const legs = [];
  let total = 0;
  for (let k = 1; k < route.length; k++) {
    const [la0, lo0] = route[k - 1], [la1, lo1] = route[k], m = metresPerDegree((la0 + la1) / 2);
    const L = Math.hypot((lo1 - lo0) * m.lon, (la1 - la0) * m.lat);
    legs.push({ a: route[k - 1], b: route[k], m, L, from: total });
    total += L;
  }
  return { legs, total };
}

/** How far along a route (m) a latitude and longitude is abeam, and how far off it (m). */
function alongRoute(plan, lat, lon) {
  let best = { at: 0, off: Infinity };
  for (const g of plan.legs) {
    const ex = (g.b[1] - g.a[1]) * g.m.lon, ey = (g.b[0] - g.a[0]) * g.m.lat;
    const px = (lon - g.a[1]) * g.m.lon, py = (lat - g.a[0]) * g.m.lat;
    const f = clamp((px * ex + py * ey) / (g.L * g.L || 1), 0, 1);
    const off = Math.hypot(px - ex * f, py - ey * f);
    if (off < best.off) best = { at: g.from + f * g.L, off };
  }
  return best;
}

/**
 * The Mediterranean's area for a session (js/areas/areas.js `loadArea('med')`): its data, then `begin` with
 * a voyage before the session is made. Every area object is a session's own; the data and tiles are shared.
 */
export async function loadMed({ base = 'data/med/', fetchImpl = globalThis.fetch, voyage = MED_VOYAGES[0].id, waitMs } = {}) {
  const data = await loadMedData({ base, fetchImpl, ...(waitMs ? { waitMs } : {}) });
  const area = createMedArea(data);
  await area.begin(voyage);
  return area;
}

export function createMedArea(data) {
  let frame = null, kLat = 0, kLon = 0, voyage = null, plan = null, startHeading = 0, unlisten = null;
  const setFrame = (p) => { frame = p; const m = metresPerDegree(p.lat0); kLat = 1 / m.lat; kLon = 1 / m.lon; };
  const heightAt = (e, n) => data.heightLL(frame.lat0 + n * kLat, frame.lon0 + e * kLon);
  const covers = (e, n) => data.coversLL(frame.lat0 + n * kLat, frame.lon0 + e * kLon);
  const latLon = (e, n) => [frame.lat0 + n * kLat, frame.lon0 + e * kLon];

  const chart = {
    id: 'med', label: 'Mediterranean Sea', kind: 'real', rev: 0,
    origin: { lat: 0, lon: 0 },
    notice: 'Depths and coast from GEBCO\'s 15″ grid (some 460 m a cell): harbours, breakwaters and narrow channels are not on it. Lights from OpenStreetMap. The passages are the exercise\'s own. Approximate — not for navigation.',
    attribution: data.manifest.attribution, fetched: data.manifest.fetched,
    bounds: { e0: 0, e1: 0, n0: 0, n1: 0 },
    land: [], coast: [], contours: {}, contourLines: {}, soundings: [],
    lights: [], buoys: [], beacons: [], wrecks: [], anchorages: [], landmarks: [], tss: null, bridges: []
  };
  for (const l of MED_LEVELS) { chart.contours[l] = []; chart.contourLines[l] = []; }

  /**
   * The chart again in the frame: from the tiles in the window round its origin (the guide's `near`), and
   * farther off (its `far`) the overview's coast, for the longer ranges.
   */
  function refresh() {
    const m = metresPerDegree(frame.lat0);
    const E = (lon) => (lon - frame.lon0) * m.lon, Nn = (lat) => (lat - frame.lat0) * m.lat;
    const toEN = (ll) => { const o = new Array(ll.length); for (let k = 0; k < ll.length; k += 2) { o[k] = E(ll[k]); o[k + 1] = Nn(ll[k + 1]); } return o; };
    const r0 = Math.floor(frame.lat0 - LAT0), c0 = Math.floor(frame.lon0 - LON0), { near, far } = MED_GUIDE;
    const land = [], coast = [], contours = {}, contourLines = {}, soundings = [], noData = [];
    for (const l of MED_LEVELS) { contours[l] = []; contourLines[l] = []; }
    const thresholds = [0, ...MED_LEVELS.map((l) => -l)];
    for (let r = r0 - far; r <= r0 + far; r++) {
      for (let c = c0 - far; c <= c0 + far; c++) {
        if (r < 0 || r >= TR || c < 0 || c >= TC) continue;
        const kind = data.squares[r * TC + c], inner = Math.abs(r - r0) <= near && Math.abs(c - c0) <= near;
        const t = inner && kind === 2 ? data.tiles.get(r * TC + c) : null;
        if (t) {
          t.contours ??= tileContours(t.h, r, c, thresholds);
          const [ground, ...levels] = t.contours;
          for (const ring of ground.rings) land.push(toEN(ring));
          for (const line of ground.lines) coast.push(toEN(line));
          levels.forEach((lv, k) => {
            for (const ring of lv.rings) contours[MED_LEVELS[k]].push(toEN(ring));
            for (const line of lv.lines) contourLines[MED_LEVELS[k]].push(toEN(line));
          });
          const s = MED_GUIDE.soundEvery;
          for (let j = s / 2; j < C; j += s) {
            for (let i = s / 2; i < C; i += s) {
              const d = t.h[j * N + i], lat = LAT0 + (r * C + j + 0.5) / C, lon = LON0 + (c * C + i + 0.5) / C;
              // Only where the chart covers: none drawn or picked in no data.
              if (d < -1 && data.coversLL(lat, lon)) soundings.push([E(lon), Nn(lat), -d, 2400]);
            }
          }
          continue;
        }
        if (kind === 1) {
          // The basin's deep water, all of it deeper than the deepest contour: the overview's soundings.
          if (!inner) continue;
          for (let J = r * OV + 3; J < (r + 1) * OV; J += 6) {
            for (let I = c * OV + 3; I < (c + 1) * OV; I += 6) {
              const d = data.overview[J * OW + I];
              if (d < 0 && data.cover[J * OW + I]) soundings.push([E(LON0 + (I + 0.5) / OV), Nn(LAT0 + (J + 0.5) / OV), -d, 2400]);
            }
          }
          continue;
        }
        // Farther off, the overview's coast and depth areas; in her window a tile not here (yet) is drawn as
        // the physics has it then (blockContours).
        const [ground, ...levels] = inner && kind === 2 ? data.blockContours(r, c) : data.overviewContours(r, c);
        for (const ring of ground.rings) land.push(toEN(ring));
        for (const line of ground.lines) coast.push(toEN(line));
        levels.forEach((lv, k) => {
          for (const ring of lv.rings) contours[MED_LEVELS[k]].push(toEN(ring));
          for (const line of lv.lines) contourLines[MED_LEVELS[k]].push(toEN(line));
        });
      }
    }
    // What the chart does not cover (the ocean and the seas beyond the basin's limits): no data.
    for (let r = Math.max(0, r0 - far); r <= Math.min(TR - 1, r0 + far); r++) {
      for (let c = Math.max(0, c0 - far); c <= Math.min(TC - 1, c0 + far); c++) {
        for (const ring of data.outsideRings(r, c) ?? []) noData.push(toEN(ring));
      }
    }
    const lights = [];
    // The window, within the basin's box: beyond it, no data.
    const [la0, la1, lo0, lo1] = [LAT0 + Math.max(0, r0 - far), LAT0 + Math.min(TR, r0 + far + 1), LON0 + Math.max(0, c0 - far), LON0 + Math.min(TC, c0 + far + 1)];
    for (const l of data.lights) {
      if (l.lat < la0 || l.lat > la1 || l.lon < lo0 || l.lon > lo1) continue;
      // Its id is its position: the same light in every frame (a NAVTEX warning's unlit light, a phase).
      const { lat, lon, ...rest } = l;
      lights.push({ ...rest, id: `${lat},${lon}`, e: Math.round(E(lon)), n: Math.round(Nn(lat)) });
    }
    Object.assign(chart, {
      origin: { lat: frame.lat0, lon: frame.lon0 },
      bounds: { e0: E(lo0), e1: E(lo1), n0: Nn(la0), n1: Nn(la1) },
      land, coast, contours, contourLines, soundings, noData, lights, rev: chart.rev + 1
    });
  }

  /**
   * The overview ranges (js/chart/render.js `SMALL_RANGES_NM`): the sea round the chart's window as far as
   * `halfM` (m) from the frame's origin, from the overview's coast and depth areas (under the window's
   * chart as well, but for her tiles' squares) and the major lights beyond the window, in the frame. Its own `rev`, so the chart (and the 3D world built from it) is not drawn again. Null while
   * the window holds it all. Kept until the frame moves or more is wanted; the reach in steps of 4 squares.
   */
  let wide = null, wideRev = 0;
  function wideChart(halfM) {
    if (!frame) return null;
    // Capped at the box: past it there is no more to draw (and the kept one serves, not one a frame).
    const { near, far } = MED_GUIDE, need = Math.min(Math.max(TR, TC), Math.ceil(Math.max(halfM * kLat, halfM * kLon)) + 1);
    if (need <= far) return null;
    if (wide && wide.lat0 === frame.lat0 && wide.lon0 === frame.lon0 && wide.reach >= need) return wide.chart;
    const m = metresPerDegree(frame.lat0);
    const reach = Math.min(Math.max(TR, TC), Math.ceil(need / 4) * 4);
    const E = (lon) => (lon - frame.lon0) * m.lon, Nn = (lat) => (lat - frame.lat0) * m.lat;
    const toEN = (ll) => { const o = new Array(ll.length); for (let k = 0; k < ll.length; k += 2) { o[k] = E(ll[k]); o[k + 1] = Nn(ll[k + 1]); } return o; };
    const r0 = Math.floor(frame.lat0 - LAT0), c0 = Math.floor(frame.lon0 - LON0);
    const land = [], coast = [], contours = {}, contourLines = {}, noData = [];
    for (const l of MED_LEVELS) { contours[l] = []; contourLines[l] = []; }
    const [ra, rb, ca, cb] = [Math.max(0, r0 - reach), Math.min(TR - 1, r0 + reach), Math.max(0, c0 - reach), Math.min(TC - 1, c0 + reach)];
    for (let r = ra; r <= rb; r++) {
      for (let c = ca; c <= cb; c++) {
        // Not her tiles' squares (the overview's areas reach farther out than the tiles', and would show past
        // them): the chart draws those over this one's deep water. The rest of its window's squares are drawn
        // here too, the same as the chart has them, so its edge shows no seam.
        if (Math.abs(r - r0) <= near && Math.abs(c - c0) <= near) continue;
        if (data.squares[r * TC + c] !== 1) {
          // The basin's deep water (kind 1) is all deeper than the deepest contour: nothing to draw there.
          const [ground, ...levels] = data.overviewContours(r, c);
          for (const ring of ground.rings) land.push(toEN(ring));
          for (const line of ground.lines) coast.push(toEN(line));
          levels.forEach((lv, k) => {
            for (const ring of lv.rings) contours[MED_LEVELS[k]].push(toEN(ring));
            for (const line of lv.lines) contourLines[MED_LEVELS[k]].push(toEN(line));
          });
        }
        for (const ring of data.outsideRings(r, c) ?? []) noData.push(toEN(ring));
      }
    }
    const [la0, la1, lo0, lo1] = [LAT0 + ra, LAT0 + rb + 1, LON0 + ca, LON0 + cb + 1];
    const [wa0, wa1, wo0, wo1] = [LAT0 + r0 - far, LAT0 + r0 + far + 1, LON0 + c0 - far, LON0 + c0 + far + 1];
    const lights = [];
    for (const l of data.lights) {
      if (!l.major || l.lat < la0 || l.lat > la1 || l.lon < lo0 || l.lon > lo1) continue;
      if (l.lat >= wa0 && l.lat <= wa1 && l.lon >= wo0 && l.lon <= wo1) continue;   // the chart's own
      const { lat, lon, ...rest } = l;
      lights.push({ ...rest, id: `${lat},${lon}`, e: Math.round(E(lon)), n: Math.round(Nn(lat)) });
    }
    wide = {
      lat0: frame.lat0, lon0: frame.lon0, reach,
      chart: { land, coast, contours, contourLines, noData, lights, bounds: { e0: E(lo0), e1: E(lo1), n0: Nn(la0), n1: Nn(la1) }, rev: ++wideRev }
    };
    return wide.chart;
  }

  const isLand = (e, n) => heightAt(e, n) > 0;
  /** On the chart, with the guide's depth for the traffic. */
  const atSea = (e, n) => covers(e, n) && -heightAt(e, n) >= MED_GUIDE.trafficDepth;
  /** Clear water (m) along a heading from (e, n), up to `max`: where it shoals to the guide's depth, or leaves the chart. */
  function clearRun(e, n, heading, max) {
    const se = Math.sin(heading * RAD), sn = Math.cos(heading * RAD);
    for (let d = 0; d <= max; d += 250) {
      const pe = e + se * d, pn = n + sn * d;
      if (!covers(pe, pn) || -heightAt(pe, pn) < MED_GUIDE.trafficDepth) return Math.max(0, d - 250);
    }
    return max;
  }

  /**
   * A route from (e, n) on `course` that keeps to the sea for the guide's `routeM`: straight while the water
   * is clear, then onto whichever of the headings either side keeps clear longest, as a coaster would turn
   * along a coast. Null where the first `need` metres are not clear.
   */
  function seaRoute(e, n, course, need) {
    const first = clearRun(e, n, course, MED_GUIDE.routeM);
    if (first < need) return null;
    const route = [[e, n]];
    let pe = e, pn = n, h = course, left = MED_GUIDE.routeM;
    for (let legs = 0; legs < 4 && left > 0; legs++) {
      const run = legs === 0 ? first : clearRun(pe, pn, h, left);
      if (run >= left) { route.push([pe + Math.sin(h * RAD) * left, pn + Math.cos(h * RAD) * left]); break; }
      const go = run - 2500;
      if (go < 500) break;
      pe += Math.sin(h * RAD) * go; pn += Math.cos(h * RAD) * go;
      route.push([pe, pn]);
      left -= go;
      let best = null;
      for (const turn of [30, -30, 60, -60, 90, -90, 120, -120]) {
        const r = clearRun(pe, pn, h + turn, left);
        if (!best || r > best.r) best = { r, h: h + turn };
      }
      if (best.r < 3000) break;
      h = best.h;
    }
    return route.length >= 2 ? route : null;
  }

  /**
   * colreg3d's open-sea encounter (as on the open ocean, js/areas/ocean.js: every ship of it clear of each
   * helmed ship), placed only where all of its
   * run to the meeting and some miles past is at sea: a dry run first with the same draws (nothing added),
   * then the encounter itself, its ships on routes that turn along the coast beyond.
   */
  function spawnEncounter(ctx, own, add, index = 0) {
    const draws = [];
    const record = () => { const v = ctx.rng(); draws.push(v); return v; };
    const dry = [];
    if (!OCEAN_SCENARIO.spawnEncounter({ ...ctx, rng: record }, own, (x) => { dry.push(x); return x; }, index)) return null;
    const lead = dry[0];
    // Every ship where she is put, a tow's barge too, and the water between a tug and her tow (and half the
    // tug's length more astern of the barge, where the tow's first step can put her).
    if (!dry.every((x) => atSea(x.e, x.n))) return null;
    for (const tug of dry) {
      const barge = tug.tow ? dry.find((x) => x.mode === 'towed' && x !== tug && Math.hypot(x.e - tug.e, x.n - tug.n) < 2000) : null;
      if (!barge) continue;
      const de = barge.e - tug.e, dn = barge.n - tug.n, L = Math.hypot(de, dn) || 1, past = L + tug.spec.L / 2;
      if (!lineAtSea(atSea, tug.e, tug.n, tug.e + de / L * past, tug.n + dn / L * past)) return null;
    }
    if (!lead?.route || dry.some((x) => x.towedBy || x.tow)) {
      // A tow (two ships on one line): only where the whole run is clear.
      if (!dry.every((x) => !x.route || clearRun(x.e, x.n, x.heading, MED_GUIDE.routeM) >= MED_GUIDE.routeM)) return null;
    }
    const routes = new Map();
    for (const x of dry) {
      if (!x.route || x.towedBy) continue;
      // The meeting: where she is nearest own ship's position then, as colreg3d planned it.
      const tc = Math.max(0, (x.meetAt ?? ctx.time ?? 0) - (ctx.time ?? 0));
      const ownV = Math.max(own.speed, 5 * 0.514444);
      const me = own.e + Math.sin(own.heading * RAD) * ownV * tc, mn = own.n + Math.cos(own.heading * RAD) * ownV * tc;
      const meet = Math.max(0, (me - x.e) * Math.sin(x.heading * RAD) + (mn - x.n) * Math.cos(x.heading * RAD));
      const route = x.tow ? x.route : seaRoute(x.e, x.n, x.heading, meet + 2.5 * NM);
      if (!route) return null;
      routes.set(dry.indexOf(x), route);
    }
    let k = 0;
    const replay = () => (k < draws.length ? draws[k++] : ctx.rng());
    const added = [];
    const s = OCEAN_SCENARIO.spawnEncounter({ ...ctx, rng: replay }, own, (x) => { added.push(x); return add(x); }, index);
    added.forEach((x, i) => { const r = routes.get(i); if (r && !x.tow) { x.route = r; x.wp = 1; } });
    return s;
  }

  const scenario = {
    id: 'med',
    label: 'Mediterranean Sea',
    brief: 'The whole Mediterranean from the Strait of Gibraltar to Port Said and the Çanakkale Strait: a passage so long it is almost free sailing, or no passage at all. GEBCO depths and coast, OpenStreetMap lights; traffic from every quarter. Approximate — not for navigation.',
    get objective() {
      return plan ? `Make the passage: ${voyage.label.replace(/^Passage: /, '')}, some ${Math.round(plan.total / NM).toLocaleString('en')} nm, keeping clear as the rules require. Stop whenever you like.`
        : 'Sail where you like and keep clear as the rules require: there is no waypoint to reach.';
    },
    narrow: false,
    narrowAt: () => false,
    /** The frame moves with her (js/rebase.js); the chart is drawn again in each. */
    rebases: true,
    start: () => {
      const [lat, lon] = voyage.start;
      const m = metresPerDegree(frame.lat0);
      return { e: (lon - frame.lon0) * m.lon, n: (lat - frame.lat0) * m.lat, heading: startHeading, telegraph: 3 };
    },
    isLand,
    heightAt,
    /** The 3D ground: a box round the frame's origin, built again in each frame (js/view3d.js). */
    terrain: Object.freeze({ e0: -MED_GUIDE.terrainM, e1: MED_GUIDE.terrainM, n0: -MED_GUIDE.terrainM, n1: MED_GUIDE.terrainM, step: MED_GUIDE.terrainStep }),
    /** A passage of hundreds of miles: the plan's cross-track limits are a mile, its check every 400 m. */
    routeGuide: MED_ROUTE_GUIDE,
    obstacles: [],
    progress: (own) => (plan ? clamp(alongRoute(plan, ...latLon(own.e, own.n)).at / plan.total, 0, 1) : 0),
    done: (own) => {
      if (!plan) return false;
      const [lat, lon] = latLon(own.e, own.n), [la, lo] = voyage.route[voyage.route.length - 1], m = metresPerDegree(la);
      return Math.hypot((lon - lo) * m.lon, (lat - la) * m.lat) < 2 * NM;
    },
    warnings: () => [],
    aids: () => [],
    houses: () => [],
    populate(ctx, own, add) {
      const want = [5, 8, 12][['light', 'moderate', 'heavy'].indexOf(ctx.density)] ?? 8;
      for (let i = 0, tries = 0; i < want && tries < want * 8; tries++) if (this.spawnEncounter(ctx, own, add, i)) i++;
    },
    spawnEncounter,
    maintain: OCEAN_SCENARIO.maintain,
    /** The session's frame has moved: sample and draw in the new one, and fetch the tiles round it (drawn as they come). */
    rebase(T, to) {
      setFrame(to);
      area.projection = to;
      if (area.plannedTrack) area.plannedTrack = trackIn(to);
      data.want(to.lat0, to.lon0, MED_GUIDE.near, area);
      refresh();
    }
  };

  const area = {
    id: 'med', label: 'Mediterranean Sea', chart, scenario, basin: data,
    projection: null, plannedTrack: null, voyage: null,
    sample: heightAt,
    sampleCovered: (e, n) => (covers(e, n) ? heightAt(e, n) : -100),
    covers,
    depthAt: (e, n) => -heightAt(e, n),
    /** Latitude and longitude of a position in the frame. */
    latLon,
    refresh,
    wideChart,
    /**
     * The voyage (`MED_VOYAGES`, or one of the same shape): her frame at its start, the tiles round it, and
     * its plan. A passage starts on its first leg's course; free sailing on the voyage's own heading.
     */
    async begin(id) {
      voyage = typeof id === 'object' && id ? id : findVoyage(id);
      plan = voyage.route ? routeLegs(voyage.route) : null;
      area.voyage = voyage;
      const [lat, lon] = voyage.start;
      const to = rebaseFrame(lat, lon);
      setFrame(to);
      area.projection = to;
      area.plannedTrack = voyage.route ? trackIn(to) : null;
      const t = area.plannedTrack;
      startHeading = t ? (Math.atan2(t[2] - t[0], t[3] - t[1]) / RAD + 360) % 360 : voyage.start[2];
      await data.want(lat, lon, MED_GUIDE.near, area);
      // Her chart is drawn once now, and again whenever tiles of her window come later.
      unlisten ??= data.listen((keys) => { if (keys.some((k) => data.wants(area, k))) refresh(); });
      refresh();
      return area;
    },
    /**
     * Her frame and window moved to (lat, lon) before her run begins there, the tiles round it fetched
     * first: a shared sea's station that joins under way, far from the voyage's start (js/net/frame.js).
     */
    async moveTo(lat, lon) {
      const to = rebaseFrame(lat, lon);
      if (!to) return area;
      setFrame(to);
      area.projection = to;
      if (voyage?.route) area.plannedTrack = trackIn(to);
      // Her run never begins on the overview alone: it would have her aground in deep water.
      if (!(await fetchRound(lat, lon, area))) throw new Error('the chart round her start did not come');
      refresh();
      return area;
    },
    /**
     * The tiles round where she is about to be (a ship she takes over under way), fetched without moving
     * her frame: true once they are here, false when they did not come.
     */
    prepareAt: (lat, lon) => fetchRound(lat, lon, ahead),
    /** Her session is over: no more tiles for her, nor drawing. */
    close() {
      unlisten?.();
      unlisten = null;
      wide = null;
      data.release(area);
      data.release(ahead);
    }
  };
  /** Where she is about to be: its tiles kept as the window of its own. */
  const ahead = {};
  /** The tiles round (lat, lon) as `owner`'s window, asked for again (up to three times) until they are here. */
  async function fetchRound(lat, lon, owner) {
    for (let i = 0; i < 3; i++) {
      await data.want(lat, lon, MED_GUIDE.near, owner);
      if (data.readyLL(lat, lon)) return true;
    }
    return false;
  }
  /** The voyage's waypoints in a frame, [e0, n0, e1, n1, …] (js/route.js `laneRoute`). */
  const trackIn = (to) => { const m = metresPerDegree(to.lat0); return voyage.route.flatMap(([la, lo]) => [(lo - to.lon0) * m.lon, (la - to.lat0) * m.lat]); };
  return area;
}
