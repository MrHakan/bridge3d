import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createFleetRules, fleetRows, gearLine, FLEET_RULES_GUIDE } from '../js/fleet-rules.js';
import { makeArea } from '../js/areas/areas.js';
import { createSession, STEP } from '../js/sim.js';
import { assess, briefing, createCoach } from '../js/exercise.js';
import { KN, NM } from '../js/colreg/sim-core.js';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}

let nextId = 1;
const vessel = (o) => ({ id: nextId++, fleet: true, alive: true, heading: 0, speed: 0, spec: { L: 30, name: `ZHEPUYU ${10000 + nextId}` }, ...o });
const own = (e, n, heading, kn = 10) => ({ e, n, heading, speed: kn * KN, spec: { L: 200, B: 32, name: 'Own' } });
const rec = () => { const events = []; return { events, event: (t, kind, text, extra) => events.push({ t, kind, text, ...extra }) }; };

/** Sails her from (e0, n0) on `heading` for `metres`, a step at a time, past the ships. */
function sail(w, o, ships, metres, { dt = 1, restricted = false, t0 = 0 } = {}) {
  const v = o.speed || KN;
  let t = t0;
  for (let run = 0; run < metres; run += v * dt) {
    w.step(dt, o, ships, t, { restricted });
    o.e += Math.sin(o.heading * Math.PI / 180) * v * dt;
    o.n += Math.cos(o.heading * Math.PI / 180) * v * dt;
    t += dt;
  }
  return t;
}
const row = (w, id, o) => fleetRows(w, o).find((r) => r.id === id);

test('fleet rules: between the two of a pair fails, once per pass, with the pair named', () => {
  const a = vessel({ e: -100, n: 0, gear: { kind: 'trawl', length: 450 } }), b = vessel({ e: 100, n: 0, gear: { kind: 'trawl', length: 450 } });
  a.pair = b.id; b.pair = a.id;
  const r = rec(), w = createFleetRules({ record: r });
  // East across their wake, 200 m astern of them: over the net between them.
  sail(w, own(-1500, -200, 90), [a, b], 3000);
  assert.equal(w.between.length, 1);
  assert.deepEqual(w.between[0].names, [a.spec.name, b.spec.name]);
  const p = row(w, 'fleet-pair');
  assert.equal(p.pass, false);
  assert.match(p.value, new RegExp(`^Between ${a.spec.name} and ${b.spec.name}$`));
  assert.equal(r.events.filter((e) => /between the pair trawlers/.test(e.text)).length, 1);
  // For the guide's mile off the stern: 185 m from between their sterns.
  assert.ok(Math.abs(w.trawl.d - 185) < 2, `${w.trawl.d}`);
});

test('fleet rules: round a pair ahead of them passes; a pair a mile off is not judged', () => {
  const a = vessel({ e: -100, n: 0, gear: { kind: 'trawl', length: 450 } }), b = vessel({ e: 100, n: 0, gear: { kind: 'trawl', length: 450 } });
  a.pair = b.id; b.pair = a.id;
  let w = createFleetRules();
  sail(w, own(-2000, 1000, 90), [a, b], 4000);
  assert.equal(w.between.length, 0);
  assert.equal(row(w, 'fleet-pair').pass, true);
  assert.match(row(w, 'fleet-pair').value, /^Rounded 1 pair within 1 NM$/);
  w = createFleetRules();
  sail(w, own(-3000, 3000, 90), [a, b], 6000);
  assert.equal(row(w, 'fleet-pair').pass, null);
  assert.match(row(w, 'fleet-pair', { over: true }).value, /^No pair within 1 NM$/);
});

