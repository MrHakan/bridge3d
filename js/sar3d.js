/* Search objects seen from the bridge. The sea runs on the water shader's clock.
   Signals run on exercise time and never feed the lookout, radar or debrief. */
import { createPartBuilder, hullGeometry } from './colreg/ship-models.js';
import { NM, KN } from './colreg/sim-core.js';
import { createPerson, lifejacketFlash, sampleSea } from './mob3d.js';
import { SAR_SCENARIOS, nominalRange } from './sar-drill.js';
import { approach, handAge, smokeAge } from './sar-pyro.js';
import { FLOTSAM_GUIDE } from './flotsam.js';

const RAD = Math.PI / 180;
const clamp01 = x => Math.min(1, Math.max(0, x));

// The exercise's dye marker: radius in metres, age in seconds since the alert or the drop.
export const dyeRadius = age => 2 + 12 * Math.sqrt(clamp01(age / 180));
export const dyeOpacity = age => age < 0 ? 0 : 0.78 * clamp01((2700 - age) / 2520);

// The first rocket goes up on approach, then one every 4–7 minutes. No random draws from the sim.
const rocketAge = (age, seed) => age % (240 + ((Math.imul(seed, 2654435761) >>> 0) % 181));
export function rocketHeight(age, seed) {
  const t = rocketAge(age, seed);
  if (age < 0 || t >= 44) return 0;
  // LSA Code 3.1: 300 m, then 40 s under the parachute at less than 5 m/s.
  return t < 4 ? 300 * (1 - (1 - t / 4) ** 2) : 300 - 4.8 * (t - 4);
}

// A line between two fittings. The builder batches these with the painted surfaces.
function line(b, a, c, radius, color) {
  const x = c[0] - a[0], y = c[1] - a[1], z = c[2] - a[2];
  b.rod(radius, Math.hypot(x, y, z), [a[0] + x / 2, a[1] + y / 2, a[2] + z / 2], color,
    { rot: [Math.atan2(Math.hypot(x, z), y), Math.atan2(x, z), 0] });
}

function liferaft(THREE, kind, lite) {
  const b = createPartBuilder(THREE);
  const orange = 0xff550b, seam = 0xb8370a, rubber = 0x202228, rope = 0xd6ac55;
  const step = Math.PI / 4;
  // Two independent chambers. The bottom one sits half awash.
  const tube = new THREE.TorusGeometry(1.22, 0.18, lite ? 6 : 10, 8);
  tube.rotateZ(step / 2);
  for (const y of [0.035, 0.365]) b.add(tube, { at: [0, y, 0], rot: [Math.PI / 2, 0, 0], color: rubber });
  tube.dispose();
  b.cyl(2.32, 0.12, 2.32, [0, 0.12, 0], rubber);

  // Each panel runs up the arch from the upper tube to the crown. Leave the entrance open over the ramp.
  const arch = [[1.14, 0.42], [1.04, 0.96], [0.78, 1.24], [0.33, 1.41]];
  for (let i = 0; i < 8; i++) {
    const a = i * step, sin = Math.sin(a), cos = Math.cos(a);
    const at = (x, y, z) => [z * sin + x * cos, y, z * cos - x * sin];
    for (let j = 1; j < arch.length; j++) {
      if (!i && j === 1) continue;
      const [r0, y0] = arch[j - 1], [r1, y1] = arch[j];
      const panel = new THREE.CylinderGeometry(r1, r0, y1 - y0, 1, 1, true, a - step / 2, step);
      panel.computeVertexNormals();
      b.add(panel, { at: [0, (y0 + y1) / 2, 0], color: i % 2 ? 0xf34c09 : orange });
      panel.dispose();
      const face = Math.cos(step / 2), pitch = Math.atan2((r1 - r0) * face, y1 - y0);
      if (j === 2 || (j === 1 && i % 2)) {
        b.box(0.16, j === 1 ? 0.23 : 0.26, 0.012, at(0, (y0 + y1) / 2, (r0 + r1) * face / 2 + 0.006),
          0xd8dedb, { rot: [pitch, a, 0], bucket: 'tape' });
      }
      if (!lite) line(b, at(r0 * Math.sin(step / 2), y0, r0 * face), at(r1 * Math.sin(step / 2), y1, r1 * face), 0.014, seam);
    }
    if (lite) continue;
    // The handline sags between beckets. Water pockets hang below alternate corners.
    const mid = at(0, 0.18, 1.36);
    for (const side of [-1, 1]) line(b, at(side * 0.54, 0.36, 1.31), mid, 0.016, rope);
    b.box(0.09, 0.11, 0.08, at(0.54, 0.36, 1.29), orange, { rot: [0, a, 0] });
    if (i % 2) b.taper(0.29, 0.15, 0.49, at(0, -0.31, 0.87), 0x292f37, { seg: 6 });
  }
  b.cyl(0.66, 0.05, 0.66, [0, 1.395, 0], orange);
  b.cyl(0.2, 0.1, 0.2, [0, 1.46, 0], rubber);
  // Dark lining, rolled flap and a sloping inflatable boarding ramp with grip strips.
  b.box(0.97, 0.58, 0.05, [0, 0.69, 0.78], 0x351e17);
  b.cyl(0.105, 0.87, 0.105, [0, 0.98, 0.995], orange, { rot: [0, 0, Math.PI / 2] });
  b.box(0.76, 0.09, 0.94, [0, 0.23, 1.62], 0x39363a, { rot: [0.42, 0, 0] });
  for (const x of [-0.38, 0.38]) b.cyl(0.17, 1, 0.17, [x, 0.25, 1.61], orange, { rot: [Math.PI / 2 + 0.42, 0, 0] });
  if (!lite) for (let i = -1; i <= 1; i++) b.box(0.63, 0.03, 0.07, [0, 0.29 - i * 0.09, 1.64 + i * 0.2], rope, { rot: [0.42, 0, 0] });
  if (kind !== 'raft') {
    b.rod(0.023, 1.25, [1.16, 1.03, 0], 0x55595b);
    b.cyl(0.12, 0.38, 0.12, [1.16, 1.78, 0], 0xff9313);
    b.cyl(0.13, 0.07, 0.13, [1.16, 1.94, 0], rubber);
    if (kind === 'aissart') b.rod(0.012, 0.31, [1.16, 2.12, 0], rubber);
  }
  return b.finish();
}

