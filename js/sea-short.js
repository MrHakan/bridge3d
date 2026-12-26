/* The short sea of Full FX: the waves between the four long ones that move the ships (js/sea-waves.js) and the
   ripples, some 170 of them from the same Pierson–Moskowitz spectrum, in three bands of length. Each band repeats
   on a square tile (every wave has a whole number of crests along its sides), so that js/sea3d.js works the band out
   once a frame into a texture and lays it over the sea.

   They are for the eye alone: no ship, no result and nothing in the simulation feels them. What floats and is drawn
   small (a person, a raft, a buoy, a net's floats) is put on them by `shortSea`, the same sum worked out here.
   No DOM, no THREE. */

import { pmPeakPeriod, seaSpectrum } from './sea-waves.js';

const TAU = Math.PI * 2;
const G = 9.81;
const KN = 1852 / 3600;
const RAD = Math.PI / 180;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export const SHORT_GUIDE = Object.freeze({
  /** Phillips' constant, as Pierson and Moskowitz have it. */
  alpha: 0.0081,
  /** The bands: the tile's side (m), its waves' longest and shortest (m), how many are drawn, how closely they keep
   *  to the wind (the power of the cosine), how far their crests are drawn together. The sides share no factor. */
  bands: Object.freeze([
    Object.freeze({ tile: 613, from: 80, to: 14, count: 64, keep: 3, choppy: 1.35 }),
    Object.freeze({ tile: 89, from: 14, to: 2.2, count: 64, keep: 2, choppy: 1.2 }),
    Object.freeze({ tile: 13.7, from: 2.2, to: 0.3, count: 48, keep: 1.4, choppy: 0.9 })
  ]),
  /** Each band's waves are picked from this many lengths by this many directions round the whole compass, so that a
   *  wind that veers brings them up and lets them down, and none jumps. */
  rings: 12, sectors: 16,
  /** Texels along a tile's side. */
  size: 256,
  /** They begin at this share of the shortest long wave's length: what is longer, the long ones carry already. */
  under: 0.85,
  /** The share of the sea's slope (Cox and Munk) that the bands make up; the rest is too small to draw. */
  slopeShare: 0.62,
  /** The drawn grid (js/sea3d.js `seaGrid`): cells from its middle to each level's edge, each level's twice the last's. */
  half: 40,
  /** The longest band goes flat between these (m from the eye): there its waves are less than a pixel high. */
  fade: Object.freeze([900, 2000]),
  /** What floats goes by the highest waves of this length (m) and more, this many of them; by the first `farWaves`
   *  alone beyond `nearM` from the eye. A net's floats are hundreds. */
  floatLen: 6, floatWaves: 40, farWaves: 12, nearM: 300
});

/** The sea's mean square slope in this wind (Cox & Munk 1954, a clean surface), both ways together. */
export const meanSquareSlope = (windKn) => 0.003 + 0.00512 * windKn * KN;

/** The share of the sea under breaking crests and what they leave (Monahan & O'Muircheartaigh 1980): 0.5 % in 16 kn, 21 % in 48. */
export const whitecapShare = (windKn) => Math.min(0.3, 3.84e-6 * (windKn * KN) ** 3.41);

/** How many standard deviations out the share `p` of a normal distribution's tail begins (Abramowitz & Stegun 26.2.23). */
export function tailAt(p) {
  const q = clamp(p, 1e-9, 0.5), t = Math.sqrt(-2 * Math.log(q));
  return t - (2.515517 + 0.802853 * t + 0.010328 * t * t) / (1 + 1.432788 * t + 0.189269 * t * t + 0.001308 * t ** 3);
}

/** The waves a band may draw: whole crests along its tile, over its lengths and all directions. The same every time. */
function candidates(band, guide, seed) {
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const waves = [], taken = new Set(), step = Math.log(band.from / band.to) / guide.rings;
  for (let r = 0; r < guide.rings; r++) {
    for (let s = 0; s < guide.sectors; s++) {
      for (let tries = 0; tries < 8; tries++) {
        const crests = band.tile / (band.from * Math.exp(-step * (r + rnd())));
        const a = ((s + rnd()) / guide.sectors) * TAU;
        const nx = Math.round(crests * Math.cos(a)), nz = Math.round(crests * Math.sin(a)), key = nx * 4096 + nz;
        const len = band.tile / Math.hypot(nx, nz);
        if (taken.has(key) || !(len <= band.from * 1.05)) continue;
        taken.add(key);
        const k = TAU / len;
        waves.push({ kx: (TAU * nx) / band.tile, kz: (TAU * nz) / band.tile, k, len, w: Math.sqrt(G * k), phase: rnd() * TAU, ring: r, amp: 0 });
        break;
      }
    }
  }
  return { waves, step };
}

