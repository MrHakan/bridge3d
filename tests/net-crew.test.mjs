// A bridge team (js/net/crew.js over js/net/session.js and js/net/codec.js): stations come aboard a ship in
// the exercise as her helmsman and her officer of the watch; the ship is run on her master's station, the
// crew's bridges follow her, the helmsman's wheel reaches the master's and his orders reach the helmsman.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import {
  encodeOrder, decodeOrder, encodeHello, decodeHello, encodeSetup, decodeSetup, encodeSeats, decodeSeats, CREW_ROLES, HOST_TYPES, GUEST_TYPES, MSG
} from '../js/net/codec.js';
import { createNetHost, createNetStation } from '../js/net/session.js';
import { helmWords, reportWords, orderWords, crewAction, crewLayouts, createHelmOrders } from '../js/net/crew.js';
import { createHub } from './helpers/fake-net.mjs';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const istanbul = load('istanbul');
const wire = (m) => JSON.parse(JSON.stringify(m));
const OPTS = { density: 'light', visibility: 'clear', sea: 'moderate', precip: 'none', ais: 'required', daylight: 'day', mode: 'training', drill: 1 };

/** An exercise over the in-memory netplay: each station's bridge words and refusals collected. */
function exercise({ seed = 31 } = {}) {
  const hub = createHub({ kind: 'peer' });
  const hostLink = hub.host();
  const host = createNetHost(hostLink, { area: istanbul, areaId: 'istanbul', seed, opts: OPTS, me: { ship: 'container', loading: 'loaded', name: 'Instructor' } });
  const x = { hub, host, hostLink, ms: 0, stations: [], hostWords: [] };
  host.on('bridge', (o) => x.hostWords.push(o));
  // The seat list as the instructor's muster shows it.
  host.on('seats', (list) => { x.seats = list; });
  x.join = (id, { name = id, crew = null } = {}) => {
    const link = hub.guest(id);
    const st = createNetStation(link, { ship: 'ferry', loading: 'loaded', name, crew }, { now: () => x.ms });
    const s = { id, link, st, start: null, session: null, words: [], refused: null };
    st.on('start', (v) => { s.start = v; });
    st.on('bridge', (o) => s.words.push(o));
    st.on('refused', (text) => { s.refused = text; });
    x.stations.push(s);
    st.tick(0.1, x.ms);
    return s;
  };
  x.attach = (s) => {
    if (s.session || !s.start) return;
    s.session = createSession(istanbul, { seed: s.start.setup.seed, ...s.start.setup.opts, net: s.start.net });
    s.st.attach(s.session);
  };
  x.begin = () => {
    hub.flush();
    x.net = host.prepare();
    x.hs = createSession(istanbul, { seed, ...OPTS, net: x.net });
    host.begin(x.hs);
    hub.flush();
    for (const s of x.stations) x.attach(s);
  };
  x.run = (seconds, dt = 1 / 30, each = null) => {
    for (let t = 0; t < seconds; t += dt) {
      x.ms += dt * 1000;
      x.hs.advance(dt);
      each?.(x.ms / 1000);
      x.host.tick(dt);
      for (const s of x.stations) { s.st.tick(dt, x.ms); x.attach(s); }
      hub.flush();
    }
  };
  return x;
}

