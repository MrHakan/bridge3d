/* The shipyard's tools (js/ship-yard.js): the builder that gathers a ship's faces into one geometry, a merchant hull's lines
   and the parts most ships have: house, funnel, masts, winches, boats, rails. The plans in this folder use them. */

/** What a face is, for the shader (js/ship-light.js SHIP_YARD). */
export const YARD = Object.freeze({ paint: 0, hull: 1, window: 2, box: 3, deck: 4, bridge: 5, matt: 6 });
export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const unit = (v) => { const n = Math.hypot(...v) || 1; return [v[0] / n, v[1] / n, v[2] / n]; };

export const WHITE = 0xe6e7e2, CREAM = 0xd9d8cd, GREY = 0x8b9296, DARK = 0x33393d, SOOT = 0x17191b, STEEL = 0xa9afb1;
export const YELLOW = 0xd8a52b, ORANGE = 0xe2571c, GREEN = 0x3c5f4d, RUBBER = 0x1b1d1f;

/** Faces gathered into one geometry. Colours in sRGB hex; `ao` a shade, one for the face or one for each corner. */
/** Thinner than this (a bar's radius, m) and a part is left out from far off. */
const THIN = 0.09;
export function yard(THREE) {
  const pos = [], nor = [], col = [], uv = [], own = [], main = [], thin = [], tint = new THREE.Color();
  // Which list a face goes to: the ship's own, or that of what is too thin to be seen from far off (rails, wires, steps).
  let idx = main;
  const fine = (when, draw) => { const was = idx; if (when && !gates.includes(idx)) idx = thin; draw(); idx = was; };
  // The rail across the pilot's gate on either side, port then starboard: left out where hers is open (js/models3d.js).
  const gates = [[], []];
  const gate = (e, draw) => { const was = idx; idx = gates[e > 0 ? 0 : 1]; draw(); idx = was; };
  const put = (p, n, u, v, c, kind, ao, seed, extra) => {
    pos.push(p[0], p[1], p[2]); nor.push(n[0], n[1], n[2]); uv.push(u, v);
    tint.set(c); col.push(tint.r, tint.g, tint.b); own.push(kind, Math.min(ao, 1), seed, extra);
    return pos.length / 3 - 1;
  };
  /** a, b, c, d: bottom left, bottom right, top right, top left as seen from outside. */
  function quad(a, b, c, d, color, { kind = YARD.paint, ao = 1, seed = 0, extra = 0, uvs = null } = {}) {
    // (Its normal off the diagonals, so that one a little out of flat, or drawn to a point, has a fair one.)
    const n = unit(cross(sub(c, a), sub(d, b))), w = Math.hypot(...sub(b, a)), h = Math.hypot(...sub(d, a));
    const s = Array.isArray(ao) ? ao : [ao, ao, ao, ao], [u0, v0, u1, v1] = uvs ?? [0, 0, w, h];
    const i = put(a, n, u0, v0, color, kind, s[0], seed, extra);
    put(b, n, u1, v0, color, kind, s[1], seed, extra); put(c, n, u1, v1, color, kind, s[2], seed, extra); put(d, n, u0, v1, color, kind, s[3], seed, extra);
    idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  /**
   * A box from corner to corner. `faces` names those drawn (x X y Y z Z, small the negative side; the underside is left out
   * unless asked for); `foot` is the shade at the foot of its sides.
   */
  function box(x0, y0, z0, x1, y1, z1, color, o) {
    const [, middle] = [x1 - x0, y1 - y0, z1 - z0].map(Math.abs).sort((a, b) => b - a);
    fine(middle < THIN * 2, () => sides(x0, y0, z0, x1, y1, z1, color, o));
  }
  function sides(x0, y0, z0, x1, y1, z1, color, { faces = 'xXYzZ', foot = 1, ...o } = {}) {
    const ao = [foot, foot, 1, 1];
    if (faces.includes('X')) quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], color, { ao, ...o });
    if (faces.includes('x')) quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], color, { ao, ...o });
    if (faces.includes('Z')) quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], color, { ao, ...o });
    if (faces.includes('z')) quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], color, { ao, ...o });
    if (faces.includes('Y')) quad([x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], color, o);
    if (faces.includes('y')) quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], color, { ao: 0.45, ...o });
  }
  /** A box on the line pq, w × d across it. */
  function beam(p, q, w, d, color, o) { fine(Math.max(w, d) < THIN * 2, () => bar(p, q, w, d, color, o)); }
  function bar(p, q, w, d, color, o = {}) {
    const t = unit(sub(q, p)), side = Math.abs(t[1]) > 0.98 ? [1, 0, 0] : unit(cross([0, 1, 0], t)), up = cross(t, side);
    const at = (e, a, b) => [0, 1, 2].map((k) => e[k] + side[k] * a * w / 2 + up[k] * b * d / 2);
    for (const [a0, b0, a1, b1] of [[1, -1, 1, 1], [1, 1, -1, 1], [-1, 1, -1, -1], [-1, -1, 1, -1]]) quad(at(p, a1, b1), at(p, a0, b0), at(q, a0, b0), at(q, a1, b1), color, o);
    if (o.ends) { quad(at(p, -1, -1), at(p, -1, 1), at(p, 1, 1), at(p, 1, -1), color, o); quad(at(q, 1, -1), at(q, 1, 1), at(q, -1, 1), at(q, -1, -1), color, o); }
  }
  /** A round bar or pipe from p to q, its radius r (to r1), smooth round; `cap` closes the far end. */
  function rod(p, q, r, color, o) { fine(Math.max(r, o?.r1 ?? r) < THIN, () => round(p, q, r, color, o)); }
  function round(p, q, r, color, { sides = 6, r1 = r, cap = false, kind = YARD.paint, ao = 1 } = {}) {
    const t = unit(sub(q, p)), a = Math.abs(t[1]) > 0.98 ? [1, 0, 0] : unit(cross([0, 1, 0], t)), b = cross(t, a);
    const first = pos.length / 3, len = Math.hypot(...sub(q, p));
    for (let i = 0; i <= sides; i++) {
      const c = Math.cos(i / sides * 2 * Math.PI), s = Math.sin(i / sides * 2 * Math.PI), n = [0, 1, 2].map((k) => a[k] * c + b[k] * s);
      put([0, 1, 2].map((k) => p[k] + n[k] * r), n, i / sides, 0, color, kind, ao, 0, 0);
      put([0, 1, 2].map((k) => q[k] + n[k] * r1), n, i / sides, len, color, kind, 1, 0, 0);
    }
    for (let i = 0; i < sides; i++) { const k = first + i * 2; idx.push(k, k + 2, k + 3, k, k + 3, k + 1); }
    if (cap) {
      const m = put(q, t, 0, 0, color, kind, 1, 0, 0);
      for (let i = 0; i <= sides; i++) { const c = Math.cos(i / sides * 2 * Math.PI), s = Math.sin(i / sides * 2 * Math.PI); put([0, 1, 2].map((k) => q[k] + (a[k] * c + b[k] * s) * r1), t, c, s, color, kind, 1, 0, 0); }
      for (let i = 0; i < sides; i++) idx.push(m, m + 1 + i, m + 2 + i);
    }
  }
  /** A dome (a satellite aerial's) on a point. */
  function dome(x, y, z, r, color, { sides = 10, rings = 5, squash = 1 } = {}) {
    const first = pos.length / 3;
    for (let j = 0; j <= rings; j++) {
      const e = lerp(-0.45, 1, j / rings) * Math.PI / 2;
      for (let i = 0; i <= sides; i++) { const a = i / sides * 2 * Math.PI, n = [Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)]; put([x + n[0] * r, y + n[1] * r * squash, z + n[2] * r], n, i, j, color, YARD.paint, 1, 0, 0); }
    }
    for (let j = 0; j < rings; j++) for (let i = 0; i < sides; i++) { const k = first + j * (sides + 1) + i, u = k + sides + 1; idx.push(k, u, u + 1, k, u + 1, k + 1); }
  }
  /** A guard rail along the points `line` (its foot): three courses, a stanchion about every `step` m. */
  function rail(line, { h = 1.05, step = 2.2, color = WHITE, r = 0.028, courses = 3 } = {}) {
    for (let i = 1; i < line.length; i++) {
      const p = line[i - 1], q = line[i], len = Math.hypot(...sub(q, p)), n = Math.max(1, Math.round(len / step));
      for (let k = 1; k <= courses; k++) rod([p[0], p[1] + h * k / courses, p[2]], [q[0], q[1] + h * k / courses, q[2]], r, color, { sides: 3 });
      for (let k = i === 1 ? 0 : 1; k <= n; k++) { const f = [0, 1, 2].map((a) => lerp(p[a], q[a], k / n)); rod(f, [f[0], f[1] + h, f[2]], r * 1.15, color, { sides: 3 }); }
    }
  }
  /** An indexed grid of points, smooth. Rows one after another ahead (+z), points in a row upwards: `flip` on the port side (+x). */
  function sheet(rows, color, { kind = YARD.paint, flip = false, ao = 1 } = {}) {
    const first = pos.length / 3, m = rows[0].length;
    const at = (i, j) => rows[clamp(i, 0, rows.length - 1)][clamp(j, 0, m - 1)];
    rows.forEach((row, i) => row.forEach((p, j) => {
      let n = unit(cross(sub(at(i + 1, j), at(i - 1, j)), sub(at(i, j + 1), at(i, j - 1))));
      if (flip) n = [-n[0], -n[1], -n[2]];
      put(p, n, p[2], p[1], color, kind, ao, 0, 0);
    }));
    for (let i = 0; i + 1 < rows.length; i++) for (let j = 0; j + 1 < m; j++) {
      const a = first + i * m + j, b = a + m;
      if (flip) idx.push(a, a + 1, b + 1, a, b + 1, b); else idx.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }
  return {
    quad, box, beam, rod, dome, rail, sheet, fine, gate,
    get triangles() { return (main.length + thin.length + gates[0].length + gates[1].length) / 3; },
    geometry() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setAttribute('aYard', new THREE.Float32BufferAttribute(own, 4));
      // What is thin comes after the rest, so that a ship far off can be drawn without it, and the gates at either
      // end, so that one can be left out (js/models3d.js).
      g.setIndex(gates[0].concat(main, thin, gates[1]));
      g.userData.far = main.length;
      g.userData.gates = [gates[0].length, gates[1].length];
      g.computeBoundingBox();
      g.computeBoundingSphere();
      return g;
    }
  };
}

