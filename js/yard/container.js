/* The container ship's plan (js/ship-yard.js). */
import { YARD, clamp, lerp, GREY, DARK, STEEL } from './kit.js';

/** A container's faces, in `extra`: its long side, its doors, its front end, its roof. */
const FACE = { side: 0, door: 1, end: 2, roof: 3 };

// Boxes as they are seen: most of them blue, brown-red, grey and white, whole runs of one line's.
const LINES = [0x1d4c7c, 0x1d4c7c, 0x23405e, 0x6d2a24, 0x7c332b, 0x6d2a24, 0x8a8f90, 0xa7a9a5, 0xd7d8d2, 0x2f6a52, 0x3d5c36, 0xb9602a, 0xc79a34, 0x4f5559, 0x59382e, 0x2c6f86, 0x8c3a5a];

/** Containers on their hatches, bay by bay, with the lashing bridges between them; the faces no one sees are left out. */
function containers(y, s, f, rng) {
  const FEU = 12.19, W = 2.438, H = 2.62, ROW = 2.52, { blocks, tiers: most, eye } = s.cargo, blind = Math.min(2 * s.L, 500);
  for (const [a, b] of blocks) {
    const pitch = 14.35, n = Math.max(1, Math.floor((b - a + pitch - FEU) / pitch)), start = (a + b) / 2 - ((n - 1) * pitch + FEU) / 2, bays = [];
    for (let i = 0; i < n; i++) {
      const z0 = start + i * pitch, z1 = z0 + FEU, d = Math.max(f.deck(z0), f.deck(z1)), wide = Math.min(f.breadth(z0, d), f.breadth(z1, d), f.breadth((z0 + z1) / 2, d)) - 0.35;
      const rows = Math.floor(2 * wide / ROW), base = d + 1.75;
      let cap = most;
      if (eye && z0 > eye[2]) cap = Math.min(cap, Math.floor((eye[1] * (1 - (z1 - eye[2]) / (s.L / 2 + blind - eye[2])) - base) / H));
      cap = Math.max(2, cap);
      let line = LINES[Math.floor(rng() * LINES.length)];
      const stack = Array.from({ length: rows }, (_, r) => clamp(cap - (rng() < 0.28 ? 1 : 0) - (rng() < 0.08 ? 1 : 0) - ((r === 0 || r === rows - 1) && rng() < 0.45 ? 1 : 0), 1, cap));
      const paint = stack.map((t) => Array.from({ length: t }, () => { if (rng() < 0.55) line = LINES[Math.floor(rng() * LINES.length)]; return line; }));
      bays.push({ z0, z1, d, rows, base, stack, paint, x: (r) => (r - (rows - 1) / 2) * ROW });
    }
    bays.forEach((bay, i) => {
      const { z0, z1, d, rows, base, stack, paint, x } = bay, w = rows * ROW / 2;
      // Coaming and pontoon covers.
      y.box(-w * 0.86, d, z0 + 0.5, w * 0.86, d + 1.15, z1 - 0.5, GREY, { foot: 0.4 });
      y.box(-w - 0.1, d + 1.15, z0 - 0.1, w + 0.1, base, z1 + 0.1, DARK, { faces: 'xXYyzZ', ao: 0.7 });
      const near = (k, r, t) => { const q = bays[k]; if (!q) return false; const j = Math.round(x(r) / ROW + (q.rows - 1) / 2); return (q.stack[j] ?? 0) > t; };
      for (let r = 0; r < rows; r++) {
        const c = x(r), x0 = c - W / 2, x1 = c + W / 2;
        for (let t = 0; t < stack[r]; t++) {
          const h0 = base + t * H, h1 = h0 + H - 0.03, o = { kind: YARD.box, seed: rng() }, col = paint[r][t], under = t ? 1 : 0.8;
          if ((stack[r + 1] ?? 0) <= t) y.quad([x1, h0, z1], [x1, h0, z0], [x1, h1, z0], [x1, h1, z1], col, { ...o, extra: FACE.side, ao: under });
          if ((stack[r - 1] ?? 0) <= t) y.quad([x0, h0, z0], [x0, h0, z1], [x0, h1, z1], [x0, h1, z0], col, { ...o, extra: FACE.side, ao: under });
          const deep = (k) => (near(k, r, t) ? 0.34 : 1);
          y.quad([x0, h0, z1], [x1, h0, z1], [x1, h1, z1], [x0, h1, z1], col, { ...o, extra: FACE.end, ao: deep(i + 1) });
          y.quad([x1, h0, z0], [x0, h0, z0], [x0, h1, z0], [x1, h1, z0], col, { ...o, extra: FACE.door, ao: deep(i - 1) });
          if (t === stack[r] - 1) y.quad([x0, h1, z0], [x0, h1, z1], [x1, h1, z1], [x1, h1, z0], col, { ...o, extra: FACE.roof });
        }
      }
      // The lashing bridge ahead of it.
      if (i + 1 < bays.length) {
        const zc = (z1 + bays[i + 1].z0) / 2, bw = Math.min(w, bays[i + 1].rows * ROW / 2) + 0.4, top = d + 1.75 + 2 * H;
        for (let k = 0; k <= 6; k++) { const px = lerp(-bw, bw, k / 6); y.beam([px, d, zc], [px, top, zc], 0.22, 0.5, STEEL, { ao: 0.7 }); }
        for (const h of [d + 1.75 + H, top]) { y.box(-bw, h - 0.1, zc - 0.45, bw, h, zc + 0.45, STEEL, { faces: 'xXYyzZ', ao: 0.8 }); y.rail([[-bw, h, zc], [-bw + 0.01, h, zc + 0.4], [bw, h, zc + 0.4]], { step: 3.6, courses: 2 }); }
        for (const e of [1, -1]) { y.beam([e * bw, d, zc], [e * (bw - bw / 3), d + 1.75 + H, zc], 0.1, 0.1, STEEL); y.beam([e * (bw - bw / 3), d, zc], [e * bw, d + 1.75 + H, zc], 0.1, 0.1, STEEL); }
      }
    });
  }
}

export const container = Object.freeze({
  L: 220, B: 30.8, fb: 8.1, height: 40, paint: 0x1b3150, deckPaint: 0x4d5a58, inside: 0x4d5a58,
  mastFwd: [0, 23.93, 93.5], mastAft: [0, 37.56, -71], stern: [0, 10.06, -109.6],
  house: { z1: -66, depth: 12.2, width: 22.2, floor: 27.76, wings: 31.4 },
  funnel: { z0: -87.5, z1: -81.5, w: 6.6, top: 28.5, casing: 6.5, paint: 0x1b3150, band: 0xd9dad6 },
  cargo: { blocks: [[-104.6, -90.6], [-61.5, 82.5]], tiers: 6, eye: [0, 29.51, -65.65] }, seed: 41,
  fill: [containers]
});
