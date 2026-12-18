/* ==========================================================================
   Bridge 3D — Fenders: her hull against a berth's quay (#120 step 2)
   --------------------------------------------------------------------------
   The quay's fenders as damped springs. Her waterline is a polygon of points
   (bow, shoulders, the parallel body, the quarters). A point past the fenders'
   face, in front of a quay (js/berths.js), is pushed back off it by a spring
   and damper (lying alongside, critically damped with the guide's period), and
   the quay's friction acts along it. The forces are
   along and across her and a turning moment about midships, the MMG model's
   (js/mmg.js), worked out in contact steps of FENDER_GUIDE.stepS. The steering
   model has no sideways force to take, so with it she is set back onto the
   fenders' face instead.

   Each landing is graded when it starts: its speed onto the fenders, its speed
   along the quay and its angle to the quay. A landing over the guide's speed
   across is heavy. Fenders squeezed past their rated deflection, or a landing
   faster than one that would squeeze them that far, mean the hull has struck
   the quay: the run ends as damage. No DOM.
   ========================================================================== */

import { quayOf } from './berths.js';

const RAD = Math.PI / 180;

export const FENDER_GUIDE = Object.freeze({
  /** The fenders' face off the quay's (m), uncompressed. */
  depth: 1.2,
  /** How far they squeeze before the hull is damaged (m). */
  rated: 0.6,
  /** Her natural period on the fenders (s): soft enough that a landing squeezes them visibly. */
  periodS: 20,
  /** Friction of the fenders along the quay. */
  friction: 0.2,
  /** The contact model's step (s). */
  stepS: 0.05,
  /** A landing within these is good: speed across onto the fenders (m/s), along the quay (m/s), angle to it (°). */
  landing: Object.freeze({ across: 0.15, along: 0.1, angle: 5 }),
  /** Clear of the fenders this long (s), a touch again is a new landing. */
  apartS: 5
});

/** Her waterline as points [x forward of midships, y to starboard] (m). */
export function hullOutline(spec) {
  const { L, B } = spec;
  const pts = [[0.5 * L, 0]];
  for (const s of [1, -1]) {
    pts.push([0.42 * L, s * 0.35 * B], [-0.48 * L, s * 0.45 * B]);
    for (const x of [0.32, 0.16, 0, -0.16, -0.32]) pts.push([x * L, s * 0.5 * B]);
  }
  return pts;
}

/** The acute angle (°) between her heading and the quay's line. */
function angleTo(q, heading) {
  const a = Math.abs((((heading - Math.atan2(q.ue, q.un) / RAD) % 180) + 180) % 180);
  return Math.min(a, 180 - a);
}

/**
 * The fenders of an area's berths against one hull.
 * @param {object[]} berths the chart's berths
 * @param {{L:number, B:number}} spec her particulars
 * @param {number} mass her mass across, with the water moving with her (kg)
 */