/**
 * A merchant hull's lines, `s` the ship: half breadth at a height and a place along her, the stem and the transom raked,
 * a flared bow, a parallel body, a raised forecastle. Under the sea only as deep as a trough bares it.
 */
export function lines(s) {
  const { L, B, fb } = s, half = B / 2, fore = s.forecastle ?? 2.4, foreAt = L / 2 - (s.foreLength ?? 0.115) * L;
  const deck = (z) => fb + fore * smooth(foreAt - 2.2, foreAt + 2.2, z);
  /** The bulwark's top forward, the deck edge elsewhere. */
  const top = (z) => deck(z) + (s.bulwark ?? 1.15) * smooth(foreAt - 5, foreAt + 1.5, z) + (s.sheer ?? 0.9) * smooth(L * 0.40, L / 2, z);
  const full = fb + fore + 1.5;
  const stem = (y) => L / 2 - (s.rake ?? 0.034) * L * Math.pow(1 - clamp(y / full, 0, 1), 1.25) + 0.012 * L * smooth(0, -3, y);
  // The transom all but upright to a little over the water, then in under the counter.
  const aft = (y) => -L / 2 + 0.004 * L * (1 - clamp(y / fb, 0, 1)) + 0.030 * L * smooth(0.9, -2.8, y);
  function breadth(z, y) {
    const h = clamp(y / full, 0, 1), low = clamp(-y / 3, 0, 1);
    // Forward: a fine entrance at the water, a full rounded deck over it.
    const run = L * lerp(s.entrance ?? 0.24, 0.135, Math.pow(h, 0.8)), t = clamp((stem(y) - z) / run, 0, 1);
    const bow = Math.pow(1 - Math.pow(1 - t, lerp(1.75, 2.5, h)), lerp(0.95, 0.60, h));
    // Aft: a broad transom at the deck, drawn in towards the propeller.
    const tr = lerp(0.62, 0.90, clamp((y + 1) / (fb + 1), 0, 1)) - 0.16 * low, a = clamp((z - aft(y)) / (L * lerp(0.20, 0.11, h)), 0, 1);
    return half * Math.min(bow, tr + (1 - tr) * Math.sin(a * Math.PI / 2));
  }
  return { deck, top, stem, aft, breadth, foreAt, full };
}

