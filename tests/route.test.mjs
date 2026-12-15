// Routes (geometry, monitoring, route check, look-ahead) and bridge alert management.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea, AREA_LIST } from '../js/areas/areas.js';
import { buildRoute, createMonitor, checkRoute, lookAhead, laneRoute, laneJoin, trackSamples, simplify, bandGap, pointOn, ROUTE_GUIDE } from '../js/route.js';
import { createSession, STEP } from '../js/sim.js';
import { overGround } from '../js/colreg/sim-core.js';
import { createAlertManager, BAM_TIMING } from '../js/bam.js';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

test('route geometry: legs, wheel-over at R·tan(Δ/2), arc tangent to both legs', () => {
  // North 2000 m, then east 2000 m: a 90° turn to starboard with a 500 m radius.
  const r = buildRoute([{ e: 0, n: 0 }, { e: 0, n: 2000, radiusM: 500 }, { e: 2000, n: 2000 }]);
  assert.equal(r.legs.length, 2);
  near(r.legs[0].course, 0, 1e-9, 'leg 1 course');
  near(r.legs[1].course, 90, 1e-9, 'leg 2 course');
  const t = r.turns[0];
  near(t.delta, 90, 1e-9, 'turn');
  near(t.wo, 500, 1e-6, 'wheel-over distance = R·tan(45°)');
  near(t.start.n, 1500, 1e-6, 'WOP on leg 1');
  near(t.centre.e, 500, 1e-6, 'centre to starboard');
  near(t.centre.n, 1500, 1e-6, 'centre abeam the WOP');
  // Track length: two shortened legs and a quarter circle.
  near(r.length, 1500 + 1500 + (Math.PI / 2) * 500, 1e-6, 'track length');
  const s = trackSamples(r);
  const mid = s[Math.floor(s.length / 2)];
  near(Math.hypot(mid.e - 500, mid.n - 1500), 500, 1, 'arc samples on the radius');
  // A turn tighter than the legs allow is capped at half a leg.
  const tight = buildRoute([{ e: 0, n: 0 }, { e: 0, n: 400, radiusM: 2000 }, { e: 400, n: 400 }]);
  near(tight.turns[0].wo, 200, 1e-6, 'wheel-over capped at half the leg');
});

test('route monitoring: XTD sign, waypoint switching, wheel-over time, end of route', () => {
  const r = buildRoute([{ e: 0, n: 0 }, { e: 0, n: 2000, radiusM: 500 }, { e: 2000, n: 2000 }]);
  const m = createMonitor(r).locate(0, 0);
  let i = m.update({ e: 50, n: 600 }, { sog: 5 });
  assert.equal(i.wpName, 'WP2');
  near(i.xtd, 50, 1e-6, 'XTD + to starboard');
  near(i.wopDist, 900, 1e-6, 'distance to the WOP');
  near(i.wopTime, 180, 1e-6, 'time to the WOP at 5 m/s');
  // To the waypoint itself at that speed, and her place in the route (after its start).
  near(i.wpTtg, Math.hypot(50, 1400) / 5, 1e-6, 'time to the waypoint');
  assert.deepEqual([i.wp, i.wpCount], [1, 2]);
  assert.equal(m.update({ e: 50, n: 600 }, { sog: 0.1 }).wpTtg, null, 'no time to go with no way on');
  near(m.update({ e: -30, n: 600 }).xtd, -30, 1e-6, 'XTD − to port');
  // On the arc: inside the turn is starboard.
  const onArc = m.update({ e: 500 - 400 * Math.cos(Math.PI / 4), n: 1500 + 400 * Math.sin(Math.PI / 4) });
  assert.equal(onArc.element, 'arc');
  near(onArc.xtd, 100, 1e-6, 'XTD inside the arc');
  near(onArc.course, 45, 1e-6, 'course mid-turn');
  i = m.update({ e: 1200, n: 1980 }, { sog: 5 });
  assert.equal(i.leg, 1);
  assert.equal(i.wpName, 'WP3');
  near(i.xtd, 20, 1e-6, 'south of an eastbound track is starboard');
  assert.equal(i.wopTime, null, 'no wheel-over on the last leg');
  assert.ok(i.lastLeg && !i.finished);
  assert.ok(m.update({ e: 2100, n: 2000 }).finished, 'past the last waypoint');
  // Monitoring never steps back on its own.
  assert.equal(m.update({ e: 0, n: 100 }).leg, 1);
});