test('fleet rules: over a drift net or a trawl fails; past the dan buoy at the net\'s end does not', () => {
  // Nets streamed east from the netter for a kilometre.
  const netter = vessel({ e: 0, n: 0, gear: { kind: 'nets', length: 1000, bearing: 90 } });
  const line = [0, 0, 0, 0];
  assert.equal(gearLine(netter, line), true);
  assert.deepEqual(line.map(Math.round), [0, 0, 1000, 0]);
  let r = rec(), w = createFleetRules({ record: r });
  sail(w, own(500, -800, 0), [netter], 1600);
  assert.equal(w.over.length, 1);
  assert.equal(row(w, 'fleet-gear').pass, false);
  assert.match(row(w, 'fleet-gear').value, new RegExp(`^Over the drift nets of ${netter.spec.name}$`));
  assert.ok(r.events.some((e) => /fouled propeller/.test(e.text)));
  // 300 m past the net's end: clear of it, inside the guide's 0.5 NM.
  w = createFleetRules();
  sail(w, own(1300, -800, 0), [netter], 1600);
  assert.equal(w.over.length, 0);
  assert.equal(row(w, 'fleet-gear').pass, true);
  assert.match(row(w, 'fleet-guide').value, /drift nets at 0\.16 NM \(guide 0\.5\)/);
  // A trawler heading north with 300 m of trawl astern; she crosses it 200 m astern of the trawler.
  const trawler = vessel({ e: 0, n: 0, heading: 0, speed: 2 * KN, gear: { kind: 'trawl', length: 300 } });
  w = createFleetRules();
  sail(w, own(-800, -200, 90), [trawler], 1600);
  assert.equal(w.over.length, 1);
  assert.equal(w.over[0].kind, 'trawl');
  assert.match(row(w, 'fleet-gear').value, /^Over the trawl of /);
});

test('fleet rules: a fishing vessel under 0.1 NM fails; the MSA guide is information only', () => {
  const t = vessel({ e: 0, n: 0 });
  let w = createFleetRules();
  sail(w, own(-1000, 150, 90), [t], 2000);
  assert.equal(row(w, 'fleet-cpa').pass, false);
  // Hull to hull: 150 m between them, less half her beam and half the trawler's length.
  assert.match(row(w, 'fleet-cpa').value, /^Closest 0\.06 NM clear — /);
  w = createFleetRules();
  sail(w, own(-1000, 500, 90), [t], 2000);
  assert.equal(row(w, 'fleet-cpa').pass, true);
  const g = row(w, 'fleet-guide');
  assert.equal(g.pass, null);
  assert.match(g.value, /^Inside the guide: a fishing vessel at 0\.25 NM \(guide 0\.5\)$/);
  w = createFleetRules();
  sail(w, own(-1000, 1200, 90), [t], 2000);
  assert.equal(row(w, 'fleet-guide').value, 'Every figure kept');
});

test('fleet rules: speed over 12 kn among more than 40 craft in a 10 NM square, and over 8 kn in fog', () => {
  const ships = Array.from({ length: 45 }, (_, k) => vessel({ e: 3000 * Math.sin(k), n: 3000 * Math.cos(k) - 1500 }));
  // Seven minutes at 14 kn: past the five she has to come down to 12.
  let w = createFleetRules();
  sail(w, own(0, 0, 180, 14), ships, 14 * KN * 420);
  assert.equal(w.density, 45);
  assert.match(row(w, 'fleet-guide').value, /14\.0 kn among 45 craft in 10 NM square, \d+ s over 12 kn/);
  // Four minutes at 14 kn: still slowing down, no finding.
  w = createFleetRules();
  sail(w, own(0, 0, 180, 14), ships, 14 * KN * 240);
  assert.doesNotMatch(row(w, 'fleet-guide').value, / kn among /);
  w = createFleetRules();
  sail(w, own(0, 0, 180, 11), ships, 11 * KN * 420);
  assert.doesNotMatch(row(w, 'fleet-guide').value, / kn among /);
  // Fewer than 40: 14 kn is no finding.
  w = createFleetRules();
  sail(w, own(0, 0, 180, 14), ships.slice(0, 30), 14 * KN * 420);
  assert.doesNotMatch(row(w, 'fleet-guide').value, / kn among /);
  // In restricted visibility, 10 kn among the fleet is; with no fishing craft within the square, not.
  w = createFleetRules();
  sail(w, own(0, 0, 180, 10), ships.slice(0, 5), 10 * KN * 420, { restricted: true });
  assert.match(row(w, 'fleet-guide').value, /10\.0 kn in restricted visibility, \d+ s over 8 kn/);
  const far = vessel({ e: 30 * NM, n: 0 });
  w = createFleetRules();
  sail(w, own(0, 0, 180, 10), [far, ...ships.slice(0, 2).map((s) => ({ ...s, e: s.e + 20 * NM }))], 10 * KN * 420, { restricted: true });
  assert.doesNotMatch(row(w, 'fleet-guide').value, /restricted visibility/);
});

