/* The models of the 3D window (models/manifest.json): textured ones made with Meshy AI, and, marked `built`, those
   built on the page (ships: js/ship-yard.js; the wheelhouse's devices: js/cabin-devices.js). Every model is
   one mesh with one material, in metres: +Y up, +Z bow or front, ships with y = 0 at the
   waterline, the rest standing on y = 0. Full FX loads the HD set (models/hd/: 2048 px paint on the
   larger ships); Lite FX loads the standard set and swaps one ship type to its HD file while the
   binoculars are on it (`hd(key)`). If a file cannot be loaded (offline before it was cached), the
   procedural model stays. */
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildYardShip, LARGE } from './ship-yard.js';
import { drawPart } from './yard/kit.js';
import { buildDevice } from './cabin-devices.js';
import { createInstanceCells, instancesOf } from './cull3d.js';

const BASE = new URL('../models/', import.meta.url);
const MAPS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap', 'aoMap'];
// HD files Lite FX keeps at once, beyond those in use: each is a few MB of textures.
const HD_SPARE = 2;

const release = (m) => {
  m.geometry.dispose();
  m.dropLarge?.();
  for (const t of MAPS) m.material[t]?.dispose();
  m.material.dispose();
};

/** Loads the manifest and its files; `get(key)` is null until (and unless) that model is in. */
export function createModels(THREE, { hd = false, lite = false, shipLight = null } = {}) {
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
    if (entry.group === 'ships') shipLight?.patch(material, 'hull', entry);
    return { ...entry, geometry, material, hd: hd && !!entry.hd };
  }

  /** A model built here instead of loaded. */
  async function build(entry) {
    // (Lite FX has the bare wheelhouse: nothing to build for it.)
    if (entry.group === 'bridge') return { ...entry, geometry: lite ? new THREE.BufferGeometry() : buildDevice(THREE, entry.key).geometry, material: new THREE.MeshBasicMaterial(), built: true };
    const made = buildYardShip(THREE, entry.key);
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72, metalness: 0.05 });
    shipLight?.patch(material, 'yard', made);
    // The build of her largest sisters, made when the first of them comes.
    let big = null;
    const large = LARGE[entry.key] ? () => (big ??= buildYardShip(THREE, entry.key, true).geometry) : null;
    return { ...entry, ...made, deck: null, material, built: true, large, dropLarge() { big?.dispose(); big = null; } };
  }

  const load = async () => {
    const response = await fetch(await at(new URL('manifest.json', BASE).href));
    if (!response.ok) throw new Error(`models/manifest.json: ${response.status}`);
    entries = await response.json();
    const fetched = Promise.allSettled(entries.filter((e) => !e.built).map((e) => loadFile(e, (hd && e.hd?.file) || e.file))), made = [];
    // Those built here one at a time, a frame between them.
    for (const e of entries) {
      if (!e.built || disposed) continue;
      await new Promise((r) => setTimeout(r));
      made.push(build(e));
    }
    const loaded = [...await Promise.allSettled(made), ...await fetched];
    for (const r of loaded) {
      if (r.status !== 'fulfilled') continue;
      if (disposed) { release(r.value); continue; }
      r.value.gear = deckGear(THREE, r.value, shipLight);
      library.set(r.value.key, r.value);
    }
    return library.size;
  };
  // Nothing is fetched until `start`: the start page needs none of it, and it is most of the site's weight.
  let settle, started = false;
  const ready = new Promise((resolve) => { settle = resolve; });

  /** Drops the HD files nobody wears, beyond the few kept for the next look. */
  function trimHd() {
    const idle = [...hdFiles.entries()].filter(([, f]) => f.value && !f.users).sort((a, b) => a[1].used - b[1].used);
    for (const [key, f] of idle.slice(0, Math.max(0, idle.length - HD_SPARE))) { release(f.value); hdFiles.delete(key); }
  }

  return {
    /** Resolves once the library is in (to its size; 0 when it did not come). */
    ready,
    /** Fetches the library, once. */
    start() {
      if (started || disposed) return;
      started = true;
      load().catch(() => 0).then(settle);
    },
    /** True when every model already is the HD one (full FX). */
    hdSet: hd,
    get size() { return library.size; },
    /** How many of them were built here, not loaded. */
    get built() { return [...library.values()].filter((m) => m.built).length; },
    /** Deck gear drawn per model, in triangles, for tests. */
    get decks() {
      return Object.fromEntries([...library.values()].filter((m) => m.gear)
        .map((m) => [m.key, m.gear.geometries.reduce((n, g) => n + g.getAttribute('position').count / 3, 0)]));
    },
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
      if (!entry?.hd || entry.built) return Promise.resolve(null);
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
        for (const mat of m.gear?.materials ?? []) { mat.map?.dispose(); mat.dispose(); }
      }
      for (const f of hdFiles.values()) if (f.value) release(f.value);
      library.clear();
      hdFiles.clear();
    }
  };
}

/** A pixel at the ship this wide (m) or more, and what is thin on her (js/yard/kit.js) is not drawn: 700 m off with the naked eye. */
const THIN_LOST = 0.7;
/** A built ship's `onBeforeRender`. The ships of a type share a geometry, so each says it anew before she is drawn. */
function thinOut(renderer, scene, camera, geometry) {
  const m = this.matrixWorld.elements, c = camera.matrixWorld.elements;
  const off = Math.hypot(m[12] - c[12], m[13] - c[13], m[14] - c[14]) - geometry.boundingSphere.radius * this.scale.z;
  const pixel = 2 * off / (camera.projectionMatrix.elements[5] * renderer.domElement.height);
  drawPart(geometry, pixel > THIN_LOST, this.userData.gate);
}