test('lane join: ahead of her on the line, at a fine angle off it, the first point from before it', () => {
  // A lane north 0–4000 m, then north-east.
  const pts = [[0, 0], [0, 1000], [0, 2000], [0, 3000], [0, 4000], [2000, 6000]];
  // On the line between two points: the next one ahead, never the nearest one abeam or astern.
  let j = laneJoin(pts, 0, 1960);
  assert.equal(j.k, 3, 'the point at 2000 m is within 50 m: the one after it');
  near(j.off, 0, 1e-9, 'on the line');
  near(j.heading, 0, 1e-9, 'heading north');
  assert.equal(laneJoin(pts, 0, 1400).k, 2);
  // 300 m off: at least 900 m on from abeam, closing at under 18.5°.
  j = laneJoin(pts, 300, 1400);
  near(j.off, 300, 1e-9, 'off the line');
  assert.deepEqual([j.e, j.n], [0, 1400]);
  assert.equal(j.k, 3);
  assert.ok(Math.atan2(300, pts[j.k][1] - 1400) * 180 / Math.PI < 18.5);
  // Before the line: on it carried back, she steers for its first point.
  j = laneJoin(pts, 40, -5000);
  assert.equal(j.k, 0);
  near(j.at, -5000, 1e-9, 'along the line, before it');
  assert.deepEqual([j.e, j.n], [0, -5000]);
  // Past the end: the last point.
  assert.equal(laneJoin(pts, 2500, 6500).k, pts.length - 1);
});

test('every strait: she starts on her passage plan\'s track and course, and holds it a minute without an order', () => {
  // The Mediterranean's passages: tests/med.test.mjs.
  for (const { id } of AREA_LIST.filter((a) => !a.generated && !a.basin)) {
    const area = load(id);
    const s = createSession(area, { seed: 3, density: 'light' });
    const plan = laneRoute(area, s.own, { direction: s.scenario.routeDirection ?? 'north' });
    const m = createMonitor(plan).locate(s.own.e, s.own.n);
    const r = m.update(s.own);
    near(r.xtd, 0, 0.5, `${id}: XTD at the start`);
    const off = ((s.own.heading - r.course + 540) % 360) - 180;
    near(off, 0, 0.1, `${id}: heading ${s.own.heading.toFixed(1)}° on a ${r.course.toFixed(1)}° leg`);
    assert.ok(area.depthAt(s.own.e, s.own.n) > s.own.spec.T + 2, `${id}: in deep water`);
    // Wheel amidships: only the set moves her off the track, and not past its limit in a minute.
    for (let t = 0; t < 60; t += STEP) s.step(STEP);
    const [cog, sog] = overGround(s.own), q = m.update(s.own, { sog, cog });
    assert.ok(Math.abs(q.xtd) < q.xtdLimit / 2, `${id}: XTD ${q.xtd.toFixed(0)} m after a minute (limit ${q.xtdLimit} m)`);
  }
});