export function createFenders(berths, spec, mass) {
  const quays = (berths ?? []).map((b) => ({ b, q: quayOf(b) }));
  const pts = hullOutline(spec);
  // The stiffness and damping shared by the fenders her parallel body lies on: alongside she has the
  // guide's period, critically damped; a bow or quarter on one fender is softer, and squeezes it further.
  const G = FENDER_GUIDE, w = 2 * Math.PI / G.periodS, body = pts.filter(([, y]) => y === spec.B / 2).length;
  const k = mass * w * w / body, c = 2 * mass * w / body, damageAcross = G.rated * w * Math.E;
  const reach = spec.L / 2 + G.depth + 10;
  const state = {
    /** The landing she is in, while she touches: { berth, at, across, along, angle, heavy }. */
    contact: null,
    landings: [],
    /** The fenders' deepest squeeze in this landing (m). */
    squeeze: 0,
    damage: null,
    lastTouch: -Infinity
  };
  const events = [];

  /** The quays within her reach. */
  function nearQuays(own) {
    const out = [];
    for (const x of quays) {
      const de = own.e - x.q.ae, dn = own.n - x.q.an;
      const along = de * x.q.ue + dn * x.q.un, off = de * x.q.we + dn * x.q.wn;
      if (along > -reach && along < x.q.L + reach && off < reach && off > -reach) out.push(x);
    }
    return out;
  }

  /** Her points in front of a quay within its fenders: where, how deep and how fast they come on. */
  function touching(own, x, vel) {
    const h = own.heading * RAD, sh = Math.sin(h), ch = Math.cos(h), r = (own.rot ?? 0) * RAD;
    const out = [];
    for (const [px, py] of pts) {
      const ae = sh * px + ch * py, an = ch * px - sh * py;
      const e = own.e + ae, n = own.n + an;
      const de = e - x.q.ae, dn = n - x.q.an;
      const along = de * x.q.ue + dn * x.q.un, off = de * x.q.we + dn * x.q.wn;
      if (along < 0 || along > x.q.L || off >= G.depth || off < -spec.B) continue;
      // The point's velocity over the ground: hers, and her turn about midships.
      const ve = vel[0] + r * an, vn = vel[1] - r * ae;
      out.push({ px, py, along, squeeze: G.depth - off, vOff: ve * x.q.we + vn * x.q.wn, vAlong: ve * x.q.ue + vn * x.q.un });
    }
    return out;
  }

  /** A landing starts, or the one she is in goes on; the fenders' squeeze past their rating is damage. */
  function note(own, x, pts, vel, time) {
    x.points = pts;
    x.time = time;
    if (!pts.length) return;
    const deepest = Math.max(...pts.map((p) => p.squeeze));
    if (!state.contact || time - state.lastTouch > G.apartS) {
      const across = Math.max(0, ...pts.map((p) => -p.vOff));
      const along = Math.abs(vel[0] * x.q.ue + vel[1] * x.q.un), angle = angleTo(x.q, own.heading);
      const L = G.landing, heavy = across > L.across;
      const landing = { berth: x.b.name, at: time, across, along, angle, heavy, good: !heavy && along <= L.along && angle <= L.angle };
      state.contact = landing; state.squeeze = 0;
      state.landings.push(landing);
      events.push({ kind: heavy ? 'heavy' : 'landing', landing });
    }
    state.lastTouch = time;
    state.squeeze = Math.max(state.squeeze, deepest);
    state.contact.squeeze = state.squeeze;
    // Squeezed past their rating, or (the steering model, set back to their face) landed faster than a
    // landing they can take: one that would squeeze them that far, critically damped.
    if ((deepest > G.rated || state.contact.across > damageAcross) && !state.damage) {
      state.damage = { berth: x.b.name, at: time, squeeze: deepest, across: state.contact.across, fast: deepest <= G.rated, limit: damageAcross };
      events.push({ kind: 'damage', damage: state.damage });
    }
  }

  return {
    state,
    /** The last contact step, not the deepest squeeze of the landing. */
    points(berth, since) {
      for (let i = 0; i < quays.length; i++) {
        const x = quays[i];
        if (x.b === berth && x.time >= since) return x.points;
      }
      return null;
    },
    /** Whether she is within reach of a quay (the contact steps are needed). */
    near: (own) => quays.length > 0 && nearQuays(own).length > 0,
    /**
     * The fenders' forces on her (MMG frame: X ahead, Y to starboard, N turning her bow to starboard;
     * N, N·m), or null clear of them. `vel` is her velocity over the ground [east, north] (m/s).
     */
    forces(own, vel, time) {
      let X = 0, Y = 0, N = 0, any = false;
      const h = own.heading * RAD, sh = Math.sin(h), ch = Math.cos(h);
      for (const x of nearQuays(own)) {
        const on = touching(own, x, vel);
        note(own, x, on, vel, time);
        for (const p of on) {
          // The spring and its damping across the quay, pushing only; friction along it.
          const F = Math.max(0, k * p.squeeze - c * p.vOff);
          if (F <= 0) continue;
          const f = -G.friction * F * Math.tanh(p.vAlong / 0.05);
          const fe = x.q.we * F + x.q.ue * f, fn = x.q.wn * F + x.q.un * f;
          const fx = fe * sh + fn * ch, fy = fe * ch - fn * sh;
          X += fx; Y += fy; N += p.px * fy - p.py * fx;
          any = true;
        }
      }
      if (!any && state.contact && time - state.lastTouch > G.apartS) state.contact = null;
      return any ? { X, Y, N } : null;
    },
    /**
     * The steering model's contact: she is set back to the fenders' face, and the landing is graded
     * from her velocity over the ground (`vel`, m/s).
     */
    settle(own, vel, time) {
      for (const x of nearQuays(own)) {
        const on = touching(own, x, vel);
        if (!on.length) continue;
        note(own, x, on, vel, time);
        const back = Math.max(...on.map((p) => p.squeeze));
        own.e += x.q.we * back; own.n += x.q.wn * back;
        // Her drift onto the quay is taken off.
        const d = own.drift;
        if (d) {
          const into = d[0] * x.q.we + d[1] * x.q.wn;
          if (into < 0) { d[0] -= into * x.q.we; d[1] -= into * x.q.wn; }
        }
      }
      if (state.contact && time - state.lastTouch > G.apartS) state.contact = null;
    },
    /** What happened since the last call: landings (good or heavy) and damage. */
    take: () => events.splice(0)
  };
}