function cruiser(THREE, lite) {
  const b = createPartBuilder(THREE), gel = 0xd4d4c9, glass = 0x213642, rail = 0x939fa2;
  const hull = hullGeometry(THREE, { L: 9, B: 3, D: 1.68, T: 0.72, bow: 0.43, transom: 0.94, rake: 0.09,
    stations: lite ? 10 : 22, sheerFwd: 0.34, stripeHeight: 0.08, stripeAtSheer: true,
    colors: { boot: 0x22374b, top: gel, stripe: 0x303940, deck: 0x9a9a8b } });
  b.add(hull);
  hull.dispose();
  b.box(2.35, 0.48, 4.25, [0, 1.18, -0.08], gel);
  b.box(2.14, 0.81, 2.63, [0, 1.8, -0.49], glass);
  b.box(2.14, 0.96, 0.13, [0, 1.79, 1.02], glass, { rot: [-0.54, 0, 0] });
  b.box(2.4, 0.14, 3.3, [0, 2.26, -0.58], gel);
  b.rod(0.04, 1.66, [0, 3.12, -0.8], rail);
  for (const y of [2.78, 3.92]) {
    for (const dy of [-0.078, 0.078]) b.cyl(0.17, 0.028, 0.17, [0, y + dy, -0.8], 0x392220);
  }
  for (const side of [-1, 1]) {
    b.box(0.12, 0.83, 0.13, [side * 1.05, 1.8, -1.76], gel);
    b.box(0.14, 0.42, 2.15, [side * 1.32, 1.14, -3.13], gel);
    if (lite) continue;
    for (const z of [-0.45, 0.87]) b.box(0.09, 0.94, 0.095, [side * 1.08, 1.8, z], gel, { rot: [-0.46, 0, 0] });
    for (const z of [-1.25, 0, 1.25]) b.cyl(0.15, 0.045, 0.4, [side * 1.17, 1.23, z], glass, { rot: [0, 0, Math.PI / 2] });
    const bow = [side * 0.24, 1.81, 4.26], mid = [side * 1.04, 1.65, 3.17], aft = [side * 1.38, 1.53, 1.44];
    line(b, bow, mid, 0.02, rail);
    line(b, mid, aft, 0.02, rail);
    for (const p of [bow, mid, aft]) b.rod(0.018, 0.58, [p[0], p[1] - 0.29, p[2]], rail);
  }
  b.box(2.62, 0.42, 0.14, [0, 1.16, -4.16], gel);
  b.cyl(0.55, 0.25, 0.55, [0, 2.46, 0.21], gel);
  return b.finish();
}

