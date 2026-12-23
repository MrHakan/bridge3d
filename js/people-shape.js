/* ──────────────────────────────────────────────────────────────────────────
   The people's shapes (js/people3d.js wears and moves them): a man of 1.80 m and what he has on, each a
   solid described by its distance field and turned into a mesh here, once, when the first figure is wanted.

   · FIELDS     – jacket, trousers, boots, gloves, head, hair, helmet, lifejackets, bag, as smooth unions
   · surface()  – a field's mesh (surface nets, only near the surface, then drawn onto it)
   · strap()    – a flat band laid along the surface of a field
   · weigh()    – which bones each point goes with
   · pieceJob() – a piece ready to wear, made a little at a time

   He stands at the origin facing +z, his left at +x, y up from the soles, his arms out and 40° down. The two
   halves are alike: a field is asked at |x|. Free of the DOM and of THREE.
   ────────────────────────────────────────────────────────────────────────── */

const { abs, cos, hypot, max, min, sin, sqrt, PI } = Math;
const clamp = (v, a, b) => min(b, max(a, v));
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** The joints (m) as he is built, his left side; `ARM` the way his arm points. */
const ARM = [cos(40 * PI / 180), -sin(40 * PI / 180), 0];
const along = (p, d, k) => [p[0] + d[0] * k, p[1] + d[1] * k, p[2] + d[2] * k];
const SHOULDER = [0.185, 1.425, -0.015];
export const UPPER_ARM = 0.29, FOREARM = 0.255, THIGH = 0.44, SHIN = 0.395;
const ELBOW = along(SHOULDER, ARM, UPPER_ARM), WRIST = along(ELBOW, ARM, FOREARM);
export const JOINTS = Object.freeze({
  hips: [0, 0.96, 0], spine: [0, 1.08, -0.01], chest: [0, 1.23, -0.015], neck: [0, 1.485, -0.02], head: [0, 1.585, -0.005],
  clavicle: [0.03, 1.43, -0.015], shoulder: SHOULDER, elbow: ELBOW, wrist: WRIST,
  hip: [0.095, 0.93, 0], knee: [0.105, 0.49, 0.005], ankle: [0.112, 0.095, -0.01]
});
export const ARM_DIR = ARM;

/** The bones: the trunk's, then a side's (left, right). The halves turn half as far as their joint, which keeps a bent limb full. */
export const TRUNK = ['hips', 'spine', 'chest', 'neck', 'head'];
export const LIMB = ['clavicle', 'shoulderHalf', 'upperArm', 'elbowHalf', 'forearm', 'hand', 'hipHalf', 'thigh', 'kneeHalf', 'shin', 'foot'];
export const BONES = [...TRUNK, ...LIMB.map((n) => `${n}L`), ...LIMB.map((n) => `${n}R`)];
const B = Object.fromEntries(TRUNK.map((n, i) => [n, i])), S = Object.fromEntries(LIMB.map((n, i) => [n, TRUNK.length + i]));

/* ── Solids ────────────────────────────────────────────────────────────── */

/** A round bar from a to b, its radius ra to rb; `flat` > 1 makes it that much thinner fore and aft. */
function bar(a, b, ra, rb = ra, flat = 1) {
  const dx = b[0] - a[0], dy = b[1] - a[1], dz = (b[2] - a[2]) * flat, l2 = dx * dx + dy * dy + dz * dz || 1, dr = rb - ra, az = a[2] * flat;
  return (x, y, z) => {
    const px = x - a[0], py = y - a[1], pz = z * flat - az, t = clamp((px * dx + py * dy + pz * dz) / l2, 0, 1);
    return hypot(px - dx * t, py - dy * t, pz - dz * t) - ra - dr * t;
  };
}
/** An egg: its middle and half axes; `tilt` turns it about x (rad). */
function egg(c, r, tilt = 0) {
  const ct = cos(tilt), st = sin(tilt);
  return (x, y, z) => {
    const qx = x - c[0], y0 = y - c[1], z0 = z - c[2], qy = y0 * ct + z0 * st, qz = z0 * ct - y0 * st;
    const k0 = hypot(qx / r[0], qy / r[1], qz / r[2]), k1 = hypot(qx / (r[0] * r[0]), qy / (r[1] * r[1]), qz / (r[2] * r[2]));
    return k1 < 1e-9 ? -min(r[0], r[1], r[2]) : k0 * (k0 - 1) / k1;
  };
}
/** A box with round edges: its middle, half sizes and the edges' radius; `tilt` about x. */
function block(c, h, r, tilt = 0) {
  const ct = cos(tilt), st = sin(tilt);
  return (x, y, z) => {
    const y0 = y - c[1], z0 = z - c[2], qx = abs(x - c[0]) - h[0] + r, qy = abs(y0 * ct + z0 * st) - h[1] + r, qz = abs(z0 * ct - y0 * st) - h[2] + r;
    return hypot(max(qx, 0), max(qy, 0), max(qz, 0)) + min(max(qx, qy, qz), 0) - r;
  };
}
const join = (a, b, k) => { const h = max(k - abs(a - b), 0) / (k || 1); return min(a, b) - h * h * k * 0.25; };
const carve = (a, b, k) => -join(-a, b, k);

