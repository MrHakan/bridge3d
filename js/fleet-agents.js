/* ==========================================================================
   Bridge 3D — the fishing fleet out to the horizon, in two tiers
   --------------------------------------------------------------------------
   The East China Sea's fleets run to hundreds of craft in sight of a ship on
   the coastal route. Integrating each of them with the traffic is too slow,
   so the fleet has two tiers.

   Tier B: every craft out to 12 NM is an agent on a closed-form track, a
   function of the seed, its id and the time alone. Two stations with the same
   seed see every agent in the same place at the same time, whatever steps
   they took to get there. The sea is cut into 3 NM cells; each cell's groups
   come from its own seeded draw, from a smooth density field, and lie wholly
   inside it, in water, clear of each other and of own ship's start:
     · pair trawlers, two vessels 200 m apart towing one net between them,
       round a long racetrack at 3–4 kn;
     · single trawlers round a short one at 4–6 kn, turning at its ends;
     · drift-netters lying stopped to their nets.
   Agents feed AIS, the radar's echoes and plots, and the fleet rules' count.
   They take no part in the rules: nothing steers for them, and they steer for
   nothing.

   Tier A: an agent that comes within 2.5 NM of her, or that will pass within
   1 NM in the next 12 minutes, joins the traffic as a sim-core trawler on the
   same track, with the same name, hull, gear and AIS. It is then a vessel
   that holds her course (Rule 18) and the rest of the traffic keeps clear of
   it. A pair joins and leaves together. Beyond 4 NM, and no longer closing,
   it goes back to its track. At most 24 fishing vessels are in the traffic at
   once, the nearest first.

   The figures are this simulator's.
   ========================================================================== */

import { KN, NM, mulberry32, entity, weighted, between, makeShipSpec, colregEntryId, closestApproach } from './colreg/sim-core.js';
import { fleetName, FLEET_GUIDE } from './fishing.js';
import { transponderClass, staticData } from './ais.js';

const RAD = Math.PI / 180;

/** The exercise's figures for the two tiers. */
export const AGENT_GUIDE = Object.freeze({
  /** A cell's side (m): each cell's groups are drawn from its own seed and lie inside it. */
  cellM: 3 * NM,
  /** Agents out to this range from her (NM). */
  radiusNm: 12,
  /** Fishing craft per square nautical mile at heavy density, on average over the field (some 0.9 fit). */
  perNm2: 1,
  /** Share of that at light, moderate and heavy density. */
  scale: Object.freeze([0.35, 0.6, 1]),
  /** The most agents shown, nearest first: desktop, phone, and a test browser (CI). */
  caps: Object.freeze({ desktop: 400, phone: 250, ci: 120 }),
  /** Tier A: in the traffic within this range (NM), or with CPA under `cpaNm` and TCPA under `tcpaMin`. */
  promoteNm: 2.5, cpaNm: 1, tcpaMin: 12,
  /** Back to Tier B beyond this range (NM), once no longer closing to `cpaNm`. */
  demoteNm: 4,
  /** With the traffic full, a nearer group takes the place of one further than it by this (m). */
  swapM: 926,
  /** The most fishing vessels in the traffic at once. */
  tierA: 24,
  /** No group's track or gear comes within this of her start (m). */
  keepM: FLEET_GUIDE.ownClear,
  /** Room kept between groups, and from a cell's edges (m). */
  clearM: 225,
  /** Range kept from the cells' groups to her before they are looked at again (s, m). */
  refreshS: 5, refreshM: 900
});

/** What a cell's groups are made of: pairs, single trawlers and drift-netters (as js/fishing.js). */
const KINDS = [['pair', 3], ['trawl', 5], ['nets', 3]];

/** A 32-bit hash of the seed and a cell's indices. */
function cellHash(seed, cx, cy, salt = 0) {
  let h = (seed ^ salt ^ 0x2545f491) >>> 0;
  h = Math.imul(h ^ ((cx + 0x8000) & 0xffff), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13) ^ ((cy + 0x8000) & 0xffff), 0xc2b2ae35) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x27d4eb2f) >>> 0;
  return (h ^ (h >>> 15)) >>> 0;
}

