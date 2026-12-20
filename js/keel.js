// Own ship's loading condition, hydrostatics, squat, heel and dynamic under-keel
// clearance (no DOM). The hull is described by form coefficients, not a lines
// plan: good enough to show how draught, trim, water density, speed, depth, heel
// and waves eat into the clearance, which is what the exercise is about.
//
// Sources for the formulas (cited where used):
//  - C. B. Barrass, Ship Squat and Interaction (Witherby, 2009): blockage,
//    width of influence, maximum squat and where it occurs, heel sinkage.
//  - PIANC Report 121 (2014), Harbour Approach Channels Design Guidelines:
//    the ICORELS bow squat formula used as a second estimate.
//  - Morrish's approximation for KB; a waterplane-coefficient fit for the
//    transverse moment of inertia; the steady turning heel of a ship.
// Every limit and assumed figure is labelled as this exercise's guide or
// assumption, not a value from IMO, PIANC or a classification society.

import { KN, footprint } from './colreg/sim-core.js';
import { GALE, STORM, pmHs } from './sea-waves.js';
import { WORKING_DRAUGHT } from './fleet.js';

export const G = 9.81;
export const RHO_SW = 1.025;   // t/m³, salt water
const RAD = Math.PI / 180;

/**
 * The exercise's guides for the keel: alarm below 2 m net UKC (after the wave
 * allowance), caution from a depth Froude number of 0.6 and warning from 0.7
 * (squat climbs steeply towards the critical speed), caution beyond 5° heel.
 */
export const KEEL_GUIDE = Object.freeze({ ukcM: 2, fnhCaution: 0.6, fnhWarning: 0.7, heelDeg: 5 });

/**
 * Hull form and loading assumptions per own-ship type (exercise assumptions):
 * block and waterplane coefficients, KG as a fraction of the moulded depth in
 * each condition, free-surface correction, and the height of deck cargo or
 * superstructure above the deck for the wind's lateral area.
 */
export const HULLS = Object.freeze({
  container: { cb: 0.65, cw: 0.78, kg: { ballast: 0.45, part: 0.56, loaded: 0.62 }, fsc: 0.15, above: 14 },
  ferry: { cb: 0.58, cw: 0.74, kg: { ballast: 0.70, part: 0.76, loaded: 0.80 }, fsc: 0.12, above: 16 },
  coaster: { cb: 0.75, cw: 0.85, kg: { ballast: 0.48, part: 0.57, loaded: 0.62 }, fsc: 0.08, above: 4 },
  tug: { cb: 0.55, cw: 0.78, kg: { ballast: 0.60, part: 0.61, loaded: 0.62 }, fsc: 0.05, above: 4 },
  tanker: { cb: 0.83, cw: 0.9, kg: { ballast: 0.4, part: 0.47, loaded: 0.52 }, fsc: 0.3, above: 4 },
  bulk: { cb: 0.85, cw: 0.91, kg: { ballast: 0.42, part: 0.5, loaded: 0.55 }, fsc: 0.12, above: 4 },
  // A Moss carrier's spheres stand high above her deck and carry their weight high.
  lng: { cb: 0.74, cw: 0.84, kg: { ballast: 0.52, part: 0.56, loaded: 0.6 }, fsc: 0.2, above: 14 },
  cruise: { cb: 0.68, cw: 0.8, kg: { ballast: 0.78, part: 0.79, loaded: 0.8 }, fsc: 0.1, above: 38 },
  trawler: { cb: 0.56, cw: 0.79, kg: { ballast: 0.62, part: 0.63, loaded: 0.64 }, fsc: 0.08, above: 4 },
  pilot: { cb: 0.45, cw: 0.74, kg: { ballast: 0.62, part: 0.62, loaded: 0.62 }, fsc: 0.02, above: 2.5 },
  motorboat: { cb: 0.42, cw: 0.72, kg: { ballast: 0.62, part: 0.62, loaded: 0.62 }, fsc: 0.02, above: 2.5 }
});

/**
 * Loading conditions: mean draught as a fraction of the design draught and the
 * trim by the stern as a fraction of the length (exercise assumptions; a tug, a
 * cruise ship and the small craft are always near their working draught).
 */
export const LOADINGS = Object.freeze({
  loaded: { label: 'Loaded (design draught)', draft: 1, trim: 0.001 },
  part: { label: 'Part loaded', draft: 0.8, trim: 0.004 },
  ballast: { label: 'Ballast', draft: 0.55, trim: 0.01 }
});

