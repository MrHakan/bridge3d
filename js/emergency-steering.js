/**
 * The emergency steering drill (SOLAS V/26.4): the bridge loses its steering, a man goes to the steering
 * gear room, takes local control there, and she is steered by telephone orders until the fault is found.
 *
 * SOLAS V/26.4 asks for emergency steering drills at least once every three months, with direct control
 * within the steering gear compartment, the communications procedure with the navigation bridge and,
 * where applicable, the operation of alternative power supplies; V/26.6 asks for their date and details
 * to be recorded.
 *
 * Some minutes into the run (by seed) the steering control fails (js/faults.js `steering`, here taking NFU
 * with it): nothing on the bridge moves the rudder. The officer of the watch notes the time, announces it,
 * tries the other steering system and NFU, and sends a man aft. He is on station after a walk (by seed),
 * changes over to local control and reports ready. From then her helm orders go by the telephone: each
 * reaches him a few seconds later and is repeated back, and the rudder goes to it at the pumps' rate; he
 * reports the rudder when it is there. Now and then the line loses an order (nothing comes back) or he
 * asks for it again: she must give it again. A course ordered he steers by the gyro repeater aft. The
 * engine room finds the fault after a while (or once she has kept her on local control long enough);
 * then she orders the change-over back to bridge control, tries HAND and AUTO, and logs the drill.
 *
 * Kept free of the DOM so node tests can run it. The times, the line's losses and the limits are this
 * exercise's guides.
 */

import { RUDDER_MAX, groundVelocity } from './colreg/sim-core.js';
import { approach, TARGET_GUIDE } from './targets.js';

export const EMSTEER_DRILLS = Object.freeze({ off: 'Off', drill: 'On: the bridge loses its steering; steer from the steering gear room (SOLAS V/26.4)' });

export const EMSTEER_GUIDE = Object.freeze({
  /** The steering control fails this long into the run (s). */
  failMinS: 150, failMaxS: 330,
  /** The man sent aft is in the steering gear room this long after (s). */
  aftMinS: 45, aftMaxS: 150,
  /** He changes over to local control and reports ready in this long (s); back to bridge control in half. */
  changeMinS: 15, changeMaxS: 35,
  /** An order by telephone is repeated back this long after it is given (s). */
  phoneMinS: 2, phoneMaxS: 5,
  /** The share of orders the line loses (nothing comes back), and that he asks for again. Never the first. */
  lostShare: 0.12, queryShare: 0.08,
  /** The engine room finds the fault this long after the failure (s)… */
  engineerMinS: 14 * 60, engineerMaxS: 18 * 60,
  /** …or once she has been on local control this long (s), whichever comes first. */
  keepMinS: 5 * 60, keepMaxS: 8 * 60,
  /** The time noted and the failure announced within this (s) of it. */
  noteS: 60,
  /** A man sent aft within this (s) of the failure. */
  sendS: 180,
  /** An order not repeated back (or asked for again) given again within this (s). */
  againS: 20,
  /** A rudder this close to the order is at it (°). */
  atDeg: 1,
  /** Steering a course, the man aft uses up to this rudder (°); on course within this (°). */
  courseRudder: 20, onCourseDeg: 2,
  /** Back on bridge control: HAND tried once the rudder has moved this far in it (°), AUTO once held this long (s). */
  handDeg: 5, autoS: 30,
  /** Her track at the failure kept within this (NM), for information. */
  xtdNm: 0.5
});

/** Her orders by telephone, by id: words, and the rudder angle (°, + starboard) for the helm orders. */
export const ES_ORDERS = Object.freeze({
  mid: { words: 'Midships', angle: 0 },
  p5: { words: 'Port five', angle: -5 }, p10: { words: 'Port ten', angle: -10 }, p15: { words: 'Port fifteen', angle: -15 }, p20: { words: 'Port twenty', angle: -20 },
  hp: { words: 'Hard a-port', angle: -RUDDER_MAX },
  s5: { words: 'Starboard five', angle: 5 }, s10: { words: 'Starboard ten', angle: 10 }, s15: { words: 'Starboard fifteen', angle: 15 }, s20: { words: 'Starboard twenty', angle: 20 },
  hs: { words: 'Hard a-starboard', angle: RUDDER_MAX },
  steady: { words: 'Steady as she goes' },
  course: { words: 'Steer' },
  report: { words: 'Report the rudder angle' },
  emerg: { words: 'No. 2 power unit on the emergency supply' },
  main: { words: 'No. 2 power unit back on the main supply' },
  bridge: { words: 'Change over to bridge control' }
});

