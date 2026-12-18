// The berth in the bridge window. As in view3d, x is west, z north. On a hull +z is ahead.
import { bollardsOf, quayOf } from './berths.js';
import { FENDER_GUIDE } from './fenders.js';
import { buildShip, createPartBuilder } from './colreg/ship-models.js';
import { makeShipSpec, mulberry32 } from './colreg/sim-core.js';
import { seatOf, TOW_LINES_MAX } from './net/codec.js';
import { fairleadX, hookX, TOWLINE_GUIDE } from './net/towline.js';

const RAD = Math.PI / 180;

// Stencil the number on the coping below each bollard, in the same batch as the wall.
function number(b, z, y, no) {
  const text = String(no);
  b.box(0.06, 1.18, 1.65, [-0.04, y, z], 0x282f31);
  for (let i = 0; i < text.length; i++) {
    const mid = z + (i - (text.length - 1) / 2) * 0.64;
    const mask = [63, 6, 91, 79, 102, 109, 125, 7, 127, 111][text[i]];
    for (let j = 0; j < 7; j++) {
      if (!(mask & (1 << j))) continue;
      const dy = [2, 1, -1, -2, -1, 1, 0][j], dz = [0, 1, 1, 0, -1, -1, 0][j];
      b.plane(dz ? 0.105 : 0.48, dz ? 0.42 : 0.105, [-0.085, y + dy * 0.21, mid + dz * 0.2], 0xf0d99a,
        { rot: [0, -Math.PI / 2, 0] });
    }
  }
}

/** Local +z runs from A to B. The apron lies on +x, the rubber projects into the water on −x. */
export function buildQuay(THREE, berth, paint, lite) {
  const q = quayOf(berth), group = new THREE.Group(), b = createPartBuilder(THREE);
  group.name = berth.name;
  group.position.set(-q.ae, 0, q.an);
  group.rotation.y = -Math.atan2(q.ue, q.un);
  const top = berth.height ?? 3.6, width = 42, mid = q.L / 2;
  const iron = 0x373737, yellow = 0xe6a52b;
  b.box(width, top + 3, q.L, [width / 2, (top - 3) / 2, mid], 0x827f77);
  b.box(width - 1, 0.04, q.L, [width / 2 + 0.5, top, mid], 0x676969);
  b.box(0.05, 2, q.L, [0, -0.22, mid], 0x424841);
  b.box(0.48, 0.36, q.L, [0.16, top - 0.15, mid], 0xaba59a);
  b.box(0.16, 0.03, q.L, [3.5, top + 0.03, mid], 0xd9b655);
  if (!lite) {
    // Expansion joints and the broken centre line of the service road.
    for (let z = 6; z < q.L - 2; z += 12) {
      b.box(width - 1, 0.03, 0.065, [width / 2 + 0.5, top + 0.025, z], 0x444849);
      b.box(0.17, 0.03, 3.6, [10, top + 0.03, z - 2.5], 0xbcb9a5);
    }
    b.box(0.18, 0.03, q.L, [16.5, top + 0.03, mid], 0xbcb9a5);
  }
  const posts = [];
  for (const p of bollardsOf(berth)) {
    const z = (p.e - q.ae) * q.ue + (p.n - q.an) * q.un;
    posts.push(new THREE.Vector3(1.15, top, z));
    b.box(1.35, 0.16, 1.4, [1.15, top + 0.09, z], iron);
    b.cyl(0.76, 0.96, 0.76, [1.15, top + 0.59, z], yellow);
    b.cyl(1.18, 0.29, 1.03, [1.32, top + 1.07, z], yellow);
    number(b, z, top - 1.1, p.no);
    if (lite) continue;
    // A yellow escape ladder clear of the fender panel and behind its face.
    if (p.no % 3 === 0 && z + 6 < q.L) {
      for (const dz of [4.7, 5.4]) b.rod(0.055, top + 1.7, [-0.27, top / 2, z + dz], yellow);
      for (let y = top - 0.2; y > -0.8; y -= 0.35) b.box(0.08, 0.065, 0.7, [-0.27, y, z + 5.05], yellow);
      b.box(0.56, 0.1, 0.8, [-0.04, top, z + 5.05], yellow);
    }
    const joint = z + berth.bollards / 2;
    if (joint < q.L) b.box(0.05, top - 1, 0.08, [0, top / 2, joint], 0x4e4d49);
    for (let i = -1; i <= 1; i += 2) {
      if (z + i * 4 < 0 || z + i * 4 > q.L) continue;
      b.box(0.48, 0.22, 2.8, [0.29, top + 0.13, z + i * 3], yellow);
      b.box(0.49, 0.23, 0.62, [0.29, top + 0.13, z + i * 3], iron);
    }
  }
  group.add(new THREE.Mesh(b.finish().paint, paint));

  // The spring model samples the hull, not fixed piles. Put a cell between each pair of posts
  // and map each contact to the nearest cell. Only the compressed instances need writing.
  const depth = FENDER_GUIDE.depth, cell = createPartBuilder(THREE);
  cell.taper(0.76, 1, depth - 0.28, [-(depth - 0.28) / 2, 1.48, 0], 0x242325, { rot: [0, 0, Math.PI / 2] });
  cell.box(0.28, 3.45, 2.5, [0.14 - depth, 1.48, 0], 0x191c20);
  if (!lite) for (let i = -1; i <= 1; i++) {
    cell.box(0.06, 3.28, 0.75, [0.01 - depth, 1.48, i * 0.8], 0x33373a);
  }
  const count = Math.max(1, posts.length - 1), pitch = berth.bollards;
  const first = mid - (count - 1) * pitch / 2;
  const pads = new THREE.InstancedMesh(cell.finish().paint, paint, count), matrix = new THREE.Matrix4();
  const set = (i, squeeze) => pads.setMatrixAt(i, matrix.makeScale(1 - squeeze / depth, 1, 1).setPosition(0, 0, first + i * pitch));
  for (let i = 0; i < count; i++) set(i, 0);
  group.add(pads);
  const pressed = new Float64Array(count), next = new Float64Array(count);
  let last = null;
  function update(eye, range, fenders, time) {
    const de = group.position.x - eye.x, dn = eye.z - group.position.z;
    const along = Math.max(0, Math.min(q.L, de * q.ue + dn * q.un));
    group.visible = Math.hypot(de - along * q.ue, dn - along * q.un) < range + width;
    if (!group.visible) return;
    const points = fenders?.points(berth, time - FENDER_GUIDE.stepS - 1e-6) ?? null;
    if (last === points) return;
    last = points;
    next.fill(0);
    for (let i = 0; i < (points?.length ?? 0); i++) {
      const p = points[i], j = Math.max(0, Math.min(count - 1, Math.round((p.along - first) / pitch)));
      next[j] = Math.max(next[j], Math.min(p.squeeze, depth * 0.9));
    }
    for (let i = 0; i < count; i++) if (pressed[i] !== next[i]) {
      set(i, next[i]);
      pressed[i] = next[i];
      pads.instanceMatrix.needsUpdate = true;
    }
  }
  return { group, posts, pads, update };
}