/** A ship's mesh, fitted to the spec's length, beam and depth. Shares the library's geometry. */
export function shipMesh(THREE, model, spec) {
  const mesh = new THREE.Mesh(spec.L >= LARGE[model.key] ? model.large?.() ?? model.geometry : model.geometry, model.material);
  mesh.name = 'ship-model';
  const sz = spec.L / model.lengthM;
  mesh.scale.set(spec.B / model.widthM, sz, sz);
  mesh.userData.model = model.key;
  if (model.built) { mesh.onBeforeRender = thinOut; mesh.userData.deckM = model.top * sz; }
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
 * Meshy turns thin deck equipment (pipes, rails, catwalks) and deck cargo (container stacks, hatch
 * covers) into lumps. For the ships whose manifest entry has a `deck`, normalise.mjs cut that cargo
 * deck down to a flat plate; this puts the equipment back as plain geometry in the model's own
 * metres, so it is fitted with the hull. `deck.profile` is [z, deck height, half-breadth] every
 * couple of metres from `from` to `to`. A container ship's `deck.bays` are its cargo blocks and
 * `deck.house` the accommodation between them (z from/to); `deck.cranes` are the crane pedestals
 * a bulk carrier keeps (z on the centre line). For cruise ships and tankers, the cut removes the
 * entire superstructure: the profile is the hull's top and the gear is everything above it (a
 * tanker's `deck.cargo` is its cargo deck, `deck.house` the accommodation aft).
 */
export function deckGear(THREE, model, shipLight = null) {
  const deck = model.deck;
  const build = deck?.profile?.length && DECKS[deck.gear];
  if (!build) return null;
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
  const parts = { pipe: [], white: [], red: [], cover: [], hatch: [], box: [], house: [], soot: [], glass: [], funnel: [], balcony: [], orange: [], teak: [], pool: [] };
  const box = (kind, w, h, l, x, y, z, ry = 0) => {
    const g = new THREE.BoxGeometry(w, h, l);
    if (ry) g.rotateY(ry);
    parts[kind].push(g.translate(x, y, z));
    return g;
  };
  // A cylinder from point a to point b (open: no end caps).
  const rod = (kind, r, a, b, sides = 8, open = false) => {
    const va = new THREE.Vector3(...a), vb = new THREE.Vector3(...b);
    const len = va.distanceTo(vb);
    if (len < 1e-3) return;
    const g = new THREE.CylinderGeometry(r, r, len, sides, 1, open);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), vb.clone().sub(va).normalize());
    g.applyQuaternion(q);
    const mid = va.add(vb).multiplyScalar(0.5);
    parts[kind].push(g.translate(mid.x, mid.y, mid.z));
  };
  const { from, to } = deck;
  const y0 = (z) => at(z)[1];
  const half = (z) => at(z)[2];
  build({ THREE, deck, parts, box, rod, y0, half, from, to, L: to - from, prof });

  // Deck rails along both sides: stanchions and two courses.
  for (let i = 0; i < prof.length - 1; i++) {
    const [za, ya, ha] = prof[i], [zb, yb, hb] = prof[i + 1];
    for (const sx of [-1, 1]) {
      const xa = sx * (ha - 0.25), xb = sx * (hb - 0.25);
      // Three-sided and open: a rail is a hair at any range, and there are hundreds of them.
      rod('white', 0.04, [xa, ya + 1.0, za], [xb, yb + 1.0, zb], 3, true);
      rod('white', 0.03, [xa, ya + 0.5, za], [xb, yb + 0.5, zb], 3, true);
      rod('white', 0.035, [xa, ya, za], [xa, ya + 1.0, za], 3, true);
    }
  }

  const colors = { pipe: 0xaeb5b8, white: 0xe9ebe6, red: 0xa63a2c, cover: 0x46544c, hatch: 0x8a3a2b, soot: 0x26282a, glass: 0x24303c, funnel: 0x1d3557,
    orange: 0xe2622a, teak: 0x9c7a55, pool: 0x3a9fc4 };
  const maps = { box: corrugation, house: windows, balcony: balconies };
  const geometries = [], materials = [];
  for (const [kind, list] of Object.entries(parts)) {
    if (!list.length) continue;
    const merged = mergeGeometries(list.map((g) => g.index ? g.toNonIndexed() : g), false);
    for (const g of list) g.dispose();
    merged.computeBoundingSphere();
    geometries.push(merged);
    materials.push(maps[kind]
      ? new THREE.MeshStandardMaterial({ vertexColors: kind === 'box', map: maps[kind](THREE), roughness: 0.8, metalness: 0.05 })
      : new THREE.MeshStandardMaterial({ color: colors[kind], roughness: kind === 'red' ? 0.55 : 0.7, metalness: 0.08 }));
  }
  if (shipLight) {
    const kinds = Object.keys(parts).filter((k) => parts[k].length);
    materials.forEach((m, i) => shipLight.patch(m, ['house', 'balcony', 'glass', 'box'].includes(kinds[i]) ? kinds[i] : 'plain', model));
  }
  return { geometries, materials };
}

/**
 * Oil or chemical tanker. Meshy's accommodation came out as a blotchy box under a forest of lumps
 * (no funnel) and its foremast as a bent pole, so normalise.mjs cut the hull down to its deck from
 * stern to stem and this draws it all: on the cargo deck (`deck.cargo`) the cargo lines, catwalk,
 * manifold with hose cranes and tank hatches; the house aft (`deck.house`) with its funnel and radar
 * mast; the free-fall lifeboat and mooring winches on the poop; the windlasses and foremast forward.
 */
