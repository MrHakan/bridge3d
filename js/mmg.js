/* Her own ship's hull, screw and rudder as a 3-DOF MMG model (#135 step 2), for ships of MMG_MIN_L and
   over; small craft and the traffic keep the steering model in js/colreg/sim-core.js (`stepOwnShip`).

   Yasukawa & Yoshimura (2015), "Introduction of MMG standard method for ship maneuvering predictions",
   J Mar Sci Technol 20:37–52 (doi:10.1007/s00773-014-0293-y): surge, sway and yaw at midships, with the
   hull's forces from polynomial derivatives, the screw's thrust from its open-water curve and wake, and
   the rudder's normal force from the water reaching it (her way, and the screw race behind a turning
   screw). The coefficients are the paper's KVLCC2 set (a full tanker); her own particulars (length, beam,
   draught and block coefficient from her loading) scale the mass, the added masses and the linear hull
   derivatives (the latter after Kijima et al. 1990's regressions, as ratios to the KVLCC2), so a slender
   container ship turns wider and answers the helm quicker than a full tanker. In shoal water the depth
   under her changes the hull derivatives, added masses and resistance (#158).

   What it gives that the steering model does not: a drift angle in the turn (her stern swings out and the
   pivot point comes forward of itself), the speed lost in a hard turn from the hull's own drag, a kick
   ahead that steers her from rest by the screw race, a rudder that grips less as she slows and less still
   with the engine stopped, and the yaw checking that a counter-helm needs.

   Same contract as `stepOwnShip`: the rudder slews to the helm, the engine follows the telegraph (and
   stops and waits to run the other way), and it sets speed (her way through the water), rot (deg/s),
   heading, drift (sway, leeway at anchor and current over the ground) and position. Bank effect, the bow
   thruster and the walk of a single screw going astern act on her as forces. */

import { KN, RUDDER_MAX, telegraphEntry, rudderRate, handlingOf, bankProximity, BANK_SHEER, BANK_SUCTION, LEEWAY } from './colreg/sim-core.js';

const RAD = Math.PI / 180;
const RHO = 1025;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const norm360 = (d) => ((d % 360) + 360) % 360;

/** Ships this long and over steer by the MMG model; smaller craft keep the steering model. */
export const MMG_MIN_L = 80;

/** The KVLCC2 set (Yasukawa & Yoshimura 2015, tables 2–4) and its particulars, for the ratios. */
export const KVLCC2 = Object.freeze({
  L: 320, B: 58, d: 20.8, cb: 0.81,
  R0: 0.022, Xvv: -0.04, Xvr: 0.002, Xrr: 0.011, Xvvvv: 0.771,
  Yv: -0.315, YR: 0.083, Yvvv: -1.607, Yvvr: 0.379, Yvrr: -0.391, Yrrr: 0.008,
  Nv: -0.137, Nr: -0.049, Nvvv: -0.03, Nvvr: -0.294, Nvrr: 0.055, Nrrr: -0.013,
  mx: 0.022, my: 0.223, Jz: 0.011,
  tP: 0.22, wP0: 0.4, k0: 0.2931, k1: -0.2753, k2: -0.1385, C1: 2, C2pos: 1.6, C2neg: 1.1, xP: -0.48,
  tR: 0.387, aH: 0.312, xH: -0.464, xR: -0.5, eps: 1.09, kappa: 0.5, lR: -0.71, gammaNeg: 0.395, gammaPos: 0.64,
  falpha: 2.747, eta: 0.624
});

/** Rudder area as L·d over this, by type (a full tanker ~60, a ferry's twin rudders ~40). */
const RUDDER_RATIO = Object.freeze({ tanker: 60, bulk: 60, lng: 55, container: 50, coaster: 45, cruise: 45, ferry: 40 });

/** The astern thrust of a screw, for the same rpm, as a share of the open-water curve's ahead. */
const ASTERN = 0.75;
/** A bow thruster's push per square metre of her underwater side (N). */
const THRUSTER_N_PER_M2 = 110;
/** A single screw going astern: the side force at her stern as a share of its thrust (the stern walks to port). */
const WALK = 0.08;