/**
 * Significant wave height for each sea state and the vertical motion allowance
 * as a fraction of it (exercise assumptions), scaled down for long ships, which
 * heave and pitch less in short seas.
 */
export const WAVES = Object.freeze({ calm: 0.3, moderate: 1.2, rough: 2.8, 'very-rough': pmHs(GALE), high: pmHs(STORM) });
const MOTION_FRACTION = 0.5;

/** Hydrostatics of a form-coefficient hull at a mean draught T (m) in water of density rho (t/m³). */
export function hydrostatics({ L, B, T, cb, cw, rho = RHO_SW }) {
  const vol = cb * L * B * T;
  const awp = cw * L * B;
  const disp = vol * rho;
  const tpc = (awp * rho) / 100;
  // Morrish: KB = T (5/6 − Cb / (3 Cw)).
  const kb = T * (5 / 6 - cb / (3 * cw));
  // Transverse second moment of the waterplane, I = k L B³ with k = (0.096 + 0.89 Cw²) / 12.
  const it = ((0.096 + 0.89 * cw * cw) / 12) * L * B ** 3;
  const bm = it / vol;
  return { vol, awp, disp, tpc, kb, bm, km: kb + bm, fwa: disp / (4 * tpc) / 1000 };
}

/**
 * The loading condition of own ship: drafts fore and aft in the area's water,
 * hydrostatics and transverse stability.
 * @param {{type:string, L:number, B:number, D:number, T:number}} spec design dimensions (T: design draught in salt water)
 * @param {string} loading key of LOADINGS
 * @param {number} rho water density in t/m³
 */
export function loadingCondition(spec, loading = 'loaded', rho = RHO_SW) {
  const hull = HULLS[spec.type] ?? HULLS.container;
  const cond = LOADINGS[loading] ?? LOADINGS.loaded;
  const draftFrac = WORKING_DRAUGHT.has(spec.type) ? Math.max(0.9, cond.draft) : cond.draft;
  const tSalt = spec.T * draftFrac;
  const hs = hydrostatics({ L: spec.L, B: spec.B, T: tSalt, cb: hull.cb, cw: hull.cw });
  // Lighter water, deeper draught: DWA = FWA (1.025 − ρ) / 0.025 for the same displacement.
  const dwa = hs.fwa * Math.max(0, RHO_SW - rho) / (RHO_SW - 1);
  const mean = tSalt + dwa;
  const trim = Math.round(spec.L * cond.trim * 100) / 100;
  const kg = hull.kg[loading] ?? hull.kg.loaded;
  const KG = spec.D * kg;
  const at = hydrostatics({ L: spec.L, B: spec.B, T: mean, cb: hull.cb, cw: hull.cw, rho });
  // The same ship in lighter water: her mass is unchanged, her immersed volume grows.
  const disp = hs.disp, vol = disp / rho;
  const gm = at.km - KG;
  return {
    loading: LOADINGS[loading] ? loading : 'loaded', label: cond.label, rho,
    cb: hull.cb, cw: hull.cw, L: spec.L, B: spec.B, D: spec.D,
    mean, fwd: mean - trim / 2, aft: mean + trim / 2, trim, dwa,
    disp, vol, tpc: at.tpc, fwa: hs.fwa,
    kb: at.kb, bm: at.bm, km: at.km, kg: KG, fsc: hull.fsc, gm, gmFluid: gm - hull.fsc,
    above: hull.above
  };
}

// Flooding after contact. ITTC 7.5-02-07-04.4 (2021), p. 8, eq. (5): Bernoulli flow
// through a small opening. Take Cd = 0.60, both spaces vented. Ingress only, m³/s.
export const floodRate = (area, head) => 0.6 * area * Math.sqrt(2 * G * Math.max(0, head));

/**
 * Added weight, not lost buoyancy: the sounding gives the water actually aboard at each
 * intermediate stage. Keep the intact waterplane, add the immersed slice and take moments
 * from the original loading every time. See Derrett & Barrass, Ship Stability for Masters
 * and Mates, 6th ed., chs 2 (centre of gravity), 12 (KB and BM), 14 (list),
 * 16 (trim) and 21 (free surface). The dimensions and tank limits are the drill's.
 * Exercise geometry: two empty rectangular starboard wing spaces, one abaft the other.
 * Small angles, LCF amidships; approximate longitudinal I by a rectangle of breadth Cw B.
 * This is not a residual stability calculation or a model of large angles or downflooding.
 */