/**
 * Where on its track a group's member is at time t, written into `out` (e, n, heading).
 * The track is a racetrack: two straights of `Ls` along `u`, joined by half circles of radius `R`
 * turning towards `nx, ny`; `off` puts the member that far to the right of it.
 */
export function trackAt(g, t, off, out) {
  if (g.P === 0) { out.e = g.ce; out.n = g.cn; out.heading = g.h; out.speed = 0; return out; }
  const { ce, cn, ux, uy, nx, ny, Ls, R, P } = g;
  // Round the ends, each member at the speed of her own circle: the inner of a pair slower, the outer faster.
  const turnSide = nx * uy - ny * ux;
  let s = (g.phase + g.v * t) % P;
  if (s < 0) s += P;
  const half = Ls / 2, arc = Math.PI * R;
  let x, y, te, tn, k = 1;
  if (s < Ls) {
    x = ce - ux * half - nx * R + ux * s; y = cn - uy * half - ny * R + uy * s; te = ux; tn = uy;
  } else if (s < Ls + arc) {
    const a = (s - Ls) / R, c = Math.cos(a), si = Math.sin(a);
    x = ce + ux * half + (-nx * c + ux * si) * R; y = cn + uy * half + (-ny * c + uy * si) * R;
    te = nx * si + ux * c; tn = ny * si + uy * c;
    k = (R - turnSide * off) / R;
  } else if (s < 2 * Ls + arc) {
    const d = s - Ls - arc;
    x = ce + ux * half + nx * R - ux * d; y = cn + uy * half + ny * R - uy * d; te = -ux; tn = -uy;
  } else {
    const a = (s - 2 * Ls - arc) / R, c = Math.cos(a), si = Math.sin(a);
    x = ce - ux * half + (nx * c - ux * si) * R; y = cn - uy * half + (ny * c - uy * si) * R;
    te = -nx * si - ux * c; tn = -ny * si - uy * c;
    k = (R - turnSide * off) / R;
  }
  out.e = x + tn * off; out.n = y - te * off;
  out.speed = g.v * k;
  const h = Math.atan2(te, tn) / RAD;
  out.heading = h < 0 ? h + 360 : h;
  return out;
}

/**
 * A member's track as a closed polyline for the traffic to follow (`loop: 'loop'`), from where she
 * is at time t: the points, and the index of the one she heads for.
 */
export function trackRoute(g, t, off) {
  const { Ls, R } = g, arc = Math.PI * R;
  const turn = Math.max(4, Math.ceil(arc / 120));
  const marks = [0];
  for (let k = 0; k <= turn; k++) marks.push(Ls + (arc * k) / turn);
  for (let k = 0; k <= turn; k++) marks.push(2 * Ls + arc + (arc * k) / turn);
  marks.pop();
  const at = { e: 0, n: 0, heading: 0 };
  const route = marks.map((s) => { trackAt({ ...g, phase: s, v: 0 }, 0, off, at); return [at.e, at.n]; });
  let s = (g.phase + g.v * t) % g.P;
  if (s < 0) s += g.P;
  const next = marks.findIndex((m) => m > s + 1);
  return { route, wp: next < 0 ? 0 : next };
}

/** Oriented boxes: centre, unit axis, half length and half width. Whether a and b overlap. */
function boxesOverlap(a, b) {
  const axes = [[a.ux, a.uy], [-a.uy, a.ux], [b.ux, b.uy], [-b.uy, b.ux]];
  const dx = b.ce - a.ce, dy = b.cn - a.cn;
  for (const [ax, ay] of axes) {
    const ra = a.hl * Math.abs(a.ux * ax + a.uy * ay) + a.hw * Math.abs(-a.uy * ax + a.ux * ay);
    const rb = b.hl * Math.abs(b.ux * ax + b.uy * ay) + b.hw * Math.abs(-b.uy * ax + b.ux * ay);
    if (Math.abs(dx * ax + dy * ay) > ra + rb) return false;
  }
  return true;
}