export const mmgApplies = (spec) => spec.L >= MMG_MIN_L;

/** Kijima et al. (1990) linear derivatives, for the ratios to the KVLCC2 (k = 2d/L). */
const kijima = (L, B, d, cb) => {
  const k = 2 * d / L;
  return { Yv: Math.PI / 2 * k + 1.4 * cb * B / L, Nv: k, Nr: 0.54 * k - k * k };
};

/**
 * Her MMG coefficients from her particulars: `keel` is js/keel.js `loadingCondition` (mean draught,
 * block coefficient, displaced volume); without it, her design draught and the type's block coefficient.
 */
export function mmgShip(spec, keel = null) {
  const K = KVLCC2, L = spec.L, B = spec.B, d = keel?.mean ?? spec.T, cb = keel?.cb ?? 0.75;
  const vol = keel?.vol ?? cb * L * B * d;
  const kv = kijima(K.L, K.B, K.d, K.cb), ks = kijima(L, B, d, cb);
  const shape = (d / L) / (K.d / K.L);   // added masses go with the draught over the length
  const S = 0.5 * RHO * L * L * d;       // mass scale
  const c = {
    L, B, d, cb, vol,
    m: RHO * vol, mx: K.mx * shape * S, my: K.my * shape * S, Jz: K.Jz * shape * S * L * L,
    Iz: RHO * vol * (0.25 * L) ** 2,
    R0: K.R0 * (cb / K.cb) ** 2,
    Yv: K.Yv * ks.Yv / kv.Yv, Nv: K.Nv * ks.Nv / kv.Nv, Nr: K.Nr * ks.Nr / kv.Nr,
    YR: K.YR, Yvvv: K.Yvvv, Yvvr: K.Yvvr, Yvrr: K.Yvrr, Yrrr: K.Yrrr,
    Nvvv: K.Nvvv, Nvvr: K.Nvvr, Nvrr: K.Nvrr, Nrrr: K.Nrrr,
    DP: 0.65 * spec.T, AR: L * spec.T / (RUDDER_RATIO[spec.type] ?? 50),
    wP0: clamp(0.5 * cb - 0.05, 0.15, 0.45), twin: !!handlingOf(spec).twin
  };
  c.HR = c.DP / K.eta;
  // Revolutions at full ahead: the thrust that holds her at her full speed in calm, deep water.
  const V = spec.maxSpeedKn * KN, resist = 0.5 * RHO * L * d * V * V * c.R0;
  let lo = 0.01, hi = 50;
  for (let i = 0; i < 60; i++) {
    const n = (lo + hi) / 2, J = V * (1 - c.wP0) / (n * c.DP);
    const T = (1 - K.tP) * RHO * n * n * c.DP ** 4 * (K.k0 + K.k1 * J + K.k2 * J * J);
    if (T < resist) lo = n; else hi = n;
  }
  c.nMax = (lo + hi) / 2;
  return c;
}

// Ankudinov et al. (1990) as given by Kim et al. (2017), eqs. 3–6, and Taimuri et al. (2020),
// Appendix C, table 7 (K0, K1, K2). q is the inverse clearance T/(h−T), b is B1/T.
function depthFactors(f, ratio, b) {
  const q = 1 / (ratio - 1), q2 = q * q, q3 = q2 * q, q5 = q3 * q2;
  const k0 = 1 + 0.0775 * q2 - 0.011 * q3 + 0.000068 * q5;
  const k1b = (-0.0643 * q + 0.0724 * q2 - 0.0113 * q3 + 0.0000767 * q5) * b;
  const k2bb = 0.0342 * q * b * b;
  f.gv = k0 + 2 / 3 * k1b + 8 / 15 * k2bb;
  f.gnr = k0 + 8 / 15 * k1b + 40 / 105 * k2bb;
  f.nv = k0 + k1b + k2bb;
  f.nr = k0 + k1b / 2 + k2bb / 3;
  f.yv = 1.5 * f.nv - 0.5;
  f.yr = k0 + 2 / 5 * k1b + 24 / 105 * k2bb;
  // Straight-ahead resistance, Furukawa et al. (2016), eq. 17.
  f.drag = 1 + 0.388 / (ratio * ratio);
  return f;
}