export function createFlooding(c) {
  const base = { ...c }, { L, B, D, rho, cw } = base;
  const l = 0.12 * L, b = 0.2 * B, a = l * b, x = 0.25 * L, y = 0.35 * B;
  const floor = 0.1 * base.mean, top = D - floor, hole = 0.00006 * L * B;
  let transferS = 0;
  const f = {
    hole, forward: 0, next: 0, tonnes: 0, rate: 0, list: 0, shifted: 0,
    // A finite cross-transfer between matched low tanks, at the same height. Their
    // free surfaces are in the original allowance. Stop at upright or the tank limit.
    reserve: 0.01 * base.disp,
    load(forward, next) {
      f.forward = forward; f.next = next;
      const u = a * forward, v = a * next, added = u + v;
      const slack = Number(forward > 0 && forward < top) + Number(next > 0 && next < top);
      f.tonnes = rho * added;
      c.disp = base.disp + f.tonnes; c.vol = base.vol + added;
      const sink = added / (cw * L * B);
      c.mean = base.mean + sink;
      c.kb = (base.vol * base.kb + added * (base.mean + sink / 2)) / c.vol;
      c.bm = base.bm * base.vol / c.vol; c.km = c.kb + c.bm;
      c.kg = (base.kg * base.vol + u * (floor + forward / 2) + v * (floor + next / 2)) / c.vol;
      c.fsc = (base.fsc * base.vol + slack * l * b ** 3 / 12) / c.vol;
      c.gm = c.km - c.kg; c.gmFluid = c.gm - c.fsc;
      const gml = c.kb - c.kg + (cw * B * L ** 3 - slack * b * l ** 3) / (12 * c.vol);
      c.trim = base.trim - L * (u * x + v * (x - l)) / (c.vol * gml);
      c.fwd = c.mean - c.trim / 2; c.aft = c.mean + c.trim / 2;
      c.listRatio = (f.tonnes - 2 * f.shifted) * y / (c.disp * Math.max(0.05, c.gmFluid));
      f.list = Math.atan(c.listRatio) / RAD;
    },
    step(dt, closed, patched, transfer) {
      // Outside water at the breach, against the hole centre until it is submerged inside.
      const sea = c.mean - x * c.trim / L + y * (c.listRatio ?? 0);
      const head = sea - Math.max(2 * floor, floor + f.forward);
      const rise = patched ? 0 : Math.min(top - f.forward, floodRate(hole, head) * dt / (closed ? a : 2 * a));
      f.rate = dt > 0 ? rise * (closed ? a : 2 * a) / dt : floodRate(hole, head);
      // The open door equalises soundings. Closing it traps the water already through.
      if (transfer) {
        transferS += dt;
        f.shifted = Math.min(f.tonnes / 2, f.reserve * Math.min(1, transferS / 120));
      }
      if (rise || transfer) f.load(f.forward + rise, f.next + (closed ? 0 : rise));
    }
  };
  f.step(0, false, false, false);
  return f;
}

/**
 * Natural roll period (s) of condition `c`, after the IS Code 2008 (Part A, 2.3.4):
 * T = 2 C B / √GM, C = 0.373 + 0.023 (B/d) − 0.043 (L/100), with the free-surface-corrected GM.
 */
export function rollPeriod(c) {
  const C = 0.373 + 0.023 * (c.B / c.mean) - 0.043 * (c.L / 100);
  return (2 * C * c.B) / Math.sqrt(Math.max(0.05, c.gmFluid));
}

/** PIANC WG 20 (1992) depth classes (#158). Use the depth over her mean static draught. */
export const depthClass = (ratio) => ratio > 3 ? 'deep' : ratio >= 1.5 ? 'medium deep' : ratio >= 1.2 ? 'shallow' : 'very shallow';

/** Depth Froude number: speed V (m/s) against the speed of a shallow-water wave in depth h. */
export const depthFroude = (v, h) => (h > 0 ? Math.abs(v) / Math.sqrt(G * h) : Infinity);

/**
 * Squat after Barrass (2009): blockage S = A_ship / A_channel with the width of
 * influence F_B = (7.7 + 20 (1 − Cb)²) B standing in for the channel width in
 * open or wide water (or the channel width when narrower), and
 * δmax = Cb S^0.81 V^2.08 / 20 (m, V in knots). Maximum squat at the bow for
 * Cb > 0.7, at the stern below 0.7, and even near 0.7; the other end sinks
 * about half as much (exercise assumption).
 * Also the ICORELS bow squat (PIANC 2014): 2.4 ∇/L² · Fnh² / √(1 − Fnh²).
 * @param {{cb:number, L:number, B:number, vol:number}} c condition
 * @param {number} T draught (m), h depth (m), v speed through the water (m/s)
 * @param {number} [width] channel width (m), when the fairway is narrower than the width of influence
 */