/** Bend a short tube along a catenary. Keep the rings and their normals between frames. */
export function buildLine(THREE, material, lite) {
  const sides = lite ? 3 : 6, steps = lite ? 4 : 20, radius = 0.095;
  const g = new THREE.CylinderGeometry(radius, radius, 1, sides, steps, true);
  const { position, normal } = g.attributes;
  position.setUsage(THREE.DynamicDrawUsage);
  normal.setUsage(THREE.DynamicDrawUsage);
  const ring = normal.array.slice(0, (sides + 1) * 3);
  const line = new THREE.Mesh(g, material);
  line.name = 'towline';
  line.visible = false;
  g.boundingSphere = new THREE.Sphere();
  line.span = (from, to, pull) => {
    const dx = to.x - from.x, dy = to.y - from.y, dz = to.z - from.z;
    const d = Math.hypot(dx, dz);
    line.visible = d > 0.01;
    if (!line.visible) return;
    line.position.copy(from);
    line.rotation.y = Math.atan2(dx, dz);
    // y = a cosh(z/a + b) + c. Pull sets the curvature; solve b for the rise between the ends.
    // Limit the dip on long spans and low leads so a slack rope clears the tug's after deck.
    const slack = Math.min(0.31, (5 + Math.abs(dy)) / d);
    const k = 0.012 + slack * (1 - Math.min(1, Math.max(0, pull))) ** 2;
    const a = d / (2 * k), b = Math.asinh(dy / (2 * a * Math.sinh(k))) - k;
    const start = Math.cosh(b);
    for (let i = 0; i <= steps; i++) {
      const z = d * i / steps, u = z / a + b;
      const ch = Math.cosh(u), y = a * (ch - start);
      const sin = Math.tanh(u), cos = 1 / ch;
      for (let j = 0; j <= sides; j++) {
        const p = i * (sides + 1) + j, x = ring[3 * j], r = ring[3 * j + 2];
        normal.setXYZ(p, x, r * cos, -r * sin);
        position.setXYZ(p, x * radius, y + r * radius * cos, z - r * radius * sin);
      }
    }
    position.needsUpdate = normal.needsUpdate = true;
    // The arc length bounds the distance from the first ring. No second scan of the vertices.
    g.boundingSphere.radius = Math.hypot(dy, 2 * a * Math.sinh(k)) + radius;
  };
  return line;
}

