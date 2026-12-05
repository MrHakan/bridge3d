/* ==========================================================================
   Bridge 3D — Grid tools for the chart engine
   --------------------------------------------------------------------------
   Regular grids in navigation metres (e east, n north), and what the chart
   needs from them: closed iso-rings (marching squares, inside on the left),
   polygon rasterisation, a distance transform, bilinear sampling and line
   simplification. Pure functions with no DOM, shared by the browser and the
   data build scripts.
   ========================================================================== */

/** A grid of `cols` × `rows` nodes, node (i, j) at (e0 + i·step, n0 + j·step). */
export function createGrid({ e0, n0, step, cols, rows }, fill = 0) {
  const data = new Float32Array(cols * rows);
  if (fill) data.fill(fill);
  return { e0, n0, step, cols, rows, data };
}

/** Samples fn(e, n) at every node of a grid covering bounds. */
export function sampleGrid(fn, { e0, e1, n0, n1 }, step) {
  const cols = Math.floor((e1 - e0) / step) + 1;
  const rows = Math.floor((n1 - n0) / step) + 1;
  const g = createGrid({ e0, n0, step, cols, rows });
  for (let j = 0; j < rows; j++) {
    const n = n0 + j * step;
    for (let i = 0; i < cols; i++) g.data[j * cols + i] = fn(e0 + i * step, n);
  }
  return g;
}

/** Bilinear value at (e, n); outside the grid the nearest edge value. */
export function sampleBilinear(g, e, n) {
  let x = (e - g.e0) / g.step, y = (n - g.n0) / g.step;
  x = Math.min(g.cols - 1.000001, Math.max(0, x));
  y = Math.min(g.rows - 1.000001, Math.max(0, y));
  const i = Math.floor(x), j = Math.floor(y);
  const fx = x - i, fy = y - j;
  const k = j * g.cols + i;
  const d = g.data;
  const a = d[k], b = d[k + 1], c = d[k + g.cols], e2 = d[k + g.cols + 1];
  return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + e2 * fx) * fy;
}

/* ── Marching squares ───────────────────────────────────────────────────
   Corners of cell (i, j): a = (i, j), b = (i+1, j), c = (i+1, j+1),
   d = (i, j+1); bits a 1, b 2, c 4, d 8, set where value < level (inside).
   Edges: B (a–b), R (b–c), T (c–d), L (d–a). Each case emits directed
   segments with the inside on their left, so rings come out
   counter-clockwise around inside regions and clockwise around holes. */
const SEGMENTS = {
  1: [['B', 'L']], 2: [['R', 'B']], 3: [['R', 'L']], 4: [['T', 'R']], 6: [['T', 'B']], 7: [['T', 'L']],
  8: [['L', 'T']], 9: [['B', 'T']], 11: [['R', 'T']], 12: [['L', 'R']], 13: [['B', 'R']], 14: [['L', 'B']]
};
// Saddles: [centre inside, centre outside].
const SADDLES = {
  5: [[['B', 'R'], ['T', 'L']], [['B', 'L'], ['T', 'R']]],
  10: [[['L', 'B'], ['R', 'T']], [['R', 'B'], ['L', 'T']]]
};

/**
 * Closed rings around the region where value < level. The grid is padded
 * with a ring of `outside` values, so every ring closes inside the padded
 * grid. Returns rings as flat arrays [e0, n0, e1, n1, …] (first point not
 * repeated).
 */