/** Whether a box lies inside the rectangle [e0, e1] × [n0, n1]. */
function boxInside(b, e0, e1, n0, n1) {
  for (const [sl, sw] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
    const e = b.ce + b.ux * b.hl * sl - b.uy * b.hw * sw, n = b.cn + b.uy * b.hl * sl + b.ux * b.hw * sw;
    if (e < e0 || e > e1 || n < n0 || n > n1) return false;
  }
  return true;
}

/**
 * The fleet's two tiers for a session.
 * @param {object} o
 * @param {number} o.seed
 * @param {(e: number, n: number) => boolean} o.water where a fleet vessel can work (js/areas/areas.js)
 * @param {string} [o.density] 'light' | 'moderate' | 'heavy'
 * @param {number} [o.cap] the most agents shown (`AGENT_GUIDE.caps`)
 * @param {number[][]} [o.keep] start positions ([e, n]) no group's track or gear comes near
 * @param {number} [o.localMid] the coastal state's MID, for the agents' MMSIs
 * @param {object} [o.guide]
 */
export function createFleetAgents({ seed = 1, water, density = 'moderate', cap = AGENT_GUIDE.caps.desktop, keep = [], avoid = [], localMid = 412, guide = AGENT_GUIDE }) {
  const C = guide.cellM, scale = guide.scale[{ light: 0, moderate: 1, heavy: 2 }[density] ?? 1];
  // MMSIs: each member of each group in any 64 × 64 cells (192 NM square) has its own, from a block
  // of the coast's numbers, by a seeded shuffle of its cell and place in it.
  const mmsiMul = ((cellHash(seed, 7, 7, 0x3a5) | 1) & 0x3ffff) | 1, mmsiAdd = cellHash(seed, 9, 9, 0x5c1) & 0x3ffff;
  const mmsiOf = (cx, cy, k, j) => {
    const i = (((((cx % 64) + 64) % 64) * 64 + (((cy % 64) + 64) % 64)) * 64 + k * 2 + j) & 0x3ffff;
    return localMid * 1e6 + 700000 + ((Math.imul(i, mmsiMul) + mmsiAdd) & 0x3ffff);
  };
  const cells = new Map();
  const W = 4;   // the density field's grain, in cells

  /** The density field at a cell: smooth over `W` cells, between 0.25 and 1.75 of the mean. */
  function field(cx, cy) {
    const fx = Math.floor(cx / W), fy = Math.floor(cy / W), tx = cx / W - fx, ty = cy / W - fy;
    const v = (i, j) => cellHash(seed, fx + i, fy + j, 0x0f1e1d) / 4294967296;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = v(0, 0) + (v(1, 0) - v(0, 0)) * sx, b = v(0, 1) + (v(1, 1) - v(0, 1)) * sx;
    return 0.25 + 1.5 * (a + (b - a) * sy);
  }

  /** Whether the track (and gear) of a group is all in water and clear of the start positions. */
  function trackOK(g, offs, reach) {
    const at = { e: 0, n: 0, heading: 0 };
    const near = (e, n) => keep.some(([ke, kn]) => Math.hypot(e - ke, n - kn) < guide.keepM + reach);
    if (g.P === 0) {
      const steps = Math.max(2, Math.ceil(g.gear.length / 250));
      for (let k = 0; k <= steps; k++) {
        const f = k / steps, e = g.ce + Math.sin(g.gear.bearing * RAD) * g.gear.length * f, n = g.cn + Math.cos(g.gear.bearing * RAD) * g.gear.length * f;
        if (!water(e, n) || near(e, n)) return false;
      }
      return true;
    }
    const steps = Math.ceil(g.P / 125);
    for (let k = 0; k < steps; k++) {
      for (const off of offs) {
        trackAt({ ...g, phase: (g.P * k) / steps, v: 0 }, 0, off, at);
        if (!water(at.e, at.n) || near(at.e, at.n)) return false;
      }
    }
    return true;
  }

  /** One group drawn in a cell, or null where it will not fit. */
  function drawGroup(rng, cx, cy, k) {
    // Each box carries half the room kept between groups, and the cell's edge is half of it in too.
    const m = guide.clearM / 2, e0 = cx * C, n0 = cy * C;
    const kind = weighted(rng, KINDS);
    const ce = e0 + between(rng, m, C - m), cn = n0 + between(rng, m, C - m);
    const h = rng() * 360, ux = Math.sin(h * RAD), uy = Math.cos(h * RAD);
    const dir = rng() < 0.5 ? 1 : -1, nx = uy * dir, ny = -ux * dir;
    const g = { key: (((cx + 1024) * 2048 + (cy + 1024)) * 32 + k), kind, ce, cn, h, ux, uy, nx, ny, Ls: 0, R: 0, P: 0, v: 0, phase: 0, members: [] };
    let offs, L, gear, reach;
    if (kind === 'pair') {
      g.Ls = between(rng, 1500, 2600); g.R = 300; g.v = between(rng, 3, 4) * KN;
      offs = [-100, 100]; L = between(rng, 28, 42);
      gear = { kind: 'trawl', length: between(rng, 400, 500) };
      reach = gear.length;
      g.box = { ce, cn, ux, uy, hl: g.Ls / 2 + g.R + 100 + m, hw: g.R + 100 + m };
    } else if (kind === 'trawl') {
      g.Ls = between(rng, 700, 1500); g.R = between(rng, 150, 250); g.v = between(rng, 4, 6) * KN;
      offs = [0]; L = between(rng, 24, 38);
      gear = { kind: 'trawl', length: between(rng, 250, 350) };
      reach = gear.length;
      g.box = { ce, cn, ux, uy, hl: g.Ls / 2 + g.R + m, hw: g.R + m };
    } else {
      offs = [0]; L = between(rng, 20, 32);
      const length = between(rng, 900, 1600), bearing = (h + 90) % 360;
      gear = { kind: 'nets', length, bearing };
      reach = 0;
      const be = Math.sin(bearing * RAD), bn = Math.cos(bearing * RAD);
      g.box = { ce: ce + be * length / 2, cn: cn + bn * length / 2, ux: be, uy: bn, hl: length / 2 + 60 + m, hw: 60 + m };
    }
    g.P = kind === 'nets' ? 0 : 2 * g.Ls + 2 * Math.PI * g.R;
    g.phase = rng() * g.P;
    // The vessels: hull, name and AIS from the group's own draw, so every station has the same.
    const pairL = L;
    for (let j = 0; j < offs.length; j++) {
      const spec = makeShipSpec('trawler', rng, { L: kind === 'pair' ? pairL + between(rng, -1.5, 1.5) : L });
      spec.name = fleetName(rng);
      const status = kind === 'nets' ? 'fishing' : 'trawling';
      const view = {
        id: 1e9 + g.key * 2 + j, spec, status, entryId: kind === 'nets' ? 'fishing-other-gear-150m' : colregEntryId(spec, status),
        e: 0, n: 0, heading: h, speed: g.v, alive: true, fleet: true, holdsCourse: true, tierB: true,
        gear: { ...gear }, off: offs[j], group: g
      };
      const cls = transponderClass('trawler', spec.L, rng);
      view.ais = cls ? staticData(view, cls, rng, localMid) : null;
      if (view.ais) view.ais.mmsi = mmsiOf(cx, cy, k, j);
      g.members.push(view);
    }
    if (g.members.length === 2) { g.members[0].pair = g.members[1].id; g.members[1].pair = g.members[0].id; }
    g.offs = offs; g.reach = reach; g.gear = gear;
    return g;
  }

  /** Whether a member of the group lies on a ship of the traffic as the run starts (`avoid`). */
  function clashesAtStart(g) {
    const at = { e: 0, n: 0, heading: 0, speed: 0 };
    for (const m of g.members) {
      trackAt(g, 0, m.off, at);
      for (const a of avoid) if (Math.hypot(at.e - a.e, at.n - a.n) < (a.L + m.spec.L) / 2 + 150) return true;
    }
    return false;
  }

  /** A cell's groups: drawn once from its own seed. */
  function cell(cx, cy) {
    const id = `${cx},${cy}`;
    let c = cells.get(id);
    if (c) return c;
    const rng = mulberry32(cellHash(seed, cx, cy));
    const want = Math.floor(guide.perNm2 * scale * (C / NM) ** 2 * field(cx, cy) + rng());
    const groups = [];
    let craft = 0;
    for (let tries = 0; craft < want && tries < 120 && groups.length < 32; tries++) {
      const g = drawGroup(rng, cx, cy, groups.length);
      const m = guide.clearM / 2;
      if (!boxInside(g.box, cx * C + m, cx * C + C - m, cy * C + m, cy * C + C - m)) continue;
      if (groups.some((o) => boxesOverlap(o.box, g.box))) continue;
      if (!trackOK(g, g.offs, g.reach)) continue;
      if (avoid.length && clashesAtStart(g)) continue;
      groups.push(g);
      craft += g.members.length;
    }
    c = { cx, cy, groups };
    cells.set(id, c);
    return c;
  }

  const R = guide.radiusNm * NM;
  /** Groups in the cells round her, from the last look. */
  let near = [];
  let lastLook = { e: Infinity, n: Infinity, t: -Infinity };
  /** Groups in the traffic: group → its ships. */
  const promoted = new Map();
  const visible = [];
  const shown = [];
  const all = [];
  let checkClock = Infinity;

  function look(own, t) {
    const r = Math.ceil((R + C) / C);
    const ocx = Math.floor(own.e / C), ocy = Math.floor(own.n / C);
    near = [];
    for (let i = -r; i <= r; i++) {
      for (let j = -r; j <= r; j++) {
        const cx = ocx + i, cy = ocy + j;
        const de = Math.max(0, Math.abs((cx + 0.5) * C - own.e) - C / 2), dn = Math.max(0, Math.abs((cy + 0.5) * C - own.n) - C / 2);
        if (Math.hypot(de, dn) > R + C) continue;
        near.push(...cell(cx, cy).groups);
      }
    }
    // Cells left far behind are drawn again if she comes back.
    for (const [id, c] of cells) if (Math.abs(c.cx - ocx) > r + 2 || Math.abs(c.cy - ocy) > r + 2) cells.delete(id);
    lastLook = { e: own.e, n: own.n, t };
  }

  /** Puts every member of the groups round her on its track at t, and picks the nearest `cap` craft. */
  function place(own, t) {
    for (const g of near) {
      let d = Infinity;
      for (const m of g.members) {
        trackAt(g, t, m.off, m);
        d = Math.min(d, Math.hypot(m.e - own.e, m.n - own.n));
      }
      g.range = d;
    }
  }

  function pick() {
    shown.length = 0;
    const order = near.filter((g) => g.range <= R).sort((a, b) => a.range - b.range);
    let n = 0;
    for (const g of order) {
      if (n + g.members.length > cap) break;
      shown.push(g);
      n += g.members.length;
    }
  }

  function promote(g, traffic, t) {
    const ships = [];
    for (const m of g.members) {
      let s;
      if (g.P === 0) {
        s = entity('trawler', mulberry32(m.id), {
          spec: { ...m.spec }, status: 'fishing', route: [[m.e, m.n], [m.e + Math.sin(m.heading * RAD) * 20, m.n + Math.cos(m.heading * RAD) * 20]],
          loop: 'pingpong', dwell: 1e9, speedKn: 0, heading: m.heading
        });
      } else {
        const { route, wp } = trackRoute(g, t, m.off);
        s = entity('trawler', mulberry32(m.id), { spec: { ...m.spec }, status: 'trawling', route, loop: 'loop', speedKn: g.v / KN, heading: m.heading });
        s.wp = wp;
      }
      // The traffic keeps its names apart: hers is the fleet's, whatever it was given on joining.
      traffic.add(s);
      s.spec.name = m.spec.name;
      s.e = m.e; s.n = m.n; s.heading = m.heading; s.speed = m.speed;
      if (g.P === 0) { s.speed = s.targetSpeed = s.cruiseSpeed = 0; s.entryId = 'fishing-other-gear-150m'; }
      s.fleet = true; s.holdsCourse = true; s.gear = { ...m.gear }; s.ais = m.ais; s.agent = m.id;
      ships.push(s);
    }
    if (ships.length === 2) { ships[0].pair = ships[1].id; ships[1].pair = ships[0].id; }
    promoted.set(g, ships);
  }

  const risky = (own, view) => {
    const { cpa, tcpa } = closestApproach(own, view);
    return cpa < guide.cpaNm * NM && tcpa > 0 && tcpa < guide.tcpaMin * 60;
  };

  /**
   * Tier A on the same track as Tier B: each ship in the traffic is put where its member's track has it
   * at t, at her own speed round the ends, so a pair stays 200 m abeam and none jumps on leaving.
   */
  function sync(t) {
    for (const [g, ships] of promoted) {
      for (let j = 0; j < ships.length; j++) {
        const m = g.members[j], s = ships[j];
        trackAt(g, t, m.off, m);
        if (s.alive === false) continue;
        s.e = m.e; s.n = m.n; s.heading = m.heading; s.speed = m.speed;
        if (g.P !== 0) s.targetSpeed = m.speed;
      }
    }
  }

  const rangeOf = (own, ships) => {
    let d = Infinity;
    for (const s of ships) d = Math.min(d, Math.hypot(s.e - own.e, s.n - own.n));
    return d;
  };

  /** Tier A: in and out of the traffic, nearest first, within the cap. */
  function check(own, traffic, t) {
    let count = 0;
    for (const [g, ships] of promoted) {
      if (ships.some((s) => s.alive === false || (traffic.byId && !traffic.byId(s.id)))) {
        for (const s of ships) if (s.alive !== false) traffic.remove(s.id);
        promoted.delete(g);
        continue;
      }
      const d = rangeOf(own, ships);
      if (d > guide.demoteNm * NM && !ships.some((s) => risky(own, s))) {
        for (const s of ships) traffic.remove(s.id);
        promoted.delete(g);
        continue;
      }
      count += ships.length;
    }
    for (const g of shown) {
      if (promoted.has(g)) continue;
      if (!(g.range < guide.promoteNm * NM || g.members.some((m) => risky(own, m)))) continue;
      // Full: a nearer group takes the places of the furthest in the traffic that she is not closing,
      // a whole group at a time, when they are further by a margin (no swapping back and forth).
      if (count + g.members.length > guide.tierA) {
        const out = [];
        let room = guide.tierA - count;
        const far = [...promoted].map(([p, ships]) => [p, ships, rangeOf(own, ships)])
          .filter(([, ships, d]) => d > g.range + guide.swapM && !ships.some((s) => risky(own, s)))
          .sort((a, b) => b[2] - a[2]);
        for (const f of far) {
          if (room >= g.members.length) break;
          out.push(f);
          room += f[1].length;
        }
        if (room < g.members.length) continue;
        for (const [p, ships] of out) {
          for (const s of ships) traffic.remove(s.id);
          promoted.delete(p);
          count -= ships.length;
        }
      }
      promote(g, traffic, t);
      count += g.members.length;
    }
    return count;
  }

  const w = {
    guide,
    cap,
    /** Tier B craft shown now (not in the traffic), nearest first. */
    visible,
    /** How many fishing vessels are in the traffic (Tier A). */
    tierA: 0,
    /** The groups now in the traffic. */
    promoted,
    /** Every group drawn in the cells round her (for tests). */
    get groups() { return near; },
    /** A cell's groups, drawn from the seed (for tests). */
    cell,
    /**
     * After the traffic's step: every agent to its place at `t`, and Tier A in and out.
     * @param {number} t time on the fleet's clock (s): the same on every station
     * @param {object} own
     * @param {{add: Function, remove: Function, byId?: Function}} traffic
     * @param {number} dt
     */
    step(t, own, traffic, dt) {
      if (t - lastLook.t > guide.refreshS || Math.hypot(own.e - lastLook.e, own.n - lastLook.n) > guide.refreshM) look(own, t);
      place(own, t);
      sync(t);
      checkClock += dt;
      if (checkClock >= 1) {
        checkClock = 0;
        pick();
        w.tierA = check(own, traffic, t);
      }
      visible.length = 0;
      for (const g of shown) if (!promoted.has(g)) for (const m of g.members) visible.push(m);
    },
    /** The traffic and the Tier B craft in one list (kept, not made anew). */
    withTraffic(ships) {
      all.length = 0;
      for (const s of ships) all.push(s);
      for (const m of visible) all.push(m);
      return all;
    }
  };
  return w;
}