test('crew wire: orders and words, the role in the hello, the set-up and the seat list', () => {
  assert.ok(GUEST_TYPES.has(MSG.order) && HOST_TYPES.has(MSG.crew) && HOST_TYPES.has(MSG.bridge));
  assert.deepEqual(decodeOrder(wire(encodeOrder({ kind: 'helm', v: -10.4, from: 'master' }))), { kind: 'helm', v: -10, from: 'master' });
  assert.deepEqual(decodeOrder(wire(encodeOrder({ kind: 'mode', v: 'auto' }))), { kind: 'mode', v: 'auto' });
  assert.deepEqual(decodeOrder(wire(encodeOrder({ kind: 'set', v: 90, from: 'helm' }))), { kind: 'set', v: 90, from: 'helm' });
  assert.deepEqual(decodeOrder(wire(encodeOrder({ kind: 'word', text: '  Target 3, bearing 045  ', from: 'oow' }))), { kind: 'word', text: 'Target 3, bearing 045', from: 'oow' });
  for (const bad of [null, { k: 9 }, { k: 0, v: 46 }, { k: 2, v: 360 }, { k: 3, v: 2 }, { k: 4, t: '   ' }, { k: 0, v: 5, f: 'cook' }]) assert.equal(decodeOrder(bad), null, JSON.stringify(bad));
  const h = decodeHello(wire(encodeHello({ ship: 'ferry', loading: 'loaded', name: 'GULF', crew: 'oow' })));
  assert.equal(h.crew, 'oow');
  assert.equal(decodeHello(wire(encodeHello({ ship: 'ferry', loading: 'loaded', name: 'GULF' }))).crew, undefined);
  assert.equal(decodeHello({ ...wire(encodeHello({ ship: 'ferry', loading: 'loaded', name: 'X' })), cr: 'cook' }), null);
  const seats = [{ seat: 0, id: -10, name: 'Instructor', ship: 'container', loading: 'loaded', mmsi: 271000100, call: 'TCA0', state: 'human', role: 'instructor', crew: ['helm', 'oow'] }];
  const back = decodeSeats(wire(encodeSeats(seats)));
  assert.deepEqual(back[0].crew, ['helm', 'oow']);
  const setup = decodeSetup(wire(encodeSetup({ area: 'istanbul', seed: 3, opts: OPTS, seats, you: 0, crew: 'helm' })));
  assert.equal(setup.crew, 'helm');
  assert.equal(decodeSetup({ ...wire(encodeSetup({ area: 'istanbul', seed: 3, opts: OPTS, seats, you: -1 })), cr: 'helm' }), null, 'a crew is aboard a ship');
  assert.deepEqual([...CREW_ROLES], ['helm', 'oow']);
});

test('crew words and roles: SMCP helm orders, the helmsman\'s reports, who may do what and see which display', () => {
  assert.equal(helmWords(0), 'Midships');
  assert.equal(helmWords(-10), 'Port 10');
  assert.equal(helmWords(35), 'Hard a-starboard');
  assert.equal(reportWords({ kind: 'helm', v: -35 }), 'Wheel hard a-port');
  assert.equal(reportWords({ kind: 'helm', v: 20 }), 'Wheel starboard 20');
  assert.equal(reportWords({ kind: 'set', v: 5 }), 'Steering 005');
  assert.equal(orderWords({ kind: 'mode', v: 'auto' }), 'Autopilot');
  assert.equal(crewAction('helm', 'port'), true);
  assert.equal(crewAction('helm', 'ahead'), false, 'the engines are the master\'s');
  assert.equal(crewAction('oow', 'stbd'), false, 'the OOW has no wheel');
  assert.equal(crewAction('oow', 'bearing'), true);
  assert.equal(crewAction('master', 'ahead', ['helm']), true);
  assert.equal(crewLayouts('master', []), null, 'a master alone has every display');
  assert.equal(crewLayouts('master', ['helm']), null);
  assert.deepEqual([...crewLayouts('master', ['oow'])], ['window', 'gmdss', 'instructor']);
  assert.ok(crewLayouts('oow', []).includes('radar') && crewLayouts('oow', []).includes('ecdis'));
  assert.deepEqual([...crewLayouts('helm', [])], ['window']);
  const orders = createHelmOrders();
  orders.give({ kind: 'helm', v: -10 }, 100);
  const own = { helm: 0 }, steering = { mode: 'hand', setHeading: 0 };
  assert.equal(orders.check(own, steering, 101), null);
  own.helm = -10;
  assert.deepEqual(orders.check(own, steering, 103.5), { kind: 'helm', v: -10, text: 'Port 10', at: 100, took: 3.5 });
  assert.equal(orders.standing, null);
});

