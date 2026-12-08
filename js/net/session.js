// A multiplayer exercise over the site's netplay (M15): the host's side (the muster, the world, the
// referee and what it sends) and a ship's station's side (its seat, the mirror of the traffic, the
// clock and its reports). Both take a netplay Session (`link`: on, send, sendToHost, id, hostId,
// transport) and never touch the page; js/main.js shows what they say.
import { STEP, WARPS } from '../sim.js';
import {
  MSG, encodeSetup, decodeSetup, encodeSeats, decodeSeats, encodeHello, decodeHello, encodeReq, decodeReq,
  encodeCmd, decodeCmd, decodeOwn, encodeOwn, decodeSnap, decodeShips, WARP_FACTORS
} from './codec.js';
import { createSeats } from './seats.js';
import { createWorld, seatSpecSeed } from './world.js';
import { createRemoteTraffic } from './mirror.js';
import { createClock } from './clock.js';

/** How often (Hz) the host sends the snapshot and a station its own ship: direct links, and the relays. */
export const RATES = Object.freeze({ direct: { snap: 4, own: 4 }, relays: { snap: 2, own: 1 } });
/** The fastest a station asks again for the traffic list or the set-up (s). */
export const REQ_GAP_S = 2;
/** How often a station without a seat says hello again (s). */
export const HELLO_GAP_S = 1.5;
/** The host answers a station's request for the whole list at most this often (s). */
const FULL_GAP_S = 2;

/**
 * Whether a link goes through relays (fewer messages a second): anything but a direct connection or
 * two tabs of one browser. Netplay's automatic link says which road it is on now.
 */
export const onRelays = (link) => !['peer', 'local'].includes(link?.transport?.kind);
const rates = (link) => (onRelays(link) ? RATES.relays : RATES.direct);
const warpCode = (i) => (WARP_FACTORS.includes(WARPS[i]) ? WARPS[i] : 1);

/** A tiny event hub for the page. */
function emitter() {
  const on = new Map();
  return {
    on(type, fn) { (on.get(type) ?? on.set(type, []).get(type)).push(fn); return () => { const a = on.get(type); a.splice(a.indexOf(fn), 1); }; },
    emit(type, data) { for (const fn of [...(on.get(type) ?? [])]) fn(data); }
  };
}

/**
 * The host (the instructor's station). Before the exercise it musters the trainees into seats; once it
 * starts, it runs the world, judges collisions between ships and sends the snapshot.
 * @param {object} link a netplay Session, as host
 * @param {object} p
 * @param {object} p.area the exercise's area (loaded)
 * @param {string} p.areaId its id
 * @param {number} p.seed the exercise's seed
 * @param {object} p.opts the conditions (codec SETUP_CHOICES: density, visibility, …)
 * @param {{ship:string, loading:string, name:string}} p.me the instructor's own ship
 */