function tankerDeck({ THREE, deck, parts, box, rod, y0, half }) {
  const [from, to] = deck.cargo ?? [deck.from, deck.to], L = to - from;
  // Cargo lines along the centre line on low stools, from the accommodation to the forecastle.
  const lineEnd = to - 3;
  for (const x of [-1.5, -0.5, 0.5, 1.5]) {
    for (let z = from + 1; z < lineEnd; z += 12) {
      const z2 = Math.min(lineEnd, z + 12);
      rod('pipe', 0.32, [x, y0(z) + 1.1, z], [x, y0(z2) + 1.1, z2]);
    }
  }
  for (let z = from + 3; z < lineEnd; z += 6) box('pipe', 4.2, 0.75, 0.35, 0, y0(z) + 0.4, z);

  // The fore-and-aft catwalk to starboard of the lines, from the house front to the forecastle: a
  // walkway with toe plates and handrails on H-frames (two legs and a cross-tree) every 9 m and at
  // its fore end, so it reads as a structure standing on the deck and not a line floating over it.
  const cx = 3.6, ch = 1.9, cz0 = deck.house ? deck.house[1] : from, cz1 = to - 2;
  const frame = (z) => {
    const a = y0(z) + ch;
    for (const sx of [-0.56, 0.56]) rod('pipe', 0.16, [cx + sx, y0(z), z], [cx + sx, a - 0.15, z], 6);
    box('pipe', 1.6, 0.25, 0.25, cx, a - 0.3, z);
  };
  frame(cz1);
  for (let z = cz0; z < cz1; z += 9) {
    const z2 = Math.min(cz1, z + 9);
    const a = y0(z) + ch, b = y0(z2) + ch, tilt = -Math.atan2(b - a, z2 - z);
    const g = new THREE.BoxGeometry(1.3, 0.3, Math.hypot(z2 - z, b - a));
    g.rotateX(tilt);
    parts.white.push(g.translate(cx, (a + b) / 2, (z + z2) / 2));
    for (const sx of [-0.62, 0.62]) {
      rod('white', 0.06, [cx + sx, a + 1.05, z], [cx + sx, b + 1.05, z2], 5);
      rod('white', 0.04, [cx + sx, a + 0.55, z], [cx + sx, b + 0.55, z2], 3, true);
      for (let k = 0; k < 3; k++) {
        const t = k / 3, zz = z + (z2 - z) * t, yy = a + (b - a) * t;
        rod('white', 0.045, [cx + sx, yy, zz], [cx + sx, yy + 1.05, zz], 3, true);
      }
    }
    frame(z);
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
  if (!deck.house) return;

  // The house aft, stepped as a tanker's is: a plain deck and a deck of cabins the full plan, two
  // more of cabins narrower and shorter aft, the wheelhouse on top with its wings out to the ship's
  // sides. Abaft the wheelhouse a casing carries the funnel: tapered, raked aft, navy with a white
  // band under the soot, two exhaust pipes out of its crown. Radar mast on the wheelhouse top.
  const DECK = 2.9, [h0, h1] = deck.house, l = h1 - h0, base = y0((h0 + h1) / 2);
  const beam = 2 * Math.min(half(h0), half(h1)), w = beam * 0.78, wu = beam * 0.65, lu = l - 3.5;
  // The plain deck reaches down to the deck plate at both ends (the deck rises forward).
  const foot = Math.min(y0(h0), y0(h1));
  box('white', w, base + DECK - foot, l, 0, (foot + base + DECK) / 2, (h0 + h1) / 2);
  cabins(THREE, parts, w, 1, l, base + DECK, (h0 + h1) / 2);
  cabins(THREE, parts, wu, 2, lu, base + 2 * DECK, h1 - lu / 2);
  box('white', w + 0.1, 0.18, l + 0.1, 0, base + 2 * DECK + 0.09, (h0 + h1) / 2);
  const top = base + 4 * DECK, wl = 9, wz = h1 - wl / 2, ww = wu * 0.92;
  box('white', ww, DECK, wl, 0, top + DECK / 2, wz);
  box('glass', ww + 0.08, 0.9, wl + 0.08, 0, top + 1.75, wz);
  box('soot', ww + 0.1, 0.25, wl + 0.1, 0, top + DECK + 0.12, wz);
  box('white', beam - 0.6, 0.35, 3.2, 0, top + 0.18, h1 - 1.6);
  box('white', beam - 0.6, 1.1, 0.12, 0, top + 0.9, h1 - 0.05);
  for (const sx of [-1, 1]) {
    box('white', 0.12, 1.1, 3.2, sx * (beam / 2 - 0.3), top + 0.9, h1 - 1.6);
    for (const z of [h1 - 0.5, h1 - 2.7]) rod('white', 0.12, [sx * wu / 2, top - 2.6, z], [sx * (beam / 2 - 0.5), top, z], 4);
  }
  const fz = h1 - wl - 3.4, cy = top + 2.5;
  box('white', 5.2, 2.5, 6, 0, top + 1.25, fz);
  // The stack in slices between heights (from the casing top): each a box tapered and raked aft.
  const FH = 5.5, rake = 1.4, stack = (mat, ya, yb) => {
    const g = new THREE.BoxGeometry(1, 1, 1), p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) {
      const t = (p.getY(i) < 0 ? ya : yb) / FH;
      p.setXYZ(i, p.getX(i) * (4.2 - t), cy + (p.getY(i) < 0 ? ya : yb), fz - t * rake + p.getZ(i) * (4.5 - 1.3 * t));
    }
    g.computeVertexNormals();
    parts[mat].push(g);
  };
  stack('funnel', 0, FH - 1.8);
  stack('white', FH - 1.8, FH - 1);
  stack('soot', FH - 1, FH);
  for (const sx of [-0.6, 0.6]) rod('soot', 0.4, [sx, cy + FH - 0.2, fz - rake], [sx, cy + FH + 0.8, fz - rake], 10);
  const mt = top + DECK + 0.25, mh = 8.5;
  rod('white', 0.22, [0, mt, wz], [0, mt + mh, wz], 8);
  box('white', 5.5, 0.18, 0.35, 0, mt + mh - 1.9, wz);
  box('white', 0.16, 0.16, 1.0, 0, mt + mh - 1.1, wz + 0.5);
  box('soot', 3.8, 0.2, 0.3, 0, mt + mh - 0.95, wz + 1.0);
  box('white', 0.16, 0.16, 1.3, 0, mt + mh - 4.4, wz - 0.65);
  box('soot', 2.6, 0.2, 0.3, 0, mt + mh - 4.25, wz - 1.3);

  // The poop deck aft: the free-fall lifeboat on its skid on the centre line, bow down over the
  // transom, the skid on deck-seated legs and a hoist frame over its head; a mooring winch each
  // side, bitts, and a rail across the transom either side of the skid.
  const zs = deck.from, ys = y0(zs), slope = Math.tan(0.56), up = zs + 7.5, sh = 5.6;
  const skid = (z) => ys + sh - (up - z) * slope;
  for (const sx of [-1.1, 1.1]) {
    rod('white', 0.14, [sx, skid(up), up], [sx, skid(zs - 1.5), zs - 1.5], 4);
    for (const z of [up, zs + 3]) rod('pipe', 0.16, [sx * 1.4, y0(z), z], [sx, skid(z), z], 6);
    rod('white', 0.16, [sx * 2, ys, up - 1.2], [sx * 2, ys + sh + 3.2, up - 1.2], 6);
  }
  box('white', 4.4, 0.3, 0.3, 0, ys + sh + 3.2, up - 1.2);
  const bz = zs + 2.6, boat = new THREE.SphereGeometry(1, 12, 6);
  parts.orange.push(boat.scale(1.4, 1.2, 4).rotateX(-0.56).translate(0, skid(bz) + 0.95, bz));
  for (const sx of [-1, 1]) {
    const x = sx * Math.min(7, half(zs + 7) - 4);
    box('cover', 2.2, 1.4, 3.2, x, y0(zs + 7) + 0.7, zs + 7);
    rod('soot', 0.75, [x - 1.6, y0(zs + 7) + 0.9, zs + 7], [x + 1.6, y0(zs + 7) + 0.9, zs + 7], 10);
    for (const dz of [2.5, 4.2]) rod('cover', 0.3, [sx * (half(zs + dz) - 1.5), ys, zs + dz], [sx * (half(zs + dz) - 1.5), ys + 0.8, zs + dz], 8);
    const hs = half(zs + 0.2) - 0.25;
    rod('white', 0.04, [sx * 2.4, ys + 1, zs + 0.2], [sx * hs, ys + 1, zs + 0.2], 3, true);
    rod('white', 0.03, [sx * 2.4, ys + 0.5, zs + 0.2], [sx * hs, ys + 0.5, zs + 0.2], 3, true);
    rod('white', 0.05, [sx * 2.4, ys, zs + 0.2], [sx * 2.4, ys + 1, zs + 0.2], 4);
  }

  // The forecastle: a windlass each side with its chain pipe to the hawse, bitts, a breakwater, and
  // the foremast with its lamp platform on the centre line.
  const zf = to + 4;
  for (const sx of [-1, 1]) {
    const x = sx * Math.min(3.2, half(zf) - 2), y = y0(zf);
    box('cover', 2.2, 1.3, 2.6, x, y + 0.65, zf);
    box('soot', 0.7, 1.5, 0.7, x, y + 0.75, zf + 1.8);
    rod('soot', 0.22, [x, y + 0.2, zf + 2.2], [sx * (half(zf + 5) - 0.5), y - 0.8, zf + 5], 6);
    const bz = to + 1;
    rod('cover', 0.3, [sx * (half(bz) - 1.5), y0(bz), bz], [sx * (half(bz) - 1.5), y0(bz) + 0.8, bz], 8);
  }
  box('white', 2 * (half(to) - 1.2), 1.3, 0.2, 0, y0(to) + 0.65, to);
  const mz = deck.to - 6, my = y0(mz);
  rod('white', 0.26, [0, my, mz], [0, my + 6, mz], 10);
  rod('white', 0.18, [0, my + 6, mz], [0, my + 11, mz], 8);
  box('white', 2.2, 0.15, 1.6, 0, my + 8.2, mz);
  box('white', 3, 0.14, 0.2, 0, my + 10.2, mz);
}

