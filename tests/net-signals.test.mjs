// Sound signals between bridges (M15e): a trainee's fog signal programme and whistle are heard at the
// other stations and at the instructor's (js/net/session.js, js/net/codec.js), and judged there as the
// traffic's are (js/fog.js); a ship's navigational status reaches the others' AIS.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession, STEP } from '../js/sim.js';
import { createFogLog, heardSignal, SIGNALS } from '../js/fog.js';
import { encodeSound, decodeSound, encodeSig, decodeSig, seatId, HOST_TYPES, GUEST_TYPES, MSG } from '../js/net/codec.js';
import { createNetHost, createNetStation, SOUND_BURST } from '../js/net/session.js';
import { createHub } from './helpers/fake-net.mjs';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const istanbul = load('istanbul');
const wire = (m) => JSON.parse(JSON.stringify(m));
const FOG = { density: 'light', visibility: 'fog', sea: 'moderate', precip: 'none', ais: 'required', daylight: 'day', mode: 'training', drill: 1 };

/** An exercise over the in-memory netplay (as net-instructor's); `each()` runs after the host's step. */
function exercise({ seed = 21, opts = FOG } = {}) {
  const hub = createHub({ kind: 'peer' });
  const host = createNetHost(hub.host(), { area: istanbul, areaId: 'istanbul', seed, opts, me: { ship: 'container', loading: 'loaded', name: 'Instructor' } });
  const x = { hub, host, ms: 0, stations: [], each: null };
  x.join = (id) => {
    const link = hub.guest(id);
    const st = createNetStation(link, { ship: 'ferry', loading: 'loaded', name: id }, { now: () => x.ms });
    const s = { id, link, st, start: null, session: null };
    st.on('start', (v) => { s.start = v; });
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
    x.hs = createSession(istanbul, { seed, ...opts, net: x.net });
    host.begin(x.hs);
    hub.flush();
    for (const s of x.stations) x.attach(s);
  };
  x.run = (seconds, dt = 1 / 30) => {
    for (let t = 0; t < seconds; t += dt) {
      x.ms += dt * 1000;
      x.hs.advance(dt);
      x.each?.();
      host.tick(dt);
      for (const s of x.stations) { s.st.tick(dt, x.ms); x.attach(s); }
      hub.flush();
    }
  };
  return x;
}

/** What `fog` heard from ship `id` (its heard list). */
const heardFrom = (fog, id) => fog.heard.filter((h) => h.id === id);
/** A seat's ship in the host's own traffic (her id there is the host world's). */
const hostShip = (x, seat) => x.net.traffic.ships.find((s) => s.seat === seat);

test('signals wire: a bridge gives only her own signals; the host passes them on under her seat\'s ship', () => {
  assert.ok(GUEST_TYPES.has(MSG.sound) && HOST_TYPES.has(MSG.sig));
  for (const p of ['P', 'S', 'PP', 'B', 'BG']) assert.deepEqual(decodeSound(wire(encodeSound({ pattern: p, k: 40 }))), { pattern: p, k: 40 });
  assert.equal(decodeSound({ p: 'PSS', k: 1 }), null, 'Rule 35(c)\'s is not hers to give');
  assert.equal(decodeSound({ p: 'SSSSS', k: 1 }), null, 'five short go blast by blast');
  assert.equal(decodeSound({ p: 'P', k: -1 }), null);
  assert.equal(decodeSound({ p: 'P', k: 1.5 }), null);
  assert.deepEqual(decodeSig(wire(encodeSig({ id: seatId(2), pattern: 'S', k: 7 }))), { id: seatId(2), pattern: 'S', k: 7 });
  assert.equal(decodeSig({ id: 12345, p: 'P', k: 1 }), null, 'only a seat\'s ship has a bridge');
});

test('signals heard: Rule 35\'s by pattern in restricted visibility, Rule 34\'s and the rest by their meaning', () => {
  assert.equal(heardSignal('P'), SIGNALS.way);
  assert.equal(heardSignal('PP').rule, 'Rule 35(b)');
  assert.equal(heardSignal('BG'), SIGNALS.anchorLong);
  const one = heardSignal('S');
  assert.equal(one.rule, 'Rule 34(a)');
  assert.match(one.whistle, /starboard/);
  assert.match(heardSignal('SSSSS').whistle, /doubt/);
  assert.match(heardSignal('SSSSSSS').whistle, /doubt/, 'five or more');
  assert.match(heardSignal('P', { restricted: false }).whistle, /bend/, 'one prolonged blast in clear weather: Rule 34(e)');
  assert.match(heardSignal('PP', { restricted: false }).whistle, /fog signal, in clear visibility/);
  assert.match(heardSignal('PSPS').whistle, /agreement to be overtaken/);
  assert.equal(heardSignal('SPS').whistle, 'no signal under the rules');
});