/** One field of many solids: [solid, blend, 'cut' to take it away]. */
function solid(parts, after = null) {
  const n = parts.length;
  return (px, y, z) => {
    const x = abs(px);
    let d = parts[0][0](x, y, z);
    for (let i = 1; i < n; i++) { const p = parts[i], e = p[0](x, y, z); d = p[2] ? carve(d, e, p[1]) : join(d, e, p[1]); }
    return after ? after(d, x, y, z) : d;
  };
}

const J = JOINTS;
/** How far along his arm a point is (m from the shoulder), and along his leg (m down from the hip). */
const armAt = (x, y, z) => (abs(x) - SHOULDER[0]) * ARM[0] + (y - SHOULDER[1]) * ARM[1];

/* A field's folds: cloth bunches inside a bent elbow and over the boots, and hangs in creases from the shoulder. */
const crease = (v, at, wide, waves) => { const k = 1 - abs(v - at) / wide; return k <= 0 ? 0 : k * k * (3 - 2 * k) * sin(v * waves); };

const jacketParts = (loose = 0) => [
  [bar([0, 1.355, -0.012], [0, 1.2, -0.006], 0.168 + loose, 0.158 + loose, 1.36), 0],
  [bar([0, 1.2, -0.006], [0, 0.93, -0.004], 0.155 + loose, 0.172 + loose, 1.27), 0.08],
  [bar([0, 1.425, -0.02], [0.165, 1.418, -0.02], 0.07 + loose, 0.066 + loose), 0.06],
  [bar([0, 1.5, -0.028], [0.11, 1.45, -0.024], 0.05, 0.045), 0.05],
  [egg([0.075, 1.325, 0.075], [0.09, 0.075, 0.05]), 0.05],
  [egg([0.095, 1.34, -0.095], [0.09, 0.1, 0.045]), 0.06],
  [bar(SHOULDER, ELBOW, 0.07 + loose, 0.056 + loose), 0.045],
  [bar(ELBOW, along(ELBOW, ARM, 0.21), 0.056 + loose, 0.045 + loose), 0.03],
  [bar(along(ELBOW, ARM, 0.215), along(ELBOW, ARM, 0.235), 0.047 + loose, 0.045 + loose), 0.008]
];
function jacketFolds(d, x, y, z) {
  const a = armAt(x, y, z), sleeve = smooth(0.2, 0.27, x), body = 1 - sleeve;
  let k = sleeve * (0.006 * crease(a, UPPER_ARM, 0.11, 150) * (0.6 + 0.4 * sin(z * 40)) + 0.004 * crease(a, 0.47, 0.07, 190));
  k += body * (0.006 * crease(y + 0.35 * x + 0.12 * z, 1.12, 0.13, 105) + 0.004 * crease(y - 0.5 * x, 1.0, 0.1, 120));
  return max(d + k, 0.868 + 0.02 * smooth(0.02, 0.14, x) - y) ;
}

const trouserParts = (loose = 0) => [
  [bar([0, 1.03, -0.005], [0, 0.93, -0.012], 0.142 + loose, 0.15 + loose, 1.25), 0],
  [egg([0.076, 0.905, -0.052], [0.092, 0.095, 0.082]), 0.05],
  [bar([0.09, 0.9, 0], J.knee, 0.092 + loose, 0.066 + loose), 0.035],
  [bar(J.knee, [0.112, 0.14, -0.012], 0.065 + loose, 0.06 + loose), 0.03],
  [egg([0.11, 0.35, -0.028], [0.066, 0.12, 0.066]), 0.03],
  [egg([0.105, 0.492, 0.03], [0.05, 0.062, 0.045]), 0.03]
];
function trouserFolds(d, x, y, z) {
  const k = 0.006 * crease(y + 0.25 * z, 0.5, 0.12, 125) + 0.007 * crease(y - 0.2 * z, 0.18, 0.09, 150) + 0.006 * crease(y - 0.6 * x + 0.3 * z, 0.83, 0.09, 110);
  return max(d + k, 0.112 - y);
}