export function hull(y, s, f) {
  const { L } = s, cuts = [];
  for (let i = 0; i <= 10; i++) cuts.push(i / 10 * 0.14);
  for (const t of [0.2, 0.32, 0.46, 0.6, 0.7]) cuts.push(t);
  for (let i = 0; i <= 26; i++) cuts.push(0.76 + 0.24 * Math.sin(i / 26 * Math.PI / 2));
  // The forecastle's step wants stations of its own.
  for (const d of [-2.4, -1.2, 0, 1.2, 2.4]) cuts.push((f.foreAt + d + L / 2) / L);
  const u = [...new Set(cuts.map((c) => +c.toFixed(5)))].sort((a, b) => a - b), levels = [-3, -1, 0.4, 1.7, 0.42, 0.68, 0.86, 1];
  for (const side of [1, -1]) {
    const rows = u.map((c) => {
      const zd = lerp(-L / 2, L / 2, c), t = f.top(zd);
      return levels.map((l, j) => {
        const h = j < 4 ? l : lerp(1.7, t, l), z = lerp(f.aft(h), f.stem(h), c);
        return [side * f.breadth(z, h), h, z];
      });
    });
    y.sheet(rows, s.paint, { kind: YARD.hull, flip: side > 0 });
  }
  // Inside the forecastle's bulwark: its rounded top, its inner side down to the deck's edge as the flare goes, and closed
  // across inside the stem.
  const inside = s.inside ?? s.deckPaint;
  const c0 = (f.foreAt - 2 + L / 2) / L, last = 0.99825;
  const at = (c) => { const z = lerp(-L / 2, L / 2, c), t = f.top(z), h = f.deck(z), zt = lerp(f.aft(t), f.stem(t), c), zd = lerp(f.aft(h), f.stem(h), c); return { t, h, zt, zd, b: f.breadth(zt, t), d: f.breadth(zd, h) }; };
  const inner = Array.from({ length: 22 }, (_, i) => at(lerp(c0, last, Math.sin(i / 21 * Math.PI / 2))));
  for (const e of [1, -1]) {
    y.sheet(inner.map((p) => [[e * p.b, p.t, p.zt], [e * (p.b - 0.2), p.t + 0.02, p.zt - 0.04]]), s.paint, { flip: e > 0 });
    y.sheet(inner.map((p) => [[e * (p.b - 0.2), p.t + 0.02, p.zt - 0.04], [e * Math.max(0, p.d - 0.3), p.h - 0.04, p.zd - 0.1]]), inside, { flip: e > 0, ao: 0.8 });
  }
  const [p, q, o] = [last, 0.99956, 1].map(at), w = p.b - 0.15, v = Math.max(0.1, p.d - 0.2);
  y.quad([v, p.h - 0.05, p.zd - 0.12], [-v, p.h - 0.05, p.zd - 0.12], [-w, p.t + 0.02, p.zt - 0.05], [w, p.t + 0.02, p.zt - 0.05], inside, { ao: 0.8 });
  for (const [a, b] of [[p, q], [q, o]]) y.quad([-a.b, a.t + 0.02, a.zt], [-b.b - 0.01, b.t + 0.02, b.zt], [b.b + 0.01, b.t + 0.02, b.zt], [a.b, a.t + 0.02, a.zt], s.paint);
  // The transom, and the decks.
  const back = levels.map((l, j) => { const h = j < 4 ? l : lerp(1.7, f.top(-L / 2), l); return [f.breadth(f.aft(h), h), h, f.aft(h)]; });
  for (let j = 0; j + 1 < back.length; j++) { const [a, b] = [back[j], back[j + 1]]; y.quad([a[0], a[1], a[2]], [-a[0], a[1], a[2]], [-b[0], b[1], b[2]], [b[0], b[1], b[2]], s.paint, { kind: YARD.hull, uvs: [0, a[1], 2 * a[0], b[1]] }); }
  for (let i = 0; i + 1 < u.length; i++) {
    const at = (c) => { const zd = lerp(-L / 2, L / 2, c), h = f.deck(zd), z = lerp(f.aft(h), f.stem(h), c); return [Math.max(0, f.breadth(z, h) - 0.18), h, z]; };
    const p = at(u[i]), q = at(u[i + 1]);
    y.quad([-p[0], p[1], p[2]], [-q[0], q[1], q[2]], [q[0], q[1], q[2]], [p[0], p[1], p[2]], s.deckPaint, { kind: YARD.deck });
  }
}

