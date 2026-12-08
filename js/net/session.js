// A multiplayer exercise over the site's netplay (M15): the host's side (the muster, the world, the
// referee and what it sends) and a ship's station's side (its seat, the mirror of the traffic, the
// clock and its reports). Both take a netplay Session (`link`: on, send, sendToHost, id, hostId,
// transport) and never touch the page; js/main.js shows what they say.
import { STEP, WARPS } from '../sim.js';
import {
  MSG, encodeSetup, decodeSetup, encodeSeats, decodeSeats, encodeHello, decodeHello, encodeReq, decodeReq,
  encodeCmd, decodeCmd, decodeOwn, encodeOwn, decodeSnap, decodeShips, encodeEnd, decodeEnd, encodeDebrief, decodeDebrief, WARP_FACTORS
} from './codec.js';
import { createSeats } from './seats.js';
import { createWorld, seatSpecSeed } from './world.js';
import { createRemoteTraffic } from './mirror.js';
import { createClock, LEAD_S } from './clock.js';

/** How often (Hz) the host sends the snapshot and a station its own ship: direct links, and the relays. */
export const RATES = Object.freeze({ direct: { snap: 4, own: 4 }, relays: { snap: 2, own: 1 } });
/** The fastest a station asks again for the traffic list or the set-up (s). */
export const REQ_GAP_S = 2;
/** How often a station without a seat says hello again (s). */
export const HELLO_GAP_S = 1.5;
/** The host answers a station's request for the whole list at most this often (s). */
const FULL_GAP_S = 2;
/** A station reports an order at once, but not more often than this (s). */
const ORDER_GAP_S = 0.2;
/** The fastest time warp of an exercise: on a direct link, and through the relays. */
export const MAX_WARP = Object.freeze({ direct: 8, relays: 4 });
/** How long a station waits for a host gone quiet before her run is over (s). */
export const HOST_GONE_S = 30;

/**
 * Whether a link goes through relays (fewer messages a second): anything but a direct connection or
 * two tabs of one browser. Netplay's automatic link says which road it is on now.
 */
export const onRelays = (link) => !['peer', 'local'].includes(link?.transport?.kind);
const rates = (link) => (onRelays(link) ? RATES.relays : RATES.direct);
const warpCode = (i) => (WARP_FACTORS.includes(WARPS[i]) ? WARPS[i] : 1);
/** The highest time warp (an index of WARPS) the host may set on this link. */
export function maxWarpIndex(link) {
  const lim = onRelays(link) ? MAX_WARP.relays : MAX_WARP.direct;
  let i = 0;
  WARPS.forEach((w, k) => { if (w <= lim) i = k; });
  return i;
}

