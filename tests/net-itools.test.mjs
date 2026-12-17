// The instructor's hand on the trainees' ships: Move (to a spot on the overview, on her heading and
// speed, on the autopilot) and Respawn (back at a start; a run a grounding, a collision or leaving the
// area ended goes on), on the host (js/net/session.js, js/net/world.js), her station and her session
// (js/sim.js `relocate`).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession, RESPAWN_KINDS } from '../js/sim.js';
import { NM } from '../js/colreg/sim-core.js';
import { encodeCmd, decodeCmd } from '../js/net/codec.js';
import { createNetHost, createNetStation } from '../js/net/session.js';
import { createClock } from '../js/net/clock.js';
import { createHub } from './helpers/fake-net.mjs';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const istanbul = load('istanbul');
const wire = (m) => JSON.parse(JSON.stringify(m));
const OPTS = { density: 'light', visibility: 'clear', sea: 'moderate', precip: 'none', ais: 'required', daylight: 'day', mode: 'training', drill: 1 };
const gap = (a, b) => Math.hypot(a.e - b.e, a.n - b.n);

/** An exercise: the host and one trainee's station, run frame by frame over the in-memory netplay. */
function exercise(seed = 21) {
  const hub = createHub({ kind: 'peer' });
  const x = { hub, ms: 0, notes: [] };
  const host = x.host = createNetHost(hub.host(), { area: istanbul, areaId: 'istanbul', seed, opts: OPTS, me: { ship: 'container', loading: 'loaded', name: 'Instructor' }, now: () => x.ms });
  host.on('note', (t) => x.notes.push(t));
  const st = x.st = createNetStation(hub.guest('g0'), { ship: 'ferry', loading: 'loaded', name: 'Sea Cat' }, { now: () => x.ms });
  x.revived = 0;
  st.on('start', (v) => { x.start = v; });
  st.on('revived', () => { x.revived++; });
  st.tick(0.1, x.ms);
  hub.flush();
  x.begin = () => {
    x.hs = createSession(istanbul, { seed, ...OPTS, net: host.prepare() });
    host.begin(x.hs);
    hub.flush();
    x.gs = createSession(istanbul, { seed: x.start.setup.seed, ...x.start.setup.opts, net: x.start.net });
    st.attach(x.gs, { summary: () => ({ time: x.gs.time, distance: 0, closest: null, minUkc: null, rows: [] }) });
  };
  x.run = (seconds, dt = 1 / 10) => {
    for (let t = 0; t < seconds; t += dt) {
      x.ms += dt * 1000;
      x.hs.advance(dt);
      host.tick(dt);
      st.tick(dt, x.ms);
      hub.flush();
    }
  };
  x.card = () => host.cards().find((c) => !c.mine);
  return x;
}

/** The first of a few spots round `at` the host takes her to. */
function moveSomewhere(x, seatNo, at) {
  const spots = [[0, 2.5], [0, -2.5], [1.5, 1.5], [-1.5, 1.5], [0, 3.5], [1.5, -1.5]].map(([e, n]) => ({ e: at.e + e * NM, n: at.n + n * NM }));
  for (const p of spots) if (x.host.move(seatNo, p).ok) return p;
  return null;
}

test('itools codec: a take moved or put back by the instructor says so; a strange mark is not taken', () => {
  const state = { k: 40, e: 1200, n: -800, heading: 91, speed: 3, rot: 0, drift: [0, 0], telegraph: 2 };
  for (const move of ['move', 'respawn']) {
    const c = decodeCmd(wire(encodeCmd({ kind: 'take', text: 'Moved.', state, move })));
    assert.equal(c.move, move);
    assert.equal(c.state.heading, 91);
  }
  const plain = decodeCmd(wire(encodeCmd({ kind: 'take', text: 'You have the con.', state })));
  assert.equal(plain.move, undefined, 'a take back from the host is no move');
  const m = wire(encodeCmd({ kind: 'take', text: '', state, move: 'move' }));
  assert.equal(decodeCmd({ ...m, r: 7 }), null);
});

test('itools sim: relocate moves her on the autopilot; a run over by a grounding goes on, one ended stays over', () => {
  const s = createSession(istanbul, { seed: 5, ...OPTS });
  const from = { e: s.own.e, n: s.own.n, heading: s.own.heading };
  s.setTelegraph(3);
  for (let i = 0; i < 40; i++) s.advance(0.25);
  const to = { e: from.e, n: from.n + 300, heading: from.heading, speed: s.own.speed, telegraph: 3 };
  assert.ok(s.relocate(to));
  assert.equal(s.own.n, from.n + 300);
  assert.notEqual(s.steering.mode, 'hand', 'on the autopilot');
  assert.ok(s.record.events.some((e) => /Moved by the instructor/.test(e.text)));
  s.result = { kind: 'grounding', text: 'Aground.', time: s.time };
  assert.equal(s.relocate(to), false, 'a run over is not moved without a respawn');
  assert.ok(s.relocate({ ...to, speed: 0, telegraph: 0 }, { revive: true }));
  assert.equal(s.result, null, 'her run goes on');
  assert.equal(s.revived, 1);
  const t = s.time;
  s.advance(1);
  assert.ok(s.time > t, 'her clock runs again');
  s.end('Test: the exercise is over.');
  assert.equal(s.relocate(to, { revive: true }), false, 'the exercise\'s end stays the end');
  assert.deepEqual(RESPAWN_KINDS, ['collision', 'grounding', 'left']);
});

