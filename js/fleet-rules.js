/* ==========================================================================
   Bridge 3D — through a fishing fleet, judged
   --------------------------------------------------------------------------
   Where the area has a fishing fleet (js/fishing.js), own ship's way through
   it against China MSA's guidance for these waters (Huatai circular
   PNI2026-03), with the exercise's own figures where the MSA gives none:
     · never between the two vessels of a pair trawler: their one net hangs
       between them (the MSA prohibits it);
     · never over a trawl astern of a trawler, a drift-netter's nets or a
       string of stow nets: a fouled propeller, and the crew's gear lost;
     · no fishing vessel passed closer than 0.1 NM, hull to hull;
   and, for information, the MSA's guide: 0.5 NM off a fishing vessel, 1 NM
   off a trawler's stern, 0.5 NM off a drift net, 300 m off stow nets and
   their markers (through the gaps between them), and 12 kn or less where
   more than 40 craft work a 10 NM square (8 kn in restricted visibility).
   ========================================================================== */

import { KN, NM } from './colreg/sim-core.js';

const RAD = Math.PI / 180;

/** The guide: figures marked MSA are China MSA's; the rest are this simulator's. */
export const FLEET_RULES_GUIDE = Object.freeze({
  /** Closer than this to a fishing vessel, hull to hull, fails (NM). */
  failNm: 0.1,
  /** MSA: a fishing vessel passed at this or more in dense waters (NM). */
  cpaNm: 0.5,
  /** MSA: a trawler's stern (her trawl) passed at this or more (NM). */
  sternNm: 1,
  /** A drift net passed at this or more (NM). */
  netsNm: 0.5,
  /** Stow nets and their marker buoys passed at this or more (m), through the 1,000 m gaps between strings. */
  stowM: 300,
  /** MSA: speed through the water at most this where the fleet is dense (kn), */
  denseKn: 12,
  /** dense being more than this many craft in a 10 NM square, */
  densePer100: 40,
  /** and at most this in restricted visibility among the fleet (kn). */
  fogKn: 8,
  /** Gear and vessels further than this from her are not looked at (m). */
  rangeM: 4000,
  /** Time to come down to the guide's speed once among the fleet or in poor visibility (s). */
  slowS: 300,
  /** A pair or gear within this of her has been met: its row is judged (NM). */
  metNm: 1
});

/** The radius of a circle of 100 square nautical miles (m): the fleet counted in it. */
const SQUARE_R = Math.sqrt(100 / Math.PI) * NM;

/** Which side of the line a→b the point p is on: +1, −1 (0 on it). */
const side = (ax, ay, bx, by, px, py) => Math.sign((bx - ax) * (py - ay) - (by - ay) * (px - ax));

/** How far along the line a→b (0 at a, 1 at b) the foot of (px, py) is. */
function along(ax, ay, bx, by, px, py) {
  const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
  return L2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / L2 : 0;
}

/** Distance from (px, py) to the segment a→b. */
function toSegment(ax, ay, bx, by, px, py) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, along(ax, ay, bx, by, px, py)));
  return Math.hypot(px - ax - dx * t, py - ay - dy * t);
}

/** Whether the segments p→q and a→b cross. */
function crosses(px, py, qx, qy, ax, ay, bx, by) {
  return side(px, py, qx, qy, ax, ay) * side(px, py, qx, qy, bx, by) < 0 && side(ax, ay, bx, by, px, py) * side(ax, ay, bx, by, qx, qy) < 0;
}

/** Whether (px, py) is inside the triangle a, b, c. */
function inTriangle(a, b, c, px, py) {
  const s1 = side(a[0], a[1], b[0], b[1], px, py), s2 = side(b[0], b[1], c[0], c[1], px, py), s3 = side(c[0], c[1], a[0], a[1], px, py);
  return (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0);
}

/**
 * The line a vessel's gear lies along, written into `out` ([ae, an, be, bn]); false if she has none.
 * A trawl runs from her stern astern of her; a drift-netter's nets, or a stow-net boat's string,
 * from her along their bearing.
 */
