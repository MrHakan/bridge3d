import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { quayOf, againstQuay, bollardsOf, berthTakes, dredgedAt, withBerths, ALONGSIDE_M, PORT_UKC } from '../js/berths.js';
import { OWN_SHIPS } from '../js/fleet.js';
import { LOADINGS, loadingCondition } from '../js/keel.js';
import { makeShipSpec, mulberry32 } from '../js/colreg/sim-core.js';

// A 300 m quay running north from the origin, the water to its east.
const berth = { name: 'Test', quay: [0, 0, 0, 300], depth: 12, bollards: 25, side: 'port', basin: { e: 400, n: 150, r: 250 },
  approach: { line: [1200, 150, 400, 150], width: 200 } };

test('berths: the quay runs from A to B with the water on its right, and the bollards are numbered from A', () => {
  const q = quayOf(berth);
  assert.deepEqual([q.L, q.ue, q.un, q.we, q.wn], [300, 0, 1, 1, -0]);
  assert.deepEqual(againstQuay(berth, 30, 100), { along: 100, off: 30, L: 300 });
  assert.equal(againstQuay(berth, -10, 50).off, -10);
  const b = bollardsOf(berth);
  assert.equal(b.length, 13);
  assert.deepEqual(b[0], { no: 1, e: 0, n: 0 });
  assert.deepEqual(b.at(-1), { no: 13, e: 0, n: 300 });
  // Spacing that does not divide the quay: the bollards centred on it.
  const c = bollardsOf({ ...berth, bollards: 40 });
  assert.deepEqual(c.map((x) => x.n), [10, 50, 90, 130, 170, 210, 250, 290]);
});

test('berths: a berth takes a ship with a tenth of her draught under her keel and her length and a tenth along the quay', () => {
  assert.deepEqual(berthTakes(berth, { L: 220, draught: 9.9 }), { ok: true, need: 10.9, why: null });
  assert.deepEqual(berthTakes(berth, { L: 229, draught: 13.3 }), { ok: false, need: 14.6, why: '12.0 m alongside; she needs 14.6 m' });
  assert.deepEqual(berthTakes(berth, { L: 290, draught: 9 }), { ok: false, need: 9.9, why: 'the quay is 300 m; she needs 319 m' });
  assert.equal(PORT_UKC, 0.1);
});

test('berths: the pocket alongside, the basin and the channel are dredged to the berth\'s depth, and nothing else', () => {
  assert.equal(dredgedAt(berth, 5, 150), 12);
  assert.equal(dredgedAt(berth, ALONGSIDE_M, 299), 12);
  assert.equal(dredgedAt(berth, -5, 150), 0, 'behind the face');
  assert.equal(dredgedAt(berth, 5, 320), 0, 'past the quay\'s end');
  assert.equal(dredgedAt(berth, 600, 150), 12, 'in the basin');
  assert.equal(dredgedAt(berth, 1000, 240), 12, 'in the channel');
  assert.equal(dredgedAt(berth, 1000, 260), 0, 'beside the channel');
  const seabed = withBerths([berth], () => -3);
  assert.equal(seabed(5, 150), -12);
  assert.equal(seabed(5, 320), -3);
  // Deeper water is left as it is, and land behind the quay too.
  assert.equal(withBerths([berth], () => -30)(5, 150), -30);
  assert.equal(withBerths([berth], () => 4)(-5, 150), 4);
  const plain = () => -3;
  assert.equal(withBerths(undefined, plain), plain);
  assert.equal(withBerths([], plain), plain);
});

// The areas with a berth: Istanbul (Haydarpaşa), Dover (the Eastern Docks) and Gibraltar (the South Mole).
const areas = Object.fromEntries(['istanbul', 'dover', 'gibraltar'].map((id) => {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const bin = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return [id, makeArea(chart, new Int16Array(bin.buffer.slice(bin.byteOffset, bin.byteOffset + bin.length)))];
}));

/** Distance (m) from a point to the nearest edge of the charted coastline. */
function toCoast(chart, e, n) {
  let best = Infinity;
  for (const ring of chart.land) {
    for (let k = 0; k < ring.length; k += 2) {
      const ae = ring[k], an = ring[k + 1], ex = ring[(k + 2) % ring.length] - ae, en = ring[(k + 3) % ring.length] - an, L2 = ex * ex + en * en;
      const t = L2 ? Math.max(0, Math.min(1, ((e - ae) * ex + (n - an) * en) / L2)) : 0;
      best = Math.min(best, Math.hypot(e - ae - ex * t, n - an - en * t));
    }
  }
  return best;
}

/** Whether a point is on charted land (inside an odd number of the coastline's rings). */
function onLand(chart, e, n) {
  let inside = false;
  for (const ring of chart.land) {
    for (let k = 0, j = ring.length - 2; k < ring.length; j = k, k += 2) {
      const [ae, an, be, bn] = [ring[k], ring[k + 1], ring[j], ring[j + 1]];
      if ((an > n) !== (bn > n) && e < ae + ((n - an) * (be - ae)) / (bn - an)) inside = !inside;
    }
  }
  return inside;
}

