// The instructor's drifting objects (#131, js/flotsam.js): drifted by the current and the wind's leeway,
// kept off the land; on the wire with the snapshots; a weak echo on the radar; a strike in her record and
// the debrief.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { NM } from '../js/colreg/sim-core.js';
import { FLOTSAM_GUIDE, FLOTSAM_KINDS, FLOTSAM_GROUPS, ewmbLight, cellAt, createFlotsam, createFlotsamWatch, flotsamEchoes, flotsamRows, encodeFlotsam, decodeFlotsam } from '../js/flotsam.js';
import { assess } from '../js/exercise.js';
import { createNetHost, createNetStation } from '../js/net/session.js';
import { createHub } from './helpers/fake-net.mjs';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const istanbul = load('istanbul');
const OPTS = { density: 'light', visibility: 'clear', sea: 'moderate', precip: 'none', ais: 'required', daylight: 'day', mode: 'training', drill: 1 };

test('flotsam: drifts with the current and its leeway downwind, stops at the land, at most eight, clear of ships', () => {
  const f = createFlotsam({ water: (e) => e < 500 });
  const raft = f.add({ kind: 'raft', e: 0, n: 0 }).obj, box = f.add({ kind: 'container', e: 0, n: 100 }).obj;
  // A west wind of 20 kn and no current, 600 s: downwind (east) at its leeway.
  f.step(600, { windFrom: 270, windKn: 20 });
  const ws = 20 * 1852 / 3600;
  assert.ok(Math.abs(raft.e - ws * FLOTSAM_KINDS.raft.leeway * 600) < 0.5, `raft ${raft.e}`);
  assert.ok(Math.abs(box.e - ws * FLOTSAM_KINDS.container.leeway * 600) < 0.5, `container ${box.e}`);
  assert.ok(raft.e > box.e * 2, 'a raft drifts faster than a swamped container');
  assert.ok(Math.abs(raft.n) < 1e-6);
  // A current of 0.5 m/s north, no wind.
  f.step(100, { current: () => [0, 0.5] });
  assert.ok(Math.abs(raft.n - 50) < 1e-6);
  // The land at e = 500: it stops there.
  for (let i = 0; i < 100; i++) f.step(60, { windFrom: 270, windKn: 40 });
  assert.ok(raft.e < 500 && raft.e > 450, `raft at ${raft.e}`);
  // Not on land, not by a ship, no unknown kind, no more than the most.
  assert.match(f.add({ kind: 'raft', e: 600, n: 0 }).why, /land/);
  assert.match(f.add({ kind: 'raft', e: 0, n: -1000 }, [{ e: 0, n: -1100, spec: { L: 100 } }]).why, /within 150 m of a ship/);
  assert.match(f.add({ kind: 'piano', e: 0, n: 0 }).why, /No such object/);
  while (f.list.length < FLOTSAM_GUIDE.max) assert.ok(f.add({ kind: 'wreckage', e: -f.list.length * 100, n: -500 }).ok);
  assert.match(f.add({ kind: 'raft', e: -2000, n: 0 }).why, /At most 16/);
  assert.ok(f.remove(raft.id));
  assert.equal(f.remove(raft.id), false);
});

test('flotsam: on the wire to a decimetre, and a bad row refused', () => {
  const list = [{ id: 3, kind: 'raft', e: 1234.56, n: -987.65, heading: 359.94 }, { id: 4, kind: 'wreckage', e: 0, n: 0, heading: 10 }];
  const back = decodeFlotsam(JSON.parse(JSON.stringify(encodeFlotsam(list))));
  assert.deepEqual(back.map((o) => [o.id, o.kind]), [[3, 'raft'], [4, 'wreckage']]);
  assert.ok(Math.abs(back[0].e - 1234.6) < 1e-9 && Math.abs(back[0].n + 987.6) < 1e-9);
  assert.ok(back[0].heading < 360);
  // A code past the last kind is refused.
  assert.equal(decodeFlotsam([[1, Object.keys(FLOTSAM_KINDS).length, 0, 0, 0]]), null);
  assert.equal(decodeFlotsam([[1, 0, 0.5, 0, 0]]), null);
  assert.equal(decodeFlotsam(Array.from({ length: FLOTSAM_GUIDE.max + 1 }, (_, i) => [i + 1, 0, 0, 0, 0])), null);
  // The radar: one weak, low point target each.
  const echoes = flotsamEchoes(list, () => 0.5);
  assert.equal(echoes.length, 2);
  assert.ok(echoes.every((x) => x.rcs < 0.45 && x.height < 2));
});

