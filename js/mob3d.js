/* ==========================================================================
   Man overboard in the 3D view:
     · Person in the water (js/people3d.js): afloat in an orange SOLAS
       lifejacket with retro-reflective tape and flashing night light,
       riding the 3D wave surface (hidden behind crests in a rough sea).
     · Lifebuoy: orange-and-white ring tethered to a floating canister with
       its self-igniting night light and a drifting daytime orange smoke
       plume leaning downwind for the first 15 minutes after the fall.
     · Fast rescue boat: rigid orange hull, grey RIB tubes, white console,
       stern A-frame with lights, its crew of three (js/people3d.js) in orange suits and helmets,
       rescued person aboard once picked up, animated bow wave and white
       wake while under way, and twin davit arms with taut wire falls and
       embarkation deck lights while lowering, hoisting or in the cinematic.

   Zero per-frame allocations; all geometry, materials and textures are built
   once and disposed in dispose().
   Scene frame (js/colreg/scene.js): x = −east, y = up, z = north.
   ========================================================================== */

import { createPartBuilder } from './colreg/ship-models.js';
import { makeGlowTexture } from './colreg/lights.js';
import { MOB_GUIDE, hookLeft } from './mob.js';
import { createPeople, standPose, helmPose, kneelPose, sitPose, liePose, floatPose, mixPose, newPose } from './people3d.js';
import { SEA_WAVES } from './sea-waves.js';
import { SEA_DRAWN, longFade, shortSea } from './sea-short.js';

/** Holding on the falls (the ship too fast to let go): the boat hangs this share of the way up. */
const FALLS_HOLD = 0.12;

const RAD = Math.PI / 180;
const TAU = Math.PI * 2;
const KN_MS = 1852 / 3600;
const SMOKE_DURATION_S = 900;      // 15 minutes of SOLAS orange smoke
const SMOKE_LIFE_S = 14;
const SMOKE_FULL = 56;
const SMOKE_LITE = 22;
const SPRAY_FULL = 18;
const SPRAY_LITE = 8;
const WAVE_FADE = 1050;

// The sea's live wave components (js/sea-waves.js), so floating objects ride the rendered sea.
const WAVES = SEA_WAVES;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const fract = (x) => x - Math.floor(x);
const hash1 = (n) => fract(Math.sin(n * 127.1 + 311.7) * 43758.5453123);

/** Soft billowing cloud-puff texture for orange smoke and bow spray. */
function makePuffTexture(THREE) {
  const S = 64;
  const data = new Uint8Array(S * S * 4);
  const half = S / 2;
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const u = (i + 0.5 - half) / half;
      const v = (j + 0.5 - half) / half;
      const r = Math.hypot(u, v);
      const ang = Math.atan2(v, u);
      // Organic billowy rim rather than a uniform disc.
      const lobe = 0.08 * Math.sin(ang * 3 + 0.6) + 0.05 * Math.cos(ang * 5 - 1.1) + 0.03 * Math.sin(ang * 7 + 2.0);
      const d = clamp(1 - r / (0.9 + lobe), 0, 1);
      const core = d * d * (3 - 2 * d);
      const shade = 218 + Math.round(37 * clamp(1 - r * 0.85, 0, 1) * (0.65 - 0.35 * v));
      const idx = (j * S + i) * 4;
      data[idx] = shade;
      data[idx + 1] = shade;
      data[idx + 2] = shade;
      data[idx + 3] = Math.round(core * 255);
    }
  }
  const tex = new THREE.DataTexture(data, S, S);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Scrolling lacy foam texture for the rescue boat's bow wave and stern wake. */
