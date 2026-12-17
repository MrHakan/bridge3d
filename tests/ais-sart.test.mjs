// An AIS-SART among the instructor's flotsam (#121 step 2, js/flotsam.js and js/ais.js): its position
// reports once a minute with the status "AIS-SART active", received on a trainee's ship over the net,
// activated from the first, its own symbol and target data; no radar SART's dots.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { NM } from '../js/colreg/sim-core.js';
import { FLOTSAM_KINDS, createAisSarts, aisSartMmsi, encodeFlotsam, decodeFlotsam } from '../js/flotsam.js';
import { reportInterval, aisAntennaHeight, createAis, AIS_GUIDE } from '../js/ais.js';
import { targetData, drawTargetSymbol } from '../js/target-symbols.js';
import { createNetHost, createNetStation } from '../js/net/session.js';
import { createHub } from './helpers/fake-net.mjs';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const istanbul = load('istanbul');
const OPTS = { density: 'light', visibility: 'clear', sea: 'moderate', precip: 'none', ais: 'required', daylight: 'day', mode: 'training', drill: 1 };

test('AIS-SART: a kind of its own, on the wire, a minute between reports, its antenna a metre up', () => {
  const k = FLOTSAM_KINDS.aissart;
  assert.equal(k.code, 9);
  assert.equal(k.aisSart, true);
  // No radar SART: the radar's 12 dots are for `sart` alone.
  assert.equal(k.sart, undefined);
  const rows = encodeFlotsam([{ id: 3, kind: 'aissart', e: 12.34, n: -5.6, heading: 10 }]);
  assert.deepEqual(decodeFlotsam(rows), [{ id: 3, kind: 'aissart', e: 12.3, n: -5.6, heading: 10 }]);
  assert.equal(reportInterval('SART', { sogKn: 1 }), 60);
  assert.equal(aisAntennaHeight({ antennaM: 1, D: 1, T: 0, L: 1 }), 1);
  assert.equal(aisSartMmsi(7), 970010007);
  assert.equal(String(aisSartMmsi(12345)).slice(0, 3), '970');
  // None in the sea: the ships given, the same array.
  const sarts = createAisSarts(), ships = [{ id: 1 }];
  assert.equal(sarts.with(ships, [], 0), ships);
  assert.equal(sarts.with(ships, [{ id: 2, kind: 'raft', e: 0, n: 0, heading: 0 }], 0), ships);
});

test('AIS-SART: received activated, status 14, its drift as course and speed, never put to sleep, lost when it stops', () => {
  const ais = createAis({ seed: 4, fit: 'none', guide: { ...AIS_GUIDE, lossRate: 0, gnssSigmaM: 0 } });
  const own = { e: 0, n: 0, heading: 0, speed: 0, spec: { L: 200, B: 32, D: 20, T: 10 } };
  const sarts = createAisSarts();
  // 4 NM north, drifting east at 0.5 m/s (about 1 kn).
  const raft = { id: 5, kind: 'aissart', e: 0, n: 4 * NM, heading: 0 };
  for (let t = 0; t <= 300; t += 1) {
    raft.e = 0.5 * t;
    ais.step(t, own, sarts.with([], [raft], t));
  }
  const list = ais.list(300, { e: 0, n: 0, cog: 0, sog: 0 });
  assert.equal(list.length, 1, 'the traffic carries none (fit none), the AIS-SART still sends');
  const [t] = list;
  assert.equal(t.mmsi, 970010005);
  assert.equal(t.sart, true);
  assert.equal(t.state, 'activated');
  assert.equal(t.report.nav, 14);
  assert.equal(t.report.navText, 'AIS-SART active');
  assert.equal(t.static.name, 'SART ACTIVE');
  assert.ok(Math.abs(t.cog - 90) < 1, `COG ${t.cog}`);
  assert.ok(Math.abs(t.sog - 0.97) < 0.05, `SOG ${t.sog}`);
  // Reports once a minute: the last one under a minute old.
  assert.ok(t.age < 60 && t.age >= 0, `age ${t.age}`);
  ais.activate(t.mmsi, false);
  assert.equal(ais.list(300, { e: 0, n: 0, cog: 0, sog: 0 })[0].state, 'activated', 'not put to sleep');
  const rows = Object.fromEntries(targetData(ais.list(300, { e: 0, n: 0, cog: 0, sog: 0 })[0]));
  assert.match(rows.AIS, /^AIS-SART/);
  assert.equal(rows.TYPE, 'AIS-SART: survivors, SART ACTIVE');
  assert.equal(rows.NAV, 'AIS-SART active');
  assert.equal(rows.SIZE, undefined);
  // Out of VHF reach (a metre up: about 2.5 × (√own + 1) NM), nothing is received.
  const far = createAis({ seed: 4, guide: { ...AIS_GUIDE, lossRate: 0 } }), s2 = createAisSarts();
  const reach = AIS_GUIDE.vhfK * (Math.sqrt(aisAntennaHeight(own.spec)) + 1) * NM;
  const out = { id: 6, kind: 'aissart', e: 0, n: reach + 500, heading: 0 };
  for (let k = 0; k <= 180; k++) far.step(k, own, s2.with([], [out], k));
  assert.equal(far.list(180, { e: 0, n: 0, cog: 0, sog: 0 }).length, 0);
  // It stops (taken out): lost after five minutes without a report.
  for (let k = 301; k <= 700; k++) ais.step(k, own, []);
  assert.equal(ais.list(700, { e: 0, n: 0, cog: 0, sog: 0 })[0].state, 'lost');
});

