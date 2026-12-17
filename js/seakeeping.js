/**
 * Her own ship's motion on the rendered sea: the four wave components of js/colreg/scene.js's water
 * (as js/mob3d.js rides them), sampled along her length and across her beam.
 *
 *   · heave – the mean height of the sea under her: a long ship rides through waves shorter than she is.
 *   · pitch – the sea's slope along her, fitted over her length.
 *   · roll  – a damped oscillator at her natural period (js/keel.js `rollPeriod`) driven by the sea's
 *             slope across her: near her period the waves build it up, far from it they hardly do.
 *
 * Angles are in radians in the 3D holder's sense: pitch positive bow down, roll positive port side up.
 * Kept free of the DOM so node tests can run it.
 */

const TAU = Math.PI * 2;
const G = 9.81;

/** js/colreg/scene.js's `uWaves`: direction (x, z), amplitude (m at chop 1), wavelength (m). */
export const SEA_WAVES = Object.freeze([
  [1.0, 0.25, 0.62, 118],
  [0.7, -0.7, 0.34, 67],
  [-0.35, 0.9, 0.19, 41],
  [0.15, 1.0, 0.09, 23]
].map(([dx, dz, amp, len]) => {
  const m = Math.hypot(dx, dz), k = TAU / len;
  return Object.freeze({ dx: dx / m, dz: dz / m, amp, k, w: Math.sqrt(G * k) });
}));

export const SEAKEEPING_GUIDE = Object.freeze({
  /** Roll damping: linear, as a share of critical, and quadratic (bilge keels and eddies, per rad), which
   *  holds down the big rolls a resonant sea would build. */
  zeta: 0.12,
  quad: 3,
  /** The most she rolls or pitches (rad): past this the picture is no use to anyone. */
  rollMax: 0.3,
  pitchMax: 0.12,
  /** Points sampled along her length (from aft to forward, as shares of L) and across her beam. */
  along: Object.freeze([-0.45, -0.225, 0, 0.225, 0.45]),
  across: Object.freeze([-0.5, 0.5])
});

/** The rendered sea's height (m) at world (x, z) at scene time t; Lite FX draws the first two swells only. */
export function seaHeight(x, z, t, chop, lite = false) {
  let h = 0;
  const n = lite ? 2 : 4;
  for (let i = 0; i < n; i++) {
    const w = SEA_WAVES[i];
    h += w.amp * chop * Math.sin(w.k * (w.dx * x + w.dz * z) + t * w.w);
  }
  return h;
}

/**
 * @param {{L: number, B: number, rollT: number, guide?: typeof SEAKEEPING_GUIDE}} o her length and beam (m)
 *   and natural roll period (s)
 */
export function createSeakeeping({ L, B, rollT, guide = SEAKEEPING_GUIDE }) {
  const wn = TAU / Math.max(1, rollT);
  const m = { heave: 0, pitch: 0, roll: 0, rate: 0 };
  let lastT = null;
  let along2 = 0;
  for (const a of guide.along) along2 += (a * L) ** 2;
  return {
    get state() { return m; },
    /**
     * Her motion now at world (x, z), her bow towards world (fx, fz) (a unit vector), at scene time t
     * (the water's clock: the roll keeps the sea's time, whatever the simulator's warp).
     * @returns {{heave: number, pitch: number, roll: number}}
     */
    step(x, z, fx, fz, t, chop, lite = false) {
      const dt = lastT === null ? 0 : Math.max(0, Math.min(0.25, t - lastT));
      lastT = t;
      if (!(chop > 0.001)) { m.heave = 0; m.pitch = 0; }
      // Port, in the holder's sense: her bow +z and up +y put port at +x (here, the bow turned to fx, fz).
      const px = fz, pz = -fx;
      let sum = 0, slope = 0, count = 0;
      for (const a of guide.along) {
        const s = a * L, h = seaHeight(x + fx * s, z + fz * s, t, chop, lite);
        sum += h; slope += s * h; count++;
      }
      let port = 0, stbd = 0;
      for (const c of guide.across) {
        const h = seaHeight(x + px * c * B, z + pz * c * B, t, chop, lite);
        sum += h; count++;
        if (c > 0) port = h; else stbd = h;
      }
      if (chop > 0.001) {
        m.heave = sum / count;
        // Bow up (the sea higher forward) is a negative x rotation.
        m.pitch = Math.max(-guide.pitchMax, Math.min(guide.pitchMax, -Math.atan(slope / along2)));
      }
      // Roll: towards the sea's slope across her, at her own period, damped.
      const target = Math.atan((port - stbd) / Math.max(1, B));
      const steps = Math.max(1, Math.ceil(dt / 0.05)), h = dt / steps;
      for (let i = 0; i < steps; i++) {
        const acc = wn * wn * (target - m.roll) - 2 * guide.zeta * wn * m.rate - guide.quad * Math.abs(m.rate) * m.rate;
        m.rate += acc * h;
        m.roll += m.rate * h;
      }
      if (Math.abs(m.roll) > guide.rollMax) { m.roll = Math.sign(m.roll) * guide.rollMax; m.rate = 0; }
      return m;
    }
  };
}
