/* ==========================================================================
   Bridge 3D — fishing gear and tow hawsers in the 3D window
   --------------------------------------------------------------------------
   Draws the gear of any traffic vessel that streams one (js/passage.js
   gearLine) and of any tug towing a barge:
     · Tow: a steel hawser from the tug's towing point aft sagging in a
       catenary that dips under the surface mid-length and rises into a
       V-bridle at the barge's bow.
     · Trawl: twin taut steel warps from the trawler's stern gantry leading
       steeply down into the water, with a subtle surface disturbance trail
       where they slice the sea.
     · Drift-net: a curved line of bobbing headline floats every ~10 m along
       the gear line, ending in a dan buoy with a black-and-orange flag by
       day and a small yellow all-round light visible to ~2 NM at night.

   Zero per-frame allocations; all geometries, materials and instance buffers
   are built once and freed in dispose().
   Scene frame (js/colreg/scene.js): x = −east, y = up, z = north.
   ========================================================================== */

import { gearLine } from './passage.js';
import { LIGHT_COLOURS } from './colreg/lights.js';
import { NM } from './colreg/sim-core.js';

const RAD = Math.PI / 180;
const TAU = Math.PI * 2;
const WAVE_FADE = 1050;
const DAN_RANGE_M = 2 * NM;

const MAX_WIRES = 320;
const MAX_FLOATS = 320;
const MAX_DANS = 8;
const MAX_TRAWLS = 4;

