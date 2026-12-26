/* The sea's wave components (#135 step 5): one live set that the water's shader (js/colreg/scene.js
   `uWaves`), her own motion (js/seakeeping.js), the floats and buoys (js/gear3d.js, js/mob3d.js) and the
   rain's veil and spray (js/weather3d.js) all ride, so what she does is what the sea shows.

   A session's sea comes from the wind (`seaSpectrum`): a Pierson–Moskowitz spectrum for the wind speed
   gives the significant height and the peak period of a fully developed sea, cut into four bands of equal
   energy (one component each, longest first, so Lite FX's two are the longest), spread about the wind's
   direction. Components too short for the water's grid are lengthened, their height kept. Until a
   session sets one, the set is the water's own four swells. No DOM. */

const TAU = Math.PI * 2;
const G = 9.81;
const KN = 1852 / 3600;
const RAD = Math.PI / 180;

/** The two open-sea winds above rough (kn). */
export const GALE = 35, STORM = 48;

/** The water's own four swells (js/colreg/scene.js): direction (world x, z), amplitude (m at chop 1), wavelength (m). */
export const CLASSIC_WAVES = Object.freeze([
  [1.0, 0.25, 0.62, 118],
  [0.7, -0.7, 0.34, 67],
  [-0.35, 0.9, 0.19, 41],
  [0.15, 1.0, 0.09, 23]
]);

export const SPECTRUM_GUIDE = Object.freeze({
  /** Wind at 19.5 m over the 10 m wind (a neutral log profile). */
  u195: 1.026,
  /** The bands' directions off the wind (deg, + clockwise): the longest along it, the shorter spread wider. */
  spread: Object.freeze([0, 18, -24, 32]),
  /** The shortest wavelength drawn (m): shorter, the water's grid (its cells grow with range) draws rings
   *  of moiré instead of waves; the fragment shader's ripples carry the short sea. */
  minLen: 30,
  /** The steepest a component may be drawn (2a/λ): a sea steeper than ~1/7 breaks. */
  steepMax: 0.08
});

export const waveVector = ([dx, dz, amp, len]) => {
  const m = Math.hypot(dx, dz) || 1, k = TAU / len;
  return { dx: dx / m, dz: dz / m, amp, len, k, w: Math.sqrt(G * k) };
};

/** The live set: four components {dx, dz, amp, len, k, w}, changed in place (`setSeaWaves`). */
export const SEA_WAVES = CLASSIC_WAVES.map(waveVector);

/** Puts a new set of four [dx, dz, amp, len] in place (no allocation for the frame code that reads them). */
export function setSeaWaves(list) {
  for (let i = 0; i < SEA_WAVES.length; i++) Object.assign(SEA_WAVES[i], waveVector(list[i] ?? CLASSIC_WAVES[i]));
  return SEA_WAVES;
}

/** The significant wave height (m) of a fully developed sea in this wind (Pierson–Moskowitz: 0.21·U²/g). */
export const pmHs = (windKn, guide = SPECTRUM_GUIDE) => 0.21 * (windKn * KN * guide.u195) ** 2 / G;
/** Its peak period (s): ωp = 0.877·g/U. */
export const pmPeakPeriod = (windKn, guide = SPECTRUM_GUIDE) => (TAU * windKn * KN * guide.u195) / (0.877 * G);

/**
 * The sea for a wind from `windFrom` (deg true) at `windKn`: four components, longest first, as
 * {east, north, amp, len, omega}, the direction being the way the crests come from. `scale` multiplies
 * the height (a sheltered area's sea, js/sim.js's chop against the open sea's).
 */
export function seaSpectrum({ windKn, windFrom, scale = 1, guide = SPECTRUM_GUIDE }) {
  const hs = pmHs(windKn, guide) * scale, wp = TAU / Math.max(0.5, pmPeakPeriod(windKn, guide));
  // PM's cumulative energy is exp(−1.25·(ωp/ω)⁴): four bands of equal energy, each at its median.
  const a = (hs / 4) * Math.SQRT1_2;   // m0/4 a band: a = √(2·m0/4), m0 = (Hs/4)²
  return [0.125, 0.375, 0.625, 0.875].map((F, i) => {
    const omega = wp * (1.25 / -Math.log(F)) ** 0.25;
    // Too short to draw: lengthened to the shortest the grid holds (still longest first), its height kept.
    const len = Math.max(TAU * G / (omega * omega), guide.minLen * (1 + 0.25 * (3 - i)));
    const amp = Math.min(a, guide.steepMax * len / 2);
    const from = (windFrom + guide.spread[i]) * RAD;
    return { east: Math.sin(from), north: Math.cos(from), amp, len, omega };
  });
}

