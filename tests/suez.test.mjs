// The Suez Canal: its chart and sections, the El Qantara bridge, the transits' plans, the convoys and
// her place in hers, and the canal's rows of the debrief.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea, AREA_LIST } from '../js/areas/areas.js';
import {
  SUEZ_PASSAGES, SUEZ_NOTES, CANAL_RULES, CONVOY_GUIDE, KMH, suezPassageId, canalSpeedKmh, canalRows, timetableMeetings, CANAL_TARGET_GUIDE
} from '../js/areas/suez.js';
import { TARGET_GUIDE, isDangerous } from '../js/targets.js';
import { canalAt, sectionDepth } from '../js/canal.js';
import { createSession, airDraught } from '../js/sim.js';
import { laneRoute, checkRoute } from '../js/route.js';
import { KN, underKeel } from '../js/colreg/sim-core.js';
import { OWN_SHIPS } from '../js/fleet.js';
import { LOADINGS } from '../js/keel.js';
import { briefing, assess } from '../js/exercise.js';

function load(patch = {}) {
  const chart = { ...JSON.parse(readFileSync(new URL('../data/areas/suez.json', import.meta.url))), ...patch };
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const suez = load();
const chart = suez.chart, P = suez.projection;
const bridge = chart.bridges.find((b) => b.name === 'Suez Canal Bridge');
const levels = Object.keys(chart.contours).map(Number).sort((a, b) => a - b);
// The safety contour for her draught: the shallowest charted one at least 2 m deeper (her UKC guide).
const contourFor = (T) => levels.find((l) => l >= T + 2) ?? levels.at(-1);
const TRANSITS = Object.keys(SUEZ_PASSAGES).filter((id) => id !== 'free');

/** Where (e, n) lies along a convoy path (flat [e, n, …]): its distance along it, off it, and its segment. */
function locate(p, e, n) {
  let best = Infinity, bs = 0, bk = 0;
  for (let k = 1; k < p.n; k++) {
    const ae = p.flat[2 * k - 2], an = p.flat[2 * k - 1], ex = p.flat[2 * k] - ae, en = p.flat[2 * k + 1] - an, L2 = ex * ex + en * en || 1;
    const t = Math.max(0, Math.min(1, ((e - ae) * ex + (n - an) * en) / L2)), d = Math.hypot(e - ae - ex * t, n - an - en * t);
    if (d < best) { best = d; bs = p.cum[k - 1] + t * Math.sqrt(L2); bk = k - 1; }
  }
  return { s: bs, d: best, k: bk };
}
function pointAt(p, s) {
  let k = 1;
  while (k < p.n - 1 && p.cum[k] < s) k++;
  const t = (s - p.cum[k - 1]) / (p.cum[k] - p.cum[k - 1] || 1);
  return [p.flat[2 * k - 2] + (p.flat[2 * k] - p.flat[2 * k - 2]) * t, p.flat[2 * k - 1] + (p.flat[2 * k + 1] - p.flat[2 * k - 1]) * t];
}

/**
 * Runs a transit `mins` minutes with a careful officer: on the autopilot towards her convoy's route
 * 300 m or 50 s ahead, the telegraph between dead slow and half to keep 2,000 m behind the ship ahead
 * and under her limit. `each(s)` is called every 2 s.
 */
function sail(s, mins, each = () => {}) {
  const sc = s.scenario, path = sc.canalPath, own = s.own, limit = s.canal.state.limitKmh;
  const dir = `convoy-${sc.voyage.dir}`;
  s.steering.setMode('auto');
  let prev = own.speed;
  for (let i = 0; i < mins * 240 && !s.result; i++) {
    if (i % 8 === 0) {
      const h = locate(path, own.e, own.n);
      const [te, tn] = pointAt(path, h.s + Math.max(300, own.speed * 50));
      s.steering.setHeading = ((Math.atan2(te - own.e, tn - own.n) * 180) / Math.PI + 360) % 360;
      if (!sc.voyage.wait || s.time > sc.voyage.wait) {
        let gap = Infinity;
        for (const x of s.traffic.ships) {
          if (x.convoy !== dir) continue;
          const l = locate(path, x.e, x.n);
          if (l.d < 150 && l.s > h.s && l.s - h.s < gap) gap = l.s - h.s;
        }
        // Her speed a minute on, as it is changing now (2 s between looks): the telegraph eased before
        // she gets there, as an officer watches the trend.
        const kmh = (own.speed + (own.speed - prev) * 30) / KMH;
        let t = own.telegraph;
        if (gap < 1900 || kmh > limit - 0.4) t = Math.max(1, t - 1);
        else if (gap > 2100 && kmh < limit - 0.9) t = Math.min(3, t + 1);
        if (t !== own.telegraph) s.setTelegraph(t);
      }
      prev = own.speed;
      each(s);
    }
    s.step();
  }
}

test('the Suez Canal is listed; its chart is the whole canal, near the largest areas\' size', () => {
  assert.ok(AREA_LIST.some((a) => a.id === 'suez' && /not for navigation/i.test(a.brief)));
  assert.equal(chart.id, 'suez');
  const size = (f) => readFileSync(new URL(`../data/areas/${f}`, import.meta.url)).length;
  // Dover's grid is 1.1 MB and Zhoushan's json 1.0 MB: the canal's stay under both.
  assert.ok(size('suez.json') < 1_000_000 && size(chart.grid.file) < 1_100_000, `${size('suez.json')} + ${size(chart.grid.file)} bytes`);
  // From the Port Said approaches (31.47 N) to the Suez anchorage (29.83 N).
  const [n0] = P.toLatLon(0, chart.bounds.n0), [n1] = P.toLatLon(0, chart.bounds.n1);
  assert.ok(n0 < 29.85 && n1 > 31.45, `${n0} to ${n1}`);
  // The depth note (the chart's attribution) says where each depth comes from.
  const note = chart.attribution.join(' ');
  assert.match(note, /Suez Canal Authority's published sections \(Rules of Navigation, Art\. 79\)/);
  assert.match(note, /EMODnet/);
  // The one traffic signal station OSM places (Port Said); no guessed kilometre stations.
  const stations = (chart.landmarks ?? []).filter((l) => /signal/i.test(l.kind ?? ''));
  assert.ok(stations.length <= 1, `${stations.length} signal stations`);
});

test('the canal\'s depths are its published sections over the grid: the axis at its design depth, the lakes and sea outside', () => {
  // Rules of Navigation, Art. 79: the canal's design depth 24 m (Km 17–51.66 single channel); the Bitter
  // Lakes' channels 23 m. At the axis the section gives its full depth.
  const idx = suez.scenario.canalRoutes.index, at = {};
  const single = P.toEN(31.0, 32.3125);   // Km ~ 30, the single channel south of Port Said
  canalAt(idx, ...single, at);
  assert.ok(at.depth >= 23.5 && at.depth <= 25, `Km 30: ${at.depth}`);
  assert.equal(suez.depthAt(...single) >= 23.5, true);
  // The trapezoid: full depth across the bed, shoaling up the slopes to nothing at the water line.
  // The single channel's section as charted: 24 m deep, the bed 60.5 m each side of the axis (121 m),
  // slopes 1 in 4: 12 m deep at 60.5 + 4 × 12 = 108.5 m off, dry at 60.5 + 4 × 24 = 156.5 m.
  const r = chart.canal.reaches.find((q) => /^Single channel \(Km 17/.test(q.name));
  assert.deepEqual([r.depth, r.bed, r.slope], [24, 60.5, 4]);
  assert.equal(sectionDepth(r, 0), 24);
  assert.equal(sectionDepth(r, 108.5), 12);
  assert.equal(sectionDepth(r, 160), 0);
  // The Great Bitter Lake outside its channels is GEBCO's: water, shallower than the dredged channel.
  assert.ok(suez.depthAt(...P.toEN(30.36, 32.37)) > 2, 'the lake');
  // Ashore, west of the canal at Ismailia: no water.
  assert.ok(suez.depthAt(...P.toEN(30.6, 32.25)) <= 0, 'ashore');
});

test('the El Qantara bridge is charted with its clearance, and her air draught is checked against it and the Rules', () => {
  assert.ok(bridge, 'charted');
  assert.equal(bridge.opening, false);
  // Wikipedia, "Suez Canal Bridge": 70 m under the span. Rules of Navigation Art. 52: air draught 68 m at most.
  assert.equal(bridge.clearance, 70);
  assert.equal(CANAL_RULES.airDraughtM, 68);
  const [lat, lon] = P.toLatLon(...bridge.towers[0]);
  assert.ok(Math.abs(lat - 30.828) < 0.01 && Math.abs(lon - 32.317) < 0.01, `${lat} ${lon}`);
  // The El Ferdan swing bridge stands open: its arms along the banks, no span across the channel.
  assert.ok(chart.bridges.some((b) => /El Ferdan|Ferdan/i.test(b.name) && b.opening && b.open), 'El Ferdan open');
  // The chart's label carries the clearance (the ECDIS's bridge label).
  const s = createSession(suez, { seed: 1, passage: 'bridge' });
  const task = briefing(s).tasks.find((t) => /El Qantara bridge/.test(t));
  assert.match(task, /70 m under the span on the chart, the Rules' limit 68 m \(Art\. 52\)/);
  // A loaded container ship: air draught 52.1 m, 17.9 m to spare (70 − 52.1).
  assert.match(task, /52\.1 m: 17\.9 m to spare/);
  // Every ship of the set-up is under 68 m; a chart with a 20 m bridge turns her back.
  for (const ship of Object.keys(OWN_SHIPS)) {
    for (const loading of Object.keys(LOADINGS)) {
      const t = createSession(suez, { seed: 1, ship, loading, passage: 'bridge' });
      assert.ok(airDraught(t.own.spec) < CANAL_RULES.airDraughtM, `${ship} ${loading}`);
    }
  }
  const low = load({ bridges: chart.bridges.map((b) => (b === bridge ? { ...b, clearance: 20 } : b)) });
  const s2 = createSession(low, { seed: 1, passage: 'bridge' });
  assert.match(briefing(s2).tasks.join(' '), /cannot pass under it: hold short of the bridge/);
  // Not on a transit that stays south of it.
  assert.equal(createSession(suez, { seed: 1, passage: 'bitterlake' }).suezBridge, null);
});

test('the transits: each starts in navigable water, and each plan passes the route check cold for every ship and loading', () => {
  assert.equal(suezPassageId('bridge', null), 'bridge');
  assert.equal(suezPassageId('bridge', { room: 'x' }), 'southbound', 'a shared exercise takes the first');
  assert.equal(suezPassageId('nonsense', null), 'southbound');
  for (const id of TRANSITS) {
    for (const ship of Object.keys(OWN_SHIPS)) {
      for (const loading of Object.keys(LOADINGS)) {
        const s = createSession(suez, { seed: 1, ship, loading, passage: id });
        assert.ok(s.area.depthAt(s.own.e, s.own.n) > s.own.spec.T + 2, `${id} ${ship} ${loading}: her start`);
        const plan = laneRoute(s.area, s.own, { direction: s.scenario.routeDirection });
        const safetyContour = contourFor(s.own.spec.T);
        assert.deepEqual(checkRoute(plan, s.area, { safetyContour }).map((f) => f.text), [], `${id} ${ship} ${loading}, ${safetyContour} m contour, cold`);
      }
    }
  }
  // The free start has no plan.
  assert.equal(createSession(suez, { seed: 1, passage: 'free' }).area.plannedTrack, null);
});

test('the canal\'s speed limit by her type and draught (Art. 54)', () => {
  // 14 km/h for a gas carrier, and for a loaded tanker or bulk carrier over 44 ft (13.41 m); 16 km/h else.
  assert.equal(canalSpeedKmh({ type: 'lng' }, 6), 14);
  assert.equal(canalSpeedKmh({ type: 'tanker' }, 16.4), 14);   // 53.8 ft
  assert.equal(canalSpeedKmh({ type: 'bulk' }, 13.3), 16);     // 43.6 ft: not over 44
  assert.equal(canalSpeedKmh({ type: 'bulk' }, 13.5), 14);     // 44.3 ft
  assert.equal(canalSpeedKmh({ type: 'container' }, 15), 16);  // container ships are not named
  // 16 km/h is 4.44 m/s, 8.6 kn.
  assert.ok(Math.abs((16 * KMH) / KN - 8.64) < 0.01);
});

test('the convoys pass each other only in two-channel water, on every transit\'s timetable', () => {
  for (const id of TRANSITS.concat('free')) {
    for (const ship of ['container', 'tanker', 'lng']) {
      const s = createSession(suez, { seed: 1, ship, passage: id });
      const tt = s.scenario.convoyState(s.traffic.ships).timetable;
      const meets = timetableMeetings(tt, 6 * 3600);
      assert.ok(meets.every((m) => m.twoWay), `${id} ${ship}: ${meets.filter((m) => !m.twoWay).length} meetings in a single channel`);
      // Where there is another convoy coming, she meets it.
      if (tt.length > 1 && !tt[1].wait) assert.ok(meets.length > 0, `${id} ${ship}: the other convoy`);
    }
  }
  // The two-way flags: the Ballah bypass (30.70 N) has two channels, the single channel at Km 30 (31.0 N) one.
  const { south } = suez.scenario.canalRoutes;
  const at = (lat, lon) => south.two[locate(south, ...P.toEN(lat, lon)).k];
  assert.equal(at(31.0, 32.3125), 0);
  assert.equal(at(30.53, 32.33), 1, 'the west channel abreast the 2015 channel');
});

test('the convoys under way: spacing and speed hold, they meet only in two channels, and the traffic stays in navigable water', () => {
  for (const id of ['bridge', 'newchannel', 'bitterlake', 'dust']) {
    const s = createSession(suez, { seed: 4, passage: id });
    const { south, north } = s.scenario.canalRoutes;
    let worstGap = Infinity, fastest = 0, meetings = 0;
    sail(s, 50, (q) => {
      const ships = q.traffic.ships;
      for (const key of ['south', 'north']) {
        const p = key === 'south' ? south : north;
        const conv = ships.filter((x) => x.convoy === `convoy-${key}`).map((x) => ({ x, s: locate(p, x.e, x.n).s })).sort((a, b) => a.s - b.s);
        for (let i = 1; i < conv.length; i++) worstGap = Math.min(worstGap, conv[i].s - conv[i - 1].s);
        for (const { x } of conv) fastest = Math.max(fastest, x.speed);
      }
      // Ships of the two convoys abreast within 600 m: both in two-channel water.
      const S = ships.filter((x) => x.convoy === 'convoy-south'), N = ships.filter((x) => x.convoy === 'convoy-north');
      (q.scenario.voyage.dir === 'south' ? S : N).push(q.own);
      for (const a of S) for (const b of N) {
        if (Math.hypot(a.e - b.e, a.n - b.n) > 600) continue;
        meetings++;
        assert.ok(south.two[locate(south, a.e, a.n).k] && north.two[locate(north, b.e, b.n).k], `${id}: ${a.spec.name} and ${b.spec.name} meet at ${P.toLatLon(a.e, a.n)}`);
      }
      for (const x of ships) {
        assert.ok(underKeel(x, (e, n) => suez.sample(e, n)).ukc > 0, `${id}: ${x.spec.name} (${x.spec.type}) aground at ${P.toLatLon(x.e, x.n)}`);
      }
    });
    assert.equal(s.result, null, `${id}: ${s.result?.text}`);
    // The convoy's ships at 2,000 m, easing to keep at least the guide's 1,500 m; never over 16 km/h.
    assert.ok(worstGap >= CONVOY_GUIDE.minM, `${id}: gap ${worstGap.toFixed(0)} m`);
    assert.ok(fastest <= CANAL_RULES.speedKmh * KMH + 0.05, `${id}: ${(fastest / KMH).toFixed(2)} km/h`);
    // The other convoy comes by within the run on these two (on the dust transit it lies in the lake, hours on).
    if (id === 'newchannel' || id === 'bitterlake') assert.ok(meetings > 0, `${id}: the convoys passed`);
  }
});

test('her place in the convoy: a traffic ship ahead and one astern at the spacing; the canal\'s debrief rows', () => {
  const s = createSession(suez, { seed: 2, passage: 'bridge', ship: 'tanker', loading: 'loaded' });
  const sc = s.scenario, path = sc.canalPath, own = s.own;
  // Loaded tanker, 16.4 m (53.8 ft) over 44 ft: her convoy runs at 14 km/h (Art. 54).
  assert.equal(s.canal.state.limitKmh, 14);
  const her = locate(path, own.e, own.n).s;
  const mine = s.traffic.ships.filter((x) => x.convoy === 'convoy-south').map((x) => locate(path, x.e, x.n).s - her);
  const ahead = Math.min(...mine.filter((d) => d > 0)), astern = Math.max(...mine.filter((d) => d < 0));
  assert.ok(Math.abs(ahead - CONVOY_GUIDE.spacingM) < 50 && Math.abs(-astern - CONVOY_GUIDE.spacingM) < 50, `ahead ${ahead}, astern ${astern}`);
  for (const x of s.traffic.ships.filter((q) => q.convoy)) {
    assert.ok(['container', 'tanker', 'bulk', 'vehicle', 'lng'].some((k) => x.kind === k || x.spec.type === k || x.spec.label), x.spec.type);
  }
  // Briefing: the exercise's notes, labelled as such.
  assert.ok(briefing(s).tasks.some((t) => t === SUEZ_NOTES[0] && /^Exercise note \(not charted\)/.test(t)));
  // 55 minutes south: under the bridge (it lies some 10.2 km on, 44 min at 14 km/h).
  sail(s, 55);
  assert.equal(s.result, null, s.result?.text);
  const rows = Object.fromEntries(canalRows(s.canal).map((r) => [r.id, r]));
  assert.deepEqual(Object.keys(rows), ['canal-speed', 'canal-spacing', 'canal-axis', 'canal-ukc', 'canal-air']);
  assert.equal(rows['canal-speed'].pass, true, rows['canal-speed'].value);
  assert.equal(rows['canal-spacing'].pass, true, rows['canal-spacing'].value);
  assert.equal(rows['canal-axis'].pass, true, rows['canal-axis'].value);
  // Her net UKC: 24 m less her 16.4 m draught and squat at 14 km/h: some 6–7 m.
  assert.equal(rows['canal-ukc'].pass, true, rows['canal-ukc'].value);
  // Loaded tanker: air draught 54.6 m, 70 − 54.6 = 15.4 m under the span.
  assert.match(rows['canal-air'].value, /^54\.6 m: 15\.4 m under the span$/);
  assert.ok(rows['canal-air'].at > 0, 'under the bridge');
  // The rows are in the debrief.
  assert.ok(['canal-speed', 'canal-spacing', 'canal-axis', 'canal-ukc', 'canal-air'].every((id) => assess(s).some((r) => r.id === id)));
});

test('her speed over the limit and her place lost are marked so', () => {
  const s = createSession(suez, { seed: 2, passage: 'bridge' });
  s.steering.setMode('auto');
  s.setTelegraph(4);
  // Full ahead: a container ship's 22 kn and more is well over 16 km/h (8.6 kn); she closes on the ship ahead.
  const path = s.scenario.canalPath;
  for (let i = 0; i < 240 * 6 && !s.result; i++) {
    if (i % 8 === 0) {
      const h = locate(path, s.own.e, s.own.n);
      const [te, tn] = pointAt(path, h.s + 400);
      s.steering.setHeading = ((Math.atan2(te - s.own.e, tn - s.own.n) * 180) / Math.PI + 360) % 360;
    }
    s.step();
  }
  const rows = Object.fromEntries(canalRows(s.canal).map((r) => [r.id, r]));
  assert.equal(rows['canal-speed'].pass, false, rows['canal-speed'].value);
  assert.equal(rows['canal-spacing'].pass, false, rows['canal-spacing'].value);
});

test('the target alarm in the canal: its own guide between the ends, the sea\'s off them; quiet through a transit', () => {
  // At the Port Said anchorage she is at sea; on the bridge transit she starts in the canal.
  const sea = createSession(suez, { seed: 4, passage: 'southbound' });
  for (let i = 0; i < 8; i++) sea.step();
  assert.equal(sea.targetGuide(), TARGET_GUIDE);
  for (const id of ['bridge', 'newchannel']) {
    const s = createSession(suez, { seed: 4, passage: id });
    let samples = 0, canal = 0, open = 0;
    sail(s, 30, (q) => {
      assert.equal(q.targetGuide(), CANAL_TARGET_GUIDE, id);
      samples++;
      const ts = q.sensorTargets().filter((a) => !a.lost);
      if (ts.some((a) => a.dangerous)) canal++;
      // The same targets judged on the open sea's guide.
      if (ts.some((a) => isDangerous(a, TARGET_GUIDE))) open++;
      // Each flag agrees with the canal's guide.
      for (const a of ts) assert.equal(a.dangerous, isDangerous(a, CANAL_TARGET_GUIDE), `${id}: ${a.id}`);
    });
    // The other convoy in its channel and the ferries at their landings keep the sea's alarm on for a
    // good part of the run; the canal's is on for a few minutes at most.
    assert.ok(open / samples > 0.25, `${id}: sea guide ${(100 * open / samples).toFixed(0)}%`);
    assert.ok(canal / samples < 0.1, `${id}: canal guide ${(100 * canal / samples).toFixed(0)}%`);
  }
  assert.ok(SUEZ_NOTES.some((t) => t.includes(`CPA ${CANAL_TARGET_GUIDE.cpaNm} NM within ${CANAL_TARGET_GUIDE.tcpaMin} min`)));
});