/**
 * The live short sea. `set` works its heights out for a wind; `bands[i].drawn` are then the waves a band draws (the
 * first `n` of them), and `foamAt` the crowding of its crests (1 none, 0 they meet) at which they break.
 */
export function createShortSea(guide = SHORT_GUIDE) {
  const bands = guide.bands.map((band, i) => {
    const { waves, step } = candidates(band, guide, 0x5ea + 977 * i);
    return { ...band, waves, step, drawn: waves.slice(), n: 0, slope: 0, height: 0, foamAt: -1, foamWidth: 0.1 };
  });
  // Those that move what floats, highest first, one after another: kx, kz, k, ω, phase, height, crowding.
  const floats = new Float64Array(guide.floatWaves * 7);
  const weight = new Float64Array(guide.rings);
  const byHeight = (a, b) => b.amp - a.amp;
  const sea = {
    bands, floats, floatCount: 0, windKn: NaN, windFrom: NaN, slope: 0,
    /** The slopes too small for any band (mean square, both ways together). */
    rest: 0,
    /** The sea in this wind (kn, from °true). Only a change of either does any work. */
    set(windKn, windFrom) {
      if (windKn === sea.windKn && windFrom === sea.windFrom) return false;
      sea.windKn = windKn; sea.windFrom = windFrom;
      // Towards where the wind comes from, in the scene's axes (x west, z north): sin(k·x + ωt) runs the other way.
      const dx = -Math.sin(windFrom * RAD), dz = Math.cos(windFrom * RAD);
      const wp = TAU / Math.max(0.5, pmPeakPeriod(Math.max(1, windKn))), kp = (wp * wp) / G;
      // What the spectrum gives the bands falls short of the slopes measured in a strong wind: the shorter the more.
      const drawn = (guide.alpha / 2) * Math.log(guide.bands[0].from / guide.bands.at(-1).to);
      const lift = Math.max(1, (guide.slopeShare * meanSquareSlope(windKn)) / drawn);
      const longest = guide.under * Math.min(...seaSpectrum({ windKn, windFrom }).map((w) => w.len));
      sea.slope = 0;
      for (let b = 0; b < bands.length; b++) {
        const band = bands[b], gain = b ? lift : lift ** 0.8;
        weight.fill(0);
        for (const w of band.waves) {
          const c = (w.kx * dx + w.kz * dz) / w.k;
          w.amp = c > 0 ? c ** band.keep : 0;
          weight[w.ring] += w.amp;
        }
        for (const w of band.waves) {
          if (!w.amp) continue;
          // The energy about its length, S(k)·k·Δln k, shared among its ring's by their direction: a²/2.
          const e = (guide.alpha / (2 * w.k * w.k)) * Math.exp(-1.25 * (kp / w.k) ** 2 - (w.len / longest) ** 6) * band.step * gain;
          w.amp = Math.sqrt((2 * e * w.amp) / weight[w.ring]);
        }
        band.drawn.sort(byHeight);
        band.n = 0; band.slope = 0; band.height = 0;
        // The first one left out is the measure of the last ones in: they come up from nothing as the wind veers.
        const floor = band.drawn[band.count]?.amp ?? 0;
        while (band.n < band.count && band.drawn[band.n]?.amp > Math.max(1e-6, floor * 1.001)) {
          const w = band.drawn[band.n++];
          if (floor > 0) w.amp *= smooth(1, 1.5, w.amp / floor);
          band.slope += (w.amp * w.k) ** 2 / 2;
          band.height += w.amp ** 2 / 2;
        }
        sea.slope += band.slope;
        band.height = Math.sqrt(band.height);
        // Its crests' crowding is spread about 1 by the slopes' own deviation: they break where it falls below what
        // the wind's share of whitecaps leaves. What breaks lasts longer than the breaking, so less breaks at once.
        const spread = band.choppy * Math.sqrt(band.slope);
        band.foamAt = 1 - spread * tailAt(Math.min(0.1, 0.5 * whitecapShare(windKn) ** 0.8));
        band.foamWidth = Math.max(0.02, spread * 0.55);
      }
      sea.rest = Math.max(0.004, meanSquareSlope(windKn) - sea.slope);
      const long = bands.flatMap((band) => band.drawn.slice(0, band.n).filter((w) => w.len >= guide.floatLen).map((w) => ({ ...w, choppy: band.choppy })));
      long.sort(byHeight);
      sea.floatCount = Math.min(long.length, guide.floatWaves);
      for (let i = 0; i < sea.floatCount; i++) {
        const w = long[i];
        floats.set([w.kx, w.kz, w.k, w.w, w.phase, w.amp, w.choppy], i * 7);
      }
      return true;
    }
  };
  return sea;
}