export function createNetHost(link, { area, areaId, seed, opts, me }) {
  const ev = emitter();
  const seats = createSeats({ seed, mid: area.chart?.mid ?? 271 });
  const mine = seats.claim(link.id, { ship: me.ship, loading: me.loading, name: me.name }, 'instructor');
  let world = null, session = null, phase = 'muster';
  let sendClock = 0, acc = 0;
  const lastFull = new Map();
  const hostK = () => (world ? Math.round(world.time / STEP) : 0);
  const offs = [];

  const setupFor = (seat) => encodeSetup({
    area: areaId, seed, opts, on: phase === 'run', k: hostK(),
    w: session ? warpCode(session.warpIndex) : 1, p: !!session?.paused, seats: seats.public(), you: seat ? seat.seat : -1
  });
  const seatOf = (from) => (from && from.id !== link.id ? seats.byPeer(from.id) : null);
  function tellSeats() {
    link.send(MSG.seats, encodeSeats(seats.public()));
    ev.emit('seats', seats.public());
  }
  function sendFull(peer) {
    const now = world?.time ?? 0;
    if (now - (lastFull.get(peer) ?? -Infinity) < FULL_GAP_S && phase === 'run') return;
    lastFull.set(peer, now);
    link.send(MSG.ships, world.shipsFull(), peer);
  }
  /** Puts a trainee's ship in the running exercise, and gives her station the set-up and the traffic. */
  function launch(seat) {
    const pose = world.startFor(world.seatSpec(seat));
    seat.start = { e: pose.e, n: pose.n, heading: pose.heading, speed: pose.speed ?? 0 };
    world.addSeat(seat, seat.start);
    link.send(MSG.setup, setupFor(seat), seat.peer);
    sendFull(seat.peer);
  }

  offs.push(link.on(MSG.hello, (data, from) => {
    if (!from || from.id === link.id) return;
    const h = decodeHello(data);
    if (!h) return;
    if (h.mismatch) { link.send(MSG.cmd, encodeCmd({ kind: 'full', text: 'This exercise runs another version of bridge3d: reload the page.' }), from.id); return; }
    const had = seats.byPeer(from.id);
    const seat = had ?? seats.claim(from.id, { ship: h.ship, loading: h.loading, name: h.name });
    if (!seat) { link.send(MSG.cmd, encodeCmd({ kind: 'full', text: 'Every seat in this exercise is taken.' }), from.id); return; }
    if (!had) {
      if (phase === 'run') launch(seat);
      tellSeats();
    }
    if (had || phase !== 'run') link.send(MSG.setup, setupFor(seat), from.id);
  }));
  offs.push(link.on(MSG.own, (data, from) => {
    const seat = seatOf(from);
    if (!seat || !world) return;
    const msg = decodeOwn(data);
    if (!msg) return;
    const v = world.report(seat, msg);
    if (v === 'bot') { tellSeats(); ev.emit('note', `${seat.name}: reports beyond what her ship can do; the host steers her now.`); }
  }));
  offs.push(link.on(MSG.req, (data, from) => {
    const seat = seatOf(from);
    const what = decodeReq(data);
    if (!seat || !what) return;
    if (what === 'setup') link.send(MSG.setup, setupFor(seat), from.id);
    else if (world) sendFull(from.id);
  }));
  offs.push(link.on('player-leave', (p) => {
    if (!p || p.id === link.id) return;
    const seat = seats.byPeer(p.id);
    if (!seat) return;
    if (phase === 'muster') seats.leave(p.id);
    else seats.release(p.id);
    tellSeats();
  }));

  return {
    on: ev.on,
    seats,
    mine,
    get phase() { return phase; },
    get world() { return world; },
    /** The instructor's ship's session options (`net`), from the world; call `begin` with her session. */
    prepare() {
      world = createWorld({ area, seed, density: opts.density, drill: opts.drill, seats });
      const pose = world.startFor(world.seatSpec(mine));
      mine.start = { e: pose.e, n: pose.n, heading: pose.heading, speed: pose.speed ?? 0 };
      return { traffic: world.traffic, specSeed: seatSpecSeed(seed, mine.seat), name: mine.name, start: pose, seat: mine };
    },
    /** The exercise is on: the instructor's ship is `s`; every mustered trainee's ship joins. */
    begin(s) {
      session = s;
      world.setHostShip(mine, s.own);
      phase = 'run';
      for (const seat of seats.list) if (seat.state === 'human' && seat !== mine) launch(seat);
      tellSeats();
    },
    /**
     * After each frame of the instructor's session (real seconds `dt`): the referee, then what the
     * stations are sent. Once her own run is over the world runs on without her session.
     */
    tick(dt) {
      if (phase !== 'run' || !session) return;
      if (session.result) {
        // Her run is over: her ship lies stopped in everyone's traffic, and the world runs on.
        if (mine.state !== 'out') { world.out(mine); tellSeats(); }
        acc += dt * WARPS[session.warpIndex];
        for (let i = 0; acc >= STEP && i < 64; i++) { world.step(STEP); acc -= STEP; }
        if (acc >= STEP) acc = 0;
      }
      for (const hit of world.collisions()) {
        const seat = seats.get(hit.seat);
        if (seat === mine) session.strike(hit.with, hit.text);
        else if (seat?.peer) link.send(MSG.cmd, encodeCmd({ kind: 'strike', with: hit.with, text: hit.text }), seat.peer);
      }
      sendClock += dt;
      const gap = 1 / rates(link).snap;
      if (sendClock < gap) return;
      sendClock = Math.min(sendClock - gap, gap);
      const delta = world.shipsDelta();
      if (delta) link.send(MSG.ships, delta);
      link.send(MSG.snap, world.snapshot(hostK(), warpCode(session.warpIndex), session.paused && !session.result));
    },
    close() { for (const off of offs.splice(0)) off(); }
  };
}

/**
 * A ship's station: says hello until the host seats it, keeps a mirror of the host's traffic, runs its
 * own session to the host's clock and reports its ship.
 * @param {object} link a netplay Session, as guest
 * @param {{ship:string, loading:string, name:string}} me the ship she asks for
 * @param {{now?: () => number}} [o] the page's clock in ms (the tests give their own)
 */