const boot = solid([
  [block([0.112, 0.02, 0.052], [0.047, 0.02, 0.148], 0.014), 0],
  [egg([0.112, 0.045, 0.135], [0.049, 0.046, 0.07]), 0.02],
  [bar([0.112, 0.052, 0.1], [0.112, 0.12, -0.012], 0.044, 0.054), 0.03],
  [egg([0.112, 0.05, -0.052], [0.043, 0.046, 0.044]), 0.02],
  [bar([0.112, 0.1, -0.018], [0.112, 0.235, -0.014], 0.055, 0.054), 0.02]
], (d, x, y, z) => carve(max(d, -y), block([0.112, 0, 0.012], [0.08, 0.012, 0.028], 0.004)(x, y, z), 0.006));

/* The gloved hand, closed round a rope's thickness. Its own axes: f along the fingers, n out of the palm, t to the thumb. */
export const HAND = Object.freeze({ f: ARM, n: [ARM[1], -ARM[0], 0], t: [0, 0, 1], gripF: 0.088, gripN: 0.032 });
const inHand = (f, n, t) => [0, 1, 2].map((k) => WRIST[k] + HAND.f[k] * f + HAND.n[k] * n + HAND.t[k] * t);
function glove([t1, t2, t3] = [48, 112, 164], thumbIn = 1) {
  const parts = [[bar(inHand(-0.045, 0, 0), inHand(0.012, 0, 0), 0.036, 0.031), 0]];
  for (const t of [-0.026, 0, 0.026]) parts.push([bar(inHand(0.018, 0.001, t * 0.8), inHand(0.086, 0, t), 0.0165, 0.0135), 0.018]);
  const fingers = [[0.034, 0.041, 0.026, 0.021], [0.0115, 0.046, 0.029, 0.022], [-0.0115, 0.043, 0.027, 0.021], [-0.033, 0.035, 0.021, 0.018]];
  for (const [t, a, b, c] of fingers) {
    let f = 0.088, n = 0.001, r = 0.0112;
    for (const [len, turn] of [[a, t1], [b, t2], [c, t3]]) {
      const f1 = f + len * cos(turn * PI / 180), n1 = n + len * sin(turn * PI / 180);
      parts.push([bar(inHand(f, n, t), inHand(f1, n1, t), r, r - 0.0007), 0.004]);
      f = f1; n = n1; r -= 0.0007;
    }
  }
  parts.push([bar(inHand(0.02, 0.01, 0.026), inHand(0.05, 0.024, 0.05), 0.0165, 0.0135), 0.014]);
  parts.push([bar(inHand(0.05, 0.024, 0.05), inHand(0.082, lerp(0.034, 0.047, thumbIn), lerp(0.06, 0.046, thumbIn)), 0.013, 0.0115), 0.005]);
  parts.push([bar(inHand(0.082, lerp(0.034, 0.047, thumbIn), lerp(0.06, 0.046, thumbIn)), inHand(0.104, lerp(0.042, 0.062, thumbIn), lerp(0.058, 0.03, thumbIn)), 0.0115, 0.0105), 0.005]);
  return solid(parts);
}

const EYE = [0.031, 1.666, 0.0765];
const head = solid([
  [egg([0, 1.692, -0.008], [0.0765, 0.094, 0.098]), 0],
  [egg([0, 1.622, 0.024], [0.0585, 0.064, 0.064]), 0.045],
  [egg([0.04, 1.602, 0.022], [0.026, 0.03, 0.038]), 0.035],
  [egg([0, 1.571, 0.066], [0.027, 0.018, 0.02]), 0.03],
  [egg([0.046, 1.637, 0.05], [0.023, 0.025, 0.026]), 0.03],
  [bar([0.01, 1.686, 0.083], [0.052, 1.687, 0.062], 0.0105, 0.0085), 0.018],
  [egg([0.032, 1.667, 0.101], [0.019, 0.0125, 0.0165]), 0.014, 'cut'],
  [egg(EYE, [0.0165, 0.0145, 0.0155]), 0.005],
  [bar([0, 1.68, 0.087], [0, 1.642, 0.1045], 0.0075, 0.0115), 0.013],
  [egg([0.0105, 1.6365, 0.0965], [0.0085, 0.0075, 0.0105]), 0.008],
  [egg([0, 1.6065, 0.0835], [0.0245, 0.005, 0.0095]), 0.009],
  [egg([0, 1.5965, 0.0815], [0.0215, 0.0058, 0.0095]), 0.008],
  [egg([0.078, 1.658, -0.006], [0.0085, 0.031, 0.0195], -0.18), 0.008],
  [bar([0, 1.44, -0.03], [0, 1.6, -0.018], 0.062, 0.057), 0.025]
]);