/**
 * The spectrum as the water's uniforms: [dx, dz, amp at chop 1, len] in world axes (x west, z north:
 * js/view3d.js `worldX`/`worldZ`), with `chop` the sea's own (the shader multiplies by it).
 * The shader's phase k·(d·x) + ω·t runs the crests towards −d, so d points where they come from.
 */
export const spectrumWaves = (spectrum, chop) => spectrum.map((c) => [-c.east, c.north, c.amp / Math.max(0.05, chop), c.len]);

/** The significant height (m) of a set of components at a chop: 4·√(Σ a²/2). */
export const setHs = (waves, chop = 1, lite = false) => 4 * Math.sqrt(waves.slice(0, lite ? 2 : 4).reduce((s, w) => s + (w.amp * chop) ** 2 / 2, 0));

/** The rendered sea's height (m) at world (x, z) at scene time t; Lite FX draws the first two components only. */
export function seaHeight(x, z, t, chop, lite = false, waves = SEA_WAVES) {
  let h = 0;
  const n = lite ? Math.min(2, waves.length) : waves.length;
  for (let i = 0; i < n; i++) {
    const w = waves[i];
    h += w.amp * chop * Math.sin(w.k * (w.dx * x + w.dz * z) + t * w.w);
  }
  return h;
}

/**
 * How a hull rides the long waves as they are drawn, at world (x, z) with her bow towards (fx, fz): she takes the
 * mean of each over her length and beam, so a long ship lies still in what a boat climbs. `fade(len)` is how much of
 * a wave is drawn there. For the traffic in the window, which has no motion of its own in the simulation.
 * @returns {object} `out` {heave (m), pitch, roll (rad, as js/seakeeping.js has them)}
 */
export function rideWaves(out, x, z, fx, fz, L, B, t, chop, fade, waves = SEA_WAVES) {
  let h = 0, ahead = 0, port = 0;
  for (let i = 0; i < waves.length; i++) {
    const w = waves[i], a = w.dx * fx + w.dz * fz, p = w.dx * fz - w.dz * fx;
    const amp = w.amp * chop * fade(w.len) * mean((w.k * L * a) / 2) * mean((w.k * B * p) / 2);
    const phase = w.k * (w.dx * x + w.dz * z) + t * w.w, c = amp * w.k * Math.cos(phase);
    h += amp * Math.sin(phase); ahead += c * a; port += c * p;
  }
  out.heave = h; out.pitch = -Math.atan(ahead); out.roll = Math.atan(port);
  return out;
}
/** The mean of a sine over ± x of its phase about any point, as a share of its height there. */
const mean = (x) => { const v = Math.abs(x); return v < 1e-3 ? 1 : v >= Math.PI ? 0 : Math.sin(v) / v; };

/** The same in GLSL, on `uniform vec4 uSeaWaves[4]` (dir.xy, amp, len) kept equal to SEA_WAVES. */
export const SEA_WAVES_GLSL = /* glsl */`
  uniform vec4 uSeaWaves[4];
  float seaWaveHeight(vec2 xz, vec2 camXZ, float t, float chop, float isLite) {
    float fadeAmp = 1.0 - smoothstep(651.0, 1050.0, length(xz - camXZ));
    if (fadeAmp <= 0.001 || chop <= 0.001) return 0.0;
    float h = 0.0;
    for (int i = 0; i < 4; i++) {
      if (isLite > 0.5 && i >= 2) break;
      vec2 d = normalize(uSeaWaves[i].xy);
      float k = 6.2831853 / uSeaWaves[i].w;
      h += (uSeaWaves[i].z * chop * fadeAmp) * sin(k * dot(d, xz) + t * sqrt(9.81 * k));
    }
    return h;
  }
`;

/** Copies SEA_WAVES into four THREE.Vector4 (a material's `uSeaWaves`, or the water's `uWaves`). */
export function syncWaveVectors(vectors) {
  for (let i = 0; i < 4; i++) { const w = SEA_WAVES[i]; vectors[i].set(w.dx, w.dz, w.amp, w.len); }
  return vectors;
}
