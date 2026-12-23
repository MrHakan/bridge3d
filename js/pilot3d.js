/* ──────────────────────────────────────────────────────────────────────────
   The pilot boarding drill in the 3D window (#132): the ladder the bridge
   rigged hanging on her side, and the pilot (on the boat's foredeck, on the
   ladder as he climbs, over her side and off along the deck). The drill itself
   is js/pilot.js; the people are js/people3d.js.

   · ladderLayout() – where the ladder hangs in her own frame (DOM-free)
   · climberAt()    – where the pilot is on it for a climb of 0..1
   · createPilotVisual() – the meshes, built once per rig and placed per frame

   Her frame is her 3D holder's: x to port (starboard −x), y up from her
   waterline, z forward.
   ────────────────────────────────────────────────────────────────────────── */

import { freeboardM, PILOT_GUIDE } from './pilot.js';
import { PILOT_GATE } from './yard/kit.js';
import { createPeople, standPose, walkPose, shakePose, ladderPose, boardPose, floatPose, mixPose, newPose, setOff, BOARD_S, BOARD_IN_M } from './people3d.js';

/** The ladder's measures (m): its steps' spacing (SOLAS: 310 mm to 350 mm), a spreader every fifth. */
export const LADDER3D = Object.freeze({
  stepM: 0.33, spreaderEvery: 5, widthM: 0.48, spreaderM: 1.8,
  /** Its lowest steps are of rubber (at least four, ISO 799). */
  rubberSteps: 4,
  /** Where along her it hangs: this share of her length aft of midships (in the parallel body), by the gate in her rail. */
  aftFrac: PILOT_GATE.aft,
  /** How far off her side its steps are, and how far off them the pilot's weight. */
  outM: 0.12, offM: 0.4,
  /** The stanchions at its head (ISO 799 and SOLAS V/23: 0.7 to 0.8 m apart, 1.2 m high), this far in from the deck edge. */
  stanchionM: 0.38, stanchionHighM: 1.2, stanchionInM: 0.12,
  /** A combination arrangement's lower platform: at least this high (m) above the water, and this far
   *  below her deck at the most; how far ahead of the pilot ladder it begins, and its length. */
  platformMinM: 5, platformBelowDeckM: 2, platformAheadM: 0.45, platformM: 1,
  /** The accommodation ladder's middle, off her side. */
  gangwayM: 0.62
});

/**
 * Where a rigged ladder hangs in her frame: {x, z, top, foot, combination, platform, steps}. `top` her deck
 * edge (her freeboard), `foot` its foot above the water; a combination arrangement's accommodation ladder
 * runs from her deck at `deckZ` down to the platform by (`x`, `platform`, `z`), the pilot ladder past the
 * platform down to the foot. `steps` the heights of the pilot ladder's steps, from the foot up. `deckM` the height
 * of her deck as she is drawn (her hull is drawn at one draught, whatever her loading), else her freeboard.
 */
export function ladderLayout(spec, rig, deckM = freeboardM(spec)) {
  const L = LADDER3D, side = rig.side >= 0 ? 1 : -1;
  const top = deckM, foot = Math.min(rig.heightM, top - 0.5);
  const x = -side * (spec.B ?? spec.L * 0.16) / 2, gateZ = -spec.L * L.aftFrac;
  const combination = rig.arrangement === 'combination';
  const platform = combination ? Math.max(L.platformMinM, Math.min(top - L.platformBelowDeckM, foot + PILOT_GUIDE.ladderMaxM)) : null;
  const upTo = combination ? platform + 0.9 : top;
  const steps = [];
  for (let y = foot; y <= upTo + 1e-6; y += L.stepM) steps.push(y);
  // The accommodation ladder slants forward from the platform up to her deck, about 45°, to the gate in her rail; the
  // pilot ladder hangs that much further aft.
  const z = combination ? gateZ - (top - platform) - L.platformM - L.platformAheadM : gateZ;
  const stairZ = combination ? z + L.platformAheadM + L.platformM : z;
  const deckZ = combination ? stairZ + (top - platform) : z;
  return { side, x, z, top, foot, combination, platform, upTo, stairZ, deckZ, steps };
}

