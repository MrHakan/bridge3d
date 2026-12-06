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

/**
 * Trial manoeuvre: CPA and TCPA of a target if own ship came to a trial course and
 * speed after a delay, the target holding hers. Until the delay runs out own ship
 * keeps her present motion. Positions in m, velocities in m/s, course in °, times in s.
 * @param {{e:number, n:number, ve:number, vn:number}} own own ship now
 * @param {{course:number, speed:number, delay?:number}} trial speed in m/s, delay in s
 * @param {{e:number, n:number, ve:number, vn:number}} tgt
 */
export function trialApproach(own, trial, tgt) {
  const td = Math.max(0, trial.delay ?? 0);
  const c = trial.course * Math.PI / 180;
  const tve = Math.sin(c) * trial.speed, tvn = Math.cos(c) * trial.speed;
  let de = tgt.e - own.e, dn = tgt.n - own.n;
  let best = null;
  if (td > 0) {
    // Before the manoeuvre: the present relative motion, inside [0, td].
    const rve = tgt.ve - own.ve, rvn = tgt.vn - own.vn;
    const v2 = rve * rve + rvn * rvn;
    const t = v2 < 1e-9 ? 0 : Math.min(td, Math.max(0, -(de * rve + dn * rvn) / v2));
    best = { cpa: Math.hypot(de + rve * t, dn + rvn * t), tcpa: t };
    de += rve * td; dn += rvn * td;
  }
  const rve = tgt.ve - tve, rvn = tgt.vn - tvn;
  const v2 = rve * rve + rvn * rvn;
  const t = v2 < 1e-9 ? 0 : Math.max(0, -(de * rve + dn * rvn) / v2);
  const after = { cpa: Math.hypot(de + rve * t, dn + rvn * t), tcpa: td + t };
  return !best || after.cpa <= best.cpa ? after : best;
}

/** Whether a CPA/TCPA pair is inside the guide limits. */
export const isDangerous = (a, guide = TARGET_GUIDE) => a.tcpa > 0 && a.tcpa < guide.tcpaMin * 60 && a.cpa < guide.cpaNm * NM;
