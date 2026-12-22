/* The wheelhouse's own furniture (js/wheelhouse3d.js, Full FX): the pilot chair, the steering stand, the engine
   telegraph and the chart table, built in code. Each is one geometry with what every vertex is made of (`aKind`,
   js/cabin-light.js KIND), so the cabin's light falls on it as on the panelling, at one draw call a device.

   Each stands on y = 0, metres, and faces +z: whoever sits in the chair looks along it, whoever stands to the helm,
   the telegraph or the table stands on that side.

   Lettering is strokes laid on the face, not a picture, so there is no sheet to paint. The dark of the corners is
   worked out once, when a device is built (`openness`). Free of the DOM. */
import { KIND, roundedBox } from './cabin-light.js';

// What things are made of: a colour (sRGB) and a kind.
const M = {
  cast: [0x46545c, 'paint'], pale: [0x7f8b8e, 'paint'], case: [0x3a464d, 'plastic'], panel: [0x1f282e, 'plastic'], black: [0x151b1f, 'rubber'],
  grip: [0x20272c, 'rubber'], steel: [0xb0b9b8, 'steel'], alu: [0x889399, 'steel'], brass: [0xa98a4c, 'steel'],
  hide: [0x26395a, 'leather'], bolster: [0x1c2b45, 'leather'], piping: [0x77849a, 'leather'], shell: [0x20292f, 'plastic'],
  wood: [0x94612f, 'wood'], edge: [0x74471f, 'wood'], ink: [0xc3cacc, 'plastic'], dim: [0x87949b, 'plastic'], dial: [0x12181c, 'plastic'],
  green: [0x2c7d4c, 'plastic'], red: [0xa82f26, 'plastic'], amber: [0xb9832a, 'plastic'], yellow: [0xc9a02c, 'plastic'], key: [0x46545c, 'plastic'],
  enamel: [0x22463a, 'paint'], inside: [0x8f9690, 'paint'], paper: [0xb9b5a4, 'paper']
};

// Letters as strokes on a grid 4 wide and 6 high: lines apart by a space, points as two digits.
const FONT = {
  A: '00 04 26 44 40|03 43', B: '00 06 36 45 44 33 03|33 42 41 30 00', C: '45 36 16 05 01 10 30 41', D: '00 06 26 44 42 20 00', E: '46 06 00 40|03 33',
  F: '46 06 00|03 33', G: '45 36 16 05 01 10 30 41 43 23', H: '00 06|40 46|03 43', I: '20 26', K: '00 06|46 03 40', L: '06 00 40', M: '00 06 23 46 40', N: '00 06 40 46', O: '10 01 05 16 36 45 41 30 10', P: '00 06 36 45 44 33 03',
  R: '00 06 36 45 44 33 03|23 40', S: '45 36 16 05 04 33 42 41 30 10 01', T: '06 46|26 20', U: '06 01 10 30 41 46', V: '06 20 46', W: '06 10 23 30 46', Y: '06 23 46|23 20',
  0: '10 01 05 16 36 45 41 30 10', 1: '15 26 20', 2: '05 16 36 45 44 00 40', 3: '05 16 36 45 33 42 41 30 10 01', 4: '30 36 02 42'
};

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const ease = (lo, hi, x) => { const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo))); return t * t * (3 - 2 * t); };
const RAD = Math.PI / 180;