/**
 * Where the pilot is (her frame) for a climb of 0..1 up a ladder laid out by ladderLayout: up the pilot
 * ladder, then (a combination) over the platform and up the accommodation ladder. Writes `out` {x, y, z}
 * and `leg`: 0 on the pilot ladder, 1 stepping over to the platform (`k` 0..1), 2 walking (`k` metres along).
 */
export function climberAt(lay, climb, at = { x: 0, y: 0, z: 0 }) {
  const c = Math.max(0, Math.min(1, climb)), L = LADDER3D;
  const out = Math.sign(lay.x || 1), off = lay.x + out * (L.outM + L.offM);
  at.leg = 0; at.k = 0;
  if (!lay.combination) {
    at.x = off; at.z = lay.z; at.y = lay.foot + c * (lay.top - lay.foot);
    return at;
  }
  const up = lay.platform - lay.foot, over = L.platformAheadM + 0.25, flat = lay.stairZ - lay.z - over, slant = Math.hypot(lay.top - lay.platform, lay.deckZ - lay.stairZ);
  let k = c * (up + over + flat + slant);
  if (k <= up) { at.x = off; at.z = lay.z; at.y = lay.foot + k; return at; }
  k -= up;
  const stand = lay.x + out * L.gangwayM;
  if (k <= over) { const f = k / over; at.leg = 1; at.k = f; at.x = off + (stand - off) * f; at.z = lay.z + k; at.y = lay.platform; return at; }
  k -= over;
  at.leg = 2; at.k = k; at.x = stand;   // on the accommodation ladder, along her side
  if (k <= flat) { at.z = lay.z + over + k; at.y = lay.platform; return at; }
  const f = (k - flat) / slant;
  at.z = lay.stairZ + f * (lay.deckZ - lay.stairZ);
  at.y = lay.platform + f * (lay.top - lay.platform);
  return at;
}

