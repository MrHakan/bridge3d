// Anchors, cable and windlass (js/anchor.js): the ground tackle, the catenary, letting go, bringing up,
// dragging, heaving up, and the anchoring drill in a session.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession, SESSION_DEFAULTS, ANCHOR_DRILLS } from '../js/sim.js';
import { KN, createOwnShip, stepOwnShip, makeShipSpec, mulberry32, OWN_SHIPS } from '../js/colreg/sim-core.js';
import {
  createAnchors, groundTackle, equipmentNumber, catenary, tensionAt, spanFor, fullyLifted, clockOf,
  anchorRows, ANCHOR_GUIDE, SHACKLE
} from '../js/anchor.js';
import { assess } from '../js/exercise.js';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const istanbul = load('istanbul');
const run = (s, secs) => { const end = s.time + secs; while (s.time < end - 1e-6 && !s.result) s.step(); };
const until = (s, cond, limit = 3600) => { const end = s.time + limit; while (!cond() && s.time < end && !s.result) s.step(); return cond(); };

/** Own ship alone in water of one depth, with the anchors: a bench for the cable without a chart. */
function bench({ ship = 'container', depth = 20, sea = 'moderate', windKn = 16, windFrom = 0, seabed = 'sand', current = null } = {}) {
  const def = OWN_SHIPS[ship];
  const spec = makeShipSpec(def.type, mulberry32(1), { L: def.L });
  spec.designT = spec.T;
  const own = createOwnShip(spec, { e: 0, n: 0, heading: 0, telegraph: 0 });
  own.env = { windFrom, windKn, leeway: true, current, depthAt: () => -depth, isLand: () => false };
  const b = { t: 0, own, said: [] };
  b.anchors = createAnchors({
    own, spec, disp: spec.L * spec.B * spec.T * 0.65 * 1.025, cb: 0.65, depthAt: () => -depth, sea, seabed,
    clock: () => b.t, say: (text) => b.said.push(text)
  });
  b.run = (secs) => { for (let i = 0; i < secs / 0.25; i++) { stepOwnShip(own, 0.25); b.anchors.step(0.25); b.t += 0.25; } };
  b.until = (cond, limit) => { for (let i = 0; i < limit / 0.25 && !cond(); i++) b.run(0.25); return cond(); };
  return b;
}

/** Let go with a little sternway, and lay the cable out to `shackles` with the engine dead slow astern
 *  (in a calm the cable only goes out as she drops back), then stop. */
function letGoAstern(b, shackles, side = 'port', { walked = false } = {}) {
  if (!walked) { b.anchors.standBy(side); b.run(ANCHOR_GUIDE.standByS + 1); }
  b.own.speed = -0.3 * KN;
  b.anchors.payOutTo(side, shackles);
  assert.equal(b.anchors.letGo(side), true);
  const a = b.anchors.anchors[side];
  b.own.telegraph = -1;
  b.until(() => a.out >= shackles * SHACKLE - 0.5, 1800);
  b.own.telegraph = 0;
}

test('anchors: off by default, a choice in the setup', () => {
  assert.equal(SESSION_DEFAULTS.anchor, 'off');
  assert.deepEqual(Object.keys(ANCHOR_DRILLS), ['off', 'drill']);
});

test('anchors: ground tackle from the Equipment Number (IACS UR A1) and a windlass at a shackle in 2.5 min', () => {
  const def = OWN_SHIPS.container;
  const spec = makeShipSpec(def.type, mulberry32(1), { L: def.L });
  const en = equipmentNumber(spec, 0.65);
  const g = groundTackle(spec, 0.65);
  assert.ok(en > 2000 && en < 4000, `EN ${en}`);
  // Table 1: EN 2871–3040 has 8 700 kg bower anchors and 632.5 m of cable, 73 mm Grade 3.
  assert.equal(g.anchorKg, 8700);
  assert.equal(g.d, 73);
  assert.equal(g.grade, 3);
  assert.equal(g.cableM % SHACKLE, 0);
  assert.equal(g.shackles, 11);
  // UR A3: continuous pull 47.5 d² N for Grade 3; at least 9 m/min.
  assert.equal(g.pull, 47.5 * 73 * 73);
  assert.ok(SHACKLE / g.speed / 60 === 2.5, 'a shackle in 2.5 minutes');
  assert.ok(g.speed * 60 >= 9);
  // The smaller ships carry smaller gear.
  const tug = groundTackle(makeShipSpec('tug', mulberry32(1), { L: OWN_SHIPS.tug.L }), 0.6);
  assert.ok(tug.anchorKg < 1500 && tug.d < 40 && tug.grade === 2, JSON.stringify(tug));
});