/** Gathers a device's parts as triangles, each part in the frame it is made in. */
function kit(THREE) {
  const pos = [], nor = [], col = [], kind = [], tint = new THREE.Color(), v = new THREE.Vector3(), n3 = new THREE.Matrix3();
  let frame = new THREE.Matrix4();
  const put = (p, n, [hex, made], shade = 1) => {
    v.set(p[0], p[1], p[2]).applyMatrix4(frame); pos.push(v.x, v.y, v.z);
    v.set(n[0], n[1], n[2]).applyMatrix3(n3.setFromMatrix4(frame)).normalize(); nor.push(v.x, v.y, v.z);
    tint.set(hex); col.push(tint.r * shade, tint.g * shade, tint.b * shade);
    kind.push(KIND[made]);
  };
  const k = {
    /** What `fn` makes stands at `at`, turned by `rot` (x, y, z), `scale` times its size. */
    in(at, rot, fn, scale = 1) {
      const outer = frame;
      frame = outer.clone().multiply(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...(rot ?? [0, 0, 0]))).scale(new THREE.Vector3(scale, scale, scale)).setPosition(...at));
      fn();
      frame = outer;
    },
    /**
     * A closed skin of triangles, `t` its corners three by three ([x, y, z, shade]), turned outside out; smooth
     * wherever two faces meet at less than `crease` degrees. The last `hidden` corners are of faces no one sees.
     */
    solid(t, mat, crease = 42, hidden = 0) {
      const faces = [];
      let volume = 0;
      for (let i = 0; i < t.length; i += 3) {
        const [a, b, c] = [t[i], t[i + 1], t[i + 2]], n = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
        if (Math.hypot(...n) < 1e-10) continue;
        volume += a[0] * n[0] + a[1] * n[1] + a[2] * n[2];
        if (i < t.length - hidden) faces.push({ v: [a, b, c], n, u: unit(n) });
      }
      if (volume < 0) for (const f of faces) { f.v.reverse(); f.n = f.n.map((x) => -x); f.u = f.u.map((x) => -x); }
      const round = new Map(), m = Math.round, at = (p) => ((m(p[0] * 2e4) + 65536) * 131072 + m(p[1] * 2e4) + 65536) * 131072 + m(p[2] * 2e4) + 65536, limit = Math.cos(crease * RAD);
      for (const f of faces) for (const p of f.v) { const key = at(p); const l = round.get(key); if (l) l.push(f); else round.set(key, [f]); }
      for (const f of faces) for (const p of f.v) {
        const n = [0, 0, 0];
        for (const g of round.get(at(p))) if (g.u[0] * f.u[0] + g.u[1] * f.u[1] + g.u[2] * f.u[2] > limit) { n[0] += g.n[0]; n[1] += g.n[1]; n[2] += g.n[2]; }
        put(p, unit(n), p[4] ?? mat, p[3] ?? 1);
      }
    },
    /** A skin over rings of as many points each; `loop` joins the last to the first, else both ends are closed (the first left out where it is not seen, `foot` false). */
    skin(rings, mat, { loop = false, crease = 42, foot = true } = {}) {
      const t = [], m = rings[0].length;
      for (let i = 0; i < rings.length - (loop ? 0 : 1); i++) {
        const a = rings[i], b = rings[(i + 1) % rings.length];
        for (let j = 0; j < m; j++) { const l = (j + 1) % m; t.push(a[j], b[j], b[l], a[j], b[l], a[l]); }
      }
      let hidden = 0;
      if (!loop) for (const [r, back] of [[rings.at(-1), true], [rings[0], false]]) {
        const from = t.length;
        const c = [0, 1, 2].map((x) => r.reduce((s, p) => s + p[x], 0) / m);
        if (r[0][3] !== undefined) c.push(r[0][3]);
        if (Math.hypot(r[0][0] - c[0], r[0][1] - c[1], r[0][2] - c[2]) > 1e-5) for (let j = 0; j < m; j++) { const l = (j + 1) % m; if (back) t.push(c, r[l], r[j]); else t.push(c, r[j], r[l]); }
        if (!back && !foot) hidden = t.length - from;
      }
      k.solid(t, mat, crease, hidden);
    },
    /** Turned about y: `profile` as [radius, y] from below up. */
    turned(profile, mat, at = [0, 0, 0], { seg = 20, rot = null, crease = 32, foot = false } = {}) {
      k.in(at, rot, () => k.skin(profile.map(([r, y, s]) => Array.from({ length: seg }, (_, i) => { const a = i / seg * 2 * Math.PI; return [r * Math.sin(a), y, r * Math.cos(a), s ?? 1]; })), mat, { crease, foot }));
    },
    /** A tube of radius `r` along `path`; `loop` closes it. */
    tube(path, r, mat, { seg = 8, loop = false } = {}) {
      const n = path.length, rings = [];
      let side = null;
      for (let i = 0; i < n; i++) {
        const a = path[loop ? (i + n - 1) % n : Math.max(0, i - 1)], b = path[loop ? (i + 1) % n : Math.min(n - 1, i + 1)], d = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
        side ??= unit(cross(d, Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
        const up = unit(cross(side, d)); side = unit(cross(d, up));
        const R = typeof r === 'function' ? r(i / (n - 1)) : r;
        rings.push(Array.from({ length: seg }, (_, j) => { const w = j / seg * 2 * Math.PI, c = Math.cos(w) * R, s = Math.sin(w) * R; return [0, 1, 2].map((x) => path[i][x] + side[x] * c + up[x] * s); }));
      }
      k.skin(rings, mat, { loop, crease: 60 });
    },
    /** A flat shape in x and y, `deep` along z about 0, its edges bevelled by `bevel`. */
    plate(shape, deep, mat, { bevel = 0.002, crease = 30 } = {}) {
      const p = [...shape], z = deep / 2;
      if (p.reduce((s, a, i) => { const b = p[(i + 1) % p.length]; return s + a[0] * b[1] - b[0] * a[1]; }, 0) < 0) p.reverse();
      // Each corner drawn in by the bevel.
      const inner = p.map((q, i) => {
        const a = p[(i + p.length - 1) % p.length], b = p[(i + 1) % p.length], u = unit([q[0] - a[0], q[1] - a[1], 0]), w = unit([b[0] - q[0], b[1] - q[1], 0]);
        const m = unit([-(u[1] + w[1]), u[0] + w[0], 0]), s = bevel / Math.max(0.4, m[0] * -u[1] + m[1] * u[0]);
        return [q[0] + m[0] * s, q[1] + m[1] * s];
      });
      const ring = (s, h) => s.map((q) => [q[0], q[1], h]), R = [ring(inner, -z), ring(p, bevel - z), ring(p, z - bevel), ring(inner, z)], t = [], m = p.length;
      for (let i = 0; i < 3; i++) for (let j = 0; j < m; j++) { const l = (j + 1) % m; t.push(R[i][j], R[i][l], R[i + 1][l], R[i][j], R[i + 1][l], R[i + 1][j]); }
      for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(inner.map((q) => new THREE.Vector2(q[0], q[1])), [])) t.push(R[3][a], R[3][b], R[3][c], R[0][a], R[0][c], R[0][b]);
      k.solid(t, mat, crease);
    },
    box(w, h, d, at, mat, { rot = null, r = 0.005, plain = Math.min(w, h, d) < 0.0125 } = {}) {
      const g = plain ? new THREE.BoxGeometry(w, h, d) : roundedBox(THREE, w, h, d, r), { position: P, normal: N } = g.attributes;
      k.in(at, rot, () => { for (let i = 0; i < g.index.count; i++) { const j = g.index.getX(i); put([P.getX(j), P.getY(j), P.getZ(j)], [N.getX(j), N.getY(j), N.getZ(j)], mat); } });
      g.dispose();
    },
    /** A screw or bolt head standing out of a face along its frame's y. */
    bolt(at, rot = null, r = 0.007, mat = M.steel) { k.turned([[r, 0], [r * 0.86, r * 0.6]], mat, at, { seg: 6, rot, crease: 20 }); },
    /* Laid on a face in x and y of its frame, looking out along z. */
    flat(p, mat, z = 0) { for (let i = 2; i < p.length; i++) for (const q of [p[0], p[i - 1], p[i]]) put([q[0], q[1], z], [0, 0, 1], mat); },
    /** A band of a dial from angle `a` to `b` (degrees clockwise from its top), between two radii. */
    band(r0, r1, a, b, mat, z = 0, step = 9) {
      if (a > b) [a, b] = [b, a];
      const n = Math.max(1, Math.round(Math.abs(b - a) / step)), at = (r, i) => { const w = (a + (b - a) * i / n) * RAD; return [r * Math.sin(w), r * Math.cos(w)]; };
      for (let i = 0; i < n; i++) k.flat([at(r0, i), at(r0, i + 1), at(r1, i + 1), at(r1, i)], mat, z);
    },
    /** A line on a face, `w` broad. */
    line(a, b, w, mat, z = 0) {
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, x = (b[1] - a[1]) / l * w / 2, y = -(b[0] - a[0]) / l * w / 2;
      k.flat([[a[0] - x, a[1] - y], [a[0] + x, a[1] + y], [b[0] + x, b[1] + y], [b[0] - x, b[1] - y]], mat, z);
    },
    /** `text` about (x, y), `h` high, turned by `turn` degrees clockwise. */
    text(text, x, y, h, mat = M.ink, z = 0, turn = 0) {
      const s = h / 6, pitch = 5.8 * s, c = Math.cos(turn * RAD), d = Math.sin(turn * RAD);
      [...text].forEach((ch, i) => {
        const x0 = (i - (text.length - 1) / 2) * pitch - 2 * s;
        for (const run of (FONT[ch] ?? '').split('|')) {
          const q = run.split(' ').filter(Boolean).map((e) => { const u = x0 + +e[0] * s, w = (+e[1] - 3) * s; return [x + u * c + w * d, y - u * d + w * c]; });
          for (let j = 1; j < q.length; j++) k.line(q[j - 1], q[j], h * 0.15, mat, z);
        }
      });
    },
    finish() { return weld(THREE, pos, nor, col, kind); }
  };
  return k;
}

/**
 * How open each corner `P` with its normal `N` is, 0.4 … 1: from every one sixteen short rays through a grid of 2 cm
 * cells that the parts (triangles `pos`) fill, the deck under them too.
 */
function openness(pos, P, N) {
  const cell = 0.02, reach = 11, SX = 128, SY = 96, full = new Uint8Array(SX * SX * SY), id = (x, y, z) => ((Math.floor(y / cell) + 8) * SX + Math.floor(x / cell) + SX / 2) * SX + Math.floor(z / cell) + SX / 2;
  const span = (i, j) => Math.hypot(pos[i] - pos[j], pos[i + 1] - pos[j + 1], pos[i + 2] - pos[j + 2]);
  for (let i = 0; i < pos.length; i += 9) {
    const n = Math.ceil(Math.max(span(i, i + 3), span(i, i + 6), span(i + 3, i + 6)) / (cell * 0.8));
    for (let a = 0; a <= n; a++) for (let b = 0; a + b <= n; b++) {
      const u = n ? a / n : 0, w = n ? b / n : 0, s = 1 - u - w;
      full[id(pos[i] * s + pos[i + 3] * u + pos[i + 6] * w, pos[i + 1] * s + pos[i + 4] * u + pos[i + 7] * w, pos[i + 2] * s + pos[i + 5] * u + pos[i + 8] * w)] = 1;
    }
  }
  const rays = Array.from({ length: 16 }, (_, i) => { const y = 1 - (i + 0.5) / 8, r = Math.sqrt(1 - y * y), a = i * 2.39996; return [r * Math.cos(a), y, r * Math.sin(a)]; });
  return Float32Array.from({ length: P.length / 3 }, (_, i) => {
    const nx = N[i * 3], ny = N[i * 3 + 1], nz = N[i * 3 + 2], x = P[i * 3] + nx * cell * 1.8, y = P[i * 3 + 1] + ny * cell * 1.8, z = P[i * 3 + 2] + nz * cell * 1.8;
    let hit = 0, all = 0;
    for (const d of rays) {
      const c = d[0] * nx + d[1] * ny + d[2] * nz;
      if (c < 0.2) continue;
      all += c;
      for (let s = 0; s < reach; s++) {
        const t = cell * s, h = y + d[1] * t;
        if (h < 0 || full[id(x + d[0] * t, h, z + d[2] * t)]) { hit += c * (1 - s / reach * 0.7); break; }
      }
    }
    return 1 - 0.62 * hit / all;
  });
}