/** Once aboard (s): he has stepped over her side, turned to the officer, shaken hands; the officer turns and leads, he follows (m/s). */
const TURN_S = 1, SHAKE_S = 2.6, LEAD_S = BOARD_S + TURN_S + SHAKE_S, FOLLOW_S = 0.9, WALK_MS = 1.15;
/** How far apart they stand to shake hands (m), and how far in from her side the officer waits. */
const APART_M = 0.96, OFFICER_IN_M = 0.8;
const smooth = (a, b, v) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** The ladder and the pilot, for view3d: update() each frame, dispose(). `lite` for Lite FX's plainer people. */
export function createPilotVisual(THREE, scene = null, { lite = false } = {}) {
  const std = (color, roughness, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const rope = std(0xb9a27a, 0.95), wood = std(0xffffff, 0.8), steel = std(0x7d868f, 0.5, 0.45), grey = std(0x9aa3a8, 0.6, 0.2), vest = std(0xd8480f, 0.65), tape = std(0xd9dde0, 0.4);
  const mats = [rope, wood, steel, grey, vest, tape];
  const unitBox = new THREE.BoxGeometry(1, 1, 1), round = new THREE.CylinderGeometry(0.5, 0.5, 1, lite ? 6 : 10);
  const ringGeo = new THREE.TorusGeometry(0.29, 0.075, lite ? 6 : 12, lite ? 18 : 36), bandGeo = new THREE.TorusGeometry(0.29, 0.0775, lite ? 6 : 12, 5, 0.36);
  const geos = [unitBox, round, ringGeo, bandGeo];

  const ladder = new THREE.Group();
  ladder.name = 'pilot-ladder';
  let steps = null, extra = [];
  let lastRig = null, lastSpec = null, lastDeck = null, holder = null, opened = null;

  const people = createPeople(THREE, { lite });
  const pilotMan = people.figure('pilot'), officer = people.figure('officer');
  const man = pilotMan.group;
  man.name = 'pilot';
  man.visible = false;
  officer.group.name = 'pilot-officer';
  officer.group.visible = false;
  // The lifebuoy with its light by the ladder (SOLAS V/23.7), on the rail.
  const buoy = new THREE.Group();
  buoy.name = 'pilot-lifebuoy';
  buoy.visible = false;
  buoy.add(new THREE.Mesh(ringGeo, vest));
  for (let i = 0; i < 4; i++) { const b = new THREE.Mesh(bandGeo, tape); b.rotation.z = i * Math.PI / 2 + 0.6; buoy.add(b); }

  const at = { x: 0, y: 0, z: 0 }, off = {}, mixed = newPose(), other = newPose(), eyeAt = new THREE.Vector3();
  let lay = null, eye = null, shown = 0;
  /** A figure in `parent`'s frame, facing `yaw`. */
  function put(who, parent, x, y, z, yaw) {
    const g = who.group;
    if (g.parent !== parent) parent.add(g);
    g.position.set(x, y, z);
    g.rotation.set(0, yaw, 0);
    g.visible = true;
    who.apply(eye ? parent.localToWorld(eyeAt.set(x, y + 1, z)).distanceTo(eye) : 0);
  }

  function clear() {
    for (const m of [steps, ...extra]) if (m) { m.removeFromParent(); if (m.isInstancedMesh) m.dispose(); }
    steps = null; extra = [];
  }

  const from = new THREE.Vector3(), to = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
  /** A bar from one point to another, w × d across it (round with no `d`). */
  function bar(mat, a, b, w, d = null) {
    const m = new THREE.Mesh(d === null ? round : unitBox, mat);
    from.fromArray(a); to.fromArray(b).sub(from);
    const len = to.length();
    m.position.copy(from).addScaledVector(to, 0.5);
    m.scale.set(w, len, d ?? w);
    m.quaternion.setFromUnitVectors(up, to.divideScalar(len));
    ladder.add(m);
    extra.push(m);
    return m;
  }

  /** Builds the ladder for a layout (once per rig). */
  function build(l) {
    clear();
    const L = LADDER3D, sgn = Math.sign(l.x || 1), x = l.x + sgn * L.outM, half = L.widthM / 2;
    steps = new THREE.InstancedMesh(unitBox, wood, l.steps.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), c = new THREE.Color();
    l.steps.forEach((y, i) => {
      const wide = i > 0 && i % L.spreaderEvery === 0, rubber = i < L.rubberSteps;
      m4.compose(p.set(x, y, l.z), q, s.set(0.115, rubber ? 0.04 : 0.028, wide ? L.spreaderM : L.widthM + 0.09));
      steps.setMatrixAt(i, m4);
      // Weathered ash, no two quite alike; the lowest of rubber.
      const w = 0.86 + 0.14 * Math.abs(Math.sin(i * 12.9898));
      steps.setColorAt(i, rubber ? c.setHex(0x24211f) : c.setHex(wide ? 0xa9733c : 0x95622f).multiplyScalar(w));
    });
    steps.instanceMatrix.needsUpdate = true;
    ladder.add(steps);
    // Its side ropes, two a side with the steps between them, and the chocks that hold each step level.
    const headY = l.combination ? l.upTo + 0.3 : l.top;
    for (const e of [1, -1]) for (const d of [-0.026, 0.026]) bar(rope, [x + d, l.foot - 0.12, l.z + e * half], [x + d, headY + (l.combination ? 0 : 0.012), l.z + e * half], 0.02);
    const chocks = new THREE.InstancedMesh(unitBox, rope, l.steps.length * 2);
    l.steps.forEach((y, i) => [1, -1].forEach((e, j) => { m4.compose(p.set(x, y - 0.045, l.z + e * half), q, s.set(0.07, 0.05, 0.028)); chocks.setMatrixAt(i * 2 + j, m4); }));
    ladder.add(chocks); extra.push(chocks);
    if (l.combination) gangway(l, sgn);
    else {
      // Over the deck edge and in to the strong points on her deck; her stanchions either side of where he steps aboard.
      const edge = l.x + sgn * 0.01, inn = l.x - sgn * 0.52;
      for (const e of [1, -1]) {
        for (const d of [-0.026, 0.026]) bar(rope, [edge + sgn * (L.outM - 0.01), l.top + 0.012, l.z + e * half + d], [inn, l.top + 0.02, l.z + e * half + d], 0.02);
        bar(steel, [inn - sgn * 0.06, l.top, l.z + e * half], [inn - sgn * 0.06, l.top + 0.05, l.z + e * half], 0.09);
        const sx = l.x - sgn * L.stanchionInM, sz = l.z + e * L.stanchionM;
        bar(steel, [sx, l.top, sz], [sx, l.top + L.stanchionHighM, sz], 0.036);
        bar(steel, [sx, l.top, sz], [sx, l.top + 0.02, sz], 0.15);
        bar(steel, [sx, l.top + 0.62, sz], [sx - sgn * 0.3, l.top + 0.01, sz + e * 0.02], 0.02);
      }
    }
  }

  /** A combination's accommodation ladder: the platform and its rail, the stair up to her deck, its handrails, the wires that hold it. */
  function gangway(l, sgn) {
    const L = LADDER3D, x = l.x + sgn * L.gangwayM, w = 0.34, z0 = l.z + L.platformAheadM, z1 = l.stairZ, rise = l.top - l.platform, run = l.deckZ - z1;
    bar(grey, [x, l.platform - 0.05, z0], [x, l.platform - 0.05, z1 + 0.1], 2 * w + 0.12, 0.07);
    for (const e of [1, -1]) {
      const sx = x + e * w;
      bar(grey, [sx, l.platform - 0.06, z1], [sx, l.top - 0.06, l.deckZ], 0.045, 0.2);
      // Rails on both sides of the stair; the platform's only outboard, open to the pilot ladder.
      for (const h of [0.55, 1.05]) bar(steel, [sx, l.platform + h, z1], [sx, l.top + h, l.deckZ], 0.034);
      const posts = Math.max(2, Math.round(run / 1.4));
      for (let i = 0; i <= posts; i++) { const f = i / posts; bar(steel, [sx, l.platform + rise * f, z1 + run * f], [sx, l.platform + rise * f + 1.05, z1 + run * f], 0.03); }
      if (e === sgn) { for (const h of [0.55, 1.05]) bar(steel, [sx, l.platform + h, z0 + 0.1], [sx, l.platform + h, z1], 0.034); bar(steel, [sx, l.platform, z0 + 0.1], [sx, l.platform + 1.05, z0 + 0.1], 0.034); }
      bar(steel, [sx, l.platform + 1.05, z1], [l.x + sgn * 0.3, l.top + 2.4, z1 + 0.6], 0.018);
    }
    const n = Math.max(2, Math.round(rise / 0.25)), treads = new THREE.InstancedMesh(unitBox, grey, n), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(2 * w, 0.03, 0.24), p = new THREE.Vector3();
    for (let i = 0; i < n; i++) treads.setMatrixAt(i, m4.compose(p.set(x, l.platform + rise * (i + 1) / n - 0.015, z1 + run * (i + 0.6) / n), q, s));
    ladder.add(treads); extra.push(treads);
  }

  /** What the ladder is to the man on it, in his own frame. */
  const rung = () => ({ z: LADDER3D.offM, out: LADDER3D.outM, half: LADDER3D.widthM / 2, step: LADDER3D.stepM, rail: LADDER3D.stanchionM, inboard: LADDER3D.stanchionInM, top: lay.combination ? 1e3 : lay.top - lay.foot });
  let on = null;

  /** The two of them once he is aboard, `met` seconds since the head of the ladder. */
  function aboard(h, met, sgn, inboard, time) {
    const x = lay.x - sgn * BOARD_IN_M, still = Math.min(time, 1e6);
    if (met < BOARD_S && lay.combination) {
      // Off the head of the accommodation ladder and in through the gate, a walk.
      const wide = LADDER3D.gangwayM + BOARD_IN_M, k = smooth(0.1, 0.9, met / BOARD_S), go = Math.min(smooth(0, 0.2, k), 1 - smooth(0.8, 1, k));
      standPose(pilotMan.pose, still); walkPose(other, wide * k);
      mixPose(pilotMan.pose, other, go, mixed); pilotMan.pose.set(mixed);
      put(pilotMan, h, lay.x + sgn * (LADDER3D.gangwayM - wide * k), lay.top, lay.deckZ, inboard * smooth(0, 0.3, met / BOARD_S));
      return x;
    }
    if (met < BOARD_S) {
      boardPose(pilotMan.pose, on, met / BOARD_S, on.z + on.out + BOARD_IN_M, still);
      put(pilotMan, h, lay.x + sgn * (LADDER3D.outM + LADDER3D.offM), lay.top, lay.deckZ, inboard);
    } else {
      const turn = smooth(BOARD_S, BOARD_S + TURN_S, met), go = setOff(met - LEAD_S - FOLLOW_S, WALK_MS, off);
      const shake = smooth(BOARD_S + TURN_S * 0.7, BOARD_S + TURN_S + 0.6, met) * (1 - smooth(LEAD_S - 0.6, LEAD_S, met));
      shakePose(pilotMan.pose, still, APART_M, shake);
      if (go.k > 0) { walkPose(other, go.s); mixPose(pilotMan.pose, other, go.k, mixed); pilotMan.pose.set(mixed); } else step(pilotMan.pose, turn);
      put(pilotMan, h, x, lay.top, lay.deckZ - go.s, inboard + (sgn > 0 ? -1 : 1) * turn * Math.PI / 2);
    }
    return x;
  }
  /** Turning on the spot, a foot at a time. */
  function step(P, k) { if (k > 0 && k < 1) for (let i = 0; i < 2; i++) P[33 + i * 5] += 0.05 * Math.sin(Math.PI * Math.max(0, Math.min(1, k * 2 - i))); }

  return {
    ladder, man, officer: officer.group,
    /** What the camera at the ladder looks at (her frame): the pilot at her side, else the ladder's foot; `side` ±1. */
    focus(out) {
      if (!lay || !ladder.visible) return null;
      const here = man.visible && man.parent === holder;
      out.side = Math.sign(lay.x || 1);
      out.x = lay.x; out.z = lay.deckZ; out.y = (here ? man.position.y : lay.foot) + 1;
      if (here && lay.combination) out.z = Math.max(lay.deckZ - 4, man.position.z);
      return out;
    },
    /**
     * Each frame: `pilot` the drill (session.pilot), `ownVisual` her visual (its holder her frame),
     * `boatVisual` the pilot boat's visual (or null), `spec` her particulars, `water` where the pilot is in
     * the sea (scene x, z) if he fell; `time` the picture's (s of the run) and `lag` how far that is behind the
     * drill's last step (the ships are drawn between two steps, and he with them); `viewer` the eye (scene).
     */
    update(pilot, ownVisual, boatVisual, spec, water = null, time = 0, lag = 0, viewer = null) {
      eye = viewer;
      people.work();
      const rig = pilot?.rig ?? null;
      const h = ownVisual?.holder ?? null;
      if (h !== holder) { for (const o of [ladder, man, officer.group, buoy]) o.removeFromParent(); holder = h; lastRig = null; }
      const hull = ownVisual?.model ?? null;
      if (opened && opened !== hull) { opened.userData.gate = 0; opened = null; }
      if (!rig || !h) {
        if (opened) { opened.userData.gate = 0; opened = null; }
        ladder.visible = man.visible = officer.group.visible = buoy.visible = false;
        return;
      }
      // Built again only when the ladder is rigged afresh (a new rig object), or her particulars or her hull change.
      const deck = hull?.userData.deckM ?? null;
      if (rig !== lastRig || spec !== lastSpec || deck !== lastDeck) {
        lastRig = rig; lastSpec = spec; lastDeck = deck;
        lay = ladderLayout(spec, rig, deck ?? undefined);
        build(lay);
        on = rung();
        if (!ladder.parent) h.add(ladder);
      }
      ladder.visible = true;
      const st = pilot.state, sgn = Math.sign(lay.x || 1), inboard = -sgn * Math.PI / 2;
      // The gate in her rail open at the ladder's head.
      if (hull) { hull.userData.gate = sgn; opened = hull; }
      // The pilot: on the boat's foredeck until she is alongside; on the ladder as he climbs, a hand and the
      // other foot at a time (walking, once on the accommodation ladder); over her side between the stanchions,
      // met by an officer, then off along her deck to the bridge; in the water if he fell (`water`).
      const met = st === 'aboard' ? time - (pilot.aboardAt ?? time) : 0;
      const climbing = st === 'alongside' || st === 'aboard' && met < 0;
      if (climbing) {
        // (The drill's last step ends at her deck, part of a step short: he does not go back for it.)
        const c = shown = st === 'aboard' ? Math.max(shown, 1 + met / PILOT_GUIDE.climbS) : pilot.climb - lag / PILOT_GUIDE.climbS;
        climberAt(lay, c, at);
        let yaw = inboard;
        if (at.leg < 2) ladderPose(pilotMan.pose, on, at.y - lay.foot);
        if (at.leg > 0) {
          const stair = at.y > lay.platform + 1e-4 ? (lay.top - lay.platform) / (lay.deckZ - lay.stairZ) : 0;
          walkPose(other, at.leg === 1 ? 0 : at.z - lay.z, { pace: 0.36, rise: stair });
          const w = at.leg === 1 ? smooth(0, 1, at.k) : 1;
          mixPose(pilotMan.pose, other, w, mixed); pilotMan.pose.set(mixed);
          yaw = inboard * (1 - w);
        }
        put(pilotMan, h, at.x, at.y, at.z, yaw);
      } else if (st === 'aboard') {
        aboard(h, met, sgn, inboard, time);
      } else if (st === 'coming' && boatVisual?.holder && pilot.boat?.shown) {
        standPose(pilotMan.pose, time, { turn: 0.25 * sgn });
        put(pilotMan, boatVisual.holder, 0, 1.4, (boatVisual.ship?.spec?.L ?? 17) * 0.28, 0);
      } else if (st === 'fell' && water && scene) {
        floatPose(pilotMan.pose, time, smooth(0.55, 0.65, (time * 0.16) % 1) * (1 - smooth(0.85, 0.95, (time * 0.16) % 1)));
        put(pilotMan, scene, water.x, -1.35, water.z, 0);
      } else {
        man.visible = false;
      }
      // The officer at the head of the ladder from its rigging until the pilot is on the bridge, and the lifebuoy.
      officer.group.visible = buoy.visible = st === 'coming' || st === 'alongside' || st === 'aboard';
      if (officer.group.visible) {
        // By the ladder's after side, a step in from the rail: further inboard the cargo and its lashing bridges
        // overhang her side deck. He watches the pilot up, turns to him, shakes hands, then leads him aft.
        const wait = -inboard * 0.62, go = setOff(met - LEAD_S - TURN_S * 0.6, WALK_MS, off), shake = smooth(BOARD_S + TURN_S * 0.7, BOARD_S + TURN_S + 0.6, met) * (1 - smooth(LEAD_S - 0.6, LEAD_S, met));
        const turn = smooth(0.4, 1.6, met), away = smooth(LEAD_S - 0.2, LEAD_S + TURN_S, met);
        const low = climbing ? Math.max(0, lay.top - man.position.y) : 0, look = climbing ? Math.min(0.6, low * 0.22) + 0.12 : 0.05;
        shakePose(officer.pose, time + 2.3, APART_M, shake, look);
        if (go.k > 0) { walkPose(other, go.s); mixPose(officer.pose, other, go.k, mixed); officer.pose.set(mixed); } else step(officer.pose, turn < 1 ? turn : away);
        const x = lay.x - sgn * (OFFICER_IN_M + (BOARD_IN_M - OFFICER_IN_M) * turn);
        put(officer, h, x, lay.top, lay.deckZ - APART_M - 0.3 * (1 - turn) - go.s, wait * (1 - turn) + sgn * away * Math.PI);
        if (buoy.parent !== h) h.add(buoy);
        buoy.position.set(lay.x - sgn * 0.07, lay.top + 0.68, lay.deckZ + 1.35);
        buoy.rotation.y = Math.PI / 2;
      }
    },
    dispose() {
      if (opened) opened.userData.gate = 0;
      clear();
      for (const o of [ladder, man, officer.group, buoy]) o.removeFromParent();
      people.dispose();
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
    }
  };
}