test('anchors: the catenary lifts off the bottom as the pull grows, and the span inverts', () => {
  const w = 1000, h = 30, out = 200;
  assert.equal(tensionAt(out - h - 1, out, h, w), 0, 'slack while the cable can lie in a heap');
  let prev = 0;
  for (const X of [175, 180, 185, 190, 195]) {
    const H = tensionAt(X, out, h, w);
    assert.ok(H > prev, `tension rises with the span at ${X} m`);
    assert.ok(Math.abs(spanFor(H, out, h, w) - X) < 0.05, 'spanFor inverts tensionAt');
    prev = H;
  }
  const Hf = fullyLifted(out, h, w);
  assert.ok(Math.abs(catenary(Hf, h, w).s - out) < 1e-6, 'fully lifted: all the cable hangs');
  assert.equal(clockOf(0), 12);
  assert.equal(clockOf(90), 3);
  assert.equal(clockOf(-60), 10);
});

test('anchors: cleared away before letting go; the forecastle reports the shackles and brings her up', () => {
  const b = bench();
  assert.equal(b.anchors.letGo('port'), false, 'not cleared away yet');
  letGoAstern(b, 6);
  assert.ok(b.until(() => b.anchors.anchors.port.state === 'down', 60), 'on the bottom');
  assert.ok(b.until(() => b.anchors.broughtUp, 1800), 'brought up');
  const a = b.anchors.anchors.port;
  assert.equal(Math.round(a.out / SHACKLE), 6);
  assert.equal(b.own.status, 'anchored');
  assert.ok(b.said.some((t) => /2 shackles in the water/.test(t)));
  assert.ok(b.said.some((t) => /brought up, 6 shackles in the water/.test(t)));
  // She lies to her anchor: the anchor ahead of her and the ship held there.
  b.run(600);
  assert.equal(b.anchors.dragging, false);
  const r = b.anchors.report()[0];
  assert.ok(r.lead >= 11 || r.lead <= 1, `the cable leads ahead, ${r.lead} o'clock`);
  const d = Math.hypot(b.own.e - a.e, b.own.n - a.n);
  assert.ok(d < a.out + 120, `she is within her cable of the anchor (${d.toFixed(0)} m)`);
});

test('anchors: she swings head to wind on her cable', () => {
  const b = bench({ windFrom: 90, windKn: 16 });
  letGoAstern(b, 6);
  b.run(2400);
  const off = Math.abs(((b.own.heading - 90) % 360 + 540) % 360 - 180);
  assert.ok(off < 30, `heading ${b.own.heading.toFixed(0)}° into a wind from 090°`);
});

test('anchors: too little cable in a gale on mud drags; the forecastle says so', () => {
  const b = bench({ sea: 'rough', windKn: 28, seabed: 'mud', depth: 25 });
  letGoAstern(b, 2);
  b.run(2400);
  const a = b.anchors.anchors.port;
  assert.ok(a.dragged > 30, `dragged ${a.dragged.toFixed(0)} m`);
  assert.ok(b.said.some((t) => /dragging/.test(t)));
});

test('anchors: heaving up takes about 2.5 minutes a shackle, and the anchor comes home', () => {
  const b = bench({ windKn: 6, sea: 'calm' });
  letGoAstern(b, 5);
  assert.ok(b.until(() => b.anchors.broughtUp, 1800));
  b.run(300);
  const from = b.anchors.anchors.port.out, t0 = b.t;
  b.own.telegraph = 0;
  assert.equal(b.anchors.heaveUp('port'), true);
  assert.ok(b.until(() => b.anchors.anchors.port.state === 'hanging', 3600), 'aweigh');
  const min = (b.t - t0) / 60, expect = (from / SHACKLE) * 2.5;
  assert.ok(min >= expect * 0.8 && min <= expect * 1.6, `${min.toFixed(1)} min for ${(from / SHACKLE).toFixed(1)} shackles`);
  assert.equal(b.anchors.broughtUp, false);
  assert.equal(b.own.status, 'underway');
  assert.ok(b.until(() => b.anchors.anchors.port.state === 'stowed', 600), 'home and secured');
  assert.ok(b.said.some((t) => /anchor aweigh/.test(t)) && b.said.some((t) => /anchor home/.test(t)));
});

