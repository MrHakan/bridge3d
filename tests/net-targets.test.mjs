// The instructor's target ships (M15f): put in the host's traffic (js/net/world.js), given a course and
// speed, moved and taken out from the instructor station (js/net/session.js), and in every station's
// traffic as any other ship; the overview maps a click to the area (js/net/overview.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { NM, KN } from '../js/colreg/sim-core.js';
import { createSeats } from '../js/net/seats.js';
import { createWorld, MAX_TARGETS, TARGET_TYPES, TARGET_SIGNALS, TARGET_SLOW_KN, TARGET_SPACING_M, targetMaxKn } from '../js/net/world.js';
import { colregEntryId } from '../js/colreg/sim-core.js';
import { encodePose, decodePose } from '../js/net/codec.js';
import { createNetHost, createNetStation } from '../js/net/session.js';
import { createOverview } from '../js/net/overview.js';
import { createHub } from './helpers/fake-net.mjs';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const istanbul = load('istanbul');
const OPTS = { density: 'light', visibility: 'clear', sea: 'moderate', precip: 'none', ais: 'required', daylight: 'day', mode: 'training', drill: 1 };
const wrap = (d) => ((d % 360) + 360) % 360;
const turnTo = (a, b) => Math.abs(((b - a + 540) % 360) - 180);

/** A host world with one trainee's ship in it, and her start. */
function world(seed = 3) {
  const seats = createSeats({ seed, mid: 271 });
  const w = createWorld({ area: istanbul, seed, seats });
  const g = seats.claim('g', { ship: 'container', name: 'Sea Cat' });
  const start = w.startFor(w.seatSpec(g));
  const ship = w.addSeat(g, start);
  w.shipsDelta();
  return { w, start, ship };
}

test('targets: one goes in where the instructor puts her, on her course and speed, and every station hears of her', () => {
  const { w, start } = world();
  const r = w.addTarget({ type: 'bulk', e: start.e, n: start.n + 1.5 * NM, course: 180, kn: 12 });
  assert.ok(r.ok, r.why);
  const t = r.ship;
  assert.equal(t.heading, 180);
  assert.equal(t.speed / KN, 12);
  assert.ok(t.drill, 'she holds her course and speed');
  assert.ok(t.ais?.mmsi, 'a bulk carrier carries AIS');
  const d = w.shipsDelta();
  assert.deepEqual(d.add.map((s) => s.id), [t.id], 'in the next list for the stations');
  assert.equal(d.add[0].ais.name, t.ais.name);
  for (let i = 0; i < 240; i++) w.step(0.25);
  assert.ok(Math.abs(t.n - (start.n + 1.5 * NM - 12 * KN * 60)) < 5, 'a minute on at 12 kn');
  assert.equal(t.heading, 180);
  assert.deepEqual(w.targets(), [t]);
});