const hair = solid([
  [egg([0, 1.7, -0.012], [0.0865, 0.1, 0.106]), 0],
  [egg([0, 1.75, 0.06], [0.055, 0.032, 0.04]), 0.04],
  [egg([0, 1.62, -0.07], [0.06, 0.05, 0.04]), 0.03],
  [bar([0.076, 1.68, 0.02], [0.074, 1.65, 0.022], 0.011, 0.008), 0.02],
  [block([0, 1.64, 0.13], [0.11, 0.092, 0.092], 0.05), 0.02, 'cut']
]);

/* An industrial helmet: dome, ridge, a peak, a rim, the rail for a lamp behind. */
const helmet = solid([
  [egg([0, 1.708, -0.006], [0.107, 0.122, 0.133]), 0],
  [bar([0, 1.822, 0.045], [0, 1.818, -0.07], 0.013, 0.012), 0.02],
  [bar([0.045, 1.806, 0.05], [0.045, 1.802, -0.07], 0.009, 0.009), 0.014],
  [block([0, 1.6, 0], [0.2, 0.1, 0.25], 0.005, 0.05), 0.004, 'cut'],
  [egg([0, 1.707, 0.072], [0.092, 0.0125, 0.1], 0.2), 0.012],
  [egg([0, 1.708, -0.004], [0.116, 0.0125, 0.142], 0.05), 0.008]
]);

const jacketBare = solid(jacketParts());
/** What lies on the jacket, `thick` m of it, where `region` is: its edges rounded off. */
const worn = (region, thick) => (x, y, z) => { const c = jacketBare(x, y, z), a = c - thick, b = region(abs(x), y, z), k = 0.022, h = max(k - abs(a - b), 0) / k; return max(max(a, b) + h * h * k * 0.25, 0.002 - c); };
/** A folded inflatable lifejacket: a flat yoke round the neck and down the chest. */
const yoke = solid([
  [bar([0.07, 1.115, 0.16], [0.082, 1.29, 0.16], 0.036, 0.046), 0],
  [bar([0.082, 1.29, 0.16], [0.1, 1.42, 0.09], 0.046, 0.044), 0.02],
  [bar([0.1, 1.42, 0.09], [0.1, 1.49, 0.0], 0.044, 0.042), 0.02],
  [bar([0.1, 1.49, 0.0], [0.06, 1.485, -0.1], 0.042, 0.042), 0.02],
  [bar([0.06, 1.485, -0.1], [0, 1.45, -0.135], 0.042, 0.045), 0.02]
]);
const inflatable = worn(yoke, 0.034);
/** A SOLAS lifejacket of foam: full lobes down the chest, over the shoulders, a thick collar behind the head. */
const lobes = solid([
  [block([0.09, 1.2, 0.18], [0.082, 0.14, 0.13], 0.03), 0],
  [bar([0.1, 1.31, 0.17], [0.115, 1.44, 0.08], 0.066, 0.058), 0.03],
  [bar([0.115, 1.44, 0.08], [0.11, 1.5, -0.03], 0.058, 0.055), 0.02],
  [bar([0.11, 1.5, -0.03], [0.05, 1.5, -0.12], 0.055, 0.06), 0.03],
  [block([0, 1.4, -0.17], [0.14, 0.14, 0.09], 0.03), 0.03]
], (d, x, y, z) => max(d, z > 0 ? 0.006 - x : -1));
const foamPad = worn(lobes, 0.062);
const headrest = bar([0.075, 1.555, -0.075], [0, 1.56, -0.115], 0.036, 0.04);
const foam = (x, y, z) => join(foamPad(x, y, z), headrest(abs(x), y, z), 0.03);

const collar = solid([
  [bar([0, 1.475, -0.026], [0, 1.535, -0.02], 0.083, 0.08), 0],
  [bar([0, 1.44, -0.03], [0, 1.6, -0.016], 0.068, 0.067), 0.004, 'cut'],
  [egg([0, 1.56, 0.075], [0.02, 0.06, 0.05]), 0.012, 'cut']
], (d, x, y, z) => max(d, y - 1.545 + 0.25 * max(0, z), 1.465 - y));

const bag = solid([
  [block([0, 1.255, -0.218], [0.142, 0.185, 0.062], 0.05), 0],
  [block([0, 1.185, -0.285], [0.112, 0.085, 0.03], 0.028), 0.012],
  [bar([0, 1.425, -0.2], [0.12, 1.4, -0.215], 0.03, 0.03), 0.03]
]);

/** The eyeballs, and a handheld VHF on the chest (the one thing on one side only). */
const eyes = solid([[egg([EYE[0], EYE[1], EYE[2] + 0.0035], [0.0142, 0.0058, 0.0143]), 0]]);
const radioBody = (() => { const a = block([-0.088, 1.3, 0.142], [0.03, 0.055, 0.018], 0.007), b = bar([-0.108, 1.35, 0.142], [-0.112, 1.455, 0.142], 0.0062, 0.005); return (x, y, z) => join(a(x, y, z), b(x, y, z), 0.004); })();

