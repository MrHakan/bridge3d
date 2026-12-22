// What stands on the land (js/land-cover.js) and how the 3D window draws it (js/cover3d.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import * as THREE from '../vendor/three/three.module.min.js';
import { decodeCover, layCover, loadCover, HOMES, WORKS, WOODS } from '../js/land-cover.js';
import { buildCover, coverTexture } from '../js/cover3d.js';
import { loadArea } from '../js/areas/areas.js';
import { againstQuay } from '../js/berths.js';

const root = new URL('../data/areas/', import.meta.url);
const fetchImpl = async (url) => {
  try {
    const b = readFileSync(new URL(url.split('/').pop(), root));
    return { ok: true, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) };
  } catch { return { ok: false, status: 404 }; }
};
const IDS = readdirSync(root).filter((f) => f.endsWith('-cover.json')).map((f) => f.replace('-cover.json', ''));
const areas = new Map(await Promise.all(IDS.map(async (id) => [id, await loadArea(id, { fetchImpl })])));

test('land cover: runs of like cells, west to east from the south', () => {
  const c = decodeCover({ e0: -100, n0: 0, step: 100, cols: 3, rows: 2, runs: [0, 2, HOMES, 2, WOODS, 2] });
  assert.deepEqual([...c.cells], [0, 0, HOMES, HOMES, WOODS, WOODS]);
  assert.equal(c.at(150, 50), HOMES);
  assert.equal(c.at(-50, 150), HOMES);
  assert.equal(c.at(50, 199), WOODS);
  assert.equal(c.at(-101, 50), 0, 'off the raster');
  assert.equal(c.at(0, 200), 0);
  assert.throws(() => decodeCover({ e0: 0, n0: 0, step: 100, cols: 3, rows: 2, runs: [0, 5] }), /5 cells for 3×2/);
});

test('land cover: every strait has one, credited; an area whose file does not come has none', async () => {
  assert.deepEqual([...IDS].sort(), ['canakkale', 'dover', 'gibraltar', 'istanbul', 'izmit', 'singapore', 'suez', 'zhoushan']);
  for (const id of IDS) {
    const text = readFileSync(new URL(`${id}-cover.json`, root), 'utf8'), file = JSON.parse(text);
    assert.match(file.source, /OpenStreetMap contributors, ODbL/);
    assert.ok(text.length < 40000, `${id}: ${text.length} bytes`);
    assert.ok(areas.get(id).cover.cells.some((k) => k === HOMES), id);
  }
  assert.equal(await loadCover('nowhere', { fetchImpl }), null);
  assert.equal(await loadCover('istanbul', { fetchImpl: async () => { throw new TypeError('offline'); } }), null);
  const bare = await loadArea('istanbul', { fetchImpl: async (u) => (u.includes('cover') ? { ok: false } : fetchImpl(u)) });
  assert.equal(bare.cover, null);
  assert.equal(buildCover(THREE, bare, bare.sample), null);
});

/** Each instance's place and size: { e, n, y, w, h, d }. */
const each = (packed, fn) => {
  const m = packed.matrices;
  for (let k = 0; k < m.length; k += 16) fn({ e: -m[k + 12], n: m[k + 14], y: m[k + 13], w: Math.hypot(m[k], m[k + 2]), h: m[k + 5], d: Math.hypot(m[k + 8], m[k + 10]) });
};

