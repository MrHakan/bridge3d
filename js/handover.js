/**
 * Taking over the watch (STCW Code A-VIII/2, part 3-1, paras 21–29): the drill, its handover and its
 * debrief rows.
 *
 * The run starts with the second officer handing over the watch at sea. He says her position, course,
 * speed, steering, traffic, weather and the master's orders. One run in four everything he says agrees
 * with the bridge; otherwise one thing does not (the autopilot's course, the engine order or the
 * steering mode). The relieving officer goes through the handover checks, queries what does not agree,
 * and takes over when satisfied, but not while she is turning or a vessel is closing (para 24: the
 * relief is deferred until the action is completed). Then he puts right what was wrong.
 *
 * Kept free of the DOM so node tests can run it. The time allowed and the closing vessel's figures are
 * this exercise's guides.
 */

import { NM, telegraphEntry } from './colreg/sim-core.js';
import { norm360, angleDelta } from './colreg/navigation.js';
import { approach } from './targets.js';

export const HANDOVER_DRILLS = Object.freeze({ off: 'Off', on: 'On: take over the watch at sea' });

export const HANDOVER_GUIDE = Object.freeze({
  /** The watch taken over within this time (s) of the start. */
  takeOverS: 5 * 60,
  /** A vessel closing within `cpaNm` in under `tcpaMin` minutes, or her turning faster than `rotDegMin`,
   *  defers the relief. */
  cpaNm: 1, tcpaMin: 12, rotDegMin: 10,
  /** Put right within this time (s) of taking over; the course within `courseDeg`. */
  fixS: 3 * 60, courseDeg: 2,
  /** The autopilot's course off the one handed over by this much (°, either side). */
  offMin: 5, offMax: 8,
  /** The traffic the second officer reports: within this range (NM). */
  trafficNm: 6
});

/** The handover checks (STCW Code A-VIII/2, 3-1 paras 25–27, abridged), by id. */
export const HANDOVER_CHECKS = Object.freeze({
  orders: "The master's standing and night orders",
  position: 'Position, course, speed and draught',
  steering: 'Steering and the engine: the autopilot, the telegraph',
  traffic: 'Traffic, by eye and on the radar',
  equipment: 'Navigational equipment in use and its errors',
  weather: 'Weather, visibility, tides and currents',
  eyes: 'Eyes adjusted to the dark'
});

/** What may not agree with the handover, by id: what the relieving officer can query. */
export const HANDOVER_QUERIES = Object.freeze({
  course: 'The course on the autopilot',
  engine: 'The engine order',
  mode: 'The steering mode'
});