export function gearLine(s, out) {
  const g = s.gear;
  if (!g || !(g.length > 0)) return false;
  if (g.kind === 'nets' || g.kind === 'stow') {
    const b = (g.bearing ?? 0) * RAD;
    out[0] = s.e; out[1] = s.n; out[2] = s.e + Math.sin(b) * g.length; out[3] = s.n + Math.cos(b) * g.length;
    return true;
  }
  if (g.kind !== 'trawl') return false;
  const h = s.heading * RAD, ux = Math.sin(h), uy = Math.cos(h), half = s.spec.L / 2;
  out[0] = s.e - ux * half; out[1] = s.n - uy * half;
  out[2] = out[0] - ux * g.length; out[3] = out[1] - uy * g.length;
  return true;
}

/**
 * The pair's net: the triangle from the two vessels to the cod-end astern of their middle, written
 * into `a`, `b`, `c`. The water between them, ahead of the net too, is inside it.
 */
export function pairNet(s, t, a, b, c) {
  const h = s.heading * RAD, ux = Math.sin(h), uy = Math.cos(h);
  const len = Math.max(s.gear?.length ?? 450, t.gear?.length ?? 0) + (s.spec.L + t.spec.L) / 4;
  a[0] = s.e + ux * s.spec.L / 2; a[1] = s.n + uy * s.spec.L / 2;
  b[0] = t.e + ux * t.spec.L / 2; b[1] = t.n + uy * t.spec.L / 2;
  c[0] = (s.e + t.e) / 2 - ux * len; c[1] = (s.n + t.n) / 2 - uy * len;
}

/** Where her bow, middle and stern are, written into `out` ([be, bn, me, mn, se, sn]). */
function hullPoints(own, out) {
  const h = own.heading * RAD, half = (own.spec?.L ?? 0) / 2, ux = Math.sin(h) * half, uy = Math.cos(h) * half;
  out[0] = own.e + ux; out[1] = own.n + uy; out[2] = own.e; out[3] = own.n; out[4] = own.e - ux; out[5] = own.n - uy;
  return out;
}

/** Whether any of her bow, middle and stern went across the segment a→b between the two steps. */
function hullCrossed(was, now, ax, ay, bx, by) {
  for (let k = 0; k < 6; k += 2) if (crosses(was[k], was[k + 1], now[k], now[k + 1], ax, ay, bx, by)) return true;
  return false;
}

/**
 * The watch on her way through the fleet. `step` after each sim step; `rows` for the debrief.
 * @param {{record?: {event: Function}|null, guide?: object}} o
 */