test('land cover: buildings and trees stand on land, clear of quays, lights and the houses there already', () => {
  for (const [id, area] of areas) {
    const { chart, cover, sample } = area, light = chart.lights?.find((l) => cover.at(l.e, l.n) === HOMES);
    const houses = area.scenario.houses(() => 0.37, 1).flatMap((h) => [h.e, h.n]);
    for (const lite of [false, true]) {
      const laid = layCover(area, cover, sample, { lite, houses });
      for (const [far, set] of [[false, laid.near], [true, laid.far]]) {
        let wet = 0, hanging = 0, onQuay = 0, atLight = 0;
        each(set.walls, ({ e, n, y, h }) => {
          const ground = sample(e, n);
          if (!(ground > 0)) wet++;
          if (y > ground || y + h < ground + 3) hanging++;
          for (const b of chart.berths ?? []) { const q = againstQuay(b, e, n); if (q.along > 0 && q.along < q.L && Math.abs(q.off) < 40) onQuay++; }
          if (light && Math.hypot(e - light.e, n - light.n) < 25) atLight++;
        });
        each(set.crowns, ({ e, n }) => { if (!(sample(e, n) > 0)) wet++; });
        assert.deepEqual([wet, hanging, onQuay, atLight], [0, 0, 0, 0], `${id}${lite ? ' lite' : ''}${far ? ' far' : ''}`);
        // Runs are whole and in order: js/cull3d.js copies them by the square.
        for (const part of Object.values(set)) assert.equal(part.runs.reduce((at, r) => { assert.equal(r.from, at); return at + r.n; }, 0), part.matrices.length / 16);
        assert.equal(set.walls.colours.length / 3, set.walls.matrices.length / 16);
      }
      const n = (p) => p.matrices.length / 16;
      assert.ok(n(laid.near.walls) < (lite ? 45000 : 95000) && n(laid.near.crowns) <= (lite ? 17000 : 92000), `${id}: ${n(laid.near.walls)} buildings, ${n(laid.near.crowns)} trees`);
      assert.ok(n(laid.far.walls) < n(laid.near.walls) && n(laid.far.crowns) <= n(laid.near.crowns), id);
    }
  }
});

test('land cover: the same town every time, homes where the houses of the exercise go', () => {
  const area = areas.get('istanbul');
  const a = layCover(area, area.cover, area.sample, { lite: true }), b = layCover(area, area.cover, area.sample, { lite: true });
  assert.deepEqual(a.near.walls.matrices, b.near.walls.matrices);
  let s = 1;
  const rng = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const houses = area.scenario.houses(rng, 300);
  assert.equal(houses.length, 300);
  assert.ok(houses.every((h) => area.cover.at(h.e, h.n) === HOMES));
});

test('land cover: in the 3D window at most one draw a part near and far, only what is in the picture', () => {
  const area = areas.get('istanbul');
  const view = buildCover(THREE, area, area.sample);
  assert.ok(view.group.children.length <= 6);
  const camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.3, 32000);
  const look = (bearing) => {
    const a = bearing * Math.PI / 180;
    camera.position.set(216, 30, -2349);
    camera.lookAt(216 - 1000 * Math.sin(a), 30, -2349 + 1000 * Math.cos(a));
    camera.updateMatrixWorld(true);
    view.update(camera, 14000, null, 1);
    return view.group.children.reduce((sum, m) => sum + (m.visible ? m.count : 0), 0);
  };
  const all = view.group.children.reduce((sum, m) => sum + m.instanceMatrix.count, 0);
  const north = look(40);
  assert.ok(north > 2000 && north < all / 3, `${north} of ${all}`);
  view.update(camera, 750, null, 1);
  assert.ok(view.group.children.reduce((sum, m) => sum + (m.visible ? m.count : 0), 0) < north / 4, 'fog hides the rest');
  view.dispose();
});

test('land cover: the raster for the ground runs the scene\'s way, x = −e', () => {
  const cover = decodeCover({ e0: 0, n0: 0, step: 100, cols: 3, rows: 2, runs: [HOMES, 1, 0, 1, WOODS, 1, WORKS, 1, 0, 2] });
  const { texture, box } = coverTexture(THREE, cover), at = (e, n) => {
    const u = (-e - box[0]) * box[2], v = (n - box[1]) * box[3], k = (Math.floor(v * 2) * 3 + Math.floor(u * 3)) * 2;
    return [texture.image.data[k], texture.image.data[k + 1]];
  };
  assert.deepEqual(at(50, 50), [255, 0]);
  assert.deepEqual(at(150, 50), [0, 0]);
  assert.deepEqual(at(250, 50), [0, 255]);
  assert.deepEqual(at(50, 150), [255, 0]);
  texture.dispose();
});