/** Windows along a wall: `at` its middle at their height, `along` the way it runs, `out` out of it. */
export function windows(y, rng, at, along, len, { pitch = 3.0, w = 0.92, h = 1.08, wall = WHITE, skip = 0 } = {}) {
  const n = Math.max(1, Math.floor((len - 1.2) / pitch));
  const out = unit(cross(along, [0, 1, 0]));
  for (let i = 0; i < n; i++) {
    if (skip && rng() < skip) continue;
    const c = [0, 1, 2].map((k) => at[k] + along[k] * (i - (n - 1) / 2) * pitch + out[k] * 0.025), p = (a, b) => [c[0] + along[0] * a, c[1] + b, c[2] + along[2] * a];
    y.quad(p(-w / 2, -h / 2), p(w / 2, -h / 2), p(w / 2, h / 2), p(-w / 2, h / 2), wall, { kind: YARD.window, seed: rng(), uvs: [0, 0, 1, 1], extra: w / h });
  }
}
/** A flight of steps with its two strings and handrails, from p up to q, `w` across. */
export function stairs(y, p, q, w, color = WHITE) {
  const flat = unit([q[0] - p[0], 0, q[2] - p[2]]), side = [flat[2], 0, -flat[0]], n = 7;
  for (const e of [-1, 1]) {
    const o = side.map((k) => k * e * w / 2);
    y.beam([p[0] + o[0], p[1], p[2] + o[2]], [q[0] + o[0], q[1], q[2] + o[2]], 0.05, 0.22, color);
    y.rod([p[0] + o[0], p[1] + 0.95, p[2] + o[2]], [q[0] + o[0], q[1] + 0.95, q[2] + o[2]], 0.026, color, { sides: 3 });
  }
  // The treads: a plate each, its top and its underside.
  y.fine(true, () => { for (let i = 1; i <= n; i++) {
    const c = [0, 1, 2].map((k) => lerp(p[k], q[k], i / (n + 1))), at = (a, b, h) => [c[0] + side[0] * a * w / 2 + flat[0] * b * 0.12, c[1] + h, c[2] + side[2] * a * w / 2 + flat[2] * b * 0.12];
    y.quad(at(-1, 1, 0.02), at(-1, -1, 0.02), at(1, -1, 0.02), at(1, 1, 0.02), color);
    y.quad(at(-1, -1, -0.02), at(-1, 1, -0.02), at(1, 1, -0.02), at(1, -1, -0.02), color, { ao: 0.6 });
  } });
}