/** Points over a berth's pocket (off the face), basin and channel, every ~10 m. */
function* dredgedPoints(b) {
  const q = quayOf(b);
  for (let t = 1; t < q.L; t += 10) for (let off = 2; off <= ALONGSIDE_M; off += 10) yield [q.ae + q.ue * t + q.we * off, q.an + q.un * t + q.wn * off, 'alongside'];
  for (let r = 0; r < b.basin.r; r += 10) for (let a = 0; a < 360; a += 10) yield [b.basin.e + r * Math.sin(a * Math.PI / 180), b.basin.n + r * Math.cos(a * Math.PI / 180), 'in the basin'];
  const l = b.approach?.line ?? [];
  for (let k = 0; k + 3 < l.length; k += 2) {
    const L = Math.hypot(l[k + 2] - l[k], l[k + 3] - l[k + 1]), ue = (l[k + 2] - l[k]) / L, un = (l[k + 3] - l[k + 1]) / L;
    for (let t = 0; t <= L; t += 10) for (let w = 1 - b.approach.width / 2; w < b.approach.width / 2; w += 10) yield [l[k] + ue * t + un * w, l[k + 1] + un * t - ue * w, 'in the channel'];
  }
}

for (const [id, area] of Object.entries(areas)) {
  test(`berths, ${id}: the quay lies on the charted coastline with the water on its right, and its dredging clear of the land`, () => {
    const [b] = area.chart.berths;
    assert.equal(area.chart.berths.length, 1);
    const q = quayOf(b);
    for (const t of [0, 0.25, 0.5, 0.75, 1]) assert.ok(toCoast(area.chart, q.ae + q.ue * q.L * t, q.an + q.un * q.L * t) < 2, `the quay ${t} along on the coast`);
    // The charted land behind the face and the water off it, all along.
    for (const t of [0.1, 0.5, 0.9]) {
      const e = q.ae + q.ue * q.L * t, n = q.an + q.un * q.L * t;
      assert.ok(onLand(area.chart, e - q.we * 10, n - q.wn * 10) && !onLand(area.chart, e + q.we * 10, n + q.wn * 10), `land behind and water off ${t} along`);
    }
    assert.ok(['port', 'starboard'].includes(b.side) && b.bollards >= 15 && b.bollards <= 30);
    // No charted land in the pocket, the basin or the channel (the face itself is the coast).
    for (const ring of area.chart.land) {
      for (let k = 0; k < ring.length; k += 2) {
        const e = ring[k], n = ring[k + 1], { along, off } = againstQuay(b, e, n);
        if (along >= 0 && along <= q.L && off > 2 && off <= ALONGSIDE_M) assert.fail(`land at ${e}, ${n} alongside`);
        if (Math.hypot(e - b.basin.e, n - b.basin.n) < b.basin.r) assert.fail(`land at ${e}, ${n} in the basin`);
        if (b.approach && dredgedAt({ ...b, quay: [0, 0, 0, 0], basin: null }, e, n)) assert.fail(`land at ${e}, ${n} in the channel`);
      }
    }
  });

  test(`berths, ${id}: the depth alongside, in the basin and in the channel is the berth's, out to water as deep`, () => {
    const [b] = area.chart.berths;
    for (const [e, n, where] of dredgedPoints(b)) assert.ok(area.depthAt(e, n) >= b.depth - 1e-9, `${area.depthAt(e, n).toFixed(1)} m ${where} at ${Math.round(e)}, ${Math.round(n)}`);
    // The way in starts in water the berth's depth without any dredging: the channel's outer end, or the basin's rim.
    const l = b.approach?.line;
    const outer = l ? [[l[0], l[1]]] : Array.from({ length: 36 }, (_, k) => [b.basin.e + b.basin.r * Math.sin(k * Math.PI / 18), b.basin.n + b.basin.r * Math.cos(k * Math.PI / 18)]);
    assert.ok(outer.some(([e, n]) => -area.sample(e, n) >= b.depth), 'the way in reaches open water');
  });
}

test('berths: each own ship × loading the berth takes has her depth and length, and the berths take the ships they should', () => {
  const takes = {};
  for (const [id, area] of Object.entries(areas)) {
    const [b] = area.chart.berths;
    takes[id] = [];
    for (const [ship, def] of Object.entries(OWN_SHIPS)) {
      const spec = makeShipSpec(def.type, mulberry32(1), { L: def.L });
      for (const loading of Object.keys(LOADINGS)) {
        const c = loadingCondition(spec, loading, 1.025), draught = Math.max(c.fwd, c.aft);
        const r = berthTakes(b, { L: spec.L, draught });
        if (!r.ok) continue;
        assert.ok(b.depth >= draught * (1 + PORT_UKC) - 0.05 && quayOf(b).L >= spec.L * 1.1);
        takes[id].push(`${ship} ${loading}`);
      }
    }
  }
  const loaded = (id) => takes[id].filter((x) => x.endsWith(' loaded')).map((x) => x.split(' ')[0]);
  assert.deepEqual(loaded('istanbul'), ['container', 'coaster', 'cruise', 'ferry', 'tug', 'trawler', 'pilot', 'motorboat']);
  assert.deepEqual(loaded('gibraltar'), ['container', 'coaster', 'cruise', 'ferry', 'tug', 'trawler', 'pilot', 'motorboat']);
  // The Eastern Docks: the ferries' harbour, too short for the cruise ship and too shallow for a loaded container ship.
  assert.deepEqual(loaded('dover'), ['coaster', 'ferry', 'tug', 'trawler', 'pilot', 'motorboat']);
  // A loaded Suezmax tanker fits none of them, as in life; every berth takes some ship in ballast.
  for (const id of Object.keys(areas)) assert.ok(!takes[id].includes('tanker loaded') && takes[id].some((x) => x.endsWith(' ballast')));
});
