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
     · drift-netters lying stopped to their nets;
     · on the stow-net grounds, which come in patches, stow-net boats at
       anchor at the end of a string of 8 to 10 nets set across the streams,
       each string 1,000 m or more from the next (China MSA), with 4 to 10
       marker buoys along it, about half of them on AIS: Class B, named
       NET MARK, BUOY or a number. A marker has no hull and plays no part in
       the rules, but it shows on the ECDIS and the radar like a small craft.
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

   In a multiplayer exercise the host puts Tier A in its traffic round every
   seat's ship (24 for each, up to three ships' worth), and they go on the wire
   as the traffic does, each with her agent's id. Every station draws the same
   Tier B from the seed on the host's clock, and leaves out the craft the
   host's traffic carries, so each is drawn once, where the host has her.

   The figures are this simulator's.
   ========================================================================== */

import { KN, NM, mulberry32, entity, weighted, between, makeShipSpec, colregEntryId, closestApproach } from './colreg/sim-core.js';
import { OWN_SHIPS } from './fleet.js';
import { fleetName, FLEET_GUIDE } from './fishing.js';
import { transponderClass, staticData, aisText } from './ais.js';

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
  refreshS: 5, refreshM: 900,
  /** Stow-net grounds: cells where a second smooth field is over this (about one cell in five). */
  stowField: 0.62,
  /** There, the weight of stow-net boats against the others (pairs 3, trawlers 5, drift-netters 3). */
  stowWeight: 12,
  /** Nets in a string (8–10 a voyage, IJF) and the room between them (m). */
  stowNets: Object.freeze([8, 10]), stowSpacingM: Object.freeze([60, 90]),
  /** A string's bearing (°, either way), across the flood and ebb that run NW–SE off Zhoushan, ± 15°. */
  stowBearing: 45,
  /** China MSA: about 1,000 m between net areas: no string comes nearer another (m). */
  stowGapM: 1000,
  /** Marker buoys along a string, the share on AIS, and how far they are looked at (NM), at most `markersMax`. */
  markers: Object.freeze([4, 10]), markerAis: 0.5, markerNm: 8, markersMax: 96
});

/** What a cell's groups are made of: pairs, single trawlers and drift-netters (as js/fishing.js). */
const KINDS = [['pair', 3], ['trawl', 5], ['nets', 3]];

/** A marker buoy's AIS name: what such transmitters are seen to send (Global Fishing Watch). */
function markerName(rng, boat, k) {
  const r = rng(), no = /\d+$/.exec(boat)?.[0] ?? String(10 + Math.floor(rng() * 90));
  const base = r < 0.35 ? `NET MARK ${k + 1}` : r < 0.6 ? `BUOY${k + 1}` : `${no}-${k + 1}`;
  // Some send their battery's charge after the name.
  return rng() < 0.3 ? `${base} ${60 + Math.floor(rng() * 40)}%` : base;
}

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
 * Where a multiplayer exercise's traffic is placed from (js/net/world.js): the same on the host and
 * every station, so the fleet they draw keeps clear of it alike.
 */
export function referenceStart(scenario, seed) {
  const spec = makeShipSpec('container', mulberry32(seed ^ 0x51f15e), { L: OWN_SHIPS.container.L, name: 'Own ship' });
  const p = scenario.start(spec);
  return [p.e, p.n];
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
 * @param {boolean} [o.remote] a multiplayer station's (or the instructor's own) view: Tier A is the
 *   host's, so this one puts nothing in the traffic and leaves out the craft the traffic carries
 * @param {object} [o.guide]
 */
