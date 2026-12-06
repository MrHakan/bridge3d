/* Regressions for the alerting, tracking and under-keel fixes after the M3–M5 review. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadingCondition, keelClearance } from '../js/keel.js';
import { makeShipSpec, OWN_SHIPS, mulberry32, KN } from '../js/colreg/sim-core.js';
import { createAlertManager, BAM_TIMING } from '../js/bam.js';
import { createTracker, radarPlots, TT_GUIDE } from '../js/arpa.js';
import { createAis, AIS_GUIDE } from '../js/ais.js';
import { NM } from '../js/targets.js';
import { buildRoute, checkRoute } from '../js/route.js';
import { targetData } from '../js/target-symbols.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b} ±${tol}`);
const specOf = (id) => makeShipSpec(OWN_SHIPS[id].type, mulberry32(1), { L: OWN_SHIPS[id].L });
function runner(id, e, n, heading, kn, L = 180) {
  return {
    id, e, n, heading, speed: kn * KN, status: 'underway', alive: true,
    spec: { type: 'container', name: `Test ${id}`, L, B: L / 6, D: L / 12, T: L / 18 }
  };
}
const moveAll = (list, dt) => { for (const s of list) { s.e += Math.sin(s.heading * Math.PI / 180) * s.speed * dt; s.n += Math.cos(s.heading * Math.PI / 180) * s.speed * dt; } };

test('under-keel clearance looks at both bilges: a bank under the high side is found', () => {
  const spec = specOf('container');
  const c = loadingCondition(spec, 'loaded');
  const ship = { e: 0, n: 0, heading: 0, speed: 0, rot: 0, spec: { ...spec, T: c.mean } };
  // Heading north, stopped and upright: 1 m under the port bilge, deep water elsewhere.
  const depthAt = (e) => (e < -c.B * 0.3 ? -(c.mean + 1) : -40);
  const k = keelClearance(ship, c, depthAt, { sea: 'calm' });
  assert.equal(k.at, 'port bilge');
  near(k.ukc, 1, 1e-6, 'UKC at the port bilge');
  near(k.depth, c.mean + 1, 1e-6, 'least depth under her');
  assert.ok(k.modelDepth > k.depth, 'squat works over the mean depth, reported apart');
});

test('fresh water: the same ship, the same displacement, more volume', () => {
  const spec = specOf('container');
  const salt = loadingCondition(spec, 'loaded');
  const fresh = loadingCondition(spec, 'loaded', 1.0);
  near(fresh.disp, salt.disp, 1e-6, 'displacement');
  near(fresh.vol, fresh.disp / 1.0, 1e-6, 'volume = Δ / ρ');
  assert.ok(fresh.mean > salt.mean, 'she sinks deeper in fresh water');
});

test('SILENCE quiets the alerts sounding now, not those raised later; an easing alert drops a level', () => {
  const bam = createAlertManager();
  const sounds = (t, id) => bam.update(bam.list(t).filter((a) => a.active).map(({ id: i, level, text }) => ({ id: i, level, text })), t).find((a) => a.id === id)?.audible;
  bam.update([{ id: 'ukc', level: 'alarm', text: 'UKC' }], 0);
  bam.silence(1);
  bam.update([{ id: 'ukc', level: 'alarm', text: 'UKC' }, { id: 'cpa-tt1', level: 'alarm', text: 'Dangerous target' }], 2);
  assert.equal(sounds(2, 'ukc'), false, 'the silenced alarm is quiet');
  assert.equal(sounds(2, 'cpa-tt1'), true, 'a new alarm sounds inside the silence');
  assert.equal(sounds(1 + BAM_TIMING.silenceS + 0.5, 'ukc'), true, 'the silenced alarm sounds again after the silence');
  // Squat: warning, then back in the caution band.
  bam.update([{ id: 'squat', level: 'warning', text: 'Fnh 0.72' }], 50);
  const eased = bam.update([{ id: 'squat', level: 'caution', text: 'Fnh 0.65' }], 60).find((a) => a.id === 'squat');
  assert.equal(eased.level, 'caution');
  assert.equal(eased.state, 'active', 'a caution needs no acknowledgement');
});

test('ACQ between scans: the plot keeps its scan time, so the first speed is sane', () => {
  const own = runner('own', 0, 0, 0, 0, 200);
  const tgt = runner(1, 2 * NM, 0, 0, 16);
  const tr = createTracker();
  const rng = mulberry32(4);
  let t = 0;
  const scan = () => { moveAll([tgt], TT_GUIDE.scanS); t += TT_GUIDE.scanS; tr.scan(t, radarPlots(own, [tgt], { rng }), own); };
  scan(); scan();
  // Clicked 90 % of the way to the next scan.
  const res = tr.acquire(tgt.e, tgt.n, t + TT_GUIDE.scanS * 0.9);
  assert.ok(res.track, res.error);
  for (let k = 0; k < 3; k++) scan();
  const L = tr.list(t, { e: 0, n: 0, cog: 0, sog: 0 })[0];
  assert.ok(Math.hypot(L.ve, L.vn) < 20 * KN, `speed ${Math.hypot(L.ve, L.vn) / KN} kn`);
});

test('a lost track stays where it was last seen, without CPA, until its loss is acknowledged', () => {
  const own = runner('own', 0, 0, 0, 0, 200);
  const tgt = runner(1, 2 * NM, 0, 270, 12);
  const tr = createTracker();
  const rng = mulberry32(9);
  let t = 0;
  for (; t < 200; t += TT_GUIDE.scanS) {
    moveAll([tgt], TT_GUIDE.scanS);
    const p = radarPlots(own, [tgt], { rng });
    tr.scan(t, p, own);
    if (!tr.tracks.length && p.length) tr.acquire(p[0].e, p[0].n, t);
  }
  const ownNow = { e: 0, n: 0, cog: 0, sog: 0 };
  const before = tr.list(t, ownNow)[0];
  assert.equal(before.steady, true, 'steady three minutes after acquisition');
  for (let k = 0; k < TT_GUIDE.lostScans; k++, t += TT_GUIDE.scanS) tr.scan(t, [], own);
  const lost = tr.list(t, ownNow)[0];
  assert.equal(lost.state, 'lost');
  near(lost.e, before.e, 30, 'no dead-reckoning past the last plot');
  assert.equal(lost.cpa, null);
  assert.equal(lost.dangerous, false);
  assert.deepEqual(targetData(lost).filter(([k]) => k === 'CPA'), [['CPA', 'LOST']]);
  // Long after: still there until acknowledged.
  for (let k = 0; k < 100; k++, t += TT_GUIDE.scanS) tr.scan(t, [], own);
  assert.equal(tr.list(t, ownNow).length, 1);
  assert.equal(tr.dismissLost(lost.number), true);
  assert.equal(tr.list(t, ownNow).length, 0);
});

test('a lost activated AIS target stays at its last report until acknowledged', () => {
  const own = runner('own', 0, 0, 0, 0, 200);
  const close = runner(2, -1 * NM, 1 * NM, 90, 8);
  const ais = createAis({ seed: 3, guide: { ...AIS_GUIDE, lossRate: 0, gnssSigmaM: 0 } });
  let t = 0;
  for (; t < 60; t += 0.25) { moveAll([close], 0.25); ais.step(t, own, [close]); }
  const ownNow = { e: 0, n: 0, cog: 0, sog: 0 };
  const seen = ais.list(t, ownNow)[0];
  assert.equal(seen.state, 'activated');
  close.alive = false;
  for (; t < 60 + AIS_GUIDE.lostMinS + 60; t += 0.25) ais.step(t, own, [close]);
  const lost = ais.list(t, ownNow)[0];
  assert.equal(lost.state, 'lost');
  const last = lost.e;
  for (; t < 400 + AIS_GUIDE.lostHoldS; t += 0.25) ais.step(t, own, [close]);
  const still = ais.list(t, ownNow)[0];
  assert.ok(still, 'kept past the hold while unacknowledged');
  assert.equal(still.e, last, 'not dead-reckoned');
  assert.equal(still.cpa, null);
  assert.equal(ais.dismissLost(still.mmsi), true);
  assert.equal(ais.list(t, ownNow).length, 0);
});

test('the route check covers the whole corridor', () => {
  // Deep water everywhere but a shoal strip 45–70 m to starboard of a northbound leg (110 m XTD):
  // between the track and the corridor's edge, where three lines along it never look.
  const area = { chart: { tss: { zones: [] } }, depthAt: (e) => (e > 45 && e < 70 ? 3 : 40) };
  const leg = buildRoute([{ e: 0, n: 0 }, { e: 0, n: 2000 }]);
  const found = checkRoute(leg, area, { safetyContour: 10 });
  assert.ok(found.some((f) => f.kind === 'safety'), JSON.stringify(found));
});