test('route check finds land, the safety contour and separation zones; the lane plans pass', () => {
  for (const id of ['istanbul', 'canakkale']) {
    const area = load(id);
    const own = area.scenario.start({ L: 120 });
    const plan = laneRoute(area, own, { direction: 'north' });
    assert.ok(plan.waypoints.length >= 4 && plan.length > 10000, `${id} lane plan: ${plan.waypoints.length} wps, ${plan.length.toFixed(0)} m`);
    assert.deepEqual(checkRoute(plan, area, { safetyContour: 10 }), [], `${id} lane plan clears`);
    // Straight across the strait: land on the far shore.
    const across = buildRoute([{ e: own.e, n: own.n + 3000 }, { e: own.e + 9000, n: own.n + 3000 }]);
    const found = checkRoute(across, area, { safetyContour: 10 });
    assert.ok(found.some((f) => f.kind === 'land'), `${id}: ${JSON.stringify(found.map((f) => f.kind))}`);
  }
  // The Çanakkale plan stops at the passage end and does not run on beyond it.
  const dar = load('canakkale');
  const darPlan = laneRoute(dar, dar.scenario.start({ L: 120 }), { direction: 'north' });
  const ends = darPlan.waypoints.filter((w) => dar.scenario.done(w)).length;
  assert.ok(ends <= 2, `waypoints past the passage end: ${ends}`);
  // A track through the Strait of Gibraltar's separation zone: a point inside it, 100 m either side.
  const gib = load('gibraltar');
  const zone = gib.chart.tss.zones[0];
  const inside = (e, n) => {
    let c = false;
    for (let i = 0, j = zone.length - 2; i < zone.length; j = i, i += 2) {
      if ((zone[i + 1] > n) !== (zone[j + 1] > n) && e < zone[j] + (n - zone[j + 1]) * (zone[i] - zone[j]) / (zone[i + 1] - zone[j + 1])) c = !c;
    }
    return c;
  };
  let inZone = null;
  for (let i = 0; i < zone.length && !inZone; i += 2) {
    for (let j = i + 4; j < zone.length && !inZone; j += 2) {
      const e = (zone[i] + zone[j]) / 2, n = (zone[i + 1] + zone[j + 1]) / 2;
      if (inside(e, n)) inZone = { e, n };
    }
  }
  assert.ok(inZone, 'a point inside the zone');
  const through = buildRoute([{ e: inZone.e, n: inZone.n - 100 }, { e: inZone.e, n: inZone.n + 100 }], { guide: { ...ROUTE_GUIDE, xtdM: 20 } });
  assert.ok(checkRoute(through, gib, { safetyContour: 10 }).some((f) => f.kind === 'zone'), 'separation zone found');
  // In the Çanakkale Strait the lanes are divided by a line: a plan along it is flagged too.
  const sepLine = dar.chart.tss.lines[0], mid = 2 * Math.floor(sepLine.length / 4);
  const along = buildRoute([{ e: sepLine[mid], n: sepLine[mid + 1] }, { e: sepLine[mid + 2], n: sepLine[mid + 3] }], { guide: { ...ROUTE_GUIDE, xtdM: 20 } });
  const onLine = checkRoute(along, dar, { safetyContour: 10 });
  assert.ok(onLine.some((f) => f.kind === 'zone' && /separation line/.test(f.text)), JSON.stringify(onLine));
  // Istanbul's line runs between its zones: a track along it is flagged, its lane plan is not.
  const ist = load('istanbul');
  const istLine = ist.chart.tss.lines[0], im = 2 * Math.floor(istLine.length / 4);
  const istAlong = buildRoute([{ e: istLine[im], n: istLine[im + 1] }, { e: istLine[im + 2], n: istLine[im + 3] }], { guide: { ...ROUTE_GUIDE, xtdM: 20 } });
  assert.ok(checkRoute(istAlong, ist, { safetyContour: 10 }).some((f) => f.kind === 'zone' && /track runs onto a separation line/.test(f.text)));
  assert.ok(!checkRoute(laneRoute(ist, ist.scenario.start({ L: 220 })), ist, { safetyContour: 10 }).some((f) => /separation line/.test(f.text)), 'lane plan clear of the line');
  // With a safety contour the lane plan narrows its XTD limits where the corridor would cross it.
  const deep = laneRoute(ist, ist.scenario.start({ L: 220 }), { safetyContour: 20 });
  assert.ok(deep.waypoints.some((w) => w.xtdM < ROUTE_GUIDE.xtdM), 'some limits narrowed');
  assert.ok(deep.waypoints.every((w) => w.xtdM >= ROUTE_GUIDE.xtdSteps.at(-1)));
  const left = checkRoute(deep, ist, { safetyContour: 20 });
  assert.ok(left.length < checkRoute(laneRoute(ist, ist.scenario.start({ L: 220 })), ist, { safetyContour: 20 }).length, `findings left: ${left.length}`);
  // A safety contour deeper than the strait flags every leg.
  const plan = laneRoute(ist, ist.scenario.start({ L: 120 }));
  assert.ok(checkRoute(plan, ist, { safetyContour: 500 }).some((f) => f.kind === 'safety'));
});