export function createFleetAgents({ seed = 1, water, density = 'moderate', cap = AGENT_GUIDE.caps.desktop, keep = [], avoid = [], localMid = 412, remote = false, guide = AGENT_GUIDE }) {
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

  /** A smooth field over `W` cells, between 0 and 1, from the seed and `salt`. */
  function smooth(cx, cy, salt) {
    const fx = Math.floor(cx / W), fy = Math.floor(cy / W), tx = cx / W - fx, ty = cy / W - fy;
    const v = (i, j) => cellHash(seed, fx + i, fy + j, salt) / 4294967296;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = v(0, 0) + (v(1, 0) - v(0, 0)) * sx, b = v(0, 1) + (v(1, 1) - v(0, 1)) * sx;
    return a + (b - a) * sy;
  }
  /** The density field at a cell: between 0.25 and 1.75 of the mean. */
  const field = (cx, cy) => 0.25 + 1.5 * smooth(cx, cy, 0x0f1e1d);
  /** Whether a cell is on the stow-net grounds, and what its groups are drawn from. */
  const stowCell = (cx, cy) => smooth(cx, cy, 0x570e) > guide.stowField;
  const STOW_KINDS = [...KINDS, ['stow', guide.stowWeight]];
  // Marker buoys' MMSIs: eight digits from the coast's MID, as such transmitters often send; one to a
  // marker in any 16 × 16 cells (48 NM square), by a seeded shuffle of the 100,000 numbers.
  let markMul = (cellHash(seed, 3, 5, 0x6d1) % 100000) | 1;
  while (markMul % 5 === 0) markMul += 2;
  const markAdd = cellHash(seed, 5, 3, 0x1d6) % 100000;
  const markMmsiOf = (cx, cy, k, j) => {
    const i = (((((cx % 16) + 16) % 16) * 16 + (((cy % 16) + 16) % 16)) * 32 + k) * 10 + j;
    return localMid * 1e5 + (i * markMul + markAdd) % 100000;
  };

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
  function drawGroup(rng, cx, cy, k, kinds) {
    // Each box carries half the room kept between groups, and the cell's edge is half of it in too.
    const m = guide.clearM / 2, e0 = cx * C, n0 = cy * C;
    const kind = weighted(rng, kinds);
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
    } else if (kind === 'stow') {
      // At anchor at the end of her string, the nets set across the streams; her box keeps half the
      // gap between net areas all round it, so no other string, or group, comes within it.
      offs = [0]; L = between(rng, 30, 45);
      const nets = guide.stowNets[0] + Math.floor(rng() * (guide.stowNets[1] - guide.stowNets[0] + 1));
      const length = (nets - 1) * between(rng, guide.stowSpacingM[0], guide.stowSpacingM[1]);
      const bearing = (guide.stowBearing + between(rng, -15, 15) + (rng() < 0.5 ? 180 : 0) + 360) % 360;
      gear = { kind: 'stow', length, bearing, nets };
      reach = 0;
      const be = Math.sin(bearing * RAD), bn = Math.cos(bearing * RAD), gap = guide.stowGapM / 2;
      g.box = { ce: ce + be * length / 2, cn: cn + bn * length / 2, ux: be, uy: bn, hl: length / 2 + gap + m, hw: gap + m };
      g.h = (bearing + 180) % 360;
    } else {
      offs = [0]; L = between(rng, 20, 32);
      const length = between(rng, 900, 1600), bearing = (h + 90) % 360;
      gear = { kind: 'nets', length, bearing };
      reach = 0;
      const be = Math.sin(bearing * RAD), bn = Math.cos(bearing * RAD);
      g.box = { ce: ce + be * length / 2, cn: cn + bn * length / 2, ux: be, uy: bn, hl: length / 2 + 60 + m, hw: 60 + m };
    }
    g.P = kind === 'nets' || kind === 'stow' ? 0 : 2 * g.Ls + 2 * Math.PI * g.R;
    g.phase = rng() * g.P;
    // The vessels: hull, name and AIS from the group's own draw, so every station has the same.
    const pairL = L;
    for (let j = 0; j < offs.length; j++) {
      const spec = makeShipSpec('trawler', rng, { L: kind === 'pair' ? pairL + between(rng, -1.5, 1.5) : L });
      spec.name = fleetName(rng);
      const still = kind === 'nets' || kind === 'stow';
      const status = still ? 'fishing' : 'trawling';
      const view = {
        id: 1e9 + g.key * 2 + j, spec, status, entryId: still ? 'fishing-other-gear-150m' : colregEntryId(spec, status),
        e: 0, n: 0, heading: g.h, speed: g.v, alive: true, fleet: true, holdsCourse: true, tierB: true,
        gear: { ...gear }, off: offs[j], group: g
      };
      const cls = transponderClass('trawler', spec.L, rng);
      view.ais = cls ? staticData(view, cls, rng, localMid) : null;
      if (view.ais) view.ais.mmsi = mmsiOf(cx, cy, k, j);
      // At anchor, half of them switch their AIS off to save fuel (the exercise's guide, after Huatai).
      if (kind === 'stow' && rng() < 0.5) view.ais = null;
      g.members.push(view);
    }
    if (g.members.length === 2) { g.members[0].pair = g.members[1].id; g.members[1].pair = g.members[0].id; }
    g.offs = offs; g.reach = reach; g.gear = gear;
    if (kind === 'stow') g.markers = drawMarkers(rng, g, cx, cy, k);
    return g;
  }

  /** A stow-net string's marker buoys, from its end to its far end: no hull, an AIS set on some. */
  function drawMarkers(rng, g, cx, cy, k) {
    const { length, bearing } = g.gear, be = Math.sin(bearing * RAD), bn = Math.cos(bearing * RAD);
    const count = guide.markers[0] + Math.floor(rng() * (guide.markers[1] - guide.markers[0] + 1));
    const out = [];
    for (let j = 0; j < count; j++) {
      const d = 40 + (length - 40) * (j / (count - 1));
      const name = markerName(rng, g.members[0].spec.name, j);
      const mark = {
        id: 3e9 + g.key * 16 + j, e: g.ce + be * d, n: g.cn + bn * d, heading: 0, speed: 0, alive: true, marker: true,
        spec: { type: 'buoy', name, L: 2, B: 1, D: 1.5, T: 0.5 },
        // On the radar, a float and a flag pole: a weak, low echo.
        rcs: 0.12, size: 2, height: 1.5, range: Infinity, ais: null
      };
      if (rng() < guide.markerAis) {
        mark.ais = {
          mmsi: markMmsiOf(cx, cy, k, j), cls: 'B', callsign: '', name: aisText(name), type: 'Other',
          dims: { a: 1, b: 1, c: 1, d: 0 }, length: 2, beam: 1, draught: null, hasHeading: false, hasRot: false
        };
      }
      out.push(mark);
    }
    return out;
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
    const kinds = stowCell(cx, cy) ? STOW_KINDS : KINDS;
    let craft = 0;
    for (let tries = 0; craft < want && tries < 120 && groups.length < 32; tries++) {
      const g = drawGroup(rng, cx, cy, groups.length, kinds);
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
  /** When the cells were last looked at, and where each of her ships was then. */
  let lastLook = { t: -Infinity, at: [] };
  // Her ships: one in a single-ship run, every seat's on a multiplayer host (kept, not made anew).
  const one = [null];
  const shipsOf = (own) => (Array.isArray(own) ? own : ((one[0] = own), one));
  /** The range (m) from (e, n) to the nearest of her ships. */
  const rangeTo = (owns, e, n) => {
    let d = Infinity;
    for (let i = 0; i < owns.length; i++) d = Math.min(d, Math.hypot(e - owns[i].e, n - owns[i].n));
    return d;
  };
  /** On a station: the agents' ids the host's traffic carries. */
  const inTraffic = new Set();
  /** Groups in the traffic: group → its ships. */
  const promoted = new Map();
  const visible = [];
  const shown = [];
  const all = [];
  /** Marker buoys of the strings round her, nearest first, and the ships with those on AIS. */
  const markers = [];
  const heard = [];
  const byRange = (a, b) => a.range - b.range;

  function gatherMarkers(own) {
    markers.length = 0;
    const r = guide.markerNm * NM;
    for (const g of shown) {
      if (!g.markers) continue;
      for (const k of g.markers) {
        k.range = Math.hypot(k.e - own.e, k.n - own.n);
        if (k.range <= r) markers.push(k);
      }
    }
    markers.sort(byRange);
    if (markers.length > guide.markersMax) markers.length = guide.markersMax;
    w.markerStamp++;
  }
  let checkClock = Infinity;

  function look(owns, t) {
    const r = Math.ceil((R + C) / C);
    const seen = new Set();
    near = [];
    for (const own of owns) {
      const ocx = Math.floor(own.e / C), ocy = Math.floor(own.n / C);
      for (let i = -r; i <= r; i++) {
        for (let j = -r; j <= r; j++) {
          const cx = ocx + i, cy = ocy + j;
          const de = Math.max(0, Math.abs((cx + 0.5) * C - own.e) - C / 2), dn = Math.max(0, Math.abs((cy + 0.5) * C - own.n) - C / 2);
          if (Math.hypot(de, dn) > R + C || seen.has(`${cx},${cy}`)) continue;
          seen.add(`${cx},${cy}`);
          near.push(...cell(cx, cy).groups);
        }
      }
    }
    // Cells left far behind every ship are drawn again if one comes back.
    for (const [id, c] of cells) {
      if (owns.every((o) => Math.abs(c.cx - Math.floor(o.e / C)) > r + 2 || Math.abs(c.cy - Math.floor(o.n / C)) > r + 2)) cells.delete(id);
    }
    lastLook = { t, at: owns.map((o) => [o.e, o.n]) };
  }

  /** Whether her ships have moved on (or are others) since the last look. */
  function stale(owns, t) {
    if (t - lastLook.t > guide.refreshS || owns.length !== lastLook.at.length) return true;
    for (let i = 0; i < owns.length; i++) {
      if (Math.hypot(owns[i].e - lastLook.at[i][0], owns[i].n - lastLook.at[i][1]) > guide.refreshM) return true;
    }
    return false;
  }

  /** Puts every member of the groups round her on its track at t, each group at its range from her nearest ship. */
  function place(owns, t) {
    for (const g of near) {
      let d = Infinity;
      for (const m of g.members) {
        trackAt(g, t, m.off, m);
        d = Math.min(d, rangeTo(owns, m.e, m.n));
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

  /** Whether a craft will pass close to any of her ships soon. */
  const risky = (owns, view) => {
    for (const own of owns) {
      const { cpa, tcpa } = closestApproach(own, view);
      if (cpa < guide.cpaNm * NM && tcpa > 0 && tcpa < guide.tcpaMin * 60) return true;
    }
    return false;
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

  const rangeOf = (owns, ships) => {
    let d = Infinity;
    for (const s of ships) d = Math.min(d, rangeTo(owns, s.e, s.n));
    return d;
  };

  /** On a station: which agents the host's traffic carries now. */
  function heldByHost(traffic) {
    inTraffic.clear();
    for (const s of traffic.ships) if (s.agent !== undefined && s.alive !== false) inTraffic.add(s.agent);
    return inTraffic.size;
  }

  /** Tier A: in and out of the traffic, nearest first, within the cap (24 for each ship, up to three ships' worth). */
  function check(owns, traffic, t) {
    const limit = guide.tierA * Math.min(3, owns.length);
    let count = 0;
    for (const [g, ships] of promoted) {
      if (ships.some((s) => s.alive === false || (traffic.byId && !traffic.byId(s.id)))) {
        for (const s of ships) if (s.alive !== false) traffic.remove(s.id);
        promoted.delete(g);
        continue;
      }
      const d = rangeOf(owns, ships);
      if (d > guide.demoteNm * NM && !ships.some((s) => risky(owns, s))) {
        for (const s of ships) traffic.remove(s.id);
        promoted.delete(g);
        continue;
      }
      count += ships.length;
    }
    for (const g of shown) {
      if (promoted.has(g)) continue;
      if (!(g.range < guide.promoteNm * NM || g.members.some((m) => risky(owns, m)))) continue;
      // Full: a nearer group takes the places of the furthest in the traffic that she is not closing,
      // a whole group at a time, when they are further by a margin (no swapping back and forth).
      if (count + g.members.length > limit) {
        const out = [];
        let room = limit - count;
        const far = [...promoted].map(([p, ships]) => [p, ships, rangeOf(owns, ships)])
          .filter(([, ships, d]) => d > g.range + guide.swapM && !ships.some((s) => risky(owns, s)))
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
    /** Whether Tier A is the host's (a multiplayer station's view). */
    remote,
    /** Every group drawn in the cells round her (for tests). */
    get groups() { return near; },
    /** A cell's groups, drawn from the seed (for tests). */
    cell,
    /**
     * After the traffic's step: every agent to its place at `t`, and Tier A in and out.
     * @param {number} t time on the fleet's clock (s): the same on every station
     * @param {object|object[]} own her ship; on a multiplayer host, every seat's
     * @param {{add: Function, remove: Function, byId?: Function}} traffic
     * @param {number} dt
     */
    step(t, own, traffic, dt) {
      const owns = shipsOf(own);
      if (!owns.length) return;
      if (stale(owns, t)) look(owns, t);
      place(owns, t);
      sync(t);
      checkClock += dt;
      if (checkClock >= 1) {
        checkClock = 0;
        pick();
        if (!remote) w.tierA = check(owns, traffic, t);
        gatherMarkers(owns[0]);
      }
      // A station leaves out what the host's traffic carries, as it is this frame: never drawn twice.
      if (remote) w.tierA = heldByHost(traffic);
      visible.length = 0;
      for (const g of shown) {
        if (promoted.has(g)) continue;
        for (const m of g.members) if (!remote || !inTraffic.has(m.id)) visible.push(m);
      }
    },
    /** Marker buoys of the stow-net strings within `markerNm` of her, nearest first (at most `markersMax`). */
    markers,
    /** Counts the times `markers` was gathered (once a second): what is made from it can be kept till then. */
    markerStamp: 0,
    /** The ships given (traffic and Tier B) and the markers that carry AIS, in one list (kept). */
    withMarkers(ships) {
      heard.length = 0;
      for (const s of ships) heard.push(s);
      for (const k of markers) if (k.ais) heard.push(k);
      return heard;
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