const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
/** SHA-256 of a string, in hex. */
export async function sha256Hex(text) {
  return hex(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
}

/**
 * A station's rejoin keys for exercise `code` (M15c): a fresh 128-bit key, of which the host holds
 * only the hash (`rejoin`), and the key kept from before a reload (`proof`), if any. `keep()` stores the
 * fresh key in the tab once she has her seat; until then the one from before stays.
 */
export async function rejoinKeys(code, store = globalThis.sessionStorage) {
  const slot = `bridge3d.rejoin.${code}`;
  let proof = null;
  try { proof = store?.getItem(slot) ?? null; } catch { /* storage off */ }
  if (proof !== null && !/^[0-9a-f]{32}$/.test(proof)) proof = null;
  const key = hex(globalThis.crypto.getRandomValues(new Uint8Array(16)));
  return {
    rejoin: await sha256Hex(key), proof,
    keep() { try { store?.setItem(slot, key); } catch { /* storage off */ } }
  };
}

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
  let world = null, session = null, phase = 'muster', closed = false;
  let sendClock = 0, acc = 0;
  const lastFull = new Map();
  const hostK = () => (world ? Math.round(world.time / STEP) : 0);
  const offs = [];

  const setupFor = (seat) => encodeSetup({
    area: areaId, seed, opts, on: phase === 'run', k: hostK(),
    w: session ? warpCode(session.warpIndex) : 1, p: !!session?.paused, seats: seats.public(), you: seat ? seat.seat : -1
  });
  const seatOf = (from) => (from && from.id !== link.id ? seats.byPeer(from.id) : null);
  const say = (peer, kind, text) => link.send(MSG.cmd, encodeCmd({ kind, text }), peer);
  const proving = new Set();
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
  /**
   * Puts a trainee's ship in the running exercise, and gives her station the set-up and the traffic.
   * False when there is no clear water left for her.
   */
  function launch(seat) {
    const pose = world.startFor(world.seatSpec(seat));
    if (!pose) return false;
    seat.start = { e: pose.e, n: pose.n, heading: pose.heading, speed: pose.speed ?? 0 };
    world.addSeat(seat, seat.start);
    link.send(MSG.setup, setupFor(seat), seat.peer);
    sendFull(seat.peer);
    return true;
  }
  /** A trainee takes a ship under way (her own again, or one the host steered): as the host has her now. */
  function handOver(seat) {
    const state = world.take(seat);
    link.send(MSG.setup, setupFor(seat), seat.peer);
    link.send(MSG.cmd, encodeCmd({ kind: 'take', text: `You have the con of ${seat.name}.`, state }), seat.peer);
    sendFull(seat.peer);
    ev.emit('note', `${seat.name}: a trainee has the con again.`);
  }
  /** A seat for a station (a new one, or one the host keeps going), or a word why not. */
  function seatNew(peer, h) {
    const seat = seats.claim(peer, { ship: h.ship, loading: h.loading, name: h.name, rejoinHash: h.rejoin });
    if (!seat) { say(peer, 'full', 'Every seat in this exercise is taken.'); return; }
    if (phase === 'run') {
      if (world.shipOf(seat.seat)) handOver(seat);
      else if (!launch(seat)) { seats.leave(peer); say(peer, 'full', 'There is no clear water left for another ship in this exercise.'); return; }
    } else link.send(MSG.setup, setupFor(seat), peer);
    tellSeats();
  }
  /** A station back after a reload proves her rejoin key: her seat, if she has one. */
  async function prove(peer, h) {
    proving.add(peer);
    let seat = null;
    try { seat = seats.rejoin(peer, await sha256Hex(h.proof), h.rejoin); }
    finally { proving.delete(peer); }
    if (closed) return;
    if (!seat) { seatNew(peer, h); return; }
    if (seat.state === 'out') { say(peer, 'off', `The run of ${seat.name} in this exercise is over.`); return; }
    if (phase === 'run') handOver(seat);
    else link.send(MSG.setup, setupFor(seat), peer);
    tellSeats();
  }
  /** Her trainee has gone: the host keeps her ship going. */
  function drop(seat, why) {
    world?.bot(seat);
    tellSeats();
    ev.emit('note', `${seat.name}: ${why}; the host steers her now.`);
  }

  offs.push(link.on(MSG.hello, (data, from) => {
    if (!from || from.id === link.id || proving.has(from.id)) return;
    const h = decodeHello(data);
    if (!h) return;
    if (h.mismatch) { say(from.id, 'full', 'This exercise runs another version of bridge3d: reload the page.'); return; }
    if (seats.barred(from.id)) { say(from.id, 'off', 'The host has taken your ship from you in this exercise.'); return; }
    const had = seats.byPeer(from.id);
    if (had) { link.send(MSG.setup, setupFor(had), from.id); return; }
    if (h.proof) { prove(from.id, h); return; }
    seatNew(from.id, h);
  }));
  offs.push(link.on(MSG.own, (data, from) => {
    if (!world || !from || from.id === link.id) return;
    let seat = seatOf(from);
    if (!seat) {
      // Her link went quiet long enough for netplay to take her for gone, and lives on: hers again.
      const back = seats.list.find((x) => x.state === 'bot' && x.lastPeer === from.id);
      if (back && phase === 'run' && seats.claim(from.id) === back) { handOver(back); tellSeats(); }
      return;
    }
    const msg = decodeOwn(data);
    if (!msg) return;
    const peer = seat.peer;
    const v = world.report(seat, msg);
    if (v === 'bot') {
      say(peer, 'off', 'Your reports went beyond what your ship can do: the host steers her from now.');
      drop(seat, 'reports beyond what her ship can do');
    }
  }));
  offs.push(link.on(MSG.req, (data, from) => {
    const seat = seatOf(from);
    const what = decodeReq(data);
    if (!seat || !what) return;
    if (what === 'setup') link.send(MSG.setup, setupFor(seat), from.id);
    else if (world) sendFull(from.id);
  }));
  offs.push(link.on(MSG.debrief, (data, from) => {
    const seat = seatOf(from);
    const m = decodeDebrief(data);
    if (!seat || !m || !world || seat.state !== 'human') return;
    world.out(seat);
    tellSeats();
    ev.emit('note', `${seat.name}: ${m.result.text}`);
  }));
  offs.push(link.on('player-leave', (p) => {
    if (!p || p.id === link.id) return;
    if (phase === 'muster') { if (seats.leave(p.id)) tellSeats(); return; }
    const seat = seats.release(p.id);
    if (seat) drop(seat, 'her station has gone quiet');
  }));

  return {
    on: ev.on,
    seats,
    mine,
    get phase() { return phase; },
    get world() { return world; },
    /** The highest time warp (an index of WARPS) on this link. */
    maxWarp: () => maxWarpIndex(link),
    /** The instructor's ship's session options (`net`), from the world; call `begin` with her session. */
    prepare() {
      world = createWorld({ area, seed, density: opts.density, drill: opts.drill, seats });
      const pose = world.startFor(world.seatSpec(mine));
      mine.start = { e: pose.e, n: pose.n, heading: pose.heading, speed: pose.speed ?? 0 };
      return { traffic: world.traffic, specSeed: seatSpecSeed(seed, mine.seat), name: mine.name, start: pose, seat: mine, t0: 0 };
    },
    /** The exercise is on: the instructor's ship is `s`; every mustered trainee's ship joins. */
    begin(s) {
      session = s;
      world.setHostShip(mine, s.own);
      phase = 'run';
      for (const seat of seats.list) {
        if (seat.state !== 'human' || seat === mine || launch(seat)) continue;
        say(seat.peer, 'full', 'There is no clear water left for another ship in this exercise.');
        seats.leave(seat.peer);
      }
      tellSeats();
    },
    /**
     * After each frame of the instructor's session (real seconds `dt`): the referee, then what the
     * stations are sent. Once her own run is over the world runs on without her session.
     */
    tick(dt) {
      if (phase !== 'run' || !session) return;
      // The fastest warp is the link's: through the relays the snapshots come too seldom for more.
      const lim = maxWarpIndex(link);
      if (session.warpIndex > lim) session.warpIndex = lim;
      if (session.result) {
        // Her run is over: her ship lies stopped in everyone's traffic, and the world runs on.
        if (mine.state !== 'out') { world.out(mine); tellSeats(); }
        // Her pause and warp end with her run (sim.js): the world runs on in real time.
        acc += dt;
        for (let i = 0; acc >= STEP && i < 64; i++) { world.step(STEP); acc -= STEP; }
        if (acc >= STEP) acc = 0;
      }
      let outs = 0;
      for (const hit of world.collisions()) {
        const seat = seats.get(hit.seat);
        if (seat === mine) session.strike(hit.with, hit.text);
        else if (seat) {
          // The host's verdict ends her run: her station hears it, and her ship lies stopped.
          if (seat.peer) link.send(MSG.cmd, encodeCmd({ kind: 'strike', with: hit.with, text: hit.text }), seat.peer);
          world.out(seat);
          ev.emit('note', `${seat.name}: ${hit.text}`);
          outs++;
        }
      }
      if (outs) tellSeats();
      sendClock += dt;
      const gap = 1 / rates(link).snap;
      if (sendClock < gap) return;
      sendClock = Math.min(sendClock - gap, gap);
      const delta = world.shipsDelta();
      if (delta?.cut) console.warn(`[net] ${delta.cut} ships left out of the list`);
      if (delta) link.send(MSG.ships, delta);
      const snap = world.snapshot(hostK(), session.result ? 1 : warpCode(session.warpIndex), session.paused && !session.result);
      if (snap.cut) console.warn(`[net] ${snap.cut} ships left out of the snapshot`);
      link.send(MSG.snap, snap);
    },
    /** The host leaves: an exercise under way ends for every station. */
    close() {
      if (closed) return;
      closed = true;
      if (phase === 'run') link.send(MSG.end, encodeEnd({ text: 'The instructor has ended the exercise.' }));
      else link.send(MSG.end, encodeEnd({ text: 'The instructor has closed the exercise.' }));
      for (const off of offs.splice(0)) off();
    }
  };
}