/** The accommodation: decks of cabins, walkways and stairs aft, the bridge over them with its wings, the radar mast. */
export function house(y, s, f, rng) {
  const { z1, depth, width: w, floor, wings } = s.house, z0 = z1 - depth, y0 = f.deck(z1), n = Math.max(2, Math.round((floor - y0) / 2.8)), dh = (floor - y0) / n, hw = w / 2;
  for (let k = 0; k < n; k++) {
    const a = y0 + k * dh, mid = a + dh * 0.56;
    y.box(-hw, a, z0, hw, a + dh, z1, WHITE, { faces: 'xXzZ', foot: k ? 0.9 : 0.55 });
    // Each deck's edge stands a little proud: the line of shade that tells the storeys.
    if (k) { y.box(-hw - 0.14, a - 0.10, z0 - 0.14, hw + 0.14, a + 0.12, z1 + 0.14, CREAM, { faces: 'xXzZYy' }); y.box(-hw - 0.02, a - 0.34, z0 - 0.02, hw + 0.02, a - 0.10, z1 + 0.02, CREAM, { faces: 'xXzZ', ao: 0.62 }); }
    const first = k === 0;
    for (const e of [1, -1]) {
      windows(y, rng, [e * hw, mid, (z0 + z1) / 2 - (first ? 1 : 0)], [0, 0, -e], depth - (first ? 3 : 0.6), { pitch: 2.75, skip: first ? 0.5 : 0.06 });
      if (first) y.box(e > 0 ? hw : -hw - 0.05, a + 0.15, z1 - 2.6, e > 0 ? hw + 0.05 : -hw, a + 2.15, z1 - 1.8, GREY, { faces: e > 0 ? 'XYzZ' : 'xYzZ' });
    }
    if (k > 1) windows(y, rng, [0, mid, z1], [1, 0, 0], w - 0.8, { pitch: 2.75, skip: 0.04 });
    windows(y, rng, [0, mid, z0], [-1, 0, 0], w * 0.42, { pitch: 2.9, skip: 0.25 });
    // Aft on each side a landing, and the steps from it to the next.
    if (k) for (const e of [1, -1]) {
      const x0 = e * (hw - 3.4), x1 = e * hw;
      y.box(Math.min(x0, x1), a - 0.12, z0 - 1.55, Math.max(x0, x1), a, z0, GREY, { faces: 'xXYyz' });
      y.rail([[x1, a, z0], [x1, a, z0 - 1.5], [x0, a, z0 - 1.5]], { step: 1.6 });
      const up = k % 2 ? 1 : -1, b = a - dh;
      stairs(y, [e * (hw - 1.7 + up * 1.35), b, z0 - 0.8], [e * (hw - 1.7 - up * 1.35), a, z0 - 0.8], 0.75);
    }
  }
  // The bridge deck from side to side, its wings carried on brackets, a dodger round them.
  const bd = Math.min(depth, 8.4), bw = w * 0.47, wx = wings / 2, zb = z1 - bd, roof = floor + 3.0;
  y.box(-wx, floor - 0.12, z1 - 3.4, wx, floor + 0.12, z1 + 0.35, WHITE, { faces: 'xXYyzZ' });
  y.box(-hw - 0.4, floor - 0.12, z0 - 0.3, hw + 0.4, floor + 0.1, z1 - 3.4, WHITE, { faces: 'xXYyz' });
  y.rail([[hw + 0.35, floor + 0.1, z1 - 3.4], [hw + 0.35, floor + 0.1, z0 - 0.25], [-hw - 0.35, floor + 0.1, z0 - 0.25], [-hw - 0.35, floor + 0.1, z1 - 3.4]]);
  for (const e of [1, -1]) {
    const X = (v) => e * v;
    y.quad(...(e > 0 ? [[X(bw), floor + 0.12, z1 + 0.34], [X(wx), floor + 0.12, z1 + 0.34], [X(wx), floor + 1.22, z1 + 0.42], [X(bw), floor + 1.22, z1 + 0.42]] : [[X(wx), floor + 0.12, z1 + 0.34], [X(bw), floor + 0.12, z1 + 0.34], [X(bw), floor + 1.22, z1 + 0.42], [X(wx), floor + 1.22, z1 + 0.42]]), WHITE);
    y.box(Math.min(X(wx), X(wx - 0.08)), floor + 0.1, z1 - 3.4, Math.max(X(wx), X(wx - 0.08)), floor + 1.22, z1 + 0.4, WHITE, { faces: 'xXYz' });
    y.box(Math.min(X(bw), X(wx)), floor + 0.1, z1 + 0.26, Math.max(X(bw), X(wx)), floor + 1.22, z1 + 0.33, CREAM, { faces: 'zY' });
    y.rail([[X(wx - 0.05), floor + 0.1, z1 - 3.35], [X(hw + 0.4), floor + 0.1, z1 - 3.35]]);
    for (const z of [z1 - 0.4, z1 - 2.9]) y.beam([X(hw), floor - 2.7, z], [X(wx - 0.6), floor - 0.12, z], 0.14, 0.24, WHITE);
    // The wing's repeater on its stand, the sidelight's screen under it.
    y.rod([X(wx - 0.8), floor + 0.1, z1 - 0.5], [X(wx - 0.8), floor + 1.3, z1 - 0.5], 0.11, STEEL, { cap: true });
  }
  // The wheelhouse: a plinth, raked panes all round, the roof's brow over them.
  const sill = floor + 0.95, head = floor + 2.35, lean = 0.42;
  y.box(-bw, floor + 0.1, zb, bw, sill, z1, WHITE, { faces: 'xXzZ', foot: 0.75 });
  // A quad a pane: over one that is wider at its head the mullions would break along its diagonal.
  const pane = (a, b, c, d, len) => {
    const n = Math.max(1, Math.round(len / 1.35)), at = (p, q, t) => [0, 1, 2].map((k) => lerp(p[k], q[k], t));
    for (let i = 0; i < n; i++) y.quad(at(a, b, i / n), at(a, b, (i + 1) / n), at(d, c, (i + 1) / n), at(d, c, i / n), WHITE, { kind: YARD.bridge, uvs: [i, 0, i + 1, 1] });
  };
  pane([-bw, sill, z1], [bw, sill, z1], [bw, head, z1 + lean], [-bw, head, z1 + lean], bw * 2);
  pane([bw, sill, z1], [bw, sill, zb], [bw, head, zb], [bw, head, z1 + lean], bd);
  pane([-bw, sill, zb], [-bw, sill, z1], [-bw, head, z1 + lean], [-bw, head, zb], bd);
  pane([bw, sill, zb], [-bw, sill, zb], [-bw, head, zb], [bw, head, zb], bw * 2);
  y.box(-bw - 0.1, head, zb - 0.1, bw + 0.1, roof, z1 + lean + 0.1, WHITE, { faces: 'xXzZ' });
  y.box(-bw - 0.3, roof, zb - 0.3, bw + 0.3, roof + 0.14, z1 + lean + 0.45, CREAM, { faces: 'xXYyzZ' });
  // Monkey island: rails, the magnetic compass, aerials, the satellite domes.
  const m = roof + 0.14, zt = z1 + lean;
  y.rail([[-bw, m, zt], [bw, m, zt], [bw, m, zb], [-bw, m, zb], [-bw, m, zt]], { step: 1.7 });
  y.rod([0, m, zt - 1.5], [0, m + 1.35, zt - 1.5], 0.16, WHITE, { cap: true, sides: 8 });
  y.dome(bw - 1.7, m + 1.25, zb + 1.3, 0.85, WHITE); y.rod([bw - 1.7, m, zb + 1.3], [bw - 1.7, m + 0.8, zb + 1.3], 0.2, WHITE);
  y.dome(-bw + 1.5, m + 0.95, zb + 1.2, 0.5, WHITE); y.rod([-bw + 1.5, m, zb + 1.2], [-bw + 1.5, m + 0.7, zb + 1.2], 0.13, WHITE);
  for (const [x, z, h] of [[bw - 0.4, zt - 0.6, 5.2], [-bw + 0.4, zt - 0.6, 4.6], [bw - 3.2, zb + 0.5, 3.4], [-bw + 3.4, zb + 0.4, 6.0]]) y.rod([x, m, z], [x, m + h, z], 0.035, WHITE, { r1: 0.012, sides: 4 });
  for (const x of [-bw + 2.6, bw - 4.4]) { y.rod([x, m, zt - 0.9], [x, m + 0.9, zt - 0.9], 0.05, STEEL, { sides: 4 }); y.beam([x, m + 1.0, zt - 1.15], [x, m + 1.0, zt - 0.65], 0.32, 0.34, DARK, { ends: true }); }
  // The radar mast up to her after masthead light: a tapered box mast, two yards, two scanners on their platforms.
  const [, my, mz] = s.mastAft, mr = 0.42;
  y.beam([0, m, mz], [0, my - 0.3, mz], 0.75, 0.95, WHITE);
  for (const e of [1, -1]) y.beam([e * 1.9, m, mz - 0.9], [e * 0.25, my - 2.2, mz - 0.2], 0.14, 0.14, WHITE);
  y.beam([0, m, mz + 1.6], [0, my - 3.2, mz + 0.3], 0.14, 0.14, WHITE);
  y.box(-3.1, my - 1.75, mz - 0.09, 3.1, my - 1.6, mz + 0.09, WHITE, { faces: 'xXYyzZ' });
  y.box(-1.7, my - 0.75, mz - 0.07, 1.7, my - 0.63, mz + 0.07, WHITE, { faces: 'xXYyzZ' });
  for (const [dy, dz, wd] of [[-3.4, 1.35, 4.6], [-5.3, -1.45, 3.2]]) {
    const h = my + dy;
    if (h < m + 0.8) continue;
    y.box(-0.75, h - 0.14, mz + dz - 0.75, 0.75, h, mz + dz + 0.75, GREY, { faces: 'xXYyzZ' });
    y.beam([0, h - 0.07, mz], [0, h - 0.07, mz + dz], 0.3, 0.12, WHITE);
    y.rod([0, h, mz + dz], [0, h + 0.55, mz + dz], 0.24, WHITE, { cap: true });
    y.beam([-wd / 2, h + 0.72, mz + dz + 0.25], [wd / 2, h + 0.72, mz + dz - 0.25], 0.22, 0.30, WHITE, { ends: true });
  }
  y.rod([0, my - 0.4, mz], [0, my + 1.4, mz], 0.05, WHITE, { sides: 4 });
  for (const e of [-3, -2.2, 2.2, 3]) y.rod([e, my - 1.6, mz], [e, my - 0.7, mz], 0.03, WHITE, { sides: 3 });
  // Boats: one in its davits each side, a store crane abaft them.
  if (s.house.boats !== false) for (const e of [1, -1]) boat(y, e * (hw + 1.75), y0 + 5.4, (z0 + z1) / 2 - 0.4, e, hw);
}