// Use the ratios to h/T = 4 (our deep-water boundary, #158), not a step in force there.
// Keep both sets on this ship. Never compound a correction or alter the rpm for full ahead.
function hullAtDepth(deep) {
  // Taimuri et al. (2020), table 7: stop at B/T = 4 rather than extrapolate the first K2 branch.
  const b = deep.cb * Math.min(4, deep.B / deep.d) * (1 + deep.B / deep.L) ** 2;
  const ref = depthFactors({}, 4, b), f = { ...ref }, c = { ...deep };
  let last;
  return (depth) => {
    if (!Number.isFinite(depth) || depth >= 4 * deep.d) return deep;
    // Nguyen, Nguyen & Yoon (2020), table 3: no shallower than their last captive test.
    const ratio = Math.max(1.2, depth / deep.d);
    if (ratio === last) return c;
    last = ratio;
    depthFactors(f, ratio, b);
    // Kim et al. (2017), eqs. 3–5: added masses, inertia, linear terms and the two v·r² terms.
    const gv = f.gv / ref.gv, gnr = f.gnr / ref.gnr, yv = f.yv / ref.yv;
    c.mx = deep.mx * gv; c.my = deep.my * gv; c.Jz = deep.Jz * gnr;
    c.R0 = deep.R0 * (f.drag / ref.drag);
    c.Yv = deep.Yv * yv; c.YR = deep.YR * (f.yr / ref.yr);
    c.Nv = deep.Nv * (f.nv / ref.nv); c.Nr = deep.Nr * (f.nr / ref.nr);
    c.Yvrr = deep.Yvrr * yv; c.Nvrr = deep.Nvrr * gnr;
    // Taimuri et al. (2020), table 7, cubic sway and yaw derivatives.
    c.Yvvv = deep.Yvvv * yv; c.Yvvr = deep.Yvvr * yv; c.Nvvv = deep.Nvvv * yv;
    c.Yrrr = deep.Yrrr * gnr; c.Nrrr = deep.Nrrr * gnr;
    // N'vvr: interpolate the KVLCC2 ratios in T/h (Nguyen et al. 2020, table 3, CMTD).
    // Their deep value (h/T = 8) stands for ours at 4. Use magnitudes; all three are negative.
    const t = 1 / ratio;
    const nvvr = ratio >= 1.5
      ? 0.160 + (0.634 - 0.160) * (t - 1 / 4) / (1 / 1.5 - 1 / 4)
      : 0.634 + (0.931 - 0.634) * (t - 1 / 1.5) / (1 / 1.2 - 1 / 1.5);
    c.Nvvr = deep.Nvvr * (nvvr / 0.160);
    return c;
  };
}

/**
 * The forces on her (N, N·m) at surge u, sway v (m/s, + to starboard), yaw rate r (rad/s, + to
 * starboard), rudder delta (rad, + to starboard) and screw revolutions n (rps, − astern).
 */