test('anchors: let go from the hawse in deep water, the cable runs away to the bitter end', () => {
  const b = bench({ depth: 90 });
  b.anchors.standBy('stbd');
  b.run(ANCHOR_GUIDE.standByS + 1);
  b.anchors.letGo('stbd');
  b.run(300);
  assert.equal(b.anchors.anchors.stbd.state, 'lost');
  assert.equal(b.anchors.log.lost.length, 1);
  const rows = Object.fromEntries(anchorRows(b.anchors).map((r) => [r.id, r]));
  assert.equal(rows['anchor-walk-stbd'].pass, false);
  assert.equal(rows['anchor-lost-stbd'].pass, false);
});

test('anchors: walked back to the bottom in deep water first, then let go, it holds', () => {
  const b = bench({ depth: 50, windKn: 6, sea: 'calm' });
  b.anchors.standBy('port');
  b.run(ANCHOR_GUIDE.standByS + 1);
  b.anchors.walkBack('port');
  assert.ok(b.until(() => b.anchors.anchors.port.gear === 'brake', 900), 'walked back to just clear of the bottom');
  letGoAstern(b, 7, 'port', { walked: true });
  assert.ok(b.until(() => b.anchors.broughtUp, 3600), 'brought up');
  const rows = Object.fromEntries(anchorRows(b.anchors).map((r) => [r.id, r]));
  assert.equal(rows['anchor-walk-port'].pass, true);
  assert.equal(rows['anchor-sog-port'].pass, true);
});

test('anchors: the drill in the Istanbul inspection anchorage, brought up in the berth', () => {
  const s = createSession(istanbul, { anchor: 'drill', density: 'light', seed: 7, sea: 'moderate' });
  s.traffic.ships.length = 0;
  const berth = s.anchorBerth;
  assert.ok(berth, 'a berth');
  assert.match(berth.name, /Inspection Area S/);
  assert.ok(berth.depth >= 10 && berth.depth <= 60);
  // Up to the berth slowly, from down-wind.
  const to = (s.own.env.windFrom + 180) * Math.PI / 180;
  s.own.e = berth.e + Math.sin(to) * 400; s.own.n = berth.n + Math.cos(to) * 400;
  s.own.heading = s.own.env.windFrom; s.own.speed = 2 * KN;
  s.setTelegraph(0);
  s.anchors.standBy('port');
  const hawse = () => s.anchors.hawse(-1);
  assert.ok(until(s, () => Math.hypot(hawse()[0] - berth.e, hawse()[1] - berth.n) < 40 || s.sensors().stw < 0.2, 900));
  s.setTelegraph(-1);
  assert.ok(until(s, () => s.sensors().stw < 0.1, 600), 'way off');
  s.setTelegraph(0);
  s.anchors.payOutTo('port', Math.ceil(s.anchors.scopeGuide(berth.depth) / SHACKLE));
  assert.equal(s.anchors.letGo('port'), true);
  assert.ok(until(s, () => !!s.result, 3 * 3600), 'the drill ends');
  assert.equal(s.result.kind, 'success', s.result.text);
  assert.match(s.result.text, /Brought up at anchor/);
  const rows = Object.fromEntries(assess(s).map((r) => [r.id, r]));
  assert.equal(rows['anchor-scope'].pass, true, rows['anchor-scope'].value);
  assert.equal(rows['anchor-berth'].pass, true, rows['anchor-berth'].value);
  assert.equal(rows['anchor-held'].pass, true);
  assert.equal(rows.done, undefined, 'the drill takes the passage\'s place');
  assert.equal(s.own.entryId, 'anchored-50m-and-over', 'the anchor lights and ball');
});

test('anchors: debrief rows only once an anchor went down, outside the drill', () => {
  const s = createSession(istanbul, { density: 'light', seed: 3 });
  assert.equal(s.anchorBerth, null);
  assert.deepEqual(anchorRows(s.anchors), []);
  assert.ok(!assess(s).some((r) => r.id.startsWith('anchor')));
});