// Container paint: mostly blues, reds and greys, a few bright boxes.
const BOX_PAINT = [0x1f4e79, 0x2d6aa3, 0x1f4e79, 0x8fa9c2, 0xb23a2e, 0x8b2f25, 0xb23a2e, 0xc9772e, 0xd9b23a,
  0x2f6b3f, 0x5e7a3a, 0x7a7f84, 0x7a7f84, 0xd8d8d2, 0x6b4a3a, 0xa23b6e, 0x3d3d40, 0xcfc8b4];

/**
 * Container ship: 40 ft boxes stacked on the hatch covers bay by bay, rows across what the beam
 * takes, stacks lower near the bow and at the sides, and a lashing bridge between the bays. The
 * paint is seeded by the deck, so every ship of the type carries the same cargo.
 */
function containerDeck({ THREE, deck, parts, box, rod, y0, half }) {
  const FEU = 12.19, W = 2.44, H = 2.59, GAP = 1.1, ROW = 2.5, COVER = 1.5;
  let seed = deck.profile.length * 7919 + 17;
  const rand = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const paint = BOX_PAINT.map((c) => new THREE.Color(c));
  const tint = (g, c) => {
    const n = g.getAttribute('position').count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  };
  const blocks = deck.bays ?? [[deck.from, deck.to]];
  const fore = Math.max(...blocks.map(([, b]) => b));
  for (const [a, b] of blocks) {
    const n = Math.max(1, Math.floor((b - a - 1.2 + GAP) / (FEU + GAP)));
    const span = n * FEU + (n - 1) * GAP;
    const bays = [];
    for (let i = 0, z = (a + b) / 2 - span / 2; i < n; i++, z += FEU + GAP) bays.push([z, z + FEU]);
    const widths = [];
    for (const [z0, z1] of bays) {
      const zc = (z0 + z1) / 2, base = Math.max(y0(z0), y0(z1));
      const rows = Math.floor(2 * (Math.min(half(z0), half(z1), half(zc)) - 1) / ROW);
      const width = rows * ROW;
      widths.push(width);
      box('cover', width + 0.6, COVER + 0.3, FEU + 0.4, 0, base + COVER / 2 - 0.15, zc);
      // Two tiers fewer in the last bays before the forecastle, so the bridge keeps its view.
      const low = fore - z1 < 30 ? 1 : 0;
      let colour = null;
      for (let r = 0; r < rows; r++) {
        const x = -width / 2 + ROW * (r + 0.5), outer = r === 0 || r === rows - 1;
        let tiers = 4 + (rand() < 0.55 ? 1 : 0) - low - (outer && rand() < 0.5 ? 1 : 0);
        if (rand() < 0.04) tiers = rand() < 0.5 ? 0 : 1;
        for (let t = 0; t < tiers; t++) {
          if (!colour || rand() < 0.6) colour = paint[Math.floor(rand() * paint.length)];
          tint(box('box', W, H - 0.04, FEU - 0.08, x, base + COVER + H * (t + 0.5), zc), colour);
        }
      }
    }
    // Lashing bridges: posts every second row, two walkways, between each pair of bays.
    for (let i = 1; i < bays.length; i++) {
      const z = (bays[i - 1][1] + bays[i][0]) / 2, w = Math.min(widths[i - 1], widths[i]);
      const base = y0(z) + COVER, top = base + 2 * H;
      for (let x = -w / 2; x <= w / 2 + 0.01; x += 2 * ROW) rod('pipe', 0.09, [x, base, z], [x, top, z], 4, true);
      for (const y of [base + H, top]) {
        box('pipe', w, 0.08, 0.8, 0, y, z);
        rod('pipe', 0.03, [-w / 2, y + 1, z + 0.35], [w / 2, y + 1, z + 0.35], 3, true);
      }
    }
  }
  if (deck.house) house({ THREE, deck, parts, box, rod, y0, half });
}

