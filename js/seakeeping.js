/**
 * Her own ship's motion on the rendered sea: the four wave components the water draws (js/sea-waves.js,
 * as js/mob3d.js rides them), sampled along her length and across her beam.
 *
 *   · heave – the mean height of the sea under her: a long ship rides through waves shorter than she is.
 *   · pitch – the sea's slope along her, fitted over her length.
 *   · roll  – a damped oscillator at her natural period (js/keel.js `rollPeriod`) driven by the sea's
 *             slope across her: near her period the waves build it up, far from it they hardly do.
 *
 * Angles are in radians in the 3D holder's sense: pitch positive bow down, roll positive port side up.
 * Kept free of the DOM so node tests can run it.
 */

import { SEA_WAVES, seaHeight } from './sea-waves.js';

export { SEA_WAVES, seaHeight };

const TAU = Math.PI * 2;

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

/** With GM modulation, allow the light damping of a ship prone to parametric rolling. The
 * quadratic term still checks her as the rolls build. Exercise estimates, not a stability limit. */
const VARIABLE_GM = Object.freeze({ ...SEAKEEPING_GUIDE, zeta: 0.065, quad: 1.5, rollMax: 0.56, pitchMax: 0.2 });

/**
 * A session supplies its own wave set and free-surface-corrected GM (m). The oscillator runs on
 * simulation time, even without a window. A sea without GM keeps the constant-stiffness model.
 */
export function createSeakeeping({ L, B, rollT, gm, immersion, waves = SEA_WAVES, guide = gm > 0 ? VARIABLE_GM : SEAKEEPING_GUIDE }) {
  const wn = TAU / Math.max(1, rollT);
  const m = { heave: 0, pitch: 0, roll: 0, rate: 0, stiffness: 1 };
  const height = (x, z, t, chop, lite) => seaHeight(x, z, t, chop, lite, waves);
  let lastT = null;
  // Hydrostatic spring ρg·waterplane area, mass ρ·volume plus an estimated half-beam
  // of entrained water. Use the same distributed spring for pitch. Without this lag a
  // short hull follows every slope exactly and the screw and forefoot can never lift out.
  const vertical = immersion > 0 ? Math.sqrt(9.81 / (immersion + B / 2)) : 0;
  let heaveRate = 0, pitchRate = 0;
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
      for (let i = 0; i < guide.along.length; i++) {
        const s = guide.along[i] * L, h = height(x + fx * s, z + fz * s, t, chop, lite);
        sum += h; slope += s * h; count++;
      }
      let port = 0, stbd = 0;
      for (let i = 0; i < guide.across.length; i++) {
        const c = guide.across[i], h = height(x + px * c * B, z + pz * c * B, t, chop, lite);
        sum += h; count++;
        if (c > 0) port = h; else stbd = h;
      }
      const heave = sum / count;
      // Bow up (the sea higher forward) is a negative x rotation.
      const pitch = Math.max(-guide.pitchMax, Math.min(guide.pitchMax, -Math.atan(slope / along2)));
      if (!vertical || !dt) { m.heave = heave; m.pitch = pitch; }
      // Mathieu oscillator: the crest amidships narrows the immersed ends and reduces GM. Use the
      // longitudinal part of each wave, strongest at one ship length (Circ.1228 §3.1.2: 0.6–2.3 L).
      // The shape of the taper, GM change per metre and damping are training estimates, not IMO data.
      let loss = 0;
      if (gm > 0) for (let i = 0; i < waves.length; i++) {
        const w = waves[i], along = w.dx * fx + w.dz * fz, ratio = w.len / L;
        const match = Math.max(0, Math.min((ratio - 0.6) / 0.4, (2.3 - ratio) / 1.3));
        loss += match * along * along * w.amp * chop * Math.sin(w.k * (w.dx * x + w.dz * z) + t * w.w);
      }
      m.stiffness = gm > 0 ? 1 - Math.max(-0.72, Math.min(0.72, 0.34 * loss / gm)) : 1;
      const target = Math.atan((port - stbd) / Math.max(1, B));
      const steps = Math.max(1, Math.ceil(dt / 0.05)), h = dt / steps;
      for (let i = 0; i < steps; i++) {
        if (vertical) {
          heaveRate += h * vertical * (vertical * (heave - m.heave) - 1.2 * heaveRate);
          pitchRate += h * vertical * (vertical * (pitch - m.pitch) - 1.2 * pitchRate);
          m.heave += h * heaveRate;
          m.pitch += h * pitchRate;
        }
        const acc = wn * wn * (target - m.stiffness * m.roll) - 2 * guide.zeta * wn * m.rate - guide.quad * Math.abs(m.rate) * m.rate;
        m.rate += acc * h;
        m.roll += m.rate * h;
      }
      if (Math.abs(m.roll) > guide.rollMax) { m.roll = Math.sign(m.roll) * guide.rollMax; m.rate = 0; }
      return m;
    }
  };
}