/** Who speaks on the telephone. */
export const ES_FROM = Object.freeze({ bridge: 'Bridge', aft: 'Steering gear room', engine: 'Engine room', note: '' });

const CAUSES = Object.freeze([
  'a blown fuse in the follow-up amplifier, renewed',
  'a loose plug on the steering control cabinet, made good',
  'the steering control supply breaker tripped, reset and holding',
  'a failed feedback unit on the rudder stock, changed for the spare'
]);

const NUM = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen',
  'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
const numWords = (n) => (n <= 20 ? NUM[n] : `${n < 30 ? 'twenty' : 'thirty'}${n % 10 ? `-${NUM[n % 10]}` : ''}`);
const NMI = 1852;
const RAD = Math.PI / 180;
const norm360 = (a) => ((a % 360) + 360) % 360;
const norm180 = (a) => norm360(a + 180) - 180;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const pad3 = (a) => String(Math.round(norm360(a)) % 360).padStart(3, '0');
const mmss = (s) => `${String(Math.floor(Math.max(0, s) / 60)).padStart(2, '0')}:${String(Math.floor(Math.max(0, s) % 60)).padStart(2, '0')}`;
const utcOf = (s) => new Date(Math.round(((s % 86400) + 86400) % 86400) * 1000).toISOString().slice(11, 19);

/** A rudder angle in words, as the steering gear room reports it: "starboard ten", "midships", "hard a-port". */
export function rudderWords(a) {
  const r = Math.round(a);
  if (r === 0) return 'midships';
  if (Math.abs(r) >= RUDDER_MAX) return r > 0 ? 'hard a-starboard' : 'hard a-port';
  return `${r > 0 ? 'starboard' : 'port'} ${numWords(Math.abs(r))}`;
}

/**
 * The drill: when the bridge loses its steering, the man sent aft, the orders by telephone and the
 * rudder's answer, the fault cleared, bridge control again, and its record.
 * @param {{drill?: boolean, rng?: () => number, guide?: typeof EMSTEER_GUIDE, utc0?: number, record?: {event: Function}|null}} [o]
 */