/** The one the window draws (js/sea3d.js) and what floats rides on. */
export const SHORT_SEA = createShortSea();

/**
 * Whether the new sea is what is drawn (Full FX), and so what floats is put on it: off, the sea is the four long
 * waves on a coarse grid, as in Lite FX. `hull` is her own, about which the short waves are held down when she is
 * small, so that none stands in her cockpit.
 */
export const SEA_DRAWN = { fine: false, reach: 5400, cell: 2.34375, hull: { x: 0, z: 0, fx: 0, fz: 1, a: 1, b: 1, keep: 1 } };

/** The grid's cell (m) at a distance from the eye, at the most: it doubles with the distance (js/sea3d.js `seaGrid`). */
export const cellAt = (dist) => Math.max(SEA_DRAWN.cell, (2 * dist) / SHORT_GUIDE.half);

/** A long wave is followed out to this many of its lengths: past it the grid has too few points to it. */
export const LONG_REACH = 8;
/** How much of a long wave is drawn at a distance. */
export function longFade(len, dist, reach = SEA_DRAWN.reach) {
  const end = Math.min(reach, LONG_REACH * len);
  return 1 - smooth(end * 0.62, end, dist);
}

/** How much of the short waves there is at (x, z) beside her own hull: `keep` along it, all of them a hull's length off. */
export function hullCalm(x, z, hull = SEA_DRAWN.hull) {
  if (hull.keep >= 1) return 1;
  const dx = x - hull.x, dz = z - hull.z;
  const r = Math.hypot((dx * hull.fx + dz * hull.fz) / hull.a, (dx * hull.fz - dz * hull.fx) / hull.b);
  return hull.keep + (1 - hull.keep) * smooth(0.8, 2.2, r);
}

const sinc = (x) => (x < 1e-3 ? 1 : x >= 1 ? 0 : Math.sin(Math.PI * x) / (Math.PI * x));

/**
 * Adds the short waves at world (x, z) at the water's time t, `dist` from the eye, to `out` {h, dhdx, dhdz}. Their
 * crests are drawn together sideways, so the point of the sea that stands at (x, z) is looked for first.
 */
export function shortSea(x, z, t, dist, out, sea = SHORT_SEA) {
  const share = (1 - smooth(SHORT_GUIDE.fade[0], SHORT_GUIDE.fade[1], dist)) * hullCalm(x, z);
  const near = dist < SHORT_GUIDE.nearM, n = near ? sea.floatCount : Math.min(sea.floatCount, SHORT_GUIDE.farWaves);
  const f = sea.floats, cell = cellAt(dist), passes = near ? 3 : 1;
  if (share < 0.01 || !n) return out;
  let px = x, pz = z, h = 0, sx = 0, sz = 0;
  for (let pass = 0; pass < passes; pass++) {
    let ox = 0, oz = 0;
    h = 0; sx = 0; sz = 0;
    for (let i = 0, j = 0; i < n; i++, j += 7) {
      const k = f[j + 2], seen = sinc((cell * k) / TAU);
      if (seen <= 0) continue;
      const a = f[j + 5] * share * seen, p = f[j] * px + f[j + 1] * pz + f[j + 3] * t + f[j + 4];
      const s = a * Math.sin(p), c = a * Math.cos(p);
      h += s; sx += c * f[j]; sz += c * f[j + 1];
      ox += (c * f[j + 6] * f[j]) / k; oz += (c * f[j + 6] * f[j + 1]) / k;
    }
    if (pass < passes - 1) { px = x - ox; pz = z - oz; }
  }
  out.h += h; out.dhdx += sx; out.dhdz += sz;
  return out;
}
