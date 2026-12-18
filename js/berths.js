/* ==========================================================================
   Bridge 3D — Berths: the charted quays a ship is berthed at (#120)
   --------------------------------------------------------------------------
   An area's `berths` (scripts/build-areas.mjs puts them in its chart): the quay's face from A to B
   with the water on its right, the depth kept alongside, the bollards' spacing, the turning basin
   and the channel in from open water. The berth's pocket alongside, its basin and its channel are
   dredged to that depth: `withBerths` lays them over the area's seabed. No DOM.
   ========================================================================== */

/** Under-keel clearance a port asks of a ship alongside and in its basin: a tenth of her draught. */
export const PORT_UKC = 0.1;
/** The dredged pocket off the quay's face (m): wide enough for the widest ship and her fenders. */
export const ALONGSIDE_M = 80;
/** The quay's length a ship needs: her length and a tenth more for the lines fore and aft. */
export const QUAY_MARGIN = 1.1;

/**
 * The quay's face: its ends, length, the unit vector along it (A to B) and the one off it
 * towards the water (the right of A to B).
 */
export function quayOf(berth) {
  const [ae, an, be, bn] = berth.quay;
  const L = Math.hypot(be - ae, bn - an), ue = (be - ae) / L, un = (bn - an) / L;
  return { ae, an, be, bn, L, ue, un, we: un, wn: -ue };
}

/**
 * Where a point is against the quay: `along` from A (m), `off` the face towards the water (m,
 * negative behind it).
 */
export function againstQuay(berth, e, n) {
  const q = quayOf(berth), de = e - q.ae, dn = n - q.an;
  return { along: de * q.ue + dn * q.un, off: de * q.we + dn * q.wn, L: q.L };
}

/** The bollards along the face, numbered from A: as many as the spacing allows, centred on the quay. */
export function bollardsOf(berth) {
  const q = quayOf(berth), s = berth.bollards;
  const count = Math.floor(q.L / s) + 1, first = (q.L - (count - 1) * s) / 2;
  return Array.from({ length: count }, (_, k) => {
    const t = first + k * s;
    return { no: k + 1, e: q.ae + q.ue * t, n: q.an + q.un * t };
  });
}

/**
 * Whether the berth takes a ship of length `L` (m) at `draught` (m): the depth alongside gives her
 * the port's clearance (PORT_UKC) and the quay is long enough for her lines (QUAY_MARGIN).
 * @returns {{ok:boolean, need:number, why:string|null}} `need` the depth she needs (m)
 */
export function berthTakes(berth, { L, draught }) {
  const need = Math.round(draught * (1 + PORT_UKC) * 10) / 10;
  if (need > berth.depth) return { ok: false, need, why: `${berth.depth.toFixed(1)} m alongside; she needs ${need.toFixed(1)} m` };
  const quay = quayOf(berth).L;
  if (L * QUAY_MARGIN > quay) return { ok: false, need, why: `the quay is ${Math.round(quay)} m; she needs ${Math.round(L * QUAY_MARGIN)} m` };
  return { ok: true, need, why: null };
}

/** Distance (m) from a point to a polyline [e, n, e, n, …]. */
function toLine(line, e, n) {
  let best = Infinity;
  for (let k = 0; k + 3 < line.length; k += 2) {
    const ae = line[k], an = line[k + 1], ex = line[k + 2] - ae, en = line[k + 3] - an, L2 = ex * ex + en * en;
    const t = L2 ? Math.max(0, Math.min(1, ((e - ae) * ex + (n - an) * en) / L2)) : 0;
    best = Math.min(best, Math.hypot(e - ae - ex * t, n - an - en * t));
  }
  return best;
}

/** The depth (m) a berth keeps at a point: its pocket alongside, its basin or its channel; else 0. */
export function dredgedAt(berth, e, n) {
  const { along, off, L } = againstQuay(berth, e, n);
  if (along >= 0 && along <= L && off >= 0 && off <= ALONGSIDE_M) return berth.depth;
  const b = berth.basin;
  if (b && Math.hypot(e - b.e, n - b.n) <= b.r) return berth.depth;
  const a = berth.approach;
  if (a && toLine(a.line, e, n) <= a.width / 2) return berth.depth;
  return 0;
}

/**
 * The area's seabed (`seabedAt(e, n)`, m, negative in water) with its berths' dredging over it: no
 * shallower than a berth's depth where the berth keeps it. Without berths, `seabedAt` itself.
 */
export function withBerths(berths, seabedAt) {
  if (!berths?.length) return seabedAt;
  // Each berth's reach, so a point far from every berth costs a box test.
  const boxes = berths.map((b) => {
    const xs = [b.quay[0], b.quay[2]], ys = [b.quay[1], b.quay[3]];
    if (b.basin) { xs.push(b.basin.e - b.basin.r, b.basin.e + b.basin.r); ys.push(b.basin.n - b.basin.r, b.basin.n + b.basin.r); }
    for (let k = 0; k < (b.approach?.line.length ?? 0); k += 2) { xs.push(b.approach.line[k]); ys.push(b.approach.line[k + 1]); }
    const pad = Math.max(ALONGSIDE_M, (b.approach?.width ?? 0) / 2);
    return { b, e0: Math.min(...xs) - pad, e1: Math.max(...xs) + pad, n0: Math.min(...ys) - pad, n1: Math.max(...ys) + pad };
  });
  return (e, n) => {
    const h = seabedAt(e, n);
    let d = 0;
    for (const x of boxes) if (e >= x.e0 && e <= x.e1 && n >= x.n0 && n <= x.n1) d = Math.max(d, dredgedAt(x.b, e, n));
    return d > 0 ? Math.min(h, -d) : h;
  };
}