export function mmgForces(c, u, v, r, delta, n, out = {}) {
  const K = KVLCC2, L = c.L, d = c.d;
  // Non-dimensional by the speed through the water, which never falls below her turning on the spot
  // (r·L/2), so a ship turning at rest has a bounded r'.
  const U = Math.max(Math.hypot(u, v), Math.abs(r) * L * 0.5, 0.05);
  const vp = v / U, rp = r * L / U, q = 0.5 * RHO * L * d * U * U;
  // Hull: her own resistance goes with u|u| (so it acts astern too), the rest with the drift and turn.
  const XH = -0.5 * RHO * L * d * c.R0 * u * Math.abs(u) + q * (K.Xvv * vp * vp + K.Xvr * vp * rp + K.Xrr * rp * rp + K.Xvvvv * vp ** 4);
  const YH = q * (c.Yv * vp + c.YR * rp + c.Yvvv * vp ** 3 + c.Yvvr * vp * vp * rp + c.Yvrr * vp * rp * rp + c.Yrrr * rp ** 3);
  const NH = q * L * (c.Nv * vp + c.Nr * rp + c.Nvvv * vp ** 3 + c.Nvvr * vp * vp * rp + c.Nvrr * vp * rp * rp + c.Nrrr * rp ** 3);
  // Screw: the wake changes with the drift at the screw (betaP); thrust from the open-water curve.
  const beta = Math.atan2(-v, Math.max(Math.abs(u), 1e-6));
  const betaP = beta - K.xP * rp * (U > 0.05 ? 1 : 0);
  const C2 = betaP > 0 ? K.C2pos : K.C2neg;
  const wP = 1 - (1 - c.wP0) * (1 + (1 - Math.exp(-K.C1 * Math.abs(betaP))) * (C2 - 1));
  const uP = u * (1 - clamp(wP, 0, 0.9));
  let XP = 0, KT = 0;
  if (n !== 0) {
    const J = uP / (n * c.DP);
    KT = Math.max(0, K.k0 + K.k1 * J + K.k2 * J * J);
    XP = (1 - K.tP) * RHO * n * Math.abs(n) * c.DP ** 4 * KT * (n < 0 ? ASTERN : 1);
  }
  // Rudder: the water reaching it is her way past the hull, and the screw race behind a screw going
  // ahead (a kick ahead steers her from rest); with sternway the race first has to beat the water coming
  // from astern.
  let uR;
  if (n > 0) {
    const ahead = Math.max(0, uP), race = Math.sqrt(ahead * ahead + 8 * KT * n * n * c.DP * c.DP / Math.PI);
    uR = K.eps * Math.sqrt(K.eta * (ahead + K.kappa * (race - ahead)) ** 2 + (1 - K.eta) * ahead * ahead);
    if (u < 0) uR += u;
  } else uR = K.eps * uP;
  const betaR = beta - K.lR * rp;
  const vR = U * (betaR < 0 ? K.gammaNeg : K.gammaPos) * betaR;
  const alphaR = delta - Math.atan2(vR, Math.abs(uR)) * Math.sign(uR || 1);
  const FN = 0.5 * RHO * c.AR * (uR * uR + vR * vR) * K.falpha * Math.sin(alphaR) * Math.sign(uR || 1);
  const XR = -(1 - K.tR) * FN * Math.sin(delta);
  const YR = -(1 + K.aH) * FN * Math.cos(delta);
  const NR = -(K.xR + K.aH * K.xH) * L * FN * Math.cos(delta);
  out.X = XH + XP + XR; out.Y = YH + YR; out.N = NH + NR;
  out.XP = XP; out.FN = FN; out.U = U; out.uR = uR;
  return out;
}

