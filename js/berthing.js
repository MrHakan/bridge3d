/* ==========================================================================
   Bridge 3D — The berthing drill (#120 step 5)
   --------------------------------------------------------------------------
   Bring her in to a charted berth (js/berths.js) and lay her alongside, the
   side the briefing gives to the quay: on the fenders (js/fenders.js) gently
   and parallel, with the tugs (js/tugs.js) and the bow thruster, and stopped
   there. She starts on the way in, at dead slow; the drill is over once she
   has lain alongside, stopped, for the guide's time. Its debrief: the first
   landing's speed across and along and its angle, the side, the time taken,
   the tugs' orders and the thruster's use. No DOM.
   ========================================================================== */

import { quayOf, againstQuay, berthTakes, PORT_UKC } from './berths.js';
import { FENDER_GUIDE } from './fenders.js';

/** The berthing drill: off, or bring her alongside the area's berth. */
export const BERTH_DRILLS = Object.freeze({ off: 'Off', drill: 'On: berth her alongside' });
/** The areas whose charts have a berth (data/areas/*.json `chart.berths`). */
export const BERTH_AREAS = Object.freeze(['istanbul', 'dover', 'gibraltar']);

export const BERTHING_GUIDE = Object.freeze({
  /** Her start: this far out (m) from the berth's turning basin, on the way in. */
  startM: 1400,
  /** Her start's telegraph: dead slow ahead. */
  telegraph: 1,
  /** Alongside: her side within this (m) of the fenders' face, and this parallel (°). */
  offM: 3,
  parallelDeg: 5,
  /** Stopped: her speed over the ground under this (m/s). */
  stoppedMs: 0.05,
  /** All fast: alongside and stopped this long (s). */
  holdS: 60,
  /** A berthing done in this time (s) from the start. */
  timeS: 40 * 60,
  /** The tugs sent to her: fore and aft from this length (m), aft only from the second. */
  twoTugsL: 150,
  oneTugL: 100
});

const RAD = Math.PI / 180;
const norm180 = (d) => ((((d + 180) % 360) + 360) % 360) - 180;
const mmss = (s) => `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, '0')} s`;

/** The tugs a ship of length L (m) is given for the berth, on the side away from the quay. */
export function tugsFor(L, side) {
  const off = side === 'port' ? 'starboard' : 'port', G = BERTHING_GUIDE;
  if (L >= G.twoTugsL) return [{ station: 'fore', side: off }, { station: 'aft', side: off }];
  if (L >= G.oneTugL) return [{ station: 'aft', side: off }];
  return [];
}

/**
 * Her start for the berth: the outer end of its channel in, heading up it; else out from the
 * turning basin, away from the quay, as far as the guide's distance in water that keeps her
 * clearance all the way to the basin. Null when there is no such water.
 * @param {object} berth  js/berths.js
 * @param {(e: number, n: number) => number} seabedAt  m, negative in water
 * @param {number} draught  m
 */
export function berthStart(berth, seabedAt, draught) {
  const need = draught * (1 + PORT_UKC), G = BERTHING_GUIDE;
  const wet = (e, n) => seabedAt(e, n) <= -need;
  const heading = (e0, n0, e1, n1) => ((Math.atan2(e1 - e0, n1 - n0) / RAD) + 360) % 360;
  const a = berth.approach?.line;
  if (a && a.length >= 4) {
    if (!wet(a[0], a[1])) return null;
    return { e: a[0], n: a[1], heading: Math.round(heading(a[0], a[1], a[2], a[3])), telegraph: G.telegraph };
  }
  const b = berth.basin, q = quayOf(berth);
  if (!b) return null;
  const me = (q.ae + q.be) / 2, mn = (q.an + q.bn) / 2;
  const d = Math.hypot(b.e - me, b.n - mn) || 1, ue = (b.e - me) / d, un = (b.n - mn) / d;
  let best = 0;
  for (let m = 0; m <= G.startM; m += 25) {
    if (!wet(b.e + ue * m, b.n + un * m)) break;
    best = m;
  }
  if (best < b.r) return null;
  const e = b.e + ue * best, n = b.n + un * best;
  return { e, n, heading: Math.round(heading(e, n, b.e, b.n)), telegraph: G.telegraph };
}

