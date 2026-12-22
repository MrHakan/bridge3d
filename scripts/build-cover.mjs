// What stands on an area's land, for the 3D view: data/areas/<id>-cover.json, a raster of built-up ground
// and woods from OpenStreetMap (ODbL).
//
//   bash scripts/fetch-cover.sh <folder> istanbul …     the sources
//   node scripts/build-cover.mjs <folder> istanbul …    the rasters
//   node scripts/build-cover.mjs --query cover istanbul an area's Overpass query, for the ground or the streets
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { createProjection } from '../js/chart/geo.js';
import { distanceTransform, rasteriseRings } from '../js/chart/grid.js';

const chartOf = (id) => JSON.parse(readFileSync(`data/areas/${id}.json`));

function queryOf(what, id) {
  const { origin, bounds } = chartOf(id);
  const P = createProjection(origin.lat, origin.lon);
  const [s, w] = P.toLatLon(bounds.e0, bounds.n0), [n, e] = P.toLatLon(bounds.e1, bounds.n1);
  const box = [s, w, n, e].map((v) => v.toFixed(4)).join(',');
  // Where nobody has drawn the homes' ground, their streets tell of it (each way's middle is enough).
  if (what === 'streets') return `[out:json][timeout:200];way["highway"~"^(residential|living_street)$"](${box});out ids center qt;`;
  const tags = ['["landuse"~"^(residential|commercial|retail|industrial|forest)$"]', '["natural"="wood"]'];
  return `[out:json][timeout:200];(${tags.flatMap((t) => [`way${t}(${box});`, `relation${t}(${box});`]).join('')});out geom;`;
}

/** What a cell can hold: 0 nothing drawn; homes; shops, offices and works; woods. The later wins where two overlap. */
const HOMES = 1, WORKS = 2, WOODS = 3;
const STEP = 100;
/** How far from the water it is worth drawing (m): what stands farther is behind the first hills. */
const REACH = { [HOMES]: 2500, [WORKS]: 2500, [WOODS]: 3500 };

const kindOf = (t) => (t.landuse === 'residential' ? HOMES
  : /^(commercial|retail|industrial)$/.test(t.landuse ?? '') ? WORKS
    : t.landuse === 'forest' || t.natural === 'wood' ? WOODS : 0);

/** Every ring of an element, [[e, n], …], joined from a relation's pieces. */
function ringsOf(el, P) {
  const en = (g) => g.map((p) => P.toEN(p.lat, p.lon));
  if (el.type === 'way') return el.geometry ? [en(el.geometry)] : [];
  const parts = (el.members ?? []).filter((m) => m.type === 'way' && m.geometry).map((m) => en(m.geometry));
  const same = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.5;
  const rings = [];
  while (parts.length) {
    const ring = parts.pop();
    for (let grown = true; grown && !same(ring[0], ring.at(-1));) {
      grown = false;
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        if (same(ring.at(-1), p[0])) ring.push(...p.slice(1));
        else if (same(ring.at(-1), p.at(-1))) ring.push(...p.reverse().slice(1));
        else continue;
        parts.splice(i, 1);
        grown = true;
        break;
      }
    }
    if (ring.length > 3) rings.push(ring);
  }
  return rings;
}