/* ── What each piece is: its field, how fine (m), where, and its kind (js/people3d.js paints by it) ────── */

/** cloth 0, skin 1, hard shell 2, rubber and leather 3, coated cloth 4 */
export const KIND = Object.freeze({ cloth: 0, skin: 1, shell: 2, boot: 3, coated: 4 });
const FIELDS = {
  jacket: { f: solid(jacketParts(0.004), jacketFolds), cell: 0.0165, box: [-0.62, 0.84, -0.22, 0.62, 1.58, 0.24], kind: KIND.cloth, bones: 'body' },
  trousers: { f: solid(trouserParts(0.003), trouserFolds), cell: 0.0165, box: [-0.24, 0.1, -0.2, 0.24, 1.16, 0.2], kind: KIND.cloth, bones: 'legs' },
  boots: { f: boot, cell: 0.012, box: [-0.2, -0.02, -0.12, 0.2, 0.32, 0.24], kind: KIND.boot, bones: 'legs' },
  gloves: { f: glove(), cell: 0.0062, box: [-0.76, 0.9, -0.09, 0.76, 1.18, 0.08], kind: KIND.coated, bones: 'hands' },
  loose: { f: glove([16, 38, 58], 0), cell: 0.0062, box: [-0.78, 0.86, -0.09, 0.78, 1.18, 0.1], kind: KIND.coated, bones: 'hands' },
  head: { f: head, cell: 0.0066, box: [-0.11, 1.44, -0.13, 0.11, 1.81, 0.15], kind: KIND.skin, bones: 'head' },
  eyes: { f: eyes, cell: 0.0034, box: [-0.052, 1.65, 0.06, 0.052, 1.682, 0.102], kind: KIND.shell, bones: 'head' },
  hair: { f: hair, cell: 0.011, box: [-0.11, 1.54, -0.14, 0.11, 1.83, 0.13], kind: KIND.cloth, bones: 'head' },
  helmet: { f: helmet, cell: 0.0088, box: [-0.14, 1.67, -0.17, 0.14, 1.86, 0.2], kind: KIND.shell, bones: 'head' },
  collar: { f: collar, cell: 0.0095, box: [-0.12, 1.44, -0.13, 0.12, 1.57, 0.09], kind: KIND.cloth, bones: 'body' },
  inflatable: { f: inflatable, cell: 0.0115, box: [-0.19, 1.04, -0.24, 0.19, 1.58, 0.26], kind: KIND.coated, bones: 'body' },
  foam: { f: foam, cell: 0.0135, box: [-0.22, 1.02, -0.28, 0.22, 1.63, 0.29], kind: KIND.coated, bones: 'body' },
  bag: { f: bag, cell: 0.0165, box: [-0.2, 1.03, -0.36, 0.2, 1.49, -0.1], kind: KIND.cloth, bones: 'chest' },
  radio: { f: radioBody, cell: 0.0065, box: [-0.14, 1.22, 0.1, -0.04, 1.48, 0.18], kind: KIND.shell, bones: 'chest' }
};

/** Which garment a piece is to the paint (js/people3d.js draws its tape, yoke, brows and irises by it, from the place on it). */
export const GARMENT = Object.freeze({ jacket: 1, trousers: 2, boots: 3, inflatable: 4, foam: 5, bag: 6, head: 7, eyes: 8 });

/* ── The mesh of a field ───────────────────────────────────────────────── */

const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];

