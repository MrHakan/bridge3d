/**
 * Wind and current as forces on her own ship (#135 step 3), on top of the steering model's
 * (js/colreg/sim-core.js) engine, rudder and set:
 *
 *   · the apparent wind (true wind less her own motion through the water) on her lateral and frontal
 *     areas above water, from her loading (js/keel.js: freeboard plus deck cargo or superstructure);
 *   · along her: a head wind takes way off her, a following wind adds a little;
 *   · across her: she sags to leeward until the hull's resistance to sideways motion (a lift term that
 *     grows with her way, and cross-flow drag) balances the wind's push, so she makes more leeway slow
 *     than at full speed, and most stopped;
 *   · a turning moment: the wind's push acts at the centre of her windage, the water's resistance at her
 *     pivot point (a quarter of her length forward with headway, aft with sternway). With the
 *     accommodation aft and way on, her stern blows off and her bow comes up into the wind; going astern,
 *     her stern seeks the wind. The helm or the autopilot has to hold her against it;
 *   · a current that differs along her length (a shear across a strait's stream) turns her with the
 *     water: the bow and the stern are set by different amounts.
 *
 * The coefficients are rounded exercise values of the usual shape for a merchant hull (wind force
 * coefficients after the published model-test families, hull terms of the order of MMG hull
 * derivatives); none is a particular ship's. Kept free of the DOM so node tests can run it.
 */
import { KN, PIVOT_AHEAD } from './colreg/sim-core.js';

const RAD = Math.PI / 180;
const RHO_AIR = 1.225, RHO_W = 1025;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export const WINDAGE_GUIDE = Object.freeze({
  /** Wind force coefficients: end-on (on the frontal area), beam-on (lateral area). */
  cx: 0.8,
  cy: 0.9,
  /** The centre of her windage from midships, as a share of L (+ forward): her freeboard along the whole
   *  length, then the accommodation aft (or a wheelhouse forward) pulls it its way. */
  centre: Object.freeze({ container: -0.05, tanker: -0.12, bulk: -0.12, lng: 0, coaster: -0.15, cruise: 0.05, ferry: 0, tug: 0.1, trawler: 0, pilot: 0.05, motorboat: 0 }),
  /** Hull resistance to sideways motion: a lift term per m/s of way (non-dimensional, like Y'v) and
   *  cross-flow drag. */
  yv: 0.3,
  cdLat: 0.9,
  /** Yaw damping: a lift term per m/s of way (like N'r) and cross-flow drag on her ends. */
  nr: 0.05,
  cdYaw: 0.9,
  /** Added mass across her, as a share of her mass. */
  addedLat: 0.8,
  /** The most the wind and the stream may turn her: a share of her rate of turn at full rudder, so the
   *  helm can always hold her, and never more than 1.5°/s. */
  rotShare: 0.25,
  rotMax: 1.5
});

/**
 * @param {{type: string, L: number, B: number}} spec
 * @param {{mean: number, D: number, disp: number, above: number}} keel her loading (js/keel.js)
 */
