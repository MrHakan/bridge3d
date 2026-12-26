/* ==========================================================================
   Bridge 3D — fishing gear and tow hawsers in the 3D window
   --------------------------------------------------------------------------
   Draws the gear of any traffic vessel that streams one (js/fleet-rules.js
   gearLine) and of any tug towing a barge:
     · Tow: a steel hawser from the tug's towing point aft sagging in a
       catenary that dips under the surface mid-length and rises into a
       V-bridle at the barge's bow.
     · Single trawl: twin taut steel warps from the trawler's stern gantry
       leading steeply down into the water, with a subtle surface disturbance
       trail where they slice the sea.
     · Pair trawl: two partner vessels towing ONE shared net — a taut warp
       from each vessel's stern converging to a shared cod-end ~gear.length
       astern of their midpoint, with converging warp-slice wakes, a faint
       central wash slick and cod-end marker floats.
     · Drift-net: a curved line of bobbing headline floats along the gear
       line, ending in a dan buoy with a black-and-orange flag by day and a
       small yellow all-round light visible to ~2 NM at night.

   Everything is instanced so draw calls stay constant regardless of fleet
   size. Zero per-frame allocations; all geometries, materials and instance
   buffers are built once and freed in dispose().
   Scene frame (js/colreg/scene.js): x = −east, y = up, z = north.
   ========================================================================== */

import { LIGHT_COLOURS } from './colreg/lights.js';
import { NM } from './colreg/sim-core.js';
import { nearGlow } from './near-glow.js';
import { SEA_WAVES } from './sea-waves.js';
import { SEA_DRAWN, longFade, shortSea } from './sea-short.js';

const RAD = Math.PI / 180;
const TAU = Math.PI * 2;
const WAVE_FADE = 1050;
export const DAN_RANGE_M = 2 * NM;
export const DAN_FADE_END_M = DAN_RANGE_M * 1.15;
export const STOW_RANGE_M = 1.8 * NM;
const MAX_MARKERS = 96;
const INITIAL_CANDIDATES = 256;

const cmpCandidateDist = (a, b) => a.dist - b.dist;

/** Whether a drift-net dan-buoy lantern should still be updated at `danDistM`. */
export function danLanternEligible(danDistM, lit) {
  return lit > 0.01 && danDistM <= DAN_FADE_END_M;
}

/** Instanced pool budgets for Full and Lite FX (nearest vessels win if over budget). */
export const GEAR_POOLS = Object.freeze({
  full: Object.freeze({ rangeM: 2 * NM, wires: 640, floats: 2400, trawls: 36, washes: 96, dans: 40, stowStakes: 256, stowFlags: 128 }),
  lite: Object.freeze({ rangeM: 1.5 * NM, wires: 384, floats: 1200, trawls: 24, washes: 56, dans: 32, stowStakes: 160, stowFlags: 96 })
});

// The sea's live wave components (js/sea-waves.js), so floating objects ride the rendered sea.
const WAVES = SEA_WAVES;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * Computes the shared pair-trawl geometry for two vessels `a` and `b`
 * (each `{ e, n, heading, L?, spec?: { L }, gear?: { length }, length?: number }`).
 * Writes into `out` (zero allocations when reused) and returns `out`.
 */
export function pairTrawlGeometry(a, b, out = {}) {
  const midE = 0.5 * (a.e + b.e);
  const midN = 0.5 * (a.n + b.n);
  const ha = a.heading * RAD;
  const hb = b.heading * RAD;
  const sa = Math.sin(ha), ca = Math.cos(ha);
  const sb = Math.sin(hb), cb = Math.cos(hb);
  const fwdE = sa + sb;
  const fwdN = ca + cb;
  const mag = Math.hypot(fwdE, fwdN);
  const uFwdE = mag >= 1e-4 ? fwdE / mag : sa;
  const uFwdN = mag >= 1e-4 ? fwdN / mag : ca;
  const aftE = -uFwdE;
  const aftN = -uFwdN;
  const lenA = a.gear?.length ?? a.length ?? 450;
  const lenB = b.gear?.length ?? b.length ?? lenA;
  const netLength = 0.5 * (lenA + lenB);
  const La = a.spec?.L ?? a.L ?? 30;
  const Lb = b.spec?.L ?? b.L ?? 30;

  out.midE = midE;
  out.midN = midN;
  out.aftE = aftE;
  out.aftN = aftN;
  out.netLength = netLength;
  out.codE = midE + aftE * netLength;
  out.codN = midN + aftN * netLength;
  out.sternAE = a.e - sa * (La * 0.46);
  out.sternAN = a.n - ca * (La * 0.46);
  out.sternBE = b.e - sb * (Lb * 0.46);
  out.sternBN = b.n - cb * (Lb * 0.46);
  out.sep = Math.hypot(b.e - a.e, b.n - a.n);
  return out;
}