test('look-ahead: clear along the lane, the shore ahead when heading for it', () => {
  // At the Istanbul Strait's start: clear ahead along her lane, and a shore abeam within 6 minutes.
  const area = load('istanbul');
  const start = area.scenario.start({ L: 120 });
  const own = { e: start.e, n: start.n, spec: { L: 120 } };
  assert.equal(lookAhead(area, own, { cog: start.heading, sog: 6, safetyContour: 10, minutes: 2 }), null);
  const cog = [90, -90].map((d) => (start.heading + d + 360) % 360)
    .find((c) => lookAhead(area, own, { cog: c, sog: 6, safetyContour: 10, minutes: 6 }));
  const hit = lookAhead(area, own, { cog, sog: 6, safetyContour: 10, minutes: 6 });
  assert.ok(hit && hit.dist > 0 && hit.dist <= 6 * 60 * 6, JSON.stringify(hit));
  assert.equal(lookAhead(area, own, { cog, sog: 6, safetyContour: 10, minutes: hit.time / 60 / 2 }), null, 'beyond a shorter look-ahead');
  near(hit.time, hit.dist / 6, 1e-9, 'time to the contour');
});

test('Douglas–Peucker keeps corners and drops straight runs', () => {
  const pts = [[0, 0], [0, 100], [0, 200], [0, 300], [100, 300], [200, 300]];
  assert.deepEqual(simplify(pts, 1), [[0, 0], [0, 300], [200, 300]]);
});

test('BAM: alarm sounds until acknowledged, silence lasts 30 s, rectified alerts wait for acknowledgement', () => {
  const bam = createAlertManager();
  const ukc = { id: 'ukc', level: 'alarm', text: 'UKC' };
  let l = bam.update([ukc], 0);
  assert.equal(l[0].state, 'unack');
  assert.ok(l[0].flashing && l[0].audible);
  bam.silence(1);
  assert.ok(!bam.update([ukc], 10)[0].audible, 'silenced');
  assert.ok(bam.update([ukc], 1 + BAM_TIMING.silenceS)[0].audible, 'sounds again after 30 s');
  assert.equal(bam.acknowledge(null, 40), 'ukc');
  l = bam.update([ukc], 41);
  assert.equal(l[0].state, 'ack');
  assert.ok(!l[0].flashing && !l[0].audible, 'acknowledged: steady and quiet');
  assert.deepEqual(bam.update([], 42), [], 'acknowledged and rectified: gone');
  // Rectified before acknowledgement: stays listed, quiet, until acknowledged.
  bam.update([{ id: 'xtd', level: 'warning', text: 'XTD' }], 50);
  l = bam.update([], 55);
  assert.equal(l[0].state, 'rectified');
  assert.ok(!l[0].audible && l[0].flashing === false);
  bam.acknowledge('xtd', 56);
  assert.deepEqual(bam.update([], 57), []);
  // Cautions need no acknowledgement and clear themselves.
  l = bam.update([{ id: 'wop', level: 'caution', text: 'WOP' }], 60);
  assert.ok(l[0].state === 'active' && !l[0].flashing && !l[0].audible);
  assert.deepEqual(bam.update([], 61), []);
  assert.ok(bam.history.length > 0 && bam.history.length <= BAM_TIMING.historySize);
});

test('BAM: priority order, one acknowledgement per action, warnings repeat after 5 min', () => {
  const bam = createAlertManager();
  const c = [
    { id: 'wop', level: 'caution', text: 'c' },
    { id: 'xtd', level: 'warning', text: 'w' },
    { id: 'ag', level: 'alarm', text: 'a' }
  ];
  let l = bam.update(c, 0);
  assert.deepEqual(l.map((a) => a.id), ['ag', 'xtd', 'wop']);
  assert.ok(l[1].audible, 'a warning sounds when announced');
  assert.ok(!bam.update(c, 2).find((a) => a.id === 'xtd').audible, '…only briefly');
  bam.acknowledge(null, 3);
  l = bam.update(c, 4);
  assert.deepEqual(l.map((a) => [a.id, a.state]), [['xtd', 'unack'], ['ag', 'ack'], ['wop', 'active']], 'unacknowledged first');
  l = bam.update(c, BAM_TIMING.warningRepeatS + 1);
  assert.ok(l.find((a) => a.id === 'xtd').audible, 'repeated after 5 min');
  assert.equal(bam.history.find((h) => h.id === 'xtd' && h.event === 'repeated')?.id, 'xtd');
  // Escalation re-announces.
  l = bam.update([{ id: 'wop', level: 'alarm', text: 'now an alarm' }], 400);
  assert.equal(l.find((a) => a.id === 'wop').state, 'unack');
});