test('signals fog log: another bridge\'s blasts are one signal once the next is late; heard and judged under Rule 19(e)', () => {
  const fog = createFogLog({ seed: 3, record: null });
  const own = { e: 0, n: 0, heading: 0, speed: 5, spec: { L: 150 } };
  const ship = { id: seatId(1), e: 0, n: 1000, heading: 180, speed: 5, alive: true, spec: { L: 140, name: 'G1' } };
  const ctx = (time) => ({ time, own, ships: [ship], restricted: true, visM: 500, riskCpa: 1852, bridged: () => true });
  fog.remote(ship, 'S', 10);
  fog.remote(ship, 'S', 11.5);
  fog.step(0.1, ctx(12));
  // On the sound reception at once, from when it came; its meaning not yet: another blast may come.
  const pending = heardFrom(fog, ship.id);
  assert.equal(pending.length, 1);
  assert.deepEqual([pending[0].t, pending[0].pattern, pending[0].label, pending[0].rule], [12, 'SS', null, null]);
  assert.ok(fog.sounds.filter((x) => !x.own).length >= 2, 'each blast sounds at once');
  fog.step(0.1, ctx(16));
  const h = heardFrom(fog, ship.id);
  assert.equal(h.length, 1, 'the same entry, complete');
  assert.equal(h[0].pattern, 'SS');
  assert.equal(h[0].rule, 'Rule 34(a)');
  assert.equal(h[0].t, 12);
  assert.match(h[0].label, /two short/);
  assert.equal(fog.cases.has(ship.id), false, 'a manoeuvring signal is no fog signal');
  fog.remote(ship, 'P', 20);
  fog.step(0.1, ctx(30));
  assert.equal(heardFrom(fog, ship.id).at(-1).rule, 'Rule 35(a)');
  assert.ok(fog.cases.has(ship.id), 'her fog signal ahead: a Rule 19(e) case');
  // The traffic's own signals for her are left out (her bridge gives them).
  const before = fog.heardTotal;
  for (let t = 30; t < 400; t += 1) fog.step(1, ctx(t));
  assert.equal(fog.heardTotal, before);
  // Out of earshot: nothing.
  const far = { ...ship, id: seatId(2), n: 9 * 1852 };
  fog.remote(far, 'P', 401);
  fog.step(0.1, { ...ctx(410), ships: [far] });
  assert.equal(heardFrom(fog, far.id).length, 0);
});

test('signals: a trainee\'s whistle and fog signal programme are heard at the other station and the instructor\'s, from her ship', () => {
  const x = exercise();
  const a = x.join('g0'), b = x.join('g1');
  x.begin();
  x.run(2);
  const idA = a.st.seat.id, hostA = hostShip(x, a.st.seat.seat).id;
  a.session.whistle('S');
  x.run(8);
  for (const [fog, id] of [[b.session.fog, idA], [x.hs.fog, hostA]]) {
    const h = heardFrom(fog, id);
    assert.equal(h.length, 1, 'once');
    assert.equal(h[0].pattern, 'S');
    assert.ok(h[0].range > 100 && h[0].range < 1852, 'from where her ship is');
  }
  assert.ok(b.session.record.events.some((e) => /Whistle heard from G0: one short blast/.test(e.text)), 'into her debrief');
  assert.equal(heardFrom(a.session.fog, idA).length, 0, 'not her own back');
  a.session.setFogProgramme('way');
  x.run(12);
  for (const [fog, id] of [[b.session.fog, idA], [x.hs.fog, hostA]]) assert.equal(heardFrom(fog, id).at(-1).rule, 'Rule 35(a)');
  // The instructor's programme too.
  x.hs.setFogProgramme('stopped');
  x.run(20);
  const idI = x.host.mine.id;
  for (const s of [a, b]) assert.equal(heardFrom(s.session.fog, idI).at(-1)?.pattern, 'PP', `${s.id} hears the instructor`);
  // Her traffic signals are no more: what each station heard from a bridged ship came from her bridge.
  const fromBridges = heardFrom(b.session.fog, idA).map((h) => h.pattern);
  assert.ok(fromBridges.every((p) => p === 'S' || p === 'P'), fromBridges.join(','));
});

test('signals: a bridge that sounds too much is cut short; an old or a future step is dropped', () => {
  const x = exercise();
  const a = x.join('g0'), b = x.join('g1');
  x.begin();
  x.run(2);
  const hostA = hostShip(x, a.st.seat.seat).id;
  const k = Math.round(x.hs.time / STEP);
  const before = b.session.fog.sounds.length;
  for (let i = 0; i < SOUND_BURST + 10; i++) a.link.sendToHost(MSG.sound, encodeSound({ pattern: 'S', k }));
  a.link.sendToHost(MSG.sound, encodeSound({ pattern: 'P', k: k + 10000 }));
  a.link.sendToHost(MSG.sound, encodeSound({ pattern: 'P', k: 0 }));
  x.hub.flush();
  x.run(0.1);
  const got = b.session.fog.sounds.length - before;
  assert.ok(got <= SOUND_BURST && got > 0, `${got} sounded`);
  assert.equal(b.session.fog.sounds.some((s) => s.pattern === 'P' && !s.own), false);
  x.run(6);
  assert.equal(heardFrom(x.hs.fog, hostA).length, 1, 'a burst is one signal');
});

test('signals: a ship at anchor shows it on the others\' AIS', () => {
  const x = exercise({ opts: { ...FOG, visibility: 'clear' } });
  const a = x.join('g0');
  x.begin();
  x.run(4);
  const id = (r) => r.mmsi === x.host.mine.mmsi || r.static?.name === x.host.mine.name;
  assert.notEqual(a.session.aisTargets().find(id)?.report.navText, 'At anchor');
  x.each = () => { x.hs.own.status = 'anchored'; x.hs.own.speed = 0; };
  x.run(20);
  assert.equal(a.st.mirror.byId(x.host.mine.id)?.status, 'anchored');
  const t = a.session.aisTargets().find(id);
  assert.ok(t, 'her AIS target');
  assert.equal(t.report.navText, 'At anchor');
  assert.equal(t.report.nav, 1);
});
