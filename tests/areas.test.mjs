// Areas and the simulation session: geography, traffic placement, current, lanes and the step loop.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea, createAxis, createSampler, AREA_LIST } from '../js/areas/areas.js';
import { createSession, STEP, airDraught } from '../js/sim.js';
import { TOWER_RADIUS } from '../js/chart/geo.js';
import { KN, underKeel } from '../js/colreg/sim-core.js';
import { OWN_SHIPS } from '../js/fleet.js';
import { LOADINGS } from '../js/keel.js';

function load(id, patch = {}) {
  const chart = { ...JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url))), ...patch };
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const istanbul = load('istanbul');
const canakkale = load('canakkale');
const gibraltar = load('gibraltar');
const singapore = load('singapore');
const dover = load('dover');
const zhoushan = load('zhoushan');
const izmit = load('izmit');

test('the areas are listed and load', () => {
  assert.deepEqual(AREA_LIST.map((a) => a.id), ['med', 'istanbul', 'canakkale', 'gibraltar', 'dover', 'singapore', 'zhoushan', 'izmit', 'suez', 'imazu']);
  assert.equal(gibraltar.scenario.id, 'gibraltar');
  assert.equal(istanbul.scenario.id, 'istanbul');
  assert.equal(canakkale.scenario.id, 'canakkale');
  assert.equal(canakkale.scenario.label, 'Çanakkale Strait');
});

test('sampler interpolates bilinearly and clamps at the edges', () => {
  const s = createSampler({ e0: 0, n0: 0, step: 10, cols: 2, rows: 2, scale: 0.1 }, new Int16Array([0, 100, 200, 300]));
  assert.equal(s(5, 5), 15);
  assert.equal(s(-50, -50), 0);
  assert.ok(Math.abs(s(500, 500) - 30) < 0.01);
});

test('Istanbul geography: landmarks on land, the strait navigable end to end', () => {
  const P = istanbul.projection, d = (lat, lon) => istanbul.depthAt(...P.toEN(lat, lon));
  // Land: Çamlıca Hill (Asia), Beyazıt (historic peninsula), Rumelihisarı fortress.
  for (const [lat, lon, name] of [[41.0273, 29.0687, 'Çamlıca'], [41.0106, 28.9640, 'Beyazıt'], [41.0855, 29.0565, 'Rumelihisarı']]) {
    assert.ok(d(lat, lon) < 0, `${name} is land`);
  }
  // Water: off Kız Kulesi, mid-channel at Bebek, the northern entrance.
  for (const [lat, lon, name] of [[41.0185, 29.0040, 'Kız Kulesi'], [41.0770, 29.0520, 'Bebek'], [41.2300, 29.1300, 'northern entrance']]) {
    assert.ok(d(lat, lon) > 20, `${name} is deep water (${d(lat, lon).toFixed(1)} m)`);
  }
  // The axis is the strait (33–35 km) and stays in water deeper than a large ship's draught.
  const ax = istanbul.scenario.axis;
  assert.ok(ax.length > 32000 && ax.length < 36000, `axis ${ax.length} m`);
  for (let s = 0; s <= ax.length; s += 250) {
    const p = ax.at(s);
    assert.ok(istanbul.depthAt(p.e, p.n) > 15, `axis at ${s} m: ${istanbul.depthAt(p.e, p.n).toFixed(1)} m`);
  }
  // Narrowest near Rumelihisarı: about 700 m between the shores.
  const narrow = Math.min(...ax.points.map((p) => p[2]));
  assert.ok(narrow > 250 && narrow < 450, `narrowest half-width ${narrow}`);
});