test('route check and look-ahead: a bridge tower standing in the water', () => {
  const area = load('canakkale');
  const bridge = area.chart.bridges[0];
  const [t0, t1] = bridge.foundations;
  // Along the line between the towers, from 1 km before the eastern one: through it, and through the gap.
  const ue = (t1[0] - t0[0]) / 2023, un = (t1[1] - t0[1]) / 2023;
  const across = (pe, pn) => buildRoute([{ e: pe - un * 1000, n: pn + ue * 1000 }, { e: pe + un * 1000, n: pn - ue * 1000 }], { guide: { ...ROUTE_GUIDE, xtdM: 60 } });
  const hit = checkRoute(across(t0[0], t0[1]), area, { safetyContour: 10 }).filter((f) => f.kind === 'tower');
  assert.equal(hit.length, 1);
  assert.match(hit[0].text, /Leg 1 track runs into a tower of 1915 Çanakkale Köprüsü/);
  const mid = [(t0[0] + t1[0]) / 2, (t0[1] + t1[1]) / 2];
  assert.ok(!checkRoute(across(mid[0], mid[1]), area, { safetyContour: 10 }).some((f) => f.kind === 'tower'), 'clear between the towers');
  // The corridor alone touching a foundation: a corridor finding.
  const brush = checkRoute(across(t0[0] + ue * 80, t0[1] + un * 80), area, { safetyContour: 10 }).find((f) => f.kind === 'tower');
  assert.match(brush.text, /Leg 1 corridor runs into a tower/);
  // Look-ahead: heading straight for a foundation 1 km off, it warns; between the towers it does not.
  const cog = (Math.atan2(-un, ue) * 180 / Math.PI + 360) % 360;   // across the bridge line
  const at = (p) => ({ e: p[0] - Math.sin(cog * Math.PI / 180) * 1000, n: p[1] - Math.cos(cog * Math.PI / 180) * 1000, spec: { L: 220 } });
  const ahead = lookAhead(area, at(t0), { cog, sog: 6, safetyContour: 10, minutes: 6 });
  assert.equal(ahead?.tower, '1915 Çanakkale Köprüsü');
  near(ahead.dist, 1000 - 40, 1e-6, 'distance to the near edge of the foundation dead ahead');
  assert.equal(lookAhead(area, at(mid), { cog, sog: 6, safetyContour: 10, minutes: 6 })?.tower, undefined);
  assert.equal(lookAhead(area, at(t0), { cog, sog: 6, safetyContour: 10, minutes: 2 })?.tower, undefined, 'beyond a 2 min look-ahead');
});

test('a foundation against the track and corridor: exact, bounded by the leg, and along a turn', () => {
  const area = load('canakkale');
  const [t0, t1] = area.chart.bridges[0].foundations;
  const mid = { e: (t0[0] + t1[0]) / 2, n: (t0[1] + t1[1]) / 2 };
  // A leg across the bridge line through the gap, 2 km long; a foundation of a made-up bridge placed beside it.
  const ue = (t1[0] - t0[0]) / 2023, un = (t1[1] - t0[1]) / 2023;
  const leg = buildRoute([{ e: mid.e - un * 1000, n: mid.n + ue * 1000 }, { e: mid.e + un * 1000, n: mid.n - ue * 1000 }], { guide: { ...ROUTE_GUIDE, xtdM: 60 } });
  const findings = (e, n) => {
    area.chart.bridges = [{ name: 'Test bridge', foundations: [[e, n]] }];
    return checkRoute(leg, area, { safetyContour: 10 }).filter((f) => f.kind === 'tower');
  };
  // 99.9 m off the track (60 m corridor + 40 m foundation): a corridor finding wherever along the leg.
  for (const s of [3, 505, 1001.7]) {
    const p = pointOn(leg.elements[0], s);
    assert.equal(findings(p.e + ue * 99.9, p.n + un * 99.9).length, 1, `at ${s} m`);
    assert.equal(findings(p.e + ue * 100.1, p.n + un * 100.1).length, 0, `clear at ${s} m`);
  }
  // 80 m beyond the last waypoint, on the track's extension: the corridor ends at the waypoint.
  const end = leg.waypoints[1];
  assert.equal(findings(end.e + un * 80, end.n - ue * 80).length, 0, 'beyond the end');
  assert.equal(findings(end.e + un * 30, end.n - ue * 30).length, 1, 'over the end');
  // Along a turn: the band is an annular sector.
  const r = buildRoute([{ e: 0, n: 0 }, { e: 0, n: 2000, radiusM: 500 }, { e: 2000, n: 2000 }]);
  const turn = r.elements.find((el) => el.type !== 'leg');
  const c = turn.turn.centre, p = pointOn(turn, turn.length / 2);
  const out = (k) => ({ e: c.e + (p.e - c.e) * k, n: c.n + (p.n - c.n) * k });
  assert.ok(bandGap(turn, p, 0) < 1e-6);
  assert.ok(Math.abs(bandGap(turn, out((turn.turn.r + 90) / turn.turn.r), 60) - 30) < 1e-6);
  assert.equal(bandGap(turn, out((turn.turn.r - 50) / turn.turn.r), 60), 0);
  // Beyond the end of the turn's sweep: measured to its end edge.
  const q = pointOn(turn, turn.length), course = r.elements.at(-1);
  assert.ok(Math.abs(bandGap(turn, { e: q.e + course.ue * 50, n: q.n + course.un * 50 }, 0) - 50) < 1e-6);
});

