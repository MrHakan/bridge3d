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
  anchorRows, pickBerth, ANCHOR_GUIDE, SHACKLE
} from '../js/anchor.js';
import { STRAIT } from '../js/colreg/sim-core.js';
import { assess, briefing } from '../js/exercise.js';
import { createFogLog, fogRows, signalFor, FOG_GUIDE } from '../js/fog.js';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const istanbul = load('istanbul');
const run = (s, secs) => { const end = s.time + secs; while (s.time < end - 1e-6 && !s.result) s.step(); };
const until = (s, cond, limit = 3600) => { const end = s.time + limit; while (!cond() && s.time < end && !s.result) s.step(); return cond(); };

/** Own ship alone in water of one depth, with the anchors: a bench for the cable without a chart. */
function bench({ ship = 'container', depth = 20, sea = 'moderate', windKn = 16, windFrom = 0, seabed = 'sand', current = null, depthAt = null } = {}) {
  const dAt = depthAt ?? (() => -depth);
  const def = OWN_SHIPS[ship];
  const spec = makeShipSpec(def.type, mulberry32(1), { L: def.L });
  spec.designT = spec.T;
  const own = createOwnShip(spec, { e: 0, n: 0, heading: 0, telegraph: 0 });
  own.env = { windFrom, windKn, leeway: true, current, depthAt: dAt, isLand: () => false };
  const b = { t: 0, own, said: [] };
  b.anchors = createAnchors({
    own, spec, disp: spec.L * spec.B * spec.T * 0.65 * 1.025, cb: 0.65, depthAt: dAt, sea, seabed,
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
  assert.equal(s.result.passage, undefined);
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

test('anchors: a running cable is past the brake and the windlass, and only a walk to near the bottom counts', () => {
  // Let go from the hawse in 90 m: neither hold on, heave up nor walk back stops it.
  const b = bench({ depth: 90 });
  b.anchors.standBy('stbd'); b.run(ANCHOR_GUIDE.standByS + 1);
  b.anchors.letGo('stbd');
  const a = b.anchors.anchors.stbd;
  b.until(() => a.state === 'down', 120); b.run(5);
  assert.equal(a.gear, 'run');
  assert.equal(b.anchors.holdOn('stbd'), false);
  assert.equal(b.anchors.heaveUp('stbd'), false);
  assert.equal(b.anchors.walkBack('stbd'), false);
  b.run(300);
  assert.equal(a.state, 'lost');
  // Walked back a little way only, then let go: still a runaway, and not a walk back in the debrief.
  const w = bench({ depth: 90 });
  w.anchors.standBy('port'); w.run(ANCHOR_GUIDE.standByS + 1);
  w.anchors.walkBack('port'); w.run(2);
  w.anchors.payOutTo('port', 10); w.anchors.letGo('port');
  const p = w.anchors.anchors.port;
  assert.equal(p.letGo.walked, false);
  w.until(() => p.state === 'down', 120); w.run(5);
  assert.equal(p.gear, 'run');
  const row = anchorRows(w.anchors, {}).find((r) => r.id === 'anchor-walk-port');
  assert.equal(row.pass, false);
  assert.match(row.value, /^Let go \d+ m above the bottom in 90 m$/);
});

test('anchors: orders a stowed anchor cannot take are refused, and a stall clears out of heave', () => {
  const b = bench({ depth: 20 });
  assert.equal(b.anchors.payOutTo('port', 5), false);
  assert.equal(b.anchors.log.orders.length, 0, 'no order logged for a stowed anchor');
  letGoAstern(b, 6);
  b.until(() => b.anchors.broughtUp, 1800);
  const a = b.anchors.anchors.port;
  b.own.telegraph = -2; b.run(120);
  b.anchors.heaveUp('port');
  assert.ok(b.until(() => a.stalled, 1200), 'the windlass stalls against the engine astern');
  b.anchors.walkBack('port', 8); b.own.telegraph = 0;
  b.run(1);
  assert.equal(a.stalled, false);
});

test('anchors: re-referenced at every bring-up, and no anchor watch while the cable is worked', () => {
  // Brought up short, then laid out longer: the scope and the hold are the latest bring-up's.
  const b = bench({ depth: 20 });
  letGoAstern(b, 3);
  assert.ok(b.until(() => b.anchors.broughtUp, 1800));
  b.anchors.payOutTo('port', 7); b.run(1);
  assert.equal(b.anchors.broughtUp, false, 'paying out ends the bring-up');
  b.own.telegraph = -1; b.until(() => b.anchors.anchors.port.out >= 7 * SHACKLE - 0.5, 1800); b.own.telegraph = 0;
  assert.ok(b.until(() => b.anchors.broughtUp, 1800));
  assert.equal(b.anchors.log.bringUps, 2);
  assert.equal(Math.round(b.anchors.log.broughtUp.out / SHACKLE), 7);
  b.run(600);
  const rows = Object.fromEntries(anchorRows(b.anchors, {}).map((r) => [r.id, r]));
  assert.equal(rows['anchor-scope'].pass, true);
  assert.match(rows['anchor-scope'].value, /^7 shackles/);
  // Heaving in on mud: the anchor moves, but that is not dragging.
  const h = bench({ depth: 20, seabed: 'mud' });
  letGoAstern(h, 6);
  h.until(() => h.anchors.broughtUp, 1800);
  h.anchors.heaveUp('port');
  let seen = false;
  h.until(() => { seen ||= h.anchors.draggingNow || h.anchors.dragging; return h.anchors.anchors.port.state !== 'down'; }, 7200);
  assert.equal(seen, false);
});

test('anchors: at anchor until no anchor is on the bottom', () => {
  const b = bench({ depth: 18 });
  b.anchors.standBy('port'); b.anchors.standBy('stbd'); b.run(ANCHOR_GUIDE.standByS + 1);
  letGoAstern(b, 5, 'port', { walked: true });
  assert.ok(b.until(() => b.anchors.broughtUp, 2400));
  b.anchors.payOutTo('stbd', 2); b.anchors.letGo('stbd'); b.run(600);
  b.anchors.heaveUp('port');
  b.until(() => b.anchors.anchors.port.state !== 'down', 3600);
  b.run(60);
  assert.equal(b.anchors.anchors.stbd.state, 'down');
  assert.equal(b.own.status, 'anchored');
});

test('anchors: dragging is slow, the cable never pushes, and stopped she drops back before the anchor bites', () => {
  for (const ship of ['tug', 'container']) {
    const b = bench({ ship, sea: 'rough', windKn: 28, seabed: 'mud', depth: 25 });
    letGoAstern(b, 2);
    b.run(1200);
    const a = b.anchors.anchors.port, d0 = a.dragged;
    b.run(1800);
    const kn = (a.dragged - d0) / 1800 / KN;
    assert.ok(kn < 1.6, `${ship} drags at ${kn.toFixed(2)} kn`);
    assert.ok(a.H >= 0);
  }
  const s = bench({ sea: 'moderate', windKn: 20, windFrom: 0, depth: 25 });
  s.anchors.standBy('port'); s.run(ANCHOR_GUIDE.standByS + 1);
  s.run(120);
  assert.ok(s.own.n < -5, `set astern ${(-s.own.n).toFixed(1)} m by the wind before letting go`);
  // Blown astern, not making way: the push is her drift over the ground, the log stays at nought.
  assert.ok(Math.abs(s.own.speed) < 0.05 * KN, `STW ${(s.own.speed / KN).toFixed(2)} kn`);
});

test('anchors: the drill berth is clear of the lanes, on the chart, and in water her cable suits', () => {
  for (const ship of ['container', 'ferry', 'coaster', 'tug']) {
    const s = createSession(istanbul, { anchor: 'drill', ship, seed: 3 });
    assert.ok(s.anchorBerth, `${ship}: a berth in Istanbul`);
    const b = s.anchorBerth;
    if (!b) { assert.match(s.anchorDrillNote, /^No anchor berth for her here/); continue; }
    assert.ok(istanbul.covers(b.e, b.n), `${ship}: on the chart`);
    assert.ok(b.depth <= s.anchors.gear.cableM / ANCHOR_GUIDE.berthScope + 0.5, `${ship}: all her cable gives the berth scope`);
    // Room to swing: her draught and its margin everywhere she can lie, whatever the wind.
    const sp = s.own.spec, d = b.depth, cable = s.anchors.scopeGuide(d);
    const R = ANCHOR_GUIDE.berthM + Math.sqrt(cable * cable - d * d) + sp.L;
    for (let k = 0; k < 32; k++) {
      const a = (k * Math.PI) / 16;
      for (const r of [R / 2, R]) {
        const depth = istanbul.depthAt(b.e + Math.sin(a) * r, b.n + Math.cos(a) * r);
        assert.ok(depth >= sp.T * (1 + ANCHOR_GUIDE.swingUkc) - 0.5, `${ship}: ${depth.toFixed(1)} m at ${Math.round(r)} m`);
      }
    }
  }
  // colreg3d's winding strait (a geometry of its own): never in the channel, nor within the lane guide of its lanes.
  const own = { e: 275, n: -8400, heading: 0 };
  const isLand = (e, n) => Math.abs(e - STRAIT.centre(n)) > STRAIT.halfWidth(n) && Math.abs(n) < 6000;
  const inLanes = (e, n) => Math.abs(n) < 5600 || Math.abs(e - STRAIT.centre(n)) < STRAIT.laneHalf(n) + 1200;
  const b = pickBerth({}, own, () => -30, isLand, { inLanes });
  assert.ok(b && !inLanes(b.e, b.n));
  assert.equal(pickBerth({}, own, () => -30, isLand, { inLanes: () => true }), null);
});

test('anchors: one drill a run, and the anchoring drill does not end with someone in the water', () => {
  const s = createSession(istanbul, { anchor: 'drill', mob: 'drill', seed: 3 });
  assert.ok(s.anchorBerth);
  assert.equal(s.mob.drill, false);
});

test('anchors: at anchor, Rule 35(g) for the fog signal and no give-way part in encounters', () => {
  // The fog log: brought up in fog, the ANCH programme rings the bell (and the gong at 100 m or more).
  const record = { events: [], event(t, kind, text) { this.events.push({ t, kind, text }); } };
  const fog = createFogLog({ record });
  const own = createOwnShip(makeShipSpec('container', mulberry32(1), { L: 220 }), { e: 0, n: 0, heading: 0, telegraph: 0 });
  own.speed = 0; own.status = 'anchored';
  let time = 0;
  const to = (t) => { while (time < t - 1e-9) { time += 0.25; fog.step(0.25, { time, own, ships: [], restricted: true, visM: 500, riskCpa: 1000 }); } };
  fog.setProgramme('anchor', 0);
  to(600);
  let row = fogRows(fog).find((r) => r.id === 'fog');
  assert.equal(row.pass, true, row.value);
  assert.ok(fog.sounds.some((x) => x.own && x.pattern === signalFor('anchored', false, 220).pattern));
  assert.ok(fog.maxGap <= FOG_GUIDE.anchorProgrammeS + 0.5);
  // Two prolonged blasts are the stopped vessel's signal, not hers.
  const wrong = createFogLog({ record });
  time = 0;
  const to2 = (t) => { while (time < t - 1e-9) { time += 0.25; wrong.step(0.25, { time, own, ships: [], restricted: true, visM: 500, riskCpa: 1000 }); } };
  wrong.setProgramme('stopped', 0);
  to2(600);
  row = fogRows(wrong).find((r) => r.id === 'fog');
  assert.equal(row.pass, false);
  // Encounters: none opens while she lies at anchor.
  const s = createSession(istanbul, { anchor: 'drill', seed: 3, density: 'heavy' });
  // Lying stopped, as at anchor: under way she would meet the traffic in the lane.
  s.setTelegraph(0); s.own.speed = 0;
  s.own.status = 'anchored';
  const lock = Object.getOwnPropertyDescriptor(s.own, 'status');
  Object.defineProperty(s.own, 'status', { get: () => 'anchored', set: () => {}, configurable: true });
  run(s, 600);
  assert.equal(s.encounters.list.length, 0);
  Object.defineProperty(s.own, 'status', lock);
});

test('anchors: a change of sea in the run reaches the scope guide', () => {
  const s = createSession(istanbul, { anchor: 'drill', sea: 'calm', seed: 3 });
  const calm = s.anchors.scopeGuide(20);
  assert.ok(s.setWeather({ sea: 'rough' }));
  assert.equal(s.anchors.sea, 'rough');
  assert.ok(s.anchors.scopeGuide(20) > calm);
});

test('anchors: an old let-go does not run the cable away later, and each heave has its own clock', () => {
  const b = bench({ depth: 20 });
  letGoAstern(b, 4);
  b.until(() => b.anchors.broughtUp, 1800);
  const a = b.anchors.anchors.port;
  // Hold on in the heave: the next heave starts its own clock.
  b.anchors.heaveUp('port'); b.run(120);
  const first = a.heaveFrom.t;
  b.anchors.holdOn('port'); b.run(600);
  b.anchors.heaveUp('port');
  assert.ok(a.heaveFrom.t > first + 600);
  b.until(() => a.state !== 'down', 7200);
  b.until(() => a.state === 'stowed' || a.state === 'housing' || a.z <= -1, 3600);
  // As if that let-go had been from high above a deep bottom: walked back to the bottom now, it holds.
  a.letGo.fromZ = -200;
  b.anchors.walkBack('port');
  b.until(() => a.state === 'down', 1200); b.run(5);
  assert.notEqual(a.gear, 'run');
});

test('anchors: just brought up in fog, the bell is not overdue before the switch to ANCH can answer', () => {
  const record = { events: [], event(time, kind, text) { this.events.push({ time, kind, text }); } };
  const fog = createFogLog({ record });
  const own = createOwnShip(makeShipSpec('coaster', mulberry32(1), { L: 90 }), { e: 0, n: 0, heading: 0, telegraph: 0 });
  own.speed = 0;
  let time = 0;
  const to = (end) => { while (time < end - 1e-9) { time += 0.25; fog.step(0.25, { time, own, ships: [], restricted: true, visM: 500, riskCpa: 1000 }); } };
  fog.setProgramme('stopped', 0);
  to(1);
  fog.setProgramme('off', 1);
  to(62);
  own.status = 'anchored';
  to(65);
  fog.setProgramme('anchor', 65);
  to(600);
  const row = fogRows(fog).find((r) => r.id === 'fog');
  assert.equal(row.pass, true, row.value);
  assert.equal(fog.overdueS, 0);
});

test('anchors: aweigh where the bottom under the hawse is shallower, the windlass keeps heaving', () => {
  // Aweigh in 20 m, and the hawse over 15 m at that moment (she lay 20–40 m off the anchor).
  let dep = 20;
  const b = bench({ depthAt: () => -dep });
  letGoAstern(b, 4);
  assert.ok(b.until(() => b.anchors.broughtUp, 1800));
  const a = b.anchors.anchors.port;
  b.anchors.heaveUp('port');
  assert.ok(b.until(() => a.state === 'hanging', 7200), 'aweigh');
  dep = 15;
  const said = b.said.length;
  assert.ok(b.until(() => a.state === 'housing' || a.state === 'stowed', 1800), `${a.state} ${a.gear}`);
  assert.ok(!b.said.slice(said).some((x) => /on the bottom/.test(x)));
});

test('anchors: stopped with an anchor cleared away in a blow, she drifts under a knot', () => {
  const b = bench({ ship: 'tug', sea: 'rough', windKn: 28 });
  b.anchors.standBy('port'); b.run(600);
  const d = b.own.drift ?? [0, 0];
  const sog = Math.hypot(d[0] + Math.sin(b.own.heading * Math.PI / 180) * b.own.speed, d[1] + Math.cos(b.own.heading * Math.PI / 180) * b.own.speed) / KN;
  assert.ok(sog < 1.1, `${sog.toFixed(2)} kn`);
});

test('anchors: the briefing names the berth, and the other anchor where all her cable is short', () => {
  const s = createSession(istanbul, { anchor: 'drill', ship: 'tug', sea: 'rough', seed: 3 });
  const tasks = briefing(s).tasks.join(' ');
  assert.match(tasks, new RegExp(`Anchor in ${s.anchorBerth.name.replace(/[()]/g, '.')} \\(${s.anchorBerth.depth} m`));
  assert.match(tasks, /All her cable is short of the guide's scope here: have the other anchor ready/);
  const big = createSession(istanbul, { anchor: 'drill', ship: 'container', sea: 'calm', seed: 3 });
  assert.doesNotMatch(briefing(big).tasks.join(' '), /All her cable is short/);
});