test('flotsam: her watch: a strike once in her record, the closest pass, and the debrief row', () => {
  const events = [];
  const record = { event: (t, kind, text) => events.push({ t, kind, text }) };
  const w = createFlotsamWatch({ record });
  const own = { e: 0, n: 0, heading: 0, spec: { L: 200, B: 32 } };
  const list = [{ id: 1, kind: 'container', e: 120, n: 0, heading: 0 }];
  // Abeam 120 m: 120 − 16 (her half-beam) − 6.1 (its half-length) ≈ 98 m clear.
  w.step(list, own, 10);
  assert.equal(flotsamRows(w)[0].pass, true);
  assert.match(flotsamRows(w)[0].value, /Closest 98 m \(floating container\)/);
  list[0].e = 30;
  w.step(list, own, 20);
  assert.deepEqual(flotsamRows(w).map((r) => [r.pass, r.value]), [[false, 'Closest 8 m (floating container)']]);
  list[0].e = 20; list[0].n = 90;
  w.step(list, own, 30);
  w.step(list, own, 31);
  assert.deepEqual(events.map((e) => [e.t, e.kind, e.text]), [[30, 'warning', 'Struck a drifting container.']]);
  assert.deepEqual(flotsamRows(w).map((r) => [r.pass, r.value, r.at]), [[false, 'Struck a drifting container', 30]]);
  // None near her: no row.
  assert.deepEqual(flotsamRows(createFlotsamWatch()), []);
});

test('flotsam: over the net, from the instructor station to a trainee\'s ship, struck and in her debrief', () => {
  const hub = createHub({ kind: 'peer' });
  let ms = 0;
  const host = createNetHost(hub.host(), { area: istanbul, areaId: 'istanbul', seed: 21, opts: OPTS, me: { ship: 'container', loading: 'loaded', name: 'Instructor' }, now: () => ms });
  const st = createNetStation(hub.guest('g0'), { ship: 'ferry', loading: 'loaded', name: 'Sea Cat' }, { now: () => ms });
  let start = null;
  st.on('start', (v) => { start = v; });
  st.tick(0.1, ms);
  hub.flush();
  assert.match(host.object('add', { kind: 'raft', e: 0, n: 0 }).why, /while the exercise runs/);
  const hs = createSession(istanbul, { seed: 21, ...OPTS, net: host.prepare() });
  host.begin(hs);
  hub.flush();
  const gs = createSession(istanbul, { seed: start.setup.seed, ...start.setup.opts, net: start.net });
  st.attach(gs);
  const run = (s) => { for (let t = 0; t < s; t += 0.1) { ms += 100; hs.advance(0.1); host.tick(0.1); st.tick(0.1, ms); hub.flush(); } };
  run(2);
  // Ahead of her a mile, where she is heading.
  const hd = gs.own.heading * Math.PI / 180;
  const at = (d) => ({ e: gs.own.e + Math.sin(hd) * d, n: gs.own.n + Math.cos(hd) * d });
  assert.match(host.object('add', { kind: 'raft', ...at(50) }).why, /within 150 m of a ship/);
  // (Somewhere ahead clear of every ship: the instructor's own may be near.)
  let r = null;
  for (const d of [0.4, 0.6, 0.8, 1, 1.3]) if ((r = host.object('add', { kind: 'container', ...at(d * NM) })).ok) break;
  assert.ok(r.ok, r.why);
  run(2);
  assert.equal(gs.flotsam.length, 1);
  const [o] = gs.flotsam, [ho] = host.objects();
  assert.ok(Math.hypot(o.e - ho.e, o.n - ho.n) < 30, 'where the host has it');
  // It drifts on the host and the station's copy follows.
  const was = { e: ho.e, n: ho.n };
  run(20);
  const [ho2] = host.objects();
  assert.ok(Math.hypot(ho2.e - was.e, ho2.n - was.n) > 0.05, 'drifted');
  // Put right on her bow: she strikes it.
  assert.ok(host.object('remove', r.id).ok);
  run(1);
  assert.equal(gs.flotsam.length, 0, 'gone from her sea');
  // (Clear of every ship is the rule for the instructor; the test puts it under her bow itself.)
  gs.flotsam = [{ id: 99, kind: 'wreckage', e: gs.own.e, n: gs.own.n, heading: 0 }];
  gs.flotsamWatch.step(gs.flotsam, gs.own, gs.time);
  assert.ok(gs.record.events.some((e) => e.text === 'Struck drifting wreckage.'));
  const row = assess(gs).find((x) => x.id === 'flotsam-clear');
  assert.deepEqual([row.pass, row.value], [false, 'Struck drifting wreckage']);
  assert.ok(host.end());
  assert.match(host.object('add', { kind: 'raft', ...at(NM) }).why, /while the exercise runs/);
});