export function createFleetRules({ record = null, guide = FLEET_RULES_GUIDE } = {}) {
  const line = [0, 0, 0, 0], A = [0, 0], B = [0, 0], C = [0, 0];
  /** Her bow, middle and stern now and at the last step. */
  let hull = [0, 0, 0, 0, 0, 0], prev = [0, 0, 0, 0, 0, 0], hasPrev = false;
  /** Vessels whose gear she has been over, by id: each counted once. */
  const overIds = new Set();
  /** When the fleet became dense round her, and when she came among it in poor visibility. */
  let denseSince = null, fogSince = null;
  const pairs = new Map();
  const byId = new Map();
  let idClock = Infinity;
  const w = {
    guide,
    /** Pairs she passed between: { names, at }. */
    between: [],
    /** Gear she went over: { name, kind, at }. */
    over: [],
    /** Pairs and gear met (within `metNm`), by id. */
    pairsMet: new Set(),
    gearMet: new Set(),
    /** The closest fishing vessel (hull to hull), trawl (from abaft the trawler's beam), drift net and stow net string (m), with names and times. */
    closest: { d: Infinity, name: null, at: null },
    trawl: { d: Infinity, name: null, at: null },
    nets: { d: Infinity, name: null, at: null },
    stow: { d: Infinity, name: null, at: null },
    /** Speed through the water over the guide: seconds, the most (kn) and when it began. */
    fast: { s: 0, kn: 0, at: null, count: 0 },
    fastFog: { s: 0, kn: 0, at: null },
    /** Fishing craft in the 10 NM square round her, counted every second. */
    density: 0,
    densityClock: Infinity,
    /** Whether a fleet vessel has been seen at all. */
    seen: false,
    /** A pair her heading line runs into within `metNm` (checked every second): { names }, or null. */
    ahead: null,

    /**
     * @param {number} dt
     * @param {object} own her ship
     * @param {object[]} ships the traffic
     * @param {number} time
     * @param {{restricted?: boolean}} env
     */
    step(dt, own, ships, time, { restricted = false } = {}) {
      const R = guide.rangeM, met = guide.metNm * NM;
      w.densityClock += dt;
      const count = w.densityClock >= 1;
      if (count) w.densityClock = 0;
      idClock += dt;
      if (idClock >= 1) {
        idClock = 0;
        byId.clear();
        for (const s of ships) if (s.fleet && s.pair != null && s.alive !== false) byId.set(s.id, s);
      }
      let n = 0, ahead = null;
      const h = own.heading * RAD, qx = own.e + Math.sin(h) * met, qy = own.n + Math.cos(h) * met;
      const tmp = prev; prev = hull; hull = hullPoints(own, tmp);
      const moved = hasPrev;
      hasPrev = true;
      const halfB = (own.spec?.B ?? 0) / 2;
      for (const s of ships) {
        if (!s.fleet || s.alive === false) continue;
        w.seen = true;
        const de = s.e - own.e, dn = s.n - own.n;
        if (count && de * de + dn * dn < SQUARE_R * SQUARE_R) n++;
        if (Math.abs(de) > R || Math.abs(dn) > R) continue;
        // Hull to hull: from her centreline, less half her beam and half the fishing vessel's length.
        const d = Math.max(0, toSegment(hull[0], hull[1], hull[4], hull[5], s.e, s.n) - halfB - s.spec.L / 2);
        if (d < w.closest.d) { w.closest.d = d; w.closest.name = s.spec.name; w.closest.at = time; }
        const sh = s.heading * RAD, fx = Math.sin(sh), fy = Math.cos(sh);
        // A pair, once, from the vessel with the lower id: between the two of them is inside their net.
        const mate = s.pair != null ? byId.get(s.pair) : null;
        const paired = !!mate && mate.alive !== false;
        if (paired && s.id < s.pair) {
          const t = mate;
          {
            pairNet(s, t, A, B, C);
            const key = `${s.id}-${t.id}`;
            const m = Math.min(toSegment(A[0], A[1], C[0], C[1], own.e, own.n), toSegment(B[0], B[1], C[0], C[1], own.e, own.n), toSegment(A[0], A[1], B[0], B[1], own.e, own.n));
            if (m < met) w.pairsMet.add(key);
            // The guide's mile off the stern: from between their sterns, once she is abaft their beam.
            const me = (s.e + t.e) / 2 - fx * s.spec.L / 2, mn = (s.n + t.n) / 2 - fy * s.spec.L / 2;
            if ((own.e - me) * fx + (own.n - mn) * fy < 0) {
              const mid = Math.hypot(own.e - me, own.n - mn);
              if (mid < w.trawl.d) { w.trawl.d = mid; w.trawl.name = `${s.spec.name} and ${t.spec.name}`; w.trawl.at = time; }
            }
            // Inside their net: her bow, middle or stern in the triangle, or her hull across its sides.
            const inside = inTriangle(A, B, C, hull[0], hull[1]) || inTriangle(A, B, C, hull[2], hull[3]) || inTriangle(A, B, C, hull[4], hull[5])
              || crosses(hull[0], hull[1], hull[4], hull[5], A[0], A[1], C[0], C[1]) || crosses(hull[0], hull[1], hull[4], hull[5], B[0], B[1], C[0], C[1]);
            if (count && !ahead && !inside && (crosses(own.e, own.n, qx, qy, A[0], A[1], B[0], B[1]) || crosses(own.e, own.n, qx, qy, A[0], A[1], C[0], C[1]) || crosses(own.e, own.n, qx, qy, B[0], B[1], C[0], C[1]))) {
              ahead = s.spec.name < t.spec.name ? [s.spec.name, t.spec.name] : [t.spec.name, s.spec.name];
            }
            if (inside && !pairs.get(key)) {
              w.between.push({ names: [s.spec.name, t.spec.name], at: time });
              record?.event(time, 'note', `Passed between the pair trawlers ${s.spec.name} and ${t.spec.name}, over their net.`, { level: 'alarm', id: `fleet-pair-${key}` });
            }
            pairs.set(key, inside);
          }
        }
        // A pair's net is judged above; one whose mate has gone tows her own trawl.
        if (paired || !gearLine(s, line)) continue;
        const g = toSegment(line[0], line[1], line[2], line[3], own.e, own.n);
        const stow = s.gear.kind === 'stow', nets = s.gear.kind === 'nets' || stow;
        if (stow) {
          // From her hull to the string and the markers along it.
          const h = Math.max(0, Math.min(g, toSegment(line[0], line[1], line[2], line[3], hull[0], hull[1]), toSegment(line[0], line[1], line[2], line[3], hull[4], hull[5])) - halfB);
          if (h < w.stow.d) { w.stow.d = h; w.stow.name = s.spec.name; w.stow.at = time; }
        } else if (nets) {
          if (g < w.nets.d) { w.nets.d = g; w.nets.name = s.spec.name; w.nets.at = time; }
        } else if (de * fx + dn * fy > 0) {
          // The guide's mile off a trawler's stern, from abaft her beam.
          const st = Math.hypot(own.e - line[0], own.n - line[1]);
          if (st < w.trawl.d) { w.trawl.d = st; w.trawl.name = s.spec.name; w.trawl.at = time; }
        }
        if (g < met) w.gearMet.add(s.id);
        // Over the gear: her bow, middle or stern went across its line since the last step (her own
        // way, not the gear swinging as a trawler turns), or her hull lies along a drift net.
        if (overIds.has(s.id)) continue;
        const lying = nets && g < halfB && along(line[0], line[1], line[2], line[3], own.e, own.n) > 0;
        if ((moved && hullCrossed(prev, hull, line[0], line[1], line[2], line[3])) || lying) {
          overIds.add(s.id);
          w.over.push({ name: s.spec.name, kind: s.gear.kind, at: time });
          record?.event(time, 'note', stow
            ? `Over the stow nets of ${s.spec.name}: a fouled propeller, and her nets lost.`
            : nets
            ? `Over the drift nets of ${s.spec.name}: a fouled propeller, and her nets lost.`
            : `Over the trawl astern of ${s.spec.name}: a fouled propeller, and her trawl lost.`, { level: 'alarm', id: `fleet-gear-${s.id}` });
        }
      }
      if (count) {
        w.density = n;
        if (!ahead) w.ahead = null;
        else if (!w.ahead || w.ahead.names[0] !== ahead[0] || w.ahead.names[1] !== ahead[1]) w.ahead = { names: ahead };
      }
      // Speed through the water against the guide, where the fleet is dense or the visibility poor,
      // once she has had time to come down to it.
      const kn = Math.abs(own.speed ?? 0) / KN;
      const dense = w.density > guide.densePer100;
      denseSince = dense ? denseSince ?? time : null;
      const fog = restricted && w.density > 0;
      fogSince = fog ? fogSince ?? time : null;
      if (dense && time - denseSince >= guide.slowS && kn > guide.denseKn + 0.05) {
        if (w.fast.at === null) w.fast.at = time;
        w.fast.s += dt; w.fast.kn = Math.max(w.fast.kn, kn); w.fast.count = Math.max(w.fast.count, w.density);
      }
      if (fog && time - fogSince >= guide.slowS && kn > guide.fogKn + 0.05) {
        if (w.fastFog.at === null) w.fastFog.at = time;
        w.fastFog.s += dt; w.fastFog.kn = Math.max(w.fastFog.kn, kn);
      }
    }
  };
  return w;
}