test('crew: a helmsman and an OOW come aboard a trainee\'s ship; their bridges follow her and the words go round', () => {
  const x = exercise();
  const master = x.join('g0', { name: 'GULF' });
  x.hub.flush();
  const helm = x.join('g1', { name: 'GULF', crew: 'helm' });
  const oow = x.join('g2', { name: '', crew: 'oow' });
  x.hub.flush();
  x.begin();
  x.run(3);
  assert.ok(master.session && helm.session && oow.session, 'every bridge has her run');
  assert.equal(master.st.crew, null);
  assert.equal(helm.st.crew, 'helm');
  assert.equal(oow.st.crew, 'oow');
  const seat = master.st.seat.seat;
  assert.equal(helm.st.seat.seat, seat, 'the helmsman is aboard her ship');
  assert.equal(oow.st.seat.seat, seat, 'any ship with a place: hers');
  assert.deepEqual(x.seats.find((s) => s.seat === seat).crew, ['helm', 'oow']);
  assert.equal(x.seats.length, 2, 'a crew takes no seat');
  // Her master takes her ahead; the crew's bridges show her where his has her.
  master.session.setTelegraph(3);
  x.run(20);
  const m = master.session.own, hm = helm.session.own;
  assert.ok(m.speed > 0.5, `she gathers way (${m.speed.toFixed(2)} m/s)`);
  assert.ok(Math.abs(hm.speed - m.speed) < 0.2, 'at her speed');
  assert.ok(Math.hypot(m.e - hm.e, m.n - hm.n) < 25, `the helmsman's bridge is where her master's is (${Math.hypot(m.e - hm.e, m.n - hm.n).toFixed(1)} m)`);
  assert.equal(helm.session.own.telegraph, 3);
  // The helmsman puts the wheel to port 10: her master's station has it and runs her so.
  master.st.on('bridge', (o) => { if (o.from === 'helm' && o.kind === 'helm') master.session.setHelm(o.v); });
  helm.session.setHelm(-10);
  assert.ok(helm.st.order({ kind: 'helm', v: -10 }));
  x.run(3);
  assert.equal(master.session.own.helm, -10);
  assert.equal(helm.session.own.helm, -10, 'her wheel stays where she put it');
  // The master's order reaches the helmsman alone; the OOW's report reaches both.
  assert.ok(master.st.order({ kind: 'helm', v: 20 }));
  assert.ok(oow.st.order({ kind: 'word', text: 'Target 2 bearing 045, CPA 0.3 NM' }));
  x.run(1);
  assert.deepEqual(helm.words.filter((o) => o.kind === 'helm'), [{ kind: 'helm', v: 20, from: 'master' }]);
  assert.equal(oow.words.some((o) => o.kind === 'helm'), false, 'a helm order is the helmsman\'s');
  assert.ok(master.words.some((o) => o.kind === 'word' && o.from === 'oow' && /CPA 0\.3/.test(o.text)));
  assert.ok(helm.words.some((o) => o.kind === 'word' && o.from === 'oow'));
  // An OOW has no wheel to send; a master gives no wheel to a ship of his own.
  const before = master.session.own.helm;
  oow.st.order({ kind: 'helm', v: 30 });
  x.run(1);
  assert.equal(master.session.own.helm, before);
  // The crew's bridge gives no verdicts of its own and sends no reports of her ship.
  assert.equal(helm.session.result, null);
  assert.equal(x.seats.filter((s) => s.state === 'human').length, 2);
});

test('crew: a helmsman whose station fell silent has his place again when it is back, in the muster and in the run, unless another took it', () => {
  const x = exercise({ seed: 35 });
  const master = x.join('g0', { name: 'GULF' });
  x.hub.flush();
  const helm = x.join('g1', { name: 'GULF', crew: 'helm' });
  x.join('g2', { name: 'GULF', crew: 'oow' });
  x.hub.flush();
  const crewNow = () => x.seats.find((s) => s.name === 'GULF').crew;
  // Netplay's silence watch lets him go after six seconds; his station is still there, and says hello on the link again.
  const silent = (id) => { x.hostLink.emit('player-leave', { id }); x.hub.flush(); };
  const back = (id) => { x.hostLink.emit('player-join', { id, name: id }); x.hub.flush(); };
  silent('g1');
  assert.deepEqual(crewNow(), ['oow']);
  back('g1');
  assert.deepEqual(crewNow(), ['helm', 'oow'], 'in the muster');
  x.begin();
  x.run(2);
  silent('g1');
  assert.deepEqual(crewNow(), ['oow']);
  back('g1');
  assert.deepEqual(crewNow(), ['helm', 'oow'], 'in the run');
  // His wheel turns her again.
  master.st.on('bridge', (o) => { if (o.from === 'helm' && o.kind === 'helm') master.session.setHelm(o.v); });
  helm.session.setHelm(-15);
  assert.ok(helm.st.order({ kind: 'helm', v: -15 }));
  x.run(3);
  assert.equal(master.session.own.helm, -15);
  // Gone again, and another helmsman aboard before he is back.
  silent('g1');
  x.join('g3', { name: 'GULF', crew: 'helm' });
  x.hub.flush();
  x.run(1);
  assert.deepEqual(crewNow(), ['helm', 'oow']);
  back('g1');
  assert.deepEqual(crewNow(), ['helm', 'oow'], 'one helmsman');
  assert.equal(x.host.crewOf(x.seats.find((s) => s.name === 'GULF').seat).length, 2);
});