test('itools clock: skipping the time she was out leaves her session time where it was', () => {
  const c = createClock();
  c.onSnap(0, 1, false, 0);
  c.onSnap(400, 1, false, 100000);
  assert.ok(c.target(100000) > 99);
  c.skipTo(30, 100000);
  assert.ok(Math.abs(c.target(100000) - 30) < 1e-9);
  assert.ok(Math.abs(c.local(400 * 0.25) - 30) < 1e-9, 'host times map to hers with it');
});

test('itools host: Move takes a trainee\'s ship to the overview\'s spot, on her heading, on the autopilot; not on land, nor in the muster', () => {
  const x = exercise();
  assert.match(x.host.move(0, { e: 0, n: 0 }).why, /while the exercise runs/);
  x.begin();
  x.run(2);
  const card = x.card();
  x.gs.setTelegraph(3);
  x.run(20);
  const heading = x.gs.own.heading;
  assert.match(x.host.move(card.seat, { e: x.gs.own.e + 6000, n: x.gs.own.n }).why, /land or water too shallow/);
  assert.match(x.host.move(card.seat, { e: NaN, n: 0 }).why, /Choose a spot/);
  const to = moveSomewhere(x, card.seat, x.gs.own);
  assert.ok(to, 'a clear spot');
  x.run(1);
  assert.ok(gap(x.gs.own, to) < 60, `her station has her there (${Math.round(gap(x.gs.own, to))} m)`);
  assert.ok(Math.abs(((x.gs.own.heading - heading + 540) % 360) - 180) < 3, 'on the heading she had');
  assert.notEqual(x.gs.steering.mode, 'hand', 'on the autopilot');
  assert.equal(x.gs.result, null);
  x.run(5);
  assert.ok(gap(x.host.world.shipOf(card.seat), x.gs.own) < 80, 'the host has her where her station does');
  assert.equal(x.host.world.shipOf(card.seat).net.strikes, 0, 'a move is no report beyond her ship');
  // The instructor's own ship too.
  const own = moveSomewhere(x, x.host.cards().find((c) => c.mine).seat, x.hs.own);
  assert.ok(own);
  assert.ok(gap(x.hs.own, own) < 1);
});

test('itools host: Respawn puts a trainee back at a start after a collision, and her run goes on (its end told again)', () => {
  const x = exercise();
  x.begin();
  x.run(2);
  const card = x.card();
  x.gs.setTelegraph(3);
  x.run(10);
  assert.match(x.host.move(card.seat, {}, { respawn: false }).why, /Choose a spot/);
  const other = x.gs.traffic.ships[0];
  assert.ok(other, 'a ship to strike');
  x.gs.strike(other.id, 'Test: in collision.');
  for (let i = 0; i < 40 && !x.card().over; i++) x.run(0.5);
  for (let i = 0; i < 40 && x.host.seats.get(card.seat).state !== 'out'; i++) x.run(0.5);
  assert.equal(x.host.seats.get(card.seat).state, 'out');
  assert.match(x.host.move(card.seat, { e: x.gs.own.e, n: x.gs.own.n + 2 * NM }).why, /Respawn puts her back/);
  const before = x.gs.time;
  const r = x.host.move(card.seat, {}, { respawn: true });
  assert.ok(r.ok, r.why);
  assert.equal(x.host.seats.get(card.seat).state, 'human', 'her seat sails again');
  x.run(1);
  assert.equal(x.gs.result, null, 'her run goes on');
  assert.equal(x.revived, 1);
  assert.ok(x.gs.own.speed < 0.3, `stopped (${x.gs.own.speed})`);
  assert.ok(x.gs.time - before < 3, 'her clock skips the time she lay out');
  x.gs.setTelegraph(3);
  x.run(20);
  assert.ok(x.gs.own.speed > 0.5, 'she makes way');
  assert.ok(gap(x.host.world.shipOf(card.seat), x.gs.own) < 80, 'the host follows her reports again');
  assert.equal(x.host.world.shipOf(card.seat).status, 'underway');
  assert.equal(x.host.world.shipOf(card.seat).net.strikes, 0);
  // Her run ends again: the host has her debrief again.
  x.gs.end('Test: done.');
  for (let i = 0; i < 40 && x.host.seats.get(card.seat).state !== 'out'; i++) x.run(0.5);
  assert.equal(x.host.seats.get(card.seat).state, 'out');
  assert.ok(x.notes.some((t) => /back at a start/.test(t)));
  assert.match(x.host.move(card.seat, {}, { respawn: true }).why, /cannot go on/, 'an end she chose is the end');
});

test('itools host: the instructor\'s own run, over by a collision, goes on from a start', () => {
  const x = exercise();
  x.begin();
  x.run(2);
  const mine = x.host.cards().find((c) => c.mine);
  x.hs.result = null;
  x.hs.strike(x.hs.traffic.ships[0]?.id ?? 0, 'Test: in collision.');
  x.run(2);
  assert.equal(x.host.seats.get(mine.seat).state, 'out');
  const r = x.host.move(mine.seat, {}, { respawn: true });
  assert.ok(r.ok, r.why);
  assert.equal(x.hs.result, null);
  assert.equal(x.host.seats.get(mine.seat).state, 'human');
  const t = x.hs.time;
  x.hs.setTelegraph(3);
  x.run(20);
  assert.ok(x.hs.time - t > 19, `her clock runs (${x.hs.time - t})`);
  assert.ok(x.hs.own.speed > 0.3, `she makes way (${x.hs.own.speed}, telegraph ${x.hs.own.telegraph})`);
  assert.equal(x.hs.own.status, 'underway');
});