// Measure the loft once while the model is still at the origin. The bow flares above the waterline.
function shellAt(THREE, own, z, y, side) {
  const beam = own.ship.spec.B;
  if (!own.near?.deck) return beam / 2;
  const ray = new THREE.Raycaster(new THREE.Vector3(-side * beam, y, z), new THREE.Vector3(side, 0, 0));
  const hit = ray.intersectObject(own.near.group)[0];
  return hit ? Math.abs(hit.point.x) : own.near.deck.halfAt(z);
}

function chock(THREE, own, z, side) {
  const y = own.near?.deck?.(z) ?? own.ship.spec.D - own.ship.spec.T;
  return new THREE.Vector3(-side * shellAt(THREE, own, z, y, side), y + 1, z);
}

function hook(out, holder, spec) {
  return holder.localToWorld(out.set(0, spec.D - spec.T + 1.85, hookX(spec)));
}

/** Work from her interpolated heading, not the last simulation tick. A chock rolls with her;
 * the tug beside her rides the water, not the roll of the larger ship. */
function workingTug(THREE, session, own, t, materials, line, lite) {
  const L = t.bp <= 15 ? 24 : t.bp <= 40 ? 28 : t.bp <= 60 ? 32 : 36;
  const spec = makeShipSpec('tug', mulberry32(1), { L, seed: t.station === 'aft' ? 4 : 7, name: t.name });
  const { group } = buildShip(THREE, spec, materials);
  group.name = t.name;
  const b = createPartBuilder(THREE);
  const nose = L / 2 + 0.65, height = spec.D - spec.T + 0.42 * spec.D;
  b.cyl(1.5, spec.B * 0.5, 1.5, [0, height, nose - 0.75], 0x1d2021,
    { rot: [0, 0, Math.PI / 2] });
  const contact = shellAt(THREE, own, t.x - Math.sign(t.x) * spec.B * 0.25, height, t.sign);
  if (!lite) for (const side of [-1, 1]) {
    for (let j = -2; j <= 2; j++) {
      b.cyl(0.88, 0.5, 1.65, [side * spec.B / 2, spec.D - spec.T, j * L * 0.07], 0x1d2021);
    }
    b.box(0.25, 0.25, 0.45, [side * spec.B * 0.34, spec.D - spec.T + 2.6, -L * 0.3], 0xdf9c31);
  }
  group.add(new THREE.Mesh(b.finish().paint, materials.paint));
  const lead = chock(THREE, own, t.x, t.sign), a = new THREE.Vector3(), end = new THREE.Vector3();
  const wash = { x: 0, z: 0, heading: 0, speed: 0, length: L, beam: spec.B * 0.6, rot: 0, engine: 0 };
  function update() {
    const pushing = t.mode === 'push', h = own.at.heading * RAD;
    const sh = Math.sin(h), ch = Math.cos(h), p = own.holder.position;
    // The force model's push mark is not the centre of a 32 m hull. Lay the rubber on the shell.
    const off = t.sign * (pushing ? contact + nose : session.tugs.off(t));
    const heading = h + (pushing ? -1 : 1) * t.sign * Math.PI / 2;
    group.position.set(p.x - sh * t.x - ch * off, 0, p.z + ch * t.x - sh * off);
    group.rotation.y = -heading;
    if (!pushing && (t.status === 'fast' || t.status === 'letting go')) {
      line.span(own.holder.localToWorld(a.copy(lead)), hook(end, group, spec), t.power * session.tugs.fadeAt(session.own.speed));
    } else line.visible = false;
    if (lite) return;
    // Turn the water shader's stationary astern jet round and put its source at the propellers.
    // The shader ramps from 0.1 to 0.55. No forward speed, hence no bow wave or Kelvin wake.
    wash.heading = heading + Math.PI;
    wash.x = group.position.x + L * Math.sin(heading);
    wash.z = group.position.z - L * Math.cos(heading);
    wash.engine = -0.1 - 0.32 * t.power;
  }
  return { group, update, wash };
}