/**
 * Decks of cabins as one block (w wide, l long, its floor at y): BoxGeometry's faces are +x, -x,
 * +y, -y, +z, -z, four corners each. One window cell per deck and 2.6 m on the walls; the roof and
 * floor sample plain plating.
 */
function cabins(THREE, parts, w, decks, l, y, zc) {
  const DECK = 2.9, PITCH = 2.6, g = new THREE.BoxGeometry(w, decks * DECK, l);
  const uv = g.getAttribute('uv'), across = [l, l, 0, 0, w, w];
  for (let f = 0; f < 6; f++) {
    for (let i = f * 4; i < f * 4 + 4; i++) {
      if (!across[f]) uv.setXY(i, 0.05, 0.9);
      else uv.setXY(i, uv.getX(i) * Math.max(1, Math.round(across[f] / PITCH)), uv.getY(i) * decks);
    }
  }
  parts.house.push(g.translate(0, y + decks * DECK / 2, zc));
}

/**
 * A container ship's accommodation: two decks of plain plating, five of cabins with a window each
 * 2.6 m, the wheelhouse on top with a glass band and its wings out to the ship's sides on brackets,
 * the funnel abaft it in the company blue and the radar mast.
 */
function house({ THREE, deck, parts, box, rod, y0, half }) {
  const [z0, z1] = deck.house, zc = (z0 + z1) / 2, l = z1 - z0;
  const DECK = 2.9, PLAIN = 2, n = 7, base = y0(zc), top = base + n * DECK;
  const beam = 2 * Math.min(half(z0), half(z1)), w = beam * 0.78;
  box('white', w, PLAIN * DECK, l, 0, base + PLAIN * DECK / 2, zc);
  cabins(THREE, parts, w, n - PLAIN, l, base + PLAIN * DECK, zc);
  // The wheelhouse at the block's fore end: white, a dark glass band round it, the roof.
  const wl = l * 0.55, wz = z1 - wl / 2, ww = w * 0.82;
  box('white', ww, DECK, wl, 0, top + DECK / 2, wz);
  box('glass', ww + 0.08, 0.9, wl + 0.08, 0, top + 1.75, wz);
  box('soot', ww + 0.1, 0.25, wl + 0.1, 0, top + DECK + 0.12, wz);
  // The wings: deck, dodger and ends, carried on two brackets a side off the house front.
  box('white', beam - 0.6, 0.35, 3.2, 0, top + 0.18, z1 - 1.6);
  box('white', beam - 0.6, 1.1, 0.12, 0, top + 0.9, z1 - 0.05);
  for (const s of [-1, 1]) {
    box('white', 0.12, 1.1, 3.2, s * (beam / 2 - 0.3), top + 0.9, z1 - 1.6);
    for (const z of [z1 - 0.5, z1 - 2.7]) rod('white', 0.12, [s * w / 2, top - 2.6, z], [s * (beam / 2 - 0.5), top, z], 4);
  }
  // The funnel clear abaft the wheelhouse, a soot band at its crown.
  const fz = z0 + 1.9;
  box('funnel', 4.6, 6.5, 3.2, 0, top + 3.25, fz);
  box('soot', 4.7, 1.2, 3.3, 0, top + 6.5 + 0.6, fz);
  // Radar mast on the wheelhouse top, clear of the funnel: a post, a yard and two scanners on
  // their arms.
  const mt = top + DECK + 0.25, mh = 8.5;
  rod('white', 0.22, [0, mt, wz], [0, mt + mh, wz], 8);
  box('white', 5.5, 0.18, 0.35, 0, mt + mh - 1.9, wz);
  box('white', 0.16, 0.16, 1.0, 0, mt + mh - 1.1, wz + 0.5);
  box('soot', 3.8, 0.2, 0.3, 0, mt + mh - 0.95, wz + 1.0);
  box('white', 0.16, 0.16, 1.3, 0, mt + mh - 4.4, wz - 0.65);
  box('soot', 2.6, 0.2, 0.3, 0, mt + mh - 4.25, wz - 1.3);
}

/**
 * Bulk carrier: a hatch coaming and a pair of rolling covers on each hold between the cranes, a
 * masthouse under each crane and a crutch post under each boom's end.
 */
