import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProjection, frameShift } from '../js/chart/geo.js';
import { shiftDeep, rebaseFrame, REBASE_GUIDE } from '../js/rebase.js';
import { loadArea, makeArea, openSeaChart } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { summariseEncounters } from '../js/colreg/debrief.js';
import { mulberry32 } from '../js/colreg/sim-core.js';
import { OCEAN_SCENARIO } from '../js/areas/ocean.js';

/** Metres between two latitude/longitude pairs (flat over a few metres, which is all these compare). */
const apart = ([la0, lo0], [la1, lo1]) => Math.hypot((la1 - la0) * 111320, (lo1 - lo0) * 111320 * Math.cos(la0 * Math.PI / 180));

test('frameShift: a position carried from one frame to another is where the other frame puts it, both ways', () => {
  const A = createProjection(36, -20), B = createProjection(41.25, 4.5);
  const T = frameShift(A, B), U = frameShift(B, A);
  for (const [lat, lon] of [[36, -20], [38.2, -7.9], [43.6, 7.1], [35.1, 14.4]]) {
    const [e, n] = A.toEN(lat, lon), [be, bn] = B.toEN(lat, lon);
    assert.ok(Math.abs(T.e(e) - be) < 1e-6 && Math.abs(T.n(n) - bn) < 1e-6);
    assert.ok(Math.abs(U.e(T.e(e)) - e) < 1e-6 && Math.abs(U.n(T.n(n)) - n) < 1e-6);
  }
  // Further north a degree of longitude is fewer metres: the east scale shrinks, and velocities with it.
  assert.ok(T.sx < 1 && T.sx > 0.9);
});

test('shiftDeep: positions, pairs and velocities move once each; the ship\'s build is left alone', () => {
  // A frame to the north: east distances scale by the cosine, north ones a little with the Earth's shape.
  const T = frameShift(createProjection(36, -20), createProjection(36.4, -19.9));
  assert.ok(Math.abs(T.sx - 1) > 1e-3 && T.sy !== 1 && T.sy !== T.sx);
  const route = [[0, 0], [1000, 0]];
  const a = { e: 5, n: 6, spec: { e: 1, n: 1 }, route, prev: [5, 6], drift: [1, 2], vRef: { ve: 2, vn: 3 }, crab: { e: 1, n: 2, heading: 90 } };
  const b = { e: 0, n: 0, route };
  const seen = new WeakSet();
  shiftDeep([a, b], T, seen);
  shiftDeep(a, T, seen);
  assert.ok(Math.abs(a.e - T.e(5)) < 1e-9 && Math.abs(a.n - T.n(6)) < 1e-9);
  assert.deepEqual(a.spec, { e: 1, n: 1 });
  assert.ok(Math.abs(route[1][0] - T.e(1000)) < 1e-9, 'the shared route moves once');
  assert.ok(Math.abs(a.prev[0] - T.e(5)) < 1e-9 && Math.abs(a.crab.e - T.e(1)) < 1e-9 && a.crab.heading === 90);
  assert.ok(Math.abs(a.drift[0] - T.sx) < 1e-12 && Math.abs(a.drift[1] - 2 * T.sy) < 1e-12);
  assert.ok(Math.abs(a.vRef.ve - 2 * T.sx) < 1e-12 && Math.abs(a.vRef.vn - 3 * T.sy) < 1e-12);
});

test('rebaseFrame: the origin on the guide\'s grid', () => {
  const P = rebaseFrame(36.05, -19.96);
  const g = REBASE_GUIDE.gridDeg;
  assert.ok(Math.abs(P.lat0 / g - Math.round(P.lat0 / g)) < 1e-9 && Math.abs(P.lon0 / g - Math.round(P.lon0 / g)) < 1e-9);
  assert.ok(Math.abs(P.lat0 - 36.05) <= g / 2 && Math.abs(P.lon0 + 19.96) <= g / 2);
  // No frame from a position or grid that is not a number, nor at a pole.
  for (const args of [[NaN, 0], [36, Infinity], [36, -20, 0], [36, -20, -1], [89.99, 0], [-85, 10], [80.01, 0], [36, 1e305], [36, -541]]) assert.equal(rebaseFrame(...args), null);
});