// Bake the ragged edge and streaks of concentrated dye once. The sea shows through the thinner parts.
function dyeTexture(THREE) {
  const size = 128, data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = i * 2 / size - 1, z = j * 2 / size - 1;
    const u = x + 0.08 * Math.sin(z * 14 + Math.sin(x * 13)) + 0.03 * Math.cos(z * 43 + x * 5);
    const v = z + 0.11 * Math.sin(x * 11 + z * 5) + 0.03 * Math.sin(x * 29 + z * 47);
    const streak = 0.5 + 0.5 * Math.sin(u * 39 + 2 * Math.sin(v * 9 + u * 27) + Math.cos(v * 39));
    const edge = clamp01((0.97 - Math.max(Math.abs(x), Math.abs(z))) * 10);
    const amount = edge * clamp01((0.84 - Math.hypot(u, v)) * 2.5) * (0.54 + 0.46 * streak);
    const k = (j * size + i) * 4;
    data[k] = 55 + amount * 100; data[k + 1] = 255; data[k + 2] = 3; data[k + 3] = amount * 255;
  }
  const map = new THREE.DataTexture(data, size, size);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

// Soft curls of smoke. Bake the edges once, then turn and stretch each puff as it drifts.
function smokeTexture(THREE) {
  const size = 64, data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const x = i / 32 - 1, y = j / 32 - 1, k = (j * size + i) * 4;
    const u = x + 0.1 * Math.cos(9 * y + Math.sin(16 * x));
    const v = y + 0.1 * Math.sin(12 * x + Math.cos(9 * y));
    const curl = Math.sin(16 * u + Math.cos(15 * v)) * Math.cos(17 * v + Math.sin(23 * u));
    const density = clamp01((0.78 - Math.hypot(u, v) + 0.1 * curl) * 1.7);
    data[k] = data[k + 1] = data[k + 2] = 220 + 34 * curl;
    data[k + 3] = 255 * density * density;
  }
  const map = new THREE.DataTexture(data, size, size);
  map.minFilter = map.magFilter = THREE.LinearFilter;
  map.needsUpdate = true;
  return map;
}

// One draw for all the rafts. Four camera-facing vertices per puff give each its own opacity.
function billboards(THREE, camera, map, perRaft, glow) {
  const n = FLOTSAM_GUIDE.max * perRaft, geo = new THREE.BufferGeometry(), indices = [];
  const position = new THREE.BufferAttribute(new Float32Array(n * 12), 3).setUsage(THREE.DynamicDrawUsage);
  const color = new THREE.BufferAttribute(new Float32Array(n * 16), 4).setUsage(THREE.DynamicDrawUsage);
  const uv = new THREE.BufferAttribute(new Float32Array(n * 8), 2);
  for (let i = 0; i < n * 4; i += 4) {
    indices.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
    uv.setXY(i, 0, 0); uv.setXY(i + 1, 1, 0); uv.setXY(i + 2, 0, 1); uv.setXY(i + 3, 1, 1);
  }
  geo.setIndex(indices);
  geo.setAttribute('position', position); geo.setAttribute('color', color); geo.setAttribute('uv', uv);
  const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map, vertexColors: true, transparent: true,
    depthWrite: false, fog: !glow, toneMapped: false, blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending }));
  mesh.name = glow ? 'sar-hand-flare' : 'sar-smoke';
  mesh.renderOrder = glow ? 13 : 5;
  mesh.frustumCulled = false;
  const corner = new THREE.Vector3(), tint = new THREE.Color();
  let used = 0;
  function clear() { used = 0; mesh.visible = false; }
  function add(at, w, h, angle, rgb, alpha) {
    const c = Math.cos(angle), s = Math.sin(angle);
    tint.setHex(rgb);
    for (let j = 0; j < 4; j++) {
      const x = (j & 1 ? 0.5 : -0.5) * w, y = (j & 2 ? 0.5 : -0.5) * h;
      corner.set(x * c - y * s, y * c + x * s, 0).applyQuaternion(camera.quaternion).add(at);
      position.setXYZ(used, corner.x, corner.y, corner.z);
      color.setXYZW(used++, tint.r, tint.g, tint.b, alpha);
    }
    geo.setDrawRange(0, used * 1.5);
    if (!mesh.visible) position.needsUpdate = color.needsUpdate = true;
    mesh.visible = true;
  }
  return { mesh, clear, add };
}