test('crew: a helmsman back in the muster after his ship has gone does not come aboard the ship that has her seat now', () => {
  const x = exercise({ seed: 36 });
  const silent = (id) => { x.hostLink.emit('player-leave', { id }); x.hub.flush(); };
  const back = (id) => { x.hostLink.emit('player-join', { id, name: id }); x.hub.flush(); };
  const crewOf = (name) => x.seats.find((s) => s.name === name)?.crew ?? [];
  x.join('g0', { name: 'GULF' });
  x.hub.flush();
  const away = x.join('g1', { name: 'GULF', crew: 'helm' }), aboard = x.join('g2', { name: 'GULF', crew: 'oow' });
  x.hub.flush();
  assert.deepEqual(crewOf('GULF'), ['helm', 'oow']);
  silent('g1');
  silent('g0');
  assert.match(aboard.refused, /GULF has gone from the exercise/, 'the officer still aboard is told');
  x.join('g3', { name: 'OTHER' });
  x.hub.flush();
  assert.deepEqual(crewOf('OTHER'), []);
  back('g1');
  assert.deepEqual(crewOf('OTHER'), [], 'not his ship');
  assert.match(away.refused, /GULF has gone from the exercise/);
});

test('crew: places are one each; a ship not in the exercise is refused; a crew leaving frees the place', () => {
  const x = exercise({ seed: 33 });
  x.join('g0', { name: 'GULF' });
  x.hub.flush();
  const a = x.join('g1', { name: 'GULF', crew: 'helm' });
  const b = x.join('g2', { name: 'GULF', crew: 'helm' });
  const c = x.join('g3', { name: 'NOWHERE', crew: 'oow' });
  x.hub.flush();
  for (const s of [a, b, c]) s.st.tick(0.1, x.ms);
  x.hub.flush();
  assert.equal(a.refused, null);
  assert.match(b.refused ?? '', /GULF is not in this exercise, or has a helmsman already/);
  assert.match(c.refused ?? '', /NOWHERE is not in this exercise/);
  const seat = x.seats.find((s) => s.name === 'GULF');
  assert.deepEqual(seat.crew, ['helm']);
  a.link.leave();
  x.hub.flush();
  assert.equal(x.seats.find((s) => s.name === 'GULF').crew, undefined);
});

test('crew: a helmsman aboard the instructor\'s ship follows her, and orders go both ways', () => {
  const x = exercise({ seed: 35 });
  const helm = x.join('g1', { name: 'Instructor', crew: 'helm' });
  x.hub.flush();
  x.begin();
  x.run(2);
  assert.ok(helm.session, 'her run');
  assert.equal(helm.st.seat.seat, x.host.mine.seat);
  x.hs.setTelegraph(2);
  x.run(15);
  const d = Math.hypot(x.hs.own.e - helm.session.own.e, x.hs.own.n - helm.session.own.n);
  assert.ok(d < 25, `the helmsman's bridge follows the instructor's ship (${d.toFixed(1)} m)`);
  assert.ok(x.host.order({ kind: 'mode', v: 'auto' }));
  x.run(0.5);
  assert.ok(helm.words.some((o) => o.kind === 'mode' && o.v === 'auto' && o.from === 'master'));
  assert.ok(helm.st.order({ kind: 'set', v: 45 }));
  x.run(0.5);
  assert.ok(x.hostWords.some((o) => o.kind === 'set' && o.v === 45 && o.from === 'helm'));
});

