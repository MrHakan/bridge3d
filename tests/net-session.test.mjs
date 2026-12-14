// The multiplayer exercise end to end without a browser: the host's and the stations' sides of
// js/net/session.js over an in-memory netplay (tests/helpers/fake-net.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession, STEP, WARPS } from '../js/sim.js';
import { MSG, MAX_SEATS, seatId, encodeHello, encodeSetup, decodeSetup, decodeHello, decodeCmd, encodeCmd, decodeSeats, encodeSeats, encodeEnd, decodeEnd, NET_VERSION } from '../js/net/codec.js';
import { createNetHost, createNetStation, RATES } from '../js/net/session.js';
import { createHub } from './helpers/fake-net.mjs';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const istanbul = load('istanbul');
const wire = (m) => JSON.parse(JSON.stringify(m));
const OPTS = { density: 'moderate', visibility: 'clear', sea: 'moderate', precip: 'none', ais: 'required', daylight: 'day', mode: 'training', drill: 1 };

/** A host and `n` stations mustered in the hub. */
function muster(n = 2, { seed = 21, kind = 'peer' } = {}) {
  const hub = createHub({ kind });
  const hostLink = hub.host();
  const host = createNetHost(hostLink, { area: istanbul, areaId: 'istanbul', seed, opts: OPTS, me: { ship: 'container', loading: 'loaded', name: 'Instructor' } });
  let ms = 0;
  const stations = [];
  for (let i = 0; i < n; i++) {
    const link = hub.guest(`g${i}`);
    const st = createNetStation(link, { ship: i % 2 ? 'ferry' : 'coaster', loading: 'loaded', name: `Trainee ${i + 1}` }, { now: () => ms });
    const ev = { setup: 0, start: null, refused: null };
    st.on('setup', () => ev.setup++);
    st.on('start', (x) => { ev.start = x; });
    st.on('refused', (t) => { ev.refused = t; });
    stations.push({ link, st, ev });
  }
  for (const { st } of stations) st.tick(0.1, ms);
  hub.flush();
  return { hub, hostLink, host, stations, seed, time: { get ms() { return ms; }, set ms(v) { ms = v; } } };
}

/** Starts the exercise: the instructor's session, then each station's from its 'start'. */
function begin(x) {
  const net = x.host.prepare();
  const hs = createSession(istanbul, { seed: x.seed, ...OPTS, net });
  x.host.begin(hs);
  x.hub.flush();
  for (const s of x.stations) {
    assert.ok(s.ev.start, 'the station was told to start');
    const { setup, seat, net: n } = s.ev.start;
    s.session = createSession(istanbul, { seed: setup.seed, ...setup.opts, net: n });
    assert.equal(s.session.own.spec.T, x.host.world.shipOf(seat.seat).spec.T, 'her ship at her seat\'s draught');
    s.st.attach(s.session);
  }
  x.hostSession = hs;
  return hs;
}

/** Runs everything for `seconds` of real time at frames of `dt`, delivering as it goes. */
function run(x, seconds, dt = 1 / 30) {
  for (let t = 0; t < seconds; t += dt) {
    x.time.ms += dt * 1000;
    x.hostSession.advance(dt);
    x.host.tick(dt);
    for (const s of x.stations) s.st.tick(dt, x.time.ms);
    x.hub.flush();
  }
}