/** The MMG model for her own ship: `step(st, dt)` in place of `stepOwnShip`. */
export function createMmg(spec, keel = null) {
  const deep = mmgShip(spec, keel), atDepth = hullAtDepth(deep);
  const hd = handlingOf(spec);
  const state = { v: 0, coefficients: deep };
  const f = { X: 0, Y: 0, N: 0, XP: 0, FN: 0, U: 0, uR: 0 };
  const L = spec.L;

  function step(st, dt) {
    if (st.engine === undefined) {
      st.engine = telegraphEntry(st.telegraph).frac; st.engineDir = Math.sign(st.engine);
      st.stopClock = Infinity; st.leeway = 0;
    }
    st.handling ??= hd;
    if (st.helm != null) {
      const order = clamp(st.helm, -RUDDER_MAX, RUDDER_MAX), slew = rudderRate(L) * dt;
      st.rudder += clamp(order - st.rudder, -slew, slew);
    }
    // Engine: as the steering model's, so a telegraph order takes the same time to answer.
    const order = telegraphEntry(st.telegraph).frac;
    let want = order;
    if (want !== 0 && st.engineDir !== 0 && Math.sign(want) !== st.engineDir) {
      if (st.engine !== 0 || st.stopClock < hd.reversal) want = 0;
      else st.engineDir = Math.sign(want);
    }
    const load = hd.ramp * dt;
    st.engine = Math.abs(want - st.engine) <= load ? want : st.engine + Math.sign(want - st.engine) * load;
    st.stopClock = st.engine === 0 ? st.stopClock + dt : 0;
    if (st.engine !== 0) st.engineDir = Math.sign(st.engine);

    // Tide-adjusted seabed at midships, negative under water. Squat belongs to the UKC, not T.
    const bed = st.env?.depthAt?.(st.e, st.n);
    const c = bed == null ? deep : atDepth(-bed);
    state.coefficients = c;
    // Bank effect, the bow thruster and the screw's walk astern, as forces on her.
    let Yx = 0, Nx = 0;
    st.bank = 0;
    if (st.env?.depthAt && st.speed > 0.5 * KN) {
      const near = bankProximity(st, st.env.depthAt, st.env.isLand);
      const v2 = (st.speed / (10 * KN)) ** 2, U = Math.max(st.speed, 0.5);
      st.bank = near.stbd - near.port;
      // Sized so that, held against the hull's own damping, she sheers and is drawn as the steering model has it.
      Nx -= st.bank * BANK_SHEER * RAD * v2 * (-c.Nr) * 0.5 * RHO * L ** 3 * c.d * U;
      Yx += st.bank * BANK_SUCTION * v2 * (-c.Yv) * 0.5 * RHO * L * c.d * U;
    }
    if (st.thruster) {
      const grip = clamp(1 - Math.abs(st.speed) / (4 * KN), 0, 1), F = st.thruster * THRUSTER_N_PER_M2 * L * c.d * grip;
      Yx += F; Nx += F * 0.45 * L;
    }
    const n = st.engine * c.nMax, delta = clamp(st.rudder, -RUDDER_MAX, RUDDER_MAX) * RAD;
    // The wind's forces and the stream's shear (js/windage.js `forces`): the hull answers the water turning
    // under her, so with nothing else acting she turns with it.
    const ext = st.external, w = ext?.shear ?? 0;
    if (ext) { Yx += ext.Y; Nx += ext.N; }
    const Xx = ext?.X ?? 0;

    // Surge, sway and yaw at midships (centre of gravity there), in steps short enough for a small hull.
    const parts = Math.max(1, Math.ceil(dt / 0.1)), h = dt / parts;
    let u = st.speed, v = state.v, r = st.rot * RAD;
    for (let i = 0; i < parts; i++) {
      mmgForces(c, u, v, r - w, delta, n, f);
      let N = f.N + Nx;
      if (!c.twin && n < 0) N += WALK * Math.abs(f.XP) * 0.5 * L;
      u += ((f.X + Xx + (c.m + c.my) * v * r) / (c.m + c.mx)) * h;
      v += ((f.Y + Yx - (c.m + c.mx) * u * r) / (c.m + c.my)) * h;
      r += (N / (c.Iz + c.Jz)) * h;
    }
    st.speed = u; state.v = v; st.rot = r / RAD;
    st.heading = norm360(st.heading + st.rot * dt);
    const hh = st.heading * RAD;
    st.e += Math.sin(hh) * st.speed * dt;
    st.n += Math.cos(hh) * st.speed * dt;
    // Her sway, the leeway the steering model gives a ship at anchor (js/windage.js has it under way), and
    // the current, over the ground.
    let lateral = v;
    const env = st.env;
    if (env?.windKn && env.leeway !== false) {
      const to = (env.windFrom + 180) * RAD;
      const beam = (Math.sin(to) * Math.cos(hh) - Math.cos(to) * Math.sin(hh)) * env.windKn * KN;
      st.leeway += (LEEWAY * beam - st.leeway) * (1 - Math.exp(-dt / 20));
      lateral += st.leeway;
    }
    const set = env?.current?.(st.e, st.n);
    const drift = st.drift ?? (st.drift = [0, 0]);
    drift[0] = Math.cos(hh) * lateral + (set?.[0] ?? 0);
    drift[1] = -Math.sin(hh) * lateral + (set?.[1] ?? 0);
    st.e += drift[0] * dt;
    st.n += drift[1] * dt;
    state.drift = Math.atan2(-v, Math.max(Math.abs(u), 0.1)) / RAD;
    return st;
  }

  return { step, state, coefficients: deep };
}

