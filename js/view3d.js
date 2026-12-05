/* ==========================================================================
   Bridge 3D — 3D bridge view
   --------------------------------------------------------------------------
   The out-of-the-window view from own ship's bridge, on colreg3d's render
   engine (scene.js), world builder (sim-world.js), hull models and the
   COLREG light configurations. Ship poses are drawn between the last two
   simulation steps so motion is smooth at any frame rate.

   Scene frame (see js/colreg/scene.js): x = −east, y = up, z = north.
   ========================================================================== */

import { initScene } from './colreg/scene.js';
import { buildWorld } from './colreg/sim-world.js';
import { buildAids } from './aids3d.js';
import { createShipMaterials, buildShip } from './colreg/ship-models.js';
import { makeGlowTexture, LIGHT_COLOURS } from './colreg/lights.js';
import { mountLights, lightRangeNm, NM, KN } from './colreg/sim-core.js';
import { visibilityAt, bearingOfLocal, angleDelta, norm360 } from './colreg/navigation.js';
import { STEP } from './sim.js';

const RAD = Math.PI / 180;
const DEFAULT_FOV = 42;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

export const LOOK_LIMITS = Object.freeze({ pitchMin: -25, pitchMax: 20, fovMin: 6, fovMax: 75, binocular: 9 });

/**
 * @param {{host: HTMLElement, entries: object[], lite?: boolean}} opts
 */