test('net codec: the set-up, seats, hello and the host\'s word round trip and refuse what is not theirs', () => {
  const seats = [{ seat: 0, id: seatId(0), role: 'instructor', ship: 'container', loading: 'loaded', name: 'BOSS', mmsi: 271000001, call: 'TCAB1', state: 'human', start: { e: 10, n: -20, heading: 33.3, speed: 0 } }];
  const m = decodeSetup(wire(encodeSetup({ area: 'istanbul', seed: 7, opts: OPTS, on: true, k: 40, w: 4, p: false, seats, you: 0 })));
  assert.equal(m.area, 'istanbul'); assert.equal(m.seed, 7); assert.deepEqual(m.opts, OPTS); assert.equal(m.w, 4); assert.equal(m.you, 0);
  assert.deepEqual(m.seats[0].start, { e: 10, n: -20, heading: 33.3, speed: 0 });
  const good = wire(encodeSetup({ area: 'istanbul', seed: 7, opts: OPTS, seats, you: 0 }));
  for (const bad of [
    { ...good, v: NET_VERSION + 1 }, { ...good, area: '../x' }, { ...good, o: { ...good.o, visibility: 'toString' } }, { ...good, o: { ...good.o, drill: 99 } },
    { ...good, w: 3 }, { ...good, you: 3 }, { ...good, s: [{ ...good.s[0], loading: 'toString' }] }, { ...good, s: [{ ...good.s[0], id: -11 }] },
    { ...good, s: [good.s[0], good.s[0]] }, { ...good, s: [{ ...good.s[0], ship: '__proto__' }] }
  ]) assert.equal(decodeSetup(bad), null, JSON.stringify(bad).slice(0, 120));
  assert.deepEqual(decodeHello(wire(encodeHello({ ship: 'ferry', loading: 'ballast', name: 'Sea Cat' }))), { ship: 'ferry', loading: 'ballast', name: 'SEA CAT', rejoin: null, proof: null });
  assert.equal(decodeHello({ v: NET_VERSION, ship: 'constructor', loading: 'loaded', name: '' }), null);
  assert.equal(decodeHello({ v: NET_VERSION, ship: 'ferry', loading: 'valueOf', name: '' }), null);
  assert.deepEqual(decodeHello({ v: 0 }), { mismatch: true });
  assert.equal(decodeCmd({ kind: 'strike', with: 0, text: 'x' }), null, 'no ship 0');
  assert.equal(decodeCmd(wire(encodeCmd({ kind: 'strike', with: -11, text: 'Collision with A.' }))).with, -11);
  const many = wire(encodeSeats(seats)).s[0];
  assert.equal(decodeSeats({ s: Array.from({ length: MAX_SEATS + 1 }, (_, i) => ({ ...many, seat: i, id: seatId(i) })) }), null, 'no more than the seats there are');
  // The host's verdict on a ship out, with the roster and with the end; a word without it as before.
  const out = { ...seats[0], state: 'out', hit: { with: -11, text: 'Collision with A.' } };
  assert.deepEqual(decodeSeats(wire(encodeSeats([out])))[0].hit, { with: -11, text: 'Collision with A.' });
  assert.equal(decodeSeats(wire(encodeSeats([{ ...out, hit: { with: 'x', text: 'y' } }])))[0].hit, undefined, 'none that is not a ship');
  assert.equal(decodeSeats({ s: [{ ...wire(encodeSeats([out])).s[0], hit: { w: 0, t: 'x' } }] }), null);
  assert.deepEqual(decodeEnd(wire(encodeEnd({ text: 'Over.', hits: [[2, 7, 'Collision with B.']] }))), { text: 'Over.', hits: [{ seat: 2, with: 7, text: 'Collision with B.' }] });
  assert.deepEqual(decodeEnd({ text: 'Over.' }), { text: 'Over.', hits: [] });
  for (const h of [[[MAX_SEATS, 7, 'x']], [[0, 0, 'x']], [[0, 7]], 'x']) assert.equal(decodeEnd({ text: 'Over.', h }), null, JSON.stringify(h));
});

test('net muster: stations get seats and identities; a station hears the set-up from the host only; a full exercise says so', () => {
  const x = muster(2);
  const pub = x.host.seats.public();
  assert.equal(pub.length, 3, 'the instructor and two trainees');
  assert.equal(new Set(pub.map((s) => s.mmsi)).size, 3);
  for (const [i, s] of x.stations.entries()) {
    assert.equal(s.ev.setup, 1);
    assert.equal(s.st.seat.name, `TRAINEE ${i + 1}`);
    assert.equal(s.st.seat.ship, i % 2 ? 'ferry' : 'coaster');
    assert.equal(s.st.seats.length, 3, 'and every seat');
  }
  // Another trainee claims to be the host: the station takes no set-up from her.
  const before = x.stations[0].st.seat;
  x.hub.forge('g1', 'g0', MSG.setup, encodeSetup({ area: 'istanbul', seed: 1, opts: OPTS, seats: [], you: -1 }));
  x.hub.forge('g1', 'g0', MSG.cmd, encodeCmd({ kind: 'full', text: 'gotcha' }));
  x.hub.flush();
  assert.equal(x.stations[0].st.seat, before);
  assert.equal(x.stations[0].ev.refused, null);
  // A trainee who leaves the muster frees her seat for the next.
  x.stations[1].link.leave();
  x.hub.flush();
  assert.equal(x.host.seats.public().length, 2);
  // Up to the seats there are; the next is told the exercise is full.
  const more = [];
  for (let i = 0; i < MAX_SEATS; i++) {
    const link = x.hub.guest(`m${i}`);
    const st = createNetStation(link, { ship: 'ferry', loading: 'loaded', name: '' });
    let refused = null;
    st.on('refused', (t) => { refused = t; });
    st.tick(2);
    more.push(() => refused);
  }
  x.hub.flush();
  assert.equal(x.host.seats.public().length, MAX_SEATS);
  assert.deepEqual(more.map((r) => !!r()), [false, false, false, false, true, true]);
  assert.match(more.at(-1)(), /taken/);
});