/** A field's mesh within `box`, cells of `h` m: { pos, nor, idx }. Naive surface nets, each point then drawn onto the surface. Yields as it goes. */
function* surface(f, box, h) {
  const nx = Math.ceil((box[3] - box[0]) / h) + 1, ny = Math.ceil((box[4] - box[1]) / h) + 1, nz = Math.ceil((box[5] - box[2]) / h) + 1;
  const at = (i, j, k) => i + nx * (j + ny * k), val = new Float32Array(nx * ny * nz).fill(NaN), cell = new Int32Array(nx * ny * nz).fill(-1);
  const X = (i) => box[0] + i * h, Y = (j) => box[1] + j * h, Z = (k) => box[2] + k * h;
  const value = (i, j, k) => { const q = at(i, j, k), v = val[q]; return v === v ? v : (val[q] = f(X(i), Y(j), Z(k))); };
  const pos = [], nor = [], idx = [], g = [0, 0, 0], c = new Float32Array(8);
  const e = h * 0.18;
  const slope = (x, y, z) => { g[0] = (f(x + e, y, z) - f(x - e, y, z)) / (2 * e); g[1] = (f(x, y + e, z) - f(x, y - e, z)) / (2 * e); g[2] = (f(x, y, z + e) - f(x, y, z - e)) / (2 * e); };
  // By blocks: where the field at a block's middle is further off than its corners, nothing of the surface is in it.
  const N = 5, reach = N * h * 0.5 * 1.7321 * 1.45;
  let worked = 0;
  for (let bk = 0; bk < nz - 1; bk += N) for (let bj = 0; bj < ny - 1; bj += N) for (let bi = 0; bi < nx - 1; bi += N) {
    if (++worked % 6 === 0) yield;
    if (abs(f(X(bi + N / 2), Y(bj + N / 2), Z(bk + N / 2))) > reach) continue;
    for (let k = bk; k < min(bk + N, nz - 1); k++) for (let j = bj; j < min(bj + N, ny - 1); j++) for (let i = bi; i < min(bi + N, nx - 1); i++) {
      let inside = 0;
      for (let q = 0; q < 8; q++) { c[q] = value(i + (q & 1), j + (q >> 1 & 1), k + (q >> 2)); if (c[q] < 0) inside++; }
      if (!inside || inside === 8) continue;
      let sx = 0, sy = 0, sz = 0, n = 0;
      for (const [a, b] of EDGES) {
        if (c[a] < 0 === c[b] < 0) continue;
        const t = c[a] / (c[a] - c[b]);
        sx += (a & 1) + t * ((b & 1) - (a & 1)); sy += (a >> 1 & 1) + t * ((b >> 1 & 1) - (a >> 1 & 1)); sz += (a >> 2) + t * ((b >> 2) - (a >> 2)); n++;
      }
      let x = X(i + sx / n), y = Y(j + sy / n), z = Z(k + sz / n);
      for (let r = 0; r < 2; r++) {
        slope(x, y, z);
        const d = f(x, y, z), g2 = max(0.2, g[0] * g[0] + g[1] * g[1] + g[2] * g[2]), s = clamp(d / g2, -0.4 * h, 0.4 * h);
        x -= g[0] * s; y -= g[1] * s; z -= g[2] * s;
      }
      slope(x, y, z);
      const l = hypot(g[0], g[1], g[2]) || 1;
      cell[at(i, j, k)] = pos.length / 3;
      pos.push(x, y, z); nor.push(g[0] / l, g[1] / l, g[2] / l);
    }
  }
  const quad = (a, b, c2, d, flip) => {
    if (a < 0 || b < 0 || c2 < 0 || d < 0) return;
    const far = (p, q) => (pos[p * 3] - pos[q * 3]) ** 2 + (pos[p * 3 + 1] - pos[q * 3 + 1]) ** 2 + (pos[p * 3 + 2] - pos[q * 3 + 2]) ** 2;
    if (!flip) [b, d] = [d, b];
    if (far(a, c2) <= far(b, d)) idx.push(a, b, c2, a, c2, d); else idx.push(a, b, d, b, c2, d);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    if (cell[at(i, j, k)] < 0) continue;
    const v = val[at(i, j, k)] < 0;
    if (v !== val[at(i + 1, j, k)] < 0) quad(cell[at(i, j, k)], cell[at(i, j - 1, k)], cell[at(i, j - 1, k - 1)], cell[at(i, j, k - 1)], v);
    if (v !== val[at(i, j + 1, k)] < 0) quad(cell[at(i, j, k)], cell[at(i, j, k - 1)], cell[at(i - 1, j, k - 1)], cell[at(i - 1, j, k)], v);
    if (v !== val[at(i, j, k + 1)] < 0) quad(cell[at(i, j, k)], cell[at(i - 1, j, k)], cell[at(i - 1, j - 1, k)], cell[at(i, j - 1, k)], v);
  }
  return { pos, nor, idx };
}