function bulkDeck({ deck, box, y0, half, from, to }) {
  const cranes = [...(deck.cranes ?? [])].sort((a, b) => a - b);
  const stops = [from + 1.5, ...cranes.flatMap((c) => [c - 3.6, c + 3.6]), to - 2];
  for (let i = 0; i + 1 < stops.length; i += 2) {
    const z0 = stops[i], z1 = stops[i + 1], l = z1 - z0;
    if (l < 6) continue;
    const zc = (z0 + z1) / 2, y = Math.max(y0(z0), y0(z1)), w = 1.2 * Math.min(half(z0), half(z1));
    box('hatch', w, 1.9, l, 0, y + 0.8, zc);
    box('hatch', w + 0.5, 0.75, l + 0.5, 0, y + 2.1, zc);
    // The panels' meeting line and the cross stiffeners on top.
    box('pipe', 0.35, 0.3, l + 0.5, 0, y + 2.55, zc);
    for (let z = z0 + 1.2; z < z1 - 0.6; z += 2.4) box('hatch', w + 0.3, 0.28, 0.35, 0, y + 2.6, z);
    // Coaming stays along both sides.
    for (let z = z0 + 1; z < z1; z += 3) for (const s of [-1, 1]) box('hatch', 0.5, 1.2, 0.12, s * (w / 2 + 0.25), y + 0.6, z);
  }
  for (const z of cranes) box('pipe', 4.5, 2.4, 4.5, 0, y0(z) + 1.2, z);
  for (const [z, top] of deck.crutches ?? []) {
    const y = y0(z) + 2.4;
    box('pipe', 0.35, top - y, 0.35, 0, (y + top) / 2, z);
    box('pipe', 1.4, 0.25, 0.6, 0, top - 0.12, z);
  }
}

/**
 * A stack of decks on a plan: walls round the plan (x, z points; closed unless `open`), a roof and
 * a floor. The walls take one texture cell per `pitch` metres along the plan and per `deck` metres
 * up from `v0`; roof and floor sample the cell at `flat` (plain plating).
 */
function prism(THREE, plan, ya, yb, { pitch = 1, deck = 1, v0 = ya, flat = [0.05, 0.9], open = false } = {}) {
  let pts = plan;
  if (!open) {
    // Walls face out: walk the plan with the +x side from fore to aft (negative area in x, z).
    let area = 0;
    for (let i = 0; i < pts.length; i++) {
      const [xa, za] = pts[i], [xb, zb] = pts[(i + 1) % pts.length];
      area += xa * zb - xb * za;
    }
    if (area > 0) pts = [...pts].reverse();
  }
  const pos = [], uv = [];
  let run = 0;
  const n = open ? pts.length - 1 : pts.length;
  for (let i = 0; i < n; i++) {
    const [xa, za] = pts[i], [xb, zb] = pts[(i + 1) % pts.length];
    const len = Math.hypot(xb - xa, zb - za);
    const u0 = run / pitch, u1 = (run + len) / pitch, va = (ya - v0) / deck, vb = (yb - v0) / deck;
    run += len;
    pos.push(xa, ya, za, xb, ya, zb, xb, yb, zb, xa, ya, za, xb, yb, zb, xa, yb, za);
    uv.push(u0, va, u1, va, u1, vb, u0, va, u1, vb, u0, vb);
  }
  const walls = new THREE.BufferGeometry();
  walls.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  walls.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  walls.computeVertexNormals();
  if (open) return [walls];
  const cap = (y, up) => {
    // ShapeGeometry faces +z; turned about x it faces up (roof) or down (floor).
    const g = new THREE.ShapeGeometry(new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, up ? -z : z))));
    g.rotateX(up ? -Math.PI / 2 : Math.PI / 2);
    const a = g.getAttribute('uv');
    for (let i = 0; i < a.count; i++) a.setXY(i, flat[0], flat[1]);
    return g.translate(0, y, 0).toNonIndexed();
  };
  return [walls, cap(yb, true), cap(ya, false)];
}

/**
 * Cruise ship. Meshy melted the whole superstructure (smeared decks, lumpy boats), so normalise.mjs
 * cut it down to the hull and this builds it on level decks from the hull's top amidships: the
 * promenade with the lifeboats in a recess along each side, two stacks of balcony cabins with the
 * bridge deck between them, its wings out past the sides, the sun-deck house, the pool and the
 * funnel aft, the windlasses on the forecastle. Each stack ends in a blunt rounded front and steps
 * back fore and aft as it rises.
 */