test('net exercise: host and stations see each other on AIS, under one clock; pause and warp are the host\'s', () => {
  const x = muster(2);
  const hs = begin(x);
  for (const s of x.stations) s.session.setTelegraph(3);
  hs.setTelegraph(3);
  run(x, 60);
  for (const [i, s] of x.stations.entries()) {
    const seat = s.st.seat;
    assert.ok(s.session.acc >= 0 && s.session.acc <= STEP, 'the views draw between steps');
    // Her station runs to the host's time, a frame or a snapshot behind at most.
    assert.ok(Math.abs(s.session.time + s.st.clock.offset - hs.time) <= 1 + STEP, `station ${i} at ${s.session.time} + ${s.st.clock.offset}, host at ${hs.time}`);
    // She sees the instructor and the other trainee, with their seats' MMSIs, and the traffic.
    for (const other of x.host.seats.public().filter((o) => o.seat !== seat.seat)) {
      const ship = s.st.mirror.byId(other.id);
      assert.ok(ship, `station ${i} knows seat ${other.seat}`);
      assert.equal(s.session.ais.unit(ship)?.mmsi ?? ship.ais.mmsi, other.mmsi);
      const truth = other.seat === 0 ? hs.own : x.host.world.shipOf(other.seat);
      assert.ok(Math.hypot(truth.e - ship.e, truth.n - ship.n) < 30, `seat ${other.seat} on station ${i} within 30 m`);
    }
    assert.ok(s.st.mirror.ships.some((m) => m.id > 0), 'and the traffic');
    // The host has her where her station has her.
    const onHost = x.host.world.shipOf(seat.seat);
    assert.ok(Math.hypot(onHost.e - s.session.own.e, onHost.n - s.session.own.n) < 30, `trainee ${i} on the host within 30 m`);
    // Through the water: over the ground the Bosphorus's current holds her back in her first minute.
    assert.ok(s.session.own.speed > 0.5, 'and she made way');
  }
  // The host pauses: every station stops. The host warps: every station follows.
  hs.paused = true;
  run(x, 2);
  const t0 = x.stations.map((s) => s.session.time);
  run(x, 3);
  assert.deepEqual(x.stations.map((s) => s.session.time), t0, 'stopped with the host');
  assert.ok(x.stations.every((s) => s.session.paused));
  hs.paused = false;
  hs.setWarp(WARPS.indexOf(4));
  const h0 = hs.time;
  run(x, 3);
  assert.ok(hs.time - h0 > 10, 'the host at ×4');
  for (const s of x.stations) {
    assert.equal(WARPS[s.session.warpIndex], 4);
    assert.ok(Math.abs(s.session.time + s.st.clock.offset - hs.time) <= 4 + STEP, 'the stations keep up');
  }
});

test('net exercise: the host judges a collision between ships and tells that station; the world runs on after the instructor\'s own run ends', () => {
  const x = muster(1);
  const hs = begin(x);
  run(x, 2);
  const s = x.stations[0];
  const ai = x.host.world.traffic.ships.find((t) => t.alive !== false && t.mode !== 'helmed');
  const mine = x.host.world.shipOf(s.st.seat.seat);
  Object.assign(ai, { e: mine.e, n: mine.n, speed: 0 });
  x.host.tick(0);
  x.hub.flush();
  assert.equal(s.session.result?.kind, 'collision');
  assert.match(s.session.result.text, /Collision with/);
  // The instructor's own ship: her session's verdict, and the world goes on without it.
  const other = x.host.world.traffic.ships.find((t) => t.alive !== false && t.mode !== 'helmed' && t !== ai);
  Object.assign(other, { e: hs.own.e, n: hs.own.n, speed: 0 });
  x.host.tick(0);
  assert.equal(hs.result?.kind, 'collision');
  const w0 = x.host.world.time;
  run(x, 2);
  assert.ok(x.host.world.time - w0 >= 1.5, 'the world ran on');
});

test('net exercise: snapshots go out at the road\'s rate', () => {
  for (const kind of ['peer', 'bus']) {
    const x = muster(1, { kind });
    begin(x);
    let snaps = 0, owns = 0;
    x.stations[0].link.on(MSG.snap, () => snaps++);
    x.hostLink.on(MSG.own, () => owns++);
    run(x, 10);
    const r = kind === 'bus' ? RATES.relays : RATES.direct;
    assert.ok(Math.abs(snaps - r.snap * 10) <= 2, `${kind}: ${snaps} snapshots in 10 s`);
    assert.ok(Math.abs(owns - r.own * 10) <= 2, `${kind}: ${owns} reports in 10 s`);
  }
});