const QUERY_KEYS = Object.keys(HANDOVER_QUERIES);
const deg = (a) => `${String(Math.round(norm360(a)) % 360).padStart(3, '0')}°`;
const mmss = (s) => `${String(Math.floor(Math.max(0, s) / 60)).padStart(2, '0')}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
const nm1 = (m) => (m / NM).toFixed(1);
const cardinal = (a) => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round(norm360(a) / 45) % 8];

/**
 * The run's handover. `rng` picks what does not agree (one in four: nothing) and by how much.
 * @param {{drill?: boolean, night?: boolean, rng?: () => number, guide?: typeof HANDOVER_GUIDE}} [o]
 */
export function createHandover({ drill = false, night = false, rng = Math.random, guide = HANDOVER_GUIDE } = {}) {
  const G = guide;
  const pick = rng();
  const wrong = !drill ? null : pick < 0.25 ? null : QUERY_KEYS[Math.min(2, Math.floor((pick - 0.25) / 0.25))];
  const off = (G.offMin + rng() * (G.offMax - G.offMin)) * (rng() < 0.5 ? -1 : 1);
  const checks = Object.keys(HANDOVER_CHECKS).filter((k) => night || k !== 'eyes');
  const h = {
    drill,
    /** What does not agree (an id of HANDOVER_QUERIES), or null. */
    wrong,
    /** The autopilot's course off the one handed over (°), when the course is what does not agree. */
    off: wrong === 'course' ? Math.round(off) : 0,
    checks,
    /** When each check was done (s), by id. */
    done: {},
    /** The queries, in order: what, when (s), whether it was what did not agree. */
    queries: [],
    /** The second officer's words: the handover, then his answers. */
    said: [],
    /** The course (°), telegraph order and steering mode he hands over. */
    stated: null,
    /** The telegraph order she starts at. */
    telegraph: null,
    takenAt: null,
    /** At the takeover: why it should have waited (a vessel closing, her turning), or null. */
    deferWhy: null,
    /** When what did not agree was put right after the takeover (s), or null. */
    fixedAt: null,
    get found() { return !wrong || h.queries.some((q) => q.hit && (h.takenAt === null || q.at <= h.takenAt)); },
    get ready() { return checks.every((k) => h.done[k] !== undefined); },

    /**
     * Her start as handed over (`course`, the telegraph; under way, half ahead if the area starts her
     * stopped), and as she is: the course or the engine order off when that is what does not agree.
     */
    start(st) {
      if (!drill) return st;
      const course = Math.round(norm360(st.heading)), telegraph = (st.telegraph ?? 0) >= 1 ? st.telegraph : 3;
      h.stated = { course, telegraph, mode: 'auto' };
      h.telegraph = wrong === 'engine' ? (telegraph >= 2 ? telegraph - 1 : telegraph + 1) : telegraph;
      return { ...st, heading: wrong === 'course' ? norm360(course + h.off) : st.heading, telegraph: h.telegraph };
    },
    /**
     * The steering as handed over, with the mode off when that is what does not agree, and the handover
     * in words. `s` the session at its start: `own`, `steering`, `traffic`, `vis`, `projection`. Sets the
     * steering's fields, not its orders: nothing here is the trainee's.
     */
    begin(s, { formatLat, formatLon }) {
      if (!drill) return;
      const own = s.own, st = h.stated;
      s.steering.setHeading = Math.round(norm360(own.heading));
      if (wrong === 'mode') own.helm = 0;
      else s.steering.mode = 'auto';
      const [lat, lon] = s.projection.toLatLon(own.e, own.n);
      const near = closest(s, G.trafficNm * NM);
      const env = own.env ?? {};
      h.said.push(
        { at: 0, text: `Position ${formatLat(lat)} ${formatLon(lon)} at ${mmss(0)}.` },
        { at: 0, text: `Course ${deg(st.course)} by gyro on the autopilot, ${telegraphEntry(st.telegraph).label.toLowerCase()}.` },
        { at: 0, text: !near ? `Traffic: nothing within ${G.trafficNm} NM.`
          : `Traffic: ${near.count} within ${G.trafficNm} NM; the nearest bears ${deg(near.nearest.bearing)}, ${nm1(near.nearest.range)} NM.${near.risk ? ` The closest approach: the one bearing ${deg(near.risk.bearing)}, CPA ${nm1(near.risk.cpa)} NM in ${Math.ceil(near.risk.tcpa / 60)} min.` : ''}` },
        { at: 0, text: `${s.vis?.label ?? 'Visibility good'}. Wind ${cardinal(env.windFrom ?? 0)} ${Math.round(env.windKn ?? 0)} kn.` },
        { at: 0, text: 'Gyro error: none found this watch. Both radars and the echo sounder on.' },
        { at: 0, text: "Master's night orders: call him if any vessel will pass within 1 NM, or in any doubt." }
      );
    },
    /** A handover check done. */
    check(time, id) {
      if (!drill || h.takenAt !== null || !checks.includes(id)) return false;
      h.done[id] ??= time;
      return true;
    },
    /** A query to the second officer: his answer. */
    query(time, id) {
      if (!drill || !HANDOVER_QUERIES[id]) return '';
      const hit = id === wrong;
      h.queries.push({ id, at: time, hit });
      const st = h.stated, text = !hit ? `${HANDOVER_QUERIES[id]}: that agrees with what I handed over.`
        : id === 'course' ? `You are right: the autopilot is on ${deg(st.course + h.off)}, not ${deg(st.course)}. I altered for a fishing vessel and did not come back.`
        : id === 'engine' ? `You are right: she is at ${telegraphEntry(h.telegraph).label.toLowerCase()}, not ${telegraphEntry(st.telegraph).label.toLowerCase()}. The engine room asked for it and I did not say.`
        : 'You are right: she is in hand steering, not on the autopilot. I took it off to test the helm.';
      h.said.push({ at: time, text });
      return text;
    },
    /** Takes over the watch: once. `s` the session now, to see what should have deferred it. */
    takeOver(time, s) {
      if (!drill || h.takenAt !== null) return false;
      h.takenAt = time;
      const own = s.own, rot = Math.abs((own.rot ?? 0) * 60), risk = closest(s, 12 * NM)?.risk;
      const closing = risk && risk.cpa < G.cpaNm * NM && risk.tcpa < G.tcpaMin * 60 ? risk : null;
      h.deferWhy = rot > G.rotDegMin ? `turning at ${Math.round(rot)}°/min`
        : closing ? `a vessel closing to ${(closing.cpa / NM).toFixed(1)} NM in ${Math.ceil(closing.tcpa / 60)} min` : null;
      return true;
    },
    /** After the ship model's step: whether what did not agree has been put right. */
    step(time, s) {
      if (!drill || !wrong || h.takenAt === null || h.fixedAt !== null) return;
      const own = s.own, st = s.steering, stated = h.stated;
      const right = wrong === 'engine' ? own.telegraph === stated.telegraph
        : wrong === 'mode' ? st.mode === 'auto'
        : st.mode === 'auto' && Math.abs(angleDelta(stated.course, st.setHeading)) <= G.courseDeg;
      if (right) h.fixedAt = time;
    }
  };
  return h;
}

/**
 * The traffic within `within` m, over the ground: how many, the nearest, and the one that will come
 * closest ahead of now (the least CPA with TCPA to come), each with its range and bearing (°T), CPA (m)
 * and TCPA (s).
 */
function closest(s, within) {
  const own = s.own;
  const vel = (x) => {
    const b = (x.heading ?? 0) * Math.PI / 180, sp = x.speed ?? 0;
    return [sp * Math.sin(b) + (x.drift?.[0] ?? 0), sp * Math.cos(b) + (x.drift?.[1] ?? 0)];
  };
  const [ove, ovn] = vel(own), ownV = { e: own.e, n: own.n, ve: ove, vn: ovn };
  let nearest = null, risk = null, count = 0;
  for (const t of s.traffic?.ships ?? []) {
    const range = Math.hypot(t.e - own.e, t.n - own.n);
    if (range > within) continue;
    count++;
    const [ve, vn] = vel(t), ap = approach(ownV, { e: t.e, n: t.n, ve, vn });
    const one = { range, bearing: norm360(Math.atan2(t.e - own.e, t.n - own.n) * 180 / Math.PI), cpa: ap.cpa, tcpa: ap.tcpa };
    if (!nearest || range < nearest.range) nearest = one;
    if (one.tcpa > 0 && (!risk || one.cpa < risk.cpa)) risk = one;
  }
  return count ? { count, nearest, risk } : null;
}

/** The briefing's task for the drill. */
export function handoverTask(h) {
  if (!h?.drill) return '';
  return `Take over the watch from the second officer (STCW A-VIII/2): go through the handover checks, query anything that does not agree with what he says, and take over only when satisfied, not while she is turning or a vessel is closing. Then put right what was wrong.`;
}

/** The debrief's rows for the drill. */
export function handoverRows(h, { over = false } = {}) {
  if (!h?.drill) return [];
  const G = HANDOVER_GUIDE, taken = h.takenAt !== null;
  const pending = (ok) => (ok ? true : over ? false : null);
  const missed = h.checks.filter((k) => h.done[k] === undefined || (taken && h.done[k] > h.takenAt));
  const rows = [
    {
      id: 'handover-checks', label: 'Handover checks done before taking over (STCW A-VIII/2, 3-1)',
      pass: taken ? missed.length === 0 : over ? false : null,
      value: missed.length ? `Not done: ${missed.map((k) => HANDOVER_CHECKS[k].toLowerCase()).join('; ')}` : `All ${h.checks.length} done`,
      at: null
    },
    {
      id: 'handover-query', label: 'What did not agree with the handover, queried before taking over',
      pass: h.wrong ? pending(h.found) : taken || over ? true : null,
      value: (h.queries.length ? h.queries.map((q) => `${HANDOVER_QUERIES[q.id]} at ${mmss(q.at)}${q.hit ? ' (it)' : ''}`).join('; ') : 'No query')
        + `. ${h.wrong ? `Did not agree: ${HANDOVER_QUERIES[h.wrong].toLowerCase()}` : 'Everything agreed'}`,
      at: h.queries.find((q) => q.hit)?.at ?? null
    },
    {
      id: 'handover-time', label: `Watch taken over within ${G.takeOverS / 60} min`,
      pass: taken ? h.takenAt <= G.takeOverS : over ? false : null,
      value: taken ? `At ${mmss(h.takenAt)}` : 'Not taken over', at: h.takenAt
    },
    {
      id: 'handover-defer', label: 'Not taken over while she was turning or a vessel was closing (para 24)',
      pass: taken ? !h.deferWhy : over ? false : null,
      value: !taken ? 'Not taken over' : h.deferWhy ? `Taken over ${h.deferWhy}` : 'Clear when taken over', at: h.takenAt
    }
  ];
  if (h.wrong) {
    rows.push({
      id: 'handover-fix', label: `Put right within ${G.fixS / 60} min of taking over`,
      pass: h.fixedAt !== null ? h.fixedAt - h.takenAt <= G.fixS : over ? false : null,
      value: h.fixedAt !== null ? `At ${mmss(h.fixedAt)}` : 'Not put right', at: h.fixedAt
    });
  }
  return rows;
}
