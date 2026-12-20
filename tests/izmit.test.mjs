// The Gulf of Izmit: its chart, the Osmangazi Bridge, the passages' plans and the traffic.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea, AREA_LIST } from '../js/areas/areas.js';
import { izmitPassageId, IZMIT_PASSAGES, IZMIT_NOTES } from '../js/areas/izmit.js';
import { createSession, airDraught } from '../js/sim.js';
import { laneRoute, checkRoute } from '../js/route.js';
import { TOWER_RADIUS } from '../js/chart/geo.js';
import { KN, underKeel } from '../js/colreg/sim-core.js';
import { OWN_SHIPS } from '../js/fleet.js';
import { LOADINGS } from '../js/keel.js';
import { staticData } from '../js/ais.js';
import { briefing } from '../js/exercise.js';

function load(patch = {}) {
  const chart = { ...JSON.parse(readFileSync(new URL('../data/areas/izmit.json', import.meta.url))), ...patch };
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const izmit = load();
const chart = izmit.chart, P = izmit.projection;
const bridge = chart.bridges.find((b) => b.name === 'Osmangazi Köprüsü');
const levels = Object.keys(chart.contours).map(Number).sort((a, b) => a - b);
// The safety contour for her draught: the shallowest charted one at least 2 m deeper (her UKC guide).
const contourFor = (T) => levels.find((l) => l >= T + 2) ?? levels.at(-1);
/** Where segment a–b crosses c–d (0..1 along a–b), or null. */
function cross([ax, ay], [bx, by], [cx, cy], [dx, dy]) {
  const r = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx);
  if (!r) return null;
  const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / r, u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / r;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? t : null;
}

test('the Gulf of Izmit is listed and its chart is small, EMODnet\'s and without a scheme', () => {
  assert.ok(AREA_LIST.some((a) => a.id === 'izmit' && /not for navigation/i.test(a.brief)));
  assert.equal(chart.id, 'izmit');
  // No traffic separation scheme is charted in the gulf, and none is made up.
  assert.deepEqual([chart.tss?.lanes?.length ?? 0, chart.tss?.zones?.length ?? 0, chart.tss?.lines?.length ?? 0], [0, 0, 0]);
  assert.equal(izmit.scenario.narrow, false);
  const size = (f) => readFileSync(new URL(`../data/areas/${f}`, import.meta.url)).length;
  assert.ok(size('izmit.json') < 400_000 && size(chart.grid.file) < 800_000, `${size('izmit.json')} + ${size(chart.grid.file)} bytes`);
  // The Dil narrows open, the inner gulf's basin deep, the head of the gulf shoal (EMODnet).
  assert.ok(izmit.depthAt(...P.toEN(40.755, 29.48)) > 40, 'west of the narrows');
  assert.ok(izmit.depthAt(...P.toEN(40.728, 29.62)) > 100, 'the Hereke–Karamürsel basin');
  assert.ok(izmit.depthAt(...P.toEN(40.738, 29.86)) < 40, 'off Izmit');
});

test('the Osmangazi Bridge is charted from OSM with its published figures, its towers either side of the narrows', () => {
  assert.ok(bridge, 'charted');
  assert.equal(bridge.opening, false);
  // Wikipedia, "Osman Gazi Bridge": 64 m under the span, a 1,550 m main span, 252 m towers, 566 m side spans.
  assert.deepEqual([bridge.clearance, bridge.mainSpan, bridge.towerTop, bridge.sideSpan], [64, 1550, 252, 566]);
  const [[ae, an], [be, bn]] = bridge.towers;
  assert.ok(Math.abs(Math.hypot(be - ae, bn - an) - 1550) < 15, `towers ${Math.hypot(be - ae, bn - an).toFixed(0)} m apart`);
  // Between Dilovası (north) and Hersek (south), at about 29°31′E, both towers standing in water.
  for (const [e, n] of bridge.towers) {
    const [lat, lon] = P.toLatLon(e, n);
    assert.ok(lat > 40.74 && lat < 40.77 && lon > 29.50 && lon < 29.53, `${lat} ${lon}`);
    assert.ok(izmit.depthAt(e, n) > 0, 'a tower in the water');
  }
  // Every ship of the set-up passes under her, loaded or in ballast, but the gas carrier riding high:
  // her briefing says so, the others' do not.
  for (const ship of Object.keys(OWN_SHIPS)) {
    for (const loading of Object.keys(LOADINGS)) {
      const s = createSession(izmit, { seed: 1, ship, loading }), air = airDraught(s.own.spec);
      const high = ship === 'lng' && loading !== 'loaded';
      assert.equal(air >= bridge.clearance, high, `${ship} ${loading}: ${air.toFixed(1)} m`);
      assert.equal(/cannot pass under it/.test(briefing(s).tasks.join(' ')), high, `${ship} ${loading}: the briefing`);
    }
  }
});