test('AIS-SART: its symbol, a circle and a cross in the danger colour', () => {
  const calls = [];
  const ctx = new Proxy({}, {
    get: (o, k) => (k in o ? o[k] : (...a) => calls.push([k, ...a])),
    set: (o, k, v) => { o[k] = v; calls.push([`=${String(k)}`, v]); return true; }
  });
  const t = { kind: 'ais', sart: true, state: 'activated', e: 0, n: 0, ve: 0, vn: 0, hdg: null, cog: 0 };
  drawTargetSymbol(ctx, t, { toScreen: () => [50, 50], up: 0, pxPerM: 1, vectorMin: 6, colours: { normal: 'N', danger: 'D' } });
  assert.ok(calls.some(([k, v]) => k === '=strokeStyle' && v === 'D'), 'red');
  assert.ok(calls.some(([k, x, y, r, a0, a1]) => k === 'arc' && x === 50 && y === 50 && r === 7 && a1 === Math.PI * 2), 'circle');
  assert.equal(calls.filter(([k]) => k === 'moveTo').length, 2, 'the cross, and no heading line or vector');
});

test('AIS-SART: put in by the instructor, on a trainee\'s AIS over the net', () => {
  const hub = createHub({ kind: 'peer' });
  let ms = 0;
  const host = createNetHost(hub.host(), { area: istanbul, areaId: 'istanbul', seed: 21, opts: OPTS, me: { ship: 'container', loading: 'loaded', name: 'Instructor' }, now: () => ms });
  const st = createNetStation(hub.guest('g0'), { ship: 'ferry', loading: 'loaded', name: 'Sea Cat' }, { now: () => ms });
  let start = null;
  st.on('start', (v) => { start = v; });
  st.tick(0.1, ms);
  hub.flush();
  const hs = createSession(istanbul, { seed: 21, ...OPTS, net: host.prepare() });
  host.begin(hs);
  hub.flush();
  const gs = createSession(istanbul, { seed: start.setup.seed, ...start.setup.opts, net: start.net });
  st.attach(gs);
  const run = (s) => { for (let t = 0; t < s; t += 0.1) { ms += 100; hs.advance(0.1); host.tick(0.1); st.tick(0.1, ms); hub.flush(); } };
  run(2);
  const hd = gs.own.heading * Math.PI / 180;
  const at = (d) => ({ e: gs.own.e + Math.sin(hd) * d, n: gs.own.n + Math.cos(hd) * d });
  let r = null;
  for (const d of [0.6, 0.8, 1, 1.3, 1.6]) if ((r = host.object('add', { kind: 'aissart', ...at(d * NM) })).ok) break;
  assert.ok(r.ok, r.why);
  run(75);
  const sart = gs.sensorTargets().find((t) => t.sart);
  assert.ok(sart, 'received on her AIS');
  assert.equal(sart.mmsi, aisSartMmsi(r.id));
  assert.equal(sart.state, 'activated');
  assert.ok(Math.hypot(sart.e - gs.flotsam[0].e, sart.n - gs.flotsam[0].n) < 60, 'where the raft is');
  assert.ok(host.end());
});