function cruiseDeck({ THREE, parts, rod, box, y0, half, prof }) {
  const DECK = 2.9, B = y0(0), low = Math.min(...prof.map((p) => p[1])) - 0.4;
  const BOATS = [-88, 60], RECESS = 4.5;
  // The promenade is recessed over the lifeboats, flush with the side elsewhere (a metre's ramp).
  const promenade = (z) => {
    const d = Math.min(z - (BOATS[0] - 9), BOATS[1] + 7 - z);
    return d <= 0 ? 0.4 : d >= 1 ? RECESS : 0.4 + (RECESS - 0.4) * d;
  };
  const plan = (za, zf, inset, breaks = []) => {
    const hw = (z) => Math.max(1, half(z) - inset(z));
    const R = 0.4 * hw(zf), zn = zf - R, side = [];
    for (let t = 6; t >= 0; t--) {
      const a = (t / 6) * Math.PI / 2;
      side.push([hw(zn) * Math.cos(a), zn + R * Math.sin(a)]);
    }
    const zs = new Set([za + 1.5, ...breaks.filter((z) => z > za + 1.5 && z < zn)]);
    for (let z = zn - 6; z > za + 1.5; z -= 6) zs.add(z);
    for (const z of [...zs].sort((a, b) => b - a)) side.push([hw(z), z]);
    side.push([hw(za) - 1.5, za]);
    return [...side, ...side.slice(1).reverse().map(([x, z]) => [-x, z])];
  };
  const add = (kind, geoms) => parts[kind].push(...geoms);
  const flush = () => 0.3;
  const breaks = [BOATS[0] - 9, BOATS[0] - 8, BOATS[1] + 6, BOATS[1] + 7];

  // The promenade, two decks of big windows, and the lifeboats under the cabins' overhang.
  const yA = B + 2 * 3;
  add('house', prism(THREE, plan(-134, 92, promenade, breaks), low, yA, { pitch: 3.2, deck: 3, v0: B }));
  for (let i = 0; i < 9; i++) {
    const z = BOATS[0] + (i * (BOATS[1] - BOATS[0])) / 8;
    for (const s of [-1, 1]) {
      const x = s * (half(z) - 2.3), y = B + 3.4;
      const hull = new THREE.SphereGeometry(1, 10, 4, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
      parts.white.push(hull.scale(1.8, 1.2, 5.1).translate(x, y, z));
      const top = new THREE.SphereGeometry(1, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2);
      parts.orange.push(top.scale(1.8, 1.6, 5.1).translate(x, y, z));
      // Two davits off the recess wall, a fall down to the boat from each.
      for (const dz of [-3.2, 3.2]) {
        const wall = s * (half(z + dz) - RECESS), head = [x, yA - 0.5, z + dz];
        rod('white', 0.16, [wall, yA - 0.2, z + dz], head, 4);
        rod('pipe', 0.05, head, [x, y + 1.5, z + dz], 3, true);
      }
    }
  }

  // Four decks of balcony cabins over the promenade, flush with the side.
  const yW = yA + 4 * DECK;
  add('balcony', prism(THREE, plan(-138, 90, flush), yA, yW, { pitch: 3.4, deck: DECK, v0: yA, flat: [0.02, 0.97] }));
  // The bridge deck: windows along the sides, the wheelhouse's glass round the nose, and the wings
  // out past the ship's sides with their dodgers.
  const yC = yW + DECK, bridgePlan = plan(-126, 86, () => 0.6);
  add('house', prism(THREE, bridgePlan, yW, yC, { pitch: 2.6, deck: DECK, v0: yW }));
  // Round the nose from the port side to starboard, so the open strip faces out.
  const fore = bridgePlan.filter(([x, z]) => x >= 0 && z > 70).map(([x, z]) => [x * 1.01 + 0.05, z + 0.05]);
  const nose = [...fore.slice(1).reverse().map(([x, z]) => [-x, z]), ...fore];
  add('glass', prism(THREE, nose, yW + 1.0, yW + 2.3, { open: true }));
  const wz = 74, ww = 2 * half(wz) + 2.4;
  box('white', ww, 0.35, 4, 0, yW + 0.18, wz);
  box('white', ww, 1.1, 0.12, 0, yW + 0.9, wz + 2);
  for (const s of [-1, 1]) {
    box('white', 0.12, 1.1, 4, s * (ww / 2 - 0.06), yW + 0.9, wz);
    box('glass', 1.3, 1.3, 3.6, s * (ww / 2 - 0.9), yW + 1.65, wz);
  }
  // Four more decks of balconies, set back from the bridge front and from the stern.
  const yR = yC + 4 * DECK;
  add('balcony', prism(THREE, plan(-126, 80, () => 0.6), yC, yR, { pitch: 3.4, deck: DECK, v0: yC, flat: [0.02, 0.97] }));

  // The sun deck: its house of big windows forward, the pool and its teak aft, rails round it all.
  add('house', prism(THREE, plan(-50, 58, () => 5), yR, yR + 2 * DECK, { pitch: 3.2, deck: DECK, v0: yR }));
  box('teak', 2 * half(-100) - 5, 0.1, 44, 0, yR + 0.05, -98);
  box('pool', 10, 0.3, 16, 0, yR + 0.15, -100);
  box('white', 11.2, 0.5, 17.2, 0, yR + 0.1, -100);
  for (let z = -124; z < 76; z += 10) {
    for (const s of [-1, 1]) {
      const xa = s * (half(z) - 0.9), xb = s * (half(z + 10) - 0.9);
      rod('white', 0.04, [xa, yR + 1.1, z], [xb, yR + 1.1, z + 10], 3, true);
      rod('white', 0.035, [xa, yR, z], [xa, yR + 1.1, z], 3, true);
    }
  }

  // The funnel aft: a teardrop in plan on a white casing, the company blue, a soot band at its crown.
  const fz = -70, fh = 15, fp = [];
  for (let t = 0; t <= 8; t++) {
    const a = (t / 8) * Math.PI;
    fp.push([5.5 * Math.cos(a), fz + 8 + 5.5 * Math.sin(a)]);
  }
  fp.push([-3, fz - 12], [3, fz - 12]);
  add('house', prism(THREE, fp.map(([x, z]) => [x * 1.25, fz + (z - fz) * 1.12]), yR, yR + DECK, { pitch: 3.2, deck: DECK, v0: yR }));
  add('funnel', prism(THREE, fp, yR + DECK, yR + fh));
  add('soot', prism(THREE, fp.map(([x, z]) => [x * 1.03, fz + (z - fz) * 1.02]), yR + fh - 1.6, yR + fh + 0.05));

  // The forecastle: a windlass each side with its chain pipe to the hawse, bollards, a breakwater.
  for (const s of [-1, 1]) {
    const z = 124, y = y0(z), x = s * Math.min(4, half(z) - 3);
    box('cover', 2.4, 1.3, 2.8, x, y + 0.65, z);
    box('soot', 0.8, 1.7, 0.8, x, y + 0.85, z + 2);
    rod('soot', 0.25, [x, y + 0.2, z + 2.4], [s * (half(z + 9) - 0.6), y - 1, z + 9], 6);
    for (const bz of [112, 134]) rod('cover', 0.35, [s * (half(bz) - 1.6), y0(bz), bz], [s * (half(bz) - 1.6), y0(bz) + 0.9, bz], 8);
  }
  const bw = 108, bwh = half(bw) - 1;
  box('white', 2 * bwh, 1.4, 0.2, 0, y0(bw) + 0.7, bw, 0);

  // The radar mast on the sun-deck house: a post, a yard and two scanners on their arms.
  const mt = yR + 2 * DECK, mz = 50, mh = 8;
  rod('white', 0.25, [0, mt, mz], [0, mt + mh, mz], 8);
  box('white', 6, 0.2, 0.4, 0, mt + mh - 1.9, mz);
  box('soot', 4.2, 0.22, 0.32, 0, mt + mh - 0.95, mz + 1);
  box('white', 0.18, 0.18, 1.3, 0, mt + mh - 4.4, mz - 0.65);
  box('soot', 2.8, 0.22, 0.32, 0, mt + mh - 4.25, mz - 1.3);
}

const DECKS = { tanker: tankerDeck, container: containerDeck, bulk: bulkDeck, cruise: cruiseDeck };

/** One cell of accommodation wall: off-white plating, a window, the deck line under it. */
function windows(THREE) {
  const n = 64, data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let c = [236, 236, 230];
      if (y < 2) c = [176, 178, 176];
      else if (x >= 20 && x < 44 && y >= 23 && y < 41) c = x < 21 || x >= 43 || y < 24 || y >= 40 ? [196, 198, 196] : [52, 64, 78];
      data.set([...c, 255], (y * n + x) * 4);
    }
  }
  const t = new THREE.DataTexture(data, n, n);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/**
 * One balcony cabin a deck high: the slab edge, the glass railing with its top rail, the dark
 * door glass with a mullion, the slab over it and the white divider at one side.
 */
