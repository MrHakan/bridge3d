/* ──────────────────────────────────────────────────────────────────────────
   The pilot boarding drill in the 3D window (#132): the ladder the bridge
   rigged hanging on her side, and the pilot (on the boat's foredeck, on the
   ladder as he climbs). The drill itself is js/pilot.js.

   · ladderLayout() – where the ladder hangs in her own frame (DOM-free)
   · climberAt()    – where the pilot is on it for a climb of 0..1
   · createPilotVisual() – the meshes, built once per rig and placed per frame

   Her frame is her 3D holder's: x to port (starboard −x), y up from her
   waterline, z forward.
   ────────────────────────────────────────────────────────────────────────── */

import { freeboardM, PILOT_GUIDE } from './pilot.js';

/** The ladder's measures (m): its steps' spacing (SOLAS: 310 mm to 350 mm), a spreader every fifth. */
export const LADDER3D = Object.freeze({
  stepM: 0.33, spreaderEvery: 5, widthM: 0.48, spreaderM: 1.8,
  /** Where along her it hangs: this share of her length aft of midships (in the parallel body). */
  aftFrac: 0.06,
  /** A combination arrangement's lower platform: at least this high (m) above the water, and this far
   *  below her deck at the most. */
  platformMinM: 5, platformBelowDeckM: 2,
  /** The pilot: his height (m) and how far off the ladder (m) he stands on it. */
  manM: 1.8, offM: 0.35
});

/**
 * Where a rigged ladder hangs in her frame: {x, z, top, foot, combination, platform, steps}. `top` her deck
 * edge (her freeboard), `foot` its foot above the water; a combination arrangement's accommodation ladder
 * runs from her deck at `deckZ` down to the platform at (`x`, `platform`, `z`), the pilot ladder from the
 * platform down to the foot. `steps` the heights of the pilot ladder's steps, from the foot up.
 */
export function ladderLayout(spec, rig) {
  const L = LADDER3D, side = rig.side >= 0 ? 1 : -1;
  const top = freeboardM(spec), foot = Math.min(rig.heightM, top - 0.5);
  const x = -side * (spec.B ?? spec.L * 0.16) / 2, z = -spec.L * L.aftFrac;
  const combination = rig.arrangement === 'combination';
  const platform = combination ? Math.max(L.platformMinM, Math.min(top - L.platformBelowDeckM, foot + PILOT_GUIDE.ladderMaxM)) : null;
  const upTo = combination ? platform + 0.9 : top;
  const steps = [];
  for (let y = foot; y <= upTo + 1e-6; y += L.stepM) steps.push(y);
  // The accommodation ladder slants forward from the platform up to her deck, about 45°.
  const deckZ = combination ? z + (top - platform) : z;
  return { side, x, z, top, foot, combination, platform, upTo, deckZ, steps };
}

/**
 * Where the pilot is (her frame) for a climb of 0..1 up a ladder laid out by ladderLayout: up the pilot
 * ladder, then (a combination) from the platform up the accommodation ladder. Writes `out` {x, y, z}.
 */
export function climberAt(lay, climb, at = { x: 0, y: 0, z: 0 }) {
  const c = Math.max(0, Math.min(1, climb));
  const out = Math.sign(lay.x || 1), off = lay.x + out * LADDER3D.offM;
  if (!lay.combination) {
    at.x = off; at.z = lay.z; at.y = lay.foot + c * (lay.top - lay.foot);
    return at;
  }
  const up = lay.platform - lay.foot, slant = Math.hypot(lay.top - lay.platform, lay.deckZ - lay.z);
  const k = c * (up + slant);
  if (k <= up) { at.x = off; at.z = lay.z; at.y = lay.foot + k; return at; }
  const f = (k - up) / slant;
  at.x = lay.x + out * 0.65;   // on the accommodation ladder, along her side
  at.z = lay.z + f * (lay.deckZ - lay.z);
  at.y = lay.platform + f * (lay.top - lay.platform);
  return at;
}