const nm = (m) => `${(m / NM).toFixed(2)} NM`;

/**
 * The debrief's rows: three judged (never between a pair, never over gear, no fishing vessel within
 * 0.1 NM) and the MSA's guide for information. None where she met no fleet.
 * @param {ReturnType<typeof createFleetRules>|null} w
 * @param {{over?: boolean}} o
 */
export function fleetRows(w, { over = false } = {}) {
  if (!w?.seen) return [];
  const G = w.guide;
  const rows = [];
  const b = w.between[0];
  rows.push({
    id: 'fleet-pair', label: 'Pair trawlers: round both vessels, never between them, where their net is (China MSA)',
    pass: b ? false : w.pairsMet.size ? true : null,
    value: b ? `Between ${b.names[0]} and ${b.names[1]}${w.between.length > 1 ? `, and ${w.between.length - 1} more pair${w.between.length > 2 ? 's' : ''}` : ''}`
      : w.pairsMet.size ? `Rounded ${w.pairsMet.size} pair${w.pairsMet.size > 1 ? 's' : ''} within ${G.metNm} NM` : `No pair within ${G.metNm} NM${over ? '' : ' yet'}`,
    at: b ? b.at : null
  });
  const o = w.over[0];
  const metGear = w.gearMet.size;
  rows.push({
    id: 'fleet-gear', label: 'Trawls, drift nets and stow nets: never over the gear (a fouled propeller)',
    pass: o ? false : metGear ? true : null,
    value: o ? `Over ${o.kind === 'nets' ? 'the drift nets' : o.kind === 'stow' ? 'the stow nets' : 'the trawl'} of ${o.name}${w.over.length > 1 ? `, and ${w.over.length - 1} more` : ''}`
      : metGear ? `Clear of ${metGear} vessel${metGear > 1 ? 's\'' : '\'s'} gear within ${G.metNm} NM` : `No gear within ${G.metNm} NM${over ? '' : ' yet'}`,
    at: o ? o.at : null
  });
  const c = w.closest;
  rows.push({
    id: 'fleet-cpa', label: `Fishing vessels passed at ${G.failNm} NM or more, hull to hull`,
    pass: Number.isFinite(c.d) ? c.d >= G.failNm * NM : null,
    value: Number.isFinite(c.d) ? `Closest ${nm(c.d)} clear — ${c.name}` : 'None within 2 NM',
    at: Number.isFinite(c.d) ? c.at : null
  });
  // The MSA's guide, for information: each figure kept or not.
  const under = [];
  if (c.d < G.cpaNm * NM) under.push(`a fishing vessel at ${nm(c.d)} (guide ${G.cpaNm})`);
  if (w.trawl.d < G.sternNm * NM) under.push(`a trawl at ${nm(w.trawl.d)} (guide ${G.sternNm})`);
  if (w.nets.d < G.netsNm * NM) under.push(`drift nets at ${nm(w.nets.d)} (guide ${G.netsNm})`);
  if (w.stow.d < G.stowM) under.push(`stow nets at ${Math.round(w.stow.d)} m (guide ${G.stowM} m)`);
  if (w.fast.s >= 10) under.push(`${w.fast.kn.toFixed(1)} kn among ${w.fast.count} craft in 10 NM square, ${Math.round(w.fast.s)} s over ${G.denseKn} kn`);
  if (w.fastFog.s >= 10) under.push(`${w.fastFog.kn.toFixed(1)} kn in restricted visibility, ${Math.round(w.fastFog.s)} s over ${G.fogKn} kn`);
  const first = [c.d < G.cpaNm * NM ? c.at : null, w.trawl.d < G.sternNm * NM ? w.trawl.at : null, w.nets.d < G.netsNm * NM ? w.nets.at : null, w.stow.d < G.stowM ? w.stow.at : null, w.fast.s >= 10 ? w.fast.at : null, w.fastFog.s >= 10 ? w.fastFog.at : null]
    .filter((t) => t !== null).sort((x, y) => x - y)[0] ?? null;
  rows.push({
    id: 'fleet-guide',
    label: `China MSA's guide among the fleet (for information): ${G.cpaNm} NM off a fishing vessel, ${G.sternNm} NM off a trawler's stern, ${G.netsNm} NM off drift nets, ${G.stowM} m off stow nets, ${G.denseKn} kn or less among more than ${G.densePer100} craft in a 10 NM square, ${G.fogKn} kn in restricted visibility`,
    pass: null,
    value: under.length ? `Inside the guide: ${under.join('; ')}` : 'Every figure kept',
    at: first
  });
  return rows;
}