// A host's traffic has a seat field; the mirrors have its wire id. Only seat names are unique.
function otherEnd(session, visuals, name) {
  const ships = session.traffic.ships;
  for (let i = 0; i < ships.length; i++) {
    const s = ships[i];
    if (s.alive !== false && (s.seat != null || seatOf(s.id) != null) && s.spec.name === name) return visuals.get(s.id);
  }
}

function mooring(THREE, own, quay, end, line) {
  const z = end * own.ship.spec.L * 0.4;
  const port = chock(THREE, own, z, -1), starboard = chock(THREE, own, z, 1);
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  line.name = 'mooring';
  return (state) => {
    if (state.fastAt == null || !quay.group.visible) { line.visible = false; return; }
    const side = state.fastSide === 'port' ? -1 : 1;
    own.holder.localToWorld(a.copy(side < 0 ? port : starboard));
    const along = quay.group.worldToLocal(b.copy(a)).z;
    const { posts } = quay, pitch = state.berth.bollards;
    const i = Math.round((along - posts[0].z) / pitch) - side * end;
    b.copy(posts[Math.max(0, Math.min(posts.length - 1, i))]);
    b.y += 0.46;
    line.span(a, quay.group.localToWorld(b), 0.75);
  };
}

/** One set per session. The berth belongs to the chart, not just the drill. */
export function createBerthVisual(THREE, session, own, materials, lite) {
  const group = new THREE.Group();
  const paint = new THREE.MeshLambertMaterial({ vertexColors: true, toneMapped: false });
  const rope = new THREE.MeshLambertMaterial({ color: 0xd9b372, toneMapped: false });
  const addLine = () => {
    const line = buildLine(THREE, rope, lite);
    group.add(line);
    return line;
  };
  const drill = session.berthing?.state, moorings = [];
  // Not every session has a chart with berths, or the tugs (a VTS seat on shore): none drawn then.
  const berths = session.area?.chart?.berths ?? [];
  const quays = berths.map((berth) => {
    const q = buildQuay(THREE, berth, paint, lite);
    group.add(q.group);
    if (drill?.berth === berth) for (const end of [-1, 1]) moorings.push(mooring(THREE, own, q, end, addLine()));
    return q;
  });
  const tugs = (session.tugs?.tugs ?? []).map((t) => {
    const tug = workingTug(THREE, session, own, t, materials, addLine(), lite);
    group.add(tug.group);
    return tug;
  });
  const lines = session.options.net ? Array.from({ length: TOW_LINES_MAX }, addLine) : [];
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  return {
    group,
    update(eye, visuals, offset) {
      for (let i = 0; i < quays.length; i++) {
        const q = quays[i], face = berths[i].quay;
        q.group.position.set(-face[0] - offset.e, 0, face[1] + offset.n);
        q.update(eye, Math.min(session.vis?.fogFar ?? Infinity, lite ? 4000 : 8000), session.fenders, session.time);
      }
      for (let i = 0; i < moorings.length; i++) moorings[i](drill);
      for (let i = 0; i < tugs.length; i++) tugs[i].update();
      for (let i = 0; i < lines.length; i++) {
        const l = session.tow?.[i], other = l && otherEnd(session, visuals, l.with);
        if (!other) { lines[i].visible = false; continue; }
        const tug = l.end === 'tug' ? own : other, ship = l.end === 'ship' ? own : other;
        const s = ship.ship.spec;
        ship.holder.localToWorld(a.set(0, s.D - s.T + (l.at === 'bow' ? s.D * 0.1 : 0) + 1.5, fairleadX(s, l.at)));
        lines[i].span(a, hook(b, tug.holder, tug.ship.spec), l.t / TOWLINE_GUIDE.bpT);
      }
    },
    wakes(list, n = list.length) {
      for (let i = 0; i < tugs.length; i++) if (tugs[i].wash.engine < -0.1) list[n++] = tugs[i].wash;
      return n;
    },
    dispose() {
      group.removeFromParent();
      group.traverse((o) => { o.geometry?.dispose(); if (o.isInstancedMesh) o.dispose(); });
      paint.dispose(); rope.dispose();
    }
  };
}
