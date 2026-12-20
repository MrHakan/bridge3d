/* ==========================================================================
   Bridge 3D — A dredged canal's cross-sections over an area's seabed
   --------------------------------------------------------------------------
   An area's `canal` (scripts/build-areas.mjs puts it in its chart): reaches,
   each a centre line with the trapezoid section its authority publishes:
   the depth, the half-width of the bed at that depth and the side slope
   (horizontal over vertical). The area's grid is too coarse to carry a
   channel 300 m wide, so `withCanal` lays the sections over it, as
   js/berths.js lays a berth's dredging; a reach cut through the land
   (`banks`) also raises its banks just outside the water line. No DOM.
   ========================================================================== */

/** The band (m) outside a land-cut reach's water line that reads as its bank. */
export const BANK_M = 110;
/** The height (m) of the bank, where the grid reads lower. */
export const BANK_TOP = 2;
const CELL = 400;

/** The water line's half-width (m) of a section: the bed's half-width and the slope up to the surface. */
export const waterHalf = (r) => r.bed + r.depth * r.slope;

/** Depth (m) of a section `x` m off its centre line: the bed, the side slope, 0 at the water line and beyond. */
export function sectionDepth(r, x) {
  const ax = Math.abs(x);
  if (ax <= r.bed) return r.depth;
  return Math.max(0, r.depth - (ax - r.bed) / r.slope);
}

/**
 * The reaches indexed by cell: each segment listed in every cell it reaches within its water line
 * and bank. `segments` is flat: [ae, an, be, bn, reach index, …].
 */
export function indexCanal(canal) {
  const reaches = canal?.reaches ?? [];
  const cells = new Map(), segs = [];
  reaches.forEach((r, ri) => {
    const pad = waterHalf(r) + (r.banks ? BANK_M : 0);
    for (let k = 2; k < r.line.length; k += 2) {
      const s = segs.length / 5;
      const ae = r.line[k - 2], an = r.line[k - 1], be = r.line[k], bn = r.line[k + 1];
      segs.push(ae, an, be, bn, ri);
      const i0 = Math.floor((Math.min(ae, be) - pad) / CELL), i1 = Math.floor((Math.max(ae, be) + pad) / CELL);
      const j0 = Math.floor((Math.min(an, bn) - pad) / CELL), j1 = Math.floor((Math.max(an, bn) + pad) / CELL);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const key = i * 65536 + j;
        let list = cells.get(key);
        if (!list) cells.set(key, (list = []));
        list.push(s);
      }
    }
  });
  return { reaches, cells, segs };
}

/**
 * Where (e, n) is against the canal: the deepest section depth over it (0 outside every reach's
 * water), whether it lies in a land-cut reach's bank, and the nearest reach with its lateral
 * offset (m, positive to the right of the line's direction) and the segment's direction.
 * `out` is filled and returned, so a caller in a loop allocates nothing.
 */
export function canalAt(index, e, n, out = {}) {
  out.depth = 0; out.bank = false; out.reach = -1; out.off = Infinity; out.ue = 0; out.un = 1;
  const list = index.cells.get(Math.floor(e / CELL) * 65536 + Math.floor(n / CELL));
  if (!list) return out;
  const S = index.segs, R = index.reaches;
  let best = Infinity;
  for (const s of list) {
    const o = s * 5, ae = S[o], an = S[o + 1], ex = S[o + 2] - ae, en = S[o + 3] - an, r = R[S[o + 4]];
    const L2 = ex * ex + en * en || 1e-9;
    const t = Math.max(0, Math.min(1, ((e - ae) * ex + (n - an) * en) / L2));
    const dx = e - ae - ex * t, dy = n - an - en * t, d = Math.hypot(dx, dy);
    const w = waterHalf(r);
    if (d < w) out.depth = Math.max(out.depth, sectionDepth(r, d));
    else if (r.banks && d < w + BANK_M) out.bank = true;
    if (d < best) {
      best = d;
      const L = Math.sqrt(L2);
      out.reach = S[o + 4]; out.ue = ex / L; out.un = en / L;
      // Right of the direction of the line: the cross product's sign.
      out.off = (ex * dy - en * dx) > 0 ? -d : d;
    }
  }
  return out;
}

/**
 * The area's seabed (`seabedAt(e, n)`, m, negative in water) with the canal's sections over it. In a
 * reach cut through the land the section is the seabed (the grid's cells straddle the banks); in open
 * water (a lake, a port, the approaches) the section only deepens it. Just outside a land-cut reach's
 * water line the bank is land. Without a canal, `seabedAt` itself.
 */
export function withCanal(canal, seabedAt) {
  if (!canal?.reaches?.length) return seabedAt;
  const index = indexCanal(canal), at = {};
  const R = index.reaches;
  return (e, n) => {
    const h = seabedAt(e, n);
    canalAt(index, e, n, at);
    if (at.depth > 0) {
      const cut = at.reach >= 0 && R[at.reach].banks;
      return cut ? -at.depth : Math.min(h, -at.depth);
    }
    if (at.bank) return Math.max(h, BANK_TOP);
    return h;
  };
}