export function createEmergencySteering({ drill = false, rng = Math.random, guide = EMSTEER_GUIDE, utc0 = 0, record = null } = {}) {
  const G = guide;
  const u = (lo, hi) => lo + rng() * (hi - lo);
  // Drawn in a fixed order, so a seed gives the same drill.
  const failAt = Math.round(u(G.failMinS, G.failMaxS));
  const aftS = Math.round(u(G.aftMinS, G.aftMaxS));
  const changeS = Math.round(u(G.changeMinS, G.changeMaxS));
  const engineerS = Math.round(u(G.engineerMinS, G.engineerMaxS));
  const keepS = Math.round(u(G.keepMinS, G.keepMaxS));
  const cause = CAUSES[Math.floor(rng() * CAUSES.length) % CAUSES.length];
  // What is due: the man's arrival, his answers, the engine room's call ({at, run}), in time order.
  const due = [];
  const later = (at, run) => {
    let i = due.length;
    while (i > 0 && due[i - 1].at > at) i--;
    due.splice(i, 0, { at, run });
  };
  const say = (at, from, text) => {
    e.phone.push({ at, from, text });
    if (from === 'note') note(at, text);
    else note(at, `Telephone, ${ES_FROM[from].toLowerCase()}: "${text}"`);
  };
  const note = (at, text) => record?.event(at, 'note', text);
  // The ship as the step last saw it (heading true, rudder, gyro error): for the man's reports.
  const ship = { heading: 0, rudder: 0, gyroErr: 0 };
  const gyro = () => norm360(ship.heading + ship.gyroErr);
  // Her own ship's ground velocity, made once.
  const ownV = { e: 0, n: 0, ve: 0, vn: 0 };
  const tgtV = { e: 0, n: 0, ve: 0, vn: 0 };
  let sampleClock = 0, autoClock = 0, lastRudder = null;

  const e = {
    drill,
    failAt: drill ? failAt : null,
    /** 'before' the failure, 'failed', 'restored' (the fault cleared), 'done' (logged). */
    state: 'before',
    failedAt: null, notedAt: null, announcedAt: null, otherAt: null, nfuAt: null,
    sentAt: null, onStationAt: null, localAt: null,
    restoredAt: null, cause: null, bridgeAt: null, handAt: null, autoAt: null, loggedAt: null,
    /** The change-over switch in the steering gear room: 'bridge' or 'local'. */
    switch: 'bridge',
    /** The bridge's steering control system selected (1 or 2): the other one is tried after the failure. */
    system: 1,
    /** Each power unit's supply: 'main' or 'emergency'; and when the emergency supply was first tried. */
    supply: ['main', 'main'],
    altAt: null,
    /** What the man aft steers to now: {kind: 'rudder', angle} or {kind: 'course', course, on}; null before local. */
    steer: null,
    /** The orders she gave by telephone: when, the id and words, the line ('ok', 'lost', 'query'), when repeated back and reported. */
    orders: [],
    /** The telephone and the notes: when, who ('bridge', 'aft', 'engine', 'note') and the words. */
    phone: [],
    /** Her track at the failure (m, °) and how far off it she went (m, + starboard), and her heading's furthest off it (°). */
    track: null,
    /** The nearest ship while she was on emergency steering (m) and the least CPA within the TCPA guide (m). */
    closest: { d: Infinity, at: null, name: '' },
    leastCpa: { cpa: Infinity, at: null, name: '' },

    get onLocal() { return e.switch === 'local'; },
    /** While the bridge is without its own steering: the failure until bridge control again (or the fault cleared, if no one went aft). */
    get emergency() { return e.failedAt !== null && e.bridgeAt === null && !(e.restoredAt !== null && e.localAt === null); },
    /** What she should do next, for the panel. */
    get next() {
      if (!drill) return '';
      if (e.state === 'before') return 'Bridge control. Steering normal, both power units running.';
      if (e.state === 'done') return 'Drill logged. Bridge control.';
      if (e.state === 'restored') {
        if (e.switch === 'local') return 'The engine room has cleared the fault: order the change-over to bridge control.';
        return e.handAt === null || e.autoAt === null ? 'Bridge control: test HAND and AUTO, then log the drill.' : 'HAND and AUTO tested: log the drill.';
      }
      if (e.localAt !== null) return 'Local control aft: give helm orders by telephone. Each is repeated back; give again any that is not.';
      if (e.onStationAt !== null) return 'The man aft is changing over to local control.';
      if (e.sentAt !== null) return 'A man is on his way to the steering gear room.';
      const left = [e.notedAt === null && 'note the time', e.announcedAt === null && 'announce it', e.otherAt === null && 'try the other steering system', e.nfuAt === null && 'try NFU'].filter(Boolean);
      return left.length ? `The bridge has lost its steering: ${left.join(', ')}; then send a man to the steering gear room.` : 'Send a man to the steering gear room.';
    },

    /**
     * Each step, after the ship model's: the failure when it is due, what the telephone brings, the
     * rudder's order aft, and her track and the traffic while she is on emergency steering.
     * @param {number} time
     * @param {{faults: object, own: object, steering: {mode: string}, ships?: object[], dt?: number}} ctx
     */
    step(time, { faults, own, steering, ships = [], dt = 0.25 }) {
      if (!drill) return;
      ship.heading = own.heading; ship.rudder = own.rudder ?? 0; ship.gyroErr = own.gyroErr ?? 0;
      if (e.state === 'before' && time >= failAt) {
        e.state = 'failed'; e.failedAt = time;
        faults.inject('steering', { nfu: false });
        e.track = { e: own.e, n: own.n, heading: own.heading, xtd: 0, off: 0 };
      }
      while (due.length && due[0].at <= time) due.shift().run(faults);
      if (e.state === 'failed' && e.nfuAt === null && steering.mode === 'nfu') e.nfuAt = time;
      // The fault found: by the engine room in its time, or once she has kept her on local control long enough.
      if (e.state === 'failed' && (time >= e.failedAt + engineerS || (e.localAt !== null && time >= e.localAt + keepS))) {
        e.state = 'restored'; e.restoredAt = time; e.cause = cause;
        say(time, 'engine', `Bridge, engine room: we found it, ${cause}. Bridge steering control is ready.`);
        faults.clear('steering');
      }
      // The rudder aft: to the order, or a course by the gyro repeater.
      if (e.switch === 'local' && e.steer) {
        let want = 0;
        if (e.steer.kind === 'rudder') want = e.steer.angle;
        else {
          const err = norm180(e.steer.course - gyro()), rotMax = own.handling?.rotMax ?? 0.5, rot = own.rot ?? 0;
          const wantRot = clamp(err * 0.06, -0.55 * rotMax, 0.55 * rotMax);
          want = clamp((wantRot - rot) / rotMax * RUDDER_MAX * 2.2 + err * 0.4, -G.courseRudder, G.courseRudder);
          if (!e.steer.on && Math.abs(err) <= G.onCourseDeg) {
            e.steer.on = true;
            say(time, 'aft', `Steady on ${pad3(e.steer.course)}, sir.`);
          }
        }
        faults.local = want;
        const o = e.steer.order;
        if (o && o.reportAt === null && e.steer.kind === 'rudder' && Math.abs(ship.rudder - want) <= G.atDeg) {
          o.reportAt = time;
          say(time, 'aft', `Rudder ${rudderWords(want)}, sir.`);
        }
      }
      // Back on bridge control: HAND and AUTO tried.
      if (e.state === 'restored' && e.switch === 'bridge') {
        if (lastRudder !== null && steering.mode === 'hand' && e.handAt === null) {
          handTravel += Math.abs(ship.rudder - lastRudder);
          if (handTravel >= G.handDeg) e.handAt = time;
        }
        autoClock = steering.mode === 'auto' ? autoClock + dt : 0;
        if (e.autoAt === null && autoClock >= G.autoS) e.autoAt = time;
        lastRudder = ship.rudder;
      }
      if (!e.emergency) return;
      sampleClock += dt;
      if (sampleClock < 1) return;
      sampleClock = 0;
      // Her track at the failure: how far off it, and her heading off it.
      const t = e.track, h = t.heading * RAD;
      const xtd = (own.e - t.e) * Math.cos(h) - (own.n - t.n) * Math.sin(h);
      if (Math.abs(xtd) > Math.abs(t.xtd)) t.xtd = xtd;
      t.off = Math.max(t.off, Math.abs(norm180(own.heading - t.heading)));
      const [ve, vn] = groundVelocity(own);
      ownV.e = own.e; ownV.n = own.n; ownV.ve = ve; ownV.vn = vn;
      for (const s of ships) {
        if (s.alive === false || !s.spec) continue;
        const d = Math.hypot(s.e - own.e, s.n - own.n);
        if (d < e.closest.d) { e.closest.d = d; e.closest.at = time; e.closest.name = s.spec.name ?? ''; }
        const [sve, svn] = groundVelocity(s);
        tgtV.e = s.e; tgtV.n = s.n; tgtV.ve = sve; tgtV.vn = svn;
        const a = approach(ownV, tgtV);
        if (a.tcpa >= 0 && a.tcpa <= TARGET_GUIDE.tcpaMin * 60 && a.cpa < e.leastCpa.cpa) { e.leastCpa.cpa = a.cpa; e.leastCpa.at = time; e.leastCpa.name = s.spec.name ?? ''; }
      }
    },

    /** The time of the failure noted (once). */
    noteTime(time) {
      if (!drill || e.failedAt === null || e.notedAt !== null) return false;
      e.notedAt = time;
      say(time, 'note', `Steering failure at ${utcOf(utc0 + e.failedAt)} UTC: time noted at ${utcOf(utc0 + time)}.`);
      return true;
    },
    /** The failure announced: the master called and the engine room told (once). */
    announce(time) {
      if (!drill || e.failedAt === null || e.announcedAt !== null) return false;
      e.announcedAt = time;
      say(time, 'note', 'Steering failure announced: the master called, the engine room told.');
      return true;
    },
    /** The other steering control system selected on the bridge: no answer while the fault is on. */
    otherSystem(time) {
      if (!drill || e.failedAt === null) return false;
      e.system = e.system === 1 ? 2 : 1;
      if (e.otherAt === null && e.state === 'failed') e.otherAt = time;
      const dead = e.state === 'failed';
      say(time, 'note', `Steering control system No. ${e.system} selected on the bridge${dead ? ': the rudder does not answer.' : '.'}`);
      return true;
    },
    /** A man sent to the steering gear room (once): on station, then local control, in their time. */
    send(time) {
      if (!drill || e.state !== 'failed' || e.sentAt !== null) return false;
      e.sentAt = time;
      say(time, 'note', 'A man sent to the steering gear room, and the engine room told.');
      later(time + aftS, () => {
        e.onStationAt = e.sentAt + aftS;
        say(e.onStationAt, 'aft', 'Steering gear room, on station, sir. Changing over to local control.');
        later(e.onStationAt + changeS, (faults) => {
          e.localAt = e.onStationAt + changeS;
          e.switch = 'local';
          // He takes the rudder where it is, and holds it there.
          e.steer = { kind: 'rudder', angle: Math.round(ship.rudder), order: null };
          faults.local = e.steer.angle;
          say(e.localAt, 'aft', 'Steering gear room, local control, ready.');
        });
      });
      return true;
    },
    /**
     * An order by telephone: an id of ES_ORDERS, and the course (°) for 'course'. Returns the order made
     * (or null when there is no one aft to take it). The man repeats it back after the line's delay, or
     * the line loses it, or he asks for it again.
     */
    order(time, id, value) {
      if (!drill || !ES_ORDERS[id] || e.failedAt === null) return null;
      const def = ES_ORDERS[id];
      const course = id === 'course' && Number.isFinite(value) && value >= 0 && value < 360 ? Math.round(value) % 360 : null;
      const words = id === 'course' ? (course === null ? 'Steer… (the course not clear)' : `Steer ${pad3(course)}`) : def.words;
      say(time, 'bridge', `${words}.`);
      if (e.onStationAt === null || time < e.onStationAt) {
        say(time, 'note', 'No answer from the steering gear room: nobody is there.');
        return null;
      }
      const delay = u(G.phoneMinS, G.phoneMaxS);
      const r = rng();
      const first = !e.orders.some((x) => x.line === 'ok');
      // A course not given clearly is always asked for again; the line loses or garbles one now and then.
      const line = id === 'course' && course === null ? 'query' : first ? 'ok' : r < G.lostShare ? 'lost' : r < G.lostShare + G.queryShare ? 'query' : 'ok';
      const o = { at: time, id, words, course, line, repeatAt: null, reportAt: null };
      e.orders.push(o);
      if (line === 'lost') return o;
      later(time + delay, () => {
        const at = time + delay;
        if (line === 'query') { say(at, 'aft', id === 'course' && course === null ? 'Say again the course, sir?' : 'Say again, sir? The line is bad.'); return; }
        o.repeatAt = at;
        hear(o, at);
      });
      return o;
    },
    /** The drill logged (SOLAS V/26.6): once she has bridge control again. */
    log(time) {
      if (!drill || e.state !== 'restored' || e.switch !== 'bridge') return false;
      e.loggedAt = time; e.state = 'done';
      const rel = (t) => (t === null ? 'not done' : `+${mmss(t - e.failedAt)}`);
      const n = e.orders.length;
      note(time, `Log: emergency steering drill (SOLAS V/26.4). Bridge steering control lost at ${utcOf(utc0 + e.failedAt)} UTC; `
        + `a man sent aft ${rel(e.sentAt)}, local control ${rel(e.localAt)}; ${n} order${n === 1 ? '' : 's'} by telephone; `
        + `fault: ${e.cause}; bridge control ${e.bridgeAt === null ? 'without change-over' : rel(e.bridgeAt)}; HAND ${e.handAt === null ? 'not tested' : 'tested'}, AUTO ${e.autoAt === null ? 'not tested' : 'tested'}.`);
      e.phone.push({ at: time, from: 'note', text: 'The drill entered in the log book.' });
      return true;
    }
  };
  let handTravel = 0;

  /** The man aft acts on an order he has heard and repeated back. */
  function hear(o, at) {
    const id = o.id, def = ES_ORDERS[id];
    if (id === 'report') { say(at, 'aft', `Rudder ${rudderWords(ship.rudder)}, sir.`); return; }
    if (id === 'emerg' || id === 'main') {
      say(at, 'aft', `${def.words}, sir.`);
      later(at + 8, () => {
        e.supply[1] = id === 'emerg' ? 'emergency' : 'main';
        if (id === 'emerg' && e.altAt === null) e.altAt = at + 8;
        say(at + 8, 'aft', id === 'emerg' ? 'No. 2 power unit running on the emergency supply, sir.' : 'No. 2 power unit running on the main supply, sir.');
      });
      return;
    }
    if (id === 'bridge') {
      if (e.switch !== 'local') { say(at, 'aft', 'On bridge control already, sir.'); return; }
      if (e.state === 'failed') { say(at, 'aft', 'The engine room has not cleared the fault yet, sir. Staying on local control.'); return; }
      say(at, 'aft', 'Change over to bridge control, sir.');
      const half = Math.round(changeS / 2);
      later(at + half, (f) => {
        e.switch = 'bridge'; e.steer = null; f.local = null;
        e.bridgeAt = at + half; lastRudder = null;
        if (e.supply[1] !== 'main') e.supply[1] = 'main';
        say(e.bridgeAt, 'aft', 'Change-over switch at bridge control, sir. The bridge has the steering.');
      });
      return;
    }
    if (e.switch !== 'local') { say(at, 'aft', e.localAt === null ? 'Not on local control yet, sir. Wait one.' : 'On bridge control, sir.'); return; }
    say(at, 'aft', `${o.words}, sir.`);
    if (def.angle !== undefined) e.steer = { kind: 'rudder', angle: def.angle, order: o };
    else {
      const course = id === 'steady' ? Math.round(gyro()) % 360 : o.course;
      e.steer = { kind: 'course', course, on: false, order: o };
      if (id === 'steady') { o.course = course; say(at, 'aft', `Steering ${pad3(course)}, sir.`); }
    }
  }

  return e;
}

