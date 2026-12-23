/* Rescue 01, the man on her wire, the casualty and the deck party (their figures: js/people3d.js). The ship's frame has
   +x to port, +z forward. The aircraft stays level as the deck moves under the wire. */
import { createPartBuilder } from './colreg/ship-models.js';
import { bulkHatches } from './ownship3d.js';
import { flight, HELI_GUIDE } from './heli.js';
import { createPeople, standPose, kneelPose, liePose, hangPose, mixPose, newPose } from './people3d.js';

const TAU = Math.PI * 2, D = 18, HOIST = 2.24;
const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const red = 0xf33a1c, orange = 0xe2560f, yellow = 0xffbc17, glass = 0x17344a, black = 0x192632, steel = 0x85939d;

/** A tanker's landing area (js/helideck.js); else, on a bulk carrier, the first hatch forward of midships, on the port half, clear of the centre join. */
export function winchArea(spec, eyeZ, deck) {
  if (deck.landing) { const { x, z } = deck.landing; return { x, y: deck.at(x, z) + 0.04, z, landing: true }; }
  const { z0, pitch, coamH, coverH } = bulkHatches(spec, eyeZ);
  const z = z0 + pitch * (Math.ceil(-z0 / pitch - 0.5) + 0.5);
  return { x: 4, y: deck(z) + coamH + coverH + 0.07, z, pitch, width: Math.min(spec.B * 0.58, deck.halfAt(z) * 1.46), length: pitch * 0.68 };
}

// ICS Guide, §2.1.3, fig. 2.4 and §2.4.3. Project the same artwork onto the three
// hatch covers and the lower walkways. The outer circle runs off the port side.
function markings(T, a, deck) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1024;
  const c = canvas.getContext('2d'), k = 512 / (D + 1);
  c.translate(512, 512); c.scale(k, k);
  c.fillStyle = c.strokeStyle = '#ffcd15';
  c.beginPath(); c.arc(0, 0, 2.5, 0, TAU); c.fill();
  c.lineWidth = 0.3;
  const unit = TAU * D / 40;
  c.setLineDash([unit * 0.8, unit * 0.2]);
  c.beginPath(); c.arc(0, 0, D, 0, TAU); c.stroke();
  c.setLineDash([]); c.lineWidth = 0.095; c.strokeStyle = '#eeeae0';
  c.beginPath(); c.arc(0, 0, D * 0.75, 0, TAU); c.stroke();
  c.fillStyle = '#eeeae0'; c.font = 'bold 2.8px sans-serif'; c.textAlign = 'center';
  c.fillText('WINCH ONLY', 1.8, 5.35, 13.2);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace; map.anisotropy = 4;
  const positions = [], uv = [], indices = [];
  function strip(w, z, len, y) {
    const n = positions.length / 3;
    for (const dz of [-len / 2, len / 2]) for (const x of [-w / 2, w / 2]) {
      positions.push(x, y ?? deck(z + dz) + 0.05, z + dz);
      uv.push(0.5 - (x - a.x) / (2 * D + 2), 0.5 + (z + dz - a.z) / (2 * D + 2));
    }
    indices.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
  }
  for (let i = -1; i <= 1; i++) {
    const z = a.z + i * a.pitch;
    strip(a.width, z, a.length, a.y + deck(z) - deck(a.z));
  }
  for (let i = -D; i < D; i += 2) strip(deck.halfAt(a.z + i) * 2 - 0.2, a.z + i + 1, 2);
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2)); g.setIndex(indices);
  return new T.Mesh(g, new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }));
}

