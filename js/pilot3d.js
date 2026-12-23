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

/** The officer greets him at the rail for this long (s), then they walk aft (m/s). */
const GREET_S = 5, WALK_MS = 1.1;

const POSE = () => ({ arm: [0, 0], elbow: [0, 0], hip: [0, 0], knee: [0, 0], lift: 0, lean: 0, look: 0, spread: 0.08 });
const pose = POSE();

/**
 * A figure's joints (rad): 'climb' at `phase` (in steps of the ladder: at each whole step the other hand and
 * foot go up, one hand and the opposite foot always holding), 'walk' at `phase` (paces), 'greet' (an arm out)
 * or 'stand'. Index 0 is his left. A negative arm or hip swings forward.
 */
export function climbPose(name, phase = 0, out = POSE()) {
  const wave = (k) => { const f = ((phase + k) % 2 + 2) % 2; return f < 1 ? 1 - f : (f - 1) ** 2 * (3 - 2 * (f - 1)); };
  out.lift = 0; out.lean = 0; out.look = 0; out.spread = 0.08;
  for (let i = 0; i < 2; i++) {
    if (name === 'climb') {
      // `up` 1 as the limb has just taken its new hold, 0 as it is about to leave it: his weight goes up past it.
      const hand = wave(i), foot = wave(1 - i);
      out.arm[i] = -1.75 - 0.75 * hand;
      out.elbow[i] = -0.95 + 0.6 * hand;
      out.hip[i] = -0.45 - 0.85 * foot;
      out.knee[i] = 0.75 + 0.85 * foot;
      out.look = -0.35;
      out.spread = 0.04;
    } else if (name === 'walk') {
      const sw = Math.sin((phase + i) * Math.PI);
      out.arm[i] = 0.45 * sw;
      out.elbow[i] = -0.35;
      out.hip[i] = -0.45 * sw;
      out.knee[i] = 0.12 + 0.5 * Math.max(0, Math.sin((phase + i) * Math.PI + 1.9));
    } else {
      out.arm[i] = name === 'greet' && i === 1 ? -1.15 : 0.05;
      out.elbow[i] = name === 'greet' && i === 1 ? -0.35 : -0.18;
      out.hip[i] = 0;
      out.knee[i] = 0;
    }
  }
  return out;
}