test('a ship taller than the bridge\'s clearance strikes it', () => {
  const low = load({ bridges: [{ ...bridge, clearance: 20 }] });
  const s = createSession(low, { seed: 2, density: 'light' });
  assert.ok(airDraught(s.own.spec) > 20);
  // Mid-span: half-way between the towers.
  const [[ae, an], [be, bn]] = bridge.towers;
  Object.assign(s.own, { e: (ae + be) / 2, n: (an + bn) / 2, speed: 2 * KN });
  s.step();
  assert.equal(s.result?.kind, 'collision');
  assert.match(s.result.text, /Struck Osmangazi/);
});

test('the anchorages are the ports regulation\'s, and the Yalova pilot places are charted', () => {
  const names = chart.anchorages.map((a) => a.name).sort();
  assert.deepEqual(names, ['Fuel barges anchorage', 'Hereke anchorage', 'Izmit anchorage', 'Yalova anchorage No. 1', 'Yalova anchorage No. 2', 'Yarımca anchorage'].sort());
  for (const a of chart.anchorages) {
    assert.match(a.info, /Limanlar Yönetmeliği Ek-1/, a.name);
    assert.ok(!a.exercise, `${a.name} is charted, not the exercise's`);
    assert.ok(a.ring.length >= 8 && a.ring.every(Number.isFinite), a.name);
  }
  assert.deepEqual(chart.objects.pilots.map((p) => p.name).sort(), ['Pilot boarding (Yalova)', 'Pilot landing (Yalova)']);
});

test('her passages: in and out under the bridge between its towers, their plans clear of her safety contour cold; a free start has none', () => {
  const [ta, tb] = bridge.towers;
  for (const id of ['inbound', 'outbound']) {
    for (const ship of Object.keys(OWN_SHIPS)) {
      for (const loading of Object.keys(LOADINGS)) {
        const s = createSession(izmit, { seed: 3, ship, loading, passage: id }), area = s.area;
        assert.equal(s.options.passage, id);
        const plan = laneRoute(area, s.own, { direction: s.scenario.routeDirection ?? 'north' });
        assert.ok(plan && plan.waypoints.length >= 6, `${id} ${ship}: a plan`);
        const safetyContour = contourFor(s.own.spec.T);
        assert.deepEqual(checkRoute(plan, area, { safetyContour }).map((f) => f.text), [], `${id} ${ship} ${loading}, ${safetyContour} m contour, cold`);
        // Under the main span: one leg crosses the line between the towers, well clear of both.
        let under = 0;
        for (let k = 1; k < plan.waypoints.length; k++) {
          const a = plan.waypoints[k - 1], b = plan.waypoints[k], t = cross([a.e, a.n], [b.e, b.n], ta, tb);
          if (t === null) continue;
          under++;
          const x = [a.e + (b.e - a.e) * t, a.n + (b.n - a.n) * t];
          for (const tw of [ta, tb]) assert.ok(Math.hypot(x[0] - tw[0], x[1] - tw[1]) > 200 + TOWER_RADIUS, `${id}: too near a tower`);
        }
        assert.equal(under, 1, `${id} ${ship}: under the main span once`);
        assert.ok(izmit.depthAt(s.own.e, s.own.n) > s.own.spec.T + 10, `${id}: she starts in deep water`);
      }
    }
  }
  // In she starts west of the bridge heading east, out east of it heading west.
  const [inb, out] = ['inbound', 'outbound'].map((passage) => createSession(izmit, { seed: 4, passage }).own);
  assert.ok(inb.e < ta[0] && inb.heading > 45 && inb.heading < 135, `in: ${inb.e} ${inb.heading}`);
  assert.ok(out.e > ta[0] && out.heading > 225 && out.heading < 315, `out: ${out.e} ${out.heading}`);
  // The passage out ends past the Yalova pilot station, in the Marmara.
  const o = createSession(izmit, { seed: 4, passage: 'outbound' });
  assert.equal(o.scenario.done(o.own), false);
  assert.equal(o.scenario.done({ ...o.own, ...Object.fromEntries(['e', 'n'].map((k, i) => [k, P.toEN(40.735, 29.30)[i]])) }), true);
  const free = createSession(izmit, { seed: 4, passage: 'free' });
  assert.equal(free.area.plannedTrack, null);
  assert.equal(laneRoute(free.area, free.own, {}), null);
  assert.ok(izmit.depthAt(free.own.e, free.own.n) > 50);
});