function balconies(THREE) {
  const n = 64, data = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let c;
      if (x < 4) c = [236, 236, 230];
      else if (y < 3) c = [214, 216, 212];
      else if (y < 21) c = [92, 114, 132];
      else if (y < 23) c = [226, 228, 224];
      else if (y < 57) c = x === 33 || x === 34 ? [120, 128, 134] : [40, 52, 66];
      else c = [236, 236, 230];
      data.set([...c, 255], (y * n + x) * 4);
    }
  }
  const t = new THREE.DataTexture(data, n, n);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Corrugated steel: vertical ribs and a dark frame round each face, a multiplier for the paint. */
function corrugation(THREE) {
  const w = 256, h = 32, data = new Uint8Array(w * h * 4);
  const rib = [255, 250, 236, 214, 200, 214, 236, 250];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = x < 3 || x >= w - 3 || y < 2 || y >= h - 2 ? 120 : rib[x % rib.length];
      data.set([v, v, v, 255], (y * w + x) * 4);
    }
  }
  const t = new THREE.DataTexture(data, w, h);
  t.colorSpace = THREE.SRGBColorSpace;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/* ── Shore buildings ───────────────────────────────────────────────────── */

// Storeys each building model was made with, for fitting it to a house's height.
const STOREYS = { yali_a: 3, yali_b: 3, apartment_a: 6, apartment_b: 6, house_tile: 2, tower_glass: 25 };
const CELL = 1200;

/**
 * The world's town (colreg3d's instanced boxes and gable roofs, one per house) gets textured
 * buildings near the ship: in each square cell closer than `near` the models stand on the
 * houses' plots, turned like them and fitted to their footprint and storeys; farther cells
 * keep the boxes. The town's night windows are untouched. One draw call for each kind of
 * building (js/cull3d.js), however many cells the town fills.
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

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), sc = new THREE.Vector3();
  const models3d = new Map();
  let count = 0, tallest = 40;
  for (let i = 0; i < walls.count; i++) {
    walls.getMatrixAt(i, m4);
    m4.decompose(p, q, sc);
    const storeys = Math.max(1, Math.round((sc.y - 1.8) / 3));
    tallest = Math.max(tallest, storeys * 3.4 + 4);
    const key = choose(storeys, p.y + 1.2);
    const m = models.get(key);
    if (!m) continue;
    const k = Math.min(1.5, Math.max(0.55, Math.sqrt((sc.x / m.widthM) * (sc.z / m.lengthM)) * 1.05));
    const ky = STOREYS[key] ? Math.min(1.5, Math.max(0.75, (storeys * 3 + 0.6) / (STOREYS[key] * 3 + 0.6))) : 1;
    const kk = key === 'mosque' ? 0.8 : key === 'tower_glass' ? 0.6 : k;
    const scale = new THREE.Vector3(kk, key === 'mosque' ? 0.8 : key === 'tower_glass' ? Math.max(0.45, (storeys * 3.4) / m.heightM) : ky * Math.max(0.85, kk), kk);
    // Half the plots turn their front the other way: no house shows only its back.
    const turn = rng() < 0.5 ? q.clone() : q.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI));
    if (!models3d.has(key)) models3d.set(key, []);
    models3d.get(key).push([new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y + 0.4, p.z), turn, scale), null]);
    count++;
  }

  const cells = createInstanceCells(THREE, CELL, { near });
  const layer = (o) => group.add(cells.add({ reach: tallest, ...o }));
  layer({ geometry: walls.geometry, material: walls.material, items: instancesOf(THREE, walls), name: 'town-boxes', when: 'far' });
  if (roofs?.isInstancedMesh && roofs.count) layer({ geometry: roofs.geometry, material: roofs.material, items: instancesOf(THREE, roofs), name: 'town-roofs', when: 'far' });
  for (const [key, items] of models3d) {
    const m = models.get(key);
    layer({ geometry: m.geometry, material: m.material, items, name: `shore-${key}`, when: 'near', reach: Math.max(tallest, m.heightM * 1.5) });
  }
  town.visible = false;
  return {
    group,
    count,
    /** Models in the cells near the camera, the boxes farther out; `depth` as in js/cull3d.js, `origin` the world's place. */
    update(camera, depth = Infinity, origin = null) { cells.update(camera, depth, origin); },
    dispose() {
      cells.dispose();
      town.visible = true;
      group.removeFromParent();
    }
  };
}