/** An enclosed lifeboat in its davits, `e` the side. */
export function boat(y, x, yb, z, e, wall) {
  const L = 7.4, W = 2.5, rows = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8 * 2 - 1, k = Math.sqrt(Math.max(0, 1 - Math.pow(Math.abs(t), 3.2)));
    rows.push(Array.from({ length: 11 }, (_, j) => { const a = j / 10 * 2 * Math.PI, c = Math.cos(a), q = Math.sin(a); return [x + W / 2 * k * Math.sign(c) * Math.pow(Math.abs(c), 0.7), yb + (q > 0 ? 1.35 * Math.pow(q, 0.8) * (0.45 + 0.55 * k) : -1.15 * Math.pow(-q, 0.9) * (0.35 + 0.65 * k)), z + t * L / 2]; }));
  }
  y.sheet(rows, ORANGE, { flip: true });
  for (const dz of [-1.9, -0.6, 0.7]) y.box(x + e * 0.98 - 0.35, yb + 0.55, z + dz - 0.32, x + e * 0.98 + 0.2, yb + 0.86, z + dz + 0.32, SOOT, { faces: e > 0 ? 'X' : 'x' });
  for (const dz of [-2.7, 2.7]) {
    y.beam([e * wall, yb - 2.2, z + dz], [x + e * 0.2, yb - 1.6, z + dz], 0.24, 0.32, WHITE);
    y.beam([e * wall, yb - 1.4, z + dz], [x - e * 0.6, yb + 2.3, z + dz], 0.24, 0.34, WHITE);
    y.beam([x - e * 0.6, yb + 2.3, z + dz], [x + e * 0.5, yb + 2.1, z + dz], 0.2, 0.26, WHITE, { ends: true });
    y.rod([x + e * 0.1, yb + 2.1, z + dz], [x + e * 0.1, yb + 1.0, z + dz * 0.98], 0.03, DARK, { sides: 3 });
  }
}

/** The funnel: a casing in the company's colours, louvres, a soot crown, the uptakes standing out of it. */
export function funnel(y, s, f) {
  const { z0, z1, w, top } = s.funnel, y0 = f.deck(z0), base = y0 + (s.funnel.casing ?? 5.5), hw = w / 2;
  y.box(-hw * 1.5, y0, z0 - 1.6, hw * 1.5, base, z1 + 0.8, WHITE, { foot: 0.55 });
  y.rail([[-hw * 1.5, base, z1 + 0.8], [-hw * 1.5, base, z0 - 1.6], [hw * 1.5, base, z0 - 1.6], [hw * 1.5, base, z1 + 0.8]]);
  const h = top - base, band = [[0, 0.52, s.funnel.paint], [0.52, 0.80, s.funnel.band], [0.80, 0.93, s.funnel.paint], [0.93, 1, SOOT]];
  // Eight sided, its fore edge raked.
  const ring = (t) => { const k = 1 - 0.06 * t, zc = (z0 + z1) / 2 - 0.35 * t, dz = (z1 - z0) / 2; return [[-hw * k, 0.55], [-hw * k * 0.6, 1], [hw * k * 0.6, 1], [hw * k, 0.55], [hw * k, -0.7], [hw * k * 0.7, -1], [-hw * k * 0.7, -1], [-hw * k, -0.7]].map(([x, b]) => [x, base + h * t, zc + b * dz]); };
  for (const [a, b, c] of band) { const p = ring(a), q = ring(b); for (let i = 0; i < 8; i++) { const j = (i + 1) % 8; y.quad(p[i], p[j], q[j], q[i], c); } }
  const r = ring(1); y.quad(r[0], r[1], r[2], r[3], SOOT); y.quad(r[4], r[5], r[6], r[7], SOOT); y.quad(r[0], r[3], r[4], r[7], SOOT);
  for (const e of [1, -1]) for (let i = 0; i < 6; i++) y.box(Math.min(e * hw * 0.985, e * (hw + 0.06)), base + 0.7 + i * 0.32, (z0 + z1) / 2 - 1.1, Math.max(e * hw * 0.985, e * (hw + 0.06)), base + 0.84 + i * 0.32, (z0 + z1) / 2 + 0.9, DARK, { faces: e > 0 ? 'XYyzZ' : 'xYyzZ' });
  for (const [x, dz, rr, hh] of [[0, 0.5, 0.62, 2.3], [-hw * 0.5, -0.7, 0.3, 1.7], [hw * 0.5, -0.7, 0.3, 1.7], [-hw * 0.45, 0.9, 0.24, 1.3], [hw * 0.45, 0.9, 0.24, 1.3]]) {
    const c = [x, top - 0.1, (z0 + z1) / 2 - 0.35 + dz];
    y.rod(c, [c[0], c[1] + hh, c[2] - 0.35], rr, SOOT, { sides: 9, kind: YARD.matt });
    y.rod([c[0], c[1] + hh, c[2] - 0.35], [c[0], c[1] + hh - 0.5, c[2] - 0.28], rr * 0.86, 0x0a0b0c, { sides: 9, kind: YARD.matt, ao: 0.4, cap: true });
  }
}

