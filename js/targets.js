/* ==========================================================================
   Bridge 3D — Target geometry (no DOM)
   --------------------------------------------------------------------------
   Closest point of approach and bow crossing for a target against own ship,
   both moving in straight lines over the ground, and the limits this
   exercise uses to call a target dangerous. Shared by AIS (ais.js), target
   tracking (arpa.js) and the displays.
   ========================================================================== */

export const KN = 0.514444;
export const NM = 1852;
const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;

/**
 * The exercise's guides, not values from a rule: a target is dangerous when
 * it will pass closer than `cpaNm` within `tcpaMin`. `ukcM` is the
 * under-keel clearance guide.
 */
export const TARGET_GUIDE = Object.freeze({ cpaNm: 0.5, tcpaMin: 12, ukcM: 2 });

export const norm360 = (d) => ((d % 360) + 360) % 360;

/** Velocity (m/s east, north) for a course (deg) and a speed (m/s). */
export const velocity = (cog, sog) => [Math.sin(cog * RAD) * sog, Math.cos(cog * RAD) * sog];

/** Course (deg) and speed (m/s) of a velocity. */
export const courseSpeed = (ve, vn) => [norm360(Math.atan2(ve, vn) * DEG), Math.hypot(ve, vn)];

/**
 * Range, true bearing, CPA, TCPA, and bow crossing range and time of a target
 * against own ship. Positions in m, velocities in m/s; times in s.
 * TCPA is negative once the closest point has passed. BCR is the distance
 * ahead of own ship (along her course over the ground) at which the target
 * crosses that line, BCT the time until then; both null when it does not
 * cross ahead in the future.
 * @param {{e:number, n:number, ve:number, vn:number}} own
 * @param {{e:number, n:number, ve:number, vn:number}} tgt
 */
export function approach(own, tgt) {
  const de = tgt.e - own.e, dn = tgt.n - own.n;
  const rve = tgt.ve - own.ve, rvn = tgt.vn - own.vn;
  const v2 = rve * rve + rvn * rvn;
  const tcpa = v2 < 1e-9 ? 0 : -(de * rve + dn * rvn) / v2;
  const cpa = Math.hypot(de + rve * tcpa, dn + rvn * tcpa);
  let bcr = null, bct = null;
  const ownSpeed = Math.hypot(own.ve, own.vn);
  if (ownSpeed > 0.2) {
    // Own ship's course line through her position, unit u; the target crosses it when its
    // offset across u (relative to own ship's track over the ground) is zero.
    const ue = own.ve / ownSpeed, un = own.vn / ownSpeed;
    const across = de * un - dn * ue;
    const vAcross = tgt.ve * un - tgt.vn * ue;
    if (Math.abs(vAcross) > 1e-6) {
      const t = -across / vAcross;
      if (t > 0) {
        // Where along own ship's course line the target crosses, against where own ship will be then.
        const along = (de + tgt.ve * t) * ue + (dn + tgt.vn * t) * un;
        const ahead = along - ownSpeed * t;
        if (ahead > 0) { bcr = ahead; bct = t; }
      }
    }
  }
  return { range: Math.hypot(de, dn), bearing: norm360(Math.atan2(de, dn) * DEG), cpa, tcpa, bcr, bct };
}

/** No pass inside the window (shared, read-only). */
const NO_PASS = Object.freeze({ cpa: Infinity, tcpa: Infinity });

/**
 * Trial manoeuvre: CPA and TCPA of a target if own ship came to a trial course and
 * speed after a delay, the target holding hers. Until the delay runs out own ship
 * keeps her present motion. Positions in m, velocities in m/s, course in °, times in s.
 * @param {{e:number, n:number, ve:number, vn:number}} own own ship now
 * @param {{course:number, speed:number, delay?:number}} trial speed in m/s, delay in s
 * @param {{e:number, n:number, ve:number, vn:number}} tgt
 */
export function trialApproach(own, trial, tgt, { horizon = TARGET_GUIDE.tcpaMin * 60 } = {}) {
  const td = Math.max(0, trial.delay ?? 0);
  const c = trial.course * Math.PI / 180;
  const tve = Math.sin(c) * trial.speed, tvn = Math.cos(c) * trial.speed;
  const de = tgt.e - own.e, dn = tgt.n - own.n;
  // The two legs of relative motion: the present one until the delay runs out, then the trial one.
  const r1e = tgt.ve - own.ve, r1n = tgt.vn - own.vn;
  const r2e = tgt.ve - tve, r2n = tgt.vn - tvn;
  const d2e = de + r1e * td, d2n = dn + r1n * td;
  // The closest approach over [t0, t1] of a leg that starts at (pe, pn) at t0.
  const closest = (pe, pn, ve, vn, t0, t1) => {
    const v2 = ve * ve + vn * vn;
    const u = v2 < 1e-9 ? 0 : Math.min(t1 - t0, Math.max(0, -(pe * ve + pn * vn) / v2));
    return { cpa: Math.hypot(pe + ve * u, pn + vn * u), tcpa: t0 + u, u };
  };
  // On equal distances the earlier time stands, so a delay alone never moves the answer.
  const nearer = (a, b) => (!a ? b : !b ? a : b.cpa < a.cpa - 1e-6 ? b : a);
  const leg1 = td > 0 ? closest(de, dn, r1e, r1n, 0, td) : null;
  const leg2 = closest(d2e, d2n, r2e, r2n, td, Infinity);
  // The closest approach of all, and each leg's own approach judged inside the guide's time
  // window: a pass inside the window is dangerous even if a closer one comes after it. A leg
  // counts only if the target closes on it (its closest point is not where the leg starts), so a
  // leg opening now does not hide a closer pass on the next, and a delay alone changes nothing.
  const inWindow = (a) => (a && a.u > 1e-9 && a.tcpa < horizon ? a : null);
  const w = nearer(inWindow(leg1), inWindow(leg2));
  const all = nearer(leg1, leg2);
  return { cpa: all.cpa, tcpa: all.tcpa, window: w ?? NO_PASS };
}

/** Whether a CPA/TCPA pair is inside the guide limits (a trial is judged on its own time window). */
export const isDangerous = (a, guide = TARGET_GUIDE) => {
  const w = a.window ?? a;
  return w.tcpa > 0 && w.tcpa < guide.tcpaMin * 60 && w.cpa < guide.cpaNm * NM;
};