/** The ladder and the pilot, for view3d: update() each frame (no allocation), dispose(). */
export function createPilotVisual(THREE, scene = null) {
  const rope = new THREE.MeshStandardMaterial({ color: 0xb9a27a, roughness: 0.95 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.85 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x5d6670, roughness: 0.6, metalness: 0.4 });
  const suit = new THREE.MeshStandardMaterial({ color: 0x1f2a36, roughness: 0.9 });
  const vest = new THREE.MeshStandardMaterial({ color: 0xf07a12, roughness: 0.7 });
  const helmet = new THREE.MeshStandardMaterial({ color: 0xe8d21c, roughness: 0.5 });
  const stepGeo = new THREE.BoxGeometry(0.115, 0.03, 1);
  const unitBox = new THREE.BoxGeometry(1, 1, 1);

  const ladder = new THREE.Group();
  ladder.name = 'pilot-ladder';
  let steps = null, ropes = [], extra = [];
  let lastRig = null, lastSpec = null, holder = null;

  // The pilot, and the officer who meets him at her rail: jointed at the shoulders, elbows, hips and knees.
  const trousers = new THREE.MeshStandardMaterial({ color: 0x2b3442, roughness: 0.9 });
  const skin = new THREE.MeshStandardMaterial({ color: 0xc98f6b, roughness: 0.8 });
  const boot = new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.85 });
  const tape = new THREE.MeshStandardMaterial({ color: 0xe9edf0, roughness: 0.4, emissive: 0x30343a });
  const white = new THREE.MeshStandardMaterial({ color: 0xeef1f3, roughness: 0.6 });
  const limbGeo = new THREE.CapsuleGeometry(0.5, 1, 4, 10), ballGeo = new THREE.SphereGeometry(0.5, 14, 10);
  const ringGeo = new THREE.TorusGeometry(0.3, 0.075, 8, 24);
  const pilotMan = person({ vest, hat: helmet, bag: true });
  const man = pilotMan.group;
  man.name = 'pilot';
  man.visible = false;
  const officer = person({ vest: null, hat: white, bag: false });
  officer.group.name = 'pilot-officer';
  officer.group.visible = false;
  // The lifebuoy with its light by the ladder (SOLAS V/23.7), on the rail.
  const buoy = new THREE.Mesh(ringGeo, vest);
  buoy.name = 'pilot-lifebuoy';
  buoy.visible = false;

  /** A figure 1.8 m tall, its feet at 0, facing +z; `pose(name, phase)` sets its limbs. */
  function person({ vest: jacketMat, hat, bag }) {
    const group = new THREE.Group();
    const part = (parent, geo, mat, x, y, z, w, h, d) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z); m.scale.set(w, h, d);
      parent.add(m);
      return m;
    };
    // (A capsule 1 across and 2 long over all: scaled to `len` over all and `w` thick.)
    const limb = (parent, mat, len, w) => part(parent, limbGeo, mat, 0, -len / 2, 0, w, len / 2 + w / 4, w);
    const joint = (parent, x, y, z) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; };
    const trunk = joint(group, 0, 0.92, 0);
    part(trunk, limbGeo, suit, 0, 0.27, 0, 0.36, 0.34, 0.24);
    part(trunk, ballGeo, trousers, 0, 0.02, 0, 0.35, 0.24, 0.25);
    if (jacketMat) {
      part(trunk, limbGeo, jacketMat, -0.1, 0.33, 0.1, 0.17, 0.21, 0.13);
      part(trunk, limbGeo, jacketMat, 0.1, 0.33, 0.1, 0.17, 0.21, 0.13);
      part(trunk, ballGeo, jacketMat, 0, 0.5, -0.06, 0.38, 0.17, 0.25);
      part(trunk, unitBox, tape, 0, 0.18, 0, 0.375, 0.035, 0.27);
    }
    if (bag) {
      part(trunk, unitBox, boot, 0, 0.28, -0.2, 0.3, 0.38, 0.15);
      part(trunk, unitBox, tape, 0, 0.3, -0.279, 0.24, 0.03, 0.005);
    }
    const head = joint(trunk, 0, 0.62, 0.01);
    part(head, limbGeo, skin, 0, -0.03, 0, 0.12, 0.09, 0.12);
    part(head, ballGeo, skin, 0, 0.12, 0.01, 0.19, 0.24, 0.21);
    part(head, ballGeo, hat, 0, 0.18, 0, 0.25, 0.21, 0.28);
    part(head, unitBox, hat, 0, 0.165, 0.13, 0.17, 0.018, 0.09);
    const arms = [1, -1].map((sx) => {
      const up = joint(trunk, sx * 0.21, 0.48, 0);
      limb(up, suit, 0.31, 0.11);
      const low = joint(up, 0, -0.28, 0);
      limb(low, suit, 0.28, 0.09);
      part(low, ballGeo, skin, 0, -0.29, 0, 0.08, 0.1, 0.08);
      return { up, low };
    });
    const legs = [1, -1].map((sx) => {
      const up = joint(trunk, sx * 0.095, 0.0, 0);
      limb(up, trousers, 0.48, 0.16);
      const low = joint(up, 0, -0.45, 0);
      limb(low, trousers, 0.46, 0.12);
      part(low, unitBox, boot, 0, -0.44, 0.05, 0.1, 0.09, 0.27);
      return { up, low };
    });
    return {
      group,
      pose(name, phase = 0) {
        climbPose(name, phase, pose);
        for (let i = 0; i < 2; i++) {
          arms[i].up.rotation.set(pose.arm[i], 0, (i ? -1 : 1) * pose.spread);
          arms[i].low.rotation.x = pose.elbow[i];
          legs[i].up.rotation.x = pose.hip[i];
          legs[i].low.rotation.x = pose.knee[i];
        }
        trunk.position.y = 0.92 + pose.lift;
        trunk.rotation.x = pose.lean;
        head.rotation.x = pose.look;
      }
    };
  }

  const at = { x: 0, y: 0, z: 0 };
  let lay = null;
  /** A figure (`who`'s group) in `parent`'s frame, facing `yaw`. */
  function put(who, parent, x, y, z, yaw) {
    const g = who.group;
    if (g.parent !== parent) parent.add(g);
    g.position.set(x, y, z);
    g.rotation.set(0, yaw, 0);
    g.visible = true;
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
      m4.compose(p.set(x, y, l.z), q, s.set(1, 1, wide ? L.spreaderM : L.widthM + 0.1));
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
    ladder, man, officer: officer.group,
    /** What the camera at the ladder looks at (her frame): the pilot at her side, else the ladder's foot; `side` ±1. */
    focus(out) {
      if (!lay || !ladder.visible) return null;
      const on = man.visible && man.parent === holder;
      out.side = Math.sign(lay.x || 1);
      out.x = lay.x; out.z = lay.deckZ; out.y = (on ? man.position.y : lay.foot) + 1;
      if (on && lay.combination) out.z = Math.max(lay.deckZ - 4, man.position.z);
      return out;
    },
    /**
     * Each frame: `pilot` the drill (session.pilot), `ownVisual` her visual (its holder her frame),
     * `boatVisual` the pilot boat's visual (or null), `spec` her particulars, `water` where the pilot is in
     * the sea (scene x, z) if he fell; `time` the run's (s).
     */
    update(pilot, ownVisual, boatVisual, spec, water = null, time = 0) {
      const rig = pilot?.rig ?? null;
      const h = ownVisual?.holder ?? null;
      if (h !== holder) { for (const o of [ladder, man, officer.group, buoy]) o.removeFromParent(); holder = h; lastRig = null; }
      if (!rig || !h) {
        ladder.visible = man.visible = officer.group.visible = buoy.visible = false;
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
      // The pilot: on the boat's foredeck until she is alongside; on the ladder as he climbs, a hand and the
      // other foot at a time (walking, once on the accommodation ladder); met at her rail by an officer, then
      // off along her deck to the bridge; in the water if he fell (`water` {x, z}, the scene's).
      const st = pilot.state, sgn = Math.sign(lay.x || 1), inboard = -sgn * Math.PI / 2;
      const met = st === 'aboard' ? Math.max(0, time - (pilot.aboardAt ?? time)) : 0;
      const walked = Math.max(0, met - GREET_S) * WALK_MS;
      if (st === 'alongside') {
        climberAt(lay, pilot.climb, at);
        const slant = lay.combination && at.y > lay.platform;
        pilotMan.pose(slant ? 'walk' : 'climb', slant ? (at.z - lay.z) / 0.5 : (at.y - lay.foot) / LADDER3D.stepM);
        put(pilotMan, h, at.x, at.y, at.z, slant ? 0 : inboard);
      } else if (st === 'aboard') {
        pilotMan.pose(walked > 0 ? 'walk' : 'greet', walked / 0.7);
        put(pilotMan, h, lay.x - sgn * 0.7, lay.top, lay.deckZ - walked, walked > 0 || met > 1 ? Math.PI : inboard);
      } else if (st === 'coming' && boatVisual?.holder && pilot.boat?.shown) {
        pilotMan.pose('stand');
        put(pilotMan, boatVisual.holder, 0, 1.4, (boatVisual.ship?.spec?.L ?? 17) * 0.28, 0);
      } else if (st === 'fell' && water && scene) {
        pilotMan.pose('greet');
        put(pilotMan, scene, water.x, -1.35, water.z, 0);
      } else {
        man.visible = false;
      }
      // The officer at the head of the ladder from its rigging until the pilot is on the bridge, and the lifebuoy.
      officer.group.visible = buoy.visible = st === 'coming' || st === 'alongside' || st === 'aboard';
      if (officer.group.visible) {
        officer.pose(walked > 0 ? 'walk' : st === 'aboard' ? 'greet' : 'stand', walked / 0.7 + 0.3);
        // By the ladder's after side, a step in from the rail: further inboard the cargo and its lashing bridges
        // overhang her side deck. He turns to the pilot, then leads him aft.
        const face = st === 'aboard' ? 0 : -inboard;
        put(officer, h, lay.x - sgn * 0.75, lay.top, lay.deckZ - 1.25 - walked, walked > 0 ? Math.PI : face);
        if (buoy.parent !== h) h.add(buoy);
        buoy.position.set(lay.x, lay.top + 0.65, lay.deckZ + 1.3);
        buoy.rotation.y = Math.PI / 2;
      }
    },
    dispose() {
      clear();
      for (const o of [ladder, man, officer.group, buoy]) o.removeFromParent();
      for (const g of [stepGeo, unitBox, limbGeo, ballGeo, ringGeo]) g.dispose();
      for (const m of [rope, wood, steel, suit, vest, helmet, trousers, skin, boot, tape, white]) m.dispose();
    }
  };
}