test('Çanakkale geography: towns on land, the strait navigable end to end, the bridge clear above', () => {
  const P = canakkale.projection, d = (lat, lon) => canakkale.depthAt(...P.toEN(lat, lon));
  for (const [lat, lon, name] of [[40.146, 26.412, 'Çanakkale'], [40.185, 26.350, 'Eceabat'], [40.1475, 26.376, 'Kilitbahir'], [40.343, 26.690, 'Lapseki']]) {
    assert.ok(d(lat, lon) < 0, `${name} is land`);
  }
  for (const [lat, lon, name] of [[40.150, 26.389, 'the Narrows'], [40.200, 26.395, 'off Nara Burnu'], [40.025, 26.200, 'the Aegean entrance'], [40.390, 26.700, 'off Gelibolu']]) {
    assert.ok(d(lat, lon) > 30, `${name} is deep water (${d(lat, lon).toFixed(1)} m)`);
  }
  // The axis runs the whole strait (63–69 km) in deep water; narrowest in the Narrows, about 1.4 km between the shores.
  const ax = canakkale.scenario.axis;
  assert.ok(ax.length > 63000 && ax.length < 69000, `axis ${ax.length} m`);
  for (let s = 0; s <= ax.length; s += 250) {
    const p = ax.at(s);
    assert.ok(canakkale.depthAt(p.e, p.n) > 25, `axis at ${s} m: ${canakkale.depthAt(p.e, p.n).toFixed(1)} m`);
  }
  const narrow = Math.min(...ax.points.map((p) => p[2]));
  assert.ok(narrow > 550 && narrow < 850, `narrowest half-width ${narrow}`);
  const narrowAt = ax.at(ax.points.findIndex((p) => p[2] === narrow) * (ax.length / (ax.points.length - 1)));
  const [lat] = P.toLatLon(narrowAt.e, narrowAt.n);
  assert.ok(lat > 40.13 && lat < 40.21, `narrowest at ${lat.toFixed(3)}° N, the Narrows or Nara Burnu`);
  // The 1915 Çanakkale Bridge: a fixed span 70 m clear above the water.
  assert.equal(canakkale.chart.bridges.length, 1);
  const bridge = canakkale.chart.bridges[0];
  assert.equal(bridge.clearance, 70);
  assert.equal(bridge.opening, false);
  let k = 0;
  while (k < bridge.line.length && canakkale.depthAt(bridge.line[k], bridge.line[k + 1]) < 40) k += 2;
  assert.ok(k < bridge.line.length, 'the bridge spans deep water');
  // Every own ship in every loading has less air draught than the span's clearance.
  for (const ship of Object.keys(OWN_SHIPS)) {
    for (const loading of Object.keys(LOADINGS)) {
      const air = airDraught(createSession(canakkale, { seed: 2, density: 'light', ship, loading }).own.spec);
      assert.ok(air < bridge.clearance, `${ship} ${loading}: air draught ${air.toFixed(1)} m`);
    }
  }
  // Sailing up the strait across the span (past the passage end, so the end is lifted here): no
  // strike at 70 m, a strike with the clearance lowered.
  const cross = (area) => {
    area.scenario.done = () => false;
    const s = createSession(area, { seed: 2, density: 'light', ship: 'container', loading: 'ballast' });
    s.traffic.ships.length = 0;
    const p = area.scenario.axis.at(area.scenario.axis.locate(bridge.line[k], bridge.line[k + 1]).dist);
    for (let d = -400; d <= 400 && !s.result; d += 10) {
      Object.assign(s.own, { e: bridge.line[k] + p.ue * d, n: bridge.line[k + 1] + p.un * d, heading: p.heading, speed: 6 * KN });
      s.step();
    }
    return s.result;
  };
  assert.equal(cross(load('canakkale'))?.kind, undefined, 'no strike under a 70 m span');
  const low = load('canakkale', { bridges: [{ ...bridge, clearance: 30 }] });
  assert.equal(cross(low)?.kind, 'collision', 'a span lower than her air draught is struck');
  // The suspension towers: the published 2023 m main span, standing in the water across the strait; a
  // ship sailing either lane passes between them, and one driven into a foundation has struck it.
  assert.equal(bridge.mainSpan, 2023);
  assert.ok(bridge.towerTop > 300, `tower top ${bridge.towerTop} m`);
  const [t0, t1] = bridge.towers;
  assert.ok(Math.abs(Math.hypot(t1[0] - t0[0], t1[1] - t0[1]) - 2023) < 2, 'towers a main span apart');
  for (const t of bridge.towers) assert.ok(canakkale.depthAt(t[0], t[1]) > 5, 'each tower stands in the water');
  const gap = (t, line) => {
    let best = Infinity;
    for (let q = 0; q + 3 < line.length; q += 2) {
      const [ae, an, be, bn] = line.slice(q, q + 4), de = be - ae, dn = bn - an, L = de * de + dn * dn;
      const u = Math.max(0, Math.min(1, ((t[0] - ae) * de + (t[1] - an) * dn) / (L || 1)));
      best = Math.min(best, Math.hypot(t[0] - ae - u * de, t[1] - an - u * dn));
    }
    return best;
  };
  // Both towers stand in the water: both are foundations; the lanes keep 350 m off their edges.
  assert.deepEqual(bridge.foundations, bridge.towers);
  for (const lane of canakkale.chart.tss.lanes) {
    for (const t of bridge.towers) assert.ok(gap(t, lane.line) - TOWER_RADIUS >= 350, `${lane.direction} lane ${gap(t, lane.line).toFixed(0)} m off a tower`);
  }
  // Near misses: the hull as a capsule. Bow-on, a stem 5 m clear passes and 5 m in strikes; beam-on the same.
  const pose = (dist, along) => {
    const area = load('canakkale');
    area.scenario.done = () => false;
    const s = createSession(area, { seed: 2, density: 'light', ship: 'container', loading: 'ballast' });
    s.traffic.ships.length = 0;
    const { L, B } = s.own.spec;
    // Heading north towards the tower (bow-on) or heading east with the tower to port (beam-on).
    const c = along ? { e: t0[0], n: t0[1] - (TOWER_RADIUS + dist + L / 2), heading: 0 } : { e: t0[0], n: t0[1] - (TOWER_RADIUS + dist + B / 2), heading: 90 };
    Object.assign(s.own, c, { speed: 0.01 });
    s.step();
    return s.result?.kind;
  };
  assert.equal(pose(5, true), undefined, 'bow 5 m clear');
  assert.equal(pose(-5, true), 'collision', 'bow 5 m into the foundation');
  assert.equal(pose(5, false), undefined, 'side 5 m clear');
  assert.equal(pose(-5, false), 'collision', 'side 5 m into the foundation');
  const ram = (() => {
    const area = load('canakkale');
    area.scenario.done = () => false;
    const s = createSession(area, { seed: 2, density: 'light', ship: 'container', loading: 'ballast' });
    s.traffic.ships.length = 0;
    const p = area.scenario.axis.at(area.scenario.axis.locate(t0[0], t0[1]).dist);
    for (let d = -600; d <= 600 && !s.result; d += 10) {
      Object.assign(s.own, { e: t0[0] + p.ue * d, n: t0[1] + p.un * d, heading: p.heading, speed: 6 * KN });
      s.step();
    }
    return s.result;
  })();
  assert.equal(ram?.kind, 'collision');
  assert.match(ram.text, /Struck a tower of 1915 Çanakkale Köprüsü/);
  // The scheme is the exercise's, not the charted one, and the chart says so.
  assert.equal(canakkale.chart.tss.source, 'exercise');
  assert.match(canakkale.chart.notice, /exercise's.*not the charted one.*Not for navigation/);
});

test('Çanakkale current sets south-west out of the strait, strongest in the Narrows', () => {
  const sc = canakkale.scenario, ax = sc.axis;
  const at = (s) => { const p = ax.at(s), [ce, cn] = sc.current(p.e, p.n); return { kn: Math.hypot(ce, cn) / KN, along: (ce * p.ue + cn * p.un) / KN }; };
  const narrowS = ax.points.reduce((best, pt, i) => (pt[2] < ax.points[best][2] ? i : best), 0) * (ax.length / (ax.points.length - 1));
  assert.ok(at(narrowS).along < -3, `sets against northbound travel in the Narrows: ${at(narrowS).along.toFixed(2)} kn`);
  assert.ok(at(narrowS).kn <= 3.5 + 1e-9);
  for (let s = 2000; s < ax.length - 2000; s += 2000) assert.ok(at(s).along < -0.9 && at(s).kn <= 3.5 + 1e-9, `${s} m: ${at(s).along.toFixed(2)} kn`);
  // The exercise's passage starts 10 km below the Narrows and ends past Nara Burnu.
  const own = createSession(canakkale, { seed: 4 }).own, p = ax.locate(own.e, own.n);
  assert.ok(Math.abs(p.dist - 14000) < 50 && p.lateral > 0, `starts at ${p.dist.toFixed(0)} m, ${p.lateral.toFixed(0)} m right of the axis`);
  assert.equal(sc.done({ ...ax.at(37000) }), false);
  assert.equal(sc.done({ ...ax.at(38500) }), true);
});

test('axis helpers: locate inverts at and lanes keep to the right of travel', () => {
  const ax = istanbul.scenario.axis;
  const p = ax.at(15000);
  const off = 150;
  const q = ax.locate(p.e + p.un * off, p.n - p.ue * off);
  assert.ok(Math.abs(q.dist - 15000) < 30 && Math.abs(q.lateral - off) < 5, JSON.stringify(q));
  const north = ax.lane(0.45, true);
  const mid = north[Math.floor(north.length / 2)];
  assert.ok(ax.locate(...mid).lateral > 0, 'northbound lane is east of the axis (starboard side)');
  const straight = createAxis([[0, 0, 500], [0, 1000, 500], [0, 2000, 500]]);
  assert.equal(straight.length, 2000);
  assert.ok(Math.abs(straight.locate(100, 500).lateral - 100) < 1e-9);
});

test('Istanbul current sets south, strongest in the narrows, slack beyond the entrances', () => {
  const sc = istanbul.scenario, ax = sc.axis;
  const knAt = (s, lat = 0) => {
    const p = ax.at(s);
    const [ce, cn] = sc.current(p.e + p.un * lat, p.n - p.ue * lat);
    return { kn: Math.hypot(ce, cn) / KN, along: (ce * p.ue + cn * p.un) / KN };
  };
  const narrowS = ax.points.reduce((best, pt, i) => (pt[2] < ax.points[best][2] ? i : best), 0) * (ax.length / (ax.points.length - 1));
  const narrows = knAt(narrowS);
  assert.ok(narrows.along < -2.5, `sets against northbound travel in the narrows: ${narrows.along.toFixed(2)} kn`);
  assert.ok(narrows.kn <= 3.8 + 1e-9);
  assert.ok(knAt(narrowS, 300).kn < narrows.kn, 'slacker towards the bank');
  const [oe, on] = sc.current(ax.at(0).e - 6000, ax.at(0).n - 6000);
  assert.equal(Math.hypot(oe, on), 0, 'no current well out in the Sea of Marmara');
  // Along the axis carried on beyond the southern entrance, the current fades out over 2.5 km.
  const p0 = ax.at(0), beyond = (x) => Math.hypot(...sc.current(p0.e - p0.ue * x, p0.n - p0.un * x)) / KN;
  assert.ok(beyond(0) > beyond(1250) && beyond(1250) > 0, `${beyond(0)} > ${beyond(1250)} > 0`);
  assert.equal(beyond(3000), 0);
  assert.ok(ax.locate(p0.e - p0.ue * 1000, p0.n - p0.un * 1000).dist < -990, 'distance runs negative before the start');
});

// Mid-way along the lane line's k-th segment (not at a vertex, where a sharp turn would leave two headings).
const onLine = (line, k) => {
  const e = (line[2 * k] + line[2 * k + 2]) / 2, n = (line[2 * k + 1] + line[2 * k + 3]) / 2, heading = (Math.atan2(line[2 * k + 2] - e, line[2 * k + 3] - n) * 180 / Math.PI + 360) % 360;
  return { e, n, heading };
};

test('Gibraltar: eastbound from the Atlantic in the scheme with the east-going current, across the ferries', () => {
  const sc = gibraltar.scenario, ax = sc.axis;
  const P = (lat, lon) => [(lon - gibraltar.chart.origin.lon) * 60 * 1852 * Math.cos(gibraltar.chart.origin.lat * Math.PI / 180), (lat - gibraltar.chart.origin.lat) * 60 * 1852];
  // The charted scheme, its lanes named by the way they run.
  assert.notEqual(gibraltar.chart.tss.source, 'exercise');
  assert.deepEqual(sc.tss.lanes.map((l) => [l.direction, l.bound]).sort(), [['north', 'eastbound'], ['south', 'westbound']]);
  const east = sc.tss.lanes.find((l) => l.bound === 'eastbound').line;
  assert.ok(east.at(-2) > east[0], 'the eastbound lane runs east');
  // She starts west of the GIBREP meridian (005°58′W) heading into the eastbound lane, the current behind her.
  const s = createSession(gibraltar, { seed: 3 }), own = s.own;
  assert.ok(own.e < P(36, -(5 + 58 / 60))[0], `starts at e ${own.e.toFixed(0)}`);
  assert.ok(own.heading > 30 && own.heading < 90, `heading ${own.heading.toFixed(1)}`);
  assert.ok(gibraltar.depthAt(own.e, own.n) > 100, 'in deep water');
  for (let d = 5000; d < ax.length - 5000; d += 5000) {
    const p = ax.at(d), [ce, cn] = sc.current(p.e, p.n);
    assert.ok(ce > 0.5 * KN && Math.hypot(ce, cn) <= 2.6 * KN + 1e-9, `${d} m: ${(ce / KN).toFixed(2)} kn east`);
  }
  // Rule 10 in a wide strait, not Rule 9's narrow channel.
  assert.equal(sc.narrow, false);
  // High-speed craft on two of the crossings, the ro-pax on the third; anchored ships in the anchorages.
  const heavy = createSession(gibraltar, { seed: 5, density: 'heavy' }).traffic.ships;
  const hsc = heavy.filter((t) => t.hsc);
  assert.equal(hsc.length, 2);
  assert.ok(hsc.every((t) => t.cruiseSpeed / KN >= 30 && t.spec.L >= 80), 'HSC at 30 kn and more');
  assert.equal(heavy.filter((t) => t.spec.type === 'ferry' && !t.hsc).length, 1);
  assert.ok(heavy.filter((t) => t.status === 'anchored').length >= 10, 'anchored ships');
  assert.equal(gibraltar.chart.anchorages.filter((a) => a.exercise).length, 3);
  // Done once clear of Europa Point, past the scheme's eastern end.
  assert.equal(sc.done({ ...ax.at(ax.locate(...P(36.0, -5.40)).dist) }), false);
  assert.equal(sc.done({ ...ax.at(ax.locate(...P(36.0, -5.34)).dist) }), true);
});

test('Dover: south-west in the south-west-going lane, across the ferries, with the tide', () => {
  const sc = dover.scenario, ax = sc.axis, o = dover.chart.origin;
  const P = (lat, lon) => [(lon - o.lon) * 60 * 1852 * Math.cos(o.lat * Math.PI / 180), (lat - o.lat) * 60 * 1852];
  // The charted scheme: the main lanes named by the way they run, the inshore lanes kept as local.
  assert.notEqual(dover.chart.tss.source, 'exercise');
  assert.deepEqual(sc.tss.lanes.filter((l) => l.direction !== 'local').map((l) => [l.direction, l.bound]).sort(), [['north', 'south-west-bound'], ['south', 'north-east-bound']]);
  const sw = sc.tss.lanes.find((l) => l.bound === 'south-west-bound').line;
  assert.ok(sw.at(-2) < sw[0] && sw.at(-1) < sw[1], 'the south-west-bound lane runs south-west');
  // She starts just outside the CALDOVREP line (North Foreland to the French–Belgian border), heading south-west.
  const s = createSession(dover, { seed: 3 }), own = s.own;
  const [ae, an] = P(51 + 23 / 60, 1 + 27 / 60), [be, bn] = P(51 + 5 / 60, 2 + 33 / 60);
  assert.ok((be - ae) * (own.n - an) - (bn - an) * (own.e - ae) > 0, 'north-east of the line');
  assert.ok(own.heading > 195 && own.heading < 235, `heading ${own.heading.toFixed(1)}`);
  assert.ok(dover.depthAt(own.e, own.n) > 25, 'in deep water');
  // The Varne keeps its shoal (EMODnet's, not the shore taper's).
  assert.ok(dover.depthAt(...P(50.976, 1.343)) < 8, 'the Varne');
  // The tide: springs or neaps from the seed, a stream that turns, the height of tide under her keel.
  assert.ok(s.tide && ['springs', 'neaps'].includes(s.tide.range));
  const one = (t) => { s.tideClock.t = t; return s.own.env.current(own.e, own.n); };
  const hw = s.tide.hwS;
  const [fe, fn] = one(hw + 2 * 3600), [ee, en] = one(hw - 4 * 3600);
  assert.ok(fe > 0 && fn > 0, 'north-east-going at HW +2');
  assert.ok(ee < 0 && en < 0, 'south-west-going at HW −4');
  assert.ok(Math.hypot(ee, en) <= 2.9 * KN + 1e-9);
  s.tideClock.t = 0;
  assert.equal(sc.narrow, false);
  // Two ro-pax crossings (Dover–Calais, Dover–Dunkirk), the busiest scheme, the Downs.
  const heavy = createSession(dover, { seed: 5, density: 'heavy' }).traffic.ships;
  const ferries = heavy.filter((t) => t.spec.type === 'ferry');
  assert.equal(ferries.length, 2);
  assert.ok(ferries.every((t) => t.spec.L >= 180 && !t.hsc), 'ro-pax ferries');
  assert.ok(heavy.filter((t) => t.routeKey?.startsWith('lane')).length >= 14, 'lane ships');
  assert.ok(heavy.some((t) => t.status === 'anchored'), 'ships in the Downs');
  // Lane ships pass either side of the Varne, never over it.
  for (const t of heavy.filter((x) => x.routeKey === 'lane1')) {
    for (const [e, n] of t.route) assert.ok(dover.depthAt(e, n) > 12, `${t.name} at ${e.toFixed(0)},${n.toFixed(0)}`);
  }
  // Done south-west of the Varne, not before.
  assert.equal(sc.done({ ...ax.at(ax.locate(...P(51.0, 1.42)).dist) }), false);
  assert.equal(sc.done({ ...ax.at(ax.locate(...P(50.90, 1.22)).dist) }), true);
});

test('Zhoushan: north on the coastal route through collision warning zone 19, among the fishing fleet', () => {
  const sc = zhoushan.scenario, ax = sc.axis, o = zhoushan.chart.origin;
  const P = (lat, lon) => [(lon - o.lon) * 60 * 1852 * Math.cos(o.lat * Math.PI / 180), (lat - o.lat) * 60 * 1852];
  // China MSA's three collision warning zones, charted; zone 19 a circle of 5.5 NM.
  assert.deepEqual(zhoushan.chart.cautions.map((c) => c.name.match(/zone (\d+)/)[1]), ['17', '18', '19']);
  const z19 = zhoushan.chart.cautions[2].ring, [ce, cn] = zhoushan.projection.toEN(30 + 9 / 60 + 57.2 / 3600, 123 + 22.3 / 3600);
  for (let k = 0; k < z19.length; k += 2) assert.ok(Math.abs(Math.hypot(z19[k] - ce, z19[k + 1] - cn) - 5.5 * 1852) < 2);
  assert.equal(zhoushan.chart.mid, 412);
  assert.equal(sc.narrow, false);
  // She starts south of zone 19, heading north in deep water.
  const s = createSession(zhoushan, { seed: 3 }), own = s.own;
  assert.ok(Math.hypot(own.e - ce, own.n - cn) > 5.5 * 1852, 'outside zone 19');
  assert.ok(own.n < cn);
  assert.ok(own.heading < 10 || own.heading > 350, `heading ${own.heading.toFixed(1)}`);
  assert.ok(zhoushan.depthAt(own.e, own.n) > 30, 'in deep water');
  // Done north of zone 19, not before.
  assert.equal(sc.done({ ...ax.at(ax.locate(...P(30.30, 123.0)).dist) }), false);
  assert.equal(sc.done({ ...ax.at(ax.locate(...P(30.36, 123.0)).dist) }), true);
  // The fleet: pairs 200 m abeam, single trawlers, drift-netters lying to their nets, all holding on;
  // the nearest in the traffic, the rest on their tracks (js/fleet-agents.js).
  const heavy = createSession(zhoushan, { seed: 5, density: 'heavy' });
  const fleet = [...heavy.traffic.ships.filter((t) => t.fleet), ...heavy.agents.visible];
  assert.ok(heavy.traffic.ships.some((t) => t.fleet), 'some in the traffic');
  assert.ok(fleet.length >= 100, `${fleet.length} fleet vessels`);
  for (const t of fleet) {
    assert.match(t.spec.name, /^ZHE[A-Z]+YU \d{5}$/);
    assert.ok(t.holdsCourse && t.gear, t.spec.name);
    assert.ok(['trawling', 'fishing'].includes(t.status), t.status);
    assert.ok(zhoushan.depthAt(t.e, t.n) >= 12, `${t.spec.name} in ${zhoushan.depthAt(t.e, t.n).toFixed(1)} m`);
  }
  const pairs = fleet.filter((t) => t.pair);
  assert.ok(pairs.length >= 20 && pairs.length % 2 === 0, `${pairs.length} in pairs`);
  for (const t of pairs) {
    const m = fleet.find((x) => x.id === t.pair);
    assert.equal(m.pair, t.id);
    assert.ok(Math.abs(Math.hypot(t.e - m.e, t.n - m.n) - 200) < 15, 'pair 200 m apart');
  }
  const netters = fleet.filter((t) => t.gear.kind === 'nets');
  assert.ok(netters.length >= 5 && netters.every((t) => t.speed === 0 && t.gear.length >= 900));
  // Stopped with her gear out over 150 m: Rule 26(c)(ii), no making-way lights.
  assert.ok(netters.every((t) => t.entryId === 'fishing-other-gear-150m'));
  // They lie to their nets: still there, stopped and in place, two minutes on.
  const lying = createSession(zhoushan, { seed: 5, density: 'heavy' });
  const at = lying.traffic.ships.filter((t) => t.fleet && t.gear.kind === 'nets').map((t) => [t, t.e, t.n]);
  for (let i = 0; i < 480; i++) lying.step();
  for (const [t, e, n] of at) {
    assert.ok(lying.traffic.ships.includes(t) && t.alive !== false, `${t.spec.name} still lying to her nets`);
    assert.ok(t.speed < 0.05 && Math.hypot(t.e - e, t.n - n) < 5, `${t.spec.name} stopped`);
  }
  // Her own way clear at the start: no fleet vessel within 900 m.
  assert.ok(fleet.every((t) => Math.hypot(t.e - heavy.own.e, t.n - heavy.own.n) > 900));
  // On AIS under China's MID (412), but not all of them: some fishing vessels carry no transponder.
  for (let i = 0; i < 20; i++) heavy.step();
  const names = new Set(fleet.map((t) => t.spec.name.toUpperCase()));
  const seen = heavy.aisTargets().filter((x) => names.has(x.static.name));
  assert.ok(seen.length > 0 && seen.length < fleet.length, `${seen.length} of ${fleet.length} on AIS`);
  assert.ok(seen.every((x) => String(x.mmsi).startsWith('412')), 'Chinese MMSIs');
});

test('Singapore: eastbound through the Phillip Channel against the west-going stream, across the Batam ferries', () => {
  const sc = singapore.scenario, ax = sc.axis, o = singapore.chart.origin;
  const P = (lat, lon) => [(lon - o.lon) * 60 * 1852 * Math.cos(o.lat * Math.PI / 180), (lat - o.lat) * 60 * 1852];
  // The charted scheme: its through lanes named by the way they run, the port's approach lanes kept as local.
  assert.notEqual(singapore.chart.tss.source, 'exercise');
  assert.deepEqual(sc.tss.lanes.filter((l) => l.direction !== 'local').map((l) => [l.direction, l.bound]).sort(), [['north', 'eastbound'], ['south', 'westbound']]);
  assert.ok(sc.tss.lanes.some((l) => l.direction === 'local'));
  const east = sc.tss.lanes.find((l) => l.bound === 'eastbound').line;
  assert.ok(east.at(-2) > east[0], 'the eastbound lane runs east');
  // The modelled floor: the main lanes are at least 23 m deep at their centre lines.
  for (const l of sc.tss.lanes.filter((x) => x.direction !== 'local')) {
    for (let k = 0; k < l.line.length; k += 2) assert.ok(singapore.depthAt(l.line[k], l.line[k + 1]) >= 22.5, `lane ${l.direction} point ${k / 2}`);
  }
  // She starts in the eastbound lane in STRAITREP's sector 7, west of the Phillip Channel, with the stream against her.
  const s = createSession(singapore, { seed: 3 }), own = s.own;
  assert.ok(own.e < P(1.15, 103 + 44.5 / 60)[0], `starts at e ${own.e.toFixed(0)}`);
  assert.ok(own.heading > 100 && own.heading < 140, `heading ${own.heading.toFixed(1)}`);
  assert.ok(singapore.depthAt(own.e, own.n) > 22, 'in deep water');
  for (let d = 5000; d < ax.length - 5000; d += 5000) {
    const p = ax.at(d), [ce, cn] = sc.current(p.e, p.n);
    assert.ok(ce < -0.3 * KN && Math.hypot(ce, cn) <= 2.5 * KN + 1e-9, `${d} m: ${(ce / KN).toFixed(2)} kn east`);
  }
  assert.ok(Math.hypot(...sc.current(own.e, own.n)) > 0.5 * KN, 'the stream reaches her lane');
  assert.equal(sc.narrow, false);
  // Three high-speed craft of 35 to 45 m across the scheme, a busy scheme and full anchorages.
  const heavy = createSession(singapore, { seed: 5, density: 'heavy' }).traffic.ships;
  const hsc = heavy.filter((t) => t.hsc);
  assert.equal(hsc.length, 3);
  assert.ok(hsc.every((t) => t.cruiseSpeed / KN >= 24 && t.spec.L >= 35 && t.spec.L <= 45), 'HSC of 35 to 45 m at 24 kn and more');
  assert.ok(heavy.filter((t) => t.routeKey?.startsWith('lane')).length >= 10, 'lane ships');
  assert.ok(heavy.filter((t) => t.status === 'anchored').length >= 14, 'anchored ships');
  // Done past 104°02.1′E, not before.
  assert.equal(sc.done({ ...ax.at(ax.locate(...P(1.24, 104.0)).dist) }), false);
  assert.equal(sc.done({ ...ax.at(ax.locate(...P(1.25, 104.06)).dist) }), true);
});

for (const area of [istanbul, canakkale, gibraltar, dover, singapore, zhoushan]) {
  test(`${area.id}: lane warnings follow the scheme`, () => {
    const sc = area.scenario;
    for (const dir of ['north', 'south']) {
      const line = sc.tss.lanes.find((l) => l.direction === dir).line;
      for (let k = 2; k < line.length / 2 - 2; k += 3) {
        const p = onLine(line, k);
        assert.deepEqual(sc.warnings(p), [], `${dir} lane point ${k} with the flow`);
        assert.equal(sc.warnings({ ...p, heading: (p.heading + 180) % 360 })[0]?.id, 'lane', `${dir} lane point ${k} against the flow`);
      }
    }
  });

  test(`${area.id}: lane traffic keeps to the lanes`, () => {
    const sc = area.scenario;
    for (const [dir, other] of [['north', 'south'], ['south', 'north']]) {
      for (const off of [-90, 0, 90]) {
        const r = sc.chartLane(dir, off);
        for (let k = 1; k < r.length; k++) {
          const [a, b] = [r[k - 1], r[k]], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
          for (let d = 0; d <= L; d += 20) assert.ok(area.depthAt(a[0] + (b[0] - a[0]) * d / L, a[1] + (b[1] - a[1]) * d / L) >= 13.9, `${dir} ${off}: leg ${k} crosses shoal water or land`);
        }
      }
      const route = sc.chartLane(dir, 0);
      assert.ok(route.length > 80, `${dir}: ${route.length} points`);
      // Inside the scheme every point is nearer its own lane line than the opposite one.
      const own = sc.tss.lanes.find((l) => l.direction === dir).line, opp = sc.tss.lanes.find((l) => l.direction === other).line;
      const near = (line, e, n) => { let d = Infinity; for (let k = 0; k < line.length; k += 2) d = Math.min(d, Math.hypot(line[k] - e, line[k + 1] - n)); return d; };
      const inside = route.filter(([e, n]) => near(own, e, n) < 600);
      assert.ok(inside.every(([e, n]) => near(own, e, n) <= near(opp, e, n) + 50), `${dir} lane route strays to the other lane`);
    }
  });

  test(`${area.id}: the ferries keep to their timetable from the start of a run, however far off their crossings`, () => {
    const s = createSession(area, { seed: 3 });
    const ferries = s.traffic.ships.filter((t) => t.ferry), sailed = new Set();
    while (s.time < 600 && !s.result) {
      s.step();
      for (const f of ferries) if (f.speed > 1) sailed.add(f.id);
    }
    assert.ok(s.time > 100, `the run goes on (${s.result?.kind} at ${s.time} s)`);
    for (const f of ferries) {
      assert.ok(s.traffic.ships.includes(f), `${f.spec.name} is still on her crossing`);
      assert.ok(sailed.has(f.id), `${f.spec.name} sailed`);
    }
  });

  test(`${area.id}: ferries cross in water deep enough all the way and start afloat`, () => {
    const sc = area.scenario;
    assert.ok(sc.ferryRoutes.length >= ({ istanbul: 4, dover: 2, zhoushan: 0 }[area.id] ?? 3), `${sc.ferryRoutes.length} routes`);
    for (const route of sc.ferryRoutes) {
      for (const [e, n] of [route[0], route[route.length - 1]]) {
        for (let y = -50; y <= 50; y += 5) for (let x = -50; x <= 50; x += 5) {
          if (x * x + y * y <= 2500) assert.ok(area.depthAt(e + x, n + y) >= 6.9, `pier berth shoal ${x},${y}`);
        }
      }
      for (let k = 1; k < route.length; k++) {
        const [a, b] = [route[k - 1], route[k]], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
        for (let d = 0; d <= L; d += 20) {
          const t = d / L;
          assert.ok(area.depthAt(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) >= 6.5, 'ferry leg over shoal water or land');
        }
      }
    }
    for (const seed of [0, 11, 23]) {
      const s = createSession(area, { seed, density: 'heavy' });
      for (const f of s.traffic.ships.filter((t) => t.ferry)) {
        assert.ok(underKeel(f, (e, n) => area.sample(e, n)).ukc > 0, `seed ${seed}: ${f.spec.name} starts aground`);
      }
    }
  });
}

test('Istanbul separation zones and line are charted; the exercise guide is named', () => {
  const sc = istanbul.scenario;
  // A point on the charted separation line, where the strait's centre axis is far away.
  const zone = sc.warnings({ e: -134, n: 5296, heading: 0 })[0];
  assert.equal(zone?.id, 'zone');
  assert.match(zone.text, /exercise guide: 40 m either side of the charted separation line/);
  // Inside the charted southern separation zone, far from both lane lines.
  assert.equal(sc.warnings({ e: -6990, n: -15738, heading: 0 })[0]?.id, 'zone');
});

test('Çanakkale: the exercise\'s separation line is the axis, and the warning says whose it is', () => {
  const sc = canakkale.scenario, p = sc.axis.at(30000);
  const zone = sc.warnings({ e: p.e + p.un * 20, n: p.n - p.ue * 20, heading: p.heading })[0];
  assert.equal(zone?.id, 'zone');
  assert.match(zone.text, /exercise guide: 40 m either side of the exercise's separation line/);
  // Inside the strait the lanes are divided by a line, not a zone, as in the regulation's scheme.
  assert.equal(sc.tss.zones.length, 0);
  assert.equal(sc.tss.lines.length, 1);
  // Keep to starboard: the northbound lane lies right of the axis (looking north), the southbound left,
  // and the lane routes the traffic and the plan follow stay on the chart.
  const side = (line) => {
    const s = new Set();
    for (let k = 0; k < line.length; k += 2) s.add(Math.sign(sc.axis.locate(line[k], line[k + 1]).lateral));
    return [...s];
  };
  assert.deepEqual(side(sc.tss.lanes.find((l) => l.direction === 'north').line), [1]);
  assert.deepEqual(side(sc.tss.lanes.find((l) => l.direction === 'south').line), [-1]);
  const b = canakkale.chart.bounds;
  for (const dir of ['north', 'south']) {
    for (const off of [-90, 0, 90]) {
      const off_ = sc.chartLane(dir, off).filter(([e, n]) => e < b.e0 || e > b.e1 || n < b.n0 || n > b.n1);
      assert.equal(off_.length, 0, `${dir} lane ${off} m: points off the chart`);
    }
  }
});

test('Çanakkale: the axis keeps to mid-channel, and the Aegean coast is open sea', () => {
  const sc = canakkale.scenario, P = canakkale.projection;
  // Along the reaches the axis lies within 15 % of the width of the middle between the shores,
  // measured square to it.
  let worst = 0;
  for (let d = 2000; d <= 60000; d += 1000) {
    const p = sc.axis.at(d), re = p.un, rn = -p.ue;
    let r = 0, l = 0;
    while (r < 12000 && canakkale.depthAt(p.e + re * r, p.n + rn * r) > 0) r += 25;
    while (l < 12000 && canakkale.depthAt(p.e - re * l, p.n - rn * l) > 0) l += 25;
    worst = Math.max(worst, Math.abs(r - l) / 2 / (r + l));
  }
  // Measured 11.8 % (at km 22): a re-fetch of the OSM coastline may need this looked at again.
  assert.ok(worst < 0.15, `worst off-centre ${(worst * 100).toFixed(1)} % of the width`);
  // Off Kabatepe the open sea deepens away from the beach, not to the strait's 90 m profile.
  const near = canakkale.depthAt(...P.toEN(40.20, 26.255));
  assert.ok(near > 5 && near < 40, `1 km off Kabatepe: ${near} m`);
  // North of Kabatepe and in the Gulf of Saros the open sea follows EMODnet (about 9–17 m and
  // 160 m there), not the strait's profile.
  const north = canakkale.depthAt(...P.toEN(40.24, 26.268));
  assert.ok(north > 5 && north < 30, `1 km off the coast at 40.24 N: ${north} m`);
  const saros = canakkale.depthAt(...P.toEN(40.36, 26.272));
  assert.ok(saros > 120, `2.5 km off the Saros coast: ${saros} m`);
  // Where two OSM coastline ways meet the land side takes both: no bar or island in open water.
  for (const [lat, lon] of [[40.265, 26.218], [40.325, 26.160]]) {
    const d = canakkale.depthAt(...P.toEN(lat, lon));
    assert.ok(d > 20, `${lat} N ${lon} E is open water: ${d} m`);
  }
});

test('render poses stay apart from colreg3d state and stay finite', () => {
  for (const area of [istanbul, canakkale, gibraltar, dover, singapore, zhoushan, izmit]) {
    const s = createSession(area, { seed: 11, density: 'heavy' });
    for (let i = 0; i < 40; i++) s.step();
    for (const ship of [s.own, ...s.traffic.ships]) {
      assert.ok(Number.isFinite(ship.pose0.e) && Number.isFinite(ship.pose0.n) && Number.isFinite(ship.pose0.heading), `${area.id}: ${ship.spec.name}`);
    }
  }
});

test('a closed opening bridge stops the ship; coverage ends at the grid', () => {
  const s = createSession(istanbul, { seed: 2, density: 'light' });
  const galata = istanbul.chart.bridges.find((b) => b.opening);
  assert.ok(airDraught(s.own.spec) > 20);
  Object.assign(s.own, { e: galata.line[0], n: galata.line[1], speed: 2 * KN });
  s.step();
  assert.equal(s.result?.kind, 'collision');
  assert.match(s.result.text, /Struck/);
  assert.equal(istanbul.covers(0, -100000), false);
  assert.equal(istanbul.covers(0, 0), true);
  assert.equal(istanbul.sampleCovered(0, -100000), -100);
  // Off the chart: no depth, no UKC and no grounding on extrapolated land.
  const off = createSession(istanbul, { seed: 2, density: 'light' });
  Object.assign(off.own, { e: -50000, n: 0, speed: 2 * KN });
  off.step();
  assert.equal(off.result, null);
  assert.equal(off.sensors().depth, null);
  assert.equal(off.sensors().ukc, null);
});

for (const area of [istanbul, canakkale, gibraltar, dover, singapore, zhoushan, izmit]) {
  test(`${area.id}: traffic starts afloat and clear of own ship; session steps deterministically`, () => {
    const a = createSession(area, { seed: 11, density: 'heavy' });
    const b = createSession(area, { seed: 11, density: 'heavy' });
    assert.ok(a.traffic.ships.length >= 8, `${a.traffic.ships.length} ships`);
    for (const t of a.traffic.ships) {
      assert.equal(area.scenario.isLand(t.e, t.n), false, `${t.spec.name} on land`);
      assert.ok(Math.hypot(t.e - a.own.e, t.n - a.own.n) > 300, `${t.spec.name} too close at start`);
    }
    assert.ok(area.depthAt(a.own.e, a.own.n) > a.own.spec.T + 5, 'own ship starts with water under the keel');
    for (let i = 0; i < 240; i++) { a.step(); b.step(); }
    assert.equal(a.time, 240 * STEP);
    assert.equal(a.own.e, b.own.e);
    assert.equal(a.traffic.ships.length, b.traffic.ships.length);
    assert.ok(a.own.speed > 3 * KN, 'own ship gathers way');
    assert.ok(a.track.length >= 6);
    const sen = a.sensors();
    for (const k of ['hdg', 'cog', 'sog', 'stw', 'depth']) assert.ok(Number.isFinite(sen[k]), k);
    assert.ok(a.targets().every((t) => Number.isFinite(t.range)));
  });
}

test('advance() runs whole steps at the chosen warp and stops at a result', () => {
  const s = createSession(istanbul, { seed: 3 });
  s.setWarp(2);
  assert.equal(s.advance(0.5), 8);       // 0.5 s × 4 = 2 s = 8 steps
  s.paused = true;
  assert.equal(s.advance(1), 0);
  s.paused = false;
  s.result = { kind: 'success' };
  assert.equal(s.advance(1), 0);
  s.result = null;
  s.setHelm(99);
  assert.equal(s.own.helm, 35);
  s.setTelegraph(9);
  assert.equal(s.own.telegraph, 4);
});

test('grounding ends the session', () => {
  const s = createSession(istanbul, { seed: 5, density: 'light' });
  // Put own ship just off the shore, heading for it at speed.
  const p = s.scenario.axis.at(20000);
  Object.assign(s.own, { e: p.e + p.un * (p.half - 60), n: p.n - p.ue * (p.half - 60), heading: (p.heading + 90) % 360, speed: 8 * KN });
  s.setTelegraph(4);
  for (let i = 0; i < 4 * 240 && !s.result; i++) s.step();
  assert.equal(s.result?.kind, 'grounding');
});

test('istanbul: no phantom land off the southern entrance, and the traffic routes keep every point', () => {
  const P = istanbul.projection;
  // Where two OSM coastline ways meet the land side takes both (this was 0.4 km² of false land).
  for (const [lat, lon] of [[40.993, 28.9845], [40.99, 28.985]]) {
    const d = istanbul.depthAt(...P.toEN(lat, lon));
    assert.ok(d > 15, `${lat} N ${lon} E is open water: ${d} m`);
  }
  for (const dir of ['north', 'south']) {
    const kept = istanbul.scenario.chartLane(dir, 0), all = istanbul.scenario.chartLane(dir, 0, { depth: -1e9 });
    assert.equal(kept.length, all.length, `${dir}bound route points kept`);
    const b = istanbul.chart.bounds;
    const off = kept.filter(([e, n]) => e < b.e0 || e > b.e1 || n < b.n0 || n > b.n1);
    assert.equal(off.length, 0, `${dir}bound route: points off the chart`);
  }
});

test('the Istanbul bridges: towers ashore, no foundation in the water to strike', () => {
  const withTowers = istanbul.chart.bridges.filter((b) => b.towers);
  assert.equal(withTowers.length, 3);
  for (const b of withTowers) assert.equal(b.foundations, undefined, `${b.name}: towers ashore`);
  // A tug in the water right beside a tower ashore has not struck it (the bank is the only obstruction).
  const tug = createSession(load('istanbul'), { seed: 2, density: 'light', ship: 'tug' }).own.spec;
  let tried = 0;
  for (const b of withTowers) {
    for (const [te, tn] of b.towers) {
      for (let a = 0; a < 360 && tried < 12; a += 10) {
        for (let r = TOWER_RADIUS; r < TOWER_RADIUS + tug.B / 2; r += 2) {
          const e = te + Math.sin(a * Math.PI / 180) * r, n = tn + Math.cos(a * Math.PI / 180) * r;
          if (istanbul.depthAt(e, n) < tug.T + 0.3) continue;
          const s = createSession(load('istanbul'), { seed: 2, density: 'light', ship: 'tug' });
          s.traffic.ships.length = 0;
          Object.assign(s.own, { e, n, heading: a, speed: 0.01 });
          s.step();
          tried++;
          assert.ok(!/Struck a tower/.test(s.result?.text ?? ''), `${b.name}: ${s.result?.text}`);
          break;
        }
      }
    }
  }
  assert.ok(tried > 0, 'found water beside a tower');
});

test('a run ended by the passage made is marked so (the voyage log\'s arrival); a person recovered or an anchor is not', () => {
  const area = load('canakkale');
  const s = createSession(area, { seed: 2, density: 'light' });
  s.traffic.ships.length = 0;
  area.scenario.done = () => true;
  s.step();
  assert.equal(s.result?.kind, 'success', s.result?.text);
  assert.equal(s.result.passage, true);
});

test('the ECDIS permanent line: every area\'s chart sources without "not for navigation"', async () => {
  const { chartSources } = await import('../js/ecdis.js');
  const { readdirSync, readFileSync } = await import('node:fs');
  const dir = new URL('../data/areas/', import.meta.url);
  let n = 0;
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json') && x !== 'previews.json')) {
    const j = JSON.parse(readFileSync(new URL(f, dir), 'utf8')), notice = j.chart?.notice ?? j.notice;
    if (!notice) continue;
    const line = chartSources(notice);
    assert.ok(!/not for navigation/i.test(line) && /OpenStreetMap/.test(line) && /\.$/.test(line), `${f}: ${line}`);
    n++;
  }
  assert.ok(n >= 6, `areas: ${n}`);
  assert.equal(chartSources('Lights from OpenStreetMap. Approximate — not for navigation.'), 'Lights from OpenStreetMap. Approximate.');
});
