import { test } from 'node:test';
import assert from 'node:assert/strict';
import { approach, isDangerous, velocity, courseSpeed, KN, NM, TARGET_GUIDE } from '../js/targets.js';
import { reportInterval, aisText, createAis, transponderClass, looksLikeNetBuoy, AIS_GUIDE } from '../js/ais.js';
import { createTracker, radarPlots, inSight, fuseTargets, TT_GUIDE } from '../js/arpa.js';
import { loadArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { imazuLayout, IMAZU_CASE_NUMBERS } from '../js/colreg/imazu.js';
import { targetData } from '../js/target-symbols.js';
import { mulberry32 } from '../js/colreg/sim-core.js';

const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b} ±${tol}`);
const ship = (e, n, cog, kn, extra = {}) => ({ e, n, ve: velocity(cog, kn * KN)[0], vn: velocity(cog, kn * KN)[1], ...extra });
const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

test('CPA, TCPA and bow crossing of straight-line motion', () => {
  const own = ship(0, 0, 0, 12);
  // Head-on, 6 NM ahead at 12 kn: meet in 15 min, CPA 0, crossing ahead 3 NM... no — it never crosses, it is on the line.
  const headOn = approach(own, ship(0, 6 * NM, 180, 12));
  near(headOn.tcpa, 15 * 60, 0.5, 'head-on TCPA');
  near(headOn.cpa, 0, 0.01, 'head-on CPA');
  near(headOn.bearing, 0, 1e-9);
  // Crossing from starboard at right angles, timed to pass 1 NM ahead of own ship.
  const t = 20 * 60, target = ship(4 * NM, 12 * KN * t + NM, 270, 4 * NM / t / KN);
  const x = approach(own, target);
  near(x.bct, t, 0.5, 'BCT');
  near(x.bcr, NM, 0.5, 'BCR');
  assert.ok(x.cpa > 0 && x.cpa < NM, 'CPA is closer than the crossing ahead');
  // Opening astern: TCPA negative, no bow crossing.
  const astern = approach(own, ship(0, -2 * NM, 180, 10));
  assert.ok(astern.tcpa < 0);
  assert.equal(astern.bcr, null);
  // Same course and speed: no relative motion, TCPA 0 and CPA the present range.
  const pace = approach(own, ship(NM, 0, 0, 12));
  near(pace.tcpa, 0, 1e-9); near(pace.cpa, NM, 1e-6);
  // The guide: dangerous inside 0.5 NM within 12 min, and only ahead in time.
  assert.equal(isDangerous({ cpa: 0.4 * NM, tcpa: 11 * 60 }), true);
  assert.equal(isDangerous({ cpa: 0.4 * NM, tcpa: 13 * 60 }), false);
  assert.equal(isDangerous({ cpa: 0.6 * NM, tcpa: 5 * 60 }), false);
  assert.equal(isDangerous({ cpa: 0.1 * NM, tcpa: -60 }), false);
  assert.deepEqual(TARGET_GUIDE, { cpaNm: 0.5, tcpaMin: 12, ukcM: 2 });
  const [c, v] = courseSpeed(...velocity(225, 7));
  near(c, 225, 1e-9); near(v, 7, 1e-9);
});

test('AIS reporting intervals follow ITU-R M.1371 for class A and class B', () => {
  assert.equal(reportInterval('A', { sogKn: 0, status: 'anchored' }), 180);
  assert.equal(reportInterval('A', { sogKn: 5, status: 'anchored' }), 10);
  assert.equal(reportInterval('A', { sogKn: 10 }), 10);
  near(reportInterval('A', { sogKn: 10, turning: true }), 10 / 3, 1e-9);
  assert.equal(reportInterval('A', { sogKn: 18 }), 6);
  assert.equal(reportInterval('A', { sogKn: 18, turning: true }), 2);
  assert.equal(reportInterval('A', { sogKn: 25 }), 2);
  assert.equal(reportInterval('B', { sogKn: 1 }), 180);
  assert.equal(reportInterval('B', { sogKn: 6 }), 30);
  assert.equal(aisText('Kuzey Yıldızı Çağ-2'), 'KUZEY YILDIZI CAG-2');
  assert.equal(aisText('A very long vessel name indeed'), 'A VERY LONG VESSEL N');
  const rng = mulberry32(5);
  assert.equal(transponderClass('container', 300, rng), 'A');
  assert.equal(transponderClass('barge', 60, rng), null);
  assert.equal(transponderClass('container', 300, rng, 'none'), null);
});

/** A straight-running ship for the AIS and tracker tests. */
function runner(id, e, n, heading, kn, L = 180) {
  return {
    id, e, n, heading, speed: kn * KN, status: 'underway', alive: true,
    spec: { type: L < 25 ? 'motorboat' : 'container', name: `Test ${id}`, L, B: L / 6, D: L / 12, T: L / 18 }
  };
}
const moveAll = (list, dt) => { for (const s of list) { s.e += Math.sin(s.heading * Math.PI / 180) * s.speed * dt; s.n += Math.cos(s.heading * Math.PI / 180) * s.speed * dt; } };

test('the AIS receiver keeps the latest report, dead-reckons it and loses silent targets', () => {
  const own = runner('own', 0, 0, 0, 12, 200);
  const far = runner(1, 3.5 * NM, 2 * NM, 270, 14);
  const close = runner(2, -1 * NM, 1 * NM, 90, 8);
  const out = runner(3, 60 * NM, 0, 0, 10);
  const ais = createAis({ seed: 3, guide: { ...AIS_GUIDE, lossRate: 0, gnssSigmaM: 0 } });
  const ships = [far, close, out];
  let t = 0;
  for (; t < 60; t += 0.25) { moveAll([own, ...ships], 0.25); ais.step(t, own, ships); }
  const ownNow = { e: own.e, n: own.n, cog: 0, sog: 12 * KN };
  const list = ais.list(t, ownNow);
  assert.equal(list.length, 2, 'beyond VHF range nothing is received');
  const f = list.find((x) => x.static.name === 'TEST 1');
  // Class A at 14 kn reports every 10 s: never older than that, and dead-reckoned to the present.
  assert.ok(f.age <= 10.6, `age ${f.age}`);
  // AIS gives the GNSS antenna's position: 0.8 L from the bow on a container ship, 54 m aft of
  // the hull's centre here (heading west, so east of it).
  near(f.e - far.e, 0.3 * 180, 3, 'dead-reckoned antenna east'); near(f.n - far.n, 0, 3, 'north');
  near(f.sog, 14, 0.06); near(f.cog, 270, 0.06);
  assert.equal(f.state, 'sleeping', 'beyond 3 NM a target sleeps');
  assert.equal(list.find((x) => x.static.name === 'TEST 2').state, 'activated', 'inside 3 NM it is activated');
  // The antenna sits aft of the centre: dims add up to the hull.
  assert.equal(f.static.dims.a + f.static.dims.b, 180);
  // Switched off: lost after the guide's missed reports, then dropped after the hold.
  far.alive = false;
  for (; t < 60 + 51; t += 0.25) { moveAll([own, ...ships], 0.25); ais.step(t, own, ships); }
  assert.equal(ais.list(t, ownNow).find((x) => x.mmsi === f.mmsi).state, 'lost');
  for (; t < 60 + 51 + AIS_GUIDE.lostHoldS + 1; t += 0.25) ais.step(t, own, ships);
  assert.equal(ais.list(t, ownNow).find((x) => x.mmsi === f.mmsi), undefined);
  // Fit 'none': radar only.
  const none = createAis({ seed: 3, fit: 'none' });
  for (let k = 0; k < 100; k++) none.step(k, own, ships);
  assert.equal(none.list(100, ownNow).length, 0);
});

test('the radar sees targets above its horizon and not behind land', () => {
  const own = { e: 0, n: 0 };
  assert.equal(inSight(own, 25, 10 * NM, 0, 20, null), true);
  assert.equal(inSight(own, 25, 30 * NM, 0, 10, null), false, 'beyond the radar horizon');
  const hill = (e) => (e > 2000 && e < 2400 ? 80 : -30);
  assert.equal(inSight(own, 25, 5000, 0, 20, (e) => hill(e)), false, 'in the shadow of an 80 m hill');
  assert.equal(inSight(own, 25, 0, 5000, 20, (e) => hill(e)), true);
});

/** One tracked encounter: returns the track list at the given times and the truth. */
function trackRun(seed, { turnAt = null, newHeading = null, until = 240 } = {}) {
  const rng = mulberry32(seed);
  const own = runner('own', 0, 0, 0, 12, 200);
  const tgt = runner(1, 6 * NM, 2 * NM, 250, 15);
  const tr = createTracker();
  const snaps = [];
  let acquired = false, acqT = null;
  for (let t = TT_GUIDE.scanS; t <= until; t += TT_GUIDE.scanS) {
    if (turnAt !== null && t >= turnAt) tgt.heading = newHeading;
    moveAll([own, tgt], TT_GUIDE.scanS);
    const plots = radarPlots(own, [tgt], { rng });
    tr.scan(t, plots, own);
    if (!acquired && plots.length) { assert.ok(tr.acquire(tgt.e, tgt.n, t).track); acquired = true; acqT = t; }
    const L = tr.list(t, { e: own.e, n: own.n, cog: 0, sog: own.speed })[0];
    const truth = approach(ship(own.e, own.n, 0, 12), ship(tgt.e, tgt.n, tgt.heading, 15));
    // `since`: time since acquisition, which the tracker's trend and steady times count from.
    if (L) snaps.push({ t, since: t - acqT, L, truth, heading: tgt.heading });
  }
  return snaps;
}

test('a tracked target shows a trend after a minute and a steady vector by three', () => {
  // Times from acquisition.
  const at = (snaps, t) => snaps.reduce((b, s) => (Math.abs(s.since - t) < Math.abs(b.since - t) ? s : b));
  const runs = Array.from({ length: 61 }, (_, i) => trackRun(i + 1, { until: 260 }));
  for (const r of runs) {
    assert.equal(at(r, 40).L.state, 'acquiring', 'no vector before the trend time');
    assert.equal(at(r, 70).L.state, 'tracking');
    assert.equal(at(r, 170).L.steady, false, 'not steady before three minutes');
    assert.equal(at(r, 185).L.steady, true, 'steady from three minutes');
  }
  // Relative and true motion against the truth: own ship 000° at 12 kn, the target 250° at 15 kn.
  const tv = [Math.sin(250 * Math.PI / 180) * 15 * KN, Math.cos(250 * Math.PI / 180) * 15 * KN], ov = [0, 12 * KN];
  const rc = Math.atan2(tv[0] - ov[0], tv[1] - ov[1]) * 180 / Math.PI, rs = Math.hypot(tv[0] - ov[0], tv[1] - ov[1]) / KN;
  const ang = (a) => Math.abs(((a + 540) % 360) - 180);
  const err = (t) => runs.map((r) => {
    const s = at(r, t);
    const re = s.L.ve - ov[0], rn = s.L.vn - ov[1];
    return {
      relCourse: ang(Math.atan2(re, rn) * 180 / Math.PI - rc), relSpeed: Math.abs(Math.hypot(re, rn) / KN - rs),
      cog: ang(s.L.cog - s.heading), sog: Math.abs(s.L.sog - 15),
      cpa: Math.abs(s.L.cpa - s.truth.cpa) / NM, tcpa: Math.abs(s.L.tcpa - s.truth.tcpa) / 60
    };
  });
  const e3 = err(180);
  // At three minutes, at 95 % (nearest rank over 61 runs), the figures MSC.192(79) gives for
  // tracked targets (§5.25.4.7.1, Table 3, used here as the exercise's guide): relative course 3°, relative
  // speed 0.8 kn, CPA 0.3 NM, TCPA 0.5 min, true course 5°, true speed 0.5 kn.
  const p95 = (xs) => { const v = [...xs].sort((a, b) => a - b); return v[Math.ceil(0.95 * v.length) - 1]; };
  for (const [k, lim] of [['relCourse', 3], ['relSpeed', 0.8], ['cpa', 0.3], ['tcpa', 0.5], ['cog', 5], ['sog', 0.5]]) {
    const v = p95(e3.map((e) => e[k]));
    assert.ok(v < lim, `${k} at 95 %: ${v.toFixed(3)} (guide ${lim})`);
  }
});

test('acquired between scans, a turning target is not called steady before the vector is compared', () => {
  // Acquired one second after a scan: the past-position ticks fall one second short of the
  // steady time's checks. The target turns steadily at 30°/min, too slowly for the plot gate;
  // below about 20°/min the filtered vector turns less than the guide's 5° between ticks.
  for (let seed = 1; seed <= 11; seed++) {
    const rng = mulberry32(seed);
    const own = runner('own', 0, 0, 0, 12, 200);
    const tgt = runner(1, 6 * NM, 2 * NM, 250, 15);
    const tr = createTracker();
    let acqT = null;
    for (let t = TT_GUIDE.scanS; t <= 320; t += TT_GUIDE.scanS) {
      if (acqT !== null) tgt.heading = (250 + 0.5 * (t - acqT)) % 360;
      moveAll([own, tgt], TT_GUIDE.scanS);
      const plots = radarPlots(own, [tgt], { rng });
      tr.scan(t, plots, own);
      if (acqT === null && plots.length) { assert.ok(tr.acquire(tgt.e, tgt.n, t + 1).track); acqT = t + 1; }
      const L = tr.list(t, { e: own.e, n: own.n, cog: 0, sog: own.speed })[0];
      if (L && t > acqT) assert.equal(L.steady, false, `seed ${seed}: steady at ${t - acqT} s while turning`);
    }
  }
});

test('a manoeuvring target is followed: the vector settles within three minutes of the turn', () => {
  const runs = Array.from({ length: 11 }, (_, i) => trackRun(40 + i, { turnAt: 200, newHeading: 190, until: 700 }));
  const errAfter = (dt) => median(runs.map((r) => {
    const s = r.reduce((b, x) => (Math.abs(x.t - (200 + dt)) < Math.abs(b.t - (200 + dt)) ? x : b));
    return Math.abs(((s.L.cog - 190 + 540) % 360) - 180);
  }));
  assert.ok(errAfter(30) > 20, 'the trend lags the turn at first');
  assert.ok(errAfter(180) < 4, `COG settles: ${errAfter(180)}`);
  // Steady before the turn, not while the vector turns, steady again once it has settled.
  const steadyAt = (t) => runs.filter((r) => r.reduce((b, x) => (Math.abs(x.t - t) < Math.abs(b.t - t) ? x : b)).L.steady).length;
  assert.equal(steadyAt(199), runs.length, 'steady before the turn');
  assert.equal(steadyAt(300), 0, 'not steady while the vector turns');
  assert.equal(steadyAt(600), runs.length, 'steady again after the turn');
});

test('tracks are lost after missed scans, and capacity is limited', () => {
  const own = runner('own', 0, 0, 0, 0, 200);
  const tgt = runner(1, 2 * NM, 0, 0, 10);
  const tr = createTracker();
  const rng = mulberry32(9);
  let t = 0;
  for (; t < 30; t += TT_GUIDE.scanS) { moveAll([tgt], TT_GUIDE.scanS); const p = radarPlots(own, [tgt], { rng }); tr.scan(t, p, own); if (!tr.tracks.length && p.length) tr.acquire(p[0].e, p[0].n, t); }
  assert.equal(tr.tracks.length, 1);
  for (let k = 0; k < TT_GUIDE.lostScans; k++, t += TT_GUIDE.scanS) tr.scan(t, [], own);
  assert.equal(tr.list(t, { e: 0, n: 0, cog: 0, sog: 0 })[0].state, 'lost');
  assert.equal(tr.acquire(5 * NM, 5 * NM, t).error, 'No echo there to acquire');
  // Capacity: the 41st acquisition is refused.
  const many = Array.from({ length: 41 }, (_, i) => ({ e: (i + 1) * 400, n: 3000, range: 0, source: i }));
  const cap = createTracker();
  cap.scan(0, many, own);
  const results = many.map((p) => cap.acquire(p.e, p.n, 0, 50));
  assert.equal(results.filter((r) => r.track).length, TT_GUIDE.capacity);
  assert.match(results[40].error, /capacity/);
  cap.cancel();
  assert.equal(cap.tracks.length, 0);
});

test('an AIS target and its radar track are shown once', () => {
  const tt = { kind: 'tt', id: 'tt1', number: 1, state: 'tracking', e: 1000, n: 2000, cog: 90, sog: 12, range: 2236, dangerous: true };
  const ais = { kind: 'ais', id: 'ais1', state: 'sleeping', e: 1060, n: 1990, cog: 92, sog: 12.4, dangerous: false };
  const other = { kind: 'tt', id: 'tt2', number: 2, state: 'tracking', e: 5000, n: 0, cog: 0, sog: 5, range: 5000 };
  const fused = fuseTargets([tt, other], [ais]);
  assert.equal(fused.length, 2);
  const pair = fused.find((t) => t.id === 'ais1');
  assert.equal(pair.tt, 1);
  assert.equal(pair.dangerous, false, 'judged on the AIS data it shows');
  assert.equal(pair.state, 'activated');
  assert.ok(fused.some((t) => t.id === 'tt2'));
  // Too far apart, or on another course: two targets.
  assert.equal(fuseTargets([tt], [{ ...ais, e: 3000 }]).length, 2);
  assert.equal(fuseTargets([tt], [{ ...ais, cog: 180 }]).length, 2);
});

test('the open sea runs every Imazu case, and own ship\'s sensors find the dangerous targets', async () => {
  const area = await loadArea('imazu');
  assert.equal(area.scenario.id, 'imazu');
  assert.equal(area.chart.land.length, 0);
  near(area.depthAt(0, 0), 60, 1e-6);
  for (const n of IMAZU_CASE_NUMBERS) {
    const s = createSession(area, { seed: 2, drill: n });
    assert.equal(s.traffic.ships.length, imazuLayout(n, 6 * KN).targets.length, `case ${n}`);
    const names = s.traffic.ships.map((x) => x.spec.name);
    assert.equal(new Set(names).size, names.length, `case ${n}: one name per ship`);
  }
  // Case 1 (head-on): the AIS target turns dangerous once the meeting is inside 12 minutes.
  const s = createSession(area, { seed: 2, drill: 1 });
  let first = null;
  while (s.time < 25 * 60) {
    s.step();
    const d = s.sensorTargets().find((t) => t.dangerous);
    if (d && first === null) first = { time: s.time, t: d };
  }
  assert.ok(first, 'a dangerous target is raised');
  assert.equal(first.t.kind, 'ais');
  assert.ok(first.t.tcpa <= 12 * 60 && first.t.tcpa > 11 * 60, `TCPA when raised ${first.t.tcpa}`);
  const rows = Object.fromEntries(targetData(first.t));
  assert.equal(rows.STATE, 'DANGEROUS');
  assert.match(rows.MMSI, /^\d{9}$/);
  // Radar only: no AIS, but an acquired track raises it too.
  const r = createSession(area, { seed: 2, drill: 1, ais: 'none' });
  while (r.time < 60) r.step();
  assert.equal(r.aisTargets().length, 0);
  const echo = r.plots.find((p) => p.source !== 'mark');
  assert.ok(r.acquire(echo.e, echo.n).track);
  let dangerous = false;
  while (r.time < 25 * 60 && !dangerous) { r.step(); dangerous = r.sensorTargets().some((t) => t.dangerous && t.kind === 'tt'); }
  assert.ok(dangerous, 'the track is dangerous by the time the meeting is 12 minutes off');
});

test('AIS capacity: over 256 received, the dangerous and activated are shown, then the nearest; the load is reported', () => {
  const own = runner('own', 0, 0, 0, 12, 200);
  // 300 craft at anchor-slow speed spread to 12 NM, all inside VHF range, none closing.
  const ships = Array.from({ length: 300 }, (_, k) => runner(k + 1, Math.sin(k * 2.4) * (3.2 + k * 0.03) * NM, Math.cos(k * 2.4) * (3.2 + k * 0.03) * NM, (k * 2.4 * 180 / Math.PI) % 360, 0.1, 30));
  // One far one, 11.6 NM out, heading straight at her at 20 kn: dangerous with a 30-minute TCPA guide.
  const fast = runner(999, 0, 11.6 * NM, 180, 20);
  const tguide = { ...TARGET_GUIDE, tcpaMin: 30 };
  const ais = createAis({ seed: 4, guide: { ...AIS_GUIDE, lossRate: 0, gnssSigmaM: 0 } });
  for (let t = 0; t < 400; t += 1) ais.step(t, own, [...ships, fast]);
  const ownNow = { e: own.e, n: own.n, cog: 0, sog: 12 * KN };
  const list = ais.list(400, ownNow, tguide);
  assert.equal(ais.load.received, 301);
  assert.equal(ais.load.shown, 256);
  assert.equal(list.length, 256);
  assert.ok(list.some((t) => t.static.name === 'TEST 999' && t.dangerous), 'the dangerous one, far out, is shown');
  // The rest are the nearest: none shown is further than any left out.
  const shown = new Set(list.map((t) => t.mmsi));
  const all = [...ais.targets.values()];
  const range = (t) => Math.hypot(t.report.e, t.report.n);
  const maxIn = Math.max(...all.filter((t) => shown.has(t.mmsi) && t.static.name !== 'TEST 999').map(range));
  const minOut = Math.min(...all.filter((t) => !shown.has(t.mmsi)).map(range));
  assert.ok(maxIn <= minOut + 400, `${maxIn} vs ${minOut}`);
  // Under the capacity, all are shown.
  const few = createAis({ seed: 4, guide: { ...AIS_GUIDE, lossRate: 0, gnssSigmaM: 0 } });
  for (let t = 0; t < 400; t += 1) few.step(t, own, ships.slice(0, 100));
  assert.equal(few.list(400, ownNow).length, 100);
  assert.deepEqual({ ...few.load }, { received: 100, shown: 100, capacity: 256 });
});

test('AIS activation: a Class B fishing craft or a slow one at 1.5 NM, not 3; a net buoy only when dangerous; a trainee\'s ship marked', () => {
  const own = runner('own', 0, 0, 0, 12, 200);
  const st = (mmsi, name, cls, type, L) => ({ mmsi, cls, callsign: cls === 'A' ? 'ABC1' : '', name, type, dims: { a: 1, b: L - 1, c: 1, d: 1 }, length: L, beam: 4, draught: null, hasHeading: false, hasRot: false });
  const at = (id, e, n, kn, ais, L = 30) => ({ ...runner(id, e, n, 90, kn, L), ais });
  const ships = [
    at(1, 2.5 * NM, 0, 12, st(412000001, 'BIG ONE', 'A', 'Cargo', 180), 180),
    at(2, -2.5 * NM, 0, 8, st(412000002, 'ZHEPUYU 12345', 'B', 'Fishing', 30)),
    at(3, -1.2 * NM, 0.3 * NM, 8, st(412000003, 'ZHEPUYU 6789', 'B', 'Fishing', 30)),
    at(4, 0, -2.5 * NM, 10, st(412000004, 'SEA BREEZE', 'B', 'Pleasure craft', 12), 12),
    at(5, -2.5 * NM, -0.5 * NM, 2, st(412000005, 'SLOWPOKE', 'B', 'Pleasure craft', 12), 12),
    at(6, 1 * NM, -0.2 * NM, 0, st(41200006, 'NET MARK 3', 'B', 'Other', 2), 2),
    at(7, 0, 1 * NM, 0, st(41200007, 'BUOY4 83%', 'B', 'Other', 2), 2),
    at(-11, 0, -2 * NM, 12, st(412000011, 'TRAINEE ONE', 'A', 'Cargo', 200), 200),
    // On the host, a trainee's ship has the traffic's id and her seat (js/net/world.js addSeat).
    { ...at(12, 0, -4 * NM, 12, st(412000012, 'TRAINEE TWO', 'A', 'Cargo', 200), 200), seat: 2 }
  ];
  const ais = createAis({ seed: 3, guide: { ...AIS_GUIDE, lossRate: 0, gnssSigmaM: 0 } });
  for (let t = 0; t <= 200; t += 1) ais.step(t, own, ships);
  const list = ais.list(200, { e: 0, n: 0, cog: 0, sog: 12 * KN });
  const by = (name) => list.find((t) => t.static.name === name);
  assert.equal(by('BIG ONE').state, 'activated', 'a ship at 2.5 NM');
  assert.equal(by('ZHEPUYU 12345').state, 'sleeping', 'a Class B fishing craft at 2.5 NM');
  assert.equal(by('ZHEPUYU 6789').state, 'activated', 'and one at 1.2 NM');
  assert.equal(by('SEA BREEZE').state, 'activated', 'a Class B craft making 10 kn at 2.5 NM');
  assert.equal(by('SLOWPOKE').state, 'sleeping', 'one making 2 kn');
  const abeam = by('NET MARK 3'), ahead = by('BUOY4 83%');
  assert.ok(abeam.netBuoy && ahead.netBuoy && !by('ZHEPUYU 6789').netBuoy, 'the buoys known as such');
  assert.equal(abeam.state, 'sleeping', 'a net buoy at 1 NM abeam');
  assert.ok(ahead.dangerous && ahead.state === 'activated', 'one dead ahead, dangerous');
  assert.ok(by('TRAINEE ONE').player && by('TRAINEE TWO').player && !by('BIG ONE').player, 'a trainee\'s ship, on a station and on the host');
  for (const name of ['NET MARK 3', 'BUOY7', '48188-2', 'BUOY4 83%', '1234', '27012-4 61%']) assert.ok(looksLikeNetBuoy(st(1, name, 'B', 'Other', 2)), name);
  for (const [name, cls, type, L] of [['NET MARK 3', 'A', 'Other', 2], ['BUOY7', 'B', 'Other', 24], ['SEA BREEZE', 'B', 'Other', 4], ['BUOYANT', 'B', 'Other', 6],
    ['100% FUN', 'B', 'Other', 6], ['NET MARK 3', 'B', 'Pleasure craft', 6], ['BUOY7', 'B', 'Fishing', 5]]) assert.ok(!looksLikeNetBuoy(st(1, name, cls, type, L)), `${name} (${type})`);
});