test('muster: a station changes her place in the lobby (her ship, aboard another as crew, one of her own again); the instructor changes the conditions and his ship', () => {
  const x = exercise({ seed: 35 });
  const a = x.join('g0', { name: 'GULF' });
  const b = x.join('g1', { name: 'BAY' });
  x.hub.flush();
  const notes = { a: [], b: [] }, places = { b: 0 };
  a.st.on('note', (t) => notes.a.push(t));
  b.st.on('note', (t) => notes.b.push(t));
  b.st.on('place', () => places.b++);
  const host = x.seats.find((s) => s.role === 'instructor').name;
  const go = (s, pick) => { assert.equal(s.st.repick(pick), true); x.hub.flush(); assert.equal(s.st.picking, false, 'answered'); };
  // Her own ship, another type, loading and name: her MMSI kept.
  const mmsi = b.st.seat.mmsi;
  go(b, { ship: 'tanker', loading: 'ballast', name: 'COVE' });
  const cove = x.seats.find((s) => s.name === 'COVE');
  assert.deepEqual([cove.ship, cove.loading, cove.mmsi], ['tanker', 'ballast', mmsi]);
  assert.equal(b.st.seat.name, 'COVE');
  assert.ok(places.b >= 1, 'her page hears her new place');
  // Aboard GULF as her helmsman: her own seat goes.
  go(b, { crew: 'helm', name: 'GULF' });
  assert.equal(x.seats.some((s) => s.name === 'COVE'), false);
  assert.deepEqual(x.seats.find((s) => s.name === 'GULF').crew, ['helm']);
  assert.deepEqual([b.st.crew, b.st.seat.name], ['helm', 'GULF']);
  // An older ask still on the way (overtaken) changes nothing.
  b.link.sendToHost(MSG.hello, encodeHello({ ship: 'ferry', loading: 'loaded', name: 'COVE', pick: 1 }));
  x.hub.flush();
  assert.deepEqual(x.seats.find((s) => s.name === 'GULF').crew, ['helm']);
  // GULF's master may not go elsewhere as crew while her helmsman is aboard; she keeps her ship.
  go(a, { crew: 'oow', name: host });
  assert.match(notes.a.at(-1) ?? '', /Your ship has her helmsman aboard/);
  assert.deepEqual([a.st.crew, a.st.seat.name], [null, 'GULF']);
  // From helmsman to OOW on the same ship; a place taken, or a ship not there, is refused.
  go(b, { crew: 'oow', name: 'GULF' });
  assert.deepEqual(x.seats.find((s) => s.name === 'GULF').crew, ['oow']);
  const c = x.join('g2', { name: 'GULF', crew: 'helm' });
  x.hub.flush();
  c.st.on('note', (t) => notes.b.push(t));
  go(c, { crew: 'oow', name: 'GULF' });
  assert.match(notes.b.at(-1) ?? '', /GULF is not in this exercise, or has an officer of the watch already/);
  assert.equal(c.st.crew, 'helm');
  go(c, { crew: 'helm', name: 'NOWHERE' });
  assert.equal(c.st.crew, 'helm');
  // A ship of her own again.
  go(b, { ship: 'ferry', loading: 'loaded', name: 'BAY' });
  assert.deepEqual([b.st.crew, b.st.seat.name, b.st.seat.ship], [null, 'BAY', 'ferry']);
  assert.deepEqual(x.seats.find((s) => s.name === 'GULF').crew, ['helm']);
  // The instructor's conditions and ship: every station has them.
  assert.equal(x.host.setConditions({ density: 'heavy', daylight: 'night', visibility: 'fog' }), true);
  assert.equal(x.host.setConditions({ density: 'gridlock' }), false);
  assert.equal(x.host.setMine({ ship: 'bulk', loading: 'loaded', name: 'MASTER' }), true);
  x.hub.flush();
  for (const s of [a, b, c]) assert.deepEqual([s.st.setup.opts.density, s.st.setup.opts.daylight, s.st.setup.opts.visibility], ['heavy', 'night', 'fog']);
  assert.equal(b.st.seats.find((s) => s.role === 'instructor').name, 'MASTER');
  assert.equal(x.host.conditions.density, 'heavy');
  // Once it runs, places and conditions stand.
  x.net = x.host.prepare();
  x.hs = createSession(istanbul, { seed: 35, ...OPTS, ...x.host.conditions, net: x.net });
  x.host.begin(x.hs);
  x.hub.flush();
  for (const s of x.stations) x.attach(s);
  x.run(2);
  assert.ok(a.session && b.session && c.session);
  assert.equal(b.start.seat.ship, 'ferry');
  assert.equal(b.start.setup.opts.density, 'heavy');
  assert.equal(b.st.repick({ crew: 'helm', name: 'GULF' }), false);
  assert.equal(x.host.setConditions({ density: 'light' }), false);
  assert.equal(x.host.setMine({ ship: 'tanker' }), false);
});