// A survivor on the tube by the entrance, arm held clear of the canopy. The tip is 2.4 m up.
function bearer(THREE, lite) {
  const b = createPartBuilder(THREE), suit = 0x393039, jacket = 0xe94a0d;
  b.cyl(0.42, 0.48, 0.33, [0, 0.92, 1.31], suit, { seg: 6 });
  for (const x of [-0.12, 0.12]) {
    line(b, [x, 0.76, 1.31], [x, 0.7, 1.66], 0.1, suit);
    line(b, [x, 0.7, 1.66], [x, 0.3, 1.72], 0.08, suit);
    b.box(0.16, 0.13, 0.24, [x, 0.28, 1.8], 0x201d21);
  }
  b.cyl(0.53, 0.44, 0.39, [0, 1.19, 1.31], jacket, { seg: 6 });
  b.cyl(0.52, 0.06, 0.4, [0, 1.08, 1.31], suit, { seg: 6 });
  if (lite) b.cyl(0.22, 0.27, 0.24, [0, 1.55, 1.31], 0x99573a, { seg: 6 });
  else {
    b.sphere(0.22, 0.29, 0.25, [0, 1.55, 1.31], 0x99573a);
    b.sphere(0.24, 0.17, 0.26, [0, 1.64, 1.29], suit);
    for (const x of [-0.13, 0.13]) line(b, [x, 1.44, 1.38], [x, 1.32, 1.49], 0.035, 0xb4a38c);
  }
  line(b, [0.21, 1.33, 1.34], [0.29, 0.83, 1.44], 0.07, suit);
  line(b, [-0.2, 1.32, 1.34], [-0.48, 1.58, 1.47], 0.075, suit);
  line(b, [-0.48, 1.58, 1.47], [-0.56, 1.96, 1.52], 0.06, suit);
  b.rod(0.05, 0.12, [-0.56, 1.96, 1.52], 0x99573a);
  b.rod(0.022, 0.48, [-0.56, 2.16, 1.52], 0xa62a12);
  return b.finish().paint;
}

function signalPool(THREE, camera, glowTexture, paint, lite) {
  const group = new THREE.Group(), map = smokeTexture(THREE);
  const n = lite ? 16 : 28;
  const smoke = billboards(THREE, camera, map, n, false), glow = billboards(THREE, camera, glowTexture, 3, true);
  const people = new THREE.InstancedMesh(bearer(THREE, lite), paint, FLOTSAM_GUIDE.max);
  const b = createPartBuilder(THREE);
  b.rod(0.09, 0.25, [0, 0.04, 0], 0xff5110);
  b.rod(0.08, 0.03, [0, 0.18, 0], 0x393339);
  const cans = new THREE.InstancedMesh(b.finish().paint, paint, FLOTSAM_GUIDE.max);
  people.frustumCulled = cans.frustumCulled = false;
  group.add(people, cans, smoke.mesh, glow.mesh);
  const matrix = new THREE.Matrix4(), source = new THREE.Vector3(), puff = new THREE.Vector3();
  function clear() {
    people.count = cans.count = 0;
    people.visible = cans.visible = false;
    smoke.clear(); glow.clear();
  }
  function place(mesh) {
    mesh.setMatrixAt(mesh.count++, matrix);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.visible = true;
  }
  function raise(body, pos, angular, strength) {
    matrix.makeRotationFromQuaternion(body.quaternion).setPosition(source.copy(body.position).add(pos));
    place(people);
    source.set(-0.56, 2.4, 1.52).applyMatrix4(matrix);
    const size = Math.max(1.75, angular * 0.085);
    glow.add(source, size, size, 0, 0xff0902, strength);
    source.y += 0.045;
    glow.add(source, size * 0.35, size * 0.56, 0, 0xff3006, strength);
    glow.add(source, size * 0.12, size * 0.26, 0, 0xffb058, strength);
    return source;
  }
  function float(x, y, z) {
    source.set(x, y, z);
    matrix.makeTranslation(x, y, z);
    place(cans);
    source.y += 0.2;
  }
  function plume(age, wind, speed, red) {
    const dx = Math.sin(wind), dz = -Math.cos(wind);
    // Stronger wind disperses the plume sooner. Keep enough overlap even with Lite's fewer puffs.
    const count = red ? n / 2 : n, life = Math.min(red ? 1.6 : 8, (red ? 4 : 28) / speed);
    const fade = clamp01(((red ? 60 : 180) - age) / life);
    // Keep a puff at the source. Fresh smoke picks up speed as it leaves the can or flare.
    for (let i = count - 1; i >= 0; i--) {
      const f = i ? (i - 1 + (age * (count - 1) / life) % 1) / (count - 1) : 0;
      if (f * life > age) continue;
      const drift = f * (0.32 + 0.43 * f) * life * speed, phase = (age - f * life) * 4.7;
      const spread = red ? 0.46 + 1.65 * f : 1.4 + 6 * Math.sqrt(f);
      const side = Math.sin(phase) * f * spread * 0.12;
      const rise = f * (red ? 0.85 : 2.1) + Math.sin(phase * 0.7) * spread * f * 0.09;
      puff.set(source.x + dx * drift + dz * side, source.y + rise, source.z + dz * drift - dx * side);
      smoke.add(puff, spread, spread * 0.83, phase + f * 2, red ? 0xee301b : 0xff6106,
        (red ? 0.55 : 0.93) * (1 - f) * fade);
    }
  }
  clear();
  return { group, clear, raise, float, plume, dispose() {
    group.removeFromParent();
    for (const mesh of group.children) {
      mesh.geometry.dispose();
      if (mesh.isInstancedMesh) mesh.dispose();
      else mesh.material.dispose();
    }
    map.dispose();
  } };
}