// Exact wave components from js/colreg/scene.js so floats and dan buoys ride the rendered sea.
const WAVES = [
  [1.0, 0.25, 0.62, 118],
  [0.7, -0.7, 0.34, 67],
  [-0.35, 0.9, 0.19, 41],
  [0.15, 1.0, 0.09, 23]
].map(([dx, dz, amp, len]) => {
  const m = Math.hypot(dx, dz);
  const k = TAU / len;
  return { dx: dx / m, dz: dz / m, amp, k, w: Math.sqrt(9.81 * k) };
});

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Evaluates the ocean shader's wave height and slope at world (x, z) without allocating. */
function sampleSea(x, z, elapsed, chop, lite, camX, camZ, hasCam, out) {
  let fade = 1;
  if (hasCam) {
    const dist = Math.hypot(x - camX, z - camZ);
    fade = 1 - smooth(WAVE_FADE * 0.62, WAVE_FADE, dist);
  }
  let h = 0, dhdx = 0, dhdz = 0;
  if (fade > 0.001 && chop > 0.001) {
    const count = lite ? 2 : 4;
    for (let i = 0; i < count; i++) {
      const wv = WAVES[i];
      const amp = wv.amp * chop * fade;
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

  /* ── Shared instanced drift-net floats ──────────────────────────────── */

  const floatGeo = track(new THREE.SphereGeometry(1, lite ? 6 : 10, lite ? 4 : 6));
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

  /* ── Trawl surface disturbance ribbons (pooled) ─────────────────────── */

  const distTex = track(makeDisturbanceTexture(THREE));
  const distGeo = track(new THREE.PlaneGeometry(1, 1));
  distGeo.rotateX(-Math.PI / 2);
  distGeo.translate(0, 0, 0.5);
  const distMat = track(new THREE.MeshBasicMaterial({
    map: distTex, color: 0xffffff, transparent: true, opacity: 0.36,
    depthWrite: false, fog: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2
  }));
  const trawlDisturbances = [];
  for (let i = 0; i < MAX_TRAWLS; i++) {
    const m = new THREE.Mesh(distGeo, distMat);
    m.name = `gear-trawl-wash-${i}`;
    m.visible = false;
    m.renderOrder = 3;
    group.add(m);
    trawlDisturbances.push(m);
  }

  /* ── Dan buoy pool (pole, float collar, orange/black flag, night light) ─ */

  const danFloatGeo = track(new THREE.CylinderGeometry(0.52, 0.40, 0.68, lite ? 8 : 12));
  const danBandGeo = track(new THREE.CylinderGeometry(0.535, 0.50, 0.18, lite ? 8 : 12));
  const danKeelGeo = track(new THREE.CylinderGeometry(0.09, 0.07, 1.1, 6));
  const danPoleGeo = track(new THREE.CylinderGeometry(0.048, 0.062, 3.85, lite ? 6 : 8));
  const danFlagTopGeo = track(new THREE.PlaneGeometry(1.36, 0.44));
  danFlagTopGeo.translate(0.68, 0, 0);
  const danFlagBotGeo = track(new THREE.PlaneGeometry(1.36, 0.44));
  danFlagBotGeo.translate(0.68, 0, 0);
  const danLampGeo = track(new THREE.SphereGeometry(0.10, 8, 6));
  const danCapGeo = track(new THREE.CylinderGeometry(0.12, 0.12, 0.09, 8));

  const matOrange = track(new THREE.MeshStandardMaterial({ color: 0xff5510, roughness: 0.52, metalness: 0.04, side: THREE.DoubleSide }));
  const matBlack = track(new THREE.MeshStandardMaterial({ color: 0x161a20, roughness: 0.72, metalness: 0.08, side: THREE.DoubleSide }));
  const matPole = track(new THREE.MeshStandardMaterial({ color: 0xd0c094, roughness: 0.66, metalness: 0.05 }));
  const matLampOff = track(new THREE.MeshBasicMaterial({ color: 0x453e28 }));
  const matLampOn = track(new THREE.MeshBasicMaterial({ color: 0xffe478 }));

  const danPool = [];
  function acquireDan(index) {
    if (danPool[index]) return danPool[index];
    const root = new THREE.Group();
    root.name = `gear-dan-${index}`;
    root.visible = false;

    const floatBody = new THREE.Mesh(danFloatGeo, matOrange);
    floatBody.position.y = 0.12;
    const floatBand = new THREE.Mesh(danBandGeo, matBlack);
    floatBand.position.y = 0.30;
    const keel = new THREE.Mesh(danKeelGeo, matBlack);
    keel.position.y = -0.58;
    const pole = new THREE.Mesh(danPoleGeo, matPole);
    pole.position.y = 1.92;
    const cap = new THREE.Mesh(danCapGeo, matBlack);
    cap.position.y = 3.78;

    // Bicolor orange-over-black marker flag extending downwind along local +X of flagPivot.
    const flagPivot = new THREE.Group();
    flagPivot.position.set(0, 3.00, 0);
    const flagTop = new THREE.Mesh(danFlagTopGeo, matOrange);
    flagTop.position.y = 0.22;
    const flagBot = new THREE.Mesh(danFlagBotGeo, matBlack);
    flagBot.position.y = -0.22;
    flagPivot.add(flagTop, flagBot);

    const bulb = new THREE.Mesh(danLampGeo, matLampOff);
    bulb.position.set(0, 3.92, 0);

    const spriteMat = track(new THREE.SpriteMaterial({
      map: glowTexture, color: LIGHT_COLOURS.yellow, transparent: true,
      blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false, opacity: 0
    }));
    const sprite = new THREE.Sprite(spriteMat);
    sprite.position.set(0, 3.92, 0);
    sprite.renderOrder = 11;
    sprite.visible = false;

    root.add(floatBody, floatBand, keel, pole, cap, flagPivot, bulb, sprite);
    group.add(root);

    const rec = { root, flagPivot, bulb, sprite, sight: 1, sightNext: 0 };
    danPool[index] = rec;
    return rec;
  }

  /* ── Scratch objects (reused every frame — zero allocations) ────────── */

  const _sea = { h: 0, dhdx: 0, dhdz: 0 };
  const _m4 = new THREE.Matrix4();
  const _q = new THREE.Quaternion();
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
  const _vDir = new THREE.Vector3();
  const _yUp = new THREE.Vector3(0, 1, 0);
  const _losPt = [0, 0, 0];

  const COL_HAWSER = new THREE.Color(0x232930);
  const COL_BRIDLE = new THREE.Color(0x2d343c);
  const COL_WARP = new THREE.Color(0x2b333b);
  const COL_TETHER = new THREE.Color(0x3a4046);
  const COL_FLOAT_ORANGE = new THREE.Color(0xf25a16);
  const COL_FLOAT_MARKER = new THREE.Color(0xff4d0a);
  const COL_FLOAT_WHITE = new THREE.Color(0xece6d2);
  const COL_FLOAT_YELLOW = new THREE.Color(0xeeb824);

  const sprites = [];
  let wireCount = 0;
  let floatCount = 0;
  let danCount = 0;
  let trawlCount = 0;

  function addWire(a, b, radius, color, extend = 1.0) {
    if (wireCount >= MAX_WIRES) return;
    _vDir.subVectors(b, a);
    const len = _vDir.length();
    if (len < 0.05) return;
    _vMid.addVectors(a, b).multiplyScalar(0.5);
    _vDir.divideScalar(len);
    _q.setFromUnitVectors(_yUp, _vDir);
    _m4.compose(_vMid, _q, _scl.set(radius, len * extend, radius));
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
      // Skip segments well below the surface; keep those piercing the waterline down past wave troughs.
      if (_vP0.y > -1.4 || _vP1.y > -1.4) {
        addWire(_vP0, _vP1, 0.105, COL_HAWSER, 1.03);
      }
      _vP0.copy(_vP1);
    }
  }

  function updateTrawl(v, elapsed, chop, isLite, camX, camZ, hasCam, dayMix) {
    const s = v.ship;
    const { L, B, D, T } = s.spec;
    const fb = D - T;
    v.holder.updateMatrixWorld(false);

    const gantryZ = -L * 0.46;
    const gantryY = Math.max(2.9, fb + 1.85);
    const entryDist = 17;    // metres astern of the gantry where the warps enter y = 0
    const subDist = 26;      // continue below wave troughs so warps never float above sea

    for (const side of [-1, 1]) {
      _vA.set(side * B * 0.34, gantryY, gantryZ);
      v.holder.localToWorld(_vA);

      // Compute world entry point astern in the ship's heading plane (not pitching with bow).
      const at = v.at ?? s;
      const aftRad = (at.heading + 180) * RAD;
      const aftX = -Math.sin(aftRad), aftZ = Math.cos(aftRad);
      // Local +X (port) in scene for heading h: (cos h, sin h) => side * (-cos(aftRad), -sin(aftRad)).
      const latX = -Math.cos(aftRad) * side, latZ = -Math.sin(aftRad) * side;
      const entryX = -at.e + aftX * (L * 0.46 + entryDist) + latX * B * 0.54;
      const entryZ = at.n + aftZ * (L * 0.46 + entryDist) + latZ * B * 0.54;
      sampleSea(entryX, entryZ, elapsed, chop, isLite, camX, camZ, hasCam, _sea);

      const endX = -at.e + aftX * (L * 0.46 + subDist) + latX * B * 0.64;
      const endZ = at.n + aftZ * (L * 0.46 + subDist) + latZ * B * 0.64;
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
    if (trawlCount < MAX_TRAWLS) {
      const wash = trawlDisturbances[trawlCount++];
      const at = v.at ?? s;
      const aftRad = (at.heading + 180) * RAD;
      const aftX = -Math.sin(aftRad), aftZ = Math.cos(aftRad);
      const startD = L * 0.46 + entryDist - 4;
      const wx = -at.e + aftX * startD;
      const wz = at.n + aftZ * startD;
      sampleSea(wx, wz, elapsed, chop, isLite, camX, camZ, hasCam, _sea);
      wash.position.set(wx, _sea.h + 0.14 + 0.08 * Math.min(1.4, chop), wz);
      wash.rotation.set(0, Math.atan2(aftX, aftZ), 0);
      wash.scale.set(Math.max(5.5, B * 1.45), 1, isLite ? 34 : 52);
      wash.visible = true;
      distMat.opacity = (0.14 + 0.34 * dayMix) * (0.75 + 0.25 * Math.min(1.4, chop));
    }
  }

  function updateNets(v, line, t, elapsed, chop, isLite, cam, hasCam, opts) {
    const s = v.ship;
    const at = v.at ?? s;
    const fe = at.e, fn = at.n;
    const te = fe + (line.to[0] - line.from[0]);
    const tn = fn + (line.to[1] - line.from[1]);
    const de = te - fe, dn = tn - fn;
    const len = Math.hypot(de, dn);
    if (len < 12) return;

    const ue = de / len, un = dn / len;
    // Perpendicular unit vector for a gentle current bow along the corkline.
    const pe = -un, pn = ue;
    const bowMax = Math.min(4.2, len * 0.015);

    const startOff = Math.max(6.5, s.spec.L * 0.42);
    const endOff = len - 5.5;
    const step = 10;
    const camX = hasCam ? cam.position.x : 0;
    const camZ = hasCam ? cam.position.z : 0;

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

    // Dan buoy at the outer end of the drift-net.
    if (danCount >= MAX_DANS) return;
    const dan = acquireDan(danCount++);
    const dx = -te, dz = tn;
    sampleSea(dx, dz, elapsed, chop, isLite, camX, camZ, hasCam, _sea);
    const phase = ((te * 0.13 + tn * 0.07) % TAU + TAU) % TAU;
    const swayX = Math.sin(elapsed * 1.35 + phase) * 0.07 * (0.4 + chop) + clamp(_sea.dhdz * 0.45, -0.25, 0.25);
    const swayZ = Math.cos(elapsed * 1.15 + phase * 1.4) * 0.07 * (0.4 + chop) - clamp(_sea.dhdx * 0.45, -0.25, 0.25);
    dan.root.position.set(dx, _sea.h, dz);
    dan.root.rotation.set(swayX, 0, swayZ, 'YXZ');
    dan.root.visible = true;

    // Flag streams downwind (local +X of flagPivot points along flag fly).
    const windFrom = opts?.windFrom ?? 30;
    const downX = Math.sin(windFrom * RAD);
    const downZ = -Math.cos(windFrom * RAD);
    // Rotation about Y that sends local +X to (downX, 0, downZ) is atan2(-downZ, downX).
    const flutter = Math.sin(elapsed * 4.2 + phase) * 0.11;
    dan.flagPivot.rotation.y = Math.atan2(-downZ, downX) + flutter;

    // Night all-round yellow marker light, visible to ~2 NM.
    const dayMix = opts?.dayMix ?? 0;
    const restricted = !!opts?.restricted;
    const lit = restricted ? 1 : 1 - smooth(0.3, 0.9, dayMix);
    const fogFar = opts?.fogFar ?? 14000;
    dan.bulb.material = lit > 0.25 ? matLampOn : matLampOff;

    if (lit > 0.01 && hasCam) {
      dan.root.updateMatrixWorld(true);
      dan.sprite.getWorldPosition(_vA);
      if (elapsed >= dan.sightNext && opts?.lineOfSight) {
        dan.sightNext = elapsed + 0.25;
        _losPt[0] = _vA.x; _losPt[1] = _vA.y; _losPt[2] = _vA.z;
        dan.sight = opts.lineOfSight(_losPt) ? 1 : 0;
      }
      const dist = cam.position.distanceTo(_vA);
      const rangeFade = 1 - smooth(DAN_RANGE_M * 0.82, DAN_RANGE_M * 1.15, dist);
      const fogFade = Number.isFinite(fogFar) ? 1 - smooth(fogFar * 0.6, fogFar * 1.25, dist) : 1;
      const o = lit * rangeFade * fogFade * dan.sight;
      dan.sprite.material.opacity = o;
      dan.sprite.visible = o > 0.01;
      if (dan.sprite.visible) {
        const gs = opts?.glowScale ? opts.glowScale(dist) * 0.72 : dist * 0.0068;
        dan.sprite.scale.setScalar(Math.max(0.95, gs));
        sprites.push(dan.sprite);
      }
    } else {
      dan.sprite.visible = false;
      dan.sprite.material.opacity = 0;
    }
  }

  function clear() {
    wireCount = 0;
    floatCount = 0;
    danCount = 0;
    trawlCount = 0;
    sprites.length = 0;
    wireMesh.count = 0;
    wireMesh.visible = false;
    floatMesh.count = 0;
    floatMesh.visible = false;
    for (let i = 0; i < trawlDisturbances.length; i++) trawlDisturbances[i].visible = false;
    for (let i = 0; i < danPool.length; i++) {
      danPool[i].root.visible = false;
      danPool[i].sprite.visible = false;
    }
  }

  return {
    group,
    sprites,
    /**
     * Updates all active gear for the current traffic visuals.
     * @param {Map<number, object>} visuals traffic visuals keyed by ship id
     * @param {number} t continuous simulation time (s)
     * @param {object} [opts]
     */
    update(visuals, t, opts) {
      wireCount = 0;
      floatCount = 0;
      danCount = 0;
      trawlCount = 0;
      sprites.length = 0;

      const elapsed = opts?.elapsed ?? t;
      const chop = opts?.chop ?? 0.35;
      const isLite = !!(opts?.lite ?? lite);
      const cam = opts?.camera ?? null;
      const hasCam = !!cam;
      const camX = hasCam ? cam.position.x : 0;
      const camZ = hasCam ? cam.position.z : 0;
      const dayMix = opts?.dayMix ?? 0;

      for (const v of visuals.values()) {
        const s = v.ship;
        if (s.alive === false) continue;

        // Tows: any tug with a live towed barge (both scripted crossing tows and lane tows).
        const bargeId = s.towed && s.towed.alive !== false ? s.towed.id : null;
        const towBargeId = bargeId ?? s.tow?.barge ?? null;
        if (towBargeId != null) {
          const bv = visuals.get(towBargeId);
          if (bv && bv.ship.alive !== false) updateTow(v, bv, isLite);
          continue;
        }

        if (!s.gear) continue;
        const line = gearLine(s);
        if (!line) continue;
        if (line.kind === 'trawl') updateTrawl(v, elapsed, chop, isLite, camX, camZ, hasCam, dayMix);
        else if (line.kind === 'nets') updateNets(v, line, t, elapsed, chop, isLite, cam, hasCam, opts);
      }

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

      for (let i = trawlCount; i < trawlDisturbances.length; i++) trawlDisturbances[i].visible = false;
      for (let i = danCount; i < danPool.length; i++) {
        danPool[i].root.visible = false;
        danPool[i].sprite.visible = false;
      }
    },
    clear,
    dispose() {
      clear();
      group.removeFromParent();
      wireMesh.dispose();
      floatMesh.dispose();
      for (const d of disposables) d.dispose();
    }
  };
}