function makeWakeTexture(THREE) {
  const W = 64, H = 128;
  const data = new Uint8Array(W * H * 4);
  for (let j = 0; j < H; j++) {
    const v = j / H;
    for (let i = 0; i < W; i++) {
      const u = (i + 0.5) / W;
      const x = Math.abs(u - 0.5) * 2;
      // Twin bright Kelvin edge ribbons + frothy turbulent prop/waterjet core.
      const edge = Math.exp(-Math.pow((x - 0.70) / 0.17, 2));
      const core = Math.exp(-Math.pow(x / 0.52, 2)) * 0.78;
      const n1 = 0.5 + 0.5 * Math.sin(u * 18.85 + v * TAU * 3 + Math.sin(v * TAU * 5 + u * 9) * 1.4);
      const n2 = 0.5 + 0.5 * Math.cos(u * 37.7 - v * TAU * 7 + Math.sin(u * 15) * 1.1);
      const foam = clamp((edge * (0.76 + 0.24 * n1) + core * (0.55 + 0.45 * n1 * n2)) * (1 - smooth(0.84, 1.0, x)), 0, 1);
      const idx = (j * W + i) * 4;
      data[idx] = 244;
      data[idx + 1] = 250;
      data[idx + 2] = 255;
      data[idx + 3] = Math.round(foam * 255);
    }
  }
  const tex = new THREE.DataTexture(data, W, H);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Evaluates the ocean shader's wave height and slope at world (x, z) without allocating. */
export function sampleSea(x, z, elapsed, chop, lite, camX, camZ, hasCam, out) {
  let fade = 1;
  if (hasCam) {
    const dist = Math.hypot(x - camX, z - camZ);
    fade = 1 - smooth(WAVE_FADE * 0.62, WAVE_FADE, dist);
  }
  // The sea of Full FX (js/sea3d.js) lets each wave go at its own distance, and has short ones between them.
  const fine = SEA_DRAWN.fine && !lite, far = fine && hasCam ? Math.hypot(x - camX, z - camZ) : 0;
  let h = 0, dhdx = 0, dhdz = 0;
  if ((fine || fade > 0.001) && chop > 0.001) {
    const count = lite ? 2 : 4;
    for (let i = 0; i < count; i++) {
      const wv = WAVES[i];
      const amp = wv.amp * chop * (fine ? longFade(wv.len, far) : fade);
      const phase = wv.k * (wv.dx * x + wv.dz * z) + elapsed * wv.w;
      h += amp * Math.sin(phase);
      const c = amp * wv.k * Math.cos(phase);
      dhdx += c * wv.dx;
      dhdz += c * wv.dz;
    }
  }
  out.h = h;
  out.dhdx = dhdx;
  out.dhdz = dhdz;
  if (fine) shortSea(x, z, elapsed, far, out);
}

/** The sea's grid (js/colreg/scene.js, SEA_SIZE over SEA_SEGMENTS): its cell (m), full and Lite FX. */
const SEA_CELL = { full: 2400 / 128, lite: 2400 / 64 };
const _corner = { h: 0, dhdx: 0, dhdz: 0 };

/**
 * sampleSea, with the height of the sea as it is drawn: flat between the points of its grid, up to a few dm off the
 * waves' own height there. What lies on the water goes by this, or a crest comes up through it.
 */
export function sampleDrawnSea(x, z, elapsed, chop, lite, camX, camZ, hasCam, out) {
  // (The sea of Full FX has points enough near her: there it is drawn as it is.)
  if (SEA_DRAWN.fine && !lite) { sampleSea(x, z, elapsed, chop, lite, camX, camZ, hasCam, out); return; }
  const cell = lite ? SEA_CELL.lite : SEA_CELL.full;
  const i = Math.floor(x / cell), j = Math.floor(z / cell), fx = x / cell - i, fz = z / cell - j;
  const at = (a, b) => { sampleSea((i + a) * cell, (j + b) * cell, elapsed, chop, lite, camX, camZ, hasCam, _corner); return _corner.h; };
  // (PlaneGeometry splits a cell from its far left to its near right corner.)
  const left = at(0, 1), right = at(1, 0);
  const third = fx + fz < 1 ? at(0, 0) : at(1, 1);
  sampleSea(x, z, elapsed, chop, lite, camX, camZ, hasCam, out);
  out.h = fx + fz < 1 ? third + (right - third) * fx + (left - third) * fz : third + (left - third) * (1 - fx) + (right - third) * (1 - fz);
}

/**
 * Tapered stern wake ribbon geometry updated in world space so it rides over the waves: points enough along and
 * across it that no crest comes up through it.
 */
const WAKE_SEGS = 24, WAKE_ACROSS = 6;
function buildWakeGeometry(THREE) {
  const row = WAKE_ACROSS + 1, n = (WAKE_SEGS + 1) * row;
  const pos = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  const fade = new Float32Array(n);
  const idx = [];
  for (let i = 0; i <= WAKE_SEGS; i++) {
    const t = i / WAKE_SEGS;
    // Fade alpha cleanly to 0 at transom edge and tail end (never darkens RGB).
    const a = smooth(0.0, 0.06, t) * Math.pow(1 - t, 1.45);
    for (let k = 0; k <= WAKE_ACROSS; k++) {
      const at = i * row + k;
      uv[at * 2] = k / WAKE_ACROSS; uv[at * 2 + 1] = t * 3.6;
      fade[at] = a;
      if (i < WAKE_SEGS && k < WAKE_ACROSS) idx.push(at, at + row, at + 1, at + 1, at + row, at + row + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(pos, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', posAttr);
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setAttribute('aWakeFade', new THREE.BufferAttribute(fade, 1));
  geo.setIndex(idx);
  return geo;
}

/**
 * Curved bow-wave foam sheets flaring outward from both bow shoulders + stem cushion. They thin out to nothing at
 * their outer and after edges (the foam's own edge across, the colour's alpha along).
 */
export function buildBowWaveGeometry(THREE) {
  const segs = 14;
  const pos = [], uv = [], color = [], idx = [];
  for (const side of [-1, 1]) {
    const base = pos.length / 3;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const z = 3.55 - t * 6.4;
      const innerX = side * (0.04 + Math.pow(t, 0.58) * 1.18);
      const outerX = side * (0.28 + Math.pow(t, 0.68) * 2.5);
      const lift = Math.sin(t * Math.PI) * 0.30;
      const a = smooth(0, 0.12, t) * (1 - smooth(0.35, 1, t));
      pos.push(innerX, 0.10 + lift * 0.75, z, outerX, 0.05, z - 0.25 * t);
      uv.push(0.35, t * 1.8, 1, t * 1.8);
      color.push(1, 1, 1, a, 1, 1, 1, a);
      if (i < segs) {
        const a0 = base + i * 2, b = a0 + 1, c = a0 + 2, d = a0 + 3;
        if (side > 0) idx.push(a0, c, b, b, c, d);
        else idx.push(a0, b, c, b, d, c);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 4));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** LSA Code 2.2.3: 63 flashes a minute. */
export const lifejacketFlash = (t) => fract(t * 1.05) < 0.42;

/** Where something of a drill is `alpha` (0..1) of the way from the pose before its last step (js/mob.js keepPose) to now. */
export function between(o, alpha, out) {
  const p = o.pose0;
  if (!p || Math.abs(o.e - p.e) + Math.abs(o.n - p.n) > 60) { out.e = o.e; out.n = o.n; out.heading = o.heading ?? 0; return out; }
  out.e = p.e + (o.e - p.e) * alpha; out.n = p.n + (o.n - p.n) * alpha;
  const turn = (((o.heading ?? 0) - p.heading) % 360 + 540) % 360 - 180;
  out.heading = p.heading + turn * alpha;
  return out;
}

/** How deep he floats (m, the water's height on him standing), and his lifejacket's light on its collar. */
const FLOAT_Y = 1.3, JACKET_LIGHT = [-0.12, 1.6 - FLOAT_Y, 0.02];

/** Someone in the water, for the MOB drill and the search objects, one of `people` (js/people3d.js). The caller owns the light's material and clock. */
export function createPerson(THREE, people, track, lampWhiteMat, makeGlowSprite) {
  const person = new THREE.Group();
  person.name = 'mob-person';
  const figure = people.figure('survivor'), where = new THREE.Vector3();
  figure.group.position.y = -FLOAT_Y;
  person.add(figure.group);

  // SOLAS lifejacket light on the right shoulder collar.
  const personBulb = new THREE.Mesh(track(new THREE.SphereGeometry(0.036, 8, 6)), lampWhiteMat);
  personBulb.position.fromArray(JACKET_LIGHT);
  const personGlow = makeGlowSprite(0xfff6e0, 12);
  personGlow.position.set(JACKET_LIGHT[0], JACKET_LIGHT[1] + 0.1, JACKET_LIGHT[2]);
  person.add(personBulb, personGlow);

  /** On the sea at (px, pz), seen from `eye` (scene). */
  function ride(px, pz, heading, elapsed, chop, sea, eye = null) {
    // Low in the water; short chop dips them deeper so rough-sea crests periodically hide them.
    const dip = Math.sin(elapsed * 2.15 + 0.4) * (0.04 + 0.08 * chop) - 0.02 - 0.06 * Math.min(1.5, chop);
    person.position.set(px, sea.h + dip, pz);
    const pYaw = -heading * RAD + Math.sin(elapsed * 0.45) * 0.18;
    const tiltPitch = clamp(-sea.dhdz * 0.65 + Math.sin(elapsed * 1.9) * 0.08, -0.45, 0.45);
    const tiltRoll = clamp(sea.dhdx * 0.65 + Math.cos(elapsed * 1.6) * 0.08, -0.45, 0.45);
    person.rotation.set(tiltPitch, pYaw, tiltRoll, 'YXZ');
    // Arms and legs tread water, one arm now and then up for help.
    const waveCycle = fract(elapsed * 0.16);
    floatPose(figure.pose, elapsed, smooth(0.55, 0.65, waveCycle) * (1 - smooth(0.85, 0.95, waveCycle)));
    figure.apply(eye ? person.getWorldPosition(where).distanceTo(eye) : 0);
  }
  return { person, personGlow, personBulb, ride, dispose: () => figure.dispose() };
}

/**
 * @param {typeof import('three')} THREE
 * @param {import('three').Object3D} parent
 */
export function createMobVisual(THREE, parent, { lite: plain = false } = {}) {
  const group = new THREE.Group();
  group.name = 'mob';
  group.visible = false;
  parent.add(group);

  const disposables = [];
  const track = (x) => { disposables.push(x); return x; };

  const glowTex = track(makeGlowTexture(THREE));
  const puffTex = track(makePuffTexture(THREE));
  const wakeTex = track(makeWakeTexture(THREE));
  const bowWaveTex = track(makeWakeTexture(THREE));

  // Standard opaque paint material: lit by sun/hemi/deck lights and faded by scene fog.
  const solidMat = track(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.66, metalness: 0.08 }));
  // Retro-reflective SOLAS tape: bright silver-white with specular glint, no daytime glow.
  const tapeMat = track(new THREE.MeshStandardMaterial({ color: 0xf4f7fa, roughness: 0.28, metalness: 0.35 }));
  const steelMat = track(new THREE.MeshStandardMaterial({ color: 0x3a424c, roughness: 0.45, metalness: 0.65 }));
  const lampWhiteMat = track(new THREE.MeshBasicMaterial({ color: 0xfff8e6 }));
  const lampAmberMat = track(new THREE.MeshBasicMaterial({ color: 0xffa428 }));

  // Per-instance alpha billboard material for orange smoke and white bow spray (respects scene fog).
  const puffMat = track(new THREE.MeshBasicMaterial({
    map: puffTex, transparent: true, depthWrite: false, fog: true, side: THREE.DoubleSide
  }));
  puffMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aAlpha;\nvarying float vAlpha;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAlpha = aAlpha;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vAlpha;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vAlpha;');
  };
  puffMat.customProgramCacheKey = () => 'mob-puff-v1';

  const wakeMat = track(new THREE.MeshBasicMaterial({
    map: wakeTex, color: 0xf4f9fc, transparent: true, opacity: 0.9, depthWrite: false, fog: true, side: THREE.DoubleSide
  }));
  wakeMat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aWakeFade;\nvarying float vWakeFade;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWakeFade = aWakeFade;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vWakeFade;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.a *= vWakeFade;');
  };
  wakeMat.customProgramCacheKey = () => 'mob-wake-v1';
  const bowWaveMat = track(new THREE.MeshBasicMaterial({
    map: bowWaveTex, color: 0xffffff, vertexColors: true, transparent: true, opacity: 0.92, depthWrite: false, fog: true, side: THREE.DoubleSide
  }));

  const makeGlowSprite = (color, renderOrder = 10) => {
    const m = track(new THREE.SpriteMaterial({
      map: glowTex, color, transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, depthTest: true, fog: false, opacity: 0
    }));
    const sp = new THREE.Sprite(m);
    sp.visible = false;
    sp.renderOrder = renderOrder;
    return sp;
  };

  /* ── 1. Person in the water ─────────────────────────────────────────── */

  const people = createPeople(THREE, { lite: plain });
  const survivor = createPerson(THREE, people, track, lampWhiteMat, makeGlowSprite);
  const { person, personGlow, personBulb } = survivor;

  /* ── 2. Lifebuoy + canister light + orange smoke ────────────────────── */

  const buoy = new THREE.Group();
  buoy.name = 'mob-buoy';
  {
    const b = createPartBuilder(THREE);
    const orange = 0xff4a0a;
    const white = 0xf4f6f8;
    const dark = 0x2b3138;
    const segs = 24;
    const R = 0.44;
    const r = 0.095;
    // Segmented ring with 4 alternating orange & white bands.
    for (let i = 0; i < segs; i++) {
      const a0 = (i / segs) * TAU;
      const a1 = ((i + 1) / segs) * TAU;
      const am = (a0 + a1) * 0.5;
      const len = 2 * R * Math.sin(Math.PI / segs) * 1.12;
      const q = Math.floor((i / segs) * 8) % 2;
      const col = q === 0 ? orange : white;
      b.cyl(r * 2, len, r * 2, [Math.cos(am) * R, 0.04, Math.sin(am) * R], col, {
        rot: [Math.PI / 2, -am, 0], seg: 6
      });
    }
    // White grabline rope around the outer rim.
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + Math.PI / 8;
      b.cyl(0.024, 0.38, 0.024, [Math.cos(a) * (R + 0.11), 0.04, Math.sin(a) * (R + 0.11)], 0xeaecef, {
        rot: [Math.PI / 2, -a, 0], seg: 6
      });
    }
    // Tether lanyard to the self-activating smoke & light canister.
    b.cyl(0.022, 0.72, 0.022, [0.76, 0.01, -0.14], dark, { rot: [0, 0.25, Math.PI / 2], seg: 6 });
    // Floating MOB smoke & light marker canister.
    const cx = 1.08, cz = -0.26;
    b.cyl(0.24, 0.42, 0.24, [cx, 0.02, cz], 0xe84b0c);
    b.cyl(0.26, 0.10, 0.26, [cx, 0.14, cz], 0x30363e);
    b.cyl(0.16, 0.10, 0.16, [cx, 0.26, cz], 0x1f242a);   // smoke nozzle cap
    // Slender light mast rising beside the nozzle.
    b.rod(0.022, 0.56, [cx + 0.07, 0.50, cz], 0x262c34);
    const merged = b.finish();
    buoy.add(new THREE.Mesh(track(merged.paint), solidMat));

    // Retro-reflective tape collars on the lifebuoy.
    const tb = createPartBuilder(THREE);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * TAU + Math.PI / 4;
      tb.cyl(r * 2.08, 0.09, r * 2.08, [Math.cos(a) * R, 0.04, Math.sin(a) * R], 0xffffff, {
        rot: [Math.PI / 2, -a, 0], seg: 6
      });
    }
    const tMerged = tb.finish();
    buoy.add(new THREE.Mesh(track(tMerged.paint), tapeMat));
  }
  const buoyBulb = new THREE.Mesh(track(new THREE.SphereGeometry(0.055, 8, 6)), lampWhiteMat);
  buoyBulb.position.set(1.15, 0.80, -0.26);
  const buoyGlow = makeGlowSprite(0xfff2cc, 12);
  buoyGlow.position.copy(buoyBulb.position);
  buoy.add(buoyBulb, buoyGlow);

  // Daytime drifting orange smoke plume (fixed-capacity instanced billboards).
  const puffPlane = track(new THREE.PlaneGeometry(1, 1));
  const smokeGeo = track(puffPlane.clone());
  const smokeAlphas = new Float32Array(SMOKE_FULL);
  const smokeAlphaAttr = new THREE.InstancedBufferAttribute(smokeAlphas, 1);
  smokeAlphaAttr.setUsage(THREE.DynamicDrawUsage);
  smokeGeo.setAttribute('aAlpha', smokeAlphaAttr);
  const smokeMesh = new THREE.InstancedMesh(smokeGeo, puffMat, SMOKE_FULL);
  smokeMesh.name = 'mob-smoke';
  smokeMesh.frustumCulled = false;
  smokeMesh.renderOrder = 6;
  smokeMesh.visible = false;
  // Pre-seed per-puff deterministic jitter & colour gradient (vivid SOLAS orange -> pale warm plume).
  const smokeSeeds = new Float32Array(SMOKE_FULL * 4);
  const smokeColorStart = new THREE.Color(0xff5a12);
  const smokeColorEnd = new THREE.Color(0xe69262);
  const _col = new THREE.Color();
  for (let i = 0; i < SMOKE_FULL; i++) {
    smokeSeeds[i * 4] = (hash1(i * 3 + 1) - 0.5) * 2;
    smokeSeeds[i * 4 + 1] = (hash1(i * 3 + 2) - 0.5) * 2;
    smokeSeeds[i * 4 + 2] = hash1(i * 3 + 3) * TAU;
    smokeSeeds[i * 4 + 3] = 0.8 + hash1(i * 5 + 7) * 0.45;
    smokeMesh.setColorAt(i, smokeColorStart);
  }
  if (smokeMesh.instanceColor) smokeMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);

  /* ── 3. Fast rescue boat (SOLAS RIB) + crew + rescued person ────────── */

  const boat = new THREE.Group();
  boat.name = 'mob-boat';
  {
    const b = createPartBuilder(THREE);
    const hullOrange = 0xe84b0c;
    const bottomDark = 0x20252c;
    const hullGrey = 0x59636d;
    const strakeDark = 0x2a3038;
    const deckGrey = 0x3b434c;
    const white = 0xf0f2f4;
    const glass = 0x182636;
    const rail = 0xc5cdd6;
    const boot = 0x1d2228;

    // Deep-V fiberglass rigid hull (extruded profile: bow at +Z, transom at -Z).
    const hullShape = new THREE.Shape();
    hullShape.moveTo(-1.02, -3.1);
    hullShape.lineTo(1.02, -3.1);
    hullShape.lineTo(1.04, 1.25);
    hullShape.quadraticCurveTo(0.86, 2.75, 0, 3.35);
    hullShape.quadraticCurveTo(-0.86, 2.75, -1.04, 1.25);
    hullShape.closePath();
    const hullGeo = new THREE.ExtrudeGeometry(hullShape, { depth: 0.62, bevelEnabled: true, bevelThickness: 0.08, bevelSize: 0.07, bevelSegments: 2 });
    hullGeo.rotateX(Math.PI / 2);
    b.add(hullGeo, { at: [0, 0.42, 0], color: hullGrey });
    hullGeo.dispose();

    // Lower keel / antifouling underwater body.
    b.box(1.55, 0.30, 4.7, [0, -0.18, -0.35], bottomDark);
    b.box(0.82, 0.24, 1.4, [0, -0.14, 2.25], bottomDark);
    // Recessed non-slip deck sole & bow locker (tucked cleanly inside the tapering bow).
    b.box(1.74, 0.14, 5.1, [0, 0.45, -0.25], deckGrey);
    b.box(0.84, 0.32, 0.82, [0, 0.58, 2.10], white);
    // Aft engine / waterjet housing & transom guard.
    b.box(1.10, 0.56, 1.05, [0, 0.72, -2.52], white);
    b.box(0.92, 0.12, 0.88, [0, 1.02, -2.52], hullOrange);
    b.cyl(0.32, 0.40, 0.32, [0, 0.18, -3.22], strakeDark, { rot: [Math.PI / 2, 0, 0] });

    // The inflatable collar: one tube from the port quarter round the bow to the starboard quarter, rising forward,
    // its black rubbing strake and grab line outside it, its ends drawn to a cone.
    const half = [[1.06, 0.54, -3.1], [1.06, 0.54, -1.6], [1.06, 0.54, 0], [1.045, 0.548, 1.1], [0.93, 0.58, 2.0], [0.62, 0.645, 2.78], [0.24, 0.7, 3.17]];
    const round = (out, up, r, sides, color) => {
      const side = half.map(([px, py, pz], k) => {
        const a = half[Math.max(0, k - 1)], c = half[Math.min(half.length - 1, k + 1)], tx = c[0] - a[0], tz = c[2] - a[2], l = Math.hypot(tx, tz);
        return new THREE.Vector3(px + tz / l * out, py + up, pz - tx / l * out);
      });
      const path = new THREE.CatmullRomCurve3([...side, new THREE.Vector3(0, 0.712 + up, 3.235 + out), ...side.map((v) => new THREE.Vector3(-v.x, v.y, v.z)).reverse()], false, 'centripetal');
      const g = new THREE.TubeGeometry(path, 84, r, sides);
      b.add(g, { color });
      g.dispose();
    };
    round(0, 0, 0.28, 18, hullOrange);
    round(0.262, -0.02, 0.052, 7, strakeDark);
    round(0.245, 0.15, 0.013, 5, 0xe9e6dc);
    for (const sx of [-1, 1]) {
      b.taper(0.07, 0.28, 0.62, [sx * 1.06, 0.54, -3.41], strakeDark, { rot: [-Math.PI / 2, 0, 0], seg: 18 });
      // The collar's seams and carrying handles.
      for (const z of [-2.45, -0.7, 0.75]) b.cyl(0.566, 0.05, 0.566, [sx * 1.06, 0.54, z], 0xb93d0a, { rot: [Math.PI / 2, 0, 0] });
      for (const z of [-1.55, 0.1]) { b.box(0.03, 0.02, 0.34, [sx * 1.06, 0.865, z], strakeDark); for (const e of [-0.16, 0.16]) b.box(0.05, 0.06, 0.03, [sx * 1.06, 0.835, z + e], strakeDark); }
    }

    // White centre steering console with tinted screen, instrument binnacle & grab rail.
    b.box(0.88, 1.02, 0.72, [0, 0.98, -0.42], white);
    b.box(0.82, 0.24, 0.56, [0, 1.48, -0.46], 0x262d36);
    b.box(0.76, 0.44, 0.08, [0, 1.72, -0.22], glass, { rot: [-0.36, 0, 0] });
    // Stainless steel grab rail around the console.
    for (const sx of [-0.46, 0.46]) b.rod(0.025, 0.98, [sx, 1.48, -0.20], rail);
    b.rod(0.025, 0.94, [0, 1.96, -0.20], rail, { rot: [0, 0, Math.PI / 2] });
    // Steering wheel & engine control lever.
    b.cyl(0.32, 0.05, 0.32, [0, 1.32, -0.82], boot, { rot: [Math.PI / 2 - 0.35, 0, 0] });

    // Stern self-righting A-frame arch.
    for (const sx of [-1, 1]) {
      b.rod(0.055, 1.68, [sx * 0.80, 1.44, -2.52], hullOrange, { rot: [-0.14, 0, sx * 0.12] });
      b.rod(0.038, 0.85, [sx * 0.84, 1.05, -2.02], white, { rot: [0.68, 0, 0] });
    }
    b.rod(0.055, 1.32, [0, 2.24, -2.64], hullOrange, { rot: [0, 0, Math.PI / 2] });
    b.box(0.46, 0.10, 0.24, [0, 2.30, -2.64], white);   // light mount plate
    b.rod(0.015, 1.15, [0.46, 2.82, -2.64], rail);      // VHF whip antenna

    const merged = b.finish();
    boat.add(new THREE.Mesh(track(merged.paint), solidMat));

    // Retro-reflective stripes flush along the rescue boat tubes and A-frame.
    const tb = createPartBuilder(THREE);
    for (const sx of [-1, 1]) {
      tb.box(0.04, 0.09, 0.48, [sx * 1.33, 0.64, 0.92], 0xffffff);
      tb.box(0.04, 0.09, 0.48, [sx * 1.33, 0.64, -2.05], 0xffffff);
    }
    tb.box(0.48, 0.08, 0.06, [0, 2.24, -2.58], 0xffffff);
    const tMerged = tb.finish();
    boat.add(new THREE.Mesh(track(tMerged.paint), tapeMat));
  }

  // Rescued person lying on a raised recovery stretcher in the clear open foredeck (shown once person.inBoat),
  // his head aft, a foil blanket over his legs.
  const rescued = new THREE.Group();
  rescued.name = 'mob-rescued';
  rescued.visible = false;
  const lying = people.figure('survivor');
  lying.group.position.set(0, 0.965, 2.22);
  lying.group.rotation.x = -Math.PI / 2;
  {
    const b = createPartBuilder(THREE);
    b.box(0.76, 0.22, 1.96, [0.0, 0.62, 1.30], 0x2a333d);
    b.box(0.68, 0.10, 1.88, [0.0, 0.76, 1.30], 0xdce2e8);
    b.sphere(0.72, 0.36, 1.3, [0, 0.93, 1.72], 0xc9a03a);
    for (const z of [0.95, 1.95]) b.box(0.74, 0.035, 0.06, [0, z > 1.5 ? 1.09 : 1.12, z], 0x1a1e24);
    rescued.add(new THREE.Mesh(track(b.finish().paint), solidMat), lying.group);
  }
  boat.add(rescued);

  // The crew: the coxswain at the wheel, a rescuer and a deckhand who move about the foredeck with the job.
  const SOLE = 0.52;
  const cox = people.figure('coxswain'), medic = people.figure('rescuer'), hand = people.figure('coxswain');
  cox.group.name = medic.group.name = hand.group.name = 'mob-crew';
  cox.group.position.set(0, SOLE, -1.19);
  boat.add(cox.group, medic.group, hand.group);
  /** What each of the two does for a job, and where: [x, z, yaw]. */
  const RIGHT = Math.PI / 2;
  const JOBS = {
    look: { medic: [-0.42, 1.28, 0.1], hand: [0.62, -0.08, -0.12] },
    haul: { medic: [0.36, 1.25, RIGHT], hand: [0.3, 0.42, RIGHT * 0.92] },
    tend: { medic: [-0.6, 0.86, RIGHT], hand: [0.62, -0.08, -0.12] },
    mind: { medic: [0.12, 0.62, 0.25], hand: [0.62, -0.08, -0.12] }
  };
  function crewPose(who, job, P, t) {
    if (who === 'medic') return job === 'look' ? kneelPose(P, t, { y: 0.62, z: 0.5, spread: 0.2 }) : job === 'mind' ? standPose(P, t, { nod: 0.3 }) : kneelPose(P, t, job === 'haul' ? { y: 0.36 + 0.09 * Math.sin(t * 2.2), z: 0.66 } : { y: 0.6, z: 0.5, spread: 0.16 });
    if (job === 'haul') return kneelPose(P, t + 1.4, { y: 0.38 + 0.09 * Math.sin(t * 2.2 + 0.5), z: 0.68 });
    // Knees bent, a hand on the console's rail.
    standPose(P, t + 3);
    P[1] -= 0.05; P[3] += 0.1;
    P[19] = -0.17; P[20] = 1.16; P[21] = -0.07; P[22] = 0; P[23] = 1; P[24] = 0; P[25] = 1;
    return P;
  }
  let job = 'look', before = 'look', since = 1;
  const poseA = newPose(), poseB = newPose(), eyePos = new THREE.Vector3();
  function crewAt(next, t, dt, far, wheel) {
    if (next !== job) { before = job; job = next; since = 0; }
    since = Math.min(1, since + dt / 2.6);
    helmPose(cox.pose, t, { y: 0.81, z: 0.37, a: wheel });
    cox.apply(far);
    const k = smooth(0, 1, since);
    for (const [who, f] of [['medic', medic], ['hand', hand]]) {
      const a = JOBS[before][who], b2 = JOBS[job][who];
      if (k < 1) mixPose(crewPose(who, before, poseA, t), crewPose(who, job, poseB, t), k, f.pose); else crewPose(who, job, f.pose, t);
      f.group.position.set(a[0] + (b2[0] - a[0]) * k, SOLE, a[1] + (b2[1] - a[1]) * k);
      f.group.rotation.y = a[2] + (b2[2] - a[2]) * k;
      f.apply(far);
    }
  }

  // Survivors off a raft or a boat (js/sar-drill.js), sitting on the side tubes facing inboard, one more shown
  // as each comes across.
  const seated = [[1.0, 1.5], [-1.0, 1.5], [1.0, -1.72], [-1.0, -1.72]].map(([x, z]) => {
    const f = people.figure('survivor');
    f.group.name = 'mob-survivor';
    f.group.position.set(x, SOLE, z);
    f.group.rotation.y = -Math.sign(x) * RIGHT;
    f.group.visible = false;
    boat.add(f.group);
    return f;
  });

  // Hoisting lifting lugs & short bridle struts visible while on the falls.
  const bridle = new THREE.Group();
  bridle.name = 'mob-bridle';
  bridle.visible = false;
  {
    const b = createPartBuilder(THREE);
    for (const zHook of [1.85, -1.85]) {
      b.rod(0.032, 0.72, [0, 1.04, zHook], 0x3a424c);
      b.box(0.18, 0.18, 0.12, [0, 1.38, zHook], 0xe88a14);   // orange release hook block
    }
    const merged = b.finish();
    bridle.add(new THREE.Mesh(track(merged.paint), solidMat));
  }
  boat.add(bridle);

  // Rescue boat night lights (all-round white + flashing amber rescue strobe on A-frame).
  const boatMastBulb = new THREE.Mesh(track(new THREE.SphereGeometry(0.065, 8, 6)), lampWhiteMat);
  boatMastBulb.position.set(0.0, 2.42, -2.64);
  const boatMastGlow = makeGlowSprite(0xfff4d4, 12);
  boatMastGlow.position.copy(boatMastBulb.position);

  const boatStrobeBulb = new THREE.Mesh(track(new THREE.SphereGeometry(0.055, 8, 6)), lampAmberMat);
  boatStrobeBulb.position.set(-0.24, 2.40, -2.64);
  const boatStrobeGlow = makeGlowSprite(0xff9a24, 12);
  boatStrobeGlow.position.copy(boatStrobeBulb.position);

  // Soft boat cockpit working light at night. Both point lights hang on the drill's group, not inside
  // the boat or the davit, and follow them each frame, dark by intensity 0: three counts the lights of
  // visible objects only, so lights inside parts hidden and shown during the drill would change the
  // light count mid-drill. The count changes only when the drill starts or ends (the group shown or
  // hidden), where three switches to the program variant it has already cached for each material.
  const boatPointLight = new THREE.PointLight(0xffe8c2, 0, 16, 1.4);
  boat.add(boatMastBulb, boatMastGlow, boatStrobeBulb, boatStrobeGlow);

  // Bow wave attached to boat; stern wake ribbon sits in world space so it drapes over waves.
  const wakeGeo = track(buildWakeGeometry(THREE));
  const wakePosAttr = wakeGeo.attributes.position;
  const wakeMesh = new THREE.Mesh(wakeGeo, wakeMat);
  wakeMesh.name = 'mob-wake';
  wakeMesh.frustumCulled = false;
  wakeMesh.renderOrder = 4;
  wakeMesh.visible = false;
  const bowWaveMesh = new THREE.Mesh(track(buildBowWaveGeometry(THREE)), bowWaveMat);
  bowWaveMesh.name = 'mob-bow-wave';
  bowWaveMesh.renderOrder = 5;
  bowWaveMesh.visible = false;
  boat.add(bowWaveMesh);

  // White bow spray puffs kicking up from both bow shoulders while running.
  const sprayGeo = track(puffPlane.clone());
  const sprayAlphas = new Float32Array(SPRAY_FULL);
  const sprayAlphaAttr = new THREE.InstancedBufferAttribute(sprayAlphas, 1);
  sprayAlphaAttr.setUsage(THREE.DynamicDrawUsage);
  sprayGeo.setAttribute('aAlpha', sprayAlphaAttr);
  const sprayMesh = new THREE.InstancedMesh(sprayGeo, puffMat, SPRAY_FULL);
  sprayMesh.name = 'mob-spray';
  sprayMesh.frustumCulled = false;
  sprayMesh.renderOrder = 7;
  sprayMesh.visible = false;
  const sprayColor = new THREE.Color(0xf2f7fa);
  for (let i = 0; i < SPRAY_FULL; i++) sprayMesh.setColorAt(i, sprayColor);
  if (sprayMesh.instanceColor) sprayMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);

  /* ── 4. Ship-side rescue boat davit, wire falls & embarkation lights ── */

  const davit = new THREE.Group();
  davit.name = 'mob-davit';
  davit.visible = false;
  // Unit-built davit arms oriented so local +X points OUTBOARD (flipped via scale.x for starboard/port).
  const davitArms = new THREE.Group();
  {
    const b = createPartBuilder(THREE);
    const armWhite = 0xdbe1e7;
    const trimOrange = 0xe85a14;
    const darkSteel = 0x2f3640;
    const zHooks = [-1.85, 1.85];
    for (const z of zHooks) {
      // Deck mounting pedestal (x = 0 at hull deck edge, y = 0 at boat-deck / embarkation level).
      b.box(0.55, 3.2, 0.48, [-0.35, -1.6, z], armWhite);
      b.box(0.75, 0.28, 0.72, [-0.35, -3.1, z], darkSteel);
      // Curved / angled outboard gravity davit boom reaching 2.0 m outboard and +4.2 m up.
      b.box(0.44, 3.1, 0.36, [0.18, 1.32, z], armWhite, { rot: [0, 0, -0.34] });
      b.cyl(0.42, 0.36, 0.42, [0.68, 2.75, z], armWhite, { rot: [Math.PI / 2, 0, 0] }); // smooth elbow knee
      b.box(0.38, 2.15, 0.32, [1.34, 3.44, z], armWhite, { rot: [0, 0, -0.78] });
      // Sheave head housing at x = 2.0, y = 4.15.
      b.box(0.46, 0.48, 0.38, [2.0, 4.12, z], trimOrange);
      b.cyl(0.36, 0.14, 0.36, [2.0, 3.96, z], darkSteel, { rot: [Math.PI / 2, 0, 0] });
    }
    // Connecting cross-girder and winch drum.
    b.box(0.34, 0.34, 4.1, [1.72, 4.15, 0], armWhite);
    b.box(0.40, 0.30, 4.1, [-0.35, 0.0, 0], darkSteel);
    b.cyl(0.56, 1.15, 0.56, [-0.62, -0.45, 0], 0x3b4550, { rot: [Math.PI / 2, 0, 0] });
    // Twin embarkation floodlight fixtures mounted under the davit head.
    for (const z of [-1.25, 1.25]) {
      b.box(0.34, 0.18, 0.30, [1.55, 3.88, z], darkSteel, { rot: [0, 0, 0.4] });
    }
    const merged = b.finish();
    davitArms.add(new THREE.Mesh(track(merged.paint), solidMat));
  }
  const davitLampBulbs = [];
  const davitLampGlows = [];
  for (const z of [-1.25, 1.25]) {
    const bulb = new THREE.Mesh(track(new THREE.BoxGeometry(0.16, 0.08, 0.22)), lampWhiteMat);
    bulb.position.set(1.62, 3.80, z);
    const sp = makeGlowSprite(0xffd288, 12);
    sp.position.set(1.68, 3.74, z);
    davitArms.add(bulb, sp);
    davitLampBulbs.push(bulb);
    davitLampGlows.push(sp);
  }
  // Embarkation floodlight PointLight illuminating the hull side, falls and rescue boat at night.
  const davitLight = new THREE.PointLight(0xffe4b5, 0, 58, 1.1);
  davit.add(davitArms);

  // Twin vertical wire falls (unit height cylinder stretched dynamically from boat hooks to davit sheaves).
  const fallGeo = track(new THREE.CylinderGeometry(0.032, 0.032, 1, 6));
  const fallFwd = new THREE.Mesh(fallGeo, steelMat);
  const fallAft = new THREE.Mesh(fallGeo, steelMat);
  fallFwd.name = 'mob-fall-fwd';
  fallAft.name = 'mob-fall-aft';
  fallFwd.visible = false;
  fallAft.visible = false;

  group.add(person, buoy, smokeMesh, boat, wakeMesh, sprayMesh, davit, fallFwd, fallAft, boatPointLight, davitLight);

  /* ── Scratch objects (reused every frame — zero allocations) ────────── */

  const _sea = { h: 0, dhdx: 0, dhdz: 0 };
  const _m4 = new THREE.Matrix4();
  const _pos = new THREE.Vector3();
  const _scl = new THREE.Vector3();
  const _qCam = new THREE.Quaternion();
  const _qSpin = new THREE.Quaternion();
  const _qPuff = new THREE.Quaternion();
  const _zAxis = new THREE.Vector3(0, 0, 1);
  const _vA = new THREE.Vector3();
  const _vB = new THREE.Vector3();
  const _vMid = new THREE.Vector3();
  const _vDir = new THREE.Vector3();
  const _yUp = new THREE.Vector3(0, 1, 0);
  const _shipEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const _shipQuat = new THREE.Quaternion();
  const _shipPos = new THREE.Vector3();
  const _sheaveFwd = new THREE.Vector3();
  const _sheaveAft = new THREE.Vector3();
  const _hookFwd = new THREE.Vector3();
  const _hookAft = new THREE.Vector3();

  let wakeScroll = 0;
  // The boat as last drawn, and the water its stern has gone over (its newest first).
  let lastY = NaN, lastYaw = NaN, settle = 0, wasHung = false, wayMs = 0, wheel = 0, held = 0;
  const trail = [], _at = { e: 0, n: 0, heading: 0 };
  const tanRef = Math.tan(21 * RAD);

  function setWire(mesh, a, b) {
    _vDir.subVectors(b, a);
    const len = _vDir.length();
    if (len < 0.05) { mesh.visible = false; return; }
    mesh.visible = true;
    _vMid.addVectors(a, b).multiplyScalar(0.5);
    mesh.position.copy(_vMid);
    _vDir.divideScalar(len);
    mesh.quaternion.setFromUnitVectors(_yUp, _vDir);
    mesh.scale.set(1, len, 1);
  }

  function updateGlow(sprite, bulb, on, nightMix, cam, fogFar, baseScale, maxScale) {
    if (!on || nightMix <= 0.02) {
      sprite.visible = false;
      bulb.visible = true;
      return;
    }
    sprite.getWorldPosition(_vA);
    const d = cam ? cam.position.distanceTo(_vA) : 120;
    const fog = Number.isFinite(fogFar) ? 1 - smooth(fogFar * 0.6, fogFar * 1.25, d) : 1;
    const o = nightMix * fog;
    sprite.visible = o > 0.01;
    if (sprite.visible) {
      sprite.material.opacity = o;
      const fovMul = cam ? Math.tan((cam.fov * 0.5) * RAD) / tanRef : 1;
      const sc = clamp(Math.max(baseScale, d * 0.0068 * fovMul), baseScale, maxScale);
      sprite.scale.setScalar(sc);
    }
  }

  return {
    group,
    /**
     * @param {object|null} mob session.mob
     * @param {number} t continuous simulation time (s)
     * @param {object} [opts]
     */
    update(mob, t, opts) {
      const chop = opts?.chop ?? 0.35;
      const deckY = opts?.deckY ?? 12;
      const night = opts?.night ?? false;
      const dayMix = opts?.dayMix ?? (night ? 0 : 1);
      const nightMix = 1 - smooth(0.18, 0.72, dayMix);
      const elapsed = opts?.elapsed ?? t;
      const dt = opts?.dt ?? 0.016;
      const alpha = opts?.alpha ?? 1;
      people.work();
      const lite = !!opts?.lite;
      const cam = opts?.camera ?? null;
      const fogFar = opts?.fogFar ?? 14000;
      const own = opts?.own ?? null;
      const ownVisual = opts?.ownVisual ?? null;
      const windFrom = opts?.windFrom ?? 0;
      const windKn = opts?.windKn ?? 10;
      const cine = opts?.cinematic ?? null;
      const cineOn = !!(cine && cine.active);
      const offsetE = opts?.offsetE ?? 0;
      const offsetN = opts?.offsetN ?? 0;

      const on = !!mob && (mob.state !== 'idle' || cineOn);
      group.visible = on;
      if (!on) {
        davitLight.intensity = 0;
        boatPointLight.intensity = 0;
        return;
      }

      const hasCam = !!cam;
      const camX = hasCam ? cam.position.x : 0;
      const camZ = hasCam ? cam.position.z : 0;
      if (hasCam) _qCam.copy(cam.quaternion);
      else _qCam.identity();

      // Bulb brightness: dim matte domes in daylight so nothing glows unnaturally by day.
      const bulbShade = 0.25 + 0.75 * nightMix;
      lampWhiteMat.color.setRGB(bulbShade, bulbShade * 0.97, bulbShade * 0.88);
      lampAmberMat.color.setRGB(bulbShade, bulbShade * 0.62, bulbShade * 0.14);

      /* ── Person in the water ── */
      const p = mob.person;
      const showPerson = !!p && Number.isFinite(p.e) && !p.inBoat && !p.aboard && !cineOn;
      person.visible = showPerson;
      if (showPerson) {
        between(p, alpha, _at);
        const px = -(_at.e + offsetE);
        const pz = _at.n + offsetN;
        sampleDrawnSea(px, pz, elapsed, chop, lite, camX, camZ, hasCam, _sea);
        survivor.ride(px, pz, p.heading, elapsed, chop, _sea, cam?.position);
        updateGlow(personGlow, personBulb, lifejacketFlash(elapsed), nightMix, cam, fogFar, 0.78, 4.0);
      } else {
        personGlow.visible = false;
      }

      /* ── Lifebuoy + night light + daytime orange smoke ── */
      const lb = mob.lifebuoy;
      const showBuoy = !!lb && !cineOn;
      buoy.visible = showBuoy;
      if (showBuoy) {
        between(lb, alpha, _at);
        const bx = -(_at.e + offsetE);
        const bz = _at.n + offsetN;
        sampleDrawnSea(bx, bz, elapsed, chop, lite, camX, camZ, hasCam, _sea);
        const bBob = Math.sin(elapsed * 1.85 + 1.7) * 0.05 * (0.4 + chop * 0.5);
        buoy.position.set(bx, _sea.h + bBob, bz);
        buoy.rotation.set(clamp(-_sea.dhdz * 0.85, -0.5, 0.5), 0.35 + Math.sin(elapsed * 0.22) * 0.12, clamp(_sea.dhdx * 0.85, -0.5, 0.5), 'YXZ');
        // SOLAS lifebuoy self-igniting light: steady-pulsing white glow at night.
        const bFlash = 0.75 + 0.25 * Math.sin(elapsed * 4.5);
        updateGlow(buoyGlow, buoyBulb, true, nightMix * bFlash, cam, fogFar, 0.92, 4.8);

        // Daytime self-activating orange smoke signal for the first 15 minutes after the fall.
        const smokeAge = t - (mob.fallTime ?? t);
        const daySmoke = smooth(0.16, 0.48, dayMix);
        const endFade = 1 - smooth(SMOKE_DURATION_S - 60, SMOKE_DURATION_S, smokeAge);
        const smokeOn = daySmoke > 0.02 && smokeAge >= -1 && smokeAge <= SMOKE_DURATION_S && endFade > 0.01;
        smokeMesh.visible = smokeOn;
        if (smokeOn) {
          const count = lite ? SMOKE_LITE : SMOKE_FULL;
          smokeMesh.count = count;
          // Downwind unit vector in scene coords (x = -east, z = north).
          const toRad = (windFrom + 180) * RAD;
          const windX = -Math.sin(toRad);
          const windZ = Math.cos(toRad);
          const perpX = windZ;
          const perpZ = -windX;
          const windMs = Math.max(1.5, windKn * KN_MS);
          const travel = 16 + windMs * 2.8;
          const riseMax = 11.8 / (1 + windMs * 0.13);
          const nozzleX = bx + 1.08;
          const nozzleY = _sea.h + bBob + 0.34;
          const nozzleZ = bz - 0.26;
          // Continuous billowing phase driven by real elapsed time so paused snapshots still show a full plume.
          const basePhase = elapsed / SMOKE_LIFE_S;
          for (let i = 0; i < count; i++) {
            const u = fract(basePhase + i / count);
            const s0 = smokeSeeds[i * 4];
            const s1 = smokeSeeds[i * 4 + 1];
            const s2 = smokeSeeds[i * 4 + 2];
            const s3 = smokeSeeds[i * 4 + 3];
            // Nonlinear downwind spacing keeps puffs dense right from the canister nozzle even in 28 kn wind.
            const dist = Math.pow(u, 1.15) * travel;
            const spread = (0.34 + Math.pow(u, 0.92) * (2.8 + windMs * 0.10));
            const meander = Math.sin(u * 5.2 + s2 + elapsed * 0.35) * spread * 0.42 + s0 * spread * 0.50;
            const rise = Math.pow(u, 0.78) * riseMax + s1 * spread * 0.20;
            const px = nozzleX + windX * dist + perpX * meander;
            const py = Math.max(_sea.h + 0.32, nozzleY + rise);
            const pz = nozzleZ + windZ * dist + perpZ * meander;
            const size = (1.15 + Math.pow(u, 0.74) * (5.1 + windMs * 0.12)) * s3 * (lite ? 1.24 : 1.0);
            _pos.set(px, py, pz);
            _scl.set(size, size, size);
            _qSpin.setFromAxisAngle(_zAxis, s2 + u * 1.4 * (s0 >= 0 ? 1 : -1));
            _qPuff.copy(_qCam).multiply(_qSpin);
            _m4.compose(_pos, _qPuff, _scl);
            smokeMesh.setMatrixAt(i, _m4);
            const a = smooth(0.0, 0.05, u) * Math.pow(1 - u, 1.2) * 0.80 * daySmoke * endFade;
            smokeAlphas[i] = a;
            _col.copy(smokeColorStart).lerp(smokeColorEnd, smooth(0.08, 0.9, u));
            smokeMesh.setColorAt(i, _col);
          }
          smokeMesh.instanceMatrix.needsUpdate = true;
          smokeAlphaAttr.needsUpdate = true;
          if (smokeMesh.instanceColor) smokeMesh.instanceColor.needsUpdate = true;
        }
      } else {
        buoyGlow.visible = false;
        smokeMesh.visible = false;
      }

      /* ── Rescue boat + davit & falls + wake ── */
      const b = mob.boat;
      const onFalls = cineOn || (!!b && (b.state === 'lowering' || b.state === 'hoisting'));
      const showBoat = cineOn || (!!b && b.state !== 'stowed' && b.state !== 'aboard');
      boat.visible = showBoat;
      davit.visible = onFalls;
      bridle.visible = onFalls;

      if (!showBoat) {
        trail.length = 0; settle = 0; wasHung = false; wayMs = 0;
        fallFwd.visible = false;
        fallAft.visible = false;
        wakeMesh.visible = false;
        bowWaveMesh.visible = false;
        sprayMesh.visible = false;
        boatMastGlow.visible = false;
        boatStrobeGlow.visible = false;
        davitLight.intensity = 0;
        boatPointLight.intensity = 0;
        return;
      }

      const side = (b?.side ?? mob.side) >= 0 ? 1 : -1;
      const showRescued = cineOn || !!p?.inBoat || b?.state === 'hoisting' || b?.state === 'aboard';
      // `seated`: how many survivors sit in it (a raft's); otherwise the one person on the stretcher.
      const sitting = mob.seated ?? null;
      rescued.visible = showRescued && sitting === null;
      for (let i = 0; i < seated.length; i++) seated[i].group.visible = i < (sitting ?? 0);

      // Drawn between its last two steps, as the ships are.
      if (b) between(b, alpha, _at); else { _at.e = own?.e ?? 0; _at.n = own?.n ?? 0; _at.heading = own?.heading ?? 0; }
      const boatE = _at.e, boatN = _at.n;
      let boatX = -(boatE + offsetE);
      let boatZ = boatN + offsetN;
      let boatY = 0;
      let boatYaw = -_at.heading * RAD;
      wayMs += ((b?.speed ?? 0) - wayMs) * Math.min(1, dt * 3);
      // Sliding in under the falls, until it is hooked on; and held a little way up while the ship has too much way on to let go.
      const slide = b && !cineOn ? hookLeft(b, t) : 0;
      const fast = !!b && b.state === 'lowering' && Math.abs(own?.speed ?? 0) / KN_MS > MOB_GUIDE.launchMaxKn;
      held = cineOn ? 0 : clamp(held + (fast ? 1 : -1) * dt * 0.05, 0, FALLS_HOLD);
      const height = () => (cineOn ? clamp(cine.hoistFrac ?? 0, 0, 1)
        : b.state === 'lowering' ? clamp((b.launchAt - t) / MOB_GUIDE.lowerS, held, 1)
          : clamp((t - (b.at - MOB_GUIDE.hoistS + MOB_GUIDE.hookS)) / (MOB_GUIDE.hoistS - MOB_GUIDE.hookS), 0, 1));
      let boatPitch = 0;
      let boatRoll = 0;

      if (onFalls && own) {
        // Align davit and hanging boat to own ship's exact interpolated pose (zero step jitter).
        const at = ownVisual?.at ?? own;
        const hPos = ownVisual?.holder?.position;
        const hRot = ownVisual?.holder?.rotation;
        const heave = hPos ? hPos.y : 0;
        const sPitch = hRot ? hRot.x : 0;
        const sRoll = hRot ? hRot.z : 0;
        const sYaw = -at.heading * RAD;
        _shipPos.set(-(at.e + offsetE), heave, at.n + offsetN);
        _shipEuler.set(sPitch, sYaw, sRoll, 'YXZ');
        _shipQuat.setFromEuler(_shipEuler);

        const halfB = own.spec.B * 0.5;
        // Outward side in ship local frame: starboard (+1) is -X, port (-1) is +X.
        const outSign = -side;
        // Place davit pedestal at deck edge on the active side, embarkation height at deckY.
        _vA.set(outSign * halfB, deckY, 0).applyQuaternion(_shipQuat).add(_shipPos);
        davit.position.copy(_vA);
        davit.quaternion.copy(_shipQuat);
        // Rotate 180 deg around Y for starboard (-X) so +X davit arm reaches outboard without flipping winding.
        davitArms.rotation.y = outSign > 0 ? 0 : Math.PI;

        // World positions of the fore & aft davit sheave blocks (2.0 m outboard, +3.96 m above deckY).
        _sheaveFwd.set(outSign * (halfB + 2.0), deckY + 3.96, 1.85).applyQuaternion(_shipQuat).add(_shipPos);
        _sheaveAft.set(outSign * (halfB + 2.0), deckY + 3.96, -1.85).applyQuaternion(_shipQuat).add(_shipPos);

        // Boat hangs vertically beneath the midpoint of the two sheaves, or is still on its way in there.
        boatX = (_sheaveFwd.x + _sheaveAft.x) * 0.5;
        boatZ = (_sheaveFwd.z + _sheaveAft.z) * 0.5;
        if (slide > 0) {
          _vA.set(outSign * b.hook.out * slide, 0, b.hook.along * slide).applyAxisAngle(_yUp, sYaw);
          boatX += _vA.x; boatZ += _vA.z;
        }
        sampleDrawnSea(boatX, boatZ, elapsed, chop, lite, camX, camZ, hasCam, _sea);
        const waterY = _sea.h + 0.12;

        const frac = height();
        const topY = Math.min(_sheaveFwd.y, _sheaveAft.y) - 3.6;
        boatY = waterY + (topY - waterY) * frac;
        boatYaw = sYaw - (slide > 0 ? b.hook.turn * RAD * slide : 0);
        // Gentle pendulum sway while suspended mid-air; dampens as it nears the davit cradle.
        const air = Math.sin(frac * Math.PI);
        boatRoll = sRoll * 0.5 + Math.sin(elapsed * 1.25) * 0.032 * air * (0.6 + chop * 0.4);
        boatPitch = sPitch * 0.5 + Math.cos(elapsed * 1.05) * 0.016 * air;

        boat.position.set(boatX, boatY, boatZ);
        boat.rotation.set(boatPitch, boatYaw, boatRoll, 'YXZ');

        // Stretch the two steel wire falls from the boat's lifting hooks up to the davit sheaves.
        _hookFwd.set(0, 1.42, 1.85).applyEuler(boat.rotation).add(boat.position);
        _hookAft.set(0, 1.42, -1.85).applyEuler(boat.rotation).add(boat.position);
        if (slide > 0.004) {
          // The falls hang to the water, ready for it.
          for (const [wire, sheave] of [[fallFwd, _sheaveFwd], [fallAft, _sheaveAft]]) setWire(wire, _vB.set(sheave.x, waterY + 1.3, sheave.z), sheave);
        } else {
          setWire(fallFwd, _hookFwd, _sheaveFwd);
          setWire(fallAft, _hookAft, _sheaveAft);
        }

        // Embarkation deck floodlights on the davit at night.
        for (let i = 0; i < davitLampGlows.length; i++) {
          updateGlow(davitLampGlows[i], davitLampBulbs[i], true, nightMix, cam, fogFar, 0.82, 4.2);
        }
        davitLight.intensity = nightMix > 0.02 ? (cineOn ? 24 : 15) * nightMix : 0;
        // 3.2 m outboard and up on the davit arms (turned half round to starboard).
        davitLight.position.set(outSign * 3.2, 3.2, 0).applyQuaternion(davit.quaternion).add(davit.position);
      } else if (onFalls) {
        davit.visible = false;
        fallFwd.visible = false;
        fallAft.visible = false;
        davitLight.intensity = 0;
        boatY = height() * deckY;
        boat.position.set(boatX, boatY, boatZ);
        boat.rotation.set(0, boatYaw, 0, 'YXZ');
      } else {
        fallFwd.visible = false;
        fallAft.visible = false;
        davitLight.intensity = 0;
        sampleDrawnSea(boatX, boatZ, elapsed, chop, lite, camX, camZ, hasCam, _sea);
        const speedMs = wayMs;
        const speedFrac = clamp(speedMs / (6 * KN_MS), 0, 1);
        const boatBob = Math.sin(elapsed * 1.7 + 3.1) * 0.06 * (0.4 + chop * 0.5);
        boatY = _sea.h + boatBob + speedFrac * 0.08;
        // Transform world wave slope into boat pitch & roll, plus subtle bow rise at speed.
        const cY = Math.cos(boatYaw), sY = Math.sin(boatYaw);
        const slopeFwd = _sea.dhdx * sY + _sea.dhdz * cY;
        const slopeRight = _sea.dhdx * cY - _sea.dhdz * sY;
        boatPitch = clamp(-slopeFwd * 0.72 - speedFrac * 0.065, -0.35, 0.35);
        boatRoll = clamp(slopeRight * 0.72, -0.38, 0.38);
        boat.position.set(boatX, boatY, boatZ);
        boat.rotation.set(boatPitch, boatYaw, boatRoll, 'YXZ');
      }
      // From the falls to the sea and back without a step: what is left of the difference in height dies away.
      if (onFalls !== wasHung) { if (Number.isFinite(lastY) && Math.abs(lastY - boatY) < 3) settle = lastY - boatY; wasHung = onFalls; }
      settle *= Math.exp(-dt * 3);
      boat.position.y = lastY = boatY + settle;

      // The crew at their work.
      const yawRate = dt > 0 && Number.isFinite(lastYaw) ? clamp(Math.atan2(Math.sin(boatYaw - lastYaw), Math.cos(boatYaw - lastYaw)) / dt, -1, 1) : 0;
      lastYaw = boatYaw;
      wheel += (yawRate * 4 - wheel) * Math.min(1, dt * 2.5);
      const doing = b?.state === 'pickup' ? 'haul' : showRescued && sitting === null ? 'tend' : (sitting ?? 0) > 0 ? 'mind' : 'look';
      const far = hasCam ? boat.position.distanceTo(cam.position) : 0;
      crewAt(doing, elapsed, dt, far, wheel);
      if (rescued.visible) { liePose(lying.pose, elapsed); lying.apply(far); }
      for (let i = 0; i < seated.length; i++) if (seated[i].group.visible) { sitPose(seated[i].pose, elapsed + i * 2.7); seated[i].apply(far); }

      // Boat night navigation/rescue lights & cockpit fill light.
      updateGlow(boatMastGlow, boatMastBulb, true, nightMix, cam, fogFar, 0.65, 4.4);
      const strobeOn = fract(elapsed * 1.4) < 0.22;
      updateGlow(boatStrobeGlow, boatStrobeBulb, strobeOn, nightMix, cam, fogFar, 0.55, 3.8);
      boatPointLight.intensity = nightMix > 0.02 ? (cineOn ? 5.5 : 3.2) * nightMix : 0;
      boatPointLight.position.set(0, 2.35, -0.4).applyEuler(boat.rotation).add(boat.position);

      /* ── White bow wave, stern wake & bow spray while running ── */
      const speedMs = onFalls ? 0 : wayMs;
      const wakeGain = smooth(0.35, 2.4, speedMs);
      const showWake = !onFalls && wakeGain > 0.01;
      wakeMesh.visible = showWake;
      bowWaveMesh.visible = showWake;
      if (showWake) {
        const dayWake = 0.34 + 0.66 * dayMix;
        wakeScroll = fract(wakeScroll - dt * (0.45 + speedMs * 0.34));
        wakeTex.offset.y = wakeScroll;
        bowWaveTex.offset.y = fract(wakeScroll * 1.35);
        wakeMat.opacity = 0.90 * wakeGain * dayWake;
        bowWaveMat.opacity = 0.92 * wakeGain * dayWake;
        bowWaveMesh.scale.set(0.85 + 0.35 * wakeGain, 0.8 + 0.5 * wakeGain, 1);

        // Drape the stern wake ribbon over the 3D ocean waves, along the water the boat has come over.
        const fwdX = Math.sin(boatYaw);
        const fwdZ = Math.cos(boatYaw);
        const rightX = fwdZ;
        const rightZ = -fwdX;
        const wakeLen = 14 + 16 * wakeGain;
        const widthMul = 0.8 + 0.35 * wakeGain;
        const arr = wakePosAttr.array;
        const sternE = boatE + 2.4 * fwdX, sternN = boatN - 2.4 * fwdZ;   // (x is west)
        if (!trail.length || Math.hypot(trail[0].e - sternE, trail[0].n - sternN) > 0.6) {
          if (trail.length && Math.hypot(trail[0].e - sternE, trail[0].n - sternN) > 30) trail.length = 0;
          trail.unshift(trail.length > 70 ? trail.pop() : { e: 0, n: 0 });
          trail[0].e = sternE; trail[0].n = sternN;
        }
        let from = -1, atE = sternE, atN = sternN, gone = 0, dirE = -fwdX, dirN = fwdZ;
        for (let i = 0; i <= WAKE_SEGS; i++) {
          const u = i / WAKE_SEGS;
          let need = u * wakeLen - gone;
          // On down the track, from point to point.
          while (need > 1e-6 && from + 1 < trail.length) {
            const q = trail[from + 1], de = q.e - atE, dn = q.n - atN, d = Math.hypot(de, dn);
            if (d > 0.05) { const k = 0.5; dirE += (-de / d - dirE) * k; dirN += (-dn / d - dirN) * k; }
            if (d <= need) { atE = q.e; atN = q.n; need -= d; gone += d; from++; } else { const k = need / d; atE += de * k; atN += dn * k; gone += need; need = 0; }
          }
          const cx = -(atE + offsetE), cz = atN + offsetN, dl = Math.hypot(dirE, dirN) || 1;
          const acX = dirN / dl, acZ = dirE / dl;   // across it, to port of the way it went
          const hw = (1.15 + Math.pow(u, 0.82) * 4.8) * widthMul * smooth(-0.5, 5, trail.length * 0.6 - u * wakeLen);   // none past where it set off
          for (let k = 0; k <= WAKE_ACROSS; k++) {
            const across = (k / WAKE_ACROSS * 2 - 1) * hw;
            const x = cx + acX * across, z = cz + acZ * across;
            sampleDrawnSea(x, z, elapsed, chop, lite, camX, camZ, hasCam, _sea);
            const base = (i * (WAKE_ACROSS + 1) + k) * 3;
            arr[base] = x; arr[base + 1] = _sea.h + 0.16; arr[base + 2] = z;
          }
        }
        wakePosAttr.needsUpdate = true;

        // Bow spray puffs off the shoulders at speed.
        const sprayOn = wakeGain > 0.25;
        sprayMesh.visible = sprayOn;
        if (sprayOn) {
          const count = lite ? SPRAY_LITE : SPRAY_FULL;
          sprayMesh.count = count;
          for (let i = 0; i < count; i++) {
            const sideSign = i % 2 === 0 ? 1 : -1;
            const u = fract(elapsed * 1.65 + i / count);
            const zLoc = 2.85 - u * 4.2;
            const xLoc = sideSign * (0.62 + u * 1.95);
            const yLoc = 0.16 + Math.sin(u * Math.PI) * (0.62 + 0.30 * chop) * wakeGain;
            _pos.set(
              boatX + fwdX * zLoc + rightX * xLoc,
              boatY + yLoc,
              boatZ + fwdZ * zLoc + rightZ * xLoc
            );
            const sc = (0.45 + u * 1.15) * (0.75 + 0.4 * wakeGain);
            _scl.set(sc, sc, sc);
            _qSpin.setFromAxisAngle(_zAxis, i * 1.7 + u * 2.2 * sideSign);
            _qPuff.copy(_qCam).multiply(_qSpin);
            _m4.compose(_pos, _qPuff, _scl);
            sprayMesh.setMatrixAt(i, _m4);
            sprayAlphas[i] = smooth(0, 0.14, u) * (1 - u) * 0.78 * wakeGain * dayWake;
          }
          sprayMesh.instanceMatrix.needsUpdate = true;
          sprayAlphaAttr.needsUpdate = true;
        }
      } else {
        sprayMesh.visible = false;
      }
    },
    dispose() {
      parent.remove(group);
      for (const d of disposables) d.dispose();
      smokeMesh.dispose();
      sprayMesh.dispose();
      people.dispose();
    }
  };
}