export function isoRings(g, level, { outside = 1e9 } = {}) {
  const C = g.cols + 2, R = g.rows + 2;
  const v = (i, j) => (i <= 0 || j <= 0 || i >= C - 1 || j >= R - 1 ? outside : g.data[(j - 1) * g.cols + (i - 1)]);
  // Edge ids: horizontal edge (i, j) → (i+1, j) is 2·(j·C + i); vertical (i, j) → (i, j+1) is 2·(j·C + i) + 1.
  const H = (i, j) => 2 * (j * C + i);
  const V = (i, j) => 2 * (j * C + i) + 1;
  const pts = new Map();
  const point = (id) => {
    let p = pts.get(id);
    if (p) return p;
    const vert = id & 1, k = id >> 1, i = k % C, j = (k - i) / C;
    const v0 = v(i, j), v1 = vert ? v(i, j + 1) : v(i + 1, j);
    let t = (level - v0) / (v1 - v0);
    if (!Number.isFinite(t)) t = 0.5;
    t = Math.min(1, Math.max(0, t));
    const x = vert ? i : i + t, y = vert ? j + t : j;
    p = [g.e0 + (x - 1) * g.step, g.n0 + (y - 1) * g.step];
    pts.set(id, p);
    return p;
  };
  const next = new Map();
  for (let j = 0; j < R - 1; j++) {
    for (let i = 0; i < C - 1; i++) {
      const va = v(i, j), vb = v(i + 1, j), vc = v(i + 1, j + 1), vd = v(i, j + 1);
      const c = (va < level ? 1 : 0) | (vb < level ? 2 : 0) | (vc < level ? 4 : 0) | (vd < level ? 8 : 0);
      if (c === 0 || c === 15) continue;
      const edge = { B: H(i, j), T: H(i, j + 1), L: V(i, j), R: V(i + 1, j) };
      const segs = SADDLES[c] ? SADDLES[c][(va + vb + vc + vd) / 4 < level ? 0 : 1] : SEGMENTS[c];
      for (const [from, to] of segs) next.set(edge[from], edge[to]);
    }
  }
  const rings = [];
  for (const start of next.keys()) {
    if (!next.has(start)) continue;
    const ring = [];
    let id = start;
    for (let guard = 0; guard < 1e7; guard++) {
      const to = next.get(id);
      if (to === undefined) break;
      next.delete(id);
      const p = point(id);
      ring.push(p[0], p[1]);
      id = to;
      if (id === start) break;
    }
    if (ring.length >= 6) rings.push(ring);
  }
  return rings;
}

/** Signed area of a flat ring (positive = counter-clockwise). */
export function ringArea(r) {
  let a = 0;
  for (let k = 0, m = r.length; k < m; k += 2) {
    const k2 = (k + 2) % m;
    a += r[k] * r[k2 + 1] - r[k2] * r[k + 1];
  }
  return a / 2;
}

/** Douglas–Peucker simplification of a closed flat ring. */
export function simplifyRing(r, tol) {
  const n = r.length / 2;
  if (n <= 4 || tol <= 0) return r;
  const keep = new Uint8Array(n);
  // Split at the vertex farthest from vertex 0 so the closed ring has two open halves.
  let far = 0, best = -1;
  for (let k = 1; k < n; k++) {
    const d = (r[2 * k] - r[0]) ** 2 + (r[2 * k + 1] - r[1]) ** 2;
    if (d > best) { best = d; far = k; }
  }
  keep[0] = keep[far] = 1;
  const t2 = tol * tol;
  const stack = [[0, far], [far, n]];
  while (stack.length) {
    const [s, e] = stack.pop();
    const ei = e % n;
    const ax = r[2 * s], ay = r[2 * s + 1], bx = r[2 * ei], by = r[2 * ei + 1];
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1e-12;
    let idx = -1, dmax = t2;
    for (let k = s + 1; k < e; k++) {
      const px = r[2 * k] - ax, py = r[2 * k + 1] - ay;
      const t = Math.max(0, Math.min(1, (px * dx + py * dy) / L2));
      const d = (px - t * dx) ** 2 + (py - t * dy) ** 2;
      if (d > dmax) { dmax = d; idx = k; }
    }
    if (idx >= 0) { keep[idx] = 1; stack.push([s, idx], [idx, e]); }
  }
  const out = [];
  for (let k = 0; k < n; k++) if (keep[k]) out.push(r[2 * k], r[2 * k + 1]);
  return out.length >= 6 ? out : r;
}