/** The ladder and the pilot, for view3d: update() each frame (no allocation), dispose(). */
export function createPilotVisual(THREE, scene = null) {
  const rope = new THREE.MeshStandardMaterial({ color: 0xb9a27a, roughness: 0.95 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.85 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x5d6670, roughness: 0.6, metalness: 0.4 });
  const suit = new THREE.MeshStandardMaterial({ color: 0x1f2a36, roughness: 0.9 });
  const vest = new THREE.MeshStandardMaterial({ color: 0xf07a12, roughness: 0.7 });
  const helmet = new THREE.MeshStandardMaterial({ color: 0xe8d21c, roughness: 0.5 });
  const stepGeo = new THREE.BoxGeometry(1, 0.03, 0.115);
  const unitBox = new THREE.BoxGeometry(1, 1, 1);

  const ladder = new THREE.Group();
  ladder.name = 'pilot-ladder';
  let steps = null, ropes = [], extra = [];
  let lastRig = null, lastSpec = null, holder = null;

  // The pilot: legs and body, his lifejacket, his helmet; about 1.8 m.
  const man = new THREE.Group();
  man.name = 'pilot';
  const legs = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.15, 0.9, 8), suit);
  legs.position.y = 0.45;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.21, 0.19, 0.62, 8), suit);
  body.position.y = 1.2;
  const jacket = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.42, 0.34), vest);
  jacket.position.y = 1.28;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), helmet);
  head.position.y = 1.67;
  man.add(legs, body, jacket, head);
  man.visible = false;

  const at = { x: 0, y: 0, z: 0 };
  let lay = null;
  /** Him, in `parent`'s frame, facing `yaw`. */
  function put(parent, x, y, z, yaw) {
    if (man.parent !== parent) parent.add(man);
    man.position.set(x, y, z);
    man.rotation.set(0, yaw, 0);
    man.visible = true;
  }

  function clear() {
    for (const m of [steps, ...ropes, ...extra]) if (m) { m.removeFromParent(); if (m.isInstancedMesh) m.dispose(); }
    steps = null; ropes = []; extra = [];
  }

  function bar(mat, x0, y0, z0, x1, y1, z1, w, d) {
    const m = new THREE.Mesh(unitBox, mat);
    const len = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
    m.scale.set(w, len, d);
    m.rotation.x = Math.atan2(z1 - z0, y1 - y0);
    ladder.add(m);
    return m;
  }

  /** Builds the ladder for a layout (once per rig). */
  function build(l) {
    clear();
    const L = LADDER3D, sgn = Math.sign(l.x || 1), x = l.x + sgn * 0.06;
    const half = L.widthM / 2;
    steps = new THREE.InstancedMesh(stepGeo, wood, l.steps.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    l.steps.forEach((y, i) => {
      const wide = i > 0 && i % L.spreaderEvery === 0;
      m4.compose(p.set(x, y, l.z), q, s.set(wide ? L.spreaderM : L.widthM + 0.1, 1, 1));
      steps.setMatrixAt(i, m4);
    });
    steps.instanceMatrix.needsUpdate = true;
    ladder.add(steps);
    // Its two side ropes, each side, from the foot to where it is made fast.
    const topY = l.combination ? l.upTo : l.top + 0.9;
    ropes = [bar(rope, x, l.foot - 0.2, l.z + half, x, topY, l.z + half, 0.03, 0.03),
      bar(rope, x, l.foot - 0.2, l.z - half, x, topY, l.z - half, 0.03, 0.03)];
    if (l.combination) {
      // The accommodation ladder from her deck down to the platform, its handrails, and the platform.
      const ax = l.x + sgn * 0.65;
      extra.push(bar(steel, ax, l.platform, l.z, ax, l.top, l.deckZ, 0.75, 0.12));
      extra.push(bar(steel, ax + 0.4 * sgn, l.platform + 1, l.z, ax + 0.4 * sgn, l.top + 1, l.deckZ, 0.03, 0.03));
      const plat = new THREE.Mesh(unitBox, steel);
      plat.position.set(ax, l.platform - 0.06, l.z - 0.35);
      plat.scale.set(1.1, 0.12, 1.2);
      ladder.add(plat);
      extra.push(plat);
    } else {
      // Her stanchions at the deck edge, where he steps aboard.
      for (const dz of [-0.55, 0.55]) extra.push(bar(steel, l.x, l.top, l.z + dz, l.x, l.top + 1.2, l.z + dz, 0.04, 0.04));
    }
  }

  return {
    ladder, man,
    /**
     * Each frame: `pilot` the drill (session.pilot), `ownVisual` her visual (its holder her frame),
     * `boatVisual` the pilot boat's visual (or null), `spec` her particulars, `water` where the pilot is in
     * the sea (scene x, z) if he fell.
     */
    update(pilot, ownVisual, boatVisual, spec, water = null) {
      const rig = pilot?.rig ?? null;
      const h = ownVisual?.holder ?? null;
      if (h !== holder) { ladder.removeFromParent(); man.removeFromParent(); holder = h; lastRig = null; }
      if (!rig || !h) {
        ladder.visible = false; man.visible = false;
        return;
      }
      // Built again only when the ladder is rigged afresh (a new rig object) or her particulars change.
      if (rig !== lastRig || spec !== lastSpec) {
        lastRig = rig; lastSpec = spec;
        lay = ladderLayout(spec, rig);
        build(lay);
        if (!ladder.parent) h.add(ladder);
      }
      ladder.visible = true;
      // The pilot: on the boat's foredeck until she is alongside; on the ladder as he climbs; at her rail
      // once aboard (on his way to the bridge); in the water if he fell (`water` {x, z}, the scene's).
      const st = pilot.state;
      if (st === 'alongside') {
        climberAt(lay, pilot.climb, at);
        put(h, at.x, at.y, at.z, lay.side > 0 ? Math.PI / 2 : -Math.PI / 2);
      } else if (st === 'aboard') {
        put(h, lay.x - Math.sign(lay.x || 1) * 1.2, lay.top, lay.combination ? lay.deckZ : lay.z, 0);
      } else if (st === 'coming' && boatVisual?.holder && pilot.boat?.shown) {
        put(boatVisual.holder, 0, 1.4, (boatVisual.ship?.spec?.L ?? 17) * 0.28, 0);
      } else if (st === 'fell' && water && scene) {
        put(scene, water.x, -1.35, water.z, 0);
      } else {
        man.visible = false;
      }
    },
    dispose() {
      clear();
      ladder.removeFromParent(); man.removeFromParent();
      for (const g of [stepGeo, unitBox, legs.geometry, body.geometry, jacket.geometry, head.geometry]) g.dispose();
      for (const m of [rope, wood, steel, suit, vest, helmet]) m.dispose();
    }
  };
}
