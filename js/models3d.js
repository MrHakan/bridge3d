/* Textured models for the full 3D window (models/manifest.json, made with Meshy AI).
   Lite FX never asks for them. Every model is one mesh with one material, in metres:
   +Y up, +Z bow or front, ships with y = 0 at the waterline, the rest standing on y = 0.
   If a file cannot be loaded (offline before it was cached), the procedural model stays. */
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const BASE = new URL('../models/', import.meta.url);

/** Loads the manifest and its files; `get(key)` is null until (and unless) that model is in. */
export function createModels(THREE) {
  const library = new Map();
  let disposed = false;
  const loader = new GLTFLoader();

  // Offline, only the files already cached are asked for: a miss would be a failed request.
  const offline = globalThis.navigator?.onLine === false;
  const at = async (url) => {
    if (offline && !(await globalThis.caches?.match(url).catch(() => null))) throw new Error(`${url}: offline, not cached`);
    return url;
  };

  async function loadOne(entry) {
    const gltf = await loader.loadAsync(await at(new URL(entry.file.replace(/^models\//, ''), BASE).href));
    let mesh = null;
    gltf.scene.traverse((o) => { if (!mesh && o.isMesh) mesh = o; });
    if (!mesh) throw new Error(`No mesh in ${entry.file}`);
    mesh.updateWorldMatrix(true, false);
    const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    mesh.geometry.dispose();
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    // Meshy's metal maps assume an environment map, which the scene has not: painted steel and
    // plaster would turn black. A little metal keeps the highlights.
    const material = mesh.material;
    material.metalness = Math.min(material.metalness, 0.12);
    return { ...entry, geometry, material };
  }

  const ready = (async () => {
    const response = await fetch(await at(new URL('manifest.json', BASE).href));
    if (!response.ok) throw new Error(`models/manifest.json: ${response.status}`);
    const entries = await response.json();
    const loaded = await Promise.allSettled(entries.map(loadOne));
    for (const r of loaded) {
      if (r.status !== 'fulfilled') continue;
      if (disposed) { r.value.geometry.dispose(); r.value.material.dispose(); continue; }
      library.set(r.value.key, r.value);
    }
    return library.size;
  })().catch(() => 0);

  return {
    ready,
    get size() { return library.size; },
    get(key) { return library.get(key) ?? null; },
    dispose() {
      disposed = true;
      for (const m of library.values()) {
        m.geometry.dispose();
        for (const t of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap']) m.material[t]?.dispose();
        m.material.dispose();
      }
      library.clear();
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
  return mesh;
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
