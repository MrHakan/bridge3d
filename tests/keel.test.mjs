import test from 'node:test';
import assert from 'node:assert/strict';
import { hydrostatics, loadingCondition, squat, heel, heelSinkage, keelClearance, waveAllowance, squatCurve, depthFroude, depthClass, RHO_SW, KEEL_GUIDE } from '../js/keel.js';
import { makeShipSpec, mulberry32, KN } from '../js/colreg/sim-core.js';
import { OWN_SHIPS } from '../js/fleet.js';
import { createSession } from '../js/sim.js';
import { makeArea } from '../js/areas/areas.js';
import { readFileSync } from 'node:fs';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}

const specOf = (id) => makeShipSpec(OWN_SHIPS[id].type, mulberry32(1), { L: OWN_SHIPS[id].L });
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b} ±${tol}`);

test('PIANC depth classes use the actual h/T, even below the last manoeuvring trial', () => {
  assert.equal(depthClass(3.01), 'deep');
  assert.equal(depthClass(3), 'medium deep');
  assert.equal(depthClass(1.5), 'medium deep');
  assert.equal(depthClass(1.49), 'shallow');
  assert.equal(depthClass(1.2), 'shallow');
  assert.equal(depthClass(1.19), 'very shallow');
});

test('a box barge has the textbook hydrostatics', () => {
  // L 100, B 20, T 5, Cb = Cw = 1: KB = T/2, BM = B²/12T, TPC = A ρ / 100.
  const h = hydrostatics({ L: 100, B: 20, T: 5, cb: 1, cw: 1 });
  near(h.disp, 100 * 20 * 5 * 1.025, 1e-6, 'displacement');
  near(h.kb, 2.5, 1e-9, 'KB');
  near(h.bm, 20 * 20 / (12 * 5), 0.1, 'BM');        // the Cw fit gives 0.985 of B³/12 at Cw 1
  near(h.tpc, 20.5, 1e-9, 'TPC');
});

test('loading conditions: lighter ships trim by the stern, sit higher and are stiffer', () => {
  for (const id of Object.keys(OWN_SHIPS)) {
    const spec = specOf(id);
    const loaded = loadingCondition(spec, 'loaded');
    const ballast = loadingCondition(spec, 'ballast');
    near(loaded.mean, spec.T, 1e-9, `${id} loaded draught`);
    assert.ok(ballast.mean <= loaded.mean, `${id} ballast not deeper`);
    assert.ok(ballast.aft - ballast.fwd >= loaded.aft - loaded.fwd, `${id} ballast trim`);
    assert.ok(loaded.gmFluid > 0.3, `${id} positive GM (${loaded.gmFluid})`);
    assert.ok(ballast.gmFluid >= loaded.gmFluid, `${id} ballast stiffer`);
    near(loaded.fwd + loaded.aft, 2 * loaded.mean, 1e-9);
  }
});

test('brackish water sinks her by the dock water allowance', () => {
  const spec = specOf('container');
  const salt = loadingCondition(spec, 'loaded', RHO_SW);
  const brackish = loadingCondition(spec, 'loaded', 1.014);
  const fresh = loadingCondition(spec, 'loaded', 1);
  near(fresh.mean - salt.mean, salt.fwa, 1e-9, 'fresh water sinks her by the FWA');
  near(brackish.dwa, salt.fwa * 11 / 25, 1e-9, 'DWA = FWA (1.025 − ρ) / 0.025');
  near(brackish.disp, salt.disp, salt.disp * 0.002, 'same displacement');
  // FWA = Δ / (4 TPC) in mm: a 45 000 t container ship sinks about 0.2 m.
  assert.ok(salt.fwa > 0.15 && salt.fwa < 0.3, `FWA ${salt.fwa}`);
});

test('Barrass squat: the formula and its scaling', () => {
  // δmax = Cb S^0.81 V^2.08 / 20: Cb 0.8, S 0.1, 10 kn → 0.74 m.
  const c = { cb: 0.8, B: 10, L: 100, vol: 0 };
  // Choose a channel so that S = 0.98 B T / (W h) = 0.1 exactly.
  const T = 5, h = 7, W = (0.98 * 10 * 5) / (0.1 * 7);
  const s = squat(c, T, h, 10 * KN, W);
  near(s.blockage, 0.1, 1e-9, 'blockage');
  near(s.max, 0.8 * 0.1 ** 0.81 * 10 ** 2.08 / 20, 1e-9, 'max');
  near(s.max, 0.745, 0.001, 'value');
  near(s.bow, s.max, 1e-9, 'full form squats by the bow');
  // Doubling speed: × 2^2.08.
  const s2 = squat(c, T, h, 20 * KN, W);
  near(s2.max / s.max, 2 ** 2.08, 1e-9, 'speed exponent');
  // A fine hull squats by the stern.
  const fine = squat({ ...c, cb: 0.6 }, T, h, 10 * KN, W);
  near(fine.stern, fine.max, 1e-9, 'fine form squats by the stern');
  assert.ok(fine.bow < fine.stern);
  // No speed or no water under her: no squat.
  assert.equal(squat(c, T, h, 0).max, 0);
  assert.equal(squat(c, T, 4, 5 * KN).max, 0);
});

test('squat grows in shallower water and Barrass and ICORELS agree within a factor of two at moderate Fnh', () => {
  const c = loadingCondition(specOf('container'), 'loaded');
  let last = Infinity;
  for (const hT of [1.1, 1.3, 1.6, 2, 3]) {
    const s = squat(c, c.mean, hT * c.mean, 12 * KN);
    assert.ok(s.max < last, `h/T ${hT}`);
    last = s.max;
    if (s.fnh < 0.6) assert.ok(s.icorels / s.max > 0.5 && s.icorels / s.max < 2, `h/T ${hT}: ICORELS ${s.icorels} vs Barrass ${s.max}`);
  }
  near(depthFroude(Math.sqrt(9.81 * 25), 25), 1, 1e-12);
  const curve = squatCurve(c, 1.3 * c.mean, 12, 1);
  assert.equal(curve.length, 13);
  for (let i = 1; i < curve.length; i++) assert.ok(curve[i].stern >= curve[i - 1].stern);
});

test('heel: the turn heels her outward, a beam wind to leeward; the bilge sinks ½ B sin φ', () => {
  const c = loadingCondition(specOf('container'), 'loaded');
  const stbdTurn = heel(c, { speed: 15 * KN, rot: 0.5, heading: 0 });
  assert.ok(stbdTurn.turn < 0, 'a turn to starboard heels her to port');
  const portTurn = heel(c, { speed: 15 * KN, rot: -0.5, heading: 0 });
  near(portTurn.turn, -stbdTurn.turn, 1e-12);
  // tan φ = V r (KG − T/2) / (g GM)
  const expect = Math.atan((15 * KN * 0.5 * Math.PI / 180 * (c.kg - c.mean / 2)) / (9.81 * c.gmFluid)) * 180 / Math.PI;
  near(-stbdTurn.turn, expect, 1e-9);
  const stbdWind = heel(c, { speed: 0, rot: 0, heading: 0 }, 90, 30);
  assert.ok(stbdWind.wind < 0 && stbdWind.wind > -5, `wind on the starboard beam: ${stbdWind.wind}`);
  near(heel(c, { speed: 0, rot: 0, heading: 0 }, 0, 30).wind, 0, 1e-9, 'head wind');
  near(heelSinkage(30, 5), 15 * Math.sin(5 * Math.PI / 180), 1e-12);
});

test('keel clearance on the chart\'s coverage: the points sampled decide, and a known shoal still counts', () => {
  const spec = specOf('coaster');
  const c = loadingCondition(spec, 'ballast');
  const ship = { e: 0, n: 0, heading: 0, speed: 0, rot: 0, spec: { ...spec, T: c.mean } };
  const deep = () => -40;
  // The chart's edge at half a length ahead, just past the bow point: every point sampled is charted.
  const k = keelClearance(ship, c, deep, { sea: 'calm', covers: (e, n) => n <= 0.5 * spec.L });
  assert.equal(k.known, true);
  assert.ok(k.ukc > 25, `${k.ukc}`);
  // The bow off the chart: no clearance reading, but a shoal under the stern is still met.
  const shoalAft = (e, n) => (n < 0 ? -1 : -40);
  const g = keelClearance(ship, c, shoalAft, { sea: 'calm', covers: (e, n) => n < spec.L * 0.3 });
  assert.equal(g.known, false);
  assert.equal(g.at, 'stern');
  assert.ok(g.ukc <= 0, 'touched bottom where the chart is known');
  // An off-chart depth decides nothing: the squat, and so the stern's clearance, is the same.
  const fast = { ...ship, speed: 6 };
  const bowAt = (bowDepth) => (e, n) => (n > spec.L * 0.3 ? -bowDepth : -3.5);
  const a2 = keelClearance(fast, c, bowAt(2), { sea: 'calm', covers: (e, n) => n < spec.L * 0.3 });
  const a40 = keelClearance(fast, c, bowAt(40), { sea: 'calm', covers: (e, n) => n < spec.L * 0.3 });
  assert.equal(a2.ukc, a40.ukc);
  assert.equal(a2.squat, a40.squat);
  // Nothing charted: nothing known.
  const none = keelClearance(ship, c, deep, { sea: 'calm', covers: () => false });
  assert.equal(none.ukc, null);
  assert.equal(none.net, null);
});

test('keel clearance: bow, stern and bilge against a sloping seabed', () => {
  const spec = specOf('coaster');
  const c = loadingCondition(spec, 'ballast');
  const ship = { e: 0, n: 0, heading: 0, speed: 0, rot: 0, spec: { ...spec, T: c.mean } };
  // Seabed shoaling to the north: 12 m under the stern, shallower forward.
  const depthAt = (e, n) => -(10 - n * 0.04);
  const k = keelClearance(ship, c, depthAt, { sea: 'calm' });
  const bow = k.points.find((p) => p.at === 'bow');
  near(bow.clearance, bow.depth - c.fwd, 1e-9, 'no squat when stopped');
  assert.equal(k.at, 'bow');
  near(k.net, k.ukc - waveAllowance('calm', spec.L), 1e-9);
  const moving = keelClearance({ ...ship, speed: 10 * KN }, c, depthAt, { sea: 'calm' });
  assert.ok(moving.ukc < k.ukc, 'squat eats the clearance');
  assert.ok(moving.squat > 0);
  assert.ok(KEEL_GUIDE.ukcM === 2);
});

test('a session carries the loading condition; at speed over a shoal she touches bottom on her squat', () => {
  const area = load('istanbul');
  const ballast = createSession(area, { ship: 'container', loading: 'ballast', seed: 4, density: 'light' });
  const loaded = createSession(area, { ship: 'container', loading: 'loaded', seed: 4, density: 'light' });
  assert.ok(ballast.own.spec.T < loaded.own.spec.T - 3);
  assert.equal(loaded.own.spec.T, Math.round(loaded.keel.mean * 100) / 100);
  const sen = ballast.sensors();
  assert.ok(sen.draftAft > sen.draftFwd, 'ballast trims by the stern');
  // Level the seabed under her start to 0.8 m below her deepest draught (only this test's copy of the area).
  const s = createSession(area, { ship: 'coaster', loading: 'loaded', seed: 2, density: 'light' });
  const depth = s.keel.aft + 0.8;
  s.scenario.seabedAt = () => -depth;
  const spot = { e: s.own.e, n: s.own.n };
  Object.assign(s.own, { ...spot, speed: 1 * KN, rot: 0, rudder: 0, helm: 0 });
  s.step();
  assert.equal(s.result, null, 'slow: she floats');
  assert.ok(s.ukc.ukc > 0.2 && s.ukc.squat < 0.1, `slow: ${s.ukc.ukc} m, squat ${s.ukc.squat} m`);
  Object.assign(s.own, { ...spot, speed: 14 * KN });
  s.step();
  assert.equal(s.result?.kind, 'grounding', `fast: squat ${s.ukc?.squat}`);
  assert.match(s.result.text, /squat/);
});