export function createNetStation(link, me, { now = () => performance.now() } = {}) {
  const ev = emitter();
  let setup = null, mirror = null, clock = null, session = null, seat = null, seatList = [];
  let helloClock = HELLO_GAP_S, reqClock = 0, ownClock = 0, n = 0, wanted = null, closed = false, starting = false;
  const offs = [];
  const fromHost = (from) => !!from && !!link.hostId && from.id === link.hostId;
  const ask = (what) => {
    if (reqClock > 0) { wanted = what; return; }
    reqClock = REQ_GAP_S;
    wanted = null;
    link.sendToHost(MSG.req, encodeReq(what));
  };
  const hello = () => link.sendToHost(MSG.hello, encodeHello(me));

  offs.push(link.on(MSG.setup, (data, from) => {
    if (!fromHost(from)) return;
    const m = decodeSetup(data);
    if (!m) return;
    seatList = m.seats;
    const mineNow = m.you >= 0 ? m.seats.find((x) => x.seat === m.you) : null;
    const first = !setup;
    setup = m;
    if (mineNow) seat = mineNow;
    if (seat && !mirror) mirror = createRemoteTraffic({ selfId: seat.id });
    if (first) ev.emit('setup', m);
    ev.emit('seats', seatList);
    // The exercise is on and her ship has its start: the page makes her session (attach).
    if (m.on && seat?.start && !session && !starting) {
      starting = true;
      ev.emit('start', { setup: m, seat, net: { traffic: mirror, specSeed: seatSpecSeed(m.seed, seat.seat), name: seat.name, start: seat.start, seat } });
    }
  }));
  offs.push(link.on(MSG.seats, (data, from) => {
    if (!fromHost(from)) return;
    const list = decodeSeats(data);
    if (!list) return;
    seatList = list;
    if (seat) seat = list.find((x) => x.seat === seat.seat) ?? seat;
    ev.emit('seats', seatList);
  }));
  offs.push(link.on(MSG.ships, (data, from) => {
    if (!fromHost(from) || !mirror) return;
    const m = decodeShips(data);
    if (m && !mirror.applyShips(m)) ask('ships');
  }));
  offs.push(link.on(MSG.snap, (data, from) => {
    if (!fromHost(from)) return;
    // Snapshots and no exercise here: the set-up that started it went missing.
    if (!session && !starting && seat) { ask('setup'); return; }
    if (!mirror || !clock) return;
    const m = decodeSnap(data);
    if (!m) return;
    const hostT = clock.onSnap(m.k, m.w, m.p, now());
    if (hostT === null) return;
    if (mirror.applySnap(m, clock.local(hostT)).length || mirror.missed(m)) ask('ships');
  }));
  offs.push(link.on(MSG.cmd, (data, from) => {
    if (!fromHost(from)) return;
    const c = decodeCmd(data);
    if (!c) return;
    if (c.kind === 'strike' && session) session.strike(c.with, c.text);
    else if (c.kind === 'full') { ev.emit('refused', c.text); closed = true; }
  }));
  for (const t of ['net:down', 'closed']) offs.push(link.on(t, (m) => ev.emit('down', typeof m === 'string' ? m : 'The host has gone.')));

  return {
    on: ev.on,
    get setup() { return setup; },
    get seat() { return seat; },
    get seats() { return seatList; },
    get clock() { return clock; },
    get mirror() { return mirror; },
    /** Her session is made: from now its clock is the host's. */
    attach(s) {
      session = s;
      starting = false;
      clock = createClock();
      mirror.setTime(0);
      s.paused = true;
    },
    /**
     * One frame (real seconds `dt`, page time `nowMs`): hello until seated, the session to the host's
     * clock, and her ship's report.
     */
    tick(dt, nowMs = now()) {
      if (closed) return 0;
      reqClock = Math.max(0, reqClock - dt);
      if (reqClock === 0 && wanted) ask(wanted);
      if (!setup || (setup.on && !seat?.start)) {
        helloClock += dt;
        if (helloClock >= HELLO_GAP_S) { helloClock = 0; if (!setup) hello(); else ask('setup'); }
      }
      if (!session || !clock) return 0;
      if (!clock.synced) return 0;
      const steps = clock.drive(session, nowMs);
      // Pause and time warp are the host's: shown as they are.
      session.paused = clock.paused;
      const wi = WARPS.indexOf(clock.warp);
      if (wi >= 0) session.warpIndex = wi;
      ownClock += dt;
      const gap = 1 / rates(link).own;
      if (ownClock >= gap) {
        ownClock = Math.min(ownClock - gap, gap);
        const k = Math.round((session.time + clock.offset) / STEP);
        link.sendToHost(MSG.own, encodeOwn({ n: ++n, k, own: session.own, steerMode: session.steering.mode, setHeading: session.steering.setHeading ?? 0 }));
      }
      return steps;
    },
    close() { closed = true; for (const off of offs.splice(0)) off(); }
  };
}