/** The briefing's task for the drill. */
export function emsteerTask(e) {
  if (!e?.drill) return '';
  return 'Emergency steering drill (SOLAS V/26.4): some minutes into the run the bridge loses its steering. Note the time, announce it, try the other steering system and NFU, then send a man to the steering gear room and steer her by telephone orders to him, each repeated back, keeping her clear of the traffic. When the fault is cleared, order the change-over to bridge control, test HAND and AUTO, and log the drill.';
}

/** The telephone's lines as the panel and the debrief show them. */
export function phoneLine(p, utc0 = 0) {
  return `${utcOf(utc0 + p.at)} ${p.from === 'note' ? '' : `${ES_FROM[p.from]}: `}${p.text}`;
}

/** The orders not repeated back (lost, or asked for again), each with the time until the next order (s) or null. */
function unanswered(e) {
  const out = [];
  e.orders.forEach((o, i) => {
    if (o.line === 'ok') return;
    const next = e.orders[i + 1];
    out.push({ o, again: next ? next.at - o.at : null });
  });
  return out;
}

/** The debrief's rows for the drill. */
export function emsteerRows(e, { over = false, result = null } = {}) {
  if (!e?.drill) return [];
  const G = EMSTEER_GUIDE;
  if (e.failedAt === null) {
    return [{ id: 'emsteer-sent', label: 'Emergency steering drill (SOLAS V/26.4)', pass: null, value: 'The bridge had not lost its steering yet', at: null }];
  }
  const done = (ok) => (ok ? true : over ? false : null);
  const rel = (t) => `+${mmss(t - e.failedAt)}`;
  const noted = e.notedAt !== null && e.announcedAt !== null;
  const tried = [e.otherAt, e.nfuAt].filter((t) => t !== null);
  const firstTry = tried.length ? Math.min(...tried) : null;
  const triedFirst = firstTry !== null && (e.sentAt === null || firstTry <= e.sentAt);
  const miss = unanswered(e);
  const late = miss.filter((m) => m.again === null || m.again > G.againS);
  const heard = e.orders.filter((o) => o.repeatAt !== null).length;
  const n = e.orders.length;
  const back = e.localAt === null ? e.restoredAt !== null : e.bridgeAt !== null;
  const t = e.track;
  // A collision or a grounding while the bridge had no steering of its own.
  const lost = (result?.kind === 'collision' || result?.kind === 'grounding') && e.emergency ? { kind: result.kind, at: result.time ?? null } : null;
  return [
    {
      id: 'emsteer-noted', label: `Steering failure: time noted and announced within ${G.noteS} s`,
      pass: noted ? Math.max(e.notedAt, e.announcedAt) - e.failedAt <= G.noteS : over ? false : null,
      value: `Failure at ${mmss(e.failedAt)}; time noted ${e.notedAt === null ? 'not' : rel(e.notedAt)}, announced ${e.announcedAt === null ? 'not' : rel(e.announcedAt)}`,
      at: e.failedAt
    },
    {
      id: 'emsteer-tried', label: 'The other steering system or NFU tried before sending aft',
      pass: triedFirst ? true : e.sentAt !== null || over ? false : null,
      value: `Other system ${e.otherAt === null ? 'not tried' : rel(e.otherAt)}; NFU ${e.nfuAt === null ? 'not tried' : rel(e.nfuAt)}`,
      at: firstTry
    },
    {
      id: 'emsteer-sent', label: `A man sent to the steering gear room within ${G.sendS / 60} min; local control`,
      pass: e.sentAt !== null ? e.sentAt - e.failedAt <= G.sendS : over || e.restoredAt !== null ? false : null,
      value: e.sentAt === null ? 'Nobody sent to the steering gear room: the bridge was without steering until the fault was cleared'
        : `Sent ${rel(e.sentAt)}; on station ${e.onStationAt === null ? '—' : rel(e.onStationAt)}; local control ready ${e.localAt === null ? '—' : rel(e.localAt)}`,
      at: e.sentAt ?? e.failedAt
    },
    {
      id: 'emsteer-orders', label: `Helm orders by telephone repeated back; any not repeated back given again within ${G.againS} s`,
      pass: e.localAt === null ? (over || e.restoredAt !== null ? false : null) : n === 0 ? (over || back ? false : null) : late.length ? false : true,
      value: e.localAt === null ? 'No orders: nobody had local control aft'
        : `${n} order${n === 1 ? '' : 's'}, ${heard} repeated back${miss.length ? `; ${miss.length} not (${miss.filter((m) => m.o.line === 'lost').length} lost on the line, ${miss.filter((m) => m.o.line === 'query').length} asked for again)` : ''}${late.length ? `; ${late.length} not given again in time (${late.map((m) => `"${m.o.words}" at ${rel(m.o.at)}`).join(', ')})` : ''}`,
      at: late[0]?.o.at ?? null
    },
    {
      id: 'emsteer-track', label: `Her track at the failure (for information; guide ${G.xtdNm} NM)`,
      pass: null,
      value: `Off it up to ${(Math.abs(t.xtd) / NMI).toFixed(2)} NM${Math.abs(t.xtd) >= 1 ? ` to ${t.xtd > 0 ? 'starboard' : 'port'}` : ''}; heading up to ${Math.round(t.off)}° off ${pad3(t.heading)}°`,
      at: null
    },
    {
      id: 'emsteer-safe', label: 'Kept safe on emergency steering: no collision or grounding (closest ship and least CPA for information)',
      pass: lost ? false : back || over ? true : null,
      value: `${lost ? `${lost.kind === 'collision' ? 'Collision' : 'Grounding'} at ${mmss(lost.at)}; ` : ''}closest ship ${Number.isFinite(e.closest.d) ? `${(e.closest.d / NMI).toFixed(2)} NM${e.closest.name ? ` (${e.closest.name})` : ''}` : '—'}; least CPA ${Number.isFinite(e.leastCpa.cpa) ? `${(e.leastCpa.cpa / NMI).toFixed(2)} NM${e.leastCpa.name ? ` (${e.leastCpa.name})` : ''}` : '—'}`,
      at: lost?.at ?? e.closest.at
    },
    {
      id: 'emsteer-power', label: 'Alternative power supply: a power unit run on the emergency supply',
      pass: e.altAt !== null ? true : over || e.state === 'done' ? false : null,
      value: e.altAt === null ? 'Not tried' : `No. 2 on the emergency supply ${rel(e.altAt)}`,
      at: e.altAt
    },
    {
      id: 'emsteer-back', label: 'Bridge control again: change-over, HAND and AUTO tested, the drill logged (SOLAS V/26.6)',
      pass: done(back && e.handAt !== null && e.autoAt !== null && e.loggedAt !== null),
      value: `${e.restoredAt === null ? 'Fault not cleared' : `Fault cleared ${rel(e.restoredAt)} (${e.cause})`}; change-over ${e.localAt === null ? 'not needed' : e.bridgeAt === null ? 'not ordered' : rel(e.bridgeAt)}; HAND ${e.handAt === null ? 'not tested' : 'tested'}, AUTO ${e.autoAt === null ? 'not tested' : 'tested'}; ${e.loggedAt === null ? 'not logged' : `logged ${rel(e.loggedAt)}`}`,
      at: e.loggedAt
    }
  ];
}
