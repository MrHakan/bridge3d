/* ==========================================================================
   Bridge 3D — Signal lamp 3D visuals (daylight signalling lamp)
   --------------------------------------------------------------------------
   Draws other ships' keyed signal lamps: the all-round light at the truck of
   the main mast, or the hand lamp on their bridge wing (the side towards the
   camera, at bridge eye height); and own ship's, with a subtle cue at the wing
   rail from the wheelhouse. All sprites are pooled up front: zero allocations,
   zero new textures, zero shadows or filters per frame.
   ========================================================================== */

import { LAMP_GUIDE, beamAt, lampRangeM } from './lamp.js';
import { nearGlow } from './near-glow.js';
import { angleDelta, norm360 } from './colreg/navigation.js';
import { NM } from './colreg/sim-core.js';

const RAD = Math.PI / 180;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Edge rise/fall time (s) for shutter/filament snap: crisp Morse (< 60 ms). */
export const LAMP_EDGE_S = 0.035;

/** Advances a lamp's 0..1 visual envelope toward on/off within LAMP_EDGE_S. */
export function stepLampLevel(level, on, dt, edgeS = LAMP_EDGE_S) {
  const target = on ? 1 : 0;
  if (edgeS <= 0 || !Number.isFinite(dt) || dt <= 0) return target;
  const step = dt / edgeS;
  if (step >= 1) return target;
  return on ? Math.min(1, level + step) : Math.max(0, level - step);
}

/**
 * Local position [x, y, z] of a ship's signal lamp on her bridge wing, on the
 * side towards the camera, at bridge eye height (+x port, -x starboard, +z bow).
 */
export function wingLampLocal(spec, eye, camLocalX, out = [0, 0, 0]) {
  const side = camLocalX >= 0 ? 1 : -1;
  const halfB = Math.max(1.2, (spec?.B ?? 12) * 0.46);
  out[0] = side * halfB;
  out[1] = eye ? eye[1] : (spec?.D ?? 6) + 10;
  out[2] = eye ? eye[2] : 0;
  return out;
}

/** The all-round signalling light stands this far (m) above the topmost light on her main mast. */
export const MAST_LAMP_ABOVE_M = 1.2;

/**
 * Local position [x, y, z] of a ship's all-round signalling light: over the truck of her main mast, the higher
 * of the masts her masthead lights are on (Annex I has the after one higher). Null for a hull with neither.
 */
export function mastLampLocal(mounts, out = [0, 0, 0]) {
  const f = mounts?.mastheadFwd, a = mounts?.mastheadAft, m = f && a ? (a[1] >= f[1] ? a : f) : a ?? f;
  if (!m) return null;
  out[0] = m[0];
  out[1] = m[1] + MAST_LAMP_ABOVE_M;
  out[2] = m[2];
  return out;
}

/**
 * Visible brightness (0..1) of another ship's lit signal lamp at world position
 * (lampX, lampZ) viewed from (camX, camZ), given its true aim (deg), daylight
 * mix (0 night .. 1 day), visibility (m), and scene fogFar (m).
 * Scene frame: x = -east, z = north.
 */
export function remoteLampBrightness({ lampX, lampZ, camX, camZ, aim, day = 1, visM = Infinity, fogFar = Infinity, mast = false }) {
  const de = lampX - camX;
  const dn = camZ - lampZ;
  const d = Math.hypot(de, dn);
  const range = lampRangeM(day, visM, LAMP_GUIDE, mast);
  if (range <= 0 || d >= range) return 0;
  const brg = norm360((Math.atan2(de, dn) * 180) / Math.PI);
  const off = angleDelta(aim, brg);
  const beam = mast ? 1 : beamAt(off);
  if (beam <= 0) return 0;
  const rangeFade = Math.min(1, (range - d) / (0.2 * range));
  const fog = Number.isFinite(fogFar) && fogFar > 0 ? 1 - smooth(fogFar * 0.6, fogFar * 1.25, d) : 1;
  return beam * rangeFade * fog;
}

/**
 * Mount position for own ship's signal lamp cue in wheelhouse coordinates
 * (metres from the bridge eye: +x port, -x starboard, +z ahead).
 * Places the lamp on the bridge wing rail in the aim's direction, plus a faint
 * spill point on the wing dodger/rail edge.
 */
