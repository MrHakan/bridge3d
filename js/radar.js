/* ==========================================================================
   Bridge 3D — Radar PPI
   --------------------------------------------------------------------------
   A raster-scan X-band radar. The antenna turns at 24 rpm; each time it
   sweeps a bearing cell the echo along that ray is recomputed from the
   area's height grid (land above the radar horizon and not shadowed by
   nearer land), bridges, the traffic hulls and buoys, sea clutter that
   falls off with range and is reduced by the anti-clutter-sea control, and
   receiver noise set by the gain. The picture stays until the next sweep.

   This is a training model of radar behaviour, not a propagation model.
   ========================================================================== */

import { drawTargetSymbol } from './target-symbols.js';
import { FLOTSAM_KINDS, inEllipse } from './flotsam.js';

const RAD = Math.PI / 180;
const NM = 1852;
const EARTH_K = 1.33 * 6371000;     // effective earth radius for standard refraction

export const RADAR_RANGES = Object.freeze([
  { nm: 0.25, rings: 0.05 }, { nm: 0.5, rings: 0.1 }, { nm: 0.75, rings: 0.25 }, { nm: 1.5, rings: 0.25 },
  { nm: 3, rings: 0.5 }, { nm: 6, rings: 1 }, { nm: 12, rings: 2 }, { nm: 24, rings: 4 }
]);
export const PRESENTATIONS = Object.freeze(['H UP', 'N UP', 'C UP']);

// Azimuth samples per turn and range cells per ray: about what a modern X-band display resolves, so the
// picture does not show steps at the rim of a full-screen PPI.
export const BINS = 2048;
export const CELLS = 512;
/**
 * Off-centred, own ship stands at most this share of the PPI's radius from its centre (IMO MSC.192(79):
 * at least 50 %, not more than 75 %); let go within `OFF_SNAP` of the centre she goes back to it.
 */
export const OFF_MAX = 2 / 3;
const OFF_SNAP = 0.05;
/** Range cells of the longest ray an off-centred picture needs, at the range scale's own cell size. */
const LONG_CELLS = Math.ceil(CELLS * (1 + OFF_MAX)) + 2;
const RPM = 24;
const BEAM_DEG = 1.2;
/**
 * A radar SART's reply on the display: `dots` dots `gapM` apart (0.64 NM), the first `firstM` beyond it;
 * seen out to its radio horizon from `heightM` above the water (the exercise holds it to `maxM`); arcs
 * within `arcM` (widening up to `arcRad` either side), rings within `ringM`; each dot `dotM` long.
 */
export const SART_GUIDE = Object.freeze({ dots: 12, gapM: 0.64 * 1852, firstM: 100, heightM: 1, maxM: 8 * 1852, arcM: 1852, ringM: 350, arcRad: 0.6, dotM: 250 });
/**
 * Bearing sectors a turn is cut into for the echoes: each ray looks only at the targets and buoys
 * that can reach its own sector, so a fishing fleet of hundreds costs a sweep little more than a
 * strait's traffic.
 */
export const SECTORS = 64;
/**
 * Echo trails: how long a trail lasts (min, the choices), and how strong an echo must be to leave
 * one (of 32 levels). True trails are kept on the ground, relative ones on own ship, both north up.
 */
export const TRAIL_GUIDE = Object.freeze({ minutes: Object.freeze([0, 1, 3, 6]), hitLevel: 8, levels: 16 });
/** The trails' grid, at most this many cells a side (a high pixel ratio's PPI shares cells). */
const TRAIL_CELLS = 1024;
const TRAIL_OFFSET = 2 ** 24;
const SHADOW = new Float32Array(LONG_CELLS);   // per ray: highest land elevation angle before each cell
/**
 * Rain clutter, the exercise's training model (not a propagation model): in heavy rain a cell next to the
 * ship shows a speckle with chance up to `clutter`, falling off over `reachM`; the rain control (FTC) at
 * full takes `ftcCut` of it and `ftcTargetCut` of a target's echo; echoes fade over `fadeM`/intensity, and
 * the ARPA's chance of a plot for a ship's echo falls off with range up to `plotM` (12 NM).
 */
export const RAIN_GUIDE = Object.freeze({ clutter: 0.4, reachM: 2200, ftcCut: 0.85, ftcTargetCut: 0.2, fadeM: 40000, plotM: 22224, squall: 0.55 });
const NONE = Object.freeze([]), SQUALL = FLOTSAM_KINDS.squall;
const rainFade = (r, rain) => (rain > 0 ? Math.exp(-r * rain / RAIN_GUIDE.fadeM) : 1);
/**
 * Pulse length (µs) the exercise's radar uses on each range scale, as [scale up to (NM), µs]: short pulse
 * on the close ranges, medium, then long (a typical X-band set; the exercise's guide, not a type-approval
 * figure). Every echo is drawn c·τ/2 = 150 m per µs longer in range than the target.
 */