/** A pair of bollards on their bed, `a` its turn. */
export function bollards(y, x, h, z, turn = 0) {
  const d = [Math.sin(turn) * 0.55, Math.cos(turn) * 0.55];
  y.beam([x - d[0] * 1.9, h + 0.05, z - d[1] * 1.9], [x + d[0] * 1.9, h + 0.05, z + d[1] * 1.9], 0.62, 0.1, DARK);
  for (const e of [-1, 1]) y.rod([x + e * d[0], h, z + e * d[1]], [x + e * d[0], h + 0.72, z + e * d[1]], 0.2, DARK, { sides: 8, r1: 0.23, cap: true });
}
/** A mooring winch athwart: its bed, two drums with rope on them, the motor and a warping end. */
export function winch(y, x, h, z, color = GREEN) {
  y.box(x - 2.5, h, z - 0.8, x + 2.5, h + 0.28, z + 0.8, color, { foot: 0.6 });
  for (const e of [-1.45, 0.1]) {
    for (const d of [0, 1.25]) y.rod([x + e + d, h + 0.95, z], [x + e + d + 0.07, h + 0.95, z], 0.78, color, { sides: 12, cap: true });
    y.rod([x + e + 0.05, h + 0.95, z], [x + e + 1.25, h + 0.95, z], 0.52, 0xb9a77c, { sides: 10, kind: YARD.matt });
  }
  y.box(x + 1.55, h + 0.25, z - 0.55, x + 2.35, h + 1.25, z + 0.55, color);
  y.rod([x - 1.5, h + 0.95, z], [x - 2.35, h + 0.95, z], 0.3, STEEL, { sides: 10, r1: 0.36, cap: true });
}
export const mushroom = (y, x, h, z, k = 1) => { y.rod([x, h, z], [x, h + 1.1 * k, z], 0.24 * k, WHITE, { sides: 7 }); y.rod([x, h + 1.0 * k, z], [x, h + 1.32 * k, z], 0.44 * k, WHITE, { sides: 8, r1: 0.3 * k, cap: true }); };

/** The forecastle: windlasses and their cables, winches, bollards, the foremast up to her forward masthead light, anchors. */
export function forward(y, s, f) {
  const { L } = s, z = f.foreAt, [, mh, mz] = s.mastFwd, d = (zz) => f.deck(zz), end = L / 2;
  // Breakwater, and the forecastle's break with its door.
  const bz = z - 3.2, bb = f.breadth(bz, d(bz)) * 0.82;
  y.quad([-bb, d(bz), bz + 0.1], [bb, d(bz), bz + 0.1], [bb, d(bz) + 2.3, bz + 1.0], [-bb, d(bz) + 2.3, bz + 1.0], WHITE, { ao: [0.6, 0.6, 1, 1] });
  y.quad([bb, d(bz), bz], [-bb, d(bz), bz], [-bb, d(bz) + 2.3, bz + 0.9], [bb, d(bz) + 2.3, bz + 0.9], CREAM, { ao: [0.5, 0.5, 0.9, 0.9] });
  const g = z + 4.5, h = d(g + 4);
  for (const e of [1, -1]) {
    const x = e * s.B * 0.13;
    // Windlass: gypsy, brake and motor; its cable running to the hawse.
    y.box(x - 1.7, h, g + 1.2, x + 1.7, h + 0.3, g + 3.2, GREEN, { foot: 0.6 });
    y.rod([x - 0.45, h + 1.1, g + 2.2], [x + 0.45, h + 1.1, g + 2.2], 0.82, DARK, { sides: 12, cap: true });
    y.rod([x + e * 0.5, h + 1.1, g + 2.2], [x + e * 1.5, h + 1.1, g + 2.2], 0.62, 0xb9a77c, { sides: 10, cap: true, kind: YARD.matt });
    y.box(x - 1.6, h + 0.3, g + 1.5, x - 0.7, h + 1.5, g + 2.9, GREEN);
    y.beam([x, h + 1.5, g + 2.9], [e * s.B * 0.115, h + 0.25, g + 7.4], 0.26, 0.2, DARK, { kind: YARD.matt });
    y.rod([e * s.B * 0.115, h - 0.1, g + 7.6], [e * s.B * 0.115, h + 0.35, g + 7.6], 0.5, GREEN, { sides: 10 });
    winch(y, e * s.B * 0.22, h, g - 1.0);
    const bx = f.breadth(g + 3, h) * 0.86;
    bollards(y, e * bx, h, g + 3); bollards(y, e * f.breadth(end - 9, h) * 0.62, d(end - 9), end - 9, e * 0.35);
    mushroom(y, e * s.B * 0.31, h, g - 3.0); mushroom(y, e * 1.7, h, g + 5.0, 0.8);
    // The anchor in its hawse, on the flare.
    const ay = s.fb * 0.80 + 1.2, az = f.stem(ay) - L * 0.045, ax = f.breadth(az, ay), nx = Math.sign(e);
    y.rod([nx * (ax - 0.5), ay + 0.5, az], [nx * (ax + 0.22), ay + 0.25, az], 0.85, s.paint, { sides: 12, r1: 0.72 });
    y.beam([nx * (ax + 0.2), ay + 0.6, az], [nx * (ax + 0.12), ay - 1.6, az + 0.1], 0.34, 0.3, SOOT, { ends: true });
    y.beam([nx * (ax + 0.10), ay - 1.55, az - 1.1], [nx * (ax + 0.18), ay - 1.55, az + 1.2], 0.4, 0.42, SOOT, { ends: true });
    for (const k of [-1, 1]) y.beam([nx * (ax + 0.22), ay - 1.45, az + 0.05 + k * 0.95], [nx * (ax + 0.34), ay - 0.35, az + 0.05 + k * 0.72], 0.42, 0.14, SOOT, { ends: true });
    // Fairleads through the bulwark.
    for (const zz of [z + 5, end - 13]) { const b = f.breadth(zz, d(zz) + 0.5); y.box(Math.min(nx * (b - 0.35), nx * (b + 0.04)), d(zz) + 0.2, zz - 0.55, Math.max(nx * (b - 0.35), nx * (b + 0.04)), d(zz) + 0.95, zz + 0.55, DARK, { faces: 'xXYyzZ' }); }
  }
  // The foremast: a tube, its ladder, a yard, the light's bracket and the bell.
  const foot = d(mz);
  y.rod([0, foot, mz], [0, mh - 0.5, mz], 0.42, WHITE, { sides: 9, r1: 0.24, cap: true });
  y.box(-1.5, mh - 2.6, mz - 0.08, 1.5, mh - 2.48, mz + 0.08, WHITE, { faces: 'xXYyzZ' });
  y.box(-0.55, mh - 0.75, mz - 0.2, 0.55, mh - 0.65, mz + 0.75, GREY, { faces: 'xXYyzZ' });
  for (const e of [-0.2, 0.2]) y.rod([e, foot + 1, mz - 0.52], [e, mh - 1, mz - 0.36], 0.022, WHITE, { sides: 3 });
  for (let q = foot + 1.3; q < mh - 1; q += 0.6) y.rod([-0.2, q, mz - 0.48], [0.2, q, mz - 0.48], 0.018, WHITE, { sides: 3 });
}