/** A band `wide` × `thick` (m) laid along `path` over the surface of `f`, `lift` off it. */
export function strap(f, path, wide, thick, { lift = 0, steps = 10, closed = false } = {}) {
  const pos = [], nor = [], idx = [], n = path.length, pts = [], last = closed ? n : n - 1;
  const P = (i) => path[closed ? (i + n) % n : clamp(i, 0, n - 1)];
  const slope = (p) => { const e = 0.003, g = [0, 1, 2].map((k) => { const a = [...p], b = [...p]; a[k] += e; b[k] -= e; return (f(...a) - f(...b)) / (2 * e); }), l = hypot(...g) || 1; return [g.map((v) => v / l), l]; };
  for (let i = 0; i < last; i++) for (let s = 0; s < steps + (i === last - 1 && !closed ? 1 : 0); s++) {
    const t = s / steps, [a, b, c, d] = [P(i - 1), P(i), P(i + 1), P(i + 2)];
    const p = [0, 1, 2].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t));
    for (let r = 0; r < 4; r++) { const [g, l] = slope(p), o = clamp(f(...p) / l, -0.05, 0.05); for (let k = 0; k < 3; k++) p[k] -= g[k] * o; }
    pts.push([p, slope(p)[0]]);
  }
  const m = pts.length, sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  // Across: flat on top, its edges turned down onto the cloth.
  const RIM = [[-0.5, 0, -1, 0], [-0.5, 0.75, -0.7, 0.7], [-0.36, 1, 0, 1], [0.36, 1, 0, 1], [0.5, 0.75, 0.7, 0.7], [0.5, 0, 1, 0]];
  pts.forEach(([p, up], i) => {
    const q0 = pts[closed ? (i + m - 1) % m : max(0, i - 1)][0], q1 = pts[closed ? (i + 1) % m : min(m - 1, i + 1)][0];
    const w = cross(up, sub(q1, q0)), l = hypot(...w) || 1;
    for (const [a, b, na, nb] of RIM) for (let k = 0, side; k < 3; k++) { side = w[k] / l; pos.push(p[k] + side * a * wide + up[k] * (lift + (b ? b * thick : -0.004))); nor.push(side * na + up[k] * nb); }
  });
  const R = RIM.length;
  for (let i = 0; i < (closed ? m : m - 1); i++) for (let r = 0; r < R - 1; r++) { const a = i * R + r, b = ((i + 1) % m) * R + r; idx.push(a, a + 1, b + 1, a, b + 1, b); }
  return { pos, nor, idx };
}

/* ── The bones a point goes with ───────────────────────────────────────── */

/** Writes up to four [bone, share] for a point of a piece whose `bones` are 'body', 'legs', 'hands', 'head' or 'chest'. */
export function weigh(bones, px, y, z, out) {
  out.length = 0;
  const x = abs(px), side = px >= 0 ? 0 : LIMB.length;
  const add = (bone, w) => { if (w > 0.004) out.push([bone, w]); };
  const limb = (name, w) => add(S[name] + side, w);
  /** Across a joint at `v` = 0: what is before it, its half bone, what is after it. */
  const bend = (v, wide) => { const t = smooth(-wide, wide, v), h = 1 - abs(2 * t - 1); return [(1 - t) * (1 - h * 0.85), h * 0.85, t * (1 - h * 0.85)]; };
  if (bones === 'head') { const t = smooth(1.5, 1.585, y); add(B.neck, 1 - t); add(B.head, t); }
  else if (bones === 'chest') add(B.chest, 1);
  else if (bones === 'hands') { const t = smooth(-0.03, -0.004, armAt(px, y, z) - UPPER_ARM - FOREARM); limb('forearm', 1 - t); limb('hand', t); }
  else if (bones === 'legs') {
    if (y > 0.7) {
      const v = (J.hip[1] - y) * 0.92 + (x - 0.08) * 0.4, [a, h, c] = bend(v + 0.015, 0.1), mid = smooth(0, 0.05, x);
      add(B.spine, smooth(1.0, 1.12, y) * a); add(B.hips, (1 - smooth(1.0, 1.12, y)) * a + (h + c) * (1 - mid)); limb('hipHalf', h * mid); limb('thigh', c * mid);
    } else if (y > 0.26) { const [a, h, c] = bend(J.knee[1] - y, 0.075); limb('thigh', a); limb('kneeHalf', h); limb('shin', c); }
    else { const t = smooth(-0.035, 0.035, J.ankle[1] + 0.02 - y); limb('shin', 1 - t); limb('foot', t); }
  } else {
    const a = armAt(px, y, z), off = hypot(x - SHOULDER[0] - ARM[0] * a, y - SHOULDER[1] - ARM[1] * a);
    // The sleeve from about the seam out, and less of it the further under the arm.
    const sleeve = smooth(0.13, 0.2, x) * (1 - smooth(0.075, 0.15, off) * (1 - smooth(0.22, 0.3, x)));
    if (a > 0.17 && sleeve > 0.5) { const [u, h, c] = bend(a - UPPER_ARM, 0.07); limb('upperArm', u); limb('elbowHalf', h); limb('forearm', c); }
    else {
      const [t0, h, u] = bend(a - 0.005, 0.085), arm = (h + u) * sleeve, rest = 1 - arm;
      limb('shoulderHalf', h * sleeve); limb('upperArm', u * sleeve);
      const cl = smooth(0.05, 0.15, x) * smooth(1.28, 1.4, y) * 0.8;
      limb('clavicle', rest * cl);
      const r = rest * (1 - cl), n = smooth(1.47, 1.55, y), c = smooth(1.13, 1.27, y), s = smooth(0.98, 1.1, y);
      add(B.neck, r * n * 0.6); add(B.chest, r * (c - n * 0.6)); add(B.spine, r * (s - c)); add(B.hips, r * (1 - s));
      void t0;
    }
  }
  out.sort((p, q) => q[1] - p[1]);
  if (out.length > 4) out.length = 4;
  let sum = 0;
  for (const o of out) sum += o[1];
  for (const o of out) o[1] /= sum || 1;
  return out;
}