test('fleet rules: a pair her heading runs into within a mile is named for the coach', () => {
  const a = vessel({ e: -100, n: 2400, gear: { kind: 'trawl', length: 450 } }), b = vessel({ e: 100, n: 2400, gear: { kind: 'trawl', length: 450 } });
  a.pair = b.id; b.pair = a.id;
  const w = createFleetRules(), o = own(0, 0, 0);
  w.step(1, o, [a, b], 0);
  assert.equal(w.ahead, null, 'more than a mile off');
  o.n = 700;
  w.step(1, o, [a, b], 1);
  assert.deepEqual(w.ahead?.names, [a.spec.name, b.spec.name].sort());
  o.heading = 90;
  w.step(1, o, [a, b], 2);
  assert.equal(w.ahead, null, 'not on her heading');
  const coach = createCoach();
  const hint = coach.update({ time: 300, sensors: { telegraph: 2 }, alerts: [], options: {}, vis: { restricted: false }, ttCount: 1, fleetAhead: { names: ['ZHEPUYU 1', 'ZHEPUYU 2'] } });
  assert.equal(hint.id, 'fleet-pair');
  assert.match(hint.text, /^Within a mile ahead: the pair trawlers ZHEPUYU 1 and ZHEPUYU 2, one net between them\. Never pass between them/);
});

test('fleet rules: in the Zhoushan grounds only; briefed, judged, and between a real pair it fails', () => {
  const zhoushan = load('zhoushan');
  const s = createSession(zhoushan, { seed: 3, density: 'heavy' });
  assert.ok(s.fleetRules, 'the watch is on');
  assert.ok(briefing(s).criteria.some((c) => /^Through the fishing fleet: never between the two vessels of a pair trawler/.test(c)));
  for (let t = 0; t < 30; t += STEP) s.step(STEP);
  const ids = assess(s).map((r) => r.id);
  assert.deepEqual(ids.filter((id) => id.startsWith('fleet-')), ['fleet-pair', 'fleet-gear', 'fleet-cpa', 'fleet-guide']);
  assert.ok(ids.indexOf('fleet-pair') < ids.indexOf('done'));
  // Put her between a pair, stopped, the rest of the fleet away: the next steps find her there.
  const a = s.traffic.ships.find((x) => x.fleet && x.pair != null && x.alive !== false);
  const b = s.traffic.ships.find((x) => x.id === a.pair);
  for (const x of s.traffic.ships) if (x !== a && x !== b) x.e += 50 * NM;
  s.own.e = (a.e + b.e) / 2 - Math.sin(a.heading * Math.PI / 180) * 200;
  s.own.n = (a.n + b.n) / 2 - Math.cos(a.heading * Math.PI / 180) * 200;
  s.own.speed = 0; s.setTelegraph(0);
  for (let t = 0; t < 3; t += STEP) s.step(STEP);
  const p = assess(s).find((r) => r.id === 'fleet-pair');
  assert.equal(p.pass, false, p.value);
  assert.ok(s.record.events.some((e) => /^Passed between the pair trawlers /.test(e.text)));
  // Other areas: no watch and no rows; familiarisation: none either.
  const istanbul = load('istanbul');
  const i = createSession(istanbul, { seed: 3 });
  assert.equal(i.fleetRules, null);
  assert.equal(assess(i).some((r) => r.id.startsWith('fleet-')), false);
  assert.equal(briefing(i).criteria.some((c) => /fishing fleet/.test(c)), false);
  assert.equal(createSession(zhoushan, { seed: 3, familiarise: true }).fleetRules, null);
});

test('fleet rules: the guide\'s figures', () => {
  assert.deepEqual({ ...FLEET_RULES_GUIDE }, { failNm: 0.1, cpaNm: 0.5, sternNm: 1, netsNm: 0.5, stowM: 300, denseKn: 12, densePer100: 40, fogKn: 8, rangeM: 4000, slowS: 300, metNm: 1 });
});