test('ocean: an encounter is placed from her alone, wherever the frame puts her (colreg3d\'s islet is not in the ocean)', () => {
  // colreg3d's open sea keeps its encounters clear of an islet at (2600, 7400); from (0, 0) this seed's first
  // candidate falls on it, from 1/12° further east it does not.
  const place = (de, dn, seed) => {
    const ships = [], add = (s) => { s.id = ships.length + 1; ships.push(s); return s; };
    const own = { e: de, n: dn, heading: 90, speed: 5 };
    OCEAN_SCENARIO.spawnEncounter({ rng: mulberry32(seed), density: 'heavy', ships: [], time: 0 }, own, add, 0);
    return ships.map((s) => [s.spec.type, s.heading, s.e - de, s.n - dn, ...s.route?.flat().map((v, i) => v - (i % 2 ? dn : de)) ?? []]);
  };
  for (const seed of [37808, 5, 911]) {
    const at0 = place(0, 0, seed);
    assert.ok(at0.length > 0, `seed ${seed}: an encounter`);
    for (const [de, dn] of [[-7513.64, 0], [5000, -12000], [2600, 7400]]) {
      const there = place(de, dn, seed);
      assert.equal(there.length, at0.length);
      there.forEach((x, i) => x.forEach((v, j) => assert.ok(typeof v === 'string' ? v === at0[i][j] : Math.abs(v - at0[i][j]) < 1e-6, `seed ${seed} from (${de}, ${dn}): field ${j}`)));
    }
  }
});

/** Everything a session places, by latitude and longitude. */
function picture(s) {
  const ll = (e, n) => s.projection.toLatLon(e, n);
  const ahead = (t) => ll(t.e + t.ve * 60, t.n + t.vn * 60);
  return {
    own: ll(s.own.e, s.own.n),
    ships: new Map(s.traffic.ships.map((t) => [t.id, [ll(t.e, t.n), ...(t.route ?? []).map(([e, n]) => ll(e, n))]])),
    tracks: new Map(s.tt.tracks.map((t) => [t.id, [ll(t.e, t.n), ahead(t), ...t.history.map((h) => ll(h.e, h.n))]])),
    ais: new Map([...s.ais.targets.values()].filter((t) => t.report).map((t) => [t.mmsi, ll(t.report.e, t.report.n)])),
    past: s.track.map((p) => ll(p.e, p.n)),
    samples: s.record.samples.map((x) => [ll(x.e, x.n), ...Array.from({ length: x.traffic.length / 4 }, (_, i) => ll(x.traffic[4 * i + 1], x.traffic[4 * i + 2]))])
  };
}

/** The largest gap (m) between two pictures; throws where something is missing from the second. */
function gap(a, b, sampleTol = 0) {
  let worst = apart(a.own, b.own);
  for (const k of ['ships', 'tracks', 'ais']) {
    assert.equal(b[k].size, a[k].size, `${k}: as many after as before`);
    for (const [id, x] of a[k]) {
      const y = b[k].get(id);
      assert.ok(y, `${k} ${id} is still there`);
      const xs = Array.isArray(x[0]) ? x : [x], ys = Array.isArray(y[0]) ? y : [y];
      xs.forEach((p, i) => { worst = Math.max(worst, apart(p, ys[i])); });
    }
  }
  a.past.forEach((p, i) => { worst = Math.max(worst, apart(p, b.past[i])); });
  // The replay keeps the traffic to the metre.
  a.samples.forEach((x, i) => x.forEach((p, j) => { assert.ok(apart(p, b.samples[i][j]) <= sampleTol + 1e-6); }));
  return worst;
}

test('ocean: a rebase moves nothing on the Earth, whatever the new frame, and loses no ship, track or AIS target', async () => {
  const area = await loadArea('ocean');
  const s = createSession(area, { seed: 5, density: 'heavy' });
  s.tt.auto = true;
  for (let i = 0; i < 4 * 60 * 12; i++) s.step();
  assert.ok(s.tt.tracks.length > 0 && s.ais.targets.size > 0 && s.traffic.ships.length > 3);
  for (const [dlat, dlon] of [[0.5, -0.75], [-1.25, 2], [3, 0]]) {
    const before = picture(s);
    const told = [];
    s.onRebase.push((T, P) => told.push([T, P]));
    const T = s.rebase(s.projection.lat0 + dlat, s.projection.lon0 + dlon);
    s.onRebase.pop();
    assert.ok(T && told.length === 1 && told[0][1] === s.projection);
    // The replay's samples too, to the float: they were rounded once, when recorded.
    assert.ok(gap(before, picture(s)) < 1e-6);
  }
  // The frame it is in already: no move.
  const rev = s.frameRev;
  assert.equal(s.rebase(s.projection.lat0, s.projection.lon0), null);
  assert.equal(s.frameRev, rev);
});