/* ── The pieces ────────────────────────────────────────────────────────── */

/** What shades what: how open a point is, felt with a few steps out along its normal. */
const NEAR = [FIELDS.jacket.f, FIELDS.trousers.f, FIELDS.head.f, FIELDS.helmet.f, FIELDS.inflatable.f, FIELDS.boots.f];
function openness(name, x, y, z, nx, ny, nz) {
  let o = 1;
  for (const r of [0.02, 0.05, 0.11]) {
    const qx = x + nx * r, qy = y + ny * r, qz = z + nz * r;
    let d = r;
    for (let i = 0; i < NEAR.length; i++) {
      if (i === 3 && name === 'hair') continue;
      if (qy < 1.4 && i === 3 || qy > 1.3 && (i === 1 || i === 5) || qy < 1.0 && i === 4) continue;
      d = min(d, NEAR[i](qx, qy, qz));
    }
    o -= 0.3 * (1 - clamp(d / r, 0, 1));
  }
  return clamp(o, 0.25, 1);
}

const STRAPS = {
  belt: () => { const ring = []; for (let i = 0; i < 16; i++) { const a = i / 16 * 2 * PI; ring.push([sin(a) * 0.17, 1.135, cos(a) * 0.13]); } return [strap(FIELDS.jacket.f, ring, 0.04, 0.005, { steps: 3, closed: true }), strap(FIELDS.jacket.f, [[-0.028, 1.135, 0.14], [0, 1.135, 0.14], [0.028, 1.135, 0.14]], 0.05, 0.016, { steps: 2 })]; },
  chin: () => [1, -1].flatMap((e) => [strap(FIELDS.head.f, [[e * 0.076, 1.692, 0.03], [e * 0.071, 1.65, 0.034], [e * 0.052, 1.595, 0.04], [0, 1.558, 0.05]], 0.014, 0.003, { steps: 5 }), strap(FIELDS.head.f, [[e * 0.076, 1.692, -0.04], [e * 0.078, 1.655, 0.022], [e * 0.056, 1.6, 0.036]], 0.014, 0.003, { steps: 4 })]),
  bagStraps: () => [1, -1].map((e) => strap(FIELDS.jacket.f, [[e * 0.08, 1.38, -0.14], [e * 0.1, 1.47, -0.03], [e * 0.125, 1.42, 0.07], [e * 0.145, 1.3, 0.1], [e * 0.165, 1.18, 0.05], [e * 0.15, 1.12, -0.09]], 0.05, 0.01, { steps: 5 })),
};

/**
 * Makes a piece's mesh a little at a time (each next() well under a millisecond or two) and returns it: { pos, nor, idx, mark
 * (kind, garment, how open: three a point), skinIndex, skinWeight }. `coarse` a cell's size against the finest.
 */
export function* pieceJob(name, coarse = 1) {
  let mesh, bones, kind;
  if (STRAPS[name]) {
    mesh = { pos: [], nor: [], idx: [] };
    for (const s of STRAPS[name]()) { const o = mesh.pos.length / 3; mesh.pos.push(...s.pos); mesh.nor.push(...s.nor); mesh.idx.push(...s.idx.map((i) => i + o)); }
    bones = name === 'chin' ? 'head' : 'body'; kind = KIND.boot;
  } else {
    const F = FIELDS[name];
    mesh = yield* surface(F.f, F.box, F.cell * (name === 'eyes' ? 1 : coarse)); bones = F.bones; kind = F.kind;
  }
  const { pos, nor, idx } = mesh, n = pos.length / 3, mark = new Float32Array(n * 3), skinIndex = new Uint16Array(n * 4), skinWeight = new Float32Array(n * 4), w = [];
  const garment = GARMENT[name] ?? 0, plain = name === 'gloves' || name === 'loose' || name === 'eyes';
  for (let i = 0; i < n; i++) {
    if (i % 60 === 59) yield;
    const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
    mark[i * 3] = kind; mark[i * 3 + 1] = garment;
    mark[i * 3 + 2] = plain ? 1 : openness(name, x, y, z, nor[i * 3], nor[i * 3 + 1], nor[i * 3 + 2]);
    weigh(bones, x, y, z, w);
    w.forEach(([b, share], k) => { skinIndex[i * 4 + k] = b; skinWeight[i * 4 + k] = share; });
  }
  return { pos: Float32Array.from(pos), nor: Float32Array.from(nor), idx: Uint32Array.from(idx), mark, skinIndex, skinWeight };
}