function airframe(T, lite) {
  const b = createPartBuilder(T), ball = new T.SphereGeometry(0.5, lite ? 8 : 16, lite ? 5 : 10);
  const oval = (w, h, d, at, color) => b.add(ball, { at, color, scale: [w, h, d] });
  // Twin turbines above a high-visibility cabin. The door and hoist are to starboard.
  oval(2.82, 2.6, 7.7, [0, 0, 0.28], red);
  oval(2.62, 2.15, 3.9, [0, 0.05, 2.37], glass);
  oval(2.4, 1.1, 3.5, [0, -0.63, 2.57], yellow);
  b.box(0.09, 1.62, 0.1, [0, 0.29, 4.12], red, { rot: [-0.4, 0, 0] });
  b.box(2.68, 1.87, 3.6, [0, -0.03, 0.02], red);
  b.box(2.73, 0.34, 3.63, [0, -0.67, 0.02], yellow);
  b.box(0.06, 1.57, 1.52, [-1.38, -0.04, 0], black);
  b.box(1.08, 0.14, 0.22, [-1.76, 0.91, 0], steel);
  b.cyl(0.35, 0.34, 0.42, [-HOIST, 0.79, 0], yellow);
  for (const s of [-1, 1]) {
    oval(0.93, 0.9, 4.14, [s * 0.63, 1.09, -0.54], yellow);
    b.cyl(0.62, 0.66, 0.62, [s * 0.63, 1.13, -2.15], black, { rot: [Math.PI / 2, 0, 0] });
    oval(0.75, 0.65, 2.52, [s * 1.29, -0.81, -1.33], red);
    b.rod(0.085, 0.64, [s * 1.23, -1.26, -0.87], steel);
    b.cyl(0.5, 0.2, 0.5, [s * 1.23, -1.56, -0.87], black, { rot: [0, 0, Math.PI / 2] });
    for (const z of [-1.29, 1.28, ...(s > 0 ? [0] : [])]) b.box(0.06, 0.69, 0.81, [s * 1.36, 0.28, z], glass);
    if (!lite) {
      b.box(0.12, 0.28, 1.87, [s * 1.39, -0.24, 0], s > 0 ? yellow : black);
      b.box(0.13, 1.65, 0.1, [s * 1.35, 0, 1.79], yellow);
      oval(0.54, 0.53, 0.35, [s * 0.6, 1.14, 1.27], black);
    }
  }
  b.rod(0.1, 0.69, [0, -1.26, 2.2], steel);
  b.cyl(0.44, 0.25, 0.44, [0, -1.58, 2.2], black, { rot: [0, 0, Math.PI / 2] });
  b.cyl(0.52, 0.37, 0.52, [0, -1.15, 3.08], black);
  // Rising boom, fin, tailplane and rotor heads.
  b.taper(0.21, 0.82, 7.46, [0, 0.62, -5.55], red, { rot: [-1.44, 0, 0], seg: lite ? 6 : 12 });
  b.box(0.21, 3.13, 0.97, [0, 1.68, -8.79], red, { rot: [-0.38, 0, 0] });
  b.box(0.23, 0.52, 0.99, [0, 2.88, -9.27], yellow, { rot: [-0.38, 0, 0] });
  b.box(4, 0.13, 0.88, [0, 0.9, -7.36], yellow);
  b.rod(0.16, 0.58, [0.2, 1.77, -9.1], steel, { rot: [0, 0, Math.PI / 2] });
  b.rod(0.12, 0.91, [0, 1.68, 0], steel);
  b.cyl(0.88, 0.23, 0.88, [0, 2.14, 0], black);
  if (!lite) {
    for (const z of [-6, -6.48]) b.cyl(0.82, 0.22, 0.82, [0, 0.74, z], yellow, { rot: [-1.44, 0, 0] });
    b.rod(0.035, 0.61, [0, 1.36, 1.53], black);
    b.box(2.35, 0.17, 2.44, [0, -1.03, 0], black);
  }
  ball.dispose();
  return b.finish().paint;
}

/** The man on the wire stands this far astern of it, the stretcher hangs this far ahead of it; the hook, over his feet; the stretcher's height beside him (m). */
const MAN_Z = -0.32, LITTER_Z = 0.36, HOOK = 1.66, CARRY = 0.6;

/** Plain steel and canvas in the aircraft's searchlight, as the people are (js/people3d.js). */
function lit(material, glow) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.glow = glow;
    shader.fragmentShader = `uniform float glow;\n${shader.fragmentShader.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * glow;')}`;
  };
  return material;
}

/**
 * The lift: the winchman on the wire (in the aircraft's frame, `hung`), the casualty strapped in a stretcher, and the deck
 * party (in the ship's, `party`): one kneeling by the casualty, the officer clear of them watching the wire. The stretcher
 * lies on deck until it is hooked on, then goes up beside the winchman.
 */
