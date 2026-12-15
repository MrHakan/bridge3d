// Signal lamps between bridges (js/lamp.js over js/net/session.js and js/net/codec.js): a trainee's lamp keyed
// on and off reaches the other station and the instructor's from her ship, and is read there as she keyed it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { encodeLamp, decodeLamp, encodeBeam, decodeBeam, seatId, HOST_TYPES, GUEST_TYPES, MSG } from '../js/net/codec.js';
import { createNetHost, createNetStation, LAMP_BURST } from '../js/net/session.js';
import { createLamps, keyText } from '../js/lamp.js';
import { createHub } from './helpers/fake-net.mjs';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const istanbul = load('istanbul');
const wire = (m) => JSON.parse(JSON.stringify(m));
const OPTS = { density: 'light', visibility: 'clear', sea: 'moderate', precip: 'none', ais: 'required', daylight: 'night', mode: 'training', drill: 1 };

/** An exercise over the in-memory netplay (as net-signals'); each station's lamp edges collected. */
function exercise({ seed = 21 } = {}) {
  const hub = createHub({ kind: 'peer' });
  const host = createNetHost(hub.host(), { area: istanbul, areaId: 'istanbul', seed, opts: OPTS, me: { ship: 'container', loading: 'loaded', name: 'Instructor' } });
  const x = { hub, host, ms: 0, stations: [], hostLamps: [] };
  host.on('lamp', (m) => x.hostLamps.push(m));
  x.join = (id) => {
    const link = hub.guest(id);
    const st = createNetStation(link, { ship: 'ferry', loading: 'loaded', name: id }, { now: () => x.ms });
    const s = { id, link, st, start: null, session: null, lamps: [] };
    st.on('start', (v) => { s.start = v; });
    st.on('lamp', (m) => s.lamps.push(m));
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

test('lamp wire: on or off, her clock and the aim; from the host under a seat\'s ship', () => {
  assert.ok(GUEST_TYPES.has(MSG.lamp) && HOST_TYPES.has(MSG.beam));
  assert.deepEqual(decodeLamp(wire(encodeLamp({ on: true, w: 12345.4, a: 359.6 }))), { on: true, w: 12345, a: 0 });
  assert.deepEqual(decodeLamp(wire(encodeLamp({ on: false, w: 7, a: 90 }))), { on: false, w: 7, a: 90 });
  for (const bad of [null, { o: 2, w: 1, a: 1 }, { o: 1, w: -1, a: 1 }, { o: 1, w: 1, a: 360 }, { o: 1, w: 1.5, a: 1 }]) assert.equal(decodeLamp(bad), null);
  assert.deepEqual(decodeBeam(wire(encodeBeam({ id: seatId(2), on: true, w: 10, a: 45 }))), { id: seatId(2), on: true, w: 10, a: 45 });
  assert.equal(decodeBeam(wire(encodeBeam({ id: 5, on: true, w: 10, a: 45 }))), null, 'a seat\'s ship only');
});

test('lamp: a trainee keys AA; the other station and the instructor\'s get it from her ship, edge by edge, and read it', () => {
  const x = exercise();
  const a = x.join('g0'), b = x.join('g1');
  x.begin();
  x.run(2);
  const idA = a.st.seat.id;
  const flashes = keyText('AA', 0.2);
  const t0 = x.ms / 1000;
  const mine = createLamps();
  let i = 0;
  x.run(4, 1 / 60, (now) => {
    const at = now - t0;
    // Her key, as a hand keys: each edge when its time comes.
    while (i < flashes.length * 2) {
      const [on, off] = flashes[i >> 1];
      const due = i % 2 ? off : on;
      if (at < due) break;
      const edge = mine.key(i % 2 === 0, now, 30);
      assert.ok(edge, `edge ${i}`);
      assert.equal(a.st.lamp(edge), true);
      i++;
    }
  });
  assert.equal(i, flashes.length * 2);
  for (const got of [b.lamps, x.hostLamps]) {
    assert.equal(got.length, flashes.length * 2);
    assert.ok(got.every((m) => m.a === 30));
    assert.deepEqual(got.map((m) => m.on), flashes.flatMap(() => [true, false]));
  }
  assert.ok(b.lamps.every((m) => m.ship.id === idA), 'from her ship');
  assert.equal(x.hostLamps[0].ship.seat, a.st.seat.seat);
  assert.equal(a.lamps.length, 0, 'not her own back');
  // Read at the other station, her lamp's edges on her own clock.
  const read = [];
  const theirs = createLamps({ onRead: (r) => read.push(r) });
  const own = { e: b.lamps[0].ship.e + 300 * Math.sin(30 * Math.PI / 180), n: b.lamps[0].ship.n + 300 * Math.cos(30 * Math.PI / 180) };
  for (const m of b.lamps) theirs.remote(m.ship, m, 100);
  for (let now = 100; now < 110; now += 0.05) theirs.step(now, { own, day: 0 });
  assert.deepEqual(read.map((r) => [r.kind, r.text]), [['seen', 'AA']]);

  // The instructor's lamp: every station gets it from her ship.
  assert.equal(x.host.lamp({ on: true, w: 5000, a: 180 }), true);
  assert.equal(x.host.lamp({ on: false, w: 5200, a: 180 }), true);
  x.run(0.2);
  for (const s of [a, b]) assert.deepEqual(s.lamps.slice(-2).map((m) => [m.ship.id, m.on, m.w]), [[x.host.mine.id, true, 5000], [x.host.mine.id, false, 5200]]);
});

test('lamp: a bridge that keys faster than a hand can is cut short; her lamp put out always goes', () => {
  const x = exercise();
  const a = x.join('g0'), b = x.join('g1');
  x.begin();
  x.run(2);
  const before = b.lamps.length;
  for (let k = 0; k < LAMP_BURST + 40; k++) a.link.sendToHost(MSG.lamp, encodeLamp({ on: true, w: k * 10, a: 0 }));
  a.link.sendToHost(MSG.lamp, encodeLamp({ on: false, w: 2000, a: 0 }));
  x.hub.flush();
  x.run(0.05);
  const got = b.lamps.slice(before);
  assert.ok(got.filter((m) => m.on).length <= LAMP_BURST + 1, `${got.length}`);
  assert.equal(got.at(-1).on, false, 'put out');
});