/** The side of her that is to the quay at heading `h` (°), from the quay's face. */
export function sideTo(berth, h) {
  const q = quayOf(berth);
  // Her starboard beam [east, north]; the quay is behind its face from the water (−w).
  const se = Math.cos(h * RAD), sn = -Math.sin(h * RAD);
  return se * -q.we + sn * -q.wn > 0 ? 'starboard' : 'port';
}

/** Her angle to the quay's face (°, 0 to 90), either way along it. */
export function angleToQuay(berth, h) {
  const q = quayOf(berth), qh = Math.atan2(q.ue, q.un) / RAD;
  const d = Math.abs(norm180(h - qh));
  return Math.min(d, 180 - d);
}

/**
 * The drill on one ship.
 * @param {{berth: object, spec: {L: number, B: number}, start: number}} o  `start`: the run's time she starts (s)
 */
export function createBerthing({ berth, spec, start = 0 }) {
  const G = BERTHING_GUIDE;
  const state = {
    berth, side: berth.side ?? 'port', start, since: null, fastAt: null, fastSide: null,
    thrusterS: 0, thrusterMax: 0, tugsFastAt: {}
  };

  /** Where she lies against the quay now: alongside (within the guide), stopped, and on which side. */
  function lie(own, sog) {
    const { along, off, L } = againstQuay(berth, own.e, own.n);
    const angle = angleToQuay(berth, own.heading);
    const face = spec.B / 2 + FENDER_GUIDE.depth;
    const alongside = Math.abs(off - face) <= G.offM && angle <= G.parallelDeg
      && along >= spec.L / 2 - 10 && along <= L - spec.L / 2 + 10;
    return { alongside, stopped: sog < G.stoppedMs, side: sideTo(berth, own.heading), angle, off: off - face };
  }

  return {
    state,
    /** The run's tugs for her berth. */
    tugs: () => tugsFor(spec.L, state.side),
    /**
     * One step. `sog` her speed over the ground (m/s); `tugs` the session's tugs. Returns the drill's
     * end ({ kind: 'success', text }) once she has lain alongside, stopped, the guide's time.
     */
    step(dt, time, own, sog, tugs) {
      const th = Math.abs(own.thruster ?? 0);
      if (th > 0) { state.thrusterS += dt; state.thrusterMax = Math.max(state.thrusterMax, th); }
      for (const t of tugs?.tugs ?? []) if (t.status === 'fast' && state.tugsFastAt[t.id] == null) state.tugsFastAt[t.id] = time;
      if (state.fastAt != null) return null;
      const now = lie(own, sog);
      if (!now.alongside || !now.stopped) { state.since = null; return null; }
      state.since ??= time;
      if (time - state.since < G.holdS) return null;
      state.fastAt = time; state.fastSide = now.side;
      const right = now.side === state.side;
      return {
        kind: 'success',
        text: `Alongside ${berth.name}, ${now.side} side to${right ? '' : ` (the briefing gave ${state.side} side to)`}, in ${mmss(time - start)}: stopped there ${G.holdS} s.`
      };
    },
    /** The run's objective, in place of the area's passage. */
    objective: () => `Bring her in to ${berth.name} and lay her ${state.side} side to, alongside and stopped.`,
    /**
     * The way in for the ECDIS's route: from her start up the berth's channel (if it has one) to its
     * turning basin, and on to her place off the middle of the quay.
     */
    waypoints(own) {
      const q = quayOf(berth), b = berth.basin, a = berth.approach?.line ?? [];
      const wps = [{ e: own.e, n: own.n, name: 'Start' }];
      for (let k = 2; k + 1 < a.length; k += 2) wps.push({ e: a[k], n: a[k + 1], name: k + 2 < a.length ? `Channel ${k / 2}` : 'Basin' });
      if (b && !(a.length >= 2 && Math.hypot(a[a.length - 2] - b.e, a[a.length - 1] - b.n) < 30)) wps.push({ e: b.e, n: b.n, name: 'Basin' });
      const off = spec.B / 2 + FENDER_GUIDE.depth + 2 * spec.B;
      wps.push({ e: (q.ae + q.be) / 2 + q.we * off, n: (q.an + q.bn) / 2 + q.wn * off, name: berth.name });
      return wps;
    },
    /** The briefing's task. */
    brief(keyFor) {
      const tugs = tugsFor(spec.L, state.side);
      const k = keyFor ?? ((id) => ({ tugs: 'I', thrusterPort: 'Z', thrusterStbd: 'C' })[id]);
      const tugWords = tugs.length
        ? `${tugs.length === 2 ? 'Two tugs stand by' : 'A tug stands by'} (${tugs.map((t) => t.station).join(' and ')}, ${tugs[0].side} side): order them in the tugs panel (${k('tugs')}).`
        : `No tug for a ship her size: the bow thruster (${k('thrusterPort')} and ${k('thrusterStbd')}, or the tugs panel, ${k('tugs')}).`;
      return `Berth her ${state.side} side to at ${berth.name} (${berth.depth} m alongside, the quay ${Math.round(quayOf(berth).L)} m): land on the fenders under ${FENDER_GUIDE.landing.across} m/s across, parallel to the quay, and lie there stopped for ${G.holdS} s. ${tugWords}`;
    },
    lie
  };
}