function rescue(T, lite) {
  const glow = { value: 0 }, people = createPeople(T, { lite, glow }), geos = [];
  const material = lit(new T.MeshLambertMaterial({ vertexColors: true }), glow);
  const build = (fn) => { const b = createPartBuilder(T); fn(b); const g = b.finish().paint; geos.push(g); return new T.Mesh(g, material); };
  const hung = new T.Group(), party = new T.Group(), litter = new T.Group();
  hung.name = 'winch-load'; party.name = 'deck-party'; litter.name = 'stretcher';
  const wire = build((b) => b.cyl(0.022, 1, 0.022, [0, 0.5, 0], steel));
  const hook = build((b) => {
    b.box(0.09, 0.2, 0.07, [0, HOOK + 0.08, 0], yellow); b.box(0.05, 0.12, 0.04, [0, HOOK - 0.05, 0], steel);
    b.rod(0.018, 0.34, [0, HOOK - 0.18, -0.08], black, { rot: [0.5, 0, 0] });
  });
  // Its four legs from the hook: drawn a metre high, and stretched to where the stretcher is.
  const legs = build((b) => { for (const x of [-1, 1]) for (const z of [-1, 1]) {
    const v = new T.Vector3(x * 0.72, -1, LITTER_Z + z * 0.27), q = new T.Euler(0, 0, 0, 'YXZ').setFromQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0, -1, 0), v.clone().normalize()));
    b.rod(0.014, v.length(), [v.x / 2, -0.5, v.z / 2], 0x2b3036, { rot: [q.x, q.y, q.z] });
  } });
  legs.position.y = HOOK - 0.08;
  // The stretcher along x, the casualty's head to +x: an orange shell in its rails, a blanket and three straps over him.
  litter.add(build((b) => {
    b.box(1.98, 0.05, 0.5, [0, 0.05, 0], orange); b.box(1.86, 0.05, 0.44, [0, 0.1, 0], 0x2c3a48);
    for (const s of [-1, 1]) {
      b.box(1.96, 0.13, 0.035, [0, 0.11, s * 0.265], orange, { rot: [s * 0.35, 0, 0] });
      b.rod(0.018, 2.0, [0, 0.18, s * 0.295], yellow, { rot: [0, 0, Math.PI / 2] });
      b.rod(0.018, 0.59, [s * 0.995, 0.18, 0], yellow, { rot: [Math.PI / 2, 0, 0] });
      b.box(0.035, 0.13, 0.5, [s * 0.985, 0.11, 0], orange);
    }
    b.box(0.3, 0.07, 0.34, [0.76, 0.15, 0], 0xe6e9ea);
    b.sphere(1.28, 0.3, 0.5, [-0.38, 0.25, 0], 0xd9b23c);
    for (const x of [-0.72, -0.22, 0.26]) b.box(0.05, 0.02, 0.5, [x, x > 0 ? 0.405 : x > -0.5 ? 0.41 : 0.375, 0], black);
  }));
  const man = people.figure('winchman'), hurt = people.figure('casualty'), aide = people.figure('rescuer'), officer = people.figure('officer');
  const laid = new T.Group();
  laid.rotation.y = -Math.PI / 2; laid.position.set(-0.86, 0.275, 0);
  hurt.group.rotation.x = -Math.PI / 2;
  laid.add(hurt.group); litter.add(laid); litter.position.z = LITTER_Z;
  man.group.position.z = MAN_Z;
  aide.group.position.set(0.5, 0, LITTER_Z + 0.78); aide.group.rotation.y = Math.PI;
  officer.group.position.set(-2.7, 0, 2.1); officer.group.rotation.y = Math.atan2(2.7, -2.1);
  hung.add(wire, hook, legs, man.group); party.add(litter, aide.group, officer.group);
  const a = newPose(), b = newPose(), spot = new T.Vector3(), eye = new T.Vector3();
  const mix = (P, A, B, k) => (k <= 0 ? P.set(A) : k >= 1 ? P.set(B) : mixPose(A, B, k, P));
  return { hung, party, update(h, f, t, day, camera, seen = true) {
    people.work();
    glow.value = 0.2 * (1 - day) * (h.joined ? 1 : 0.25);
    const age = t - h.since, away = h.phase === 'leave' || h.phase === 'clear', up = (1 - f.down) * (f.height - 2);
    const far = (o) => (camera ? o.getWorldPosition(spot).distanceTo(eye) : 0);
    if (camera) camera.getWorldPosition(eye);
    party.visible = seen && (h.readyAt !== null || h.joined);
    hung.visible = f.down > 0.001;
    litter.visible = !away;
    legs.visible = f.loaded;
    const holder = f.loaded ? hung : party, beside = f.loaded ? smooth(0, 1.1, up) : 0;
    if (litter.parent !== holder) holder.add(litter);
    litter.position.y = CARRY * beside;
    if (hung.visible) {
      const length = 2 + (f.height - 2) * f.down;
      hung.position.set(-HOIST, 0.79 - length, 0);
      wire.position.y = HOOK + 0.16; wire.scale.y = length - HOOK - 0.16;
      legs.scale.y = HOOK - 0.08 - CARRY * beside - 0.18;
      // Off the wire's weight as his feet touch; down on a knee to hook the stretcher on; up beside it with a hand on its rail.
      hangPose(a, t, { rail: beside, y: CARRY + 0.19, z: LITTER_Z - 0.295 - MAN_Z });
      const down = 1 - smooth(0, 0.35, up);
      if (down > 0) { standPose(b, t, { nod: 0.4 }); mix(man.pose, a, b, down); } else man.pose.set(a);
      const knee = h.phase === 'deck' ? smooth(1, 2.6, age) * (1 - smooth(HELI_GUIDE.deckS - 2.4, HELI_GUIDE.deckS - 0.8, age)) : 0;
      if (knee > 0) { a.set(man.pose); kneelPose(b, t, { y: 0.3, z: 0.56, spread: 0.22 }); mix(man.pose, a, b, knee); }
      man.apply(far(hung));
    }
    if (litter.visible && (party.visible || f.loaded)) { liePose(hurt.pose, t); hurt.apply(far(litter)); }
    if (party.visible) {
      // By him until he goes up; then on his feet, looking after them.
      const rise = away ? 1 : h.phase === 'lift' ? smooth(0.4, 2.4, age) : 0;
      kneelPose(a, t, { y: 0.4, z: 0.6, spread: 0.16 }); standPose(b, t, { nod: -0.42 * smooth(1, 6, up) });
      mix(aide.pose, a, b, rise);
      aide.apply(far(aide.group));
      standPose(officer.pose, t + 2, { nod: h.joined && !away ? -0.5 * (1 - smooth(0.5, 1, f.down)) : -0.1 });
      officer.apply(far(officer.group));
    }
  }, dispose() {
    hung.removeFromParent(); party.removeFromParent();
    people.dispose(); material.dispose();
    for (const g of geos) g.dispose();
  } };
}