test('a debris field: its pieces of wreckage round the spot, in water only, within the limit', () => {
  const water = (e) => e < 100;
  const f = createFlotsam({ water });
  const r = f.add({ kind: 'debris', e: 0, n: 0, heading: 30 });
  assert.ok(r.ok);
  const g = FLOTSAM_GROUPS.debris;
  assert.ok(r.objs.length >= 2 && r.objs.length <= g.n, `${r.objs.length}`);
  assert.ok(r.objs.every((o) => o.kind === 'wreckage' && o.e < 100 && Math.hypot(o.e, o.n) <= g.spreadM + 1));
  assert.equal(new Set(r.objs.map((o) => `${Math.round(o.e)},${Math.round(o.n)}`)).size, r.objs.length, 'spread, not stacked');
  // In open water every piece; over the limit none.
  const all = createFlotsam();
  assert.equal(all.add({ kind: 'debris', e: 0, n: 0 }).objs.length, g.n);
  for (let i = all.list.length; i < FLOTSAM_GUIDE.max - 2; i++) assert.ok(all.add({ kind: 'raft', e: 1000 * i, n: 5000 }).ok);
  const over = all.add({ kind: 'debris', e: 9000, n: 9000 });
  assert.equal(over.ok, false);
  assert.match(over.why, /^At most 16 objects at once: take 3 out first\.$/);
  // Wholly on land: why.
  assert.match(createFlotsam({ water: () => false }).add({ kind: 'debris', e: 0, n: 0 }).why, /land/);
});

test('a wreck and its emergency wreck marking buoy: set together, fixed, the buoy an echo, the wreck only under a deep ship', () => {
  const f = createFlotsam();
  const r = f.add({ kind: 'marked', e: 0, n: 0, heading: 90 });
  assert.ok(r.ok);
  assert.deepEqual(r.objs.map((o) => o.kind), ['wreck', 'ewmb']);
  const [w, b] = r.objs;
  assert.ok(Math.abs(b.e - 45) < 1e-6 && Math.abs(b.n) < 1e-6, 'off it on the turned side');
  // Neither drifts in a current and a gale.
  f.step(600, { current: () => [1, 1], windFrom: 0, windKn: 40 });
  assert.deepEqual([w.e, w.n, b.e], [0, 0, r.objs[1].e]);
  assert.ok(Math.abs(b.n) < 1e-6);
  // The radar sees the buoy, not the wreck.
  const echoes = flotsamEchoes(f.list, () => 0.5);
  assert.equal(echoes.length, 1);
  assert.equal(echoes[0].e, b.e);
  // Al.Bu.Y: blue 1 s, dark 0.5 s, yellow 1 s, dark 0.5 s.
  assert.deepEqual([0.2, 1.2, 1.7, 2.7, 3.2].map((t) => ewmbLight(t)), ['blue', null, 'yellow', null, 'blue']);
  // Over the wreck: a coaster drawing 4 m passes; a tanker drawing 12 m strikes it.
  const over = (T) => {
    const watch = createFlotsamWatch();
    watch.step([w], { e: 0, n: 0, heading: 0, spec: { L: 100, B: 16, T } }, 5);
    return watch.struck.length;
  };
  assert.equal(over(4), 0);
  assert.equal(over(12), 1);
  // On land, or both not at all.
  const g = createFlotsam({ water: (e, n) => n < 20 });
  const no = g.add({ kind: 'marked', e: 0, n: 0 });
  assert.equal(no.ok, false);
  assert.equal(g.list.length, 0);
});