export function ownLampMount(spec, aimRelDeg, out = null) {
  const rel = norm360(aimRelDeg);
  const side = rel > 180 && rel < 360 ? 1 : -1;
  const type = spec?.type ?? 'cargo';
  const B = spec?.B ?? 20;
  const res = out ?? { side: -1, pos: [0, 0, 0], spill: [0, 0, 0] };
  res.side = side;

  if (type === 'motorboat' || type === 'pilot') {
    const w = type === 'motorboat' ? 1.38 : 1.54;
    const sillY = type === 'motorboat' ? -0.74 : -0.76;
    res.pos[0] = side * (w + 0.24);
    res.pos[1] = sillY + 0.14;
    res.pos[2] = 1.22;
    res.spill[0] = side * (w + 0.14);
    res.spill[1] = sillY - 0.02;
    res.spill[2] = 1.34;
  } else if (type === 'trawler') {
    const w = 2.45;
    const span = Math.max(0.6, B * 0.45 - w);
    res.pos[0] = side * (w + Math.min(0.65, span * 0.8));
    res.pos[1] = -0.64;
    res.pos[2] = 1.18;
    res.spill[0] = side * (w + 0.30);
    res.spill[1] = -0.78;
    res.spill[2] = 1.32;
  } else {
    const w = Math.min(4.3, B * 0.29);
    const wingHalf = (type === 'cruise' ? B + 4.4 : B) * 0.5;
    const railX = Math.min(w + 0.95, Math.max(w + 0.42, wingHalf - 0.42));
    res.pos[0] = side * railX;
    res.pos[1] = -0.52;
    res.pos[2] = 1.66;
    res.spill[0] = side * (w + 0.45);
    res.spill[1] = -0.68;
    res.spill[2] = 1.80;
  }
  return res;
}

/**
 * Pooled 3D signal lamp renderer for view3d.js.
 * Reuses existing glowTexture and dotTexture with zero per-frame allocations.
 */
// The lamps are light, not geometry: rays (sightline tests, picking) pass through them. A sprite's raycast
// also needs raycaster.camera, which a plain sightline ray doesn't set.
const noRaycast = () => {};