export function squat(c, T, h, v, width = Infinity) {
  const kn = Math.abs(v) / KN;
  const fnh = depthFroude(v, h);
  if (!(h > T) || kn < 0.05) return { max: 0, bow: 0, stern: 0, mid: 0, blockage: 0, fnh, icorels: 0, widthOfInfluence: 0 };
  const fb = (7.7 + 20 * (1 - c.cb) ** 2) * c.B;
  const w = Math.min(width, fb);
  const blockage = Math.min(0.5, (0.98 * c.B * T) / (w * h));
  const max = (c.cb * blockage ** 0.81 * kn ** 2.08) / 20;
  const toBow = c.cb > 0.725 ? 1 : c.cb < 0.675 ? 0 : (c.cb - 0.675) / 0.05;
  const other = 0.5 + 0.5 * (1 - Math.abs(2 * toBow - 1));   // even sinkage at Cb 0.7
  const bow = max * (toBow + (1 - toBow) * other);
  const stern = max * ((1 - toBow) + toBow * other);
  const icorels = fnh < 0.98 ? 2.4 * (c.vol / (c.L * c.L)) * (fnh * fnh) / Math.sqrt(1 - fnh * fnh) : Infinity;
  return { max, bow, stern, mid: (bow + stern) / 2, blockage, fnh, icorels, widthOfInfluence: fb };
}

/**
 * Steady heel: from the turn, tan φ = V r (KG − T/2) / (g GM) (outward), and
 * from the beam wind on the lateral area above water, tan φ = P A z / (Δ g GM)
 * with P = ½ ρ_air V² C (C = 1.2, an exercise assumption). Positive heel is to
 * starboard.
 * @param {object} c loading condition; own ship's speed (m/s), rot (°/s) and heading; wind (from, knots)
 */
export function heel(c, { speed, rot, heading }, windFrom = 0, windKn = 0) {
  const gm = Math.max(0.05, c.gmFluid);
  const T = c.mean;
  // Turning to starboard (rot > 0) heels her to port.
  // Each as a heeling moment over the righting moment per radian (Δ g GM); rot in °/s.
  const turnRatio = -(speed * ((rot ?? 0) * RAD) * (c.kg - T / 2)) / (G * gm);
  const vw = windKn * KN;
  const beam = Math.sin((windFrom - heading) * RAD);   // wind on the starboard side heels her to port
  const height = c.D - T + c.above;
  const area = c.L * height * 0.9;
  const lever = height / 2 + T / 2;
  const p = 0.5 * 1.225 * vw * vw * 1.2;   // N/m²
  // Heeling moment (N m) over the righting moment per radian, Δ g GM (Δ in kg).
  const windRatio = -(p * area * beam * lever) / (c.disp * 1000 * G * gm);
  // The steady moments, including the list after damage, add before one arctangent.
  return { turn: Math.atan(turnRatio) / RAD, wind: Math.atan(windRatio) / RAD, total: Math.atan(turnRatio + windRatio + (c.listRatio ?? 0)) / RAD };
}

/** Extra draught at the low bilge for a heel φ (Barrass: ½ B sin φ). */
export const heelSinkage = (B, deg) => 0.5 * B * Math.sin(Math.abs(deg) * RAD);

/** Vertical motion allowance for a sea state (exercise assumption). */
export function waveAllowance(sea, L) {
  const hs = WAVES[sea] ?? 0;
  return MOTION_FRACTION * hs * Math.min(1, Math.sqrt(120 / Math.max(20, L)));
}

/**
 * Dynamic under-keel clearance of own ship now: at the bow (forward draught
 * plus bow squat), the stern (aft draught plus stern squat) and the low bilge
 * amidships (mean draught, mean squat and heel sinkage), each over the depth
 * below that point. `clearance` is the physical gap (zero means aground);
 * `net` takes the wave allowance off it and is what the UKC alarm watches.
 * With `covers`, only the points the chart covers count: `known` is false when any
 * point is off the chart, and `ukc`, `net` and `at` are null when none is on it.
 * @param {object} ship own ship (e, n, heading, speed, rot, spec)
 * @param {object} c loading condition
 * @param {(e:number, n:number) => number} depthAt seabed height (negative under water)
 * @param {{windFrom?:number, windKn?:number, sea?:string, covers?:(e:number, n:number) => boolean}} env
 */