test('a shared exercise takes the passage in; a set-up\'s unknown passage is the passage in', () => {
  assert.equal(izmitPassageId('outbound', null), 'outbound');
  assert.equal(izmitPassageId('outbound', { role: 'host' }), 'inbound');
  assert.equal(izmitPassageId('nonsense', null), 'inbound');
  assert.deepEqual(Object.keys(IZMIT_PASSAGES), ['inbound', 'outbound', 'free']);
  // Elsewhere the option is dropped.
  assert.equal(createSession(izmit, { seed: 1, passage: 'outbound', net: { role: 'host' } }).options.passage, 'inbound');
});

test('the briefing carries the exercise\'s own notes, labelled as not charted', () => {
  const s = createSession(izmit, { seed: 1 });
  const text = JSON.stringify(briefing(s));
  for (const note of IZMIT_NOTES) {
    assert.match(note, /^Exercise note \(not charted\):/);
    assert.ok(text.includes(note.slice(0, 60)), note.slice(0, 40));
  }
});

test('the traffic: tankers, vehicle carriers, ro-ros and cargo ships at sea, the narrows ferry across the gulf', () => {
  const kinds = new Set();
  for (const seed of [0, 7, 19, 31]) {
    const s = createSession(izmit, { seed, density: 'heavy' });
    for (const t of s.traffic.ships) kinds.add(t.spec.label ?? t.spec.type);
    // Ten minutes on: every ship still afloat with water under her keel, none on land.
    for (let i = 0; i < 2400; i++) s.step();
    for (const t of s.traffic.ships) {
      assert.equal(izmit.scenario.isLand(t.e, t.n), false, `seed ${seed}: ${t.spec.name} on land`);
      assert.ok(underKeel(t, (e, n) => izmit.sample(e, n)).ukc > 0, `seed ${seed}: ${t.spec.name} (${t.spec.label}) aground at ${P.toLatLon(t.e, t.n).map((v) => v.toFixed(4))}`);
    }
  }
  for (const k of ['Vehicle carrier', 'Ro-ro cargo ship']) assert.ok(kinds.has(k), `${[...kinds]}`);
  // A vehicle carrier sends AIS type Cargo, as herself.
  const s = createSession(izmit, { seed: 7, density: 'heavy' });
  const vc = s.traffic.ships.find((t) => t.spec.label === 'Vehicle carrier');
  if (vc) assert.equal(staticData(vc, 'A', () => 0.5, 271).type, 'Cargo');
  // The Eskihisar–Topçular ferry crosses west of the narrows, the Hereke–Karamürsel boat east of it.
  const lon = (r) => r.map(([e, n]) => P.toLatLon(e, n)[1]);
  const routes = izmit.scenario.ferryRoutes;
  assert.ok(routes.some((r) => lon(r).every((x) => x > 29.40 && x < 29.45)), 'Eskihisar–Topçular');
  assert.ok(routes.some((r) => lon(r).every((x) => x > 29.60 && x < 29.63)), 'Hereke–Karamürsel');
  for (const route of routes) {
    for (let k = 1; k < route.length; k++) {
      const [a, b] = [route[k - 1], route[k]], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let d = 0; d <= L; d += 20) assert.ok(izmit.depthAt(a[0] + (b[0] - a[0]) * d / L, a[1] + (b[1] - a[1]) * d / L) >= 6.5, 'ferry leg over shoal water or land');
    }
  }
});