export const PULSE_GUIDE = Object.freeze([[0.75, 0.08], [1.5, 0.15], [3, 0.3], [6, 0.5], [12, 0.8], [Infinity, 1]]);
/** Range smear (m) of an echo on the scale `rangeM` (half the pulse length in space). */
export function pulseLengthM(rangeM) {
  const nm = rangeM / NM;
  for (let i = 0; i < PULSE_GUIDE.length; i++) if (nm <= PULSE_GUIDE[i][0] + 1e-9) return 150 * PULSE_GUIDE[i][1];
  return 150;
}
// Smooth value noise fixed to the place, 0…1 (integer hash, no allocations).
const hash2 = (i, j) => {
  let h = (Math.imul(i, 374761393) + Math.imul(j, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};
function vnoise(x, y) {
  const i = Math.floor(x), j = Math.floor(y);
  let fx = x - i, fy = y - j;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy);
  const a = hash2(i, j), b = hash2(i + 1, j), c = hash2(i, j + 1), d = hash2(i + 1, j + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
/** How far under the line of sight over nearer land the ground still paints, m (this exercise's guide). */
const GRAZE_M = 1;
// Grain of the land (buildings, trees, rock) in two sizes of patch, so the land paints as the speckled
// picture a radar gives and not as a flat fill; it stays put as the ship moves.
const landGrain = (e, n) => 0.6 * vnoise(e / 28, n / 28) + 0.4 * vnoise(e / 110 + 917.5, n / 110 - 331.5);
// The height grid's cells are 50–75 m, so its coast lines run in steps; the radar samples the ground a
// little off each point (up to ±WARP_M, smoothly), which turns the steps into a ragged natural shore.
const WARP_M = 24;
// A ship's hull outline (bow, shoulders, stern corners) in line-of-sight axes, refilled per target.
const HULL_RAD = new Float64Array(5), HULL_LAT = new Float64Array(5);
const HULL_X = Float64Array.of(1, 0, -1, -1, 0), HULL_Y = Float64Array.of(0, 1, 1, -1, -1);

/**
 * Paint a ship's echo on a ray: the part of her hull inside the horizontal beam, at the aspect she shows the
 * radar, from its nearest point out to its farthest plus the pulse length. A ship end-on paints narrow and
 * long in range, beam-on wide and short; the near edge is the brightest and the tail fades.
 * `d` is the ray's bearing minus the target's (rad), `w` the beam's half width at her range (m).
 */
function paintHull(out, t, r, brgT, d, w, cell, pulseM, strength, rng, cells) {
  const L = t.size, B = t.beam ?? L * 0.16;
  const a = (t.heading - brgT) * RAD;   // her heading against the line of sight
  const ca = Math.cos(a), sa = Math.sin(a);
  const shoulder = L / 2 - Math.min(B, L * 0.18);
  let latMin = Infinity, latMax = -Infinity;
  for (let i = 0; i < 5; i++) {
    // Forward along her heading, then to starboard; range grows away from the radar, lat with bearing.
    const x = HULL_X[i] === 1 ? L / 2 : HULL_X[i] === 0 ? shoulder : -L / 2, y = HULL_Y[i] * B / 2;
    HULL_RAD[i] = x * ca - y * sa;
    HULL_LAT[i] = x * sa + y * ca;
    if (HULL_LAT[i] < latMin) latMin = HULL_LAT[i];
    if (HULL_LAT[i] > latMax) latMax = HULL_LAT[i];
  }
  const xr = r * Math.sin(d), lo = xr - w, hi = xr + w;
  if (latMax < lo || latMin > hi) return;
  // Nearest and farthest hull point inside the beam: clip each outline edge to the beam's lateral slab.
  let near = Infinity, far = -Infinity;
  for (let i = 0; i < 5; i++) {
    const j = (i + 1) % 5;
    const l0 = HULL_LAT[i], l1 = HULL_LAT[j], r0 = HULL_RAD[i], r1 = HULL_RAD[j];
    let t0 = 0, t1 = 1;
    if (Math.abs(l1 - l0) < 1e-9) { if (l0 < lo || l0 > hi) continue; } else {
      const ta = (lo - l0) / (l1 - l0), tb = (hi - l0) / (l1 - l0);
      t0 = Math.max(0, Math.min(ta, tb)); t1 = Math.min(1, Math.max(ta, tb));
      if (t0 > t1) continue;
    }
    const ra = r0 + (r1 - r0) * t0, rb = r0 + (r1 - r0) * t1;
    if (ra < near) near = ra; if (rb < near) near = rb;
    if (ra > far) far = ra; if (rb > far) far = rb;
  }
  if (near > far) return;
  // The beam's edges see her weaker than its centre.
  const off = Math.max(0, latMin - xr, xr - latMax) / w;
  const s = strength * (1 - 0.55 * off * off);
  const c0 = Math.max(0, Math.floor((r + near) / cell));
  const c1 = Math.min(cells - 1, Math.max(c0, Math.floor((r + far + pulseM) / cell)));
  // The near edge paints solid; behind it the hull's own structure breaks the echo up, a little
  // differently every scan.
  for (let c = c0; c <= c1; c++) {
    const v = s * (1 - 0.4 * (c - c0) / (c1 - c0 + 1)) * (c - c0 < 2 ? 1 : 0.6 + 0.4 * rng());
    if (v > out[c]) out[c] = v;
  }
}

/** Radar horizon (m) for an antenna `ha` m and target `ht` m above the sea. */
export const radarHorizon = (ha, ht = 0) => Math.sqrt(2 * EARTH_K) * (Math.sqrt(Math.max(0, ha)) + Math.sqrt(Math.max(0, ht)));

function segmentHit(ox, oy, dx, dy, ax, ay, bx, by) {
  // Ray o + t·d (t ≥ 0) against segment a–b; returns t or −1.
  const ex = bx - ax, ey = by - ay;
  const den = dx * ey - dy * ex;
  if (Math.abs(den) < 1e-9) return -1;
  const t = ((ax - ox) * ey - (ay - oy) * ex) / den;
  const u = ((ax - ox) * dy - (ay - oy) * dx) / den;
  return t >= 0 && u >= 0 && u <= 1 ? t : -1;
}

/**
 * Ray profile: echo strength 0…1 per range cell along true bearing `brg`.
 * Pure function of its inputs so tests can call it in node.
 */
export function echoRay(out, brg, rangeM, env) {
  const { own, heightAt, antenna, targets, bridges, buoys, sea, gain, stc, rng } = env;
  // Rain (0…1) fills the air with clutter that the rain control (FTC, 0…1) suppresses, and weakens
  // the echoes behind it (X-band); the strengths are the exercise's training model.
  const rain = env.rain ?? 0, ftc = env.ftc ?? 0, squalls = env.squalls ?? NONE;
  const se = Math.sin(brg * RAD), cn = Math.cos(brg * RAD);
  // An off-centred picture reaches past the range scale on her far side, and less far on the near one:
  // `env.cells` cells of the scale's own size (CELLS when she is at the centre).
  const cells = env.cells ?? CELLS;
  const cell = rangeM / CELLS, reachM = cells === CELLS ? rangeM : cell * cells;
  // Elevation angles (rad, small-angle) seen from the antenna over the curved
  // earth. The sea itself blocks up to its horizon; land blocks what lies behind it.
  const seaHorizon = Math.sqrt(2 * EARTH_K * Math.max(0.1, antenna));
  const seaElev = (r) => { const x = Math.min(r, seaHorizon); return (-antenna - (x * x) / (2 * EARTH_K)) / x; };
  let maxLand = -Infinity;
  const noiseLevel = Math.max(0, gain - 0.55) * 0.9;
  let prevG = -1, runStart = -9, litBefore = false;
  for (let c = 0; c < cells; c++) {
    const r = (c + 0.5) * cell;
    const e = own.e + se * r, n = own.n + cn * r;
    const g = heightAt(e + WARP_M * (2 * vnoise(e / 90 + 41.5, n / 90) - 1), n + WARP_M * (2 * vnoise(e / 90, n / 90 - 77.5) - 1));
    const drop = (r * r) / (2 * EARTH_K);
    // Highest elevation angle between the antenna and this cell: anything lower is hidden.
    const block = Math.max(maxLand, seaElev(r));
    SHADOW[c] = maxLand;
    let v = 0, lit = false;
    if (g > 0.5) {
      const top = g + 6;   // buildings and trees above the bare ground
      const elev = (top - antenna - drop) / r;
      // Ground just under the line of sight still answers (what stands on it, and the beam bends a little):
      // without this, bumps of a few centimetres cut black holes in a flat desert.
      if (elev > seaElev(r) && elev > maxLand - GRAZE_M / r) {
        // Lit land: ground rising away from the radar faces it and returns most, the first cells of a lit
        // run (the shore line, a cliff, the face of a hill) the most of all; level ground returns less, in
        // a grain fixed to the place, and every scan varies a little.
        lit = true;
        if (!litBefore) runStart = c;
        const rise = Math.min(1, Math.max(0, (elev - block) * r / 25));
        const slope = Math.min(1, Math.max(0, ((g - prevG) / cell) * 4));
        // Inland returns are about 30% weaker than the face and break up more from scan to scan.
        const base = 0.26 + 0.2 * rise + 0.3 * slope + 0.36 * landGrain(e, n);
        v = c - runStart < 2
          ? Math.min(1, base + 0.3) * (0.86 + 0.14 * rng())
          : Math.min(1, 0.7 * base) * (0.72 + 0.28 * rng());
      }
      if (elev > maxLand) maxLand = elev;
    } else if ((-antenna - drop) / r < maxLand) {
      v = 0;   // sea in the shadow of land
    } else {
      // Sea clutter: a short-range fan whose reach grows with the sea state.
      const reach = 600 + 1300 * sea;
      const clutter = sea * 0.85 * Math.exp(-r / reach) * (0.35 + 0.65 * rng());
      const suppressed = clutter * (1 - stc * Math.exp(-r / (reach * 1.6)));
      v = suppressed > 0.18 ? suppressed : 0;
      if (g > -0.5) v = Math.max(v, 0.25);  // drying banks and breakwaters
    }
    if (rain > 0) {
      v *= rainFade(r, rain);
      // A speckle, densest next to the ship, in patches the shape of showers.
      const patch = 0.5 + 0.5 * Math.sin(e / 700 + 1.3) * Math.sin(n / 600 - 0.7);
      const p = rain * RAIN_GUIDE.clutter * Math.exp(-r / RAIN_GUIDE.reachM) * (0.15 + 0.85 * patch * patch) * (1 - RAIN_GUIDE.ftcCut * ftc);
      if (rng() < p) v = Math.max(v, 0.25 + 0.3 * rng());
    }
    // A squall (js/flotsam.js): heavy rain all through it, a mottled echo the rain control thins.
    for (let q = 0; q < squalls.length; q++) {
      if (!inEllipse(squalls[q], SQUALL, e, n)) continue;
      const patch = 0.55 + 0.45 * Math.sin(e / 260 + q) * Math.sin(n / 230 - q);
      if (rng() < RAIN_GUIDE.squall * patch * (1 - RAIN_GUIDE.ftcCut * ftc)) v = Math.max(v, 0.3 + 0.4 * rng());
    }
    if (noiseLevel > 0 && rng() < noiseLevel * 0.06) v = Math.max(v, 0.2 + 0.4 * rng());
    out[c] = v;
    prevG = g;
    litBefore = lit;
  }
  // Bridges: decks and towers give a strong line where the ray crosses them, if not hidden.
  // Visible if above nearer land (cells before its own) and the sea horizon at its exact range.
  const visibleTop = (top, r, c) => (top - antenna - (r * r) / (2 * EARTH_K)) / r > Math.max(SHADOW[c], seaElev(r));
  for (const b of bridges) {
    const top = b.top ?? 30;
    for (let i = 2; i < b.length; i += 2) {
      const t = segmentHit(own.e, own.n, se, cn, b[i - 2], b[i - 1], b[i], b[i + 1]);
      if (t > 0 && t < reachM) {
        const c = Math.floor(t / cell);
        if (!visibleTop(top, t, c)) continue;
        out[c] = Math.max(out[c], 0.95 * rainFade(t, rain));
        if (c + 1 < cells) out[c + 1] = Math.max(out[c + 1], 0.7 * rainFade(t, rain));
      }
    }
  }
  // Targets: ships with a heading paint their hull at the aspect they show (paintHull); buoys and other
  // point targets are smeared over the horizontal beam width and the pulse length.
  const beam = (BEAM_DEG / 2) * RAD;
  const horizonOwn = Math.sqrt(2 * EARTH_K) * Math.sqrt(antenna);
  const pulseM = env.pulseM ?? pulseLengthM(rangeM);
  // With the sweep's sectors (sectorise), only those that can reach this bearing: the same echoes,
  // in the same order, so the same draws of the noise.
  const nt = targets.length, nb = buoys.length;
  const list = env.sectors ? env.sectors[sectorOf(brg * RAD)] : null;
  for (let i = 0, end = list ? list.length : nt + nb; i < end; i++) {
    const k = list ? list[i] : i;
    const t = k < nt ? targets[k] : buoys[k - nt];
    const de = t.e - own.e, dn = t.n - own.n;
    const r = Math.hypot(de, dn);
    if (r < 20 || r > reachM) continue;
    if (r > horizonOwn + Math.sqrt(2 * EARTH_K) * Math.sqrt(t.height)) continue;
    const brgT = Math.atan2(de, dn);
    let d = brg * RAD - brgT;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    const hull = Number.isFinite(t.heading);
    const halfAngle = Math.atan2((hull ? t.size + (t.beam ?? 0) : t.size) / 2, r) + beam;
    if (Math.abs(d) > halfAngle) continue;
    // Below the horizon or in the shadow of land in front?
    const c0 = Math.min(cells - 1, Math.floor(r / cell));
    if (!visibleTop(t.height, r, c0)) continue;
    // FTC also takes a little off the echoes it is meant to keep; every scan the echo varies a little.
    const fade = rainFade(r, rain) * (1 - RAIN_GUIDE.ftcTargetCut * ftc);
    if (hull) {
      const strength = Math.min(1, t.rcs) * fade * (0.8 + 0.2 * rng());
      if (strength * (0.4 + gain) < 0.12) continue;
      paintHull(out, t, r, brgT / RAD, d, r * Math.tan(beam), cell, pulseM, strength, rng, cells);
      continue;
    }
    const strength = Math.min(1, t.rcs * (1 - 0.4 * (Math.abs(d) / halfAngle))) * fade;
    if (strength * (0.4 + gain) < 0.12) continue;
    const span = Math.max(1, Math.ceil((t.size * 0.5 + pulseM) / cell));
    for (let c = c0; c < Math.min(cells, c0 + span); c++) out[c] = Math.max(out[c], strength);
  }
  // A radar SART (search and rescue transponder) answers the X-band pulse: a line of 12 dots outward from
  // it on its bearing; within about a mile its replies come in the side lobes too, as arcs, and close to
  // it as rings (IMO A.802(19), IEC 61097-1). Above the gain's floor, as the set's own echoes are not.
  const sarts = env.sarts;
  if (sarts?.length) {
    const reach = Math.min(SART_GUIDE.maxM, horizonOwn + Math.sqrt(2 * EARTH_K) * Math.sqrt(SART_GUIDE.heightM));
    const dot = Math.max(1, Math.ceil(SART_GUIDE.dotM / cell));
    for (const t of sarts) {
      const de = t.e - own.e, dn = t.n - own.n, r = Math.hypot(de, dn);
      if (r > reach || r > reachM) continue;
      const c0 = Math.min(cells - 1, Math.floor(r / cell));
      if (!visibleTop(SART_GUIDE.heightM, Math.max(r, 1), c0)) continue;
      let d = brg * RAD - Math.atan2(de, dn);
      d = Math.atan2(Math.sin(d), Math.cos(d));
      const spread = r < SART_GUIDE.ringM ? Math.PI
        : r < SART_GUIDE.arcM ? beam + SART_GUIDE.arcRad * (SART_GUIDE.arcM - r) / (SART_GUIDE.arcM - SART_GUIDE.ringM) : beam;
      if (Math.abs(d) > spread) continue;
      for (let k = 0; k < SART_GUIDE.dots; k++) {
        const c = Math.floor((r + SART_GUIDE.firstM + k * SART_GUIDE.gapM) / cell);
        if (c >= cells) break;
        for (let j = c; j < Math.min(cells, c + dot); j++) out[j] = Math.max(out[j], 0.95);
      }
    }
  }
  // Gain scales everything; below the threshold an echo is not painted.
  for (let c = 0; c < cells; c++) {
    const v = out[c] * (0.35 + gain);
    out[c] = v < 0.16 ? 0 : Math.min(1, v);
  }
  return out;
}

/** The sector a true bearing (rad) falls in. */
function sectorOf(b) {
  const f = (b / (2 * Math.PI)) % 1;
  return Math.floor((f < 0 ? f + 1 : f) * SECTORS) % SECTORS;
}

/**
 * The targets and buoys (indices, targets first) whose echo can reach a ray in each sector: those
 * within the range scale whose angular half-width, with half the beam, touches it. Fills `out`
 * (SECTORS arrays, reused) in index order, so a ray meets its echoes in the order it would anyway.
 */
export function sectorise(out, own, targets, buoys, rangeM) {
  for (let s = 0; s < SECTORS; s++) out[s].length = 0;
  const beam = (BEAM_DEG / 2) * RAD, step = (2 * Math.PI) / SECTORS;
  for (let k = 0, nt = targets.length, nb = buoys.length; k < nt + nb; k++) {
    const t = k < nt ? targets[k] : buoys[k - nt];
    const de = t.e - own.e, dn = t.n - own.n;
    const r = Math.hypot(de, dn);
    if (r < 20 || r > rangeM) continue;
    const hull = Number.isFinite(t.heading);
    const half = Math.atan2((hull ? t.size + (t.beam ?? 0) : t.size) / 2, r) + beam + 1e-6;
    if (half * 2 >= 2 * Math.PI - step) { for (let s = 0; s < SECTORS; s++) out[s].push(k); continue; }
    const b = Math.atan2(de, dn);
    const s0 = Math.floor((b - half) / step), s1 = Math.floor((b + half) / step);
    for (let s = s0; s <= s1; s++) out[((s % SECTORS) + SECTORS) % SECTORS].push(k);
  }
  return out;
}

/**
 * Radar cross-section proxy 0…1, length and beam (m) and echo height for a ship spec; with her `heading`
 * (deg) the radar paints her hull at the aspect she shows it.
 */
export function shipEcho(spec, heading) {
  return {
    rcs: Math.min(1, 0.25 + spec.L / 200), size: spec.L, beam: spec.B ?? spec.L * 0.16,
    height: Math.max(4, spec.D - spec.T + Math.min(30, spec.L * 0.09)),
    ...(Number.isFinite(heading) ? { heading } : {})
  };
}

/** The parallel index lines' labels on the PPI. */
const PI_LABELS = Object.freeze(['1', '2', '3', '4']);
/** The acquisition zones' labels on the PPI. */
const AZ_LABELS = Object.freeze(['AZ1', 'AZ2']);
/** A zone's arc (°), as js/arpa.js zoneSpan (not imported: arpa.js imports this module). */
const arcOf = (z) => { const d = ((z.to - z.from) % 360 + 360) % 360; return d < 1e-6 ? 360 : d; };
/** How many parallel index lines the radar keeps. */
export const PI_LINES = PI_LABELS.length;

/**
 * A parallel index line's offset (m) for it to run through a point `de`, `dn` (m east and north of own
 * ship) on `bearing` (°T): the point's distance from the line through her on that bearing, + to starboard.
 */
export function piOffsetThrough(de, dn, bearing) {
  const b = bearing * RAD;
  return de * Math.cos(b) - dn * Math.sin(b);
}

export function createRadar(canvas, { onReady, lite = false } = {}) {
  const ctx = canvas.getContext('2d');
  const image = document.createElement('canvas');
  const ictx = image.getContext('2d');
  let size = 0, img = null, data32 = null;
  // Overlay copy for the ECDIS: echoes only, transparent elsewhere, always north-up.
  const overlayCanvas = document.createElement('canvas');
  const octx = overlayCanvas.getContext('2d');
  let ovImg = null, ov32 = null;
  // The picture's polar map (polarMap), own ship where the picture has her; and one with her at the centre,
  // for the ECDIS overlay. The same map while she is centred.
  let map = null, centred = null;
  /** The picture is being dragged: it slides as it is, and is mapped afresh when let go. */
  let held = false;
  let trailCells = null, trailPx = [], trailSize = 0, trailBits = 0;
  /** The radar's own clock (s), for the trails; and what the trails were drawn for. */
  let clock = 0, trailKey = '';
  /** Where the ground's trail grid is against the session's frame (m): moved when the frame moves (js/rebase.js). */
  let groundE = 0, groundN = 0;
  const sectorLists = Array.from({ length: SECTORS }, () => []);
  const ray = new Float32Array(LONG_CELLS);
  let sweep = 0;                // antenna angle relative to the display's up (deg)
  let lastPresent = null;
  let palette = null;
  let isLite = !!lite;

  const initial = () => ({
    range: 4, presentation: 'H UP', gain: 0.6, sea: 0.4, rain: 0,
    // Where own ship stands on the PPI: right of and below its centre, in parts of its radius (setOffCentre).
    offCentre: { x: 0, y: 0 },
    ebl: { on: true, bearing: 45 }, vrm: { on: true, range: NM }, cursor: null,
    // Target vectors true or relative; ACQ armed: the next click on the PPI acquires.
    vector: 'T', acq: false,
    // Trial manoeuvre: course (°), speed (kn) and delay (min) to try against every target.
    trial: { on: false, course: 0, speed: 10, delayMin: 0 },
    // Echo trails: minutes (0 off) and true or relative.
    trails: 0, trailMode: 'T', palette: 'night', standby: false,
    // Parallel index lines: each parallel to its bearing (°T) at an offset from own ship (m, + to
    // starboard of the line through her). SET armed: the next click on the PPI puts the selected one there.
    // PLAN: the passage plan's lines called up leg by leg (js/pindex.js), each with its wheel-over mark
    // (`mark`, m ahead of her beam along the line; null for none).
    pi: { on: false, sel: 0, set: false, plan: false, lines: [0, 1, 2, 3].map(() => ({ on: false, bearing: 0, offset: 0, mark: null })) },
    // Acquisition zones (the tracker keeps them): the panel open, the zone selected, and SET armed for
    // its first corner (1) or its second (2, the first kept as a range and a relative bearing).
    az: { on: false, sel: 0, set: 0, first: null },
    // HL OFF held: the heading and stern lines are hidden (the bezel's heading mark stays).
    hlOff: false,
    // The panel's data column is showing (set by the page): the PPI draws no readouts of its own.
    dataColumn: false
  });
  const state = initial();

  const COLOURS = {
    night: {
      surround: '#06080b',
      bezelBg: '#030508',
      bezelOuter: '#1b2430',
      bg: [0, 0, 0],
      echo: [[115, 62, 6], [224, 152, 16], [255, 228, 72]],
      ring: 'rgba(77, 106, 135, 0.24)',
      ringOuter: '#314457',
      tick1: 'rgba(77, 106, 135, 0.3)',
      tickMinor: 'rgba(77, 106, 135, 0.58)',
      tickMajor: 'rgba(132, 150, 168, 0.8)',
      tick30: '#9fb2c4',
      text: '#8496a8',
      textDim: '#5e7f9e',
      textHi: '#9fb2c4',
      boxBg: 'rgba(11, 15, 20, 0.9)',
      boxBorder: '#1b2430',
      heading: 'rgba(159, 178, 196, 0.88)',
      stern: 'rgba(77, 106, 135, 0.38)',
      north: '#4688b5',
      target: '#4ab8d4', danger: '#c43c3c',
      own: '#9fb2c4',
      vrm: '#c98a32',
      pi: '#7fa046',
      az: '#8a72b8',
      sweepHead: 'rgba(218, 178, 86, 0.38)',
      sweepRgb: [218, 168, 56],
      trail: [[9, 38, 46], [29, 148, 140]]
    },
    day: {
      surround: '#151b23',
      bezelBg: '#0c1117',
      bezelOuter: '#364352',
      bg: [0, 0, 0],
      echo: [[132, 78, 8], [236, 170, 20], [255, 238, 96]],
      ring: 'rgba(143, 180, 217, 0.24)',
      ringOuter: '#5a728a',
      tick1: 'rgba(143, 180, 217, 0.32)',
      tickMinor: 'rgba(143, 180, 217, 0.62)',
      tickMajor: 'rgba(219, 228, 238, 0.86)',
      tick30: '#f1f5f9',
      text: '#dbe4ee',
      textDim: '#8fb4d9',
      textHi: '#f1f5f9',
      boxBg: 'rgba(27, 35, 45, 0.9)',
      boxBorder: '#364352',
      heading: 'rgba(241, 245, 249, 0.92)',
      stern: 'rgba(143, 180, 217, 0.38)',
      north: '#5fb4ec',
      target: '#61e3ff', danger: '#ff4d4f',
      own: '#f1f5f9',
      vrm: '#ffbc54',
      pi: '#a8dc5e',
      az: '#c3a6f5',
      sweepHead: 'rgba(255, 234, 140, 0.48)',
      sweepRgb: [255, 216, 94],
      trail: [[14, 53, 69], [41, 169, 162]]
    }
  };
  const SWEEP_WEDGES = Object.freeze([
    [0, 3, 0.11], [3, 7, 0.075], [7, 13, 0.048], [13, 20, 0.028], [20, 29, 0.015], [29, 40, 0.007]
  ]);
  const MONO_FONT = 'ui-monospace, Menlo, Consolas, monospace';
  const BEARING_LABELS = Object.freeze(Array.from({ length: 12 }, (_, i) => String(i * 30).padStart(3, '0')));
  const DEG_SIN = new Float32Array(360);
  const DEG_COS = new Float32Array(360);
  for (let b = 0; b < 360; b++) { DEG_SIN[b] = Math.sin(b * RAD); DEG_COS[b] = Math.cos(b * RAD); }
  const EMPTY_DASH = Object.freeze([]);
  const SCALE_PAD_X = 24;
  const SCALE_PAD_Y = 22;
  const STRIP_H = 20;
  const STRIP_PAD = 3;
  const STRIP_RESERVE = STRIP_H + STRIP_PAD + 21;
  let lastStby = null;

  let cachedDpr = 0;
  const fonts = { stby: '', target: '', bearing: '', range: '', band: '', label: '', val: '', compact: '' };
  const dashes = { stern: [], vrm: [], ebl: [], pi: [], az: [] };
  function syncDprCache(dpr) {
    if (dpr === cachedDpr) return;
    cachedDpr = dpr;
    fonts.stby = `700 ${14 * dpr}px ${MONO_FONT}`;
    fonts.target = `${9.5 * dpr}px ${MONO_FONT}`;
    fonts.bearing = `600 ${9.5 * dpr}px ${MONO_FONT}`;
    fonts.range = `700 ${12 * dpr}px ${MONO_FONT}`;
    fonts.band = `700 ${10.5 * dpr}px ${MONO_FONT}`;
    fonts.label = `500 ${10 * dpr}px ${MONO_FONT}`;
    fonts.val = `600 ${10.5 * dpr}px ${MONO_FONT}`;
    fonts.compact = `600 ${9 * dpr}px ${MONO_FONT}`;
    dashes.stern = [3 * dpr, 5 * dpr];
    dashes.vrm = [7 * dpr, 4 * dpr];
    dashes.ebl = [10 * dpr, 4 * dpr, 2 * dpr, 4 * dpr];
    dashes.pi = [5 * dpr, 3 * dpr];
    dashes.az = [2 * dpr, 4 * dpr];
  }

  const textCache = {
    rangeIdx: -1, pres: '', gainPct: -1, seaPct: -1, rainPct: -1,
    eblOn: null, vrmOn: null, eblKey: NaN, vrmKey: NaN,
    hdgKey: NaN, sogKey: NaN,
    rangeStr: '', ringsStr: '', presStr: '',
    gainStr: '', seaStr: '', rainStr: '',
    eblStr: '', vrmStr: '',
    hdgStr: '', sogStr: '',
    compactTL: '', compactTR: '', compactBL: '', compactBR: ''
  };
  function syncTextCache(sensors) {
    const rIdx = state.range;
    const pres = state.presentation;
    if (rIdx !== textCache.rangeIdx || pres !== textCache.pres) {
      const r = RADAR_RANGES[rIdx];
      textCache.rangeIdx = rIdx;
      textCache.pres = pres;
      textCache.rangeStr = `${r.nm} NM`;
      textCache.ringsStr = `${r.rings} NM RINGS`;
      textCache.presStr = `${pres}  RM`;
      textCache.compactTL = `${r.nm} NM  ${r.rings}R  ${pres} RM`;
    }
    const gainPct = Math.round(state.gain * 100);
    const seaPct = Math.round(state.sea * 100);
    const rainPct = Math.round(state.rain * 100);
    if (gainPct !== textCache.gainPct || seaPct !== textCache.seaPct || rainPct !== textCache.rainPct) {
      textCache.gainPct = gainPct;
      textCache.seaPct = seaPct;
      textCache.rainPct = rainPct;
      textCache.gainStr = `GAIN ${String(gainPct).padStart(3, ' ')}`;
      textCache.seaStr = `SEA  ${String(seaPct).padStart(3, ' ')}`;
      textCache.rainStr = `RAIN ${String(rainPct).padStart(3, ' ')}`;
      textCache.compactTR = `X-BAND  G ${gainPct}  S ${seaPct}  R ${rainPct}`;
    }
    const eblOn = state.ebl.on, vrmOn = state.vrm.on;
    const eblKey = eblOn ? Math.round(state.ebl.bearing * 10) : -1;
    const vrmKey = vrmOn ? Math.round((state.vrm.range / NM) * 1000) : -1;
    let measDirty = eblOn !== textCache.eblOn || vrmOn !== textCache.vrmOn;
    if (eblKey !== textCache.eblKey) {
      textCache.eblKey = eblKey;
      if (eblOn) textCache.eblStr = `EBL ${state.ebl.bearing.toFixed(1).padStart(5, '0')}°T`;
      measDirty = true;
    }
    if (vrmKey !== textCache.vrmKey) {
      textCache.vrmKey = vrmKey;
      if (vrmOn) textCache.vrmStr = `VRM ${(state.vrm.range / NM).toFixed(3)} NM`;
      measDirty = true;
    }
    if (measDirty) {
      textCache.eblOn = eblOn;
      textCache.vrmOn = vrmOn;
      textCache.compactBL = eblOn && vrmOn
        ? `${textCache.eblStr}  ${textCache.vrmStr}`
        : eblOn ? textCache.eblStr : vrmOn ? textCache.vrmStr : '';
    }
    if (sensors) {
      const hdgKey = Math.round(sensors.hdg * 10);
      const sogKey = Math.round(sensors.sog * 10);
      if (hdgKey !== textCache.hdgKey || sogKey !== textCache.sogKey) {
        textCache.hdgKey = hdgKey;
        textCache.sogKey = sogKey;
        textCache.hdgStr = `HDG ${sensors.hdg.toFixed(1).padStart(5, '0')}°`;
        textCache.sogStr = `SOG ${sensors.sog.toFixed(1).padStart(4, ' ')} kn`;
        textCache.compactBR = `${textCache.hdgStr}  ${textCache.sogStr}`;
      }
    }
  }

  function canUseCorners(wCss, hCss) {
    if (wCss < 260 || hCss < 160) return false;
    const r = Math.min(wCss - SCALE_PAD_X * 2, hCss - SCALE_PAD_Y * 2) / 2;
    if (r <= 32) return false;
    const outer = r + 25;
    return Math.hypot(wCss / 2 - 112, hCss / 2 - 57) >= outer &&
           Math.hypot(wCss / 2 - 120, hCss / 2 - 43) >= outer;
  }

  function drawBox(x, y, w, h, dpr) {
    ctx.fillStyle = palette.boxBg;
    ctx.strokeStyle = palette.boxBorder;
    ctx.lineWidth = 1 * dpr;
    ctx.fillRect(x, y, w, h);
    ctx.strokeRect(x, y, w, h);
  }

  // Where the ray from own ship (`lx`, `ly` off the PPI's centre) on a screen bearing of sine `s` and cosine
  // `c` meets the PPI's edge, as a unit vector from the PPI's centre: the bearing scale is as seen from her.
  let rimX = 0, rimY = 0;
  function rim(s, c, R, lx, ly) {
    if (!lx && !ly) { rimX = s; rimY = -c; return; }
    const b = lx * s - ly * c, t = Math.sqrt(b * b + R * R - lx * lx - ly * ly) - b;
    rimX = (lx + t * s) / R; rimY = (ly - t * c) / R;
  }

  function drawBezel(cx, cy, R, up, dpr, useCorners, standby, lx = 0, ly = 0) {
    const P = palette;
    const bezelW = (R >= 120 * dpr ? 8.5 : 7) * dpr;
    // Recessed bearing bezel band outside the PPI.
    ctx.strokeStyle = P.bezelBg;
    ctx.lineWidth = bezelW;
    ctx.beginPath();
    ctx.arc(cx, cy, R + bezelW * 0.5, 0, Math.PI * 2);
    ctx.stroke();
    // Outer bezel rim and inner PPI rim.
    ctx.strokeStyle = P.bezelOuter; ctx.lineWidth = 1 * dpr;
    ctx.beginPath(); ctx.arc(cx, cy, R + bezelW, 0, Math.PI * 2); ctx.stroke();
    ctx.strokeStyle = standby ? P.bezelOuter : P.ringOuter; ctx.lineWidth = 1.2 * dpr;
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.stroke();
    // 1°, 5°, 10° and 30° ticks batched into four paths (zero per-frame allocations).
    const us = Math.sin(up * RAD), uc = Math.cos(up * RAD);
    const tick = (b, to) => {
      rim(DEG_SIN[b] * uc - DEG_COS[b] * us, DEG_COS[b] * uc + DEG_SIN[b] * us, R, lx, ly);
      ctx.moveTo(cx + rimX * R, cy + rimY * R);
      ctx.lineTo(cx + rimX * to, cy + rimY * to);
    };
    if (R >= 72 * dpr) {
      ctx.strokeStyle = P.tick1; ctx.lineWidth = 0.65 * dpr;
      ctx.beginPath();
      for (let b = 0; b < 360; b++) if (b % 5 !== 0) tick(b, R + bezelW * 0.30);
      ctx.stroke();
    }
    ctx.strokeStyle = P.tickMinor; ctx.lineWidth = 0.85 * dpr;
    ctx.beginPath();
    for (let b = 5; b < 360; b += 10) tick(b, R + bezelW * 0.55);
    ctx.stroke();
    ctx.strokeStyle = standby ? P.tickMinor : P.tickMajor; ctx.lineWidth = 1.1 * dpr;
    ctx.beginPath();
    for (let b = 10; b < 360; b += 10) if (b % 30 !== 0) tick(b, R + bezelW * 0.80);
    ctx.stroke();
    ctx.strokeStyle = standby ? P.tickMajor : P.tick30; ctx.lineWidth = 1.45 * dpr;
    ctx.beginPath();
    for (let b = 0; b < 360; b += 30) tick(b, R + bezelW * 0.96);
    ctx.stroke();
    // 30° bearing labels outside the bezel.
    const maxVertLabelR = (useCorners || state.dataColumn ? cy : cy - (STRIP_H + STRIP_PAD) * dpr) - 6.5 * dpr;
    const maxHorizLabelR = cx - 10 * dpr;
    const labelR = R + bezelW + Math.max(7 * dpr, Math.min(8.5 * dpr, Math.min(maxVertLabelR, maxHorizLabelR) - (R + bezelW)));
    ctx.fillStyle = standby ? P.textDim : P.text;
    ctx.font = fonts.bearing; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    // Off-centred, the bearings crowd on her near side: a label that would touch the last one, or the first, is left out.
    const apart = 25 * dpr;
    let x0 = 0, y0 = 0, xl = Infinity, yl = Infinity;
    for (let i = 0; i < 12; i++) {
      const a = (i * 30 - up) * RAD;
      rim(Math.sin(a), Math.cos(a), R, lx, ly);
      const x = cx + rimX * labelR, y = cy + rimY * labelR;
      if (i > 0 && (Math.hypot(x - xl, y - yl) < apart || Math.hypot(x - x0, y - y0) < apart)) continue;
      if (i === 0) { x0 = x; y0 = y; }
      xl = x; yl = y;
      ctx.fillText(BEARING_LABELS[i], x, y);
    }
    return bezelW;
  }

  function layout() {
    // While the PPI is hidden (ECDIS-only layout) the acquisition raster keeps
    // its size, so the chart's radar overlay does not lose resolution.
    const cw = canvas.clientWidth, ch = canvas.clientHeight;
    if ((!cw || !ch) && size) return;
    const w = cw || 640, h = ch || 640;
    const dpr = Math.min(2, (canvas.ownerDocument.defaultView ?? globalThis).devicePixelRatio || 1);
    if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
    }
    const avail = state.dataColumn || canUseCorners(w, h)
      ? Math.min(w - SCALE_PAD_X * 2, h - SCALE_PAD_Y * 2)
      : Math.min(w - SCALE_PAD_X * 2, h - STRIP_RESERVE * 2);
    const s = Math.max(64, Math.floor(avail * dpr / 2) * 2);
    if (s === size) { if (!held) remap(); return; }
    size = s;
    image.width = image.height = size;
    img = ictx.createImageData(size, size);
    data32 = new Uint32Array(img.data.buffer);
    overlayCanvas.width = overlayCanvas.height = size;
    ovImg = octx.createImageData(size, size);
    ov32 = new Uint32Array(ovImg.data.buffer);
    // Echo trails, on a grid of the ground (or of own ship) that wraps, a power of two a side, of a
    // pixel or a little more and at most TRAIL_CELLS whatever the pixel ratio: when each cell was last
    // hit (0.1 s), and which wrap of the grid it was (1…16384, 0 none), so a cell 128 grids away is not
    // taken for it.
    trailSize = Math.min(TRAIL_CELLS, 2 ** Math.floor(Math.log2(size)));
    trailBits = Math.log2(trailSize);
    // And when it was last above the trail level, not yet a trail (scan-to-scan correlation). Three
    // words a cell, side by side: hit, seen, and the two tags (hit's high, seen's low).
    trailCells = new Uint32Array(trailSize * trailSize * 3);
    centred = null;
    map = polarMap(offPx(state.offCentre.x), offPx(state.offCentre.y));
    clearImage();
    onReady?.();
  }

  /** A share of the PPI's radius in whole pixels of its picture. */
  const offPx = (v) => Math.round(v * size / 2);

  /**
   * Which ray and range cell each pixel of the PPI shows, own ship `ox`, `oy` px right of and below its
   * centre: `bin` (the bearing up from the display's top, −1 off the PPI), `cell` and `frac` (0…255 of the
   * way to the next cell), the pixels of each bearing (`buckets`) and the cells its ray needs (`cells`).
   */
  function polarMap(ox, oy) {
    const bin = new Int16Array(size * size).fill(-1), cell = new Int16Array(size * size), frac = new Uint8Array(size * size);
    const counts = new Int32Array(BINS), cells = new Int16Array(BINS);
    const half = size / 2, off = ox !== 0 || oy !== 0, last = (off ? LONG_CELLS : CELLS) - 1;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const px = x + 0.5 - half, py = half - (y + 0.5);
        if (Math.hypot(px, py) / half >= 1) continue;
        const dx = px - ox, dy = py + oy;
        const r = Math.hypot(dx, dy) / half;
        const a = (Math.atan2(dx, dy) / RAD + 360) % 360;
        const k = y * size + x;
        const b = Math.floor((a / 360) * BINS) % BINS;
        bin[k] = b;
        // Range position against the cell centres, so a pixel blends its two nearest cells (no range steps).
        const pos = Math.max(0, r * CELLS - 0.5);
        const c = Math.min(last, Math.floor(pos));
        cell[k] = c;
        frac[k] = c < last ? Math.round((pos - Math.floor(pos)) * 255) : 0;
        if (c + 2 > cells[b]) cells[b] = Math.min(last + 1, c + 2);
        counts[b]++;
      }
    }
    if (!off) cells.fill(CELLS);
    const buckets = Array.from({ length: BINS }, (_, b) => new Int32Array(counts[b]));
    const fill = new Int32Array(BINS);
    for (let k = 0; k < bin.length; k++) if (bin[k] >= 0) buckets[bin[k]][fill[bin[k]]++] = k;
    return { ox, oy, bin, cell, frac, buckets, cells };
  }

  /**
   * Own ship has been moved on the PPI: the picture goes with her, and the part it now shows that it did
   * not is black until the antenna has been round. The trails keep: they lie on the ground, or on her.
   */
  function remap() {
    const ox = offPx(state.offCentre.x), oy = offPx(state.offCentre.y);
    if (!map || (ox === map.ox && oy === map.oy)) return;
    const dx = ox - map.ox, dy = oy - map.oy, was = data32.slice();
    if (!map.ox && !map.oy) centred = map;
    map = !ox && !oy && centred ? centred : polarMap(ox, oy);
    for (let y = 0, k = 0; y < size; y++) {
      const from = y - dy, row = from >= 0 && from < size;
      for (let x = 0; x < size; x++, k++) {
        const sx = x - dx;
        // Off the PPI a picture's pixel is 0 (clear): what comes from there is black glass.
        data32[k] = map.bin[k] < 0 ? 0 : (row && sx >= 0 && sx < size && was[from * size + sx]) || bgPx;
      }
    }
  }

  const pack = ([r, g, b], a = 255) => ((a << 24) | (b << 16) | (g << 8) | r) >>> 0;
  let bgPx = 0, echoPx = [], overlayPx = [], sweepFills = [];
  function setPalette() {
    palette = COLOURS[state.palette] ?? COLOURS.night;
    bgPx = pack(palette.bg);
    echoPx = [];
    overlayPx = [];
    const [a, b, c] = palette.echo;
    const lerp = (p, q, u) => p.map((v, j) => Math.round(v + (q[j] - v) * u));
    for (let i = 0; i <= 32; i++) {
      const t = i / 32;
      const g = Math.pow(t, 0.88);
      const col = g < 0.5 ? lerp(a, b, g * 2) : lerp(b, c, (g - 0.5) * 2);
      echoPx.push(i === 0 ? bgPx : pack(col));
      overlayPx.push(i === 0 ? 0 : pack(col, Math.round(150 + 100 * t)));
    }
    trailPx = [];
    const [t0, t1] = palette.trail;
    for (let i = 0; i < TRAIL_GUIDE.levels; i++) trailPx.push(pack(lerp(t0, t1, i / (TRAIL_GUIDE.levels - 1))));
    const [sr, sg, sb] = palette.sweepRgb;
    sweepFills = SWEEP_WEDGES.map(([,, alpha]) => `rgba(${sr}, ${sg}, ${sb}, ${alpha})`);
  }
  setPalette();

  function clearImage() {
    if (!data32) return;
    for (let k = 0; k < data32.length; k++) data32[k] = map.bin[k] >= 0 ? bgPx : 0;
    ov32?.fill(0);
    clearTrails();
  }
  /** Forget every trail: tags to none. */
  function clearTrails() {
    groundE = groundN = 0;
    if (!trailCells) return;
    for (let i = 2; i < trailCells.length; i += 3) trailCells[i] = 0;
  }

  /** Display rotation: the true bearing at the top of the PPI. */
  function upBearing(own) {
    if (state.presentation === 'N UP') return 0;
    if (state.presentation === 'C UP') return lastPresent?.courseUp ?? own.heading;
    return own.heading;
  }

  // The ray's strength at pixel k of a polar map, between its two nearest range cells.
  const sampleRay = (m, k) => {
    const c = m.cell[k], f = m.frac[k], v0 = ray[c];
    return f > 0 ? v0 + (ray[c + 1] - v0) * f * (1 / 255) : v0;
  };

  // The trails' frame for this update: north up, on the ground (true) or on own ship (relative).
  const tf = { c: 1, s: 0, ox: 0, oy: 0, x0: 0, y0: 0, k: 1, now: 0, life: 0, perLife: 0, scanMin: 0, scanMax: 0 };
  function trailFrame(own, rangeM, up, dt) {
    const key = `${state.trailMode}${state.range}${size}`;
    // A new mode or scale starts the trails again.
    if (key !== trailKey) { trailKey = key; clearTrails(); }
    // Grid cells a pixel (1, or less at a high pixel ratio) and metres a grid cell.
    tf.k = trailSize / size;
    const mpc = rangeM / (size / 2) / tf.k;
    tf.c = Math.cos(up * RAD) * tf.k; tf.s = Math.sin(up * RAD) * tf.k;
    // Offset so that the grid's coordinates stay positive (a cell is a metre at the least: 2^24 m).
    tf.ox = (state.trailMode === 'T' ? (own.e + groundE) / mpc : 0) + TRAIL_OFFSET;
    tf.oy = (state.trailMode === 'T' ? -(own.n + groundN) / mpc : 0) + TRAIL_OFFSET;
    // Own ship's pixel.
    tf.x0 = size / 2 + map.ox; tf.y0 = size / 2 + map.oy;
    tf.life = state.trails * 600;
    tf.perLife = TRAIL_GUIDE.levels / tf.life;
    // One antenna turn (0.1 s), and the window in which a cell's last echo counts as the sweep before
    // (a frame longer than a turn paints each bearing once a frame).
    const turn = 600 / RPM;
    tf.scanMin = Math.round(turn * 0.5);
    tf.scanMax = Math.max(Math.round(turn * 1.6), Math.round(dt * 10 * 1.2));
  }

  /** The pixel k with echo level q (0…32): the echo, or the trail where it was. */
  function trail(k, q) {
    const x = k % size, y = (k - x) / size;
    const dx = x + 0.5 - tf.x0, dy = y + 0.5 - tf.y0;
    const bits = trailBits, mask = trailSize - 1;
    const gx = (dx * tf.c - dy * tf.s + tf.ox) | 0, gy = (dx * tf.s + dy * tf.c + tf.oy) | 0;
    const g = (((gy & mask) << bits) | (gx & mask)) * 3;
    const tag = ((((gx >> bits) & 127) << 7) | ((gy >> bits) & 127)) + 1;
    const C = trailCells, tags = C[g + 2], hitTag = tags >>> 16;
    // A live trail: this wrap's, and younger than the trail's length.
    const live = hitTag === tag && tf.now - C[g] < tf.life;
    if (q >= TRAIL_GUIDE.hitLevel) {
      // A cell makes a trail only when it had an echo on the sweep before too (or is one already), so
      // noise, rain and sea clutter, new on each sweep, leave none: the trail processors' scan-to-scan
      // correlation.
      const since = tf.now - C[g + 1];
      let hit = hitTag;
      if (live || ((tags & 0xffff) === tag && since >= tf.scanMin && since <= tf.scanMax)) {
        C[g] = tf.now;
        hit = tag;
      }
      C[g + 1] = tf.now;
      C[g + 2] = (hit << 16) | tag;
      return echoPx[q];
    }
    if (!live) { if (hitTag === tag) C[g + 2] = tags & 0xffff; return echoPx[q]; }
    const age = tf.now - C[g];
    // An echo brighter than the trail shows through it.
    const level = (TRAIL_GUIDE.levels - age * tf.perLife) | 0;
    return q > 2 ? echoPx[q] : trailPx[Math.min(TRAIL_GUIDE.levels - 1, level)];
  }

  /**
   * Advance the antenna by `dt` real seconds and paint the swept bins.
   * @param {object} env {own, heightAt, antenna, targets, bridges, buoys, rng}
   */
  function update(dt, env) {
    layout();
    if (!size || state.standby) return;
    const rangeM = RADAR_RANGES[state.range].nm * NM;
    const up = upBearing(env.own);
    const turn = Math.min(360, dt * RPM * 6);
    const from = sweep, to = sweep + turn;
    const sea = env.seaState ?? 0.5;
    const e = { ...env, sea, gain: state.gain, stc: state.sea, rain: env.rain ?? 0, ftc: state.rain };
    e.sectors = sectorise(sectorLists, env.own, env.targets ?? [], env.buoys ?? [], rangeM * (1 + Math.hypot(map.ox, map.oy) / (size / 2)));
    clock += dt;
    const trails = state.trails > 0 && trailCells !== null;
    // Trails off: the next ones start afresh.
    if (!trails) trailKey = '';
    else trailFrame(env.own, rangeM, up, dt);
    for (let a = from; a < to; a += 360 / BINS) {
      const b = Math.floor(((a % 360) / 360) * BINS) % BINS;
      // The overlay's picture has her at the centre: its ray reaches the range scale all round.
      e.cells = wantOverlay ? Math.max(CELLS, map.cells[b]) : map.cells[b];
      echoRay(ray, up + (b + 0.5) * (360 / BINS), rangeM, e);
      const list = map.buckets[b];
      if (trails) {
        // When the antenna crossed this bearing (0.1 s), not the frame's end.
        tf.now = Math.max(0, Math.round((clock - (to - a) / (RPM * 6)) * 10));
        for (let i = 0; i < list.length; i++) {
          const k = list[i];
          const q = Math.round(sampleRay(map, k) * 32);
          data32[k] = trail(k, q);
        }
      } else {
        for (let i = 0; i < list.length; i++) {
          const k = list[i];
          data32[k] = echoPx[Math.round(sampleRay(map, k) * 32)];
        }
      }
      if (wantOverlay) {
        // The same ray into the north-up overlay bin it falls in.
        const bo = Math.floor(((((up + (b + 0.5) * (360 / BINS)) % 360) + 360) % 360) / 360 * BINS) % BINS;
        const om = map.ox || map.oy ? centred ??= polarMap(0, 0) : map;
        const lo = om.buckets[bo];
        for (let i = 0; i < lo.length; i++) ov32[lo[i]] = overlayPx[Math.round(sampleRay(om, lo[i]) * 32)];
      }
    }
    sweep = to % 360;
  }

  /** Draw the PPI and overlays. `info` = {own, sensors, targets, ownLength}. */
  function draw(info) {
    layout();
    const W = canvas.width, H = canvas.height;
    const dpr = Math.min(2, (canvas.ownerDocument.defaultView ?? globalThis).devicePixelRatio || 1);
    syncDprCache(dpr);
    if (canvas.dataset && lastStby !== state.standby) {
      lastStby = state.standby;
      canvas.dataset.stby = state.standby ? '1' : '0';
    }
    const P = palette;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = P.surround;
    ctx.fillRect(0, 0, W, H);
    if (!size) return;
    const cx = W / 2, cy = H / 2, R = size / 2;
    const wCss = W / dpr, hCss = H / dpr, rCss = R / dpr;
    const useCorners = canUseCorners(wCss, hCss) &&
      Math.hypot(wCss / 2 - 112, hCss / 2 - 57) >= rCss + 25 &&
      Math.hypot(wCss / 2 - 120, hCss / 2 - 43) >= rCss + 25;
    if (state.standby) {
      // Black PPI, dimmed bearing bezel and framed standby indicator.
      ctx.fillStyle = '#000000';
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = P.ring; ctx.lineWidth = 0.75 * dpr;
      ctx.beginPath(); ctx.arc(cx, cy, R * 0.5, 0, Math.PI * 2); ctx.stroke();
      drawBezel(cx, cy, R, 0, dpr, useCorners, true);
      const bw = 96 * dpr, bh = 32 * dpr;
      ctx.fillStyle = P.boxBg; ctx.strokeStyle = P.vrm; ctx.lineWidth = 1.2 * dpr;
      ctx.fillRect(cx - bw / 2, cy - bh / 2, bw, bh);
      ctx.strokeRect(cx - bw / 2, cy - bh / 2, bw, bh);
      ctx.fillStyle = P.vrm; ctx.font = fonts.stby; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('STBY', cx, cy);
      return;
    }
    ictx.putImageData(img, 0, 0);
    // Own ship's place on the glass; while the picture is dragged it slides with her as it was swept.
    const lx = offPx(state.offCentre.x), ly = offPx(state.offCentre.y);
    const sx = cx + lx, sy = cy + ly;
    // How far from her the far edge of the PPI is (px): R at the centre.
    const reach = R + Math.hypot(lx, ly);
    if (lx === map.ox && ly === map.oy) ctx.drawImage(image, cx - R, cy - R);
    else {
      ctx.save();
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
      ctx.fillStyle = `rgb(${P.bg.join(' ')})`; ctx.fillRect(cx - R, cy - R, size, size);
      ctx.drawImage(image, cx - R + lx - map.ox, cy - R + ly - map.oy);
      ctx.restore();
    }
    const own = info.own;
    const up = upBearing(own);
    if (!lastPresent) lastPresent = { courseUp: own.heading };
    const rangeM = RADAR_RANGES[state.range].nm * NM;
    const k = R / rangeM;
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
    // Faint sweep afterglow wedge (full FX only) + leading sweep trace.
    const swRad = (sweep - 90) * RAD;
    if (!isLite) {
      for (let i = 0; i < SWEEP_WEDGES.length; i++) {
        const a1 = swRad - SWEEP_WEDGES[i][0] * RAD;
        const a0 = swRad - SWEEP_WEDGES[i][1] * RAD;
        ctx.fillStyle = sweepFills[i];
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.arc(sx, sy, reach, a0, a1);
        ctx.closePath();
        ctx.fill();
      }
    }
    ctx.strokeStyle = P.sweepHead; ctx.lineWidth = 1 * dpr;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + Math.cos(swRad) * reach, sy + Math.sin(swRad) * reach); ctx.stroke();
    // Thin, dim range rings.
    const ringM = RADAR_RANGES[state.range].rings * NM;
    ctx.strokeStyle = P.ring; ctx.lineWidth = 0.75 * dpr;
    for (let r = ringM; r < reach / k - 1; r += ringM) {
      ctx.beginPath(); ctx.arc(sx, sy, r * k, 0, Math.PI * 2); ctx.stroke();
    }
    // Fine heading line and dashed stern line.
    const hd = (own.heading - up) * RAD;
    const hdSin = Math.sin(hd), hdCos = Math.cos(hd);
    // (A shore radar, the VTS's, has no heading of her own: info.shore.)
    if (!state.hlOff && !info.shore) {
      ctx.strokeStyle = P.heading; ctx.lineWidth = 1 * dpr;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + hdSin * reach, sy - hdCos * reach); ctx.stroke();
      ctx.strokeStyle = P.stern; ctx.setLineDash(dashes.stern); ctx.lineWidth = 0.8 * dpr;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx - hdSin * reach, sy + hdCos * reach); ctx.stroke(); ctx.setLineDash(EMPTY_DASH);
    }
    // EBL / VRM.
    ctx.strokeStyle = P.vrm; ctx.lineWidth = 1.1 * dpr;
    if (state.vrm.on) { ctx.setLineDash(dashes.vrm); ctx.beginPath(); ctx.arc(sx, sy, state.vrm.range * k, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash(EMPTY_DASH); }
    if (state.ebl.on) {
      const a = (state.ebl.bearing - up) * RAD;
      ctx.setLineDash(dashes.ebl);
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + Math.sin(a) * reach, sy - Math.cos(a) * reach); ctx.stroke(); ctx.setLineDash(EMPTY_DASH);
    }
    // Parallel index lines, carried with own ship: a fixed echo that runs along one says she is on track.
    if (state.pi.on) {
      const lines = state.pi.lines;
      ctx.font = fonts.target; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (let i = 0; i < lines.length; i++) {
        const l = lines[i];
        if (!l.on) continue;
        // On the screen the line runs (s, −c); starboard of it is (c, s).
        const a = (l.bearing - up) * RAD, s = Math.sin(a), c = Math.cos(a);
        const dx = c * l.offset * k, dy = s * l.offset * k;
        // Where it meets the edge of the PPI, from the PPI's centre: |d + t·u| = R.
        const px = lx + dx, py = ly + dy, b = px * s - py * c, disc = b * b - (px * px + py * py - R * R);
        if (disc <= 0) continue;
        const root = Math.sqrt(disc), t0 = -b - root, t1 = -b + root, ox = sx + dx, oy = sy + dy;
        ctx.strokeStyle = P.pi; ctx.lineWidth = (i === state.pi.sel ? 1.7 : 1.1) * dpr;
        ctx.setLineDash(dashes.pi);
        ctx.beginPath(); ctx.moveTo(ox + s * t0, oy - c * t0); ctx.lineTo(ox + s * t1, oy - c * t1); ctx.stroke();
        ctx.setLineDash(EMPTY_DASH);
        // The wheel-over mark (js/pindex.js): a bar across the line where the echo stands at the wheel-over.
        if (l.mark !== null && l.mark !== undefined) {
          const tm = l.mark * k;
          if (tm > Math.min(t0, t1) && tm < Math.max(t0, t1)) {
            const mx = ox + s * tm, my = oy - c * tm, w = 8 * dpr;
            ctx.beginPath(); ctx.moveTo(mx - c * w, my - s * w); ctx.lineTo(mx + c * w, my + s * w); ctx.stroke();
          }
        }
        const tl = Math.max(t0, t1 - 16 * dpr);
        ctx.fillStyle = P.pi; ctx.fillText(PI_LABELS[i], ox + s * tl + c * 7 * dpr, oy - c * tl + s * 7 * dpr);
      }
    }
    // Acquisition zones, while AUTO ACQ is on or their panel is open: dotted, carried round with her head.
    const zones = info.zones;
    if (zones && (info.autoAcq || state.az.on)) {
      ctx.strokeStyle = P.az; ctx.fillStyle = P.az; ctx.setLineDash(dashes.az);
      ctx.font = fonts.target; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      for (let i = 0; i < zones.length; i++) {
        const z = zones[i];
        if (!z.on || z.inner * k > reach) continue;
        const span = arcOf(z), ro = Math.min(z.outer * k, reach), ri = z.inner * k;
        ctx.lineWidth = (state.az.on && i === state.az.sel ? 1.6 : 1.1) * dpr;
        ctx.beginPath();
        if (span >= 360) {
          ctx.arc(sx, sy, ro, 0, Math.PI * 2);
          if (ri > 0) { ctx.moveTo(sx + ri, sy); ctx.arc(sx, sy, ri, 0, Math.PI * 2); }
        } else {
          const a0 = (own.heading + z.from - up - 90) * RAD, a1 = a0 + span * RAD;
          ctx.arc(sx, sy, ro, a0, a1);
          ctx.arc(sx, sy, ri, a1, a0, true);
          ctx.closePath();
        }
        ctx.stroke();
        // Its label just inside the outer edge, mid-arc (at her head for a ring).
        const am = (own.heading + z.from + (span >= 360 ? 0 : span / 2) - up) * RAD, rl = Math.max(ri, ro - 9 * dpr);
        ctx.fillText(AZ_LABELS[i], sx + Math.sin(am) * rl, sy - Math.cos(am) * rl);
      }
      ctx.setLineDash(EMPTY_DASH);
    }
    // Targets: AIS and tracked radar targets (target-symbols.js), true or relative vectors.
    const tracked = info.tracked;
    if (tracked && tracked.length) {
      const upC = Math.cos(up * RAD), upS = Math.sin(up * RAD);
      const toScreen = (e, n) => {
        const de = e - own.e, dn = n - own.n;
        return [sx + (de * upC - dn * upS) * k, sy - (de * upS + dn * upC) * k];
      };
      const cog0 = (info.sensors?.cog ?? own.heading) * RAD, sog0 = (info.sensors?.sog ?? 0) * 0.514444;
      // On a trial manoeuvre the vectors are relative to the trial motion (after the present motion
      // until a delayed manoeuvre), so they show where each target would pass.
      const tr = info.trial;
      const opts = {
        toScreen, up, pxPerM: k, vectorMin: info.vectorMin ?? 6, dpr, relative: tr ? true : state.vector === 'R',
        ownV: tr ? [tr.ve, tr.vn] : [Math.sin(cog0) * sog0, Math.cos(cog0) * sog0], colours: { normal: P.target, danger: P.danger ?? '#ff4d4d' },
        trialDelayS: tr?.delayS ?? 0, presentV: tr?.presentV ?? null
      };
      for (let i = 0; i < tracked.length; i++) {
        const t = tracked[i];
        drawTargetSymbol(ctx, t, { ...opts, selected: t.id === info.selected, blink: info.blink?.has(t.id), label: t.kind === 'tt' });
      }
    }
    // Own ship simplified double-circle symbol and ground vector.
    ctx.strokeStyle = P.own; ctx.lineWidth = 1.15 * dpr;
    ctx.beginPath(); ctx.arc(sx, sy, 4.5 * dpr, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(sx, sy, 2.2 * dpr, 0, Math.PI * 2); ctx.stroke();
    const sog = info.sensors?.sog ?? 0, cog = info.sensors?.cog ?? own.heading;
    const len = sog * 0.514444 * 60 * (info.vectorMin ?? 6) * k;
    const ca = (cog - up) * RAD;
    ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(sx + Math.sin(ca) * len, sy - Math.cos(ca) * len); ctx.stroke();
    // Trial manoeuvre: own ship's trial vector, dashed (her present motion until a delayed
    // manoeuvre, then the trial's), and the word TRIAL across the top of the picture.
    const tr = info.trial;
    if (tr) {
      const T = 60 * (info.vectorMin ?? 6), td = Math.min(Math.max(0, tr.delayS ?? 0), T);
      const pv = tr.presentV, uc = Math.cos(up * RAD), us = Math.sin(up * RAD);
      const e1 = pv ? pv[0] * td : 0, n1 = pv ? pv[1] * td : 0;
      const e2 = e1 + tr.ve * (T - td), n2 = n1 + tr.vn * (T - td);
      ctx.strokeStyle = P.vrm; ctx.lineWidth = 1.6 * dpr;
      ctx.setLineDash(dashes.vrm);
      ctx.beginPath(); ctx.moveTo(sx, sy);
      if (td > 0) ctx.lineTo(sx + (e1 * uc - n1 * us) * k, sy - (e1 * us + n1 * uc) * k);
      ctx.lineTo(sx + (e2 * uc - n2 * us) * k, sy - (e2 * us + n2 * uc) * k); ctx.stroke();
      ctx.setLineDash(EMPTY_DASH);
      ctx.fillStyle = P.vrm; ctx.font = fonts.range; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillText('TRIAL', cx, cy - R + 14 * dpr);
    }
    ctx.restore();

    // Bearing bezel: 1°, 5°, 10° and 30° ticks, 30° labels outside.
    const bezelW = drawBezel(cx, cy, R, up, dpr, useCorners, false, lx, ly);
    // North marker on the bearing scale when not North-Up (H UP / C UP).
    if (state.presentation !== 'N UP') {
      const na = -up * RAD;
      rim(Math.sin(na), Math.cos(na), R, lx, ly);
      const nSin = rimX, nCos = -rimY;
      const tipR = R + 0.5 * dpr, baseR = R + bezelW, halfW = 4 * dpr;
      ctx.fillStyle = P.north;
      ctx.beginPath();
      ctx.moveTo(cx + nSin * tipR, cy - nCos * tipR);
      ctx.lineTo(cx + nSin * baseR - nCos * halfW, cy - nCos * baseR - nSin * halfW);
      ctx.lineTo(cx + nSin * baseR + nCos * halfW, cy - nCos * baseR + nSin * halfW);
      ctx.closePath();
      ctx.fill();
    }
    // Own-ship heading (lubber) marker on the bezel — always shown, even while HL OFF is held.
    rim(hdSin, hdCos, R, lx, ly);
    const hx = rimX, hy = -rimY;
    const hTipR = R - 2 * dpr, hBaseR = R + bezelW, hHalfW = 3.4 * dpr;
    ctx.fillStyle = P.heading;
    ctx.beginPath();
    ctx.moveTo(cx + hx * hTipR, cy - hy * hTipR);
    ctx.lineTo(cx + hx * hBaseR - hy * hHalfW, cy - hy * hBaseR - hx * hHalfW);
    ctx.lineTo(cx + hx * hBaseR + hy * hHalfW, cy - hy * hBaseR + hx * hHalfW);
    ctx.closePath();
    ctx.fill();

    if (!state.dataColumn) syncTextCache(info.sensors);
    if (state.dataColumn) {
      // The data column beside the PPI carries the readouts.
    } else if (useCorners) {
      // Wide layout: framed corner data blocks strictly outside the bearing scale.
      const pad = 8 * dpr, bxPad = 6 * dpr, lh = 13.5 * dpr;
      ctx.textBaseline = 'alphabetic';
      // Top-left: range, rings, presentation.
      const tlW = 104 * dpr, tlH = 3 * lh + 8 * dpr;
      drawBox(pad, pad, tlW, tlH, dpr);
      ctx.textAlign = 'left';
      ctx.fillStyle = P.textHi; ctx.font = fonts.range;
      ctx.fillText(textCache.rangeStr, pad + bxPad, pad + lh + 1 * dpr);
      ctx.fillStyle = P.text; ctx.font = fonts.label;
      ctx.fillText(textCache.ringsStr, pad + bxPad, pad + 2 * lh + 2 * dpr);
      ctx.fillStyle = P.textDim;
      ctx.fillText(textCache.presStr, pad + bxPad, pad + 3 * lh + 2 * dpr);
      // Top-right: band, gain, sea and rain clutter controls.
      const trW = 78 * dpr, trH = 4 * lh + 8 * dpr;
      drawBox(W - pad - trW, pad, trW, trH, dpr);
      ctx.textAlign = 'right';
      ctx.fillStyle = P.textHi; ctx.font = fonts.band;
      ctx.fillText('X-BAND', W - pad - bxPad, pad + lh + 1 * dpr);
      ctx.fillStyle = P.text; ctx.font = fonts.label;
      ctx.fillText(textCache.gainStr, W - pad - bxPad, pad + 2 * lh + 2 * dpr);
      ctx.fillText(textCache.seaStr, W - pad - bxPad, pad + 3 * lh + 2 * dpr);
      ctx.fillText(textCache.rainStr, W - pad - bxPad, pad + 4 * lh + 2 * dpr);
      // Bottom-left: EBL / VRM readouts when active.
      if (state.ebl.on || state.vrm.on) {
        const rows = (state.ebl.on ? 1 : 0) + (state.vrm.on ? 1 : 0);
        const blW = 112 * dpr, blH = rows * lh + 8 * dpr;
        const blY = H - pad - blH;
        drawBox(pad, blY, blW, blH, dpr);
        ctx.textAlign = 'left';
        ctx.fillStyle = P.vrm; ctx.font = fonts.val;
        let y = blY + lh + 1 * dpr;
        if (state.ebl.on) { ctx.fillText(textCache.eblStr, pad + bxPad, y); y += lh; }
        if (state.vrm.on) ctx.fillText(textCache.vrmStr, pad + bxPad, y);
      }
      // Bottom-right: HDG / SOG.
      if (info.sensors) {
        const brW = 104 * dpr, brH = 2 * lh + 8 * dpr;
        const brY = H - pad - brH;
        drawBox(W - pad - brW, brY, brW, brH, dpr);
        ctx.textAlign = 'right';
        ctx.fillStyle = P.textHi; ctx.font = fonts.val;
        ctx.fillText(textCache.hdgStr, W - pad - bxPad, brY + lh + 1 * dpr);
        ctx.fillStyle = P.text;
        ctx.fillText(textCache.sogStr, W - pad - bxPad, brY + 2 * lh + 1 * dpr);
      }
    } else {
      // Compact layout: slim top & bottom readout strips outside the PPI and bearing scale.
      const pad = 6 * dpr, bxPad = 6 * dpr;
      const sh = STRIP_H * dpr, syTop = STRIP_PAD * dpr, sw = W - 2 * pad;
      const halfMax = Math.max(40 * dpr, sw * 0.5 - bxPad * 1.5);
      ctx.font = fonts.compact;
      ctx.textBaseline = 'middle';
      // Top strip: range/rings/presentation (left) and band/gain/sea/rain (right).
      drawBox(pad, syTop, sw, sh, dpr);
      const topMid = syTop + sh * 0.5;
      ctx.textAlign = 'left';
      ctx.fillStyle = P.textHi;
      ctx.fillText(textCache.compactTL, pad + bxPad, topMid, halfMax);
      ctx.textAlign = 'right';
      ctx.fillStyle = P.text;
      ctx.fillText(textCache.compactTR, pad + sw - bxPad, topMid, halfMax);
      // Bottom strip: EBL/VRM (left) and HDG/SOG (right).
      if (textCache.compactBL || info.sensors) {
        const syBot = H - STRIP_PAD * dpr - sh;
        drawBox(pad, syBot, sw, sh, dpr);
        const botMid = syBot + sh * 0.5;
        if (textCache.compactBL) {
          ctx.textAlign = 'left';
          ctx.fillStyle = P.vrm;
          ctx.fillText(textCache.compactBL, pad + bxPad, botMid, halfMax);
        }
        if (info.sensors) {
          ctx.textAlign = 'right';
          ctx.fillStyle = P.textHi;
          ctx.fillText(textCache.compactBR, pad + sw - bxPad, botMid, halfMax);
        }
      }
    }
    if (state.cursor) {
      const cxp = state.cursor[0] * dpr, cyp = state.cursor[1] * dpr;
      ctx.strokeStyle = P.heading; ctx.lineWidth = 1 * dpr;
      ctx.beginPath();
      ctx.moveTo(cxp - 9 * dpr, cyp); ctx.lineTo(cxp - 3 * dpr, cyp);
      ctx.moveTo(cxp + 3 * dpr, cyp); ctx.lineTo(cxp + 9 * dpr, cyp);
      ctx.moveTo(cxp, cyp - 9 * dpr); ctx.lineTo(cxp, cyp - 3 * dpr);
      ctx.moveTo(cxp, cyp + 3 * dpr); ctx.lineTo(cxp, cyp + 9 * dpr);
      ctx.stroke();
    }
  }

  /** Screen (CSS px) → {bearing, range} from own ship, or null outside the PPI. */
  function measure(x, y, own) {
    layout();
    const dpr = Math.min(2, (canvas.ownerDocument.defaultView ?? globalThis).devicePixelRatio || 1);
    const cx = canvas.width / 2 / dpr, cy = canvas.height / 2 / dpr, R = size / 2 / dpr;
    if (Math.hypot(x - cx, y - cy) > R) return null;
    const dx = x - cx - offPx(state.offCentre.x) / dpr, dy = cy + offPx(state.offCentre.y) / dpr - y;
    const r = Math.hypot(dx, dy);
    const rangeM = RADAR_RANGES[state.range].nm * NM;
    const up = upBearing(own);
    return { bearing: (Math.atan2(dx, dy) / RAD + up + 360) % 360, range: (r / R) * rangeM };
  }

  /** World (e, n) → screen (CSS px) on the PPI, for picking targets. */
  function screenOf(e, n, own) {
    layout();
    const dpr = Math.min(2, (canvas.ownerDocument.defaultView ?? globalThis).devicePixelRatio || 1);
    const cx = (canvas.width / 2 + offPx(state.offCentre.x)) / dpr, cy = (canvas.height / 2 + offPx(state.offCentre.y)) / dpr, R = size / 2 / dpr;
    const k = R / (RADAR_RANGES[state.range].nm * NM);
    const up = upBearing(own) * RAD, de = e - own.e, dn = n - own.n;
    return [cx + (de * Math.cos(up) - dn * Math.sin(up)) * k, cy - (de * Math.sin(up) + dn * Math.cos(up)) * k];
  }

  let wantOverlay = false;
  /** North-up echo picture for the chart overlay; null until switched on. */
  function overlay(own, on) {
    if (on && !wantOverlay) ov32?.fill(0);
    wantOverlay = !!on;
    if (!on || !ovImg) return null;
    octx.putImageData(ovImg, 0, 0);
    return { canvas: overlayCanvas, e: own.e, n: own.n, up: 0, rangeM: RADAR_RANGES[state.range].nm * NM };
  }

  return {
    state, update, draw, measure, screenOf, layout, overlay,
    /** Back to the settings a run starts with (the palette is the run's own). */
    // The palette and the layout's data column are the page's, not the exercise's: they survive a reset.
    reset() { held = false; const p = state.palette, dc = state.dataColumn; Object.assign(state, initial(), { palette: p, dataColumn: dc }); clearImage(); },
    setPalette(p) { state.palette = p; if (canvas.dataset) canvas.dataset.palette = p; setPalette(); clearImage(); },
    setRange(i) { state.range = Math.max(0, Math.min(RADAR_RANGES.length - 1, i)); clearImage(); },
    setPresentation(p, own) { state.presentation = p; if (p === 'C UP') lastPresent = { courseUp: own?.heading ?? 0 }; clearImage(); },
    clear: clearImage,
    /** Own ship `x`, `y` of the PPI's radius right of and below its centre, at most OFF_MAX from it. */
    setOffCentre(x, y) {
      const d = Math.hypot(x, y), f = d > OFF_MAX ? OFF_MAX / d : 1;
      state.offCentre = { x: x * f, y: y * f };
    },
    /** Off-centred for the longest view ahead of her: own ship as far down her heading line as she goes. */
    lookAhead(own) {
      const a = (own.heading - upBearing(own)) * RAD;
      state.offCentre = { x: -Math.sin(a) * OFF_MAX, y: Math.cos(a) * OFF_MAX };
    },
    /** The picture is being dragged (setOffCentre at every move), or is let go: near the centre she goes back to it. */
    hold(on) {
      held = !!on;
      if (!held && Math.hypot(state.offCentre.x, state.offCentre.y) < OFF_SNAP) state.offCentre = { x: 0, y: 0 };
    },
    /** The PPI's radius (CSS px). */
    get radius() { return size / 2 / Math.min(2, (canvas.ownerDocument.defaultView ?? globalThis).devicePixelRatio || 1); },
    /**
     * The session's frame has moved (js/rebase.js) by `de`, `dn` (m) where own ship is: the true trails
     * stay on the ground under her (a few metres off at the edge of the picture, where the frames' scales differ).
     */
    shiftGround(de, dn) { groundE -= de; groundN -= dn; },
    get sweep() { return sweep; },
    get lite() { return isLite; },
    set lite(v) { isLite = !!v; }
  };
}