/** One indexed geometry, corners that are alike shared, and dark where parts stand close. */
function weld(THREE, pos, nor, col, kind) {
  const g = new THREE.BufferGeometry(), P = [], N = [], C = [], K = [], idx = [], seen = new Map(), m = Math.round;
  for (let i = 0; i < kind.length; i++) {
    const j = i * 3;
    // Two whole numbers under 2^53: the place to 0.1 mm, and the rest.
    const where = (m(pos[j] * 1e4) + 16384) * 1073741824 + (m(pos[j + 1] * 1e4) + 1024) * 32768 + m(pos[j + 2] * 1e4) + 16384;
    const what = (((m(nor[j] * 60) + 60) * 128 + m(nor[j + 1] * 60) + 60) * 128 + m(nor[j + 2] * 60) + 60) * 2147483648 + ((m(col[j] * 400) * 512 + m(col[j + 1] * 400)) * 512 + m(col[j + 2] * 400)) * 9 + kind[i];
    let here = seen.get(where);
    if (!here) seen.set(where, here = []);
    let at = here.find((e) => e[0] === what)?.[1];
    if (at === undefined) { here.push([what, at = K.length]); for (let a = 0; a < 3; a++) { P.push(pos[j + a]); N.push(nor[j + a]); C.push(col[j + a]); } K.push(kind[i]); }
    idx.push(at);
  }
  openness(pos, P, N).forEach((o, i) => { for (let a = 0; a < 3; a++) C[i * 3 + a] *= o; });
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setAttribute('aKind', new THREE.Float32BufferAttribute(K, 1));
  g.setIndex(idx);
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

const arc = (cx, cy, r, a, b, n) => Array.from({ length: n + 1 }, (_, i) => { const w = (a + (b - a) * i / n) * RAD; return [cx + r * Math.sin(w), cy + r * Math.cos(w)]; });
/** A rectangle's outline with round corners. */
const round = (w, h, r, n = 3, x = 0, y = 0) => [[1, 1, 0], [1, -1, 90], [-1, -1, 180], [-1, 1, 270]].flatMap(([sx, sy, a]) => arc(x + sx * (w / 2 - r), y + sy * (h / 2 - r), r, a, a + 90, n));
/** A round-cornered cross-section at height y for a skin that goes up, its height rising by `slope` a metre towards -z. */
const storey = (y, w, d, z, r, slope = 0, n = 3) => round(w, d, r, n).map(([a, b]) => [a, y - (b + z) * slope, b + z]);
/** Points along a smooth curve through `p`. */
const curve = (THREE, p, n) => new THREE.CatmullRomCurve3(p.map((q) => new THREE.Vector3(...q))).getPoints(n).map((q) => [q.x, q.y, q.z]);

/* ── The pilot chair ───────────────────────────────────────────────────── */

/**
 * A line in the chair's middle plane from [y, z], `len` long, its slope (degrees from ahead, up) given by `angle(b)`;
 * its cushion is on the upper side of it (`side` 1) or the forward (-1). Returns what is at b: [y, z, up, ahead].
 */
function spine([y, z], len, angle, side) {
  const steps = 60, at = [[y, z]];
  for (let i = 0; i < steps; i++) { const a = angle((i + 0.5) / steps * len) * RAD; y += Math.sin(a) * len / steps; z += Math.cos(a) * len / steps; at.push([y, z]); }
  return (b) => { const f = Math.min(steps, Math.max(0, b / len * steps)), i = Math.min(steps - 1, Math.floor(f)), t = f - i, a = angle(b) * RAD; return [at[i][0] + (at[i + 1][0] - at[i][0]) * t, at[i][1] + (at[i + 1][1] - at[i][1]) * t, Math.cos(a) * side, -Math.sin(a) * side]; };
}

/**
 * An upholstered cushion along `line`: `half(b)` its half breadth, `thick` its depth, `r` the roundness of its edges.
 * `seams` are the stitched lines across its middle panel, `wing` how high the bolsters outside it stand, `corner` how
 * round its corners are at its near and its far end, `nose` how round that far end is through its depth.
 */
function cushion(k, { line, len, half: breadth, thick, r, seams = [], wing = 0, panel = 0.62, mat = M.hide, side = M.bolster, piping = true, across = null, rows = 5, corner = [0, 0], nose = r }) {
  const D = 0.008, cut = (c, d) => (d < c ? c - Math.sqrt(c * c - (c - d) ** 2) : 0), half = (b) => breadth(b) - cut(corner[0], b) - cut(corner[1], len - b);
  const ends = [0, 0.3 * r, ...[0.1, 0.3, 0.62].map((f) => f * corner[0])], far = [0, ...[0.07, 0.3, 0.62].map((f) => f * Math.max(nose, corner[1])), ...(nose > r ? [0.35 * nose, 0.8 * nose] : [0.3 * r])];
  const fixed = [...seams.flatMap((s) => [s - 0.011, s, s + 0.011]), 0, len];
  const bs = [...fixed];
  for (const b of [...ends, ...far.map((d) => len - d), ...Array.from({ length: rows + 1 }, (_, i) => r + (len - 2 * r) * i / rows)]) if (bs.every((x) => Math.abs(x - b) > (fixed.includes(x) && x > 0 && x < len ? 0.012 : 0.0055))) bs.push(b);
  bs.sort((a, b) => a - b);
  const p = panel, us = across ?? [-1, -0.82, -p - 0.05, -p, -p + 0.05, p - 0.05, p, p + 0.05, 0.82, 1];
  const place = (b, a, h) => { const [y, z, ny, nz] = line(b); return [a, y + ny * h, z + nz * h]; };
  const size = (b) => { const d = Math.min(b, len - b), e = cut(r, d), over = Math.max(e, cut(nose, len - b)); return { W: half(b) - e, T: thick - over, B: over * (nose > r ? 0.9 : 0.7), end: Math.min(1, d / r) }; };
  const piped = [[], []];
  k.skin(bs.map((b) => {
    const { W, T, B, end } = size(b), R = Math.min(r, (T - B) / 2), seam = seams.some((s) => Math.abs(s - b) < 1e-6);
    const top = us.map((u) => {
      const a = u * (W - R), m = Math.abs(u), inPanel = m < p - 0.02;
      // The middle panel between its seams, a little full; the bolsters rise outside it.
      let h = wing * ease(p, p + 0.2, m) * (1 - 0.4 * ease(0.86, 1, m)) * end, s = 1;
      if (wing && Math.abs(m - p) < 1e-6) { h -= D * end; s = 0.45; }
      if (seam && inPanel) { h -= D * (1 - ease(p - 0.12, p, m) * 0.5); s = 0.5; } else if (inPanel && seams.length) h += 0.004 * end;
      return [...place(b, a, T + h), s, m > p + 1e-6 ? side : mat];
    });
    const edge = (sx) => [55, 20].map((w) => [...place(b, sx * (W - R + R * Math.cos(w * RAD)), T - R + R * Math.sin(w * RAD) + (wing * 0.6 * end) * Math.sin(w * RAD)), 1, side])
      .concat([-35, -90].map((w) => [...place(b, sx * (W - R + R * Math.cos(w * RAD)), B + R + R * Math.sin(w * RAD)), 0.85, side]));
    if (piping && b >= 0.1 * r && b <= len - 0.1 * r && !seam) for (const [i, sx] of [[0, 1], [1, -1]]) piped[i].push(place(b, sx * (W - R + R * 0.76), T - R + R * 0.76 + wing * 0.5 * end));
    return [...top, ...edge(1), ...edge(-1).reverse()];
  }), mat, { crease: 70 });
  if (piping) k.tube([...piped[0], ...piped[1].reverse()], 0.0045, M.piping, { seg: 3, loop: true });
}

function chair(k, THREE) {
  // Two rails let into the deck, the cast foot on a carriage that slides along them.
  for (const s of [-1, 1]) {
    k.box(0.05, 0.022, 0.7, [s * 0.13, 0.011, 0], M.alu, { r: 0.004 });
    k.box(0.016, 0.004, 0.7, [s * 0.13, 0.0235, 0], M.black);
    for (const z of [-0.33, 0.33]) k.box(0.06, 0.034, 0.03, [s * 0.13, 0.017, z], M.black, { plain: true });
  }
  k.in([0, 0.036, 0], [-Math.PI / 2, 0, 0], () => k.plate(round(0.36, 0.36, 0.05, 3), 0.024, M.cast, { bevel: 0.004 }));
  for (const x of [-1, 1]) for (const z of [-1, 1]) k.bolt([x * 0.14, 0.048, z * 0.14], null, 0.012);
  k.turned([[0.135, 0.046], [0.13, 0.062], [0.1, 0.082], [0.078, 0.13], [0.068, 0.2], [0.066, 0.25], [0.072, 0.256], [0.072, 0.276], [0.064, 0.282]], M.cast, [0, 0, 0], { seg: 16 });
  k.turned([[0.047, 0.27], [0.047, 0.4]], M.steel, [0, 0, 0], { seg: 14 });
  // The height adjuster's bellows.
  k.turned([[0.06, 0.375], ...Array.from({ length: 4 }, (_, i) => [[0.062, 0.38 + i * 0.03, 0.5], [0.081, 0.395 + i * 0.03]]).flat(), [0.062, 0.5, 0.6], [0.09, 0.505], [0.09, 0.515]], M.black, [0, 0, 0], { seg: 11, crease: 75 });

  // The footrest ring on its collar.
  const ring = Array.from({ length: 30 }, (_, i) => { const a = i / 30 * 2 * Math.PI; return [0.205 * Math.sin(a), 0.315, 0.06 + 0.205 * Math.cos(a)]; });
  k.tube(ring, 0.0115, M.steel, { seg: 6, loop: true });
  k.turned([[0.056, 0.292], [0.062, 0.297], [0.062, 0.333], [0.056, 0.338]], M.cast, [0, 0, 0], { seg: 14 });
  for (const a of [Math.PI * 0.4, -Math.PI * 0.4, Math.PI]) k.tube([[0.055 * Math.sin(a), 0.315, 0.055 * Math.cos(a)], [0.2 * Math.sin(a), 0.315, 0.06 + 0.2 * Math.cos(a)]], 0.008, M.steel, { seg: 6 });
  k.in([0, 0.329, 0.06], [Math.PI / 2, 0, 0], () => k.plate([...arc(0, 0, 0.207, -48, 48, 8), [0.12, 0.09], [-0.12, 0.09]], 0.007, M.grip, { bevel: 0.0015 }));
  for (let i = 0; i < 5; i++) k.box(0.2 - 0.012 * i, 0.004, 0.007, [0, 0.334, 0.168 + i * 0.019], M.black);

  // The seat's frame, its slides and levers.
  k.box(0.3, 0.026, 0.34, [0, 0.527, 0.02], M.cast);
  for (const s of [-1, 1]) {
    k.box(0.03, 0.03, 0.4, [s * 0.15, 0.553, 0.02], M.alu);
    k.tube([[s * 0.17, 0.535, 0.12], [s * 0.225, 0.535, 0.135], [s * 0.262, 0.53, 0.15]], 0.006, M.steel, { seg: 6 });
    k.in([s * 0.262, 0.53, 0.15], [0, 0, -s * Math.PI / 2 * 0.98], () => k.turned([[0.008, -0.004], [0.011, 0.004], [0.011, 0.026], [0.006, 0.034]], s > 0 ? M.black : M.red, [0, 0, 0], { seg: 7 }));
  }

  // The seat, its front rolled over; the high back, hollowed at the loins; the headrest on two pins.
  const seat = spine([0.585, -0.215], 0.5, (b) => 6 - 50 * ease(0.26, 0.58, b), 1);
  cushion(k, { line: (b) => { const [y, z, a, c] = seat(b); return [y - a * 0.03, z - c * 0.03, a, c]; }, len: 0.47, half: () => 0.215, thick: 0.035, r: 0.012, mat: M.shell, side: M.shell, piping: false, across: [-1, 1], rows: 4 });
  cushion(k, { line: seat, len: 0.5, half: (b) => 0.24 - 0.012 * ease(0.25, 0.5, b), thick: 0.1, r: 0.034, seams: [0.11, 0.19, 0.27, 0.35], wing: 0.03, rows: 7, corner: [0.02, 0.08], nose: 0.052 });
  const lean = (b) => 88 + 15 * ease(0, 0.24, b) - 5 * ease(0.3, 0.6, b), back = spine([0.665, -0.245], 0.6, lean, -1);
  const shoulders = (b) => 0.232 + 0.006 * ease(0, 0.2, b) - 0.045 * ease(0.3, 0.6, b);
  cushion(k, { line: back, len: 0.6, half: shoulders, thick: 0.085, r: 0.032, seams: [0.13, 0.22, 0.31, 0.4, 0.49], wing: 0.03, rows: 4, corner: [0.03, 0.08], nose: 0.042 });
  cushion(k, { line: (b) => { const [y, z, a, c] = back(b + 0.02); return [y - a * 0.026, z - c * 0.026, a, c]; }, len: 0.55, half: (b) => shoulders(b) - 0.012, thick: 0.04, r: 0.016, mat: M.shell, side: M.shell, piping: false, across: [-1, 0, 1], rows: 5, corner: [0.05, 0.07] });
  const [ty, tz] = back(0.59), head = spine([ty + 0.038, tz + 0.004], 0.2, (b) => 100 - 22 * ease(0.03, 0.2, b), -1);
  for (const s of [-1, 1]) k.tube([[s * 0.06, ty - 0.03, tz + 0.045], [s * 0.06, ty + 0.1, tz + 0.03]], 0.0065, M.steel, { seg: 7 });
  cushion(k, { line: head, len: 0.2, half: () => 0.146, thick: 0.075, r: 0.03, wing: 0.014, panel: 0.66, rows: 2, corner: [0.035, 0.06] });
  // The recliner's joint each side, and the bar behind the back.
  for (const s of [-1, 1]) {
    k.in([s * 0.243, 0.665, -0.2], [0, s * Math.PI / 2, 0], () => k.plate([[0.128, -0.116], [0.135, -0.095], [0.05, -0.055], [0.028, 0.095], [0.012, 0.106], [-0.014, 0.103], [-0.038, -0.02], [-0.026, -0.09], [0, -0.118]].map(([z, y]) => [-s * z, y]), 0.012, M.cast, { bevel: 0.003 }));
    k.bolt([s * 0.249, 0.567, -0.09], [0, 0, -s * Math.PI / 2], 0.009);
    k.turned([[0.03, 0], [0.03, 0.01], [0.022, 0.015]], M.black, [s * 0.248, 0.66, -0.2], { seg: 11, rot: [0, 0, -s * Math.PI / 2] });
    k.bolt([s * 0.262, 0.66, -0.2], [0, 0, -s * Math.PI / 2], 0.011);
  }

  // Armrests that fold up on a pivot; the joystick and a keypad in a pod on the right-hand one.
  for (const s of [-1, 1]) k.in([s * 0.286, 0, 0], null, () => {
    k.in([-s * 0.022, 0.78, -0.17], [0, s * Math.PI / 2, 0], () => k.plate([[-s * 0.035, -0.17], [s * 0.035, -0.17], [s * 0.028, 0.06], [s * 0.012, 0.085], [-s * 0.012, 0.085], [-s * 0.028, 0.06]], 0.014, M.cast, { bevel: 0.003 }));
    k.turned([[0.024, 0], [0.024, 0.016], [0.018, 0.021]], M.alu, [-s * 0.012, 0.835, -0.17], { seg: 11, rot: [0, 0, -s * Math.PI / 2] });
    k.box(0.034, 0.03, 0.36, [0, 0.853, 0.005], M.cast, { r: 0.008 });
    const pod = s < 0, len = pod ? 0.25 : 0.38, line = (b) => [0.86 + 0.006 * ease(0, 0.1, b), -0.2 + b, 1, 0];
    cushion(k, { line, len, half: () => 0.043, thick: 0.052, r: 0.02, mat: M.bolster, side: M.bolster, piping: false, across: [-1, 0, 1], rows: 1, corner: [0.02, pod ? 0 : 0.03] });
    if (!pod) return;
    k.in([0, 0.888, 0.128], [0.12, 0, 0], () => {
      k.box(0.094, 0.05, 0.15, [0, 0, 0], M.case, { r: 0.012 });
      k.box(0.084, 0.003, 0.138, [0, 0.0255, 0], M.panel);
      k.turned([[0.026, 0.026], [0.024, 0.031, 0.7], [0.018, 0.035], [0.019, 0.039, 0.7], [0.012, 0.045], [0.0055, 0.05]], M.black, [0, 0, 0.036], { seg: 10, crease: 60 });
      k.turned([[0.0045, 0.048], [0.0045, 0.075], [0.012, 0.08], [0.015, 0.1], [0.0125, 0.114], [0.006, 0.118]], M.grip, [0, 0, 0.036], { seg: 10, crease: 50 });
      k.box(0.007, 0.004, 0.007, [0, 0.1185, 0.036], M.red);
      for (let j = 0; j < 4; j++) for (let i = 0; i < 3; i++) k.box(0.015, 0.005, 0.0115, [(i - 1) * 0.021, 0.029, -0.056 + j * 0.0165], j === 3 && i !== 1 ? (i ? M.green : M.red) : M.key);
    });
  });
}

/* ── The steering stand ────────────────────────────────────────────────── */

function helm(k) {
  // Foot, kick plate, the column, and the head that spreads from it with its top sloped to the helmsman.
  const slope = 0.2;
  k.skin([storey(0, 0.4, 0.4, -0.04, 0.03), storey(0.035, 0.4, 0.4, -0.04, 0.03), storey(0.045, 0.385, 0.385, -0.04, 0.026)], M.case);
  for (const x of [-1, 1]) for (const z of [-1, 1]) k.bolt([x * 0.175, 0.044, -0.04 + z * 0.175], null, 0.01);
  k.skin([storey(0.04, 0.34, 0.33, -0.045, 0.03), storey(0.13, 0.34, 0.33, -0.045, 0.03)], M.steel, { crease: 30 });
  k.skin([storey(0.128, 0.332, 0.322, -0.045, 0.028), storey(0.68, 0.312, 0.3, -0.05, 0.028), storey(0.72, 0.32, 0.302, -0.05, 0.03), storey(0.79, 0.49, 0.35, -0.07, 0.035), storey(0.815, 0.51, 0.356, -0.07, 0.035), storey(0.955, 0.51, 0.356, -0.07, 0.035, slope), storey(0.965, 0.495, 0.342, -0.07, 0.03, slope)], M.cast, { crease: 28 });
  // On her forward side, towards the conning position: an access door on hinges, louvres, a maker's plate.
  k.in([0, 0.42, -0.2], [0, Math.PI, 0], () => {
    k.plate(round(0.24, 0.46, 0.012, 2), 0.014, M.case, { bevel: 0.003 });
    k.box(0.16, 0.128, 0.002, [0, -0.13, 0.0074], M.black);
    for (let i = 0; i < 6; i++) k.box(0.156, 0.014, 0.003, [0, -0.18 + i * 0.02, 0.0125], M.case, { rot: [0.6, 0, 0] });
    for (const y of [-0.16, 0.16]) k.box(0.014, 0.05, 0.014, [-0.122, y, 0.004], M.steel);
    k.turned([[0.013, 0], [0.013, 0.006], [0.009, 0.009]], M.steel, [0.098, 0.02, 0.007], { seg: 12, rot: [Math.PI / 2, 0, 0] });
    k.box(0.004, 0.014, 0.003, [0.098, 0.02, 0.0165], M.black);
    k.box(0.09, 0.05, 0.003, [0, 0.13, 0.008], M.alu);
    k.text('HELM 1', 0, 0.139, 0.012, M.dial, 0.0099);
    for (const y of [0.121, 0.113]) k.line([-0.032, y], [0.032, y], 0.0022, M.dial, 0.0099);
  });
  k.in([0, 0.89, -0.249], [0, Math.PI, 0], () => {
    k.plate(round(0.43, 0.105, 0.012, 2), 0.008, M.case, { bevel: 0.002 });
    for (const x of [-0.2, 0.2]) for (const y of [-0.038, 0.038]) k.bolt([x, y, 0.004], [Math.PI / 2, 0, 0], 0.005);
    k.text('STEERING STAND', 0, 0.012, 0.018, M.dim, 0.0045);
    k.line([-0.13, -0.014], [0.13, -0.014], 0.002, M.dim, 0.0045);
  });
  // Cables to the deck, clipped to the side.
  for (const s of [-1, 1]) k.tube([[s * 0.172, 0.13, -0.12], [s * 0.172, 0.4, -0.12], [s * 0.168, 0.74, -0.12]], 0.009, M.black, { seg: 6 });

  // The top panel, in its own frame: x to the helmsman's right, y away from the helmsman, z out of it.
  k.in([0, 0.9835, -0.08], [-Math.PI / 2 + Math.atan(slope), 0, 0], () => {
    k.plate(round(0.47, 0.316, 0.018, 3), 0.008, M.panel, { bevel: 0.002 });
    for (const x of [-0.222, 0.222]) for (const y of [-0.145, 0.145]) k.bolt([x, y, 0.004], [Math.PI / 2, 0, 0], 0.005);
    const Z = 0.0046;
    // The compass repeater: a bowl in its bezel ring, the card under it.
    k.in([-0.105, -0.012, 0], [Math.PI / 2, 0, 0], () => k.turned([[0.112, 0.003], [0.112, 0.012], [0.104, 0.02], [0.094, 0.02], [0.09, 0.01, 0.6]], M.steel, [0, 0, 0], { seg: 32, crease: 28 }));
    k.in([-0.105, -0.012, 0.0115], [0, 0, 0], () => {
      k.band(0, 0.0905, 0, 360, M.dial, 0, 15);
      for (let i = 0; i < 36; i++) { const a = i * 10 * RAD, r = i % 9 ? i % 3 ? 0.08 : 0.076 : 0.071; k.line([r * Math.sin(a), r * Math.cos(a)], [0.087 * Math.sin(a), 0.087 * Math.cos(a)], i % 3 ? 0.0013 : 0.0024, M.ink, 0.0004); }
      [['N', 0], ['E', 90], ['S', 180], ['W', 270]].forEach(([t, a]) => k.text(t, 0.057 * Math.sin(a * RAD), 0.057 * Math.cos(a * RAD), 0.015, t === 'N' ? M.amber : M.ink, 0.0004, a));
      k.flat([[-0.006, -0.036], [0.006, -0.036], [0.006, 0.02], [0, 0.04], [-0.006, 0.02]], M.amber, 0.0008);
      k.in([0, 0, 0], [Math.PI / 2, 0, 0], () => k.turned([[0.01, 0], [0.01, 0.003], [0.006, 0.005]], M.steel, [0, 0, 0], { seg: 10 }));
    });
    // The steering mode switch and its positions.
    k.in([0.125, 0.06, Z], null, () => {
      k.band(0.034, 0.036, -75, 75, M.dim, 0, 15);
      ['NFU', 'HAND', 'AUTO'].forEach((t, i) => k.text(t, 0.062 * Math.sin((i - 1) * 62 * RAD), 0.02 + 0.03 * Math.cos((i - 1) * 62 * RAD), 0.0105, i === 1 ? M.ink : M.dim));
      k.turned([[0.027, 0], [0.027, 0.006], [0.021, 0.009], [0.02, 0.024], [0.017, 0.027]], M.black, [0, 0, 0], { seg: 14, rot: [Math.PI / 2, 0, 0] });
      k.box(0.007, 0.042, 0.012, [0, 0, 0.029], M.grip);
      k.line([0, 0.004], [0, 0.02], 0.003, M.ink, 0.0352);
    });
    // Push buttons in two rows, their lamps' colours in the caps, and a dimmer.
    [[M.green, M.green, M.key, M.key], [M.amber, M.key, M.key, M.red]].forEach((row, j) => row.forEach((mat, i) => {
      const x = 0.055 + i * 0.04, y = -0.03 - j * 0.042;
      k.box(0.03, 0.03, 0.006, [x, y, Z + 0.002], M.black);
      k.box(0.024, 0.024, 0.01, [x, y, Z + 0.006], mat, { r: 0.003 });
    }));
    for (let i = 0; i < 4; i++) k.line([0.045 + i * 0.04, -0.0085], [0.065 + i * 0.04, -0.0085], 0.0025, M.dim, Z);
    k.turned([[0.013, 0], [0.012, 0.014], [0.009, 0.016]], M.black, [0.075, -0.122, Z], { seg: 12, rot: [Math.PI / 2, 0, 0] });
    k.turned([[0.013, 0], [0.012, 0.014], [0.009, 0.016]], M.black, [0.155, -0.122, Z], { seg: 12, rot: [Math.PI / 2, 0, 0] });
  });

  // The rudder angle indicator over it: a half-round housing with its scale to the helmsman.
  k.in([0, 1.012, -0.218], [-0.16, 0, 0], () => {
    k.plate([[-0.118, 0], ...arc(0, 0, 0.118, -84, 84, 14), [0.118, 0]], 0.05, M.case, { bevel: 0.006 });
    k.band(0, 0.106, -86, 86, M.dial, 0.0255, 10);
    k.band(0.076, 0.082, -70, -4, M.red, 0.026, 11); k.band(0.076, 0.082, 4, 70, M.green, 0.026, 11);
    for (let i = -7; i <= 7; i++) { const a = i * 10 * RAD, r = i % 2 ? 0.088 : 0.084; k.line([r * Math.sin(a), r * Math.cos(a)], [0.099 * Math.sin(a), 0.099 * Math.cos(a)], 0.0022, M.ink, 0.026); }
    for (const i of [-3, -2, -1, 1, 2, 3]) k.text(String(Math.abs(i) * 10), 0.064 * Math.sin(i * 20 * RAD), 0.064 * Math.cos(i * 20 * RAD), 0.009, M.ink, 0.026, i * 20);
    k.flat([[-0.004, 0.012], [0.004, 0.012], [0.0012, 0.078], [-0.0012, 0.078]], M.amber, 0.028);
    k.turned([[0.011, 0], [0.01, 0.005]], M.steel, [0, 0.012, 0.0255], { seg: 10, rot: [Math.PI / 2, 0, 0] });
    // Its back: a lid held by three screws, and the gland for its cable.
    k.in([0, 0, -0.0255], [0, Math.PI, 0], () => {
      k.plate([[-0.092, 0.012], ...arc(0, 0.004, 0.092, -80, 80, 10), [0.092, 0.012]], 0.005, M.panel, { bevel: 0.0015 });
      for (const [x, y] of [[-0.07, 0.03], [0.07, 0.03], [0, 0.082]]) k.bolt([x, y, 0.002], [Math.PI / 2, 0, 0], 0.005);
      k.text('RUDDER', 0, 0.045, 0.013, M.dim, 0.003);
    });
  }, 0.84);

  // The wheel on its shaft before the column: a grip rim with thumb notches, four spokes, the hub.
  k.in([0, 0.885, 0.108], [-0.18, 0, 0], () => {
    k.turned([[0.055, 0], [0.055, 0.012], [0.04, 0.022], [0.036, 0.07], [0.03, 0.075]], M.case, [0, 0, -0.006], { seg: 13, rot: [Math.PI / 2, 0, 0] });
    k.in([0, 0, 0.098], null, () => {
      const R = 0.183, seg = 40, rim = Array.from({ length: seg }, (_, i) => { const a = i / seg * 2 * Math.PI; return [R * Math.sin(a), R * Math.cos(a), 0]; });
      k.skin(rim.map((p, i) => { const a = i / seg * 2 * Math.PI, r = 0.0145 - (i % 10 === 5 ? 0.003 : 0); return Array.from({ length: 7 }, (_, j) => { const w = j / 7 * 2 * Math.PI, q = R + r * Math.cos(w); return [q * Math.sin(a), q * Math.cos(a), r * 1.1 * Math.sin(w)]; }); }), M.grip, { loop: true, crease: 60 });
      for (let i = 0; i < 4; i++) {
        const a = i * Math.PI / 2;
        k.in([0, 0, 0], [0, 0, -a], () => {
          k.plate([[-0.017, 0.02], [0.017, 0.02], [0.0095, 0.09], [0.013, 0.176], [-0.013, 0.176], [-0.0095, 0.09]], 0.008, M.alu, { bevel: 0.002 });
          k.turned([[0.018, -0.028], [0.018, 0.028]], M.steel, [0, R, 0], { seg: 12, foot: true, rot: [0, 0, Math.PI / 2] });
        });
      }
      k.turned([[0.03, -0.024], [0.036, -0.014], [0.038, 0.004], [0.032, 0.014], [0.018, 0.019], [0.006, 0.02]], M.case, [0, 0, 0], { seg: 15, rot: [Math.PI / 2, 0, 0], crease: 40 });
      k.turned([[0.015, 0.018], [0.014, 0.022]], M.steel, [0, 0, 0], { seg: 14, rot: [Math.PI / 2, 0, 0] });
      // The king spoke's mark: rudder amidships when it is up.
      k.turned([[0.0205, -0.008], [0.0205, 0.008]], M.amber, [0, R, 0], { seg: 12, foot: true, rot: [0, 0, Math.PI / 2] });
    });
  });
}

/* ── The engine telegraph ──────────────────────────────────────────────── */

function telegraph(k) {
  // Foot, pedestal, and the round head athwart it: a dial on either side, a lever over each.
  k.skin([storey(0, 0.36, 0.44, 0, 0.05), storey(0.03, 0.36, 0.44, 0, 0.05), storey(0.045, 0.335, 0.415, 0, 0.045)], M.case);
  for (const x of [-1, 1]) for (const z of [-1, 1]) k.bolt([x * 0.145, 0.042, z * 0.185], null, 0.012);
  k.skin([storey(0.04, 0.27, 0.34, 0, 0.05), storey(0.13, 0.27, 0.34, 0, 0.05)], M.steel, { crease: 30 });
  k.skin([storey(0.128, 0.262, 0.332, 0, 0.05), storey(0.24, 0.225, 0.27, 0, 0.045), storey(0.5, 0.205, 0.24, 0, 0.04), storey(0.62, 0.215, 0.27, 0, 0.04), storey(0.74, 0.225, 0.36, 0, 0.04)], M.cast, { crease: 40 });
  const cy = 0.865, R = 0.238, H = 0.112;
  // Seen on the dial of her starboard side: z runs to the left of the picture there, so every shape is even about its middle.
  k.in([0, cy, 0], [0, Math.PI / 2, 0], () => {
    k.plate([...arc(0, 0, R, -118, 118, 34), [0.15, -0.165], [-0.15, -0.165]], H * 2, M.cast, { bevel: 0.01, crease: 24 });
    // The seam where its two halves are screwed together.
    k.skin(arc(0, 0, R - 0.001, -112, 112, 22).map(([x, y]) => { const q = (R + 0.0025) / Math.hypot(x, y); return [[x, y, -0.007], [x, y, 0.007], [x * q, y * q, 0.005], [x * q, y * q, -0.005]]; }), M.case, { crease: 30 });
    for (const a of [-48, 48]) for (const z of [-0.03, 0.03]) k.bolt([R * Math.sin(a * RAD), R * Math.cos(a * RAD), z], [0, 0, -a * RAD], 0.006);
  });
  const SECT = [['FULL', 72, 'a'], ['HALF', 54, 'a'], ['SLOW', 36, 'a'], ['DEAD', 18, 'a'], ['STOP', 0, 's'], ['DEAD', -18, 'b'], ['SLOW', -36, 'b'], ['HALF', -54, 'b'], ['FULL', -72, 'b']];
  for (const s of [-1, 1]) k.in([s * H, cy, 0], [0, s * Math.PI / 2, 0], () => {
    // Ahead is the way she goes, -z: to the right of the dial on the +x side, to the left on the other.
    k.in([0, 0, 0], [Math.PI / 2, 0, 0], () => k.turned([[R - 0.006, -0.004], [R - 0.006, 0.008], [R - 0.013, 0.0115], [R - 0.022, 0.0085], [R - 0.022, 0.002, 0.6]], M.brass, [0, 0, 0], { seg: 36, crease: 28 }));
    k.band(0, R - 0.0205, 0, 360, M.dial, 0.003, 18);
    for (const [name, a, way] of SECT) {
      const at = a * s, tone = way === 'a' ? M.green : way === 's' ? M.amber : M.red;
      k.band(0.168, 0.212, at - 8.6, at + 8.6, M.panel, 0.0035, 9);
      k.band(0.156, 0.165, at - 8.6, at + 8.6, tone, 0.0035, 9);
      k.text(name, 0.19 * Math.sin(at * RAD), 0.19 * Math.cos(at * RAD), 0.0135, M.ink, 0.004, at);
      const e = (at + 9) * RAD; k.line([0.15 * Math.sin(e), 0.15 * Math.cos(e)], [0.213 * Math.sin(e), 0.213 * Math.cos(e)], 0.0016, M.dim, 0.004);
    }
    k.band(0.118, 0.148, 9 * s, 81 * s, M.green, 0.0035, 12); k.band(0.118, 0.148, -9 * s, -81 * s, M.red, 0.0035, 12);
    k.text('AHEAD', 0.128 * s, -0.028, 0.0165, M.ink, 0.004); k.text('ASTERN', -0.128 * s, -0.028, 0.0165, M.ink, 0.004);
    // Under the axis: the engine's revolutions on a small dial, a lamp either side.
    k.in([0, -0.115, 0.003], [Math.PI / 2, 0, 0], () => k.turned([[0.058, 0], [0.058, 0.006], [0.052, 0.009], [0.049, 0.002, 0.6]], M.steel, [0, 0, 0], { seg: 18, crease: 28 }));
    k.in([0, -0.115, 0.0055], null, () => {
      k.band(0, 0.049, 0, 360, M.panel, 0, 20);
      for (let i = -5; i <= 5; i++) { const a = i * 24 * RAD; k.line([0.038 * Math.sin(a), 0.038 * Math.cos(a)], [0.046 * Math.sin(a), 0.046 * Math.cos(a)], 0.0018, M.ink, 0.0004); }
      k.line([0, 0], [0.036 * Math.sin(0.9 * s), 0.036 * Math.cos(0.9 * s)], 0.0024, M.amber, 0.001);
    });
    for (const x of [-0.1, 0.1]) k.turned([[0.011, 0], [0.011, 0.004], [0.007, 0.009]], x * s > 0 ? M.green : M.red, [x, -0.09, 0.003], { seg: 8, rot: [Math.PI / 2, 0, 0] });
    // The pointer answers half ahead; the lever stands there too, its T handle outboard.
    k.in([0, 0, 0.0075], [0, 0, -54 * s * RAD], () => k.plate([[-0.007, -0.03], [0.007, -0.03], [0.006, 0.105], [0.021, 0.108], [0, 0.152], [-0.021, 0.108], [-0.006, 0.105]], 0.003, M.yellow, { bevel: 0.0008 }));
    k.turned([[0.036, 0.003], [0.036, 0.018], [0.03, 0.024], [0.03, 0.046], [0.024, 0.052]], M.case, [0, 0, 0], { seg: 14, rot: [Math.PI / 2, 0, 0] });
    k.bolt([0, 0, 0.051], [Math.PI / 2, 0, 0], 0.012);
    k.in([0, 0, 0.036], [0, 0, -54 * s * RAD], () => {
      k.plate([[-0.015, -0.055], [-0.006, -0.07], [0.006, -0.07], [0.015, -0.055], [0.016, 0.02], [0.0095, 0.09], [0.0085, 0.238], [-0.0085, 0.238], [-0.0095, 0.09], [-0.016, 0.02]], 0.009, M.steel, { bevel: 0.002 });
      k.turned([[0.011, -0.01], [0.012, 0.008], [0.0165, 0.018], [0.0175, 0.045], [0.0155, 0.078], [0.008, 0.09]], M.black, [0, 0.238, 0], { seg: 12, foot: true, rot: [Math.PI / 2, 0, 0], crease: 40 });
    });
  });
  // The operator's panel, sloped, on the after side: engine buttons, and the emergency stop under a hinged guard.
  k.in([0, 0.775, 0.2], [0.62, 0, 0], () => {
    k.box(0.21, 0.19, 0.1, [0, -0.005, 0], M.case, { r: 0.012 });
    k.in([0, -0.005, 0.0505], null, () => {
      k.plate(round(0.19, 0.17, 0.01, 2), 0.004, M.panel, { bevel: 0.001 });
      for (const x of [-0.086, 0.086]) for (const y of [-0.076, 0.076]) k.bolt([x, y, 0.002], [Math.PI / 2, 0, 0], 0.0035);
      [[M.green, M.key], [M.amber, M.key], [M.green, M.key]].forEach((row, j) => row.forEach((mat, i) => {
        k.box(0.026, 0.026, 0.006, [-0.066 + i * 0.034, 0.042 - j * 0.038, 0.004], M.black);
        k.box(0.021, 0.021, 0.01, [-0.066 + i * 0.034, 0.042 - j * 0.038, 0.007], mat, { r: 0.003 });
      }));
    });
    k.in([0.047, 0.004, 0.0525], null, () => {
      k.box(0.068, 0.09, 0.004, [0, 0, 0], M.yellow);
      k.turned([[0.012, 0], [0.012, 0.012], [0.024, 0.015], [0.026, 0.022], [0.02, 0.028], [0.008, 0.03]], M.red, [0, -0.004, 0], { seg: 18, rot: [Math.PI / 2, 0, 0], crease: 40 });
      // The guard: a frame of bars, hinged at its upper edge and sprung down over the button.
      for (const x of [-0.031, 0.031]) k.box(0.005, 0.082, 0.036, [x, -0.002, 0.019], M.yellow, { plain: true });
      for (const y of [-0.04, -0.018, 0.012, 0.036]) k.box(0.062, 0.005, 0.005, [0, y, 0.037], M.yellow, { plain: true });
      k.box(0.066, 0.008, 0.01, [0, 0.043, 0.006], M.steel);
      k.text('STOP', 0, 0.052, 0.0095, M.red, 0.0022);
    });
  });
}

/* ── The chart table ───────────────────────────────────────────────────── */

function table(k, THREE) {
  const X = 0.8, Zf = 0.425, Zb = -0.44, top = 0.93;
  // The steel frame: posts, plinth, side and back panels.
  for (const x of [-1, 1]) {
    for (const z of [Zf - 0.02, Zb + 0.02]) k.box(0.042, 0.9, 0.042, [x * (X - 0.021), 0.45, z], M.alu, { r: 0.006, plain: z < 0 });
    k.box(0.012, 0.8, 0.79, [x * (X - 0.021), 0.48, -0.008], M.case);
    for (const y of [0.14, 0.84]) for (const z of [-0.36, 0.34]) k.bolt([x * (X - 0.0145), y, z], [0, 0, -x * Math.PI / 2], 0.007);
    k.box(0.03, 0.03, 0.8, [x * (X - 0.021), 0.075, -0.008], M.alu, { plain: true });
  }
  k.box(1.54, 0.82, 0.012, [0, 0.48, Zb + 0.02], M.case);
  k.box(1.54, 0.075, 0.03, [0, 0.0425, Zf - 0.06], M.black, { plain: true });
  k.box(1.52, 0.02, 0.8, [0, 0.09, -0.01], M.case, { plain: true });
  // Nearest the way in, an open shelf of books over a cupboard; the chart drawers beside it.
  const bay = -0.455;
  k.box(0.024, 0.79, 0.8, [bay, 0.49, -0.01], M.pale);
  k.box(0.3, 0.02, 0.8, [-0.618, 0.505, -0.01], M.wood, { plain: true });
  k.box(0.302, 0.024, 0.03, [-0.618, 0.875, Zf - 0.03], M.alu, { plain: true });
  k.box(0.3, 0.05, 0.012, [-0.618, 0.54, Zf - 0.03], M.edge);
  const books = [[0x1d3a5c, 0.040, 0.285], [0x1d3a5c, 0.034, 0.285], [0x1d3a5c, 0.044, 0.285], [0x6a2620, 0.026, 0.255], [0x2f5a48, 0.036, 0.275], [0x8a7a3e, 0.022, 0.24], [0x3b3f45, 0.040, 0.27]];
  let x = -0.752;
  books.forEach(([hex, w, h], i) => {
    const z = Zf - 0.075 - 0.02 * (i % 3 === 1), cloth = [hex, 'paper'];
    // Its spine rounded, the leaves between the boards, its title in two bars.
    k.in([x + w / 2, 0.515, z], null, () => {
      k.in([0, h / 2, 0], [-Math.PI / 2, 0, 0], () => k.plate([[-w / 2, 0], [-w / 2, 0.2], [w / 2, 0.2], [w / 2, 0], [w * 0.36, -0.008], [0, -0.012], [-w * 0.36, -0.008]], h, cloth, { bevel: 0.0015 }));
      k.box(w - 0.006, 0.003, 0.17, [0, h, -0.105], M.paper);
      k.box(w * 0.74, 0.05, 0.002, [0, h * 0.74, 0.0115], i % 2 ? M.ink : M.yellow);
      k.box(w * 0.6, 0.007, 0.002, [0, h * 0.3, 0.0115], M.dim);
    });
    x += w + 0.0025;
  });
  k.in([-0.618, 0.3, Zf - 0.012], null, () => {
    k.plate(round(0.292, 0.372, 0.008, 2), 0.02, M.pale, { bevel: 0.003 });
    k.box(0.05, 0.11, 0.006, [0.105, 0.05, 0.009], M.black);
    k.box(0.012, 0.085, 0.012, [0.105, 0.05, 0.014], M.steel);
    for (const y of [-0.13, 0.13]) k.box(0.012, 0.05, 0.014, [-0.143, y, 0.008], M.steel, { plain: true });
  });
  const dw = 1.2, dx = bay + 0.02 + dw / 2, n = 7, dh = 0.1025, y0 = 0.118;
  k.box(dw, n * dh + 0.02, 0.012, [dx, y0 + n * dh / 2, Zf - 0.045], M.black);
  for (let i = 0; i < n; i++) k.in([dx, y0 + (i + 0.5) * dh, Zf - 0.012], null, () => {
    k.box(dw - 0.008, dh - 0.008, 0.02, [0, 0, 0], M.pale, { r: 0.004 });
    // Two cups let into the front, a lip over each to pull by; the label's holder between them.
    for (const s of [-1, 1]) {
      k.box(0.15, 0.042, 0.004, [s * 0.36, 0.004, 0.0095], M.black);
      k.in([s * 0.36, 0.018, 0.01], [0, Math.PI / 2, 0], () => k.plate([[0, -0.004], [0, 0.008], [-0.013, 0.006], [-0.017, -0.013], [-0.013, -0.014]], 0.156, M.steel, { bevel: 0.001 }));
    }
    k.box(0.12, 0.034, 0.004, [0, 0.004, 0.0105], M.alu);
    k.box(0.106, 0.022, 0.002, [0, 0.004, 0.0128], M.paper);
    k.box(0.06 + 0.02 * (i * 7 % 3), 0.004, 0.001, [-0.01, 0.007, 0.0142], M.dial);
    k.box(0.04, 0.003, 0.001, [-0.02, -0.001, 0.0142], M.dial);
  });
  k.box(1.52, 0.02, 0.03, [0, 0.868, Zf - 0.03], M.alu, { plain: true });

  // The top: a wooden slab with a moulded edge, and the fiddles that keep things on it, open at the corners.
  k.in([0, top - 0.018, 0], [-Math.PI / 2, 0, 0], () => k.plate(round(1.65, 0.92, 0.02, 3), 0.036, M.wood, { bevel: 0.005 }));
  const fiddle = (len, at, turn) => k.in(at, [0, turn, 0], () => k.plate([[-len / 2, -0.02], [len / 2, -0.02], [len / 2, 0.012], ...arc(len / 2 - 0.016, 0.012, 0.016, 60, 0, 2), ...arc(-len / 2 + 0.016, 0.012, 0.016, 0, -60, 2), [-len / 2, 0.012]], 0.016, M.edge, { bevel: 0.003 }));
  for (const s of [-1, 1]) { fiddle(1.5, [0, top + 0.002, s * 0.447], 0); fiddle(0.77, [s * 0.812, top + 0.002, 0], Math.PI / 2); }

  // The lamp at the back: a clamped foot, a flexible arm, and an enamelled hood over the chart.
  const foot = [-0.66, top, -0.37];
  k.turned([[0.046, 0], [0.046, 0.012], [0.036, 0.02], [0.016, 0.026], [0.014, 0.06], [0.01, 0.066]], M.case, foot, { seg: 12 });
  k.turned([[0.006, 0], [0.006, 0.01], [0.004, 0.012]], M.red, [foot[0] + 0.026, top + 0.017, foot[2] + 0.018], { seg: 8 });
  const neck = curve(THREE, [[foot[0], top + 0.055, foot[2]], [foot[0] - 0.01, top + 0.2, foot[2] - 0.012], [foot[0] + 0.02, top + 0.34, foot[2] + 0.02], [foot[0] + 0.13, top + 0.425, foot[2] + 0.1], [foot[0] + 0.26, top + 0.41, foot[2] + 0.19]], 44);
  k.tube(neck.filter((_, i) => i < 9 && i % 4 === 0), 0.0078, M.steel, { seg: 7 });
  k.tube(neck.filter((_, i) => i > 7 && i % 3 === 2), 0.0076, M.black, { seg: 6 });
  for (let i = 10; i < 44; i += 3) k.skin([neck[i - 1], neck[i + 1]].map((p) => { const d = unit(neck[i + 1].map((c, x) => c - neck[i - 1][x])), u = unit(cross(d, [0.6, 0, -0.8])), w = cross(d, u); return Array.from({ length: 6 }, (_, j) => { const q = j / 6 * 2 * Math.PI; return p.map((c, x) => neck[i][x] + (c - neck[i][x]) * 0.8 + 0.0094 * (u[x] * Math.cos(q) + w[x] * Math.sin(q))); }); }), M.alu);
  k.in(neck.at(-1), [0.5, 0.95, 0], () => {
    k.turned([[0.012, 0.02], [0.018, 0.012], [0.02, -0.02], [0.03, -0.032], [0.056, -0.052], [0.074, -0.09], [0.077, -0.092], [0.075, -0.095], [0.068, -0.086, 0.8], [0.05, -0.056, 0.6], [0.026, -0.04, 0.4]], M.enamel, [0, 0, 0], { seg: 17, crease: 40 });
    k.turned([[0.022, -0.082], [0.026, -0.066], [0.018, -0.045]], M.red, [0, 0, 0], { seg: 8, crease: 60 });
  });
  // A brass clock on its block by the after fiddle.
  k.in([0.72, top, -0.375], [0, -0.35, 0], () => {
    k.plate([[-0.06, 0], [0.06, 0], [0.05, 0.03], [-0.05, 0.03]], 0.05, M.edge, { bevel: 0.004 });
    k.in([0, 0.078, 0], [-0.12, 0, 0], () => {
      k.turned([[0.05, -0.022], [0.058, -0.014], [0.058, 0.01], [0.062, 0.014], [0.055, 0.022], [0.051, 0.014, 0.6]], M.brass, [0, 0, 0], { seg: 15, rot: [Math.PI / 2, 0, 0], crease: 30 });
      k.band(0, 0.0515, 0, 360, M.paper, 0.0165, 18);
      for (let i = 0; i < 12; i++) { const a = i * 30 * RAD; k.line([0.04 * Math.sin(a), 0.04 * Math.cos(a)], [0.047 * Math.sin(a), 0.047 * Math.cos(a)], i % 3 ? 0.002 : 0.0034, M.dial, 0.017); }
      k.line([0, -0.006], [0.02, 0.02], 0.0034, M.dial, 0.0175); k.line([0, -0.008], [-0.018, 0.036], 0.0022, M.dial, 0.0178);
    });
  });
}

const BUILD = { bridge_chair: chair, helm_stand: helm, engine_telegraph: telegraph, chart_table: table };

/** The devices there are. */
export const DEVICES = Object.freeze(Object.keys(BUILD));

/** Builds one by its key. Returns { geometry, triangles }, or null where there is none of that name. */
export function buildDevice(THREE, key) {
  if (!Object.hasOwn(BUILD, key)) return null;
  const k = kit(THREE);
  BUILD[key](k, THREE);
  const geometry = k.finish();
  return { geometry, triangles: geometry.index.count / 3 };
}