test('targets: not on land, in shallow water, on another ship, of an unknown type, too fast, or more than the most', () => {
  const { w, start } = world();
  const ok = { type: 'coaster', e: start.e, n: start.n + 1.5 * NM, course: 0, kn: 8 };
  assert.match(w.addTarget({ ...ok, e: start.e + 5000 }).why, /land or water too shallow/);
  assert.match(w.addTarget({ ...ok, n: start.n + 50 }).why, /too close/);
  assert.match(w.addTarget({ ...ok, n: start.n + 0.4 * NM }).why, /0\.5 NM from a trainee's/, 'room for her to act');
  assert.match(w.addTarget({ ...ok, type: 'barge' }).why, /No such target type/);
  assert.match(w.addTarget({ ...ok, course: 360 }).why, /course/);
  assert.match(w.addTarget({ ...ok, kn: targetMaxKn('coaster') + 1 }).why, /speed from 0 to 17 kn/);
  assert.match(w.addTarget({ ...ok, e: NaN }).why, /Choose a spot/);
  assert.ok(TARGET_TYPES.every((t) => targetMaxKn(t) > 0));
  let placed = 0;
  for (let k = 0; placed < MAX_TARGETS + 2 && k < 200; k++) {
    const r = w.addTarget({ ...ok, n: start.n + 1.2 * NM + k * (TARGET_SPACING_M + 50), kn: 0 });
    if (r.ok) placed++;
    else if (/At most/.test(r.why)) break;
  }
  assert.equal(placed, MAX_TARGETS);
  assert.match(w.addTarget({ ...ok, n: start.n - 3 * NM }).why, /At most 8 targets/);
});

test('targets: her signals by her type (NUC, RAM, CBD, towing, fishing), her lights with them, slow when not under command', () => {
  const { w, start } = world();
  for (const type of TARGET_TYPES) assert.ok(TARGET_SIGNALS[type]?.length >= 1, type);
  const at = (k) => ({ e: start.e + (k - 1) * 0.3 * NM, n: start.n + 1.5 * NM, course: 180 });
  // Her own by default: a trawler trawls.
  const tr = w.addTarget({ type: 'trawler', ...at(0), kn: 3 });
  assert.ok(tr.ok, tr.why);
  assert.equal(tr.ship.status, 'trawling');
  // Not under command: her lights, and no more than 5 kn.
  assert.match(w.addTarget({ type: 'bulk', status: 'nuc', ...at(1), kn: 12 }).why, new RegExp(`0 to ${TARGET_SLOW_KN} kn`));
  const nuc = w.addTarget({ type: 'bulk', status: 'nuc', ...at(1), kn: 4 });
  assert.ok(nuc.ok, nuc.why);
  assert.deepEqual([nuc.ship.status, nuc.ship.entryId], ['nuc', colregEntryId(nuc.ship.spec, 'nuc')]);
  assert.match(w.steerTarget(nuc.ship.id, { course: 90, kn: 10 }).why, /0 to 5 kn/);
  const cbd = w.addTarget({ type: 'tanker', status: 'cbd', ...at(2), kn: 12 });
  assert.deepEqual([cbd.ok, cbd.ship?.entryId], [true, 'constrained-by-draught']);
  // Not hers to show.
  assert.match(w.addTarget({ type: 'sailboat', status: 'nuc', ...at(3), kn: 4 }).why, /does not show that/);
  assert.match(w.addTarget({ type: 'ferry', status: 'cbd', ...at(3), kn: 4 }).why, /does not show that/);
  // On the wire as in the traffic: the stations see her signals.
  assert.deepEqual([nuc.ship, cbd.ship].map((s) => decodePose(encodePose(s)).status), ['nuc', 'cbd']);
});

test('targets: steered, she turns and slows as a ship does; moved, she is where she was put; removed, the stations hear she is gone', () => {
  const { w, start } = world();
  const t = w.addTarget({ type: 'container', e: start.e, n: start.n + 1.5 * NM, course: 180, kn: 15 }).ship;
  w.shipsDelta();
  assert.ok(w.steerTarget(t.id, { course: 90, kn: 6 }).ok);
  w.step(1);
  assert.ok(turnTo(t.heading, 90) > 30, 'not round at once');
  for (let i = 0; i < 720; i++) w.step(0.25);
  assert.ok(turnTo(t.heading, 90) < 1, `round to 090 (${t.heading})`);
  assert.ok(Math.abs(t.speed / KN - 6) < 0.05);
  assert.match(w.steerTarget(t.id, { course: 90, kn: 40 }).why, /speed/);
  // Back where she went in.
  const to = { e: start.e, n: start.n + 1.5 * NM };
  assert.ok(w.moveTarget(t.id, to).ok);
  assert.deepEqual([t.e, t.n], [to.e, to.n]);
  w.step(1);
  assert.ok(turnTo(wrap(t.heading), 90) < 1, 'on the course she had');
  assert.match(w.moveTarget(t.id, { e: start.e + 5000, n: start.n }).why, /land/);
  assert.ok(w.removeTarget(t.id));
  assert.equal(w.removeTarget(t.id), false);
  assert.deepEqual(w.targets(), []);
  assert.ok(w.shipsDelta().del.includes(t.id));
  assert.match(w.steerTarget(t.id, { course: 0, kn: 1 }).why, /left the exercise/);
});

test('targets: steered at the shore, she stops short of it and comes off when turned away', () => {
  const { w, start } = world();
  const { scenario } = istanbul;
  const t = w.addTarget({ type: 'coaster', e: start.e, n: start.n + 1.5 * NM, course: 90, kn: 12 }).ship;
  const depth = (s) => -(scenario.seabedAt ?? scenario.heightAt).call(scenario, s.e, s.n);
  let least = Infinity;
  for (let i = 0; i < 2400; i++) {
    w.step(0.25);
    assert.ok(!scenario.isLand(t.e, t.n), `afloat at ${i}`);
    least = Math.min(least, depth(t));
  }
  assert.ok(least >= t.spec.T, `water under her (${least.toFixed(1)} m)`);
  assert.ok(t.speed / KN < 1, 'no way on at the shore');
  assert.ok(t.e - start.e > 500, 'she went some way first');
  assert.deepEqual(w.targets(), [t], 'still in the exercise');
  const at = { e: t.e, n: t.n };
  w.steerTarget(t.id, { course: 270, kn: 12 });
  for (let i = 0; i < 1200; i++) w.step(0.25);
  assert.ok(Math.hypot(t.e - at.e, t.n - at.n) > 500, 'off again');
});

test('targets: the traffic\'s own ships come out the same with targets or none', () => {
  const a = world(9), b = world(9);
  b.w.addTarget({ type: 'tanker', e: b.start.e, n: b.start.n + 1.5 * NM, course: 0, kn: 10 });
  for (let i = 0; i < 1200; i++) { a.w.step(0.25); b.w.step(0.25); }
  const pick = (w) => w.traffic.ships.filter((s) => !s.target && s.seat === undefined && s.mode !== 'route').map((s) => [s.id, s.e, s.n]);
  assert.deepEqual(pick(b.w), pick(a.w), 'still vessels where they were');
  const names = (w) => w.traffic.ships.filter((s) => !s.target && s.seat === undefined).slice(0, 10).map((s) => s.spec.name);
  assert.deepEqual(names(b.w).slice(0, 5), names(a.w).slice(0, 5));
  // In the order they came: a target takes an id from the same count, so later ships' ids differ.
  const mmsi = (w) => w.traffic.ships.filter((s) => !s.target && s.seat === undefined).map((s) => s.ais?.mmsi ?? 0);
  assert.deepEqual(mmsi(b.w), mmsi(a.w), 'her AIS from her own stream');
});

test('targets: from the instructor station in the run only, and in a trainee\'s traffic with her AIS', () => {
  const hub = createHub({ kind: 'peer' });
  let ms = 0;
  const host = createNetHost(hub.host(), { area: istanbul, areaId: 'istanbul', seed: 21, opts: OPTS, me: { ship: 'container', loading: 'loaded', name: 'Instructor' }, now: () => ms });
  const st = createNetStation(hub.guest('g0'), { ship: 'ferry', loading: 'loaded', name: 'Sea Cat' }, { now: () => ms });
  let start = null, gs = null;
  st.on('start', (v) => { start = v; });
  st.tick(0.1, ms);
  hub.flush();
  assert.match(host.target('add', { type: 'bulk', e: 0, n: 0, course: 0, kn: 5 }).why, /while the exercise runs/);
  const net = host.prepare();
  const hs = createSession(istanbul, { seed: 21, ...OPTS, net });
  host.begin(hs);
  hub.flush();
  gs = createSession(istanbul, { seed: start.setup.seed, ...start.setup.opts, net: start.net });
  st.attach(gs);
  const run = (s) => { for (let t = 0; t < s; t += 0.1) { ms += 100; hs.advance(0.1); host.tick(0.1); st.tick(0.1, ms); hub.flush(); } };
  run(2);
  const r = host.target('add', { type: 'bulk', e: gs.own.e, n: gs.own.n + 2 * NM, course: 180, kn: 10 });
  assert.ok(r.ok, r.why);
  const [t] = host.targets();
  assert.equal(t.id, r.id);
  assert.equal(t.kn, 10);
  assert.equal(t.course, 180);
  run(3);
  const seen = gs.traffic.ships.find((s) => s.ais?.name === t.name || s.spec?.name?.toUpperCase() === t.name);
  assert.ok(seen, 'in her traffic');
  assert.ok(Math.abs(seen.n - (gs.own.n + 2 * NM)) < 1000);
  assert.ok(seen.ais?.mmsi, 'her AIS static from the host');
  run(12);
  assert.ok(gs.ais.targets.has(seen.ais.mmsi), 'on her AIS');
  // Moved, she is there on the trainee's screen with the next snapshot: no sweep across it.
  const spots = [[0, 3.2], [0, -2.5], [-1.2, 2], [1.2, 2], [0, 4]].map(([e, n]) => ({ e: gs.own.e + e * NM, n: gs.own.n + n * NM }));
  const to = spots.find((p) => host.target('move', t.id, p).ok);
  assert.ok(to, 'a spot to move her to');
  const from = { e: seen.e, n: seen.n };
  let between = 0;
  for (let i = 0; i < 20; i++) {
    run(0.1);
    if (Math.hypot(seen.e - from.e, seen.n - from.n) > 300 && Math.hypot(seen.e - to.e, seen.n - to.n) > 300) between++;
  }
  assert.equal(between, 0, 'never on the way between');
  assert.ok(Math.hypot(seen.e - to.e, seen.n - to.n) < 100, 'where she was put');
  assert.ok(Math.hypot(seen.e - gs.own.e, seen.n - gs.own.n) > 1.5 * NM, 'never past the trainee');
  assert.ok(host.target('steer', t.id, { course: 270, kn: 4 }).ok);
  assert.ok(host.target('remove', t.id).ok);
  run(3);
  assert.ok(!gs.traffic.ships.some((s) => s.ais?.name === t.name), 'gone from her traffic');
  assert.equal(host.target('remove', t.id).ok, false);
  assert.ok(host.end());
  assert.match(host.target('add', { type: 'bulk', e: gs.own.e, n: gs.own.n + 2 * NM, course: 0, kn: 5 }).why, /while the exercise runs/);
});

test('targets: a click on the overview is the spot in the area where it was drawn', () => {
  globalThis.document ??= { documentElement: { dataset: {}, className: '' } };
  globalThis.getComputedStyle ??= () => ({ getPropertyValue: () => '' });
  const canvas = {
    clientWidth: 600, clientHeight: 400, width: 0, height: 0,
    ownerDocument: { createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d() }) },
    getContext: () => ctx2d()
  };
  function ctx2d() {
    return new Proxy({ measureText: () => ({ width: 10 }) }, { get: (o, k) => (k in o ? o[k] : () => {}), set: () => true });
  }
  const ov = createOverview(canvas);
  assert.equal(ov.toWorld(1, 1), null, 'before a draw');
  const cards = [{ seat: 0, e: 1000, n: 2000, heading: 0, state: 'human', name: 'A' }, { seat: 1, e: 4000, n: 3500, heading: 90, state: 'human', name: 'B' }];
  const targets = [{ id: 1, e: 9000, n: -2000, heading: 0, sog: 5, name: 'T' }];
  assert.ok(ov.draw({ area: istanbul, cards, targets }));
  const v = ov.view;
  for (const p of [...cards, ...targets]) {
    const x = (p.e - v.e0) * v.scale, y = v.h - (p.n - v.n0) * v.scale;
    assert.ok(x > 0 && x < 600 && y > 0 && y < 400, 'the view holds the targets too');
    const back = ov.toWorld(x, y);
    assert.ok(Math.abs(back.e - p.e) < 1e-6 && Math.abs(back.n - p.n) < 1e-6);
  }
});