test('look-ahead: a foundation straight ahead counts from its near edge, not from the corridor\'s width', () => {
  const area = load('canakkale');
  const [t0, t1] = area.chart.bridges[0].foundations;
  const mid = { e: (t0[0] + t1[0]) / 2, n: (t0[1] + t1[1]) / 2 };
  area.chart.bridges = [{ name: 'Test bridge', foundations: [[mid.e, mid.n + 420]] }];
  const own = { e: mid.e, n: mid.n, spec: { L: 100 } };
  // 6 m/s for 1 min: 360 m ahead; the near edge is 380 m off.
  assert.equal(lookAhead(area, own, { cog: 0, sog: 6, safetyContour: 10, minutes: 1 }), null);
  const ahead = lookAhead(area, own, { cog: 0, sog: 6, safetyContour: 10, minutes: 1.2 });
  near(ahead.dist, 380, 1e-6, 'to the near edge');
  // Off to the side, the corridor (16 m half beam + 20 m) meets the circle further along: 36 + 30 off → chord 40·sin.
  area.chart.bridges = [{ name: 'Test bridge', foundations: [[mid.e + 66, mid.n + 420]] }];
  near(lookAhead(area, own, { cog: 0, sog: 6, safetyContour: 10, minutes: 2 }).dist, 420 - Math.sqrt(40 ** 2 - 30 ** 2), 1e-6, 'oblique');
  area.chart.bridges = [{ name: 'Test bridge', foundations: [[mid.e + 76.5, mid.n + 420]] }];
  assert.equal(lookAhead(area, own, { cog: 0, sog: 6, safetyContour: 10, minutes: 2 }), null, 'clear to the side');
});

test('a foundation against a band wider than the turn, and against a leg of no length', () => {
  // A 100 m radius turn (sweeping the quarter north-west of its centre) with a 500 m band either side:
  // the band reaches the centre and stops there.
  const r = buildRoute([{ e: 0, n: 0 }, { e: 0, n: 2000, radiusM: 100 }, { e: 2000, n: 2000 }]);
  const turn = r.elements.find((el) => el.type !== 'leg');
  const c = turn.turn.centre, k = Math.SQRT1_2;
  near(bandGap(turn, { e: c.e + 250 * k, n: c.n - 250 * k }, 500), 250, 1e-6, 'south-east of the centre: 250 m out');
  assert.equal(bandGap(turn, { e: c.e - 250 * k, n: c.n + 250 * k }, 500), 0, 'north-west: inside');
  // Two waypoints in the same place: that leg is only its waypoint, not every tower everywhere.
  const dup = buildRoute([{ e: 0, n: 0 }, { e: 0, n: 0 }, { e: 0, n: 1000 }]);
  const zero = dup.elements.find((el) => el.type === 'leg' && !(el.length > 0));
  assert.equal(bandGap(zero, { e: 3000, n: 4000 }, 60), 5000);
  const area = load('canakkale');
  area.chart.bridges = [{ name: 'Far bridge', foundations: [[5000, 5000]] }];
  assert.deepEqual(checkRoute(dup, area, { safetyContour: 10 }).filter((f) => f.kind === 'tower'), []);
});
