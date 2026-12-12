/* Textured models for the 3D window (models/manifest.json, made with Meshy AI). Every model is
   one mesh with one material, in metres: +Y up, +Z bow or front, ships with y = 0 at the
   waterline, the rest standing on y = 0. Full FX loads the HD set (models/hd/: 2048 px paint on the
   larger ships); Lite FX loads the standard set and swaps one ship type to its HD file while the
   binoculars are on it (`hd(key)`). If a file cannot be loaded (offline before it was cached), the
   procedural model stays. */
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

const BASE = new URL('../models/', import.meta.url);
const MAPS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap'];
// HD files Lite FX keeps at once, beyond those in use: each is a few MB of textures.
const HD_SPARE = 2;

const release = (m) => {
  m.geometry.dispose();
  for (const t of MAPS) m.material[t]?.dispose();
  m.material.dispose();
};

/** Loads the manifest and its files; `get(key)` is null until (and unless) that model is in. */
export function createModels(THREE, { hd = false } = {}) {
  const library = new Map();
  const hdFiles = new Map(); // Lite FX: key -> { promise, value, users, used }
  let entries = [];
  let disposed = false;
  const loader = new GLTFLoader();

  // Offline, only the files already cached are asked for: a miss would be a failed request.
  const offline = globalThis.navigator?.onLine === false;
  const at = async (url) => {
    if (offline && !(await globalThis.caches?.match(url).catch(() => null))) throw new Error(`${url}: offline, not cached`);
    return url;
  };

  async function loadFile(entry, file) {
    const gltf = await loader.loadAsync(await at(new URL(file.replace(/^models\//, ''), BASE).href));
    let mesh = null;
    gltf.scene.traverse((o) => { if (!mesh && o.isMesh) mesh = o; });
    if (!mesh) throw new Error(`No mesh in ${file}`);
    mesh.updateWorldMatrix(true, false);
    const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    mesh.geometry.dispose();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    // Meshy's metal maps assume an environment map, which the scene has not: painted steel and
    // plaster would turn black. A little metal keeps the highlights.
    const material = mesh.material;
    material.metalness = Math.min(material.metalness, 0.12);
    return { ...entry, geometry, material, hd: hd && !!entry.hd };
  }

  const ready = (async () => {
    const response = await fetch(await at(new URL('manifest.json', BASE).href));
    if (!response.ok) throw new Error(`models/manifest.json: ${response.status}`);
    entries = await response.json();
    const loaded = await Promise.allSettled(entries.map((e) => loadFile(e, (hd && e.hd?.file) || e.file)));
    for (const r of loaded) {
      if (r.status !== 'fulfilled') continue;
      if (disposed) { release(r.value); continue; }
      r.value.gear = deckGear(THREE, r.value);
      library.set(r.value.key, r.value);
    }
    return library.size;
  })().catch(() => 0);

  /** Drops the HD files nobody wears, beyond the few kept for the next look. */
  function trimHd() {
    const idle = [...hdFiles.entries()].filter(([, f]) => f.value && !f.users).sort((a, b) => a[1].used - b[1].used);
    for (const [key, f] of idle.slice(0, Math.max(0, idle.length - HD_SPARE))) { release(f.value); hdFiles.delete(key); }
  }

  return {
    ready,
    /** True when every model already is the HD one (full FX). */
    hdSet: hd,
    get size() { return library.size; },
    /** HD files loaded on demand (Lite FX), for tests. */
    get hdLoaded() { return [...hdFiles.values()].filter((f) => f.value).length; },
    get(key) { return library.get(key) ?? null; },
    /**
     * Lite FX: the HD version of a model, loaded once; resolves to { geometry, material } or null.
     * Every `hd(key)` is to be matched by a `release(key)` when the ship goes back to its standard look.
     */
    hd(key) {
      if (hd || disposed) return Promise.resolve(null);
      const entry = entries.find((e) => e.key === key);
      if (!entry?.hd) return Promise.resolve(null);
      let f = hdFiles.get(key);
      if (!f) {
        f = { value: null, users: 0, used: 0 };
        f.promise = loadFile(entry, entry.hd.file).then((value) => {
          if (disposed || hdFiles.get(key) !== f) { release(value); return null; }
          f.value = value;
          return value;
        }).catch(() => { hdFiles.delete(key); return null; });
        hdFiles.set(key, f);
      }
      f.users++;
      f.used = performance.now();
      return f.promise;
    },
    release(key) {
      const f = hdFiles.get(key);
      if (!f) return;
      f.users = Math.max(0, f.users - 1);
      f.used = performance.now();
      trimHd();
    },
    dispose() {
      disposed = true;
      for (const m of library.values()) {
        release(m);
        for (const g of m.gear?.geometries ?? []) g.dispose();
        for (const mat of m.gear?.materials ?? []) mat.dispose();
      }
      for (const f of hdFiles.values()) if (f.value) release(f.value);
      library.clear();
      hdFiles.clear();
    }
  };
}

/** A ship's mesh, fitted to the spec's length, beam and depth. Shares the library's geometry. */
export function shipMesh(THREE, model, spec) {
  const mesh = new THREE.Mesh(model.geometry, model.material);
  mesh.name = 'ship-model';
  const sz = spec.L / model.lengthM;
  mesh.scale.set(spec.B / model.widthM, sz, sz);
  mesh.userData.model = model.key;
  if (model.gear) {
    for (let i = 0; i < model.gear.geometries.length; i++) {
      const part = new THREE.Mesh(model.gear.geometries[i], model.gear.materials[i]);
      part.name = 'deck-gear';
      mesh.add(part);
    }
  }
  return mesh;
}

/* ── Deck gear ─────────────────────────────────────────────────────────── */

/*
 * Meshy turns thin deck equipment (pipes, rails, catwalks) into lumps. For the ships whose
 * manifest entry has a `deck`, normalise.mjs cut that cargo deck down to a flat plate; this puts
 * the equipment back as plain geometry in the model's own metres, so it is fitted with the hull.
 * `deck.profile` is [z, deck height, half-breadth] every couple of metres from `from` to `to`.
 */
export function deckGear(THREE, model) {
  const deck = model.deck;
  if (!deck?.profile?.length || deck.gear !== 'tanker') return null;
  const prof = deck.profile;
  const at = (z) => {
    if (z <= prof[0][0]) return prof[0];
    for (let i = 1; i < prof.length; i++) {
      if (z > prof[i][0]) continue;
      const a = prof[i - 1], b = prof[i], t = (z - a[0]) / (b[0] - a[0]);
      return [z, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    }
    return prof.at(-1);
  };
  const parts = { pipe: [], white: [], red: [] };
  const box = (kind, w, h, l, x, y, z, ry = 0) => {
    const g = new THREE.BoxGeometry(w, h, l);
    if (ry) g.rotateY(ry);
    parts[kind].push(g.translate(x, y, z));
  };
  // A cylinder from point a to point b.
  const rod = (kind, r, a, b, sides = 8) => {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
    const len = va.distanceTo(vb);
    if (len < 1e-3) return;
    const g = new THREE.CylinderGeometry(r, r, len, sides, 1, false);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
    g.applyQuaternion(q);
    const mid = va.add(vb).multiplyScalar(0.5);
    parts[kind].push(g.translate(mid.x, mid.y, mid.z));
  };
  const { from, to } = deck;
  const L = to - from;
  const y0 = (z) => at(z)[1];
  const half = (z) => at(z)[2];

  // Cargo lines along the centre line on low stools, from the accommodation to the forecastle.
  const lineEnd = to - 3;
  for (const x of [-1.5, -0.5, 0.5, 1.5]) {
    for (let z = from + 1; z < lineEnd; z += 12) {
      const z2 = Math.min(lineEnd, z + 12);
      rod('pipe', 0.32, [x, y0(z) + 1.1, z], [x, y0(z2) + 1.1, z2]);
    }
  }
  for (let z = from + 3; z < lineEnd; z += 6) box('pipe', 4.2, 0.75, 0.35, 0, y0(z) + 0.4, z);

  // The fore-and-aft catwalk to starboard of the lines, with handrails.
  const cx = 3.6, ch = 2.7;
  for (let z = from; z < to - 2; z += 9) {
    const z2 = Math.min(to - 2, z + 9);
    const a = y0(z) + ch, b = y0(z2) + ch;
    rod('white', 0.06, [cx - 0.6, a + 1, z], [cx - 0.6, b + 1, z2], 5);
    rod('white', 0.06, [cx + 0.6, a + 1, z], [cx + 0.6, b + 1, z2], 5);
    const g = new THREE.BoxGeometry(1.3, 0.14, z2 - z);
    g.rotateX(-Math.atan2(b - a, z2 - z));
    parts.white.push(g.translate(cx, (a + b) / 2, (z + z2) / 2));
    for (const sx of [-0.6, 0.6]) rod('white', 0.12, [cx + sx, y0(z), z], [cx + sx, a, z], 6);
  }

  // The manifold amidships: cross-overs to both sides, valves, and a hose crane on each side.
  const zm = from + L * 0.52;
  for (let i = 0; i < 4; i++) {
    const z = zm - 1.8 + i * 1.2, hw = half(z) - 1.6;
    rod('pipe', 0.28, [-hw, y0(z) + 1.1, z], [hw, y0(z) + 1.1, z]);
    for (const sx of [-1, 1]) {
      rod('red', 0.42, [sx * (hw - 1.2), y0(z) + 0.7, z], [sx * (hw - 1.2), y0(z) + 1.5, z], 10);
      rod('pipe', 0.34, [sx * (hw - 0.1), y0(z) + 1.1, z], [sx * (hw + 0.6), y0(z) + 1.1, z], 10);
    }
  }
  for (const sx of [-1, 1]) {
    box('pipe', 3.2, 0.25, 6.5, sx * (half(zm) - 1.9), y0(zm) + 0.12, zm);
    const zc = zm + 5.5, xc = sx * (half(zc) - 3.2), base = y0(zc);
    rod('white', 0.5, [xc, base, zc], [xc, base + 7.5, zc], 12);
    rod('white', 0.24, [xc, base + 7, zc], [xc - sx * 3.5, base + 13.5, zc - 9], 8);
    rod('white', 0.03, [xc - sx * 3.5, base + 13.5, zc - 9], [xc - sx * 3.5, base + 7, zc - 9], 4);
  }

  // Tank hatches and P/V risers in pairs, every tank.
  for (let z = from + 9; z < to - 8; z += 16) {
    if (Math.abs(z - zm) < 7) continue;
    for (const sx of [-1, 1]) {
      rod('pipe', 0.55, [sx * 6.5, y0(z), z], [sx * 6.5, y0(z) + 0.7, z], 12);
      rod('pipe', 0.12, [sx * 8.5, y0(z), z + 4], [sx * 8.5, y0(z) + 3.2, z + 4], 6);
    }
  }

  // Deck rails along both sides: stanchions and two courses.
  for (let i = 0; i < prof.length - 1; i++) {
    const [za, ya, ha] = prof[i], [zb, yb, hb] = prof[i + 1];
    for (const sx of [-1, 1]) {
      const xa = sx * (ha - 0.25), xb = sx * (hb - 0.25);
      rod('white', 0.04, [xa, ya + 1.0, za], [xb, yb + 1.0, zb], 4);
      rod('white', 0.03, [xa, ya + 0.5, za], [xb, yb + 0.5, zb], 4);
      rod('white', 0.035, [xa, ya, za], [xa, ya + 1.0, za], 4);
    }
  }

  const colors = { pipe: 0xaeb5b8, white: 0xe9ebe6, red: 0xa63a2c };
  const geometries = [], materials = [];
  for (const [kind, list] of Object.entries(parts)) {
    if (!list.length) continue;
    const merged = mergeGeometries(list.map((g) => g.index ? g.toNonIndexed() : g), false);
    for (const g of list) g.dispose();
    merged.computeBoundingSphere();
    geometries.push(merged);
    materials.push(new THREE.MeshStandardMaterial({ color: colors[kind], roughness: kind === 'red' ? 0.55 : 0.7, metalness: 0.08 }));
  }
  return { geometries, materials };
}

/* ── Shore buildings ───────────────────────────────────────────────────── */

// Storeys each building model was made with, for fitting it to a house's height.
const STOREYS = { yali_a: 3, yali_b: 3, apartment_a: 6, apartment_b: 6, house_tile: 2, tower_glass: 25 };
const CELL = 1200;

/**
 * The world's town (colreg3d's instanced boxes and gable roofs, one per house) gets textured
 * buildings near the ship: in each square cell closer than `near` the models stand on the
 * houses' plots, turned like them and fitted to their footprint and storeys; farther cells
 * keep the boxes. The town's night windows are untouched.
 */
export function buildShore(THREE, models, area, town, { near = 2200, seed = 0x5bd1e995 } = {}) {
  const group = new THREE.Group();
  group.name = 'shore-buildings';
  const empty = { group, count: 0, update() {}, dispose() { group.removeFromParent(); } };
  const [walls, roofs] = town?.children ?? [];
  if (!walls?.isInstancedMesh) return empty;
  const has = (k) => !!models.get(k);
  const istanbul = area.id === 'istanbul';
  if (!['house_tile', 'apartment_a', 'yali_a'].some(has)) return empty;

  let s = seed >>> 0;
  const rng = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const first = (...keys) => keys.find(has);
  const choose = (storeys, ground) => {
    if (rng() < 1 / 90 && has('mosque')) return 'mosque';
    if (storeys >= 4) {
      if (istanbul && storeys >= 7 && rng() < 0.2 && has('tower_glass')) return 'tower_glass';
      return first(rng() < 0.5 ? 'apartment_a' : 'apartment_b', 'apartment_a', 'apartment_b', 'house_tile');
    }
    // The Bosphorus waterfront: yalıs low on the shore, village houses up the hill and elsewhere.
    if (istanbul && (storeys === 3 || ground < 14)) return first(rng() < 0.5 ? 'yali_a' : 'yali_b', 'yali_a', 'yali_b', 'house_tile');
    return first('house_tile', 'yali_a', 'apartment_a');
  };

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3(), c = new THREE.Color();
  const cells = new Map();
  const cellOf = (x, z) => {
    const id = `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;
    if (!cells.has(id)) cells.set(id, { cx: (Math.floor(x / CELL) + 0.5) * CELL, cz: (Math.floor(z / CELL) + 0.5) * CELL, walls: [], roofs: [], models: new Map() });
    return cells.get(id);
  };
  let r = 0, count = 0;
  for (let i = 0; i < walls.count; i++) {
    walls.getMatrixAt(i, m4);
    m4.decompose(p, q, sc);
    const storeys = Math.max(1, Math.round((sc.y - 1.8) / 3));
    const cell = cellOf(p.x, p.z);
    cell.walls.push([m4.clone(), walls.instanceColor ? walls.getColorAt(i, c).clone() : null]);
    if (storeys <= 3 && roofs?.isInstancedMesh && r < roofs.count) {
      const rm = new THREE.Matrix4(); roofs.getMatrixAt(r, rm);
      cell.roofs.push([rm, roofs.instanceColor ? roofs.getColorAt(r, c).clone() : null]);
      r++;
    }
    const key = choose(storeys, p.y + 1.2);
    const m = models.get(key);
    if (!m) continue;
    const k = Math.min(1.5, Math.max(0.55, Math.sqrt((sc.x / m.widthM) * (sc.z / m.lengthM)) * 1.05));
    const ky = STOREYS[key] ? Math.min(1.5, Math.max(0.75, (storeys * 3 + 0.6) / (STOREYS[key] * 3 + 0.6))) : 1;
    const kk = key === 'mosque' ? 0.8 : key === 'tower_glass' ? 0.6 : k;
    const scale = new THREE.Vector3(kk, key === 'mosque' ? 0.8 : key === 'tower_glass' ? Math.max(0.45, (storeys * 3.4) / m.heightM) : ky * Math.max(0.85, kk), kk);
    // Half the plots turn their front the other way: no house shows only its back.
    const turn = rng() < 0.5 ? q.clone() : q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI));
    if (!cell.models.has(key)) cell.models.set(key, []);
    cell.models.get(key).push(new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y + 0.4, p.z), turn, scale));
    count++;
  }

  const instanced = (geometry, material, items, name) => {
    const mesh = new THREE.InstancedMesh(geometry, material, items.length);
    mesh.name = name;
    items.forEach(([mat, col], i) => { mesh.setMatrixAt(i, mat); if (col) mesh.setColorAt(i, col); });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
    return mesh;
  };
  const list = [];
  for (const cell of cells.values()) {
    const boxes = [];
    if (cell.walls.length) boxes.push(instanced(walls.geometry, walls.material, cell.walls, 'town-boxes'));
    if (cell.roofs.length) boxes.push(instanced(roofs.geometry, roofs.material, cell.roofs, 'town-roofs'));
    const detailed = [];
    for (const [key, mats] of cell.models) {
      const m = models.get(key);
      detailed.push(instanced(m.geometry, m.material, mats.map((x) => [x, null]), `shore-${key}`));
    }
    list.push({ cx: cell.cx, cz: cell.cz, boxes, detailed, near: null });
  }
  town.visible = false;
  const half = CELL * Math.SQRT1_2;
  return {
    group,
    count,
    /** Models in the cells near the camera, the boxes farther out. */
    update(camera) {
      for (const cell of list) {
        const d = Math.hypot(cell.cx - camera.position.x, cell.cz - camera.position.z) - half;
        const isNear = d < near;
        if (isNear === cell.near) continue;
        cell.near = isNear;
        for (const mesh of cell.detailed) mesh.visible = isNear;
        for (const mesh of cell.boxes) mesh.visible = !isNear;
      }
    },
    dispose() {
      for (const cell of list) for (const mesh of [...cell.boxes, ...cell.detailed]) mesh.dispose();
      town.visible = true;
      group.removeFromParent();
    }
  };
}