for (const set of [{}, { visibility: 'fog', mob: 'inject' }, { visibility: 'bank', sea: 'rough' }]) test(`ocean: rebases along a parallel change nothing in the run against one without them (${JSON.stringify(set)})`, async () => {
  const area = await loadArea('ocean');
  const run = (moves) => {
    const s = createSession(area, { seed: 11, density: 'heavy', rebaseM: 1e9, rebaseGridDeg: 0.01, ...set });
    s.tt.auto = true;
    const at = [];
    for (let i = 0; i < 4 * 60 * 40 && !s.result; i++) {
      if (i === 400) s.setHelm(-20);
      if (i === 700) s.setHelm(0);
      if (set.mob && i === 1200) s.mob.start({ side: 1 });
      // Same latitude, so the same scales: only the origin moves.
      if (moves && i % 500 === 250) s.rebase(s.projection.lat0, s.projection.toLatLon(s.own.e, s.own.n)[1]);
      s.step();
      if (i % 240 === 0) at.push(picture(s));
    }
    return { s, at };
  };
  const a = run(false), b = run(true);
  assert.ok(b.s.frameRev >= 2, `moved ${b.s.frameRev} times`);
  assert.equal(b.at.length, a.at.length);
  for (let k = 0; k < a.at.length; k++) assert.ok(gap(a.at[k], b.at[k], 1) < 1e-3);
  // The same rows to the score, and each clearance to a millimetre.
  const ra = rows(a.s), rb = rows(b.s);
  assert.deepEqual(rb.map((r) => r.slice(0, 4)), ra.map((r) => r.slice(0, 4)));
  ra.forEach((r, i) => assert.ok(r[4] === rb[i][4] || Math.abs(r[4] - rb[i][4]) < 1e-3, `${r[0]}: ${r[4]} m against ${rb[i][4]} m`));
  assert.equal(b.s.result?.text, a.s.result?.text);
  if (set.mob) {
    assert.notEqual(b.s.mob.state, 'idle');
    const p = (s) => s.projection.toLatLon(s.mob.person.e, s.mob.person.n);
    assert.ok(apart(p(a.s), p(b.s)) < 1e-3);
  }
});

test('ocean: the NAVTEX warning drill has its station and its container, and the container stays put when the frame moves', async () => {
  const area = await loadArea('ocean');
  const s = createSession(area, { seed: 4, navtex: 'warning' });
  assert.ok(s.navtex.home && s.navtex.hazard, 'a station in range and a container on her passage');
  for (let i = 0; i < 4 * 60 * 12; i++) s.step();
  assert.ok(s.navtex.messages.some((m) => m.kind === 'container') && s.navtex.messages.some((m) => m.kind === 'sar'));
  const ll = (p) => s.projection.toLatLon(p.e, p.n), h = s.navtex.hazard;
  const was = [ll(h), ll(h.rep)];
  assert.ok(s.rebase(s.projection.lat0 + 0.3, s.projection.lon0 + 0.4));
  assert.ok(apart(was[0], ll(h)) < 1e-6 && apart(was[1], ll(h.rep)) < 1e-6);
});

test('ocean: a move it cannot make (a pole, a longitude far past the date line) touches nothing', async () => {
  const area = await loadArea('ocean');
  const s = createSession(area, { seed: 4, density: 'heavy' });
  assert.equal(s.movingFrame, true);
  for (let i = 0; i < 4 * 60 * 2; i++) s.step();
  const P = s.projection, at = () => JSON.stringify([s.own.e, s.own.n, s.traffic.ships.map((t) => [t.e, t.n, t.route]), s.track.slice(-3)]);
  const was = at();
  let told = 0;
  s.onRebase.push(() => told++);
  for (const [lat, lon] of [[80.01, -25], [36, 1e305], [36, -1e300], [-89, 0]]) assert.equal(s.rebase(lat, lon), null, `${lat}, ${lon}`);
  assert.equal(at(), was);
  assert.ok(s.projection === P && s.frameRev === 0 && told === 0);
});

/** The debrief's rows: which ship, how it ended, the timing of her order, the score and the clearance (m). */
const rows = (s) => summariseEncounters(s.encounters).map((r) => [r.id, r.outcome, r.timing, r.score?.total ?? null, r.clearance]);

