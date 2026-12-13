import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createProjection, frameShift } from '../js/chart/geo.js';
import { shiftDeep, rebaseFrame, REBASE_GUIDE } from '../js/rebase.js';
import { loadArea, makeArea, openSeaChart } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';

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
  const T = frameShift(createProjection(36, -20), createProjection(36, -19.9));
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
  assert.ok(Math.abs(a.drift[0] - T.sx) < 1e-12 && Math.abs(a.vRef.vn - 3 * T.sy) < 1e-12);
});

test('rebaseFrame: the origin on the guide\'s grid', () => {
  const P = rebaseFrame(36.05, -19.96);
  const g = REBASE_GUIDE.gridDeg;
  assert.ok(Math.abs(P.lat0 / g - Math.round(P.lat0 / g)) < 1e-9 && Math.abs(P.lon0 / g - Math.round(P.lon0 / g)) < 1e-9);
  assert.ok(Math.abs(P.lat0 - 36.05) <= g / 2 && Math.abs(P.lon0 + 19.96) <= g / 2);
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
    assert.ok(gap(before, picture(s), 0.75) < 1e-6);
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
  assert.equal(b.s.encounters.list.length, a.s.encounters.list.length);
  assert.equal(b.s.result?.text, a.s.result?.text);
  if (set.mob) {
    assert.notEqual(b.s.mob.state, 'idle');
    const p = (s) => s.projection.toLatLon(s.mob.person.e, s.mob.person.n);
    assert.ok(apart(p(a.s), p(b.s)) < 1e-3);
  }
});

test('ocean: the frame follows her on a long passage, with no jump in her track', async () => {
  const area = await loadArea('ocean');
  const s = createSession(area, { seed: 3, density: 'light', rebaseM: 1500, rebaseGridDeg: 0.01 });
  let ships = null;
  s.onRebase.push(() => { ships = s.traffic.ships.length; });
  let last = s.projection.toLatLon(s.own.e, s.own.n), worst = 0;
  for (let i = 0; i < 4 * 60 * 30 && !s.result; i++) {
    if (i === 2000) s.setHelm(10);
    if (i === 2600) s.setHelm(0);
    s.step();
    const now = s.projection.toLatLon(s.own.e, s.own.n);
    worst = Math.max(worst, apart(last, now) - s.own.speed * 0.25);
    last = now;
    // Never far from the origin: within the distance that moves it and a cell of the grid.
    assert.ok(Math.hypot(s.own.e, s.own.n) < 1500 + 0.01 * 111320);
  }
  assert.ok(s.frameRev >= 5, `moved ${s.frameRev} times`);
  assert.ok(worst < 0.05, `a step of ${worst} m beyond her speed`);
  assert.ok(ships !== null);
  // Her past track and the replay keep her whole passage, each point where she was.
  const past = s.track.map((p) => s.projection.toLatLon(p.e, p.n));
  for (let i = 1; i < past.length; i++) assert.ok(apart(past[i - 1], past[i]) < 10 * 12);
});

test('an area with a fixed chart never moves its frame, whatever the set-up asks', () => {
  const c = openSeaChart();
  const area = makeArea(c, new Int16Array(c.grid.cols * c.grid.rows).fill(-600));
  const s = createSession(area, { seed: 2, drill: 1, rebaseM: 100 });
  for (let i = 0; i < 4 * 60 * 5; i++) s.step();
  assert.equal(s.frameRev, 0);
  assert.equal(s.projection, area.projection);
});