test('fleet rules: over a string of stow nets fails; through the gap, 300 m off it, kept; nearer, inside the guide', () => {
  // A stow-net boat at anchor with her string of nets running 700 m north-east of her.
  const boat = () => vessel({ e: 0, n: 0, heading: 225, status: 'fishing', gear: { kind: 'stow', length: 700, bearing: 45, nets: 9 } });
  const r = rec();
  let w = createFleetRules({ record: r });
  // East across the string's middle: over it, once.
  sail(w, own(-1500, 250, 90), [boat()], 3000);
  assert.equal(w.over.length, 1);
  assert.equal(w.over[0].kind, 'stow');
  assert.equal(row(w, 'fleet-gear').pass, false);
  assert.match(row(w, 'fleet-gear').value, /^Over the stow nets of ZHEPUYU /);
  assert.ok(r.events.some((e) => /^Over the stow nets of .*: a fouled propeller/.test(e.text)));
  // Through the 1,000 m gap beyond its far end, her hull 450 m off it: kept, no finding.
  w = createFleetRules();
  const far = 700 / Math.SQRT2;
  sail(w, own(far + 500, -1500, 0), [boat()], 4000);
  assert.equal(w.over.length, 0);
  assert.equal(row(w, 'fleet-gear').pass, true);
  assert.ok(w.stow.d > 300 && w.stow.d < 500, `${w.stow.d.toFixed(0)} m`);
  assert.doesNotMatch(row(w, 'fleet-guide').value, /stow nets/);
  // 150 m off its end: inside the guide, for information.
  w = createFleetRules();
  sail(w, own(far + 16 + 150, -1500, 0), [boat()], 4000);
  assert.equal(w.over.length, 0);
  assert.match(row(w, 'fleet-guide').value, /stow nets at 1[45]\d m \(guide 300 m\)/);
});

test('fleet rules: a trawler turning swings her trawl, not a finding against her; ahead of a trawler is not off her stern', () => {
  // Stopped 200 m abeam of a trawler heading north; the trawler turns through west to south, her
  // trawl sweeping across where the ship lies.
  const trawler = vessel({ e: 0, n: 0, heading: 0, speed: 2 * KN, gear: { kind: 'trawl', length: 350 } });
  const o = own(-200, -150, 90, 0);
  let w = createFleetRules();
  for (let k = 0; k <= 180; k += 2) { trawler.heading = (360 - k) % 360; w.step(1, o, [trawler], k); }
  assert.equal(w.over.length, 0);
  // 0.6 NM ahead of a trawler, across her bow: clear of her stern's mile.
  w = createFleetRules();
  sail(w, own(-2000, 0.6 * NM, 90), [vessel({ e: 0, n: 0, heading: 0, gear: { kind: 'trawl', length: 300 } })], 4000);
  assert.equal(w.trawl.d, Infinity);
  assert.doesNotMatch(row(w, 'fleet-guide').value, /a trawl at/);
  // Across her wake 0.6 NM astern: inside it.
  w = createFleetRules();
  sail(w, own(-2000, -0.6 * NM, 90), [vessel({ e: 0, n: 0, heading: 0, gear: { kind: 'trawl', length: 300 } })], 4000);
  assert.match(row(w, 'fleet-guide').value, /a trawl at 0\.59 NM \(guide 1\)/);
});

test('fleet rules: her hull along a drift net is over it; one of a pair whose mate has gone tows her own trawl', () => {
  // Along the net 10 m off its line: her hull lies on it.
  const netter = vessel({ e: 0, n: 0, gear: { kind: 'nets', length: 1000, bearing: 90 } });
  let w = createFleetRules();
  sail(w, own(-400, 10, 90), [netter], 900);
  assert.equal(w.over.length, 1);
  // 60 m off it: clear.
  w = createFleetRules();
  sail(w, own(-400, 60, 90), [netter], 900);
  assert.equal(w.over.length, 0);
  // A pair trawler alone (her mate retired): over her trawl fails like any trawl.
  const a = vessel({ e: 0, n: 0, heading: 0, gear: { kind: 'trawl', length: 450 }, pair: 99999 });
  w = createFleetRules();
  sail(w, own(-800, -200, 90), [a], 1600);
  assert.equal(w.over.length, 1);
  assert.equal(w.between.length, 0);
});