/**
 * The berthing drill's debrief rows.
 * @param {object|null} drill  createBerthing
 * @param {{landings?: object[], tugs?: object[], orders?: number, over?: boolean, time?: number, start?: number}} o
 */
export function berthingRows(drill, o = {}) {
  if (!drill) return [];
  const G = BERTHING_GUIDE, L = FENDER_GUIDE.landing, st = drill.state, rows = [];
  const first = o.landings?.[0] ?? null;
  if (first) {
    rows.push({ id: 'berth-across', label: `Landed gently on the fenders (guide: under ${L.across} m/s across)`, pass: first.across <= L.across, value: `${first.across.toFixed(2)} m/s`, at: first.at });
    rows.push({ id: 'berth-along', label: `Little way along the quay as she landed (guide: under ${L.along} m/s)`, pass: first.along <= L.along, value: `${first.along.toFixed(2)} m/s`, at: first.at });
    rows.push({ id: 'berth-angle', label: `Parallel to the quay as she landed (guide: within ${L.angle}°)`, pass: first.angle <= L.angle, value: `${first.angle.toFixed(0)}°`, at: first.at });
  }
  const fast = st.fastAt != null;
  rows.push({
    id: 'berth-fast', label: `Alongside ${st.berth.name}, ${st.side} side to, and stopped there ${G.holdS} s`,
    pass: fast && st.fastSide === st.side,
    value: fast ? `${st.fastSide === 'port' ? 'Port' : 'Starboard'} side to` : o.over ? 'No' : 'Not yet',
    at: fast ? st.fastAt : null
  });
  if (fast) rows.push({ id: 'berth-time', label: `Time from the start to alongside (guide: ${G.timeS / 60} min)`, pass: st.fastAt - (o.start ?? 0) <= G.timeS, value: mmss(st.fastAt - (o.start ?? 0)), at: st.fastAt });
  const tugs = o.tugs ?? [];
  if (tugs.length) {
    const before = first ? first.at : Infinity;
    const ready = tugs.filter((t) => st.tugsFastAt[t.id] != null && st.tugsFastAt[t.id] <= before).length;
    rows.push({
      id: 'berth-tugs', label: 'The tugs made fast before she landed',
      pass: first || o.over ? ready === tugs.length : null,
      value: `${ready} of ${tugs.length} fast · ${o.orders ?? 0} order${o.orders === 1 ? '' : 's'}`, at: first?.at ?? null
    });
  }
  rows.push({
    id: 'berth-thruster', label: 'The bow thruster', pass: null,
    value: st.thrusterS > 0 ? `${mmss(st.thrusterS)}, up to ${Math.round(st.thrusterMax * 100)}%` : 'Not used', at: null
  });
  return rows;
}