/**
 * Says what of a ship's geometry (yard's) to draw: without what is thin when `far` off, and without the gate's rail on the
 * side it is open (`gate`: 1 port, -1 starboard, 0 shut).
 */
export function drawPart(geometry, far, gate = 0) {
  const [port, stbd] = geometry.userData.gates;
  if (far) geometry.setDrawRange(port, geometry.userData.far);
  else { const from = gate > 0 ? port : 0; geometry.setDrawRange(from, geometry.index.count - from - (gate < 0 ? stbd : 0)); }
}

/** The gate in her side rails for a pilot: this share of her length aft of amidships, half its width (m). */
export const PILOT_GATE = Object.freeze({ aft: 0.06, half: 0.62 });

/** Aft: winches, bollards, the ensign staff, the stern light's bracket, rails round the poop and along the sides. */
export function sternAndSides(y, s, f) {
  const { L, fb } = s, end = -L / 2;
  for (const e of [1, -1]) {
    winch(y, e * s.B * 0.2, fb, end + 6.2); bollards(y, e * f.breadth(end + 4, fb) * 0.86, fb, end + 4, 0); bollards(y, e * f.breadth(end + 11, fb) * 0.90, fb, end + 11, 0);
    mushroom(y, e * s.B * 0.36, fb, end + 9);
    const side = [], step = Math.max(2.4, L / 90), at = (z) => [e * (f.breadth(z, fb) - 0.18), fb, z];
    for (let z = end + 0.6; z < f.foreAt - 4; z += z < end + 24 || z > L * 0.28 ? 6 : 14) side.push(at(z));
    // Open by the pilot ladder's place, a gate across it.
    const from = at(-PILOT_GATE.aft * L - PILOT_GATE.half), to = at(-PILOT_GATE.aft * L + PILOT_GATE.half);
    y.rail([...side.filter((p) => p[2] < from[2] - 0.5), from], { step });
    // (Down along a helicopter landing area: js/helideck.js.)
    const rest = [to, ...side.filter((p) => p[2] > to[2] + 0.5)], g = s.landing?.side === e ? s.landing : null;
    if (g) { const [p, q] = [-1, 1].map((k) => at(g.z + k * (g.outer.open + 0.3))); y.rail([...rest.filter((r) => r[2] < p[2] - 0.5), p], { step }); y.rail([q, ...rest.filter((r) => r[2] > q[2] + 0.5)], { step }); }
    else y.rail(rest, { step });
    y.gate(e, () => { for (const h of [0.35, 0.7, 1.05]) y.rod([from[0], fb + h, from[2]], [to[0], fb + h, to[2]], 0.028, WHITE, { sides: 3 }); });
  }
  const b = f.breadth(end + 0.6, fb) - 0.18;
  y.rail([[-b, fb, end + 0.6], [b, fb, end + 0.6]]);
  y.rod([0, fb, end + 0.9], [0, fb + 4.2, end + 0.2], 0.05, WHITE, { sides: 4 });
  y.box(-0.3, s.stern[1] - 0.35, end + 0.35, 0.3, s.stern[1] - 0.25, end + 0.9, WHITE, { faces: 'xXYyzZ' });
  y.rod([0, fb, end + 0.8], [0, s.stern[1] - 0.3, end + 0.8], 0.07, WHITE, { sides: 5 });
  // The accommodation ladder, stowed on its edge along each side by the house, and its davit.
  for (const e of [1, -1]) {
    const z = s.house.z1 + 1, x = e * (f.breadth(z, fb) - 0.45);
    y.beam([x, fb + 1.15, z], [x, fb + 1.15, z + 12], 0.16, 0.85, STEEL, { ends: true });
    y.beam([x, fb, z + 11], [x, fb + 2.6, z + 11], 0.14, 0.14, WHITE); y.beam([x, fb + 2.6, z + 11], [x + e * 0.9, fb + 2.6, z + 11], 0.12, 0.12, WHITE);
  }
}