export function createWindage(spec, keel, guide = WINDAGE_GUIDE) {
  const L = spec.L, B = spec.B, T = keel.mean;
  const height = Math.max(1, keel.D - T + keel.above);
  const AL = L * height, AT = B * height;
  const m = keel.disp * 1000;
  const xw = (guide.centre[spec.type] ?? -0.1) * L;
  const st = { vLat: 0, rot: 0, fx: 0, fy: 0, n: 0, shear: 0, apparent: [0, 0] };
  return {
    state: st,
    areas: { lateral: AL, frontal: AT },
    /**
     * One step: wind from `env.windFrom` at `env.windKn`, the stream `env.current(e, n)`.
     * Changes her speed through the water, her rate of turn (as a shift of what the helm aims at, over
     * the steering model's yaw lag) and her drift over the ground; returns the state.
     * @param {{yawTau: number, rotMax: number}} hd her handling (js/colreg/sim-core.js `handlingOf`)
     * @param {{X: number, Y: number, N: number}|null} extra other forces on her, the MMG frame's (the tugs,
     *   js/tugs.js): along, across and turning about midships; their turn may take her up to her rate at
     *   full rudder
     */
    step(dt, own, env, hd = { yawTau: 10, rotMax: 1 }, extra = null) {
      const { U, sh, ch } = air(own, env);
      // About the pivot point (forward with headway, at midships stopped, aft with sternway).
      const way = clamp(U / (2 * KN), -1, 1), pivot = PIVOT_AHEAD * L * way;
      st.n = st.fy * (xw - pivot);
      if (extra) { st.fx += extra.X; st.fy += extra.Y; st.n += extra.N - extra.Y * pivot; }

      // Along: the wind's push on her mass (the engine's model settles her speed against it).
      own.speed += (st.fx / (1.05 * m)) * dt;

      // Across: wind against the hull's lift and cross-flow drag, integrated in small steps.
      const k = Math.max(1, Math.ceil(dt / 0.25)), h1 = dt / k, mLat = m * (1 + guide.addedLat);
      for (let i = 0; i < k; i++) {
        const drag = 0.5 * RHO_W * L * T * (guide.yv * Math.abs(U) + guide.cdLat * Math.abs(st.vLat)) * st.vLat;
        st.vLat += ((st.fy - drag) / mLat) * h1;
      }

      // Turning: the quasi-steady rate where yaw damping meets the moment.
      // N = (a·|U| + b·|r|)·r, a = ½ρ L³ T nr, b = ½ρ cd T L⁴/32 (cross-flow on her two ends).
      const a = 0.5 * RHO_W * L ** 3 * T * guide.nr * Math.abs(U) + 1e-9;
      const b = 0.5 * RHO_W * guide.cdYaw * T * L ** 4 / 32;
      const N = Math.abs(st.n);
      const r = ((-a + Math.sqrt(a * a + 4 * b * N)) / (2 * b)) * Math.sign(st.n);
      const shear = shearOf(own, env, sh, ch);
      const most = extra ? (hd.rotMax ?? 1) : Math.min(guide.rotMax, guide.rotShare * (hd.rotMax ?? 1));
      st.rot = clamp((r + shear) / RAD, -most, most);
      own.rot += st.rot * (1 - Math.exp(-dt / Math.max(1e-6, hd.yawTau ?? 10)));

      // Her sag to leeward over the ground, with the steering model's drift (so COG, SOG and the log see it).
      const de = ch * st.vLat, dn = -sh * st.vLat;
      own.e += de * dt; own.n += dn * dt;
      const drift = own.drift ?? (own.drift = [0, 0]);
      drift[0] += de; drift[1] += dn;
      return st;
    },

    /**
     * The same wind and stream as forces for the MMG model (js/mmg.js): along X and across Y (N) and the
     * turning moment about midships N (N·m), and the stream's shear (rad/s, the rate the water turns her
     * at). Her sway through the water is the MMG model's own `sway` (m/s, + to starboard).
     */
    forces(own, env, sway = 0) {
      st.vLat = sway;
      const { sh, ch } = air(own, env);
      st.n = st.fy * xw;
      st.rot = 0;
      return { X: st.fx, Y: st.fy, N: st.n, shear: shearOf(own, env, sh, ch) };
    }
  };

  /** The apparent wind on her and its forces (st.fx, st.fy, st.apparent). */
  function air(own, env) {
    const h = own.heading * RAD, sh = Math.sin(h), ch = Math.cos(h);
    const U = own.speed;
    // Her velocity through the water, east/north: way ahead plus her sag to starboard.
    const ve = sh * U + ch * st.vLat, vn = ch * U - sh * st.vLat;
    const to = ((env.windFrom ?? 0) + 180) * RAD, W = (env.windKn ?? 0) * KN;
    const ae = Math.sin(to) * W - ve, an = Math.cos(to) * W - vn;
    // The air over her deck along (+ from astern) and across (+ towards starboard) her.
    const ua = ae * sh + an * ch, va = ae * ch - an * sh;
    const q = 0.5 * RHO_AIR * (ua * ua + va * va);
    const gamma = Math.atan2(-va, -ua);   // where the apparent wind comes from, off the bow (+ starboard)
    st.apparent[0] = Math.hypot(ua, va) / KN; st.apparent[1] = ((gamma / RAD) + 360) % 360;
    st.fx = -guide.cx * Math.cos(gamma) * q * AT;
    st.fy = -guide.cy * Math.sin(gamma) * q * AL;
    return { U, sh, ch };
  }

  /** The stream's shear: the bow and the stern set across her by different amounts (rad/s). */
  function shearOf(own, env, sh, ch) {
    let shear = 0;
    if (env.current) {
      const [fe, fn] = env.current(own.e + sh * L / 2, own.n + ch * L / 2);
      const [ae2, an2] = env.current(own.e - sh * L / 2, own.n - ch * L / 2);
      shear = ((fe * ch - fn * sh) - (ae2 * ch - an2 * sh)) / L;
    }
    st.shear = shear / RAD;
    return shear;
  }
}
