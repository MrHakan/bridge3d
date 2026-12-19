// The On-Scene Coordinator's search assignment between bridges (#121 step 5, js/net/session.js and
// js/net/codec.js `b3d:sar`): a bridge sends it, the host makes her the OSC and every station has it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { encodeFlotsam } from '../js/flotsam.js';
import { decodeSnap, encodeSnap, encodeSarPlan, GUEST_TYPES, MSG, NET_VERSION } from '../js/net/codec.js';
import { createNetHost, createNetStation, SAR_GAP_MS } from '../js/net/session.js';
import { createHub } from './helpers/fake-net.mjs';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const istanbul = load('istanbul');
const wire = (m) => JSON.parse(JSON.stringify(m));
const OPTS = { density: 'light', visibility: 'clear', sea: 'moderate', precip: 'none', ais: 'required', daylight: 'night', mode: 'training', drill: 1 };

/** An exercise over the in-memory netplay (as net-signals'); each station's search assignments collected. */
function exercise({ seed = 21, daylight = OPTS.daylight } = {}) {
  const hub = createHub({ kind: 'peer' });
  const opts = { ...OPTS, daylight };
  let x = null;
  const host = createNetHost(hub.host(), { area: istanbul, areaId: 'istanbul', seed, opts, me: { ship: 'container', loading: 'loaded', name: 'Instructor' }, now: () => x?.ms ?? 0 });
  x = { hub, host, ms: 0, stations: [], hostSar: [] };
  host.on('sar', (m) => x.hostSar.push(m));
  x.join = (id) => {
    const link = hub.guest(id);
    const st = createNetStation(link, { ship: 'ferry', loading: 'loaded', name: id }, { now: () => x?.ms ?? 0 });
    const s = { id, link, st, start: null, session: null, sar: [] };
    st.on('start', (v) => { s.start = v; });
    st.on('sar', (m) => s.sar.push(m));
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

test('raft signals: the snapshot keeps the first starts, including zero; no pyrotechnics on other objects', () => {
  assert.ok(NET_VERSION >= 25);
  const row = { id: 1, kind: 'raft', e: 0, n: 100, heading: 90 };
  const list = [{ ...row, rocketAt: 0, handAt: 63.25 }, { ...row, id: 2, kind: 'sart', smokeAt: 0 },
    { ...row, id: 3, kind: 'aissart', rocketAt: 23.5 }, { ...row, id: 4, kind: 'piw' }];
  const snap = wire(encodeSnap({ k: 300, w: 1, o: encodeFlotsam(list) }));
  assert.deepEqual(decodeSnap(snap).o, list);
  for (const bad of [NaN, -2, 1.1, 1e15]) {
    const m = wire(snap);
    m.o[0][5] = bad;
    assert.equal(decodeSnap(m), null);
  }
  for (const bad of [-2, 43000, 1e15]) {
    const m = wire(snap);
    m.o[0][6] = bad;
    assert.equal(decodeSnap(m), null);
  }
  snap.o[0][1] = 10;
  assert.equal(decodeSnap(snap), null);
});

for (const daylight of ['night', 'day']) test(`raft signals by ${daylight}: a trainee triggers the host without a 3D view; a late station gets the same starts`, () => {
  const x = exercise({ daylight }), a = x.join('g0');
  x.begin();
  x.run(2);
  const ship = a.session.own, hd = ship.heading * Math.PI / 180;
  let r;
  for (const d of [800, 1200, 1600, 2000]) {
    r = x.host.object('add', { kind: 'raft', e: ship.e + Math.sin(hd) * d, n: ship.n + Math.cos(hd) * d });
    if (r.ok) break;
  }
  assert.ok(r.ok, r.why);
  const first = x.host.world.time + 0.25;
  x.run(2);
  const b = x.join('g1');
  x.run(3);
  assert.ok(b.session.options.net.t0 > first);
  for (const s of [x.hs, a.session, b.session]) {
    const [raft] = s.flotsam;
    assert.equal(raft.rocketAt, daylight === 'night' ? first : undefined);
    assert.equal(raft.handAt, daylight === 'night' ? first + 48 : undefined);
    assert.equal(raft.smokeAt, daylight === 'day' ? first : undefined);
    assert.equal(s.seed, x.hs.seed);
    if (s !== x.hs) assert.equal(s.options.net.hostOffset, s.options.net.t0);
  }
  assert.ok(x.host.end());
});

const AREA = { centre: { e: 0, n: 0 }, axis: 45, lengthNm: 2.5, widthNm: 1.5 };

test('OSC: a bridge\'s assignment goes to every station and the instructor\'s, from her as OSC, numbered; one each 2 s; ships in the exercise only', () => {
  assert.ok(GUEST_TYPES.has(MSG.sar));
  assert.ok(NET_VERSION >= 24);
  const x = exercise();
  const a = x.join('g0'), b = x.join('g1');
  x.begin();
  x.run(2);
  const ids = [b.st.seat.id, a.st.seat.id, x.host.mine.id];
  assert.equal(a.st.sar({ area: AREA, spacingM: 600, object: 'raft-ballast', ids }), true);
  x.run(0.2);
  for (const got of [a.sar, b.sar, x.hostSar]) {
    assert.equal(got.length, 1);
    assert.deepEqual([got[0].osc, got[0].no, got[0].ids, got[0].spacingM, got[0].object, got[0].area.axis], [a.st.seat.id, 1, ids, 600, 'raft-ballast', 45]);
  }
  // Again within 2 s: dropped; after, it goes as No. 2.
  assert.equal(a.st.sar({ area: AREA, spacingM: 500, object: 'piw', ids }), true);
  x.run(0.2);
  assert.equal(b.sar.length, 1);
  x.run(SAR_GAP_MS / 1000);
  a.st.sar({ area: AREA, spacingM: 500, object: 'piw', ids });
  x.run(0.2);
  assert.deepEqual(b.sar.map((m) => m.no), [1, 2]);
  // A seat with no ship in it: not assigned.
  b.st.sar({ area: AREA, spacingM: 500, object: 'piw', ids: [...ids, -15] });
  x.run(0.2);
  assert.equal(a.sar.length, 2);
  // The instructor's own ship as OSC.
  assert.equal(x.host.sar({ area: AREA, spacingM: 700, object: 'piw', ids: [x.host.mine.id] }), true);
  x.run(0.2);
  assert.deepEqual([a.sar.at(-1).osc, a.sar.at(-1).no, b.sar.at(-1).spacingM], [x.host.mine.id, 3, 700]);
  // Not from a station posing as the host.
  a.link.send?.(MSG.sar, encodeSarPlan({ area: AREA, spacingM: 900, object: 'piw', ids: [a.st.seat.id], osc: a.st.seat.id, no: 9 }));
  x.run(0.2);
  assert.ok(b.sar.every((m) => m.spacingM !== 900));
});