export function createSarVisual(THREE, root, { camera, glowTexture, lite }) {
  const paint = new THREE.MeshLambertMaterial({ vertexColors: true, toneMapped: false });
  const tape = new THREE.MeshStandardMaterial({ color: 0xd5d9d7, roughness: 0.28, metalness: 0.35, toneMapped: false });
  const white = new THREE.MeshBasicMaterial({ color: 0xfff6e0 });
  const red = new THREE.MeshBasicMaterial({ color: 0xff1206, toneMapped: false });
  const bulb = new THREE.SphereGeometry(0.075, 8, 6);
  const sea = { h: 0, dhdx: 0, dhdz: 0 };
  // Match the snapped PlaneGeometry in colreg/scene.js. The patch fits in the cell beneath
  // the survivor and its eight neighbours. Move the UVs, not the patch, as the dye spreads.
  const cell = 2400 / (lite ? 64 : 128);
  function placeDye(dye, x, z, r, elapsed, chop, eye) {
    const { position, uv } = dye.geometry.attributes;
    const x0 = (Math.floor(x / cell) - 1) * cell, z0 = (Math.floor(z / cell) - 1) * cell;
    dye.position.set(x0 + 1.5 * cell - x, 0.025, z0 + 1.5 * cell - z);
    for (let i = 0; i < position.count; i++) {
      const px = x0 + (i % 4) * cell, pz = z0 + Math.floor(i / 4) * cell;
      sampleSea(px, pz, elapsed, chop, lite, eye.x, eye.z, true, sea);
      position.setY(i, sea.h);
      uv.setXY(i, 0.5 + (px - x) / (1.56 * r), 0.5 - (pz - z) / (2 * r));
    }
    position.needsUpdate = uv.needsUpdate = true;
  }
  let dyeMap = null, pool = null;
  // The nearest lamp and red signal cast local light. Prefer the hand flare to a rocket high above it.
  const lamp = new THREE.PointLight(0xfff6e0, 0, 0.14), signal = new THREE.PointLight(0xff1808, 0, 35);
  let nearest, nearestSignal, count = 0;
  // Compensate for the blue skylight on the shaded face, without emissive paint.
  function begin(night) {
    if (night) {
      paint.color.setRGB(1.8, 1.4, 1);
      tape.color.setRGB(0.65, 0.7, 0.72);
    } else {
      paint.color.setRGB(5, 3.5, 2.6);
      tape.color.setRGB(4.8, 3.5, 2.6);
    }
    nearest = nearestSignal = Infinity;
    lamp.intensity = signal.intensity = 0;
    pool?.clear();
  }
  function build(row, session) {
    if (!count++) root.add(lamp, signal);
    const owned = [];
    const track = x => { owned.push(x); return x; };
    const group = new THREE.Group();
    group.name = `sar-${row.kind}`;
    const glow = (color, order = 12) => {
      const sprite = new THREE.Sprite(track(new THREE.SpriteMaterial({ color, map: glowTexture, transparent: true,
        depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false })));
      sprite.renderOrder = order;
      return sprite;
    };
    const boat = row.kind === 'boat';
    const survivor = row.kind === 'piw' ? createPerson(THREE, track, paint, tape, white, glow, lite) : null;
    const cd = survivor ? SAR_SCENARIOS.piw.lightCd : SAR_SCENARIOS.raft.lightCd;
    const range = boat ? Infinity : nominalRange(cd) * NM;
    const body = survivor?.person ?? new THREE.Group();
    group.add(body);
    const lights = [];
    function light(y) {
      const lens = new THREE.Mesh(bulb, boat ? red : white), halo = glow(boat ? 0xff1405 : 0xfff6e0);
      lens.position.y = halo.position.y = y;
      if (boat) lens.position.z = halo.position.z = -0.8;
      body.add(lens, halo);
      lights.push({ lens, halo });
    }
    if (survivor) {
      survivor.personGlow.position.copy(survivor.personBulb.position);
      lights.push({ lens: survivor.personBulb, halo: survivor.personGlow });
    } else {
      const parts = boat ? cruiser(THREE, lite) : liferaft(THREE, row.kind, lite);
      body.add(new THREE.Mesh(track(parts.paint), paint));
      if (parts.tape) body.add(new THREE.Mesh(track(parts.tape), tape));
      if (boat) { light(2.78); light(3.92); }
      else light(1.56);
    }

    const drop = session.time, seed = session.seed ^ row.id;
    const solo = session.options?.net ? null : {};
    let dye, flame, core;
    const trail = [];
    if (!boat) {
      dyeMap ??= dyeTexture(THREE);
      const material = track(new THREE.MeshBasicMaterial({ map: dyeMap, transparent: true, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, toneMapped: false }));
      const grid = track(new THREE.PlaneGeometry(3 * cell, 3 * cell, 3, 3));
      grid.rotateX(-Math.PI / 2);
      grid.attributes.position.setUsage(THREE.DynamicDrawUsage);
      grid.attributes.uv.setUsage(THREE.DynamicDrawUsage);
      dye = new THREE.Mesh(grid, material);
      dye.renderOrder = 2;
      group.add(dye);
    }
    if (!boat && !survivor) {
      pool ??= signalPool(THREE, camera, glowTexture, paint, lite);
      if (!pool.group.parent) root.add(pool.group);
      flame = glow(0xff0d02);
      core = glow(0xff7951, 13);
      group.add(flame, core);
      if (!lite) for (let i = 0; i < 8; i++) {
        const puff = new THREE.Sprite(track(new THREE.SpriteMaterial({ color: 0xb26458, map: glowTexture, transparent: true, depthWrite: false })));
        trail.push(puff);
        group.add(puff);
      }
    }

    /** `night`: whether it is dark; `lit`: whether the night's signals are used (from sunset, js/daylight.js). */
    function update(o, s, t, elapsed, x, z, night, lit = night) {
      const eye = camera.position, chop = s.sea.chop;
      const d = Math.hypot(eye.x - x, eye.z - z, eye.y);
      const fog = clamp01((s.vis.fogFar - d) / (0.5 * s.vis.fogFar));
      const angular = d * Math.tan(camera.fov * RAD / 2);
      // The drill gives a position only. Instructor drops also have a heading.
      const heading = o.heading ?? 0;
      group.position.set(x, 0, z);
      sampleSea(x, z, elapsed, chop, lite, eye.x, eye.z, true, sea);
      if (survivor) survivor.ride(0, 0, heading, elapsed, chop, sea);
      else {
        body.position.y = sea.h;
        body.rotation.set(-sea.dhdz, -heading * RAD, sea.dhdx, 'ZXY');
      }
      const on = boat ? lit || s.vis.restricted : lit && (!survivor || lifejacketFlash(t));
      // A subpixel lamp must not turn into a beacon visible across the whole search area.
      const strength = fog * clamp01((1.15 - d / range) / 0.35);
      for (let i = 0; i < lights.length; i++) {
        const l = lights[i];
        l.lens.visible = l.halo.visible = on && strength > 0;
        l.halo.material.opacity = strength;
        l.halo.scale.setScalar(Math.max(survivor ? 0.39 : 0.64, angular * (survivor ? 0.049 : 0.055)));
      }
      if (boat) return;
      if (on && d < nearest) {
        nearest = d;
        lamp.intensity = cd;
        lamp.position.copy(lights[0].halo.position).applyQuaternion(body.quaternion).add(body.position).add(group.position);
      }
      const age = t - (o.sar ? s.sarDrill.alert?.t ?? Infinity : drop);
      dye.material.opacity = night ? 0 : dyeOpacity(age);
      dye.visible = dye.material.opacity > 0 && d < s.vis.fogFar;
      if (dye.visible) placeDye(dye, x, z, lite ? 10 : dyeRadius(age), elapsed, chop, eye);
      if (survivor) return;

      // A station takes the host's starts even when its own ship is outside the approach radius.
      const distance = solo ? Math.hypot(s.own.e - o.e, s.own.n - o.n) : 0;
      if (solo && age >= 0) approach(solo, s.time, distance, lit);
      const starts = solo ?? o, net = s.options?.net;
      t += net?.hostOffset ?? net?.t0 ?? 0;
      const wind = (s.own.env?.windFrom ?? 0) * RAD, speed = (s.sea.windKn ?? s.own.env?.windKn ?? 0) * KN;
      // Nobody left in it to burn one (the rescue boat has them).
      const smoke = o.empty ? -1 : smokeAge(t - starts.smokeAt, seed), hand = o.empty ? -1 : handAge(t - starts.handAt, seed);
      if (!lit && smoke >= 0 && fog > 0) {
        // East is -X, north is +Z. Float the can two metres downwind, clear of the tubes.
        const cx = x + Math.sin(wind) * 2.2, cz = z - Math.cos(wind) * 2.2;
        sampleSea(cx, cz, elapsed, chop, lite, eye.x, eye.z, true, sea);
        pool.float(cx, sea.h, cz);
        pool.plume(smoke, wind, speed, false);
      }
      if (lit && hand >= 0 && fog > 0) {
        const intensity = fog * (0.93 + 0.07 * Math.sin(hand * 21)) * clamp01(60 - hand);
        const tip = pool.raise(body, group.position, angular, intensity);
        pool.plume(hand, wind, speed, true);
        if (d < nearestSignal) {
          nearestSignal = d;
          signal.position.copy(tip);
          // A short red spill on the canopy, not the full 15,000 cd on unshadowed cloth.
          signal.distance = 4;
          signal.intensity = 5 * intensity;
        }
      }
      const since = t - (starts.rocketAt ?? Infinity);
      const height = !o.empty && lit && distance <= 3 * NM ? rocketHeight(since, seed) : 0;
      const burning = height > 0 && fog > 0;
      flame.visible = core.visible = burning;
      for (let i = 0; i < trail.length; i++) trail[i].visible = burning;
      if (!burning) return;
      const a = rocketAge(since, seed), drift = Math.max(0, a - 4) * speed;
      const size = Math.max(6, angular * 0.095);
      flame.position.set(Math.sin(wind) * drift, height, -Math.cos(wind) * drift);
      core.position.copy(flame.position);
      flame.scale.setScalar(size);
      core.scale.setScalar(size * 0.31);
      flame.material.opacity = fog * (0.93 + 0.07 * Math.sin(t * 21)) * clamp01(44 - a);
      core.material.opacity = flame.material.opacity;
      if (d < nearestSignal) {
        nearestSignal = d;
        signal.position.copy(flame.position).add(group.position);
        signal.distance = 35;
        signal.intensity = 30000 * flame.material.opacity;
      }
      for (let i = 0; i < trail.length; i++) {
        const p = trail[i], lag = (i + 1) * 0.75;
        p.visible = a > 4 + lag;
        p.position.set(flame.position.x + Math.sin(i + t) * lag * 0.45, height + lag * 5.5, flame.position.z);
        p.scale.setScalar(10 + lag * 2);
        p.material.opacity = 0.45 * (1 - lag / 7) * flame.material.opacity;
      }
    }
    group.userData.sar = { update, dispose() {
      for (const resource of owned) resource.dispose();
      if (!--count) {
        root.remove(lamp, signal);
        pool?.group.removeFromParent();
      }
    } };
    return group;
  }
  return { build, begin, dispose() {
    root.remove(lamp, signal);
    pool?.dispose();
    paint.dispose(); tape.dispose(); white.dispose(); red.dispose(); bulb.dispose(); dyeMap?.dispose();
  } };
}