/**
 * A ship's station: says hello until the host seats it, keeps a mirror of the host's traffic, runs its
 * own session to the host's clock and reports its ship.
 * @param {object} link a netplay Session, as guest
 * @param {{ship:string, loading:string, name:string, rejoin?:string, proof?:string|null, keep?:() => void}} me
 *   the ship she asks for, and her rejoin keys (rejoinKeys)
 * @param {{now?: () => number}} [o] the page's clock in ms (the tests give their own)
 */
export function createNetStation(link, me, { now = () => performance.now() } = {}) {
  const ev = emitter();
  let setup = null, mirror = null, clock = null, session = null, seat = null, seatList = [];
  let helloClock = HELLO_GAP_S, reqClock = 0, ownClock = 0, n = 0, wanted = null, closed = false, starting = false;
  let take = null, told = false, downSince = null, lastOrders = '', startT0 = 0;
  const offs = [];
  const fromHost = (from) => !!from && !!link.hostId && from.id === link.hostId;
  const ask = (what) => {
    if (reqClock > 0) { wanted = what; return; }
    reqClock = REQ_GAP_S;
    wanted = null;
    link.sendToHost(MSG.req, encodeReq(what));
  };
  const hello = () => link.sendToHost(MSG.hello, encodeHello(me));
  /** Her run is over from outside (the host's end, or the host gone): the debrief, and no more reports. */
  function end(text) {
    if (session && !session.result) session.end(text);
    closed = true;
    ev.emit('ended', text);
  }
  const report = () => {
    const k = Math.round((session.time + clock.offset) / STEP);
    link.sendToHost(MSG.own, encodeOwn({ n: ++n, k, own: session.own, steerMode: session.steering.mode, setHeading: session.steering.setHeading ?? 0 }));
  };

  offs.push(link.on(MSG.setup, (data, from) => {
    if (!fromHost(from)) return;
    const m = decodeSetup(data);
    if (!m) return;
    seatList = m.seats;
    const mineNow = m.you >= 0 ? m.seats.find((x) => x.seat === m.you) : null;
    const first = !setup;
    setup = m;
    if (mineNow) {
      if (!seat) me.keep?.();
      seat = mineNow;
    }
    if (seat && !mirror) mirror = createRemoteTraffic({ selfId: seat.id });
    if (first) ev.emit('setup', m);
    ev.emit('seats', seatList);
    // The exercise is on and her ship has its start: the page makes her session (attach). Her run starts
    // at the host's time of this set-up.
    if (m.on && seat?.start && !session && !starting) {
      starting = true;
      const t0 = startT0 = m.k * STEP;
      ev.emit('start', { setup: m, seat, net: { traffic: mirror, specSeed: seatSpecSeed(m.seed, seat.seat), name: seat.name, start: seat.start, seat, t0 } });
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
    if (!fromHost(from) || closed) return;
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
    if (!fromHost(from) || closed) return;
    const c = decodeCmd(data);
    if (!c) return;
    if (c.kind === 'strike') { if (session) session.strike(c.with, c.text); }
    else if (c.kind === 'take') {
      // Her ship as the host has her now: at once, or once her session is made.
      if (session) session.adopt(c.state);
      else take = c.state;
      ev.emit('note', c.text);
    } else if (session) end(c.text);
    else { closed = true; ev.emit('refused', c.text); }
  }));
  offs.push(link.on(MSG.end, (data, from) => {
    if (!fromHost(from) || closed) return;
    const m = decodeEnd(data);
    if (!m) return;
    if (session) end(m.text);
    else { closed = true; ev.emit('refused', m.text); }
  }));
  offs.push(link.on('net:down', (m) => {
    downSince ??= now();
    ev.emit('down', typeof m === 'string' ? m : 'the host went quiet');
  }));
  offs.push(link.on('net:up', () => { downSince = null; }));
  offs.push(link.on('closed', () => {
    if (closed) return;
    if (session) end('The link to the instructor\'s station has closed: the exercise is over.');
    else { closed = true; ev.emit('refused', 'The link to the instructor\'s station has closed.'); }
  }));

  return {
    on: ev.on,
    get setup() { return setup; },
    get seat() { return seat; },
    get seats() { return seatList; },
    get clock() { return clock; },
    get mirror() { return mirror; },
    get closed() { return closed; },
    /** Her session is made: from now its clock is the host's. */
    attach(s) {
      session = s;
      starting = false;
      clock = createClock({ t0: startT0, lead: onRelays(link) ? 2 * LEAD_S : LEAD_S });
      s.paused = true;
      if (take) { s.adopt(take); take = null; }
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
      // A host gone quiet for HOST_GONE_S: the exercise is over for her.
      if (downSince !== null && nowMs - downSince >= HOST_GONE_S * 1000) { end('The instructor\'s station has gone: the exercise is over.'); return 0; }
      if (session.result) {
        // Her run is over: her last report, and the result, once.
        if (!told) { told = true; report(); link.sendToHost(MSG.debrief, encodeDebrief(session.result)); }
        return 0;
      }
      if (!clock.synced) return 0;
      const steps = clock.drive(session, nowMs);
      // Pause and time warp are the host's: shown as they are.
      session.paused = clock.paused;
      const wi = WARPS.indexOf(clock.warp);
      if (wi >= 0) session.warpIndex = wi;
      // Her reports: at the link's rate (twice it through the relays at a time warp, where a second of
      // the host's is a fraction of one), and at once when she gives an order.
      ownClock += dt;
      const gap = 1 / (rates(link).own * (onRelays(link) && clock.warp > 1 ? 2 : 1));
      const orders = `${session.own.telegraph}|${session.steering.mode}|${session.steering.setHeading ?? ''}`;
      if (ownClock >= gap || (orders !== lastOrders && ownClock >= ORDER_GAP_S)) {
        ownClock = ownClock >= gap ? Math.min(ownClock - gap, gap) : 0;
        report();
      }
      lastOrders = orders;
      return steps;
    },
    close() { closed = true; for (const off of offs.splice(0)) off(); }
  };
}