export function createLamp3d(THREE, root, { glowTexture, dotTexture, lite = false } = {}) {
  const POOL_SIZE = lite ? 4 : 8;
  const coreTex = dotTexture ?? glowTexture;
  const haloTex = glowTexture;

  // Daylight: crisp hard white-yellow point; Night: dazzling white-yellow core + strong warm glow.
  const DAY_CORE = new THREE.Color(0xfffbe0);
  const NIGHT_CORE = new THREE.Color(0xfffef2);
  const DAY_HALO = new THREE.Color(0xffe478);
  const NIGHT_HALO = new THREE.Color(0xffeab0);
  const OWN_LENS_DAY = new THREE.Color(0xfff4c4);
  const OWN_LENS_NIGHT = new THREE.Color(0xffdfa0);
  const OWN_SPILL_DAY = new THREE.Color(0xffe8a0);
  const OWN_SPILL_NIGHT = new THREE.Color(0xffcf82);

  const remoteGroup = new THREE.Group();
  remoteGroup.name = 'signal-lamps';
  root.add(remoteGroup);

  const pool = [];
  const sprites = []; // Exposed for water light reflections (halo sprites).
  for (let i = 0; i < POOL_SIZE; i++) {
    const haloMat = nearGlow(new THREE.SpriteMaterial({
      map: haloTex,
      color: NIGHT_HALO.clone(),
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      opacity: 0
    }));
    const halo = new THREE.Sprite(haloMat);
    halo.raycast = noRaycast;
    halo.renderOrder = 12;
    halo.visible = false;

    const coreMat = nearGlow(new THREE.SpriteMaterial({
      map: coreTex,
      color: NIGHT_CORE.clone(),
      transparent: true,
      blending: THREE.NormalBlending,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      opacity: 0
    }));
    const core = new THREE.Sprite(coreMat);
    core.raycast = noRaycast;
    core.renderOrder = 13;
    core.visible = false;

    remoteGroup.add(halo, core);
    sprites.push(halo);
    pool.push({
      shipId: null,
      level: 0,
      seen: false,
      aim: 0,
      mast: false,
      worldPos: new THREE.Vector3(),
      halo,
      core
    });
  }

  // Own ship's wheelhouse wing-rail signal lamp cue: small housing + lens glow + faint wing spill.
  const ownGroup = new THREE.Group();
  ownGroup.name = 'own-signal-lamp';
  const headGroup = new THREE.Group();
  const housingMat = new THREE.MeshBasicMaterial({ color: 0x262e34, toneMapped: false, fog: false });
  const barrelGeo = new THREE.CylinderGeometry(0.075, 0.068, 0.24, 10);
  barrelGeo.rotateX(Math.PI / 2);
  const barrelMesh = new THREE.Mesh(barrelGeo, housingMat);
  barrelMesh.raycast = noRaycast;
  const yokeGeo = new THREE.BoxGeometry(0.04, 0.16, 0.04);
  const yokeMesh = new THREE.Mesh(yokeGeo, housingMat);
  yokeMesh.raycast = noRaycast;
  yokeMesh.position.set(0, -0.10, 0);
  headGroup.add(barrelMesh, yokeMesh);

  const ownLensMat = new THREE.SpriteMaterial({
    map: coreTex,
    color: OWN_LENS_NIGHT.clone(),
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: true,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    opacity: 0
  });
  const ownLens = new THREE.Sprite(ownLensMat);
  ownLens.raycast = noRaycast;
  ownLens.position.set(0, 0, 0.14);
  ownLens.renderOrder = 12;
  ownLens.visible = false;
  headGroup.add(ownLens);

  const ownSpillMat = new THREE.SpriteMaterial({
    map: haloTex,
    color: OWN_SPILL_NIGHT.clone(),
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthTest: true,
    depthWrite: false,
    fog: false,
    toneMapped: false,
    opacity: 0
  });
  const ownSpill = new THREE.Sprite(ownSpillMat);
  ownSpill.raycast = noRaycast;
  ownSpill.renderOrder = 11;
  ownSpill.visible = false;

  ownGroup.add(headGroup, ownSpill);
  ownGroup.visible = false;

  // Her all-round light at the mast, in her hull's frame: over the wheelhouse, so seen from outside her.
  const ownMastMat = nearGlow(new THREE.SpriteMaterial({ map: haloTex, color: NIGHT_HALO.clone(), transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false, toneMapped: false, opacity: 0 }));
  const ownMast = new THREE.Sprite(ownMastMat);
  ownMast.raycast = noRaycast;
  ownMast.renderOrder = 12;
  ownMast.visible = false;

  const HOUSING_NIGHT = new THREE.Color(0x161b22);
  const HOUSING_DAY = new THREE.Color(0x46515a);

  let ownLevel = 0;
  let ownSpec = null;
  let ownParent = null;
  // Her lamp sits in the wheelhouse's frame but beside it, not in it: the wheelhouse group holds the cabin's
  // own meshes only (its triangle budget and sightline tests count them).
  const ownAnchor = new THREE.Group();
  ownAnchor.name = 'signal-lamp';
  ownAnchor.add(ownGroup);

  // Scratch objects (reused every frame: zero allocations).
  const tmpLocal = [0, 0, 0];
  const tmpCamLocal = new THREE.Vector3();
  const tmpWorld = new THREE.Vector3();
  const sightPoint = [0, 0, 0];
  const ownMountScratch = { side: -1, pos: [0, 0, 0], spill: [0, 0, 0] };
  const brightArg = { lampX: 0, lampZ: 0, camX: 0, camZ: 0, aim: 0, day: 1, visM: Infinity, fogFar: Infinity, mast: false };

  function attachOwn(cabinGroup, spec) {
    detachOwn();
    if (!cabinGroup?.parent) return;
    ownParent = cabinGroup.parent;
    ownAnchor.position.copy(cabinGroup.position);
    ownAnchor.quaternion.copy(cabinGroup.quaternion);
    ownAnchor.scale.copy(cabinGroup.scale);
    ownSpec = spec;
    ownLevel = 0;
    ownGroup.visible = false;
    ownLens.visible = false;
    ownSpill.visible = false;
    ownParent.add(ownAnchor);
  }

  function detachOwn() {
    ownMast.removeFromParent();
    ownMast.visible = false;
    if (ownParent) ownParent.remove(ownAnchor);
    ownParent = null;
    ownSpec = null;
    ownLevel = 0;
    ownGroup.visible = false;
  }

  function clear() {
    for (let i = 0; i < POOL_SIZE; i++) {
      const slot = pool[i];
      slot.shipId = null;
      slot.level = 0;
      slot.seen = false;
      slot.halo.visible = false;
      slot.core.visible = false;
      slot.halo.material.opacity = 0;
      slot.core.material.opacity = 0;
    }
    detachOwn();
  }

  function findSlot(shipId) {
    for (let i = 0; i < POOL_SIZE; i++) {
      if (pool[i].shipId === shipId) return pool[i];
    }
    return null;
  }

  function allocSlot(shipId) {
    let best = null;
    for (let i = 0; i < POOL_SIZE; i++) {
      const s = pool[i];
      if (s.shipId === null) { s.shipId = shipId; s.level = 0; return s; }
      if (!best || s.level < best.level) best = s;
    }
    if (best && best.level < 0.05) {
      best.shipId = shipId;
      best.level = 0;
      return best;
    }
    return null;
  }

  function update(session, visuals, { camera, dayMix, dt, lineOfSight, glowScale, ownVisual }) {
    const lamps = session?.lamps;
    if (!lamps) {
      for (let i = 0; i < POOL_SIZE; i++) {
        pool[i].halo.visible = false;
        pool[i].core.visible = false;
      }
      ownGroup.visible = false;
      return;
    }

    const visM = (session.vis?.nm ?? 15) * NM;
    const fogFar = session.vis?.fogFar ?? Infinity;
    const camX = camera.position.x;
    const camZ = camera.position.z;

    // 1. Mark all slots unseen for this frame.
    for (let i = 0; i < POOL_SIZE; i++) pool[i].seen = false;

    // 2. Active remote ships' lamps.
    for (const v of visuals.values()) {
      const shown = lamps.shown(v.ship.id);
      let slot = findSlot(v.ship.id);
      if (!shown && !slot) continue;
      if (shown && !slot) slot = allocSlot(v.ship.id);
      if (!slot) continue;

      slot.seen = true;
      slot.level = stepLampLevel(slot.level, !!shown, dt);
      if (shown) { slot.aim = shown.aim; slot.mast = shown.mast; }

      if (slot.level <= 0.005) {
        slot.shipId = null;
        slot.level = 0;
        slot.halo.visible = false;
        slot.core.visible = false;
        slot.halo.material.opacity = 0;
        slot.core.material.opacity = 0;
        continue;
      }

      // At her mast; or the hand lamp on her bridge wing, on the side towards the camera.
      v.holder.updateWorldMatrix(true, false);
      if (!slot.mast || !mastLampLocal(v.built?.mounts, tmpLocal)) {
        tmpCamLocal.copy(camera.position);
        v.holder.worldToLocal(tmpCamLocal);
        wingLampLocal(v.ship.spec, v.built?.mounts?.eye, tmpCamLocal.x, tmpLocal);
      }
      tmpWorld.set(tmpLocal[0], tmpLocal[1], tmpLocal[2]);
      v.holder.localToWorld(tmpWorld);
      slot.worldPos.copy(tmpWorld);

      brightArg.lampX = tmpWorld.x;
      brightArg.lampZ = tmpWorld.z;
      brightArg.camX = camX;
      brightArg.camZ = camZ;
      brightArg.aim = slot.aim;
      brightArg.day = dayMix;
      brightArg.visM = visM;
      brightArg.fogFar = fogFar;
      brightArg.mast = slot.mast;

      const br = remoteLampBrightness(brightArg);
      let intensity = br * slot.level;
      if (intensity > 0.008) {
        sightPoint[0] = tmpWorld.x;
        sightPoint[1] = tmpWorld.y;
        sightPoint[2] = tmpWorld.z;
        if (!lineOfSight(sightPoint, v.ship)) intensity = 0;
      }

      if (intensity <= 0.008) {
        slot.halo.visible = false;
        slot.core.visible = false;
        slot.halo.material.opacity = 0;
        slot.core.material.opacity = 0;
        continue;
      }

      const d = tmpWorld.distanceTo(camera.position);
      const gs = glowScale(d);
      const sizePulse = 0.68 + 0.32 * intensity;

      // Day: crisp hard white-yellow point that reads against the sky; Night: strong warm glow.
      const coreScale = Math.max(1.5 + 0.8 * dayMix, gs * (1.45 + 0.35 * dayMix)) * sizePulse;
      const haloScale = Math.max(dayMix > 0.5 ? 4 : 4.6, gs * (4.4 - 1.2 * dayMix)) * sizePulse;

      slot.core.position.copy(tmpWorld);
      slot.core.scale.setScalar(coreScale);
      slot.core.material.color.copy(NIGHT_CORE).lerp(DAY_CORE, dayMix);
      slot.core.material.opacity = clamp(intensity * (1.05 + 0.2 * dayMix), 0, 1);
      slot.core.visible = true;

      slot.halo.position.copy(tmpWorld);
      slot.halo.scale.setScalar(haloScale);
      slot.halo.material.color.copy(NIGHT_HALO).lerp(DAY_HALO, dayMix);
      slot.halo.material.opacity = clamp(intensity * (1.0 - 0.18 * dayMix), 0, 1);
      slot.halo.visible = true;
    }

    // 3. Decay/release any slot whose ship vanished from visuals.
    for (let i = 0; i < POOL_SIZE; i++) {
      const slot = pool[i];
      if (slot.shipId !== null && !slot.seen) {
        slot.shipId = null;
        slot.level = 0;
        slot.halo.visible = false;
        slot.core.visible = false;
        slot.halo.material.opacity = 0;
        slot.core.material.opacity = 0;
      }
    }

    // 4. Own ship's: the light at her mast from outside, and the wheelhouse's wing-rail cue.
    if (lamps.own.on && lamps.own.mast && ownVisual?.holder && mastLampLocal(ownVisual.built?.mounts, tmpLocal)) {
      if (ownMast.parent !== ownVisual.holder) ownVisual.holder.add(ownMast);
      ownMast.position.set(tmpLocal[0], tmpLocal[1], tmpLocal[2]);
      ownMast.getWorldPosition(tmpWorld);
      ownMast.scale.setScalar(Math.max(3.4, glowScale(tmpWorld.distanceTo(camera.position)) * 3));
      ownMastMat.color.copy(NIGHT_HALO).lerp(DAY_HALO, dayMix);
      ownMastMat.opacity = 1;
      ownMast.visible = true;
    } else ownMast.visible = false;
    if (ownParent && ownSpec && ownVisual?.cabin?.group.visible) {
      const ownOn = !!lamps.own.on;
      ownLevel = stepLampLevel(ownLevel, ownOn, dt);
      if (ownLevel > 0.005) {
        const heading = ownVisual.at?.heading ?? session.own.heading;
        const aimRel = norm360(lamps.own.aim - heading);
        ownLampMount(ownSpec, aimRel, ownMountScratch);

        headGroup.position.set(ownMountScratch.pos[0], ownMountScratch.pos[1], ownMountScratch.pos[2]);
        headGroup.rotation.set(0, -aimRel * RAD, 0);
        housingMat.color.copy(HOUSING_NIGHT).lerp(HOUSING_DAY, dayMix);

        ownLensMat.color.copy(OWN_LENS_NIGHT).lerp(OWN_LENS_DAY, dayMix);
        ownLensMat.opacity = clamp(ownLevel * (0.88 - 0.22 * dayMix), 0, 1);
        ownLens.scale.setScalar(0.38 + 0.18 * (1 - dayMix));
        // Keyed at the mast there is no hand lamp out on the wing: only the light comes down on the rail.
        ownLens.visible = headGroup.visible = !lamps.own.mast;

        ownSpill.position.set(ownMountScratch.spill[0], ownMountScratch.spill[1], ownMountScratch.spill[2]);
        ownSpillMat.color.copy(OWN_SPILL_NIGHT).lerp(OWN_SPILL_DAY, dayMix);
        // Subtle warm spill on the wing rail/dodger; never blinds the view.
        ownSpillMat.opacity = clamp(ownLevel * (0.28 - 0.16 * dayMix), 0, 1);
        ownSpill.scale.setScalar(2.6 - 0.7 * dayMix);
        ownSpill.visible = true;

        ownGroup.visible = true;
      } else {
        ownLens.visible = false;
        ownSpill.visible = false;
        ownGroup.visible = false;
      }
    } else {
      ownLevel = 0;
      ownGroup.visible = false;
    }
  }

  function dispose() {
    clear();
    for (let i = 0; i < POOL_SIZE; i++) {
      pool[i].halo.material.dispose();
      pool[i].core.material.dispose();
    }
    remoteGroup.removeFromParent();
    barrelGeo.dispose();
    yokeGeo.dispose();
    housingMat.dispose();
    ownLensMat.dispose();
    ownSpillMat.dispose();
    ownMastMat.dispose();
  }

  return {
    sprites,
    get activeCount() {
      let n = 0;
      for (let i = 0; i < POOL_SIZE; i++) if (pool[i].core.visible) n++;
      return n;
    },
    get ownLit() { return ownGroup.visible && ownSpill.visible; },
    attachOwn,
    detachOwn,
    update,
    clear,
    dispose
  };
}
