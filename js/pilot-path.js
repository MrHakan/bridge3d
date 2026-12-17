/* ==========================================================================
   The pilot boat's path: where it meets her (a lead point from her course and
   speed), and a way there through water deep enough for it (A* over a grid on
   the chart, the legs pulled straight). DOM-free; js/pilot.js uses it.

   · PATH_GUIDE      – the grid's figures
   · interceptPoint() – where a boat meets a moving point
   · clearLine()      – a straight leg through water only
   · planPath()       – waypoints round land and shallows, or null
   ========================================================================== */

export const PATH_GUIDE = Object.freeze({
  /** The grid's cell (m) at the least, the room round the two ends (m), and the most cells searched. */
  cellM: 50, padM: 1500, maxCells: 90000,
  /** A leg is checked this often along it (m). */
  stepM: 20
});

/**
 * Where a boat at `from` running at `v` m/s meets a point now at `at` moving at (ve, vn) m/s: { e, n, t }
 * (t in s). When it can never catch the point, the point itself (t its straight-line time).
 */
export function interceptPoint(from, at, ve, vn, v) {
  const dx = at.e - from.e, dy = at.n - from.n;
  const a = ve * ve + vn * vn - v * v, b = 2 * (dx * ve + dy * vn), c = dx * dx + dy * dy;
  let t = null;
  if (Math.abs(a) < 1e-9) t = b < 0 ? -c / b : null;
  else {
    const disc = b * b - 4 * a * c;
    if (disc >= 0) {
      const r = Math.sqrt(disc), t1 = (-b - r) / (2 * a), t2 = (-b + r) / (2 * a);
      t = [t1, t2].filter((x) => x > 0).sort((p, q) => p - q)[0] ?? null;
    }
  }
  if (t === null) return { e: at.e, n: at.n, t: Math.sqrt(c) / Math.max(v, 0.1) };
  return { e: at.e + ve * t, n: at.n + vn * t, t };
}

/** A straight leg from `a` to `b` through water only (`water(e, n)`), checked every `stepM`. */
export function clearLine(a, b, water, stepM = PATH_GUIDE.stepM) {
  const d = Math.hypot(b.e - a.e, b.n - a.n), k = Math.max(1, Math.ceil(d / stepM));
  for (let i = 1; i <= k; i++) {
    const f = i / k;
    if (!water(a.e + (b.e - a.e) * f, a.n + (b.n - a.n) * f)) return false;
  }
  return true;
}

/**
 * A way from `from` to `to` through water (`water(e, n)` true where the boat may go): the waypoints after
 * `from`, the last `to`; [to] when the straight leg is clear; null when there is none in the grid. The grid
 * spans the two ends with `padM` round them; its cells grow past `cellM` to stay under `maxCells`. Each
 * cell is water at its centre; the search runs on eight neighbours (no corner cut past a dry cell), and
 * the cells found are pulled into the fewest straight legs.
 */
export function planPath(from, to, water, { cellM = PATH_GUIDE.cellM, padM = PATH_GUIDE.padM, maxCells = PATH_GUIDE.maxCells } = {}) {
  if (clearLine(from, to, water)) return [{ e: to.e, n: to.n }];
  const e0 = Math.min(from.e, to.e) - padM, n0 = Math.min(from.n, to.n) - padM;
  const spanE = Math.abs(to.e - from.e) + 2 * padM, spanN = Math.abs(to.n - from.n) + 2 * padM;
  const cell = Math.max(cellM, Math.sqrt((spanE * spanN) / maxCells));
  const cols = Math.ceil(spanE / cell), rows = Math.ceil(spanN / cell), size = cols * rows;
  const ce = (i) => e0 + ((i % cols) + 0.5) * cell, cn = (i) => n0 + (Math.floor(i / cols) + 0.5) * cell;
  const at = (p) => Math.min(rows - 1, Math.max(0, Math.floor((p.n - n0) / cell))) * cols + Math.min(cols - 1, Math.max(0, Math.floor((p.e - e0) / cell)));
  const start = at(from), goal = at(to);
  // 0 not looked at, 1 water, 2 dry (each cell looked at once, when the search reaches it).
  const seen = new Uint8Array(size);
  const wet = (i) => {
    if (i === start || i === goal) return true;
    if (!seen[i]) seen[i] = water(ce(i), cn(i)) ? 1 : 2;
    return seen[i] === 1;
  };
  const g = new Float64Array(size).fill(Infinity), came = new Int32Array(size).fill(-1), shut = new Uint8Array(size);
  const gc = goal % cols, gr = Math.floor(goal / cols);
  const h = (i) => {
    const dc = Math.abs((i % cols) - gc), dr = Math.abs(Math.floor(i / cols) - gr);
    return (Math.max(dc, dr) + (Math.SQRT2 - 1) * Math.min(dc, dr)) * cell;
  };
  // A binary heap of cells on f = g + h.
  const heap = [], f = new Float64Array(size);
  const push = (i) => {
    heap.push(i);
    let k = heap.length - 1;
    while (k > 0) {
      const up = (k - 1) >> 1;
      if (f[heap[up]] <= f[heap[k]]) break;
      [heap[up], heap[k]] = [heap[k], heap[up]];
      k = up;
    }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1, r = l + 1;
        let m = k;
        if (l < heap.length && f[heap[l]] < f[heap[m]]) m = l;
        if (r < heap.length && f[heap[r]] < f[heap[m]]) m = r;
        if (m === k) break;
        [heap[m], heap[k]] = [heap[k], heap[m]];
        k = m;
      }
    }
    return top;
  };
  g[start] = 0;
  f[start] = h(start);
  push(start);
  let found = false;
  while (heap.length) {
    const i = pop();
    if (shut[i]) continue;
    if (i === goal) { found = true; break; }
    shut[i] = 1;
    const c = i % cols, r = Math.floor(i / cols);
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (!dr && !dc) continue;
        const nc = c + dc, nr = r + dr;
        if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
        const j = nr * cols + nc;
        if (shut[j] || !wet(j)) continue;
        // No corner cut past a dry cell.
        if (dc && dr && (!wet(r * cols + nc) || !wet(nr * cols + c))) continue;
        const step = (dc && dr ? Math.SQRT2 : 1) * cell;
        if (g[i] + step < g[j]) {
          g[j] = g[i] + step;
          f[j] = g[j] + h(j);
          came[j] = i;
          push(j);
        }
      }
    }
  }
  if (!found) return null;
  const cells = [];
  for (let i = goal; i !== -1 && i !== start; i = came[i]) cells.push({ e: ce(i), n: cn(i) });
  cells.reverse();
  cells[cells.length - 1] = { e: to.e, n: to.n };
  // Pulled straight: from each point, on to the farthest one in clear sight.
  const out = [];
  let here = from, k = 0;
  while (k < cells.length) {
    let far = k;
    for (let j = cells.length - 1; j > k; j--) if (clearLine(here, cells[j], water)) { far = j; break; }
    out.push(cells[far]);
    here = cells[far];
    k = far + 1;
  }
  return out;
}