test('an oil slick: no echo, drifts with the current and 3 % of the wind, and a ship that goes through it has it in her record', () => {
  const f = createFlotsam();
  const r = f.add({ kind: 'oil', e: 0, n: 0, heading: 0 });
  assert.ok(r.ok);
  assert.equal(flotsamEchoes(f.list, () => 0.5).length, 0);
  // 20 kn of wind from the north, no current: 0.6 kn south.
  f.step(600, { current: () => [0, 0], windFrom: 0, windKn: 20 });
  const kn = 0.5144;
  assert.ok(Math.abs(f.list[0].n + 600 * 20 * 0.03 * kn) < 1, `${f.list[0].n}`);
  const events = [];
  const watch = createFlotsamWatch({ record: { event: (t, kind, text) => events.push(text) } });
  watch.step(f.list, { e: 0, n: f.list[0].n + 150, heading: 0, spec: { L: 100, B: 16, T: 6 } }, 9);
  assert.deepEqual(events, ['Went through an oil slick.']);
  assert.equal(flotsamRows(watch)[0].value, 'Went through an oil slick');
});

test('a fog bank and a squall: a ship inside has their weather, out of them the exercise\'s again; they move with the wind alone', () => {
  const f = createFlotsam({ water: () => false });
  // Over land too, and over a ship.
  assert.ok(f.add({ kind: 'fogbank', e: 0, n: 0, heading: 0 }, [{ e: 0, n: 0, spec: { L: 200 } }]).ok);
  f.step(600, { current: () => [5, 5], windFrom: 270, windKn: 10 });
  const kn = 0.5144;
  assert.ok(Math.abs(f.list[0].e - 600 * 10 * 0.6 * kn) < 1 && Math.abs(f.list[0].n) < 1e-6, `${f.list[0].e} ${f.list[0].n}`);
  assert.equal(f.list[0].heading, 0, 'it does not turn');
  assert.equal(cellAt(f.list, f.list[0].e, f.list[0].n + 1800).kind, 'fogbank', '2 nm along its course');
  assert.equal(cellAt(f.list, f.list[0].e + 1500, f.list[0].n), null, '1.5 nm across it');

  const s = createSession(istanbul, { seed: 3, ...OPTS, sea: 'calm', familiarise: false });
  const own = s.own, wind = own.env.windKn;
  s.flotsam = [{ id: 1, kind: 'squall', e: own.e, n: own.n, heading: 0 }];
  s.step();
  assert.equal(s.cell, 'squall');
  assert.equal(s.weather.rain, 1);
  assert.ok(s.vis.restricted && s.vis.nm === 0.8, s.vis.label);
  assert.equal(own.env.windKn, wind + 20);
  // A fog bank over the squall: the squall has her.
  s.flotsam.push({ id: 2, kind: 'fogbank', e: own.e, n: own.n, heading: 0 });
  s.step();
  assert.equal(s.cell, 'squall');
  s.flotsam.shift();
  s.step();
  assert.equal(s.cell, 'fogbank');
  assert.equal(s.vis.nm, 0.3);
  assert.equal(s.weather.rain, 0);
  assert.equal(own.env.windKn, wind);
  s.flotsam.length = 0;
  s.step();
  assert.equal(s.cell, null);
  assert.equal(s.vis.restricted, false);
  const notes = s.record.events.filter((e) => /squall|fog bank/.test(e.text)).map((e) => e.text);
  assert.deepEqual(notes, ['In a squall: heavy rain — about 0.8 nm, wind gusting ' + (wind + 20) + ' kn.', 'In a fog bank: fog — about 0.3 nm.', 'Out of a fog bank: clear.']);
});

test('flotsam: a search and rescue drill\'s survivors (js/sar-drill.js) out of the clear-of row unless struck; its kinds on the wire', () => {
  const w = createFlotsamWatch();
  const own = { e: 0, n: 0, heading: 0, spec: { L: 100, B: 16 } };
  w.step([{ id: 900001, kind: 'piw', e: 20, n: 0, sar: true }], own, 1);
  assert.deepEqual(flotsamRows(w), []);
  w.step([{ id: 900001, kind: 'piw', e: 8, n: 0, sar: true }], own, 2);
  assert.equal(flotsamRows(w)[0]?.pass, false);
  for (const kind of ['piw', 'boat']) {
    const back = decodeFlotsam(encodeFlotsam([{ id: 3, kind, e: 10, n: -20, heading: 0 }]));
    assert.equal(back[0].kind, kind);
  }
});