export async function createView3d({ host, entries, lite = false }) {
  const scene = await initScene({ host, prefs: { perf: lite ? 'lite' : 'full' } });
  if (!scene || scene.pending) {
    return { failed: true, setSession() {}, setVisible() {}, setDaylight() {}, setConditions() {}, look: { yaw: 0, pitch: 0, fov: DEFAULT_FOV }, dispose() {} };
  }
  const { THREE, camera, renderer } = scene;
  scene.vesselAnchor.visible = false;
  scene.targetAnchor.visible = false;
  scene.setRangeProfile('voyage');
  scene.setControlsDriven(false);

  const entryById = new Map(entries.map((e) => [e.id, e]));
  const glowTexture = makeGlowTexture(THREE);
  const materials = createShipMaterials(THREE);
  const shapeMat = new THREE.MeshStandardMaterial({ color: 0x0c0e11, roughness: 0.92 });
  const shapeGeo = { ball: new THREE.SphereGeometry(0.5, 14, 10), cone: new THREE.ConeGeometry(0.5, 1, 14), cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 14) };
  const root = new THREE.Group();
  root.name = 'bridge3d';
  scene.scene.add(root);

  const look = { yaw: 0, pitch: -1.5, fov: 48 };
  const visuals = new Map();
  const tmp = new THREE.Vector3();
  let world = null;
  let aids = null;
  let worldArea = null;
  let session = null;
  let ownVisual = null;
  let visible = true;
  let paused = false;

  /* ── Ships ─────────────────────────────────────────────────────────── */

  function buildShapes(defs, mounts, spec) {
    if (!defs?.length) return null;
    const m = mounts.shapes ?? mounts.stack;
    const d = clamp(spec.L / 60, 0.6, 1.5) * 1.7;
    const group = new THREE.Group();
    let y = m.top;
    const gap = Math.max(m.step ?? 1.5, d * 1.55);
    const put = (geo, sy, flip, dy = 0) => {
      const mesh = new THREE.Mesh(geo, shapeMat);
      mesh.scale.set(d, d * sy, d);
      mesh.position.set(m.x ?? 0, y + dy, m.z);
      if (flip) mesh.rotation.x = Math.PI;
      group.add(mesh);
    };
    for (const def of defs) {
      for (let i = 0; i < (def.count ?? 1); i++) {
        if (def.shape === 'ball') put(shapeGeo.ball, 1, false);
        else if (def.shape === 'cylinder') put(shapeGeo.cylinder, 1.6, false);
        else if (def.shape === 'diamond') { put(shapeGeo.cone, 0.8, false, d * 0.4); put(shapeGeo.cone, 0.8, true, -d * 0.4); }
        else if (def.shape === 'cone') {
          const together = def.arrangement === 'apexes-together';
          put(shapeGeo.cone, 1, def.arrangement === 'apex downwards' || (together && i === 0));
          if (together && i === 0) { y -= d * 1.05; continue; }
        } else continue;
        y -= gap;
      }
    }
    return group;
  }

  function disposeConfiguration(v) {
    for (const l of v.lights) { l.sprite.removeFromParent(); l.sprite.material.dispose(); }
    v.lights = [];
    v.shapes?.removeFromParent();
    v.shapes = null;
  }

  function setConfiguration(v, entryId) {
    disposeConfiguration(v);
    v.entryId = entryId;
    const entry = entryId ? entryById.get(entryId) : null;
    if (!entry) return;
    const L = v.ship.spec.L;
    for (const def of mountLights(entry, v.built.mounts)) {
      const mat = new THREE.SpriteMaterial({
        map: glowTexture, color: LIGHT_COLOURS[def.colour] ?? LIGHT_COLOURS.white, transparent: true,
        blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false, fog: false, opacity: 0
      });
      const sprite = new THREE.Sprite(mat);
      sprite.position.fromArray(def.pos);
      sprite.renderOrder = 11;
      sprite.visible = false;
      v.holder.add(sprite);
      v.lights.push({ def, sprite, range: lightRangeNm(def.id, L) * NM, base: L >= 50 ? 1.9 : L >= 20 ? 1.4 : 0.9, sight: 1 });
    }
    v.shapes = buildShapes(entry.dayShapes, v.built.mounts, v.ship.spec);
    if (v.shapes) v.holder.add(v.shapes);
  }

  function createVisual(ship, isOwn = false) {
    const built = buildShip(THREE, ship.spec, materials);
    const holder = new THREE.Group();
    holder.add(built.group);
    root.add(holder);
    const v = { ship, built, holder, isOwn, lights: [], shapes: null, entryId: undefined, phase: (ship.spec.seed % 1000) / 159, prevHeading: ship.heading, rot: 0, roll: 0 };
    setConfiguration(v, ship.entryId);
    return v;
  }

  function disposeVisual(v) {
    disposeConfiguration(v);
    v.built.dispose();
    v.holder.removeFromParent();
  }

  /** Pose between the previous simulation step and the latest one. */
  function poseOf(s, alpha) {
    const p = s.pose0;
    if (!p || Math.abs(s.e - p.e) + Math.abs(s.n - p.n) > 60) return s;
    return { e: p.e + (s.e - p.e) * alpha, n: p.n + (s.n - p.n) * alpha, heading: norm360(p.heading + angleDelta(p.heading, s.heading) * alpha) };
  }

  function place(v, s, t, dt, alpha) {
    const L = s.spec.L;
    const chop = session.sea.chop;
    const size = clamp(70 / L, 0.12, 1.6);
    const at = poseOf(s, alpha);
    if (dt > 0) {
      const turn = angleDelta(v.prevHeading, at.heading) / dt;
      v.rot += (turn - v.rot) * Math.min(1, dt * 1.5);
      v.prevHeading = at.heading;
    }
    const kn = Math.max(0, s.speed / KN);
    const heel = -clamp(v.rot * kn * 0.0035, -0.08, 0.08);
    const heave = Math.sin((t * Math.PI * 2) / (5 + L * 0.02) + v.phase) * 0.35 * chop * size;
    const roll = Math.sin((t * Math.PI * 2) / (6 + L * 0.035) + v.phase * 1.3) * 0.05 * chop * size + heel;
    const pitch = Math.sin((t * Math.PI * 2) / (4.5 + L * 0.02) + v.phase * 0.7) * 0.014 * chop * size;
    v.holder.position.set(-at.e, heave, at.n);
    v.holder.rotation.set(pitch, -at.heading * RAD, roll, 'YXZ');
    v.roll = roll;
    v.at = at;
  }

  /* ── Light visibility ──────────────────────────────────────────────── */

  const tanRef = Math.tan((DEFAULT_FOV / 2) * RAD);
  const glowScale = (d) => d * 0.0095 * (Math.tan((camera.fov / 2) * RAD) / tanRef);

  function lineOfSight(to, exclude = null) {
    const a = camera.position;
    const dx = to[0] - a.x, dy = to[1] - a.y, dz = to[2] - a.z;
    if (world) {
      for (let k = 1; k < 16; k++) {
        const t = k / 16;
        const y = a.y + dy * t;
        if (y < 300 && world.groundAt(-(a.x + dx * t), a.z + dz * t) > y + 0.5) return false;
      }
    }
    const len2 = dx * dx + dz * dz;
    if (len2 < 1) return true;
    const check = (v) => {
      if (v.ship === exclude || v.isOwn) return false;
      const at = v.at ?? v.ship;
      const cx = -at.e, cz = at.n;
      const t = ((cx - a.x) * dx + (cz - a.z) * dz) / len2;
      if (t <= 0.02 || t >= 0.98) return false;
      const px = a.x + dx * t, pz = a.z + dz * t;
      const off = Math.hypot(cx - px, cz - pz);
      const along = Math.abs(Math.sin(Math.atan2(dx, dz) + at.heading * RAD));
      const half = Math.max(v.ship.spec.B / 2, (v.ship.spec.L / 2) * along);
      if (off > half) return false;
      const top = v.ship.spec.D - v.ship.spec.T + Math.min(32, v.ship.spec.L * 0.09);
      return a.y + dy * t < top;
    };
    for (const v of visuals.values()) if (check(v)) return false;
    return !ownStructureBlocks(to);
  }

  /**
   * Own ship's superstructure, masts and cargo hide lights behind them (the
   * glow sprites draw without a depth test). Transparent parts such as
   * wheelhouse windows do not. The eye is fixed in the ship, so what blocks a
   * direction is cached per 1° of relative bearing and 0.5° of elevation and
   * worked out by one ray the first time that direction is asked.
   */
  const ray = new THREE.Raycaster();
  const rayHits = [];
  const rayDir = new THREE.Vector3(), eyeLocal = new THREE.Vector3(), shipTurn = new THREE.Quaternion();
  const occlusion = { key: '', near: new Map() };
  const opaque = (o) => o.isMesh && o.visible && !(Array.isArray(o.material) ? o.material.every((m) => m.transparent) : o.material?.transparent);
  function ownStructureBlocks(to) {
    if (!ownVisual) return false;
    rayDir.set(to[0], to[1], to[2]).sub(camera.position);
    const dist = rayDir.length();
    if (dist < 1) return false;
    rayDir.divideScalar(dist);
    const holder = ownVisual.holder;
    eyeLocal.copy(camera.position);
    holder.worldToLocal(eyeLocal);
    const key = `${ownVisual.ship.spec.seed}:${Math.round(eyeLocal.x)},${Math.round(eyeLocal.y)},${Math.round(eyeLocal.z)}`;
    if (key !== occlusion.key) { occlusion.key = key; occlusion.near.clear(); }
    holder.getWorldQuaternion(shipTurn).invert();
    const local = tmp.copy(rayDir).applyQuaternion(shipTurn);
    const az = Math.round(Math.atan2(local.x, local.z) / RAD) & 511;
    const el = Math.round(Math.asin(Math.max(-1, Math.min(1, local.y))) / RAD * 2) + 180;
    const bucket = az * 1000 + el;
    let near = occlusion.near.get(bucket);
    if (near === undefined) {
      ray.set(camera.position, rayDir);
      ray.near = 0.3;
      ray.far = ownVisual.ship.spec.L * 1.2;
      rayHits.length = 0;
      ray.intersectObject(ownVisual.built.group, true, rayHits);
      near = rayHits.find((h) => opaque(h.object))?.distance ?? Infinity;
      occlusion.near.set(bucket, near);
    }
    return near < dist;
  }

  let sightCursor = 0;
  const sightPoint = [0, 0, 0];
  const owners = [];
  function updateShipLights() {
    const day = scene.dayMix ?? 0;
    const lit = session.vis.restricted ? 1 : 1 - smooth(0.3, 0.9, day);
    const fogFar = session.vis.fogFar;
    owners.length = 0;
    for (const v of visuals.values()) owners.push(v);
    let total = 0;
    for (const v of owners) total += v.lights.length;
    for (let k = 0; k < Math.min(28, total); k++) {
      let i = sightCursor++ % total;
      let owner = 0;
      while (i >= owners[owner].lights.length) i -= owners[owner++].lights.length;
      const v = owners[owner], l = v.lights[i];
      l.sprite.getWorldPosition(tmp);
      sightPoint[0] = tmp.x; sightPoint[1] = tmp.y; sightPoint[2] = tmp.z;
      l.sight = lineOfSight(sightPoint, v.ship) ? 1 : 0;
    }
    const showShapes = day > 0.35;
    for (const v of owners) {
      tmp.copy(camera.position);
      v.holder.worldToLocal(tmp);
      const bearing = bearingOfLocal(tmp.x, tmp.z);
      const d = camera.position.distanceTo(v.holder.position);
      const fog = 1 - smooth(fogFar * 0.6, fogFar * 1.25, d);
      for (const l of v.lights) {
        let o = visibilityAt(l.def, bearing) * (1 - smooth(l.range * 1.05, l.range * 1.6, d)) * fog * lit * l.sight;
        if (l.def.flashing) o *= (session.time * 2) % 1 < 0.5 ? 1 : 0.05;
        l.sprite.material.opacity = o;
        l.sprite.visible = o > 0.01;
        if (l.sprite.visible) l.sprite.scale.setScalar(Math.max(l.base, glowScale(d)));
      }
      if (v.shapes) v.shapes.visible = showShapes;
    }
    if (ownVisual) { for (const l of ownVisual.lights) l.sprite.visible = false; if (ownVisual.shapes) ownVisual.shapes.visible = false; }
  }

  /* Water shader: nearest lit lights as reflections, moving hulls as wakes. */
  const reflections = [];
  const reflectPool = [];
  const lookDir = new THREE.Vector3();
  function reflectLights() {
    if (!scene.setWaterLamps) return;
    camera.getWorldDirection(lookDir);
    let n = 0;
    const take = (sprite) => {
      if (!sprite.visible || sprite.material.opacity < 0.05) return;
      sprite.getWorldPosition(tmp);
      if (tmp.y < 0.5) return;
      const ahead = (tmp.x - camera.position.x) * lookDir.x + (tmp.z - camera.position.z) * lookDir.z;
      if (ahead < -50) return;
      const r = reflectPool[n] ?? (reflectPool[n] = { x: 0, y: 0, z: 0, d: 0, level: 0, color: null });
      n++;
      r.x = tmp.x; r.y = tmp.y; r.z = tmp.z;
      r.d = tmp.distanceTo(camera.position);
      r.level = sprite.material.opacity;
      r.color = sprite.material.color;
    };
    for (const v of visuals.values()) for (const l of v.lights) take(l.sprite);
    if (world?.beacons) for (const b of world.beacons) take(b.sprite);
    if (aids) for (const sp of aids.sprites) take(sp);
    reflections.length = 0;
    for (let i = 0; i < n; i++) reflections.push(reflectPool[i]);
    reflections.sort((a, b) => a.d - b.d);
    scene.setWaterLamps(reflections.slice(0, scene.lite ? 4 : 8));
  }

  const wakeShips = [];
  const wakePool = [];
  function updateWaterShips() {
    if (!scene.setWaterShips) return;
    let n = 0;
    const take = (s, v) => {
      const kn = s.speed / KN;
      const engine = s.engine ?? 0;
      if (s.status === 'moored' || (kn < 0.5 && engine > -0.1)) return;
      const item = wakePool[n] ?? (wakePool[n] = { x: 0, z: 0, heading: 0, speed: 0, length: 0, beam: 0, rot: 0, engine: 0 });
      const at = v?.at ?? s;
      item.x = -at.e; item.z = at.n; item.heading = at.heading * RAD;
      item.speed = Math.max(0, kn); item.length = s.spec.L; item.beam = s.spec.B;
      item.rot = (v?.rot ?? 0) * RAD; item.engine = engine;
      n++;
    };
    take(session.own, ownVisual);
    for (const v of visuals.values()) if (v.ship.alive !== false) take(v.ship, v);
    wakeShips.length = n;
    for (let i = 0; i < n; i++) wakeShips[i] = wakePool[i];
    scene.setWaterShips(wakeShips);
  }

  /* ── Camera ────────────────────────────────────────────────────────── */

  function updateCamera() {
    const v = ownVisual;
    tmp.fromArray(v.built.mounts.eye ?? [0, session.own.spec.D + 10, 0]);
    v.holder.localToWorld(tmp);
    camera.position.copy(tmp);
    camera.rotation.order = 'YXZ';
    const roll = v.roll ?? 0;
    camera.rotation.set(look.pitch * RAD + roll * Math.sin(look.yaw * RAD) * 0.8 + v.holder.rotation.x,
      Math.PI - (v.at.heading + look.yaw) * RAD, roll * Math.cos(look.yaw * RAD) * 0.8);
    if (Math.abs(camera.fov - look.fov) > 0.01) { camera.fov = look.fov; camera.updateProjectionMatrix(); }
  }

  /* ── Frame ─────────────────────────────────────────────────────────── */

  let mark = 0;
  let lastSimTime = 0;
  const unFrame = scene.onFrame((f) => {
    if (!session || paused) return;
    const alpha = clamp(session.acc / STEP, 0, 1);
    const simDt = Math.max(0, session.time - lastSimTime);
    lastSimTime = session.time;
    materials.setDaylight(scene.dayMix ?? 0);
    mark++;
    for (const s of session.traffic.ships) {
      if (s.alive === false) continue;
      let v = visuals.get(s.id);
      if (!v) { v = createVisual(s); visuals.set(s.id, v); }
      if (v.entryId !== s.entryId) setConfiguration(v, s.entryId);
      v.mark = mark;
      place(v, s, f.elapsed, simDt, alpha);
    }
    for (const [id, v] of visuals) if (v.mark !== mark) { disposeVisual(v); visuals.delete(id); }
    place(ownVisual, session.own, f.elapsed, simDt, alpha);
    updateCamera();
    updateShipLights();
    world?.update(session.time, {
      camera, dayMix: scene.dayMix ?? 0, fogFar: session.vis.fogFar, restricted: session.vis.restricted,
      chop: session.sea.chop, lineOfSight, glowScale, frameDt: f.dt, lite: !!scene.lite
    });
    aids?.update(session.time, {
      camera, dayMix: scene.dayMix ?? 0, visNm: session.vis.nm ?? 10, restricted: session.vis.restricted,
      chop: session.sea.chop, lineOfSight, glowScale, frameDt: f.dt
    });
    chartBridges?.update(session.time, scene.dayMix ?? 0);
    reflectLights();
    updateWaterShips();
  });

  function ensureWorld(area) {
    if (worldArea === area) return;
    world?.dispose();
    chartBridges?.dispose();
    aids?.dispose();
    // Buoys, beacons and lights come from the area's chart (aids3d.js), not from colreg3d's scenario aids.
    const scenario = Object.create(area.scenario, { aids: { value: () => [] } });
    world = buildWorld(THREE, scenario, { lite: scene.lite, glowTexture, materials });
    worldArea = area;
    root.add(world.group);
    aids = buildAids(THREE, area, {
      glowTexture, lite: scene.lite,
      groundAt: (e, n) => Math.max(world.groundAt(e, n), area.scenario.heightAt?.(e, n) ?? -Infinity)
    });
    root.add(aids.group);
    // colreg3d's world builds its own east–west bridge; charted bridges at any angle are built here.
    chartBridges = area.scenario.bridge ? null : buildChartBridges(area);
    if (chartBridges) root.add(chartBridges.group);
  }

  /**
   * Charted bridges: a deck along the charted line at the vertical clearance,
   * piers where the ground is below it, and for high bridges two towers where
   * the deck leaves the shore with main cables sagging between them.
   */
  let chartBridges = null;
  function buildChartBridges(area) {
    const list = area.chart.bridges ?? [];
    if (!list.length) return null;
    const group = new THREE.Group();
    group.name = 'chart-bridges';
    const steel = new THREE.MeshStandardMaterial({ color: 0xb9bec2, roughness: 0.6, metalness: 0.3 });
    const concrete = new THREE.MeshStandardMaterial({ color: 0x8f9499, roughness: 0.9 });
    const box = new THREE.BoxGeometry(1, 1, 1);
    const cableMat = new THREE.LineBasicMaterial({ color: 0x6d757c });
    const geos = [];
    const lights = [];
    const at = (e, n) => area.sample(e, n);
    const place = (mat, w, h, d, x, y, z, yaw = 0) => {
      const m = new THREE.Mesh(box, mat);
      m.scale.set(w, h, d);
      m.position.set(x, y, z);
      m.rotation.y = yaw;
      group.add(m);
      return m;
    };
    for (const br of list) {
      const L = br.line;
      if (L.length < 4) continue;
      // The two farthest-apart points of the outline give the bridge axis.
      let a = [L[0], L[1]], b = [L[2], L[3]], best = 0;
      for (let i = 0; i < L.length; i += 2) for (let j = i + 2; j < L.length; j += 2) {
        const d = Math.hypot(L[i] - L[j], L[i + 1] - L[j + 1]);
        if (d > best) { best = d; a = [L[i], L[i + 1]]; b = [L[j], L[j + 1]]; }
      }
      const len = best, ue = (b[0] - a[0]) / len, un = (b[1] - a[1]) / len;
      const deck = br.clearance > 0 ? br.clearance + 3 : 5;
      const yaw = Math.atan2(-ue, un);
      const width = br.clearance > 30 ? 33 : 24;
      // Deck in 120 m pieces; piers where the ground is well below the deck.
      const water = [];
      for (let d = 0; d < len; d += 60) {
        const e = a[0] + ue * (d + 30), n = a[1] + un * (d + 30);
        water.push(at(e, n) < 0);
      }
      for (let d = 0; d < len; d += 120) {
        const piece = Math.min(120, len - d);
        const e = a[0] + ue * (d + piece / 2), n = a[1] + un * (d + piece / 2);
        place(concrete, width, 3.5, piece + 0.5, -e, deck, n, yaw);
        const g = Math.max(-2, at(e, n));
        if (g >= 0 && deck - g > 4 && br.clearance > 0) place(concrete, 8, deck - g, 6, -e, g + (deck - g) / 2, n, yaw);
        else if (br.clearance === 0 && g < 0) place(concrete, width * 0.8, deck + 6, 4, -e, deck / 2 - 3, n, yaw);
      }
      if (br.clearance > 30) {
        // Towers at the first and last water cell along the deck.
        const first = water.indexOf(true), last = water.lastIndexOf(true);
        if (first < 0) continue;
        const span = (last - first + 1) * 60;
        const towerH = deck + Math.max(45, span * 0.11);
        const tops = [];
        for (const k of [Math.max(0, first - 0.5), last + 1.5]) {
          const d = k * 60;
          const e = a[0] + ue * d, n = a[1] + un * d;
          const g = Math.max(0, at(e, n));
          for (const side of [-1, 1]) {
            const se = e + un * side * (width / 2), sn = n - ue * side * (width / 2);
            place(steel, 5, towerH - g, 5, -se, g + (towerH - g) / 2, sn, yaw);
            tops.push([se, sn, side]);
          }
          place(steel, width, 5, 5, -e, towerH - 4, n, yaw);
          place(steel, width, 4, 4, -e, deck + 0.5 * (towerH - deck), n, yaw);
          lights.push([-e, towerH + 3, n]);
        }
        // Main cables: a parabola between the tower tops on each side.
        for (const side of [-1, 1]) {
          const [p, q] = tops.filter((t) => t[2] === side);
          if (!p || !q) continue;
          const pts = [];
          for (let i = 0; i <= 32; i++) {
            const t = i / 32;
            const e = p[0] + (q[0] - p[0]) * t, n = p[1] + (q[1] - p[1]) * t;
            pts.push(new THREE.Vector3(-e, deck + 4 + (towerH - deck - 4) * (2 * t - 1) ** 2, n));
          }
          const g = new THREE.BufferGeometry().setFromPoints(pts);
          geos.push(g);
          group.add(new THREE.Line(g, cableMat));
        }
      }
    }
    // Aviation obstruction lights on the towers.
    const sprites = lights.map((pos) => {
      const m = new THREE.SpriteMaterial({ map: glowTexture, color: LIGHT_COLOURS.red, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, fog: false });
      const sp = new THREE.Sprite(m);
      sp.position.fromArray(pos);
      sp.scale.setScalar(6);
      group.add(sp);
      return sp;
    });
    return {
      group, sprites,
      update(t, day) { for (const sp of sprites) { sp.material.opacity = (1 - day * 0.8) * (((t * 0.5) % 1) < 0.5 ? 1 : 0.15); sp.scale.setScalar(Math.max(6, glowScale(camera.position.distanceTo(sp.position)))); } },
      dispose() {
        group.removeFromParent();
        box.dispose(); steel.dispose(); concrete.dispose(); cableMat.dispose();
        geos.forEach((g) => g.dispose());
        sprites.forEach((sp) => sp.material.dispose());
      }
    };
  }

  function clearShips() {
    for (const v of visuals.values()) disposeVisual(v);
    visuals.clear();
    if (ownVisual) disposeVisual(ownVisual);
    ownVisual = null;
  }

  function setConditions() {
    if (!session) return;
    scene.setFog(session.vis.fogNear, session.vis.fogFar);
    scene.setSeaState(session.sea.chop);
    scene.setHaze?.(session.vis.haze ?? 0);
    scene.setClouds?.(session.sea.clouds ?? 0.4);
    scene.setSeabed?.(world?.seabed ?? null);
  }

  // colreg3d's scene owns the animation loop; while the window is hidden the
  // frame callbacks return early and the GPU draw is skipped.
  const drawFrame = renderer.render.bind(renderer);
  let renders = 0;
  renderer.render = (sc, cam) => { if (!paused) { renders++; drawFrame(sc, cam); } };

  function setRunning(on) {
    paused = !(on && visible);
  }

  return {
    failed: false,
    scene, look,
    get fps() { return scene.fps; },
    get world() { return world; },
    get aids() { return aids; },
    /** Visual count and frames drawn, for tests. */
    get ships() { return visuals.size; },
    get renders() { return renders; },
    setSession(s) {
      clearShips();
      session = s;
      if (!s) return;
      ensureWorld(s.area);
      ownVisual = createVisual(s.own, true);
      lastSimTime = s.time;
      look.yaw = 0; look.pitch = -1.5;
      setConditions();
    },
    setConditions,
    setDaylight(mode) { scene.setDaylight(mode === 'day' ? 'day' : 'night'); },
    setVisible(on) { visible = on; setRunning(true); },
    setLook({ yaw = look.yaw, pitch = look.pitch, fov = look.fov } = {}) {
      look.yaw = norm360(yaw + 180) - 180;
      look.pitch = clamp(pitch, LOOK_LIMITS.pitchMin, LOOK_LIMITS.pitchMax);
      look.fov = clamp(fov, LOOK_LIMITS.fovMin, LOOK_LIMITS.fovMax);
    },
    dispose() {
      unFrame();
      clearShips();
      world?.dispose();
      chartBridges?.dispose();
      aids?.dispose();
      scene.dispose();
    }
  };
}