export function keelClearance(ship, c, depthAt, env = {}) {
  const { bow, stern } = footprint(ship);
  const h = ship.heading * RAD;
  const half = c.B * 0.45;
  const sx = Math.cos(h) * half, sy = -Math.sin(h) * half;
  const dBow = -depthAt(bow[0], bow[1]);
  const dStern = -depthAt(stern[0], stern[1]);
  const dMid = -depthAt(ship.e, ship.n);
  const heelNow = heel(c, ship, env.windFrom ?? 0, env.windKn ?? 0);
  // Both bilges, each over the seabed under it: the side she heels to sinks by
  // ½ B sin φ and the other side rises by as much, but on a bank the high side
  // can still have the least water under it.
  const dPort = -depthAt(ship.e - sx, ship.n - sy);
  const dStbd = -depthAt(ship.e + sx, ship.n + sy);
  const covers = env.covers;
  const cBow = covers ? covers(bow[0], bow[1]) : true, cStern = covers ? covers(stern[0], stern[1]) : true;
  const cMid = covers ? covers(ship.e, ship.n) : true;
  const cPort = covers ? covers(ship.e - sx, ship.n - sy) : true, cStbd = covers ? covers(ship.e + sx, ship.n + sy) : true;
  // Squat is worked out over the mean depth along her length (the depth the model uses), over
  // the points the chart covers: a depth off the chart is unknown and decides nothing.
  // With no centreline point charted, the charted bilges stand in for the depth amidships.
  const nLen = (cBow ? 1 : 0) + (cStern ? 1 : 0) + (cMid ? 1 : 0);
  const sumLen = (cBow ? dBow : 0) + (cStern ? dStern : 0) + (cMid ? dMid : 0);
  const nB = (cPort ? 1 : 0) + (cStbd ? 1 : 0), sumB = (cPort ? dPort : 0) + (cStbd ? dStbd : 0);
  const modelDepth = Math.max(0.1, nLen ? sumLen / nLen : nB ? sumB / nB : (dBow + dStern + dMid) / 3);
  const sq = squat(c, c.mean, modelDepth, ship.speed);
  const sink = heelSinkage(c.B, heelNow.total);
  const side = Math.sign(heelNow.total);   // +1 heeled to starboard
  const points = [
    { at: 'bow', depth: dBow, draft: c.fwd, squat: sq.bow, heel: 0, charted: cBow },
    { at: 'stern', depth: dStern, draft: c.aft, squat: sq.stern, heel: 0, charted: cStern },
    { at: 'keel amidships', depth: dMid, draft: c.mean, squat: sq.mid, heel: 0, charted: cMid },
    { at: 'port bilge', depth: dPort, draft: c.mean, squat: sq.mid, heel: -side * sink, charted: cPort },
    { at: 'starboard bilge', depth: dStbd, draft: c.mean, squat: sq.mid, heel: side * sink, charted: cStbd }
  ];
  // The least clearance over the points the chart covers; off its coverage the depth is unknown.
  let worst = null;
  for (const p of points) {
    p.clearance = p.depth - p.draft - p.squat - p.heel;
    if (p.charted && (!worst || p.clearance < worst.clearance)) worst = p;
  }
  const allowance = waveAllowance(env.sea, c.L);
  return {
    depth: Math.min(dBow, dStern, dMid, dPort, dStbd), modelDepth, squat: sq.max,
    ukc: worst ? worst.clearance : null, net: worst ? worst.clearance - allowance : null, at: worst?.at ?? null,
    known: cBow && cStern && cMid && cPort && cStbd, points, allowance, heel: heelNow, heelSink: sink, fnh: sq.fnh, blockage: sq.blockage,
    squatBow: sq.bow, squatStern: sq.stern, icorels: sq.icorels
  };
}

/** Squat against speed for the keel panel's curve: [{kn, bow, stern, icorels}] at the given depth. */
export function squatCurve(c, h, maxKn, step = 1) {
  const out = [];
  for (let kn = 0; kn <= maxKn + 1e-9; kn += step) {
    const s = squat(c, c.mean, h, kn * KN);
    out.push({ kn, bow: s.bow, stern: s.stern, icorels: s.icorels, fnh: s.fnh });
  }
  return out;
}