function build(folder, id) {
  const chart = chartOf(id), { bounds: B, origin, grid: G } = chart;
  const P = createProjection(origin.lat, origin.lon);
  const cols = Math.ceil((B.e1 - B.e0) / STEP), rows = Math.ceil((B.n1 - B.n0) / STEP);
  const cover = new Uint8Array(cols * rows);
  const elements = JSON.parse(readFileSync(`${folder}/${id}-cover.json`)).elements;
  const byKind = [HOMES, WORKS, WOODS].map((k) => elements.filter((el) => kindOf(el.tags ?? {}) === k));
  // A cell is taken at its middle. Even-odd over all of an element's rings, so a relation's holes stay open.
  const grid = { e0: B.e0 + STEP / 2, n0: B.n0 + STEP / 2, step: STEP, cols, rows };
  byKind.forEach((list, k) => {
    for (const el of list) {
      const mask = rasteriseRings(ringsOf(el, P).map((ring) => ring.flat()), grid);
      for (let c = 0; c < mask.length; c++) if (mask[c]) cover[c] = k + 1;
    }
  });
  // Two streets or more in a cell and those beside it are homes too, where nothing else is drawn.
  const streets = new Uint8Array(cols * rows);
  for (const { center } of JSON.parse(readFileSync(`${folder}/${id}-streets.json`)).elements) {
    const [e, n] = P.toEN(center.lat, center.lon), i = Math.floor((e - B.e0) / STEP), j = Math.floor((n - B.n0) / STEP);
    if (i >= 0 && j >= 0 && i < cols && j < rows && streets[j * cols + i] < 255) streets[j * cols + i]++;
  }
  for (let j = 1; j < rows - 1; j++) {
    for (let i = 1; i < cols - 1; i++) {
      const c = j * cols + i;
      if (!cover[c] && 2 * streets[c] + streets[c - 1] + streets[c + 1] + streets[c - cols] + streets[c + cols] >= 3) cover[c] = HOMES;
    }
  }
  // Only on land, and near water she can be on: 5 m deep or more.
  const bin = readFileSync(`data/areas/${G.file}`), heights = new Int16Array(bin.buffer, bin.byteOffset, bin.length / 2);
  const heightAt = (e, n) => heights[Math.min(G.rows - 1, Math.max(0, Math.round((n - G.n0) / G.step))) * G.cols + Math.min(G.cols - 1, Math.max(0, Math.round((e - G.e0) / G.step)))] * G.scale;
  const deep = new Uint8Array(cols * rows), land = new Uint8Array(cols * rows);
  for (let j = 0, c = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++, c++) {
      const e = B.e0 + (i + 0.5) * STEP, n = B.n0 + (j + 0.5) * STEP, h = heightAt(e, n);
      deep[c] = h < -5 ? 1 : 0;
      // The 3D window lays nothing below the waterline, so a cell with some land in it will do.
      land[c] = Math.max(h, heightAt(e - STEP / 2, n), heightAt(e + STEP / 2, n), heightAt(e, n - STEP / 2), heightAt(e, n + STEP / 2)) > 0.5 ? 1 : 0;
    }
  }
  // The gaps between: a cell with three or more of the eight round it built up, or five wooded, is so too. The
  // ground along the water is seldom drawn, and it is what a ship sees first: there two will do, and once more.
  const round = [-cols - 1, -cols, -cols + 1, -1, 1, cols - 1, cols, cols + 1];
  for (let pass = 0; pass < 3; pass++) {
    const before = cover.slice();
    for (let j = 1; j < rows - 1; j++) {
      for (let i = 1; i < cols - 1; i++) {
        const c = j * cols + i, by = [0, 0, 0, 0];
        if (before[c] || !land[c]) continue;
        let water = 0;
        for (const d of round) { by[before[c + d]]++; water += 1 - land[c + d]; }
        if (pass && !water) continue;
        if (by[HOMES] + by[WORKS] >= (water ? 2 : 3)) cover[c] = by[HOMES] >= by[WORKS] ? HOMES : WORKS;
        else if (by[WOODS] >= (water ? 3 : 5)) cover[c] = WOODS;
      }
    }
  }
  const far = distanceTransform(deep, cols, rows, STEP);
  const counts = [0, 0, 0, 0];
  for (let c = 0; c < cover.length; c++) {
    if (!land[c] || far[c] > (REACH[cover[c]] ?? 0)) cover[c] = 0;
    counts[cover[c]]++;
  }
  // Runs of like cells, row after row: kind, length, kind, length, …
  const runs = [];
  for (let c = 0; c < cover.length;) {
    let n = 1;
    while (c + n < cover.length && cover[c + n] === cover[c]) n++;
    runs.push(cover[c], n);
    c += n;
  }
  const out = JSON.stringify({ id, source: 'OpenStreetMap contributors, ODbL 1.0', e0: B.e0, n0: B.n0, step: STEP, cols, rows, runs });
  writeFileSync(`data/areas/${id}-cover.json`, out);
  console.log(`${id}: ${cols}×${rows}, homes ${counts[HOMES]}, works ${counts[WORKS]}, woods ${counts[WOODS]} cells; ${(out.length / 1024).toFixed(0)} KB, ${(gzipSync(out).length / 1024).toFixed(0)} KB gzipped`);
}

const [first, ...rest] = process.argv.slice(2);
if (first === '--query') console.log(queryOf(...rest));
else for (const id of rest) build(first, id);