// One transparent batch. Rotors are swept discs rather than individual blades that
// would alias at the window's frame rate. Lamps and spray face the eye.
function effects(T, lite) {
  const points = [], uv = [], props = [], colours = [], index = [], tint = new T.Color();
  function quad(kind, x, y, z, size, colour, seed = 0) {
    const i = points.length / 3;
    tint.set(colour);
    for (let j = 0; j < 4; j++) {
      points.push(x, y, z); props.push(kind, size, seed); colours.push(tint.r, tint.g, tint.b);
      uv.push(j & 1 ? 1 : -1, j & 2 ? 1 : -1);
    }
    index.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
  }
  quad(0, 0, 2.15, 0, 7.5, black);
  quad(1, 0.51, 1.77, -9.1, 1.32, black);
  quad(2, 1.69, -0.8, -1.33, 0.62, 0xff2511);
  quad(2, -1.69, -0.8, -1.33, 0.62, 0x15ff80);
  quad(2, 0, 1, -9.61, 0.48, 0xfff5cf);
  quad(3, 0, 3.26, -9.4, 1.02, 0xff1808);
  quad(4, 0, -1.37, 3.08, 0.92, 0xfff4d6);
  quad(5, 0, -1.37, 3.08, 3.6, 0xffedc5);
  const n = lite ? 78 : 245;
  for (let i = 0; i < n; i++) quad(6, 0, 0, 0, 0.42 + (i % 11) * 0.1, 0xc5deec, i / n);
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(points, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setAttribute('effect', new T.Float32BufferAttribute(props, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(colours, 3));
  g.setIndex(index);
  const uniforms = { seconds: { value: 0 }, day: { value: 1 }, height: { value: 0 }, wash: { value: 0 } };
  const material = new T.ShaderMaterial({
    uniforms, vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide, forceSinglePass: true, toneMapped: false,
    vertexShader: `
      attribute vec3 effect;
      uniform float seconds, height, wash, day;
      varying vec2 coord;
      varying vec4 ink;
      flat varying float kind;
      void main() {
        kind = effect.x; coord = uv; ink = vec4(color, 1.0);
        vec3 p = position;
        float size = effect.y, seed = effect.z;
        if (kind < 0.5) p.xz += uv * size;
        else if (kind < 1.5) p.yz += uv * size;
        else if (kind == 5.0) {
          float t = 0.5 - 0.5 * uv.y;
          p += vec3(-${HOIST}, -13.82, -3.08) * t;
          ink.a = 0.21 * (1.0 - day);
        } else if (kind == 6.0) {
          float t = fract(seconds * 0.52 + seed * 17.7);
          float a = seed * 6.283185 + 0.045 * t;
          p.xz = vec2(cos(a), sin(a)) * (14.0 + 19.0 * t);
          p.y = -height + (0.55 + 1.65 * fract(seed * 33.0)) * sin(t * 3.14159);
          ink.a = wash * sin(t * 3.14159) * 0.74;
          ink.rgb *= mix(0.06, 1.0, day);
        } else if (kind == 3.0) ink.a = 1.0 - smoothstep(0.035, 0.18, fract(seconds / 1.1));
        else if (kind == 4.0) ink.a = 1.0 - day;
        vec4 v = modelViewMatrix * vec4(p, 1.0);
        if (kind == 5.0) {
          coord.x = uv.x * (0.17 + (0.5 - 0.5 * uv.y) * size);
          v.x += coord.x;
        }
        if (kind >= 2.0 && kind != 5.0) v.xy += uv * size;
        gl_Position = projectionMatrix * v;
      }`,
    fragmentShader: `
      uniform float seconds, day;
      varying vec2 coord;
      varying vec4 ink;
      flat varying float kind;
      void main() {
        float r = length(coord);
        vec4 col = ink;
        if (kind < 1.5) {
          if (r > 1.0) discard;
          float blade = pow(abs(cos(2.0 * atan(coord.y, coord.x) + seconds * 13.0)), 20.0);
          col.a = 0.16 + 0.34 * blade + 0.18 * smoothstep(0.96, 1.0, r);
          if (r > 0.935) col.rgb = vec3(0.66, 0.39, 0.035) * day;
        } else if (kind == 5.0) {
          float x = coord.x / (0.17 + (0.5 - 0.5 * coord.y) * 3.6);
          col.a *= (1.0 - x * x) * (0.62 + 0.38 * coord.y);
        }
        else if (kind == 6.0) col.a *= max(0.0, 1.0 - r * r);
        else col.a *= min(1.0, 2.0 * exp(-40.0 * r*r) + 0.36 * exp(-4.5 * r*r));
        gl_FragColor = col;
        #include <colorspace_fragment>
      }`
  });
  const mesh = new T.Mesh(g, material);
  mesh.frustumCulled = false;
  return mesh;
}

export function createHeliVisual(T, v, lite) {
  const a = winchArea(v.ship.spec, v.built.mounts.eye[2], v.near.deck);
  // (A landing area has its own paint, with the ship.)
  const paint = a.landing ? null : markings(T, a, v.near.deck), air = new T.Group(), f = {};
  const material = new T.MeshLambertMaterial({ vertexColors: true, toneMapped: false });
  const body = new T.Mesh(airframe(T, lite), material), lift = rescue(T, lite), fx = effects(T, lite);
  const up = new T.Vector3(0, 1, 0), at = new T.Vector3(), yaw = new T.Quaternion();
  const port = HELI_GUIDE.port * Math.PI / 180;
  air.name = 'rescue-01';
  air.add(body, lift.hung, fx);
  lift.party.position.set(a.x, a.y, a.z); lift.party.rotation.y = port;
  v.holder.add(lift.party, air);
  if (paint) { paint.name = 'winch-only'; v.holder.add(paint); }
  return {
    update(h, t, day, camera = null) {
      air.visible = h.joined && h.phase !== 'clear';
      // Seen from another ship the bulk carrier is a plan with hatches of her own: neither the paint nor the party would be on one.
      const seen = a.landing || v.near.group.visible;
      if (paint) { paint.visible = seen; paint.material.color.setScalar(day + (1 - day) * (h.readyAt === null ? 0.035 : 0.28)); }
      flight(h, t, f);
      if (air.visible) {
        const shake = 1 - f.down;
        at.set(a.x, a.y, a.z).applyQuaternion(v.holder.quaternion);
        const y = at.y + f.height - 0.79 + 0.13 * Math.sin(t * 1.4) * shake;
        yaw.setFromAxisAngle(up, v.holder.rotation.y);
        air.position.set(f.x + HOIST * Math.cos(port) + 0.16 * Math.sin(t * 0.75) * shake, 0, f.z - HOIST * Math.sin(port)).applyQuaternion(yaw).add(at);
        air.position.y = y;
        const u = fx.material.uniforms;
        u.height.value = y + v.holder.position.y; u.day.value = day; u.seconds.value = t;
        u.wash.value = Math.max(0, Math.min(1, (30 - f.height) / 14));
        air.quaternion.copy(v.holder.quaternion).invert();
        air.position.applyQuaternion(air.quaternion);
        air.quaternion.multiply(yaw.setFromAxisAngle(up, v.holder.rotation.y + port));
        material.color.setScalar(1.18 + day * 0.18);
      }
      lift.update(h, f, t, day, camera, seen);
    },
    dispose() {
      air.removeFromParent();
      for (const m of [body, fx]) m.geometry.dispose();
      if (paint) { paint.removeFromParent(); paint.geometry.dispose(); paint.material.map.dispose(); paint.material.dispose(); }
      lift.dispose(); material.dispose(); fx.material.dispose();
    }
  };
}