test('ocean: a northbound passage with the guide\'s moves ends as one without them; distances by the new frame\'s scale', async () => {
  const area = await loadArea('ocean');
  const run = (moves) => {
    const s = createSession(area, { seed: 11, density: 'heavy', sea: 'calm', rebaseM: moves ? undefined : 1e9 });
    s.tt.auto = true;
    for (let i = 0; i < 4 * 60 * 90 && !s.result; i++) {
      if (i === 40) s.setHelm(-25);
      if (i > 40 && s.own.helm && Math.abs(((s.own.heading + 180) % 360) - 180) < 8) s.setHelm(0);
      s.step();
    }
    return s;
  };
  const a = run(false), b = run(true);
  assert.ok(b.frameRev >= 1 && b.projection.lat0 !== a.projection.lat0, 'a move to another latitude');
  const ra = rows(a), rb = rows(b);
  // The same ships, outcomes and timings; for each encounter that ended, the same score and a clearance within
  // the scale's change and a metre or two. One still open is scored on where the ships are now, by the
  // new frame's scale: within two points.
  assert.deepEqual(rb.map((r) => r.slice(0, 3)), ra.map((r) => r.slice(0, 3)));
  const closed = ra.filter((r) => r[1] !== 'open');
  assert.ok(closed.length > 0 && closed.some((r) => Number.isFinite(r[3])), 'a scored encounter that ended');
  for (const [i, r] of ra.entries()) {
    const [, , , score, c] = rb[i];
    if (r[1] === 'open') { assert.ok(Math.abs(score - r[3]) <= 2, `${r[0]} (open): ${r[3]} against ${score}`); continue; }
    assert.equal(score, r[3], `${r[0]}: the score`);
    assert.ok(Number.isFinite(r[4]) && Number.isFinite(c), `${r[0]}: a clearance in both`);
    assert.ok(Math.abs(c - r[4]) <= 3 + r[4] * 0.005, `${r[0]}: ${r[4]} m against ${c} m`);
  }
  assert.equal(b.result?.text, a.result?.text);
});

test('ocean: the frame follows her on a long passage, with no jump in her track or her replay, and keeps every ship', async () => {
  const area = await loadArea('ocean');
  const s = createSession(area, { seed: 3, density: 'light', rebaseM: 1500, rebaseGridDeg: 0.01 });
  // The ships just before each move, and just after it.
  let ids = '', kept = 0;
  const shipsNow = () => s.traffic.ships.map((t) => t.id).join();
  s.onRebase.push(() => { assert.equal(shipsNow(), ids); kept++; });
  let last = s.projection.toLatLon(s.own.e, s.own.n), worst = 0;
  // On the autopilot, but for a turn by hand (with the helm amidships the wind would turn her).
  const auto = () => { s.steering.setMode('auto'); s.steering.setTo(s.own.heading); };
  auto();
  for (let i = 0; i < 4 * 60 * 30 && !s.result; i++) {
    if (i === 2000) s.setHelm(10);
    if (i === 2600) { s.setHelm(0); auto(); }
    ids = shipsNow();
    s.step();
    const now = s.projection.toLatLon(s.own.e, s.own.n);
    worst = Math.max(worst, apart(last, now) - s.own.speed * 0.25);
    last = now;
    // Never far from the origin: within the distance that moves it and a cell of the grid.
    assert.ok(Math.hypot(s.own.e, s.own.n) < 1500 + 0.01 * 111320);
  }
  assert.ok(s.frameRev >= 5, `moved ${s.frameRev} times`);
  assert.ok(worst < 0.05, `a step of ${worst} m beyond her speed`);
  assert.equal(kept, s.frameRev);
  // Her past track and the replay keep her whole passage, each point where she was.
  const past = s.track.map((p) => s.projection.toLatLon(p.e, p.n));
  for (let i = 1; i < past.length; i++) assert.ok(apart(past[i - 1], past[i]) < 10 * 12);
  const S = s.record.samples, ll = (x) => s.projection.toLatLon(x.e, x.n);
  assert.ok(S.length > 100 && s.record.frameRev === s.frameRev);
  for (let i = 1; i < S.length; i++) assert.ok(apart(ll(S[i - 1]), ll(S[i])) <= (S[i].t - S[i - 1].t) * 12 + 1, `replay sample ${i}`);
});

test('an area with a fixed chart never moves its frame, whatever the set-up asks', () => {
  const c = openSeaChart();
  const area = makeArea(c, new Int16Array(c.grid.cols * c.grid.rows).fill(-600));
  const s = createSession(area, { seed: 2, drill: 1, rebaseM: 100 });
  for (let i = 0; i < 4 * 60 * 5; i++) s.step();
  // Nor when it is asked: nothing moves and no one is told.
  const at = s.traffic.ships.map((t) => [t.e, t.n]);
  s.onRebase.push(() => assert.fail('told of a move'));
  assert.equal(s.movingFrame, false);
  assert.equal(s.rebase(36.5, -23), null);
  assert.deepEqual(s.traffic.ships.map((t) => [t.e, t.n]), at);
  assert.equal(s.frameRev, 0);
  assert.equal(s.projection, area.projection);
});