/** Evaluates the ocean shader's wave height and slope at world (x, z) without allocating. */
function sampleSea(x, z, elapsed, chop, lite, camX, camZ, hasCam, out) {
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

/** Merges positioned non-indexed geometries with flat per-part vertex colours into one BufferGeometry. */
function mergeColoredGeos(THREE, parts) {
  let totalVerts = 0;
  const prepared = [];
  for (const p of parts) {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo.clone();
    if (p.sx || p.sy || p.sz) g.scale(p.sx ?? 1, p.sy ?? 1, p.sz ?? 1);
    if (p.rz) g.rotateZ(p.rz);
    if (p.tx || p.ty || p.tz) g.translate(p.tx || 0, p.ty || 0, p.tz || 0);
    totalVerts += g.attributes.position.count;
    prepared.push({ g, col: new THREE.Color(p.color) });
    p.geo.dispose();
  }
  const pos = new Float32Array(totalVerts * 3);
  const nrm = new Float32Array(totalVerts * 3);
  const col = new Float32Array(totalVerts * 3);
  let off = 0;
  for (const { g, col: c } of prepared) {
    const pAttr = g.attributes.position;
    const nAttr = g.attributes.normal;
    const n = pAttr.count;
    pos.set(pAttr.array, off * 3);
    if (nAttr) nrm.set(nAttr.array, off * 3);
    for (let i = 0; i < n; i++) {
      const k = (off + i) * 3;
      col[k] = c.r; col[k + 1] = c.g; col[k + 2] = c.b;
    }
    off += n;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeBoundingSphere();
  return out;
}

/** Soft twin-track surface foam texture for trawl warp entry and wake disturbance. */
function makeDisturbanceTexture(THREE) {
  const W = 64, H = 128;
  const data = new Uint8Array(W * H * 4);
  for (let j = 0; j < H; j++) {
    // j = H - 1 maps to uv.y = 1 (warp entry at z = 0); j = 0 maps to uv.y = 0 (tail astern).
    const v = 1 - j / (H - 1);
    const along = smooth(0.0, 0.14, v) * Math.pow(1 - v, 1.55);
    const entry = Math.exp(-Math.pow((v - 0.14) / 0.09, 2));
    for (let i = 0; i < W; i++) {
      const u = (i + 0.5) / W;
      const sx = Math.abs(u - 0.5) * 2;
      // Twin warp streaks near sx = 0.58 + soft turbulent wash between them.
      const warp = Math.exp(-Math.pow((sx - 0.58) / 0.17, 2));
      const wash = Math.exp(-Math.pow(sx / 0.72, 2)) * 0.45;
      const ripple = 0.72 + 0.28 * Math.sin(v * TAU * 7 + sx * 11) * Math.cos(v * TAU * 4 - sx * 6);
      const foam = clamp((warp * (0.55 + 0.45 * entry) + wash) * along * ripple * (1 - smooth(0.86, 1.0, sx)), 0, 1);
      const idx = (j * W + i) * 4;
      data[idx] = 236;
      data[idx + 1] = 246;
      data[idx + 2] = 252;
      data[idx + 3] = Math.round(foam * 255);
    }
  }
  const tex = new THREE.DataTexture(data, W, H);
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Builds the reusable 3D gear manager.
 * @param {typeof import('three')} THREE
 * @param {import('three').Object3D} parent
 * @param {{glowTexture: import('three').Texture, lite?: boolean}} opts
 */
export function createGearVisual(THREE, parent, { glowTexture, lite = false } = {}) {
  const pool = lite ? GEAR_POOLS.lite : GEAR_POOLS.full;
  const MAX_WIRES = pool.wires;
  const MAX_FLOATS = pool.floats;
  const MAX_WASHES = pool.washes;
  const MAX_TRAWLS = pool.trawls;
  const MAX_DANS = pool.dans;
  const MAX_STOW_STAKES = pool.stowStakes;
  const MAX_STOW_FLAGS = pool.stowFlags;
  const GEAR_RANGE_M = pool.rangeM;

  const group = new THREE.Group();
  group.name = 'gear';
  parent.add(group);

  const disposables = [];
  const track = (x) => { disposables.push(x); return x; };

  /* ── Shared instanced wires (tow hawsers, bridles, trawl warps) ─────── */

  const wireGeo = track(new THREE.CylinderGeometry(1, 1, 1, lite ? 4 : 6, 1, true));
  const wireMat = track(new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.52, metalness: 0.42
  }));
  const wireMesh = new THREE.InstancedMesh(wireGeo, wireMat, MAX_WIRES);
  wireMesh.name = 'gear-wires';
  wireMesh.frustumCulled = false;
  wireMesh.count = 0;
  wireMesh.visible = false;
  wireMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const _initCol = new THREE.Color(0x283038);
  for (let i = 0; i < MAX_WIRES; i++) wireMesh.setColorAt(i, _initCol);
  if (wireMesh.instanceColor) wireMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  group.add(wireMesh);

  /* ── Shared instanced floats (drift-net corklines & pair cod-ends) ──── */

  const floatGeo = track(new THREE.SphereGeometry(1, lite ? 5 : 7, lite ? 3 : 5));
  const floatMat = track(new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.55, metalness: 0.05
  }));
  const floatMesh = new THREE.InstancedMesh(floatGeo, floatMat, MAX_FLOATS);
  floatMesh.name = 'gear-floats';
  floatMesh.frustumCulled = false;
  floatMesh.count = 0;
  floatMesh.visible = false;
  floatMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < MAX_FLOATS; i++) floatMesh.setColorAt(i, _initCol);
  if (floatMesh.instanceColor) floatMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  group.add(floatMesh);

  /* ── Shared instanced trawl surface disturbance ribbons (1 DC) ──────── */

  const distTex = track(makeDisturbanceTexture(THREE));
  const distGeo = track(new THREE.PlaneGeometry(1, 1));
  distGeo.rotateX(-Math.PI / 2);
  distGeo.translate(0, 0, 0.5);
  const distMat = track(new THREE.MeshBasicMaterial({
    map: distTex, color: 0xffffff, transparent: true, opacity: 0.36,
    depthWrite: false, fog: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
  }));
  const washMesh = new THREE.InstancedMesh(distGeo, distMat, MAX_WASHES);
  washMesh.name = 'gear-trawl-wash';
  washMesh.frustumCulled = false;
  washMesh.renderOrder = 3;
  washMesh.count = 0;
  washMesh.visible = false;
  washMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  const _whiteCol = new THREE.Color(0xffffff);
  for (let i = 0; i < MAX_WASHES; i++) washMesh.setColorAt(i, _whiteCol);
  if (washMesh.instanceColor) washMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  group.add(washMesh);

  /* ── Shared instanced dan buoys (body, flag, bulb, night glow = 4 DCs) ─ */

  const danBodyGeo = track(mergeColoredGeos(THREE, [
    { geo: new THREE.CylinderGeometry(0.52, 0.40, 0.68, lite ? 6 : 10), ty: 0.12, color: 0xff5510 },
    { geo: new THREE.CylinderGeometry(0.535, 0.50, 0.18, lite ? 6 : 10), ty: 0.30, color: 0x161a20 },
    { geo: new THREE.CylinderGeometry(0.09, 0.07, 1.1, 5), ty: -0.58, color: 0x161a20 },
    { geo: new THREE.CylinderGeometry(0.048, 0.062, 3.85, lite ? 5 : 6), ty: 1.92, color: 0xd0c094 },
    { geo: new THREE.CylinderGeometry(0.12, 0.12, 0.09, 6), ty: 3.78, color: 0x161a20 }
  ]));
  const danBodyMat = track(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.62, metalness: 0.06
  }));
  const danBodyMesh = new THREE.InstancedMesh(danBodyGeo, danBodyMat, MAX_DANS);
  danBodyMesh.name = 'gear-dan-bodies';
  danBodyMesh.frustumCulled = false;
  danBodyMesh.count = 0;
  danBodyMesh.visible = false;
  danBodyMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(danBodyMesh);

  const danFlagGeo = track(mergeColoredGeos(THREE, [
    { geo: new THREE.PlaneGeometry(1.36, 0.44), tx: 0.68, ty: 0.22, color: 0xff5510 },
    { geo: new THREE.PlaneGeometry(1.36, 0.44), tx: 0.68, ty: -0.22, color: 0x161a20 }
  ]));
  const danFlagMat = track(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.58, metalness: 0.04, side: THREE.DoubleSide
  }));
  const danFlagMesh = new THREE.InstancedMesh(danFlagGeo, danFlagMat, MAX_DANS);
  danFlagMesh.name = 'gear-dan-flags';
  danFlagMesh.frustumCulled = false;
  danFlagMesh.count = 0;
  danFlagMesh.visible = false;
  danFlagMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(danFlagMesh);

  const danBulbGeo = track(new THREE.SphereGeometry(0.10, 6, 4));
  const danBulbMat = track(new THREE.MeshBasicMaterial({ color: 0xffffff }));
  const danBulbMesh = new THREE.InstancedMesh(danBulbGeo, danBulbMat, MAX_DANS);
  danBulbMesh.name = 'gear-dan-bulbs';
  danBulbMesh.frustumCulled = false;
  danBulbMesh.count = 0;
  danBulbMesh.visible = false;
  danBulbMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < MAX_DANS; i++) danBulbMesh.setColorAt(i, _initCol);
  if (danBulbMesh.instanceColor) danBulbMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  group.add(danBulbMesh);

  // Camera-facing additive glow billboards for all lit dan buoys in 1 draw call.
  const danGlowGeo = track(new THREE.PlaneGeometry(1, 1));
  const danGlowMat = track(nearGlow(new THREE.MeshBasicMaterial({
    map: glowTexture, color: 0xffffff, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false
  })));
  const danGlowMesh = new THREE.InstancedMesh(danGlowGeo, danGlowMat, MAX_DANS);
  danGlowMesh.name = 'gear-dan-glows';
  danGlowMesh.frustumCulled = false;
  danGlowMesh.renderOrder = 11;
  danGlowMesh.count = 0;
  danGlowMesh.visible = false;
  danGlowMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < MAX_DANS; i++) danGlowMesh.setColorAt(i, _whiteCol);
  if (danGlowMesh.instanceColor) danGlowMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  group.add(danGlowMesh);

  /* ── Shared instanced stow-net stake pairs + float clusters (1 DC) ──── */

  const stakeSegs = lite ? 4 : 5;
  const floatSegW = lite ? 4 : 5;
  const stowStakeGeo = track(mergeColoredGeos(THREE, [
    // Port & starboard slightly splayed bamboo/steel stakes driven through the float cluster
    { geo: new THREE.CylinderGeometry(0.088, 0.115, 3.6, stakeSegs), rz: 0.11, tx: -0.92, ty: 0.92, color: 0xcab47e },
    { geo: new THREE.CylinderGeometry(0.088, 0.115, 3.6, stakeSegs), rz: -0.11, tx: 0.92, ty: 0.92, color: 0x7e8a94 },
    // Dark steel collar bands near tops of stakes
    { geo: new THREE.CylinderGeometry(0.11, 0.11, 0.24, stakeSegs), rz: 0.11, tx: -1.08, ty: 2.35, color: 0x22282e },
    { geo: new THREE.CylinderGeometry(0.11, 0.11, 0.24, stakeSegs), rz: -0.11, tx: 1.08, ty: 2.35, color: 0x22282e },
    // Horizontal cross-tie spar linking the pair above the waterline
    { geo: new THREE.CylinderGeometry(0.055, 0.055, 1.95, 4), rz: Math.PI / 2, ty: 0.88, color: 0x5c4d38 },
    // Clustered net head floats riding the waterline between the stakes
    { geo: new THREE.SphereGeometry(0.56, floatSegW, 3), sx: 1, sy: 0.78, sz: 1, tx: -0.50, ty: 0.14, tz: 0.18, color: 0xf45c14 },
    { geo: new THREE.SphereGeometry(0.52, floatSegW, 3), sx: 1, sy: 0.78, sz: 1, tx: 0.50, ty: 0.14, tz: 0.14, color: 0xff460e },
    { geo: new THREE.SphereGeometry(0.44, floatSegW, 3), sx: 1, sy: 0.80, sz: 1, tx: 0.0, ty: 0.12, tz: -0.44, color: 0xf0ead8 }
  ]));
  const stowStakeMat = track(new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.62, metalness: 0.08
  }));
  const stowStakeMesh = new THREE.InstancedMesh(stowStakeGeo, stowStakeMat, MAX_STOW_STAKES);
  stowStakeMesh.name = 'gear-stow-stakes';
  stowStakeMesh.frustumCulled = false;
  stowStakeMesh.count = 0;
  stowStakeMesh.visible = false;
  stowStakeMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  group.add(stowStakeMesh);

  /* ── Shared instanced marker buoy flags (1 DC, orange/black or red) ─── */

  const stowFlagGeo = track((() => {
    // Two horizontal bands: uv.x = 1 on upper half, uv.x = 0 on lower half.
    const pos = [
      // Upper band (+Y)
      0, 0, 0,    1.42, 0, 0,    1.42, 0.44, 0,
      0, 0, 0,    1.42, 0.44, 0, 0, 0.44, 0,
      // Lower band (-Y)
      0, -0.44, 0, 1.42, -0.44, 0, 1.42, 0, 0,
      0, -0.44, 0, 1.42, 0, 0,     0, 0, 0
    ];
    const nrm = [
      0, 0, 1, 0, 0, 1, 0, 0, 1,
      0, 0, 1, 0, 0, 1, 0, 0, 1,
      0, 0, 1, 0, 0, 1, 0, 0, 1,
      0, 0, 1, 0, 0, 1, 0, 0, 1
    ];
    const uv = [
      1, 0, 1, 0, 1, 0,
      1, 0, 1, 0, 1, 0,
      0, 0, 0, 0, 0, 0,
      0, 0, 0, 0, 0, 0
    ];
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.computeBoundingSphere();
    return g;
  })());
  const stowFlagMat = track(new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 0.58, metalness: 0.04, side: THREE.DoubleSide
  }));
  stowFlagMat.onBeforeCompile = (shader) => {
    // Orange/black flags pass instanceColor with g > 0.05 (linear: orange 0.102, top orange, bottom black); red flags
    // pass g <= 0.05 (linear 0.016, solid red).
    shader.vertexShader = shader.vertexShader.replace(
      '#include <color_vertex>',
      `#if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA ) || defined( USE_INSTANCING_COLOR )
\tvColor = vec4( 1.0 );
#endif
#ifdef USE_INSTANCING_COLOR
\tfloat isTwoTone = step( 0.05, instanceColor.g );
\tvec3 bandCol = mix( vec3( 0.08, 0.09, 0.11 ), instanceColor.rgb, uv.x );
\tvColor.rgb *= mix( instanceColor.rgb, bandCol, isTwoTone );
#endif`
    );
  };
  stowFlagMat.customProgramCacheKey = () => 'bridge3d-stow-flag-v1';
  const stowFlagMesh = new THREE.InstancedMesh(stowFlagGeo, stowFlagMat, MAX_STOW_FLAGS);
  stowFlagMesh.name = 'gear-stow-flags';
  stowFlagMesh.frustumCulled = false;
  stowFlagMesh.count = 0;
  stowFlagMesh.visible = false;
  stowFlagMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  for (let i = 0; i < MAX_STOW_FLAGS; i++) stowFlagMesh.setColorAt(i, _whiteCol);
  if (stowFlagMesh.instanceColor) stowFlagMesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
  group.add(stowFlagMesh);

  /* ── Scratch objects & pre-allocated pools (zero per-frame allocs) ─── */

  const _sea = { h: 0, dhdx: 0, dhdz: 0 };
  const _net = { fe: 0, fn: 0, te: 0, tn: 0, len: 0 };
  const _pair = {
    midE: 0, midN: 0, aftE: 0, aftN: 0, netLength: 0,
    codE: 0, codN: 0, sternAE: 0, sternAN: 0, sternBE: 0, sternBN: 0, sep: 0
  };
  const _poseA = { e: 0, n: 0, heading: 0, L: 30, length: 450 };
  const _poseB = { e: 0, n: 0, heading: 0, L: 30, length: 450 };
  const _m4 = new THREE.Matrix4();
  const _mDan = new THREE.Matrix4();
  const _mLocal = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
  const _qFlag = new THREE.Quaternion();
  const _e = new THREE.Euler(0, 0, 0, 'YXZ');
  const _pos = new THREE.Vector3();
  const _scl = new THREE.Vector3();
  const _vA = new THREE.Vector3();
  const _vB = new THREE.Vector3();
  const _vC = new THREE.Vector3();
  const _vD = new THREE.Vector3();
  const _vP0 = new THREE.Vector3();
  const _vP1 = new THREE.Vector3();
  const _vMid = new THREE.Vector3();
  const _wireMid = new THREE.Vector3();
  const _wireDir = new THREE.Vector3();
  const _vTmp = new THREE.Vector3();
  const _yUp = new THREE.Vector3(0, 1, 0);
  const _losPt = [0, 0, 0];
  const _glowCol = new THREE.Color();

  const COL_HAWSER = new THREE.Color(0x232930);
  const COL_BRIDLE = new THREE.Color(0x2d343c);
  const COL_WARP = new THREE.Color(0x2b333b);
  const COL_TETHER = new THREE.Color(0x3a4046);
  const COL_FLOAT_ORANGE = new THREE.Color(0xf25a16);
  const COL_FLOAT_MARKER = new THREE.Color(0xff4d0a);
  const COL_FLOAT_WHITE = new THREE.Color(0xece6d2);
  const COL_FLOAT_YELLOW = new THREE.Color(0xeeb824);
  const COL_WASH_SINGLE = new THREE.Color(0xffffff);
  const COL_WASH_PAIR_WARP = new THREE.Color(0xf4f8f6);
  const COL_WASH_PAIR_SLICK = new THREE.Color(0xd2dcd6);
  const COL_BULB_OFF = new THREE.Color(0x453e28);
  const COL_BULB_ON = new THREE.Color(0xffe478);
  const COL_DAN_LIGHT = new THREE.Color(LIGHT_COLOURS.yellow);
  const COL_CORKLINE = new THREE.Color(0x323940);
  const COL_MARKER_POLE = new THREE.Color(0xcab88a);
  const COL_AIS_BOX = new THREE.Color(0x1c2228);
  const COL_AIS_WHIP = new THREE.Color(0x161a20);
  const COL_FLAG_ORANGE_BLACK = new THREE.Color(0xff5a12);
  const COL_FLAG_RED = new THREE.Color(0xdc221c);
  const COL_FLOAT_RED = new THREE.Color(0xd92e24);

  // Cached marker buoy instances rebuilt ONLY when session.agents.markerStamp changes (zero per-frame allocs).
  const markerCache = Array.from({ length: MAX_MARKERS }, () => ({
    hasAis: false,
    floatMat: new THREE.Matrix4(),
    floatCol: new THREE.Color(),
    poleMat: new THREE.Matrix4(),
    aisBoxMat: new THREE.Matrix4(),
    whipMat: new THREE.Matrix4()
  }));
  let markerCount = 0;
  let markerBuildCount = 0;
  let lastMarkerStamp = -1;
  let lastMarkersRef = null;
  let lastOffsetE = 0;
  let lastOffsetN = 0;
  let offsetE = 0;
  let offsetN = 0;
  let stowStakeCount = 0;
  let stowFlagCount = 0;

  // Per-dan line-of-sight cache (keyed by ship id -> recycled record) and reflection proxies.
  const danSightCache = new Map();
  const sightFree = Array.from({ length: MAX_DANS * 2 }, () => ({ sight: 1, next: 0 }));
  const sprites = [];
  const spriteProxies = Array.from({ length: MAX_DANS }, () => {
    const p = {
      visible: true,
      _x: 0, _y: 0, _z: 0,
      material: { opacity: 0, color: COL_DAN_LIGHT },
      getWorldPosition(target) { return target.set(p._x, p._y, p._z); }
    };
    return p;
  });

  // Pre-allocated nearest-first candidate pool (zero per-frame allocs).
  const candidatePool = Array.from({ length: INITIAL_CANDIDATES }, () => ({
    v: null, bv: null, kind: '', dist: 0, gear: false, danOnly: false
  }));
  const candidates = [];

  let wireCount = 0;
  let floatCount = 0;
  let washCount = 0;
  let trawlCount = 0;
  let danCount = 0;
  let danGlowCount = 0;
  let frameMark = 0;

  const reducedMotion = typeof globalThis.matchMedia === 'function'
    && globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function addWire(a, b, radius, color, extend = 1.0) {
    if (wireCount >= MAX_WIRES) return;
    _wireDir.subVectors(b, a);
    const len = _wireDir.length();
    if (len < 0.05) return;
    _wireMid.addVectors(a, b).multiplyScalar(0.5);
    _wireDir.divideScalar(len);
    _q.setFromUnitVectors(_yUp, _wireDir);
    _m4.compose(_wireMid, _q, _scl.set(radius, len * extend, radius));
    wireMesh.setMatrixAt(wireCount, _m4);
    wireMesh.setColorAt(wireCount, color);
    wireCount++;
  }

  function addFloat(x, y, z, rx, ry, rz, pitch, roll, color) {
    if (floatCount >= MAX_FLOATS) return;
    _e.set(pitch, 0, roll, 'YXZ');
    _q.setFromEuler(_e);
    _m4.compose(_pos.set(x, y, z), _q, _scl.set(rx, ry, rz));
    floatMesh.setMatrixAt(floatCount, _m4);
    floatMesh.setColorAt(floatCount, color);
    floatCount++;
  }

  function addWash(x, y, z, yaw, width, length, color) {
    if (washCount >= MAX_WASHES) return;
    _e.set(0, yaw, 0, 'YXZ');
    _q.setFromEuler(_e);
    _m4.compose(_pos.set(x, y, z), _q, _scl.set(width, 1, length));
    washMesh.setMatrixAt(washCount, _m4);
    washMesh.setColorAt(washCount, color);
    washCount++;
  }

  function addStowStake(x, y, z, yaw, pitch, roll) {
    if (stowStakeCount >= MAX_STOW_STAKES) return;
    _e.set(pitch, yaw, roll, 'YXZ');
    _q.setFromEuler(_e);
    _m4.compose(_pos.set(x, y, z), _q, _scl.set(1, 1, 1));
    stowStakeMesh.setMatrixAt(stowStakeCount, _m4);
    stowStakeCount++;
  }

  /** Minimum 2D distance from point (px, pz) to segment [(ax, az), (bx, bz)]. */
  function distToSegment(px, pz, ax, az, bx, bz) {
    const abx = bx - ax, abz = bz - az;
    const len2 = abx * abx + abz * abz;
    if (len2 < 1e-6) return Math.hypot(px - ax, pz - az);
    const t = clamp(((px - ax) * abx + (pz - az) * abz) / len2, 0, 1);
    return Math.hypot(px - (ax + abx * t), pz - (az + abz * t));
  }

  /** Draws one Zhoushan stow-net string: stake pairs + float clusters at each net and sagging corklines between them. */
  function updateStowNet(v, camDist, elapsed, chop, isLite, camX, camZ, hasCam) {
    const s = v.ship;
    const g = s.gear;
    const len = g?.length ?? 0;
    if (len < 12) return;
    const at = v.at ?? s;
    const br = (g.bearing ?? 0) * RAD;
    const ue = Math.sin(br), un = Math.cos(br);
    // Scene frame: x = -e, z = n
    const dirX = -ue, dirZ = un;
    const perpX = un, perpZ = ue;
    const yaw = Math.atan2(dirX, dirZ);

    const netCount = Math.max(2, (g.nets ?? 8) | 0);
    const L = s.spec?.L ?? 34;
    const startOff = Math.min(len * 0.25, Math.max(18, L * 0.55));
    const motion = reducedMotion ? 0 : 1;
    const spanSegs = camDist < 900 ? (isLite ? 3 : 4) : (camDist < 2000 ? 2 : 1);

    // Stern anchor/lead point on the stow-net boat for the first net's tether.
    v.holder.updateMatrixWorld(false);
    const fb = (s.spec?.D ?? 4.8) - (s.spec?.T ?? 2.9);
    _vA.set(0, Math.max(1.2, fb + 0.35), -L * 0.45);
    v.holder.localToWorld(_vA);

    let prevX = 0, prevY = 0, prevZ = 0;
    for (let k = 0; k < netCount; k++) {
      const frac = netCount > 1 ? k / (netCount - 1) : 1;
      const dist = startOff + (len - startOff) * frac;
      const nx = -(at.e + offsetE) + dirX * dist;
      const nz = at.n + offsetN + dirZ * dist;
      sampleSea(nx, nz, elapsed, chop, isLite, camX, camZ, hasCam, _sea);
      const ny = _sea.h;

      const phase = ((nx * 0.11 + nz * 0.09) % TAU + TAU) % TAU;
      const swayX = Math.sin(elapsed * 1.2 + phase) * 0.04 * (0.4 + chop) * motion + clamp(_sea.dhdz * 0.45, -0.25, 0.25);
      const swayZ = Math.cos(elapsed * 1.05 + phase) * 0.04 * (0.4 + chop) * motion - clamp(_sea.dhdx * 0.45, -0.25, 0.25);
      addStowStake(nx, ny, nz, yaw, swayX, swayZ);

      if (k === 0) {
        _vB.set(nx, ny + 0.14, nz);
        addWire(_vA, _vB, 0.06, COL_CORKLINE, 1.01);
      } else {
        // Sagging corkline with small bobbing corkline floats between consecutive nets.
        const bowMax = Math.min(2.6, (len / netCount) * 0.032);
        _vP0.set(prevX, prevY + 0.14, prevZ);
        for (let si = 1; si <= spanSegs; si++) {
          const u = si / spanSegs;
          const bow = Math.sin(u * Math.PI) * bowMax;
          const sx = prevX + (nx - prevX) * u + perpX * bow;
          const sz = prevZ + (nz - prevZ) * u + perpZ * bow;
          sampleSea(sx, sz, elapsed, chop, isLite, camX, camZ, hasCam, _sea);
          const sag = 0.10 * 4 * u * (1 - u);
          const sy = _sea.h + 0.15 - sag;
          _vP1.set(sx, sy, sz);
          addWire(_vP0, _vP1, 0.082, COL_CORKLINE, 1.02);
          if (si < spanSegs) {
            const fCol = (k + si) % 3 === 0 ? COL_FLOAT_WHITE : (k + si) % 3 === 1 ? COL_FLOAT_ORANGE : COL_FLOAT_YELLOW;
            addFloat(sx, _sea.h + 0.13, sz, 0.36, 0.28, 0.36,
              clamp(_sea.dhdz * 0.55, -0.3, 0.3), clamp(-_sea.dhdx * 0.55, -0.3, 0.3), fCol);
          }
          _vP0.copy(_vP1);
        }
      }
      prevX = nx; prevY = ny; prevZ = nz;
    }
  }

  /** Rebuilds marker buoy matrices & flag instances ONLY when session.agents.markerStamp changes. */
  function syncMarkers(markers, stamp, windFrom, camX, camZ, hasCam) {
    if (markers === lastMarkersRef && stamp === lastMarkerStamp && offsetE === lastOffsetE && offsetN === lastOffsetN) return;
    lastMarkersRef = markers;
    lastMarkerStamp = stamp;
    lastOffsetE = offsetE;
    lastOffsetN = offsetN;
    markerCount = 0;

    if (markers && markers.length > 0) {
      markerBuildCount++;
      const downX = Math.sin(windFrom * RAD);
      const downZ = -Math.cos(windFrom * RAD);
      const baseFlagYaw = Math.atan2(-downZ, downX);
      const maxM = Math.min(MAX_MARKERS, MAX_STOW_FLAGS);

      for (let i = 0, n = markers.length; i < n && markerCount < maxM; i++) {
        const m = markers[i];
        const mx = -(m.e + offsetE);
        const mz = m.n + offsetN;
        const d = hasCam ? Math.hypot(mx - camX, mz - camZ) : (m.range ?? 0);
        if (d > STOW_RANGE_M) continue;

        const h = Math.imul((m.id | 0), 2654435761) >>> 0;
        const isOrangeBlack = (h & 1) === 0;
        const rec = markerCache[markerCount];
        rec.hasAis = !!m.ais;

        // Small float sitting at the waterline
        _q.identity();
        rec.floatMat.compose(_pos.set(mx, 0.08, mz), _q, _scl.set(0.50, 0.40, 0.50));
        rec.floatCol.copy(isOrangeBlack ? COL_FLOAT_ORANGE : COL_FLOAT_RED);

        // Vertical flag pole extending below troughs to 3.60 m above water
        rec.poleMat.compose(_pos.set(mx, 1.40, mz), _q, _scl.set(0.065, 4.40, 0.065));

        // Orange/black or solid red flag at top of pole, streaming downwind
        const yawJitter = (((h >>> 4) & 7) - 3.5) * 0.04;
        _e.set(0, baseFlagYaw + yawJitter, 0, 'YXZ');
        _qFlag.setFromEuler(_e);
        _m4.compose(_pos.set(mx, 3.12, mz), _qFlag, _scl.set(1, 1, 1));
        stowFlagMesh.setMatrixAt(markerCount, _m4);
        stowFlagMesh.setColorAt(markerCount, isOrangeBlack ? COL_FLAG_ORANGE_BLACK : COL_FLAG_RED);

        // Class B AIS markers carry a small beacon box and tiny whip antenna
        if (rec.hasAis) {
          _q.identity();
          rec.aisBoxMat.compose(_pos.set(mx + 0.30, 0.30, mz), _q, _scl.set(0.18, 0.22, 0.18));
          rec.whipMat.compose(_pos.set(mx + 0.30, 1.10, mz), _q, _scl.set(0.026, 1.48, 0.026));
        }

        markerCount++;
      }
    }

    stowFlagCount = markerCount;
    stowFlagMesh.count = stowFlagCount;
    stowFlagMesh.visible = stowFlagCount > 0;
    if (stowFlagCount > 0) {
      stowFlagMesh.instanceMatrix.needsUpdate = true;
      if (stowFlagMesh.instanceColor) stowFlagMesh.instanceColor.needsUpdate = true;
    }
  }

  function updateTow(tugVisual, bargeVisual, isLite) {
    const tug = tugVisual.ship;
    const barge = bargeVisual.ship;
    tugVisual.holder.updateMatrixWorld(false);
    bargeVisual.holder.updateMatrixWorld(false);

    // Tug towing fairlead aft and barge V-bridle sloping down from the bow fairleads to the bridle apex.
    const tugFb = tug.spec.D - tug.spec.T;
    const bargeFb = barge.spec.D - barge.spec.T;
    _vA.set(0, Math.max(1.3, tugFb + 0.5), -tug.spec.L * 0.44);
    tugVisual.holder.localToWorld(_vA);

    const bowZ = barge.spec.L * 0.47;
    const bridleLen = clamp(barge.spec.B * 0.30, 3.6, 5.2);
    const bowY = Math.max(0.95, bargeFb + 0.12);
    _vB.set(0, Math.max(0.45, bowY - 0.55), bowZ + bridleLen);
    bargeVisual.holder.localToWorld(_vB);

    // Port and starboard V-bridle legs from the barge bow fairleads down to the bridle apex.
    const halfBow = barge.spec.B * 0.26;
    _vC.set(halfBow, bowY, bowZ);
    bargeVisual.holder.localToWorld(_vC);
    addWire(_vC, _vB, 0.085, COL_BRIDLE, 1.02);

    _vD.set(-halfBow, bowY, bowZ);
    bargeVisual.holder.localToWorld(_vD);
    addWire(_vD, _vB, 0.085, COL_BRIDLE, 1.02);

    // Main hawser catenary sagging below the waterline mid-span.
    const span = Math.hypot(_vB.x - _vA.x, _vB.z - _vA.z);
    if (span < 1) return;
    const sag = clamp(span * 0.032, 2.4, 4.4);
    const segs = isLite ? 14 : 22;
    _vP0.copy(_vA);
    for (let i = 1; i <= segs; i++) {
      const u = i / segs;
      _vP1.set(
        _vA.x + (_vB.x - _vA.x) * u,
        _vA.y + (_vB.y - _vA.y) * u - sag * 4 * u * (1 - u),
        _vA.z + (_vB.z - _vA.z) * u
      );
      if (_vP0.y > -1.4 || _vP1.y > -1.4) {
        addWire(_vP0, _vP1, 0.105, COL_HAWSER, 1.03);
      }
      _vP0.copy(_vP1);
    }
  }

  function updateSingleTrawl(v, elapsed, chop, isLite, camX, camZ, hasCam) {
    if (trawlCount >= MAX_TRAWLS) return;
    trawlCount++;
    const s = v.ship;
    const { L, B, D, T } = s.spec;
    const fb = D - T;
    v.holder.updateMatrixWorld(false);

    const gantryZ = -L * 0.46;
    const gantryY = Math.max(2.9, fb + 1.85);
    const entryDist = 17;    // metres astern of the gantry where the warps enter y = 0
    const subDist = 26;      // continue below wave troughs so warps never float above sea

    const at = v.at ?? s;
    const aftRad = (at.heading + 180) * RAD;
    const aftX = -Math.sin(aftRad), aftZ = Math.cos(aftRad);

    for (let side = -1; side <= 1; side += 2) {
      _vA.set(side * B * 0.34, gantryY, gantryZ);
      v.holder.localToWorld(_vA);

      // Local +X (port) in scene for heading h: (cos h, sin h) => side * (-cos(aftRad), -sin(aftRad)).
      const latX = -Math.cos(aftRad) * side, latZ = -Math.sin(aftRad) * side;
      const entryX = -(at.e + offsetE) + aftX * (L * 0.46 + entryDist) + latX * B * 0.54;
      const entryZ = at.n + offsetN + aftZ * (L * 0.46 + entryDist) + latZ * B * 0.54;
      sampleSea(entryX, entryZ, elapsed, chop, isLite, camX, camZ, hasCam, _sea);

      const endX = -(at.e + offsetE) + aftX * (L * 0.46 + subDist) + latX * B * 0.64;
      const endZ = at.n + offsetN + aftZ * (L * 0.46 + subDist) + latZ * B * 0.64;
      const endY = _sea.h - 2.2;

      // Two-segment warp with slight natural catenary droop under drag.
      _vMid.set(
        (_vA.x + entryX) * 0.5,
        (_vA.y + _sea.h) * 0.5 - 0.32,
        (_vA.z + entryZ) * 0.5
      );
      _vB.set(endX, endY, endZ);
      addWire(_vA, _vMid, 0.075, COL_WARP, 1.02);
      addWire(_vMid, _vB, 0.075, COL_WARP, 1.02);
    }

    // Subtle foaming surface disturbance where the warps slice the sea and trail astern.
    const startD = L * 0.46 + entryDist - 4;
    const wx = -(at.e + offsetE) + aftX * startD;
    const wz = at.n + offsetN + aftZ * startD;
    sampleSea(wx, wz, elapsed, chop, isLite, camX, camZ, hasCam, _sea);
    addWash(
      wx, _sea.h + 0.14 + 0.08 * Math.min(1.4, chop), wz,
      Math.atan2(aftX, aftZ), Math.max(5.5, B * 1.45), isLite ? 34 : 52, COL_WASH_SINGLE
    );
  }

  function updatePairTrawl(vA, vB, elapsed, chop, isLite, camX, camZ, hasCam) {
    if (trawlCount >= MAX_TRAWLS) return;
    trawlCount++;

    const sA = vA.ship, sB = vB.ship;
    const atA = vA.at ?? sA, atB = vB.at ?? sB;
    _poseA.e = atA.e + offsetE; _poseA.n = atA.n + offsetN; _poseA.heading = atA.heading; _poseA.L = sA.spec.L; _poseA.length = sA.gear?.length ?? 450;
    _poseB.e = atB.e + offsetE; _poseB.n = atB.n + offsetN; _poseB.heading = atB.heading; _poseB.L = sB.spec.L; _poseB.length = sB.gear?.length ?? 450;
    pairTrawlGeometry(_poseA, _poseB, _pair);

    const codX = -_pair.codE;
    const codZ = _pair.codN;
    const washYOff = 0.14 + 0.08 * Math.min(1.4, chop);

    // One heavy warp from each vessel's stern gantry converging directly toward the shared cod-end.
    for (let k = 0; k < 2; k++) {
      const pv = k === 0 ? vA : vB;
      const ps = pv.ship;
      const { L, B, D, T } = ps.spec;
      pv.holder.updateMatrixWorld(false);
      _vA.set(0, Math.max(2.9, (D - T) + 1.85), -L * 0.46);
      pv.holder.localToWorld(_vA);

      const dx = codX - _vA.x;
      const dz = codZ - _vA.z;
      const dCod = Math.hypot(dx, dz);
      if (dCod < 10) continue;
      const ux = dx / dCod, uz = dz / dCod;

      const entryDist = Math.min(dCod * 0.22, 28);
      const subDist = Math.min(dCod * 0.36, 44);
      const entryX = _vA.x + ux * entryDist;
      const entryZ = _vA.z + uz * entryDist;
      sampleSea(entryX, entryZ, elapsed, chop, isLite, camX, camZ, hasCam, _sea);

      _vMid.set(
        (_vA.x + entryX) * 0.5,
        (_vA.y + _sea.h) * 0.5 - 0.38,
        (_vA.z + entryZ) * 0.5
      );
      _vB.set(_vA.x + ux * subDist, _sea.h - 2.2, _vA.z + uz * subDist);
      addWire(_vA, _vMid, 0.095, COL_WARP, 1.02);
      addWire(_vMid, _vB, 0.095, COL_WARP, 1.02);

      // Converging surface warp-slice wake leading from the entry point toward the shared net.
      const wStart = Math.max(2, entryDist - 5);
      const wx = _vA.x + ux * wStart;
      const wz = _vA.z + uz * wStart;
      const wLen = Math.max(36, (dCod - wStart) * (isLite ? 0.78 : 0.90));
      addWash(wx, _sea.h + washYOff, wz, Math.atan2(ux, uz), Math.max(8.0, B * 1.2), wLen, COL_WASH_PAIR_WARP);

      // Sparse surface marker floats along the inner converging wing into the cod-end.
      if (!isLite) {
        const wingCount = 4;
        for (let fi = 0; fi < wingCount; fi++) {
          const frac = 0.62 + (fi / wingCount) * 0.30;
          const fx = _vA.x + dx * frac;
          const fz = _vA.z + dz * frac;
          sampleSea(fx, fz, elapsed, chop, isLite, camX, camZ, hasCam, _sea);
          addFloat(fx, _sea.h + 0.16, fz, 0.40, 0.32, 0.40,
            clamp(_sea.dhdz * 0.5, -0.3, 0.3), clamp(-_sea.dhdx * 0.5, -0.3, 0.3),
            fi % 2 === 0 ? COL_FLOAT_WHITE : COL_FLOAT_YELLOW);
        }
      }
    }

    // Faint central surface wash slick between the two converging warps over the net body.
    const aftX = -_pair.aftE;
    const aftZ = _pair.aftN;
    const slickStart = _pair.netLength * 0.24;
    const sx = -_pair.midE + aftX * slickStart;
    const sz = _pair.midN + aftZ * slickStart;
    sampleSea(sx, sz, elapsed, chop, isLite, camX, camZ, hasCam, _sea);
    const slickW = clamp(_pair.sep * 0.46, 16, 86);
    const slickL = Math.max(50, _pair.netLength * 0.78);
    addWash(sx, _sea.h + washYOff * 0.85, sz, Math.atan2(aftX, aftZ), slickW, slickL, COL_WASH_PAIR_SLICK);

    // Shared cod-end marker buoy cluster bobbing ~gear.length astern of the midpoint.
    sampleSea(codX, codZ, elapsed, chop, isLite, camX, camZ, hasCam, _sea);
    const cp = clamp(_sea.dhdz * 0.55, -0.35, 0.35);
    const cr = clamp(-_sea.dhdx * 0.55, -0.35, 0.35);
    addFloat(codX, _sea.h + 0.34, codZ, 0.88, 0.72, 0.88, cp, cr, COL_FLOAT_MARKER);
    // Flanking headline floats just ahead of the cod-end.
    const perpX = aftZ, perpZ = -aftX;
    for (let side = -1; side <= 1; side += 2) {
      const hx = codX - aftX * 14 + perpX * side * 9;
      const hz = codZ - aftZ * 14 + perpZ * side * 9;
      sampleSea(hx, hz, elapsed, chop, isLite, camX, camZ, hasCam, _sea);
      addFloat(hx, _sea.h + 0.22, hz, 0.55, 0.44, 0.55,
        clamp(_sea.dhdz * 0.55, -0.35, 0.35), clamp(-_sea.dhdx * 0.55, -0.35, 0.35), COL_FLOAT_ORANGE);
    }
  }

  /** Computes drift-net endpoints into scratch `out` (zero allocations). */
  function fillNetEndpoints(s, at, out) {
    const g = s.gear;
    if (!g || g.kind !== 'nets') return false;
    const len = g.length ?? 0;
    if (len < 12) return false;
    const br = (g.bearing ?? 0) * RAD;
    out.fe = at.e + offsetE;
    out.fn = at.n + offsetN;
    out.te = out.fe + Math.sin(br) * len;
    out.tn = out.fn + Math.cos(br) * len;
    out.len = len;
    return true;
  }

  /** Computes the dan buoy's sea-riding transform into `_mDan` and lantern world position into `_vA`. */
  function poseDanBuoy(te, tn, elapsed, chop, isLite, camX, camZ, hasCam) {
    const dx = -te, dz = tn;
    sampleSea(dx, dz, elapsed, chop, isLite, camX, camZ, hasCam, _sea);
    const phase = ((te * 0.13 + tn * 0.07) % TAU + TAU) % TAU;
    const motion = reducedMotion ? 0 : 1;
    const swayX = Math.sin(elapsed * 1.35 + phase) * 0.07 * (0.4 + chop) * motion + clamp(_sea.dhdz * 0.45, -0.25, 0.25);
    const swayZ = Math.cos(elapsed * 1.15 + phase * 1.4) * 0.07 * (0.4 + chop) * motion - clamp(_sea.dhdx * 0.45, -0.25, 0.25);
    _e.set(swayX, 0, swayZ, 'YXZ');
    _q.setFromEuler(_e);
    _mDan.compose(_pos.set(dx, _sea.h, dz), _q, _scl.set(1, 1, 1));
    _vA.set(0, 3.92, 0).applyMatrix4(_mDan);
    return phase;
  }

  /** Emits the dan buoy's yellow all-round night lantern glow (and reflection proxy) at `_vA`. */
  function emitDanLantern(s, elapsed, cam, hasCam, opts, lit) {
    if (lit <= 0.01 || !hasCam || danGlowCount >= MAX_DANS) return;
    let sc = danSightCache.get(s.id);
    if (!sc) {
      sc = sightFree.length > 0 ? sightFree.pop() : { sight: 1, next: 0 };
      sc.sight = 1;
      sc.next = 0;
      danSightCache.set(s.id, sc);
    }
    if (elapsed >= sc.next && opts?.lineOfSight) {
      sc.next = elapsed + 0.25;
      _losPt[0] = _vA.x; _losPt[1] = _vA.y; _losPt[2] = _vA.z;
      sc.sight = opts.lineOfSight(_losPt) ? 1 : 0;
    }
    const dist = cam.position.distanceTo(_vA);
    const fogFar = opts?.fogFar ?? 14000;
    const rangeFade = 1 - smooth(DAN_RANGE_M * 0.82, DAN_FADE_END_M, dist);
    const fogFade = Number.isFinite(fogFar) ? 1 - smooth(fogFar * 0.6, fogFar * 1.25, dist) : 1;
    const o = lit * rangeFade * fogFade * sc.sight;
    if (o > 0.01) {
      const gi = danGlowCount++;
      const gs = Math.max(0.95, opts?.glowScale ? opts.glowScale(dist) * 0.72 : dist * 0.0068);
      _m4.compose(_vA, cam.quaternion, _scl.set(gs, gs, 1));
      danGlowMesh.setMatrixAt(gi, _m4);
      _glowCol.copy(COL_DAN_LIGHT).multiplyScalar(o);
      danGlowMesh.setColorAt(gi, _glowCol);

      const proxy = spriteProxies[gi];
      proxy._x = _vA.x; proxy._y = _vA.y; proxy._z = _vA.z;
      proxy.material.opacity = o;
      sprites.push(proxy);
    }
  }

  function updateNets(v, net, camDist, elapsed, chop, isLite, cam, hasCam, opts, lit, gearInRange) {
    const s = v.ship;
    const fe = net.fe, fn = net.fn;
    const te = net.te, tn = net.tn;
    const len = net.len;
    const camX = hasCam ? cam.position.x : 0;
    const camZ = hasCam ? cam.position.z : 0;

    if (gearInRange) {
      const de = te - fe, dn = tn - fn;
      const ue = de / len, un = dn / len;
      // Perpendicular unit vector for a gentle current bow along the corkline.
      const pe = -un, pn = ue;
      const bowMax = Math.min(4.2, len * 0.015);

      const startOff = Math.max(6.5, s.spec.L * 0.42);
      const endOff = len - 5.5;
      // Adaptive corkline spacing: 10 m close up, widening smoothly past 700 m to fit dense fleets.
      const step = isLite
        ? (camDist < 650 ? 12 : camDist < 1500 ? 22 : 34)
        : (camDist < 700 ? 10 : camDist < 1600 ? 18 : 28);

      // Short leader rope from the netter's stern/quarter down to the first float.
      v.holder.updateMatrixWorld(false);
      _vA.set(0, Math.max(1.2, (s.spec.D - s.spec.T) + 0.4), -s.spec.L * 0.42);
      v.holder.localToWorld(_vA);

      let firstFloat = true;
      let idx = 0;
      for (let dist = startOff; dist <= endOff; dist += step, idx++) {
        const u = dist / len;
        const bow = Math.sin(u * Math.PI) * bowMax;
        const e = fe + ue * dist + pe * bow;
        const n = fn + un * dist + pn * bow;
        const x = -e, z = n;
        sampleSea(x, z, elapsed, chop, isLite, camX, camZ, hasCam, _sea);

        const isMarker = idx > 0 && idx % 4 === 0;
        const r = isMarker ? 0.62 : 0.42;
        const ry = r * 0.80;
        const y = _sea.h + ry * 0.42;
        const col = isMarker ? COL_FLOAT_MARKER
          : (idx % 3 === 0 ? COL_FLOAT_WHITE : idx % 3 === 1 ? COL_FLOAT_ORANGE : COL_FLOAT_YELLOW);
        addFloat(x, y, z, r, ry, r, clamp(_sea.dhdz * 0.6, -0.35, 0.35), clamp(-_sea.dhdx * 0.6, -0.35, 0.35), col);

        if (firstFloat) {
          _vB.set(x, y, z);
          addWire(_vA, _vB, 0.045, COL_TETHER, 1.0);
          firstFloat = false;
        }
      }
    }

    // Pose the dan buoy at the outer end of the drift-net.
    const phase = poseDanBuoy(te, tn, elapsed, chop, isLite, camX, camZ, hasCam);

    // Physical dan buoy (body, flag, bulb) only within physical gear range.
    if (gearInRange && danCount < MAX_DANS) {
      const di = danCount++;
      danBodyMesh.setMatrixAt(di, _mDan);

      // Flag streams downwind (local +X of flag points along flag fly) at local y = 3.00.
      const windFrom = opts?.windFrom ?? 30;
      const downX = Math.sin(windFrom * RAD);
      const downZ = -Math.cos(windFrom * RAD);
      const motion = reducedMotion ? 0 : 1;
      const flutter = Math.sin(elapsed * 4.2 + phase) * 0.11 * motion;
      _e.set(0, Math.atan2(-downZ, downX) + flutter, 0, 'YXZ');
      _qFlag.setFromEuler(_e);
      _mLocal.compose(_vTmp.set(0, 3.00, 0), _qFlag, _scl.set(1, 1, 1));
      _m4.multiplyMatrices(_mDan, _mLocal);
      danFlagMesh.setMatrixAt(di, _m4);

      // Lantern bulb at local y = 3.92.
      _m4.compose(_vA, _q, _scl.set(1, 1, 1));
      danBulbMesh.setMatrixAt(di, _m4);
      danBulbMesh.setColorAt(di, lit > 0.25 ? COL_BULB_ON : COL_BULB_OFF);
    }

    // Night all-round yellow marker light continues updating through DAN_FADE_END_M even when floats/wires are culled.
    emitDanLantern(s, elapsed, cam, hasCam, opts, lit);
  }

  function clear() {
    wireCount = 0;
    floatCount = 0;
    washCount = 0;
    trawlCount = 0;
    danCount = 0;
    danGlowCount = 0;
    stowStakeCount = 0;
    stowFlagCount = 0;
    markerCount = 0;
    lastMarkerStamp = -1;
    lastMarkersRef = null;
    lastOffsetE = 0;
    lastOffsetN = 0;
    offsetE = 0;
    offsetN = 0;
    sprites.length = 0;
    candidates.length = 0;
    for (let i = 0; i < candidatePool.length; i++) {
      candidatePool[i].v = null;
      candidatePool[i].bv = null;
    }
    for (const sc of danSightCache.values()) {
      sc.sight = 1;
      sc.next = 0;
      sightFree.push(sc);
    }
    danSightCache.clear();
    wireMesh.count = 0; wireMesh.visible = false;
    floatMesh.count = 0; floatMesh.visible = false;
    washMesh.count = 0; washMesh.visible = false;
    danBodyMesh.count = 0; danBodyMesh.visible = false;
    danFlagMesh.count = 0; danFlagMesh.visible = false;
    danBulbMesh.count = 0; danBulbMesh.visible = false;
    danGlowMesh.count = 0; danGlowMesh.visible = false;
    stowStakeMesh.count = 0; stowStakeMesh.visible = false;
    stowFlagMesh.count = 0; stowFlagMesh.visible = false;
  }

  return {
    group,
    sprites,
    get wireCount() { return wireCount; },
    get floatCount() { return floatCount; },
    get danCount() { return danCount; },
    get danGlowCount() { return danGlowCount; },
    get stowStakeCount() { return stowStakeCount; },
    get stowFlagCount() { return stowFlagCount; },
    get markerCount() { return markerCount; },
    get markerBuildCount() { return markerBuildCount; },
    get candidatePoolLength() { return candidatePool.length; },
    get activeCandidateCount() { return candidates.length; },
    get danSightCount() { return danSightCache.size; },
    hasRetainedVisuals() {
      for (let i = 0; i < candidatePool.length; i++) {
        if (candidatePool[i].v !== null || candidatePool[i].bv !== null) return true;
      }
      return candidates.length > 0;
    },
    /**
     * Updates all active gear for the current traffic visuals.
     * @param {Map<number, object>} visuals traffic visuals keyed by ship id
     * @param {number} t continuous simulation time (s)
     * @param {object} [opts]
     */
    update(visuals, t, opts) {
      frameMark++;
      wireCount = 0;
      floatCount = 0;
      washCount = 0;
      trawlCount = 0;
      danCount = 0;
      danGlowCount = 0;
      stowStakeCount = 0;
      sprites.length = 0;

      const elapsed = opts?.elapsed ?? t;
      const chop = opts?.chop ?? 0.35;
      const isLite = !!(opts?.lite ?? lite);
      const cam = opts?.camera ?? null;
      const hasCam = !!cam;
      const camX = hasCam ? cam.position.x : 0;
      const camZ = hasCam ? cam.position.z : 0;
      const dayMix = opts?.dayMix ?? 0;
      const restricted = !!opts?.restricted;
      const lit = restricted ? 1 : 1 - smooth(0.3, 0.9, dayMix);
      offsetE = opts?.offsetE ?? 0;
      offsetN = opts?.offsetN ?? 0;

      // Prune line-of-sight records of retired or removed vessels and recycle them.
      if (danSightCache.size > 0) {
        for (const [id, sc] of danSightCache) {
          const v = visuals.get(id);
          if (!v || v.ship.alive === false) {
            danSightCache.delete(id);
            sc.sight = 1;
            sc.next = 0;
            sightFree.push(sc);
          }
        }
      }

      // Gather gear-bearing vessels within range and sort nearest-first so close gear never drops.
      let candCount = 0;
      for (const v of visuals.values()) {
        const s = v.ship;
        if (s.alive === false) continue;

        const bargeId = s.towed && s.towed.alive !== false ? s.towed.id : null;
        const towBargeId = bargeId ?? s.tow?.barge ?? null;
        if (towBargeId != null) {
          const bv = visuals.get(towBargeId);
          if (bv && bv.ship.alive !== false) {
            const at = v.at ?? s;
            const d = hasCam ? Math.hypot(-(at.e + offsetE) - camX, (at.n + offsetN) - camZ) : 0;
            if (!hasCam || d <= GEAR_RANGE_M * 1.4) {
              const slot = candidatePool[candCount] ?? (candidatePool[candCount] = { v: null, bv: null, kind: '', dist: 0, gear: false, danOnly: false });
              slot.v = v; slot.bv = bv; slot.kind = 'tow'; slot.dist = d - 1e6; slot.gear = true; slot.danOnly = false;
              candCount++;
            }
          }
          continue;
        }

        if (!s.gear) continue;
        const at = v.at ?? s;
        const ae = at.e + offsetE, an = at.n + offsetN;
        let d = hasCam ? Math.hypot(-ae - camX, an - camZ) : 0;
        let gearEligible = !hasCam || d <= GEAR_RANGE_M;
        let danOnly = false;
        if (s.gear.kind === 'nets' && hasCam) {
          // Net stretches up to 1.6 km from the vessel: include physical gear if any point is within GEAR_RANGE_M,
          // and keep the outer dan-buoy lantern eligible through DAN_FADE_END_M even when floats/wires are culled.
          const br = (s.gear.bearing ?? 0) * RAD;
          const nl = s.gear.length ?? 0;
          const te = ae + Math.sin(br) * nl;
          const tn = an + Math.cos(br) * nl;
          const dEnd = Math.hypot(-te - camX, tn - camZ);
          const dMid = Math.hypot(-(ae + te) * 0.5 - camX, (an + tn) * 0.5 - camZ);
          let dGear = d;
          if (dEnd < dGear) dGear = dEnd;
          if (dMid < dGear) dGear = dMid;
          gearEligible = dGear <= GEAR_RANGE_M;
          danOnly = !gearEligible && danLanternEligible(dEnd, lit);
          d = gearEligible ? dGear : dEnd;
        } else if (s.gear.kind === 'stow' && hasCam) {
          const br = (s.gear.bearing ?? 0) * RAD;
          const nl = s.gear.length ?? 0;
          const te = ae + Math.sin(br) * nl;
          const tn = an + Math.cos(br) * nl;
          d = distToSegment(camX, camZ, -ae, an, -te, tn);
          gearEligible = d <= STOW_RANGE_M;
        }
        if (!gearEligible && !danOnly) continue;

        const slot = candidatePool[candCount] ?? (candidatePool[candCount] = { v: null, bv: null, kind: '', dist: 0, gear: false, danOnly: false });
        slot.v = v; slot.bv = null; slot.kind = s.gear.kind; slot.dist = d; slot.gear = gearEligible; slot.danOnly = danOnly;
        candCount++;
      }

      candidates.length = candCount;
      for (let i = 0; i < candCount; i++) candidates[i] = candidatePool[i];
      if (candCount > 1) candidates.sort(cmpCandidateDist);

      for (let i = 0; i < candCount; i++) {
        const c = candidates[i];
        if (c.kind === 'tow') {
          updateTow(c.v, c.bv, isLite);
          continue;
        }
        const v = c.v;
        const s = v.ship;
        if (c.kind === 'trawl') {
          if (v._pairMark === frameMark) continue;
          if (s.pair != null) {
            const pv = visuals.get(s.pair);
            if (pv && pv.ship.alive !== false) {
              v._pairMark = frameMark;
              pv._pairMark = frameMark;
              updatePairTrawl(v, pv, elapsed, chop, isLite, camX, camZ, hasCam);
              continue;
            }
          }
          updateSingleTrawl(v, elapsed, chop, isLite, camX, camZ, hasCam);
        } else if (c.kind === 'nets') {
          if (fillNetEndpoints(s, v.at ?? s, _net)) {
            updateNets(v, _net, c.dist, elapsed, chop, isLite, cam, hasCam, opts, lit, c.gear);
          }
        } else if (c.kind === 'stow') {
          updateStowNet(v, c.dist, elapsed, chop, isLite, camX, camZ, hasCam);
        }
      }

      // Stow-net marker buoys: rebuild cached instances & flags ONLY when markerStamp changes.
      syncMarkers(opts?.markers ?? null, opts?.markerStamp ?? 0, opts?.windFrom ?? 30, camX, camZ, hasCam);
      // A marker is drawn whole (float, pole and flag) or not at all: the pools may be full of nets.
      let markersShown = 0;
      for (let i = 0; i < markerCount; i++) {
        const rec = markerCache[i];
        if (floatCount >= MAX_FLOATS || wireCount >= MAX_WIRES) break;
        markersShown++;
        floatMesh.setMatrixAt(floatCount, rec.floatMat);
        floatMesh.setColorAt(floatCount, rec.floatCol);
        floatCount++;
        wireMesh.setMatrixAt(wireCount, rec.poleMat);
        wireMesh.setColorAt(wireCount, COL_MARKER_POLE);
        wireCount++;
        if (rec.hasAis) {
          if (floatCount < MAX_FLOATS) {
            floatMesh.setMatrixAt(floatCount, rec.aisBoxMat);
            floatMesh.setColorAt(floatCount, COL_AIS_BOX);
            floatCount++;
          }
          if (wireCount < MAX_WIRES) {
            wireMesh.setMatrixAt(wireCount, rec.whipMat);
            wireMesh.setColorAt(wireCount, COL_AIS_WHIP);
            wireCount++;
          }
        }
      }
      // Flags only on the poles drawn (the flags' instances follow the markers' order).
      stowFlagMesh.count = markersShown;
      stowFlagMesh.visible = markersShown > 0;

      // Release all transient candidate references so unused pool slots never retain old session visuals.
      for (let i = 0; i < candCount; i++) {
        const c = candidates[i];
        c.v = null;
        c.bv = null;
      }
      candidates.length = 0;

      wireMesh.count = wireCount;
      wireMesh.visible = wireCount > 0;
      if (wireCount > 0) {
        wireMesh.instanceMatrix.needsUpdate = true;
        if (wireMesh.instanceColor) wireMesh.instanceColor.needsUpdate = true;
      }

      floatMesh.count = floatCount;
      floatMesh.visible = floatCount > 0;
      if (floatCount > 0) {
        floatMesh.instanceMatrix.needsUpdate = true;
        if (floatMesh.instanceColor) floatMesh.instanceColor.needsUpdate = true;
      }

      distMat.opacity = (0.14 + 0.34 * dayMix) * (0.75 + 0.25 * Math.min(1.4, chop));
      washMesh.count = washCount;
      washMesh.visible = washCount > 0;
      if (washCount > 0) {
        washMesh.instanceMatrix.needsUpdate = true;
        if (washMesh.instanceColor) washMesh.instanceColor.needsUpdate = true;
      }

      danBodyMesh.count = danCount;
      danBodyMesh.visible = danCount > 0;
      danFlagMesh.count = danCount;
      danFlagMesh.visible = danCount > 0;
      danBulbMesh.count = danCount;
      danBulbMesh.visible = danCount > 0;
      if (danCount > 0) {
        danBodyMesh.instanceMatrix.needsUpdate = true;
        danFlagMesh.instanceMatrix.needsUpdate = true;
        danBulbMesh.instanceMatrix.needsUpdate = true;
        if (danBulbMesh.instanceColor) danBulbMesh.instanceColor.needsUpdate = true;
      }

      danGlowMesh.count = danGlowCount;
      danGlowMesh.visible = danGlowCount > 0;
      if (danGlowCount > 0) {
        danGlowMesh.instanceMatrix.needsUpdate = true;
        if (danGlowMesh.instanceColor) danGlowMesh.instanceColor.needsUpdate = true;
      }

      stowStakeMesh.count = stowStakeCount;
      stowStakeMesh.visible = stowStakeCount > 0;
      if (stowStakeCount > 0) {
        stowStakeMesh.instanceMatrix.needsUpdate = true;
      }
    },
    clear,
    dispose() {
      clear();
      group.removeFromParent();
      wireMesh.dispose();
      floatMesh.dispose();
      washMesh.dispose();
      danBodyMesh.dispose();
      danFlagMesh.dispose();
      danBulbMesh.dispose();
      danGlowMesh.dispose();
      stowStakeMesh.dispose();
      stowFlagMesh.dispose();
      for (const d of disposables) d.dispose();
    }
  };
}