/** One pass of Chaikin corner cutting on a closed flat ring. */
export function chaikinRing(r) {
  const out = [];
  for (let k = 0, m = r.length; k < m; k += 2) {
    const k2 = (k + 2) % m;
    out.push(0.75 * r[k] + 0.25 * r[k2], 0.75 * r[k + 1] + 0.25 * r[k2 + 1],
      0.25 * r[k] + 0.75 * r[k2], 0.25 * r[k + 1] + 0.75 * r[k2 + 1]);
  }
  return out;
}

/**
 * Even–odd rasterisation of flat rings onto a grid: node value 1 inside, 0
 * outside (scanline crossings at each row's northing).
 */
export function rasteriseRings(rings, g) {
  const mask = new Uint8Array(g.cols * g.rows);
  const xs = [];
  for (let j = 0; j < g.rows; j++) {
    const n = g.n0 + j * g.step;
    xs.length = 0;
    for (const r of rings) {
      for (let k = 0, m = r.length; k < m; k += 2) {
        const k2 = (k + 2) % m;
        const y0 = r[k + 1], y1 = r[k2 + 1];
        if ((y0 <= n) === (y1 <= n)) continue;
        xs.push(r[k] + ((n - y0) / (y1 - y0)) * (r[k2] - r[k]));
      }
    }
    xs.sort((a, b) => a - b);
    for (let q = 0; q + 1 < xs.length; q += 2) {
      const i0 = Math.max(0, Math.ceil((xs[q] - g.e0) / g.step));
      const i1 = Math.min(g.cols - 1, Math.floor((xs[q + 1] - g.e0) / g.step));
      for (let i = i0; i <= i1; i++) mask[j * g.cols + i] = 1;
    }
  }
  return mask;
}

/**
 * Euclidean-ish distance (metres, 8-neighbour chamfer) from every node to the
 * nearest node where seed[k] is set.
 */
export function distanceTransform(seed, cols, rows, step) {
  const INF = 1e12;
  const d = new Float32Array(cols * rows);
  for (let k = 0; k < d.length; k++) d[k] = seed[k] ? 0 : INF;
  const a = step, b = step * Math.SQRT2;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const k = j * cols + i;
      let v = d[k];
      if (i > 0) v = Math.min(v, d[k - 1] + a);
      if (j > 0) {
        v = Math.min(v, d[k - cols] + a);
        if (i > 0) v = Math.min(v, d[k - cols - 1] + b);
        if (i < cols - 1) v = Math.min(v, d[k - cols + 1] + b);
      }
      d[k] = v;
    }
  }
  for (let j = rows - 1; j >= 0; j--) {
    for (let i = cols - 1; i >= 0; i--) {
      const k = j * cols + i;
      let v = d[k];
      if (i < cols - 1) v = Math.min(v, d[k + 1] + a);
      if (j < rows - 1) {
        v = Math.min(v, d[k + cols] + a);
        if (i < cols - 1) v = Math.min(v, d[k + cols + 1] + b);
        if (i > 0) v = Math.min(v, d[k + cols - 1] + b);
      }
      d[k] = v;
    }
  }
  return d;
}

/** Ray-casting point-in-ring test on flat rings, even–odd across all rings. */
export function insideRings(rings, e, n) {
  let inside = false;
  for (const r of rings) {
    for (let k = 0, m = r.length; k < m; k += 2) {
      const k2 = (k + 2) % m;
      const y0 = r[k + 1], y1 = r[k2 + 1];
      if ((y0 > n) !== (y1 > n) && e < r[k] + ((n - y0) / (y1 - y0)) * (r[k2] - r[k])) inside = !inside;
    }
  }
  return inside;
}

/** Bounding box of a flat ring. */
export function ringBox(r) {
  let e0 = Infinity, e1 = -Infinity, n0 = Infinity, n1 = -Infinity;
  for (let k = 0; k < r.length; k += 2) {
    if (r[k] < e0) e0 = r[k];
    if (r[k] > e1) e1 = r[k];
    if (r[k + 1] < n0) n0 = r[k + 1];
    if (r[k + 1] > n1) n1 = r[k + 1];
  }
  return { e0, e1, n0, n1 };
}
