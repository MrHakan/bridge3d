/* ──────────────────────────────────────────────────────────────────────────
   The people in the 3D window: what each wears, how he is put together and how he moves. Their shapes are
   js/people-shape.js; who stands where is the drills' own affair (js/pilot3d.js, js/mob3d.js, js/sar3d.js).

   · OUTFITS      – the pieces a person wears and their colours
   · POSES        – climbing a pilot ladder, stepping aboard, standing, walking, shaking hands, at a helm,
                    kneeling, sitting, lying, in the water: each writes a pose, plain numbers that can be mixed
   · createPeople – the figures: one skinned mesh and one draw call each. A pose names where the hands and the
                    feet are; the arms and legs are worked out from that, so a hand is on its rope and a boot on
                    its step whatever the body does

   A figure stands at its group's origin facing +z, his left at +x.
   ────────────────────────────────────────────────────────────────────────── */

import { JOINTS as J, ARM_DIR, HAND, BONES, TRUNK, LIMB, UPPER_ARM, FOREARM, THIGH, SHIN, pieceJob } from './people-shape.js';

const { abs, cos, exp, floor, hypot, max, min, sin, sqrt, PI } = Math;
const clamp = (v, a, b) => min(b, max(a, v));
const lerp = (a, b, k) => a + (b - a) * k;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/* ── What they wear ────────────────────────────────────────────────────── */

const SKIN = 0xc68a68, BLACK = 0x14171b, HAIR = 0x2b1d14;
const HEAD = [['head', SKIN, 0x35241a], ['eyes', 0xe9e6e0, 0x20130c]];
const SURVIVOR = [...HEAD, ['hair', HAIR], ['jacket', 0x22344c, 0x22344c], ['collar', 0x1c2b40], ['trousers', 0x232a35], ['boots', 0x1b1917, 0x0c0c0d], ['foam', 0xe04a0b], ['belt', BLACK]];
/** Each piece: [its shape, its colour, its second colour (brows, irises, a yoke, a sole)]. */
export const OUTFITS = Object.freeze({
  /** A pilot's float coat with a yellow yoke, a slim inflatable lifejacket, his bag on his back. */
  pilot: [...HEAD, ['hair', HAIR], ['helmet', 0xe9b90f], ['chin', BLACK], ['jacket', 0x1c2c47, 0xc3d42a], ['collar', 0x1c2c47], ['trousers', 0x3a424f], ['boots', 0x1b1917, 0x0c0c0d],
    ['gloves', 0x26282b], ['inflatable', 0xc23a12], ['belt', BLACK], ['bag', 0x23272d], ['bagStraps', 0x15181c]],
  /** The officer at the rail: an orange boiler suit, white helmet, a handheld on his chest. */
  officer: [...HEAD, ['hair', 0x15110e], ['helmet', 0xe8ebec], ['chin', BLACK], ['jacket', 0xc4481a, 0xc4481a], ['collar', 0xb03f16], ['trousers', 0xc4481a], ['boots', 0x231d19, 0x0c0c0d],
    ['loose', 0x33373b], ['inflatable', 0x1f2b3d], ['belt', BLACK], ['radio', BLACK]],
  /** The rescue boat's crew: immersion suits, lifejackets, helmets. */
  coxswain: [...HEAD, ['hair', HAIR], ['helmet', 0xe8ebec], ['chin', BLACK], ['jacket', 0xc9400f, 0xb93a0e], ['collar', 0x20252c], ['trousers', 0xc9400f], ['boots', 0x17191c, 0x0c0c0d], ['gloves', 0x1c1f23], ['inflatable', 0x20252c], ['belt', BLACK]],
  rescuer: [...HEAD, ['hair', 0x15110e], ['helmet', 0xe9b90f], ['chin', BLACK], ['jacket', 0xc9400f, 0xb93a0e], ['collar', 0x20252c], ['trousers', 0xc9400f], ['boots', 0x17191c, 0x0c0c0d], ['loose', 0x1c1f23], ['inflatable', 0x20252c], ['belt', BLACK]],
  /** Someone out of the water, or still in it: working clothes and a SOLAS lifejacket. */
  survivor: [...SURVIVOR, ['loose', SKIN]],
  /** The same, his hands closed on something. */
  signaller: [...SURVIVOR, ['gloves', SKIN]],
  /** The man on a helicopter's wire: a dry suit with a yellow yoke, helmet, harness. */
  winchman: [...HEAD, ['hair', 0x15110e], ['helmet', 0xf0c419], ['chin', BLACK], ['jacket', 0xd8380f, 0xf0b41a], ['collar', 0x20252c], ['trousers', 0xd8380f], ['boots', 0x17191c, 0x0c0c0d], ['gloves', 0x1c1f23], ['inflatable', 0x20252c], ['belt', BLACK]],
  /** One of the crew, sick or hurt: his boiler suit, no helmet, no lifejacket. */
  casualty: [...HEAD, ['hair', 0x3a2a1c], ['jacket', 0x2f5f8f, 0x2f5f8f], ['collar', 0x28527c], ['trousers', 0x2f5f8f], ['boots', 0x231d19, 0x0c0c0d], ['loose', SKIN]]
});

/* ── Poses ─────────────────────────────────────────────────────────────── */

/*
 * A pose is one row of numbers, so that two can be mixed: the hips' place and turn, the chest's turn on them, the
 * head's own; for a hand what it holds (a point, the way the thumb points along it, 1 to keep to that or 0 to
 * hang in line with the arm) and where the elbow points; for a foot its ankle, its pitch (toe down) and yaw, and
 * where the knee points. Left first, then right.
 */
const HIPS = 0, TURN = 3, BEND = 6, LOOK = 9, HANDS = 12, ELBOWS = 26, FEET = 32, KNEES = 42;
export const POSE_SIZE = 48;
export const newPose = () => new Float64Array(POSE_SIZE);
const set3 = (P, at, x, y, z) => { P[at] = x; P[at + 1] = y; P[at + 2] = z; };
const hand = (P, i, x, y, z, tx, ty, tz, hold) => { const at = HANDS + i * 7; set3(P, at, x, y, z); set3(P, at + 3, tx, ty, tz); P[at + 6] = hold; };
const foot = (P, i, x, y, z, pitch = 0, yaw = 0) => { const at = FEET + i * 5; set3(P, at, x, y, z); P[at + 3] = pitch; P[at + 4] = yaw; };
const elbow = (P, i, x, y, z) => set3(P, ELBOWS + i * 3, x, y, z);
const knee = (P, i, x, y, z) => set3(P, KNEES + i * 3, x, y, z);
/** `out` = a pose part way (0..1) from A to B. */
export function mixPose(A, B, k, out) { for (let i = 0; i < POSE_SIZE; i++) out[i] = A[i] + (B[i] - A[i]) * k; return out; }
/** The whole pose moved. */
export function shiftPose(P, x, y, z) {
  for (const at of [HIPS, HANDS, HANDS + 7, FEET, FEET + 5]) { P[at] += x; P[at + 1] += y; P[at + 2] += z; }
  return P;
}
const ANKLE = J.ankle[1], SIDE = [1, -1];

/** At ease, his weight a little to one side; `t` (s) for his breathing and the small things nobody holds still. */
export function standPose(P, t = 0, { turn = 0, nod = 0 } = {}) {
  const sway = sin(t * 0.7) * 0.008, breath = sin(t * 1.6);
  set3(P, HIPS, 0.012 + sway, 0.945, -0.005);
  set3(P, TURN, 0.02, 0.03 * sin(t * 0.31), 0.02);
  set3(P, BEND, 0.02 + 0.006 * breath, -0.02, -0.03);
  set3(P, LOOK, nod + 0.04 + 0.02 * sin(t * 0.43), turn + 0.05 * sin(t * 0.27), 0);
  SIDE.forEach((e, i) => {
    hand(P, i, e * 0.255 + sway, 0.83 + 0.003 * breath, 0.075, -e * 0.35, 0, 1, 0);
    elbow(P, i, e * 0.45, 0, -1);
    foot(P, i, e * 0.125, ANKLE, i ? 0.03 : -0.03, 0, e * 0.2);
    knee(P, i, e * 0.18, 0, 1);
  });
  return P;
}

/** The length (m) of one pace, and the walk after `s` metres: a planted foot stays where it is on the deck. On a stair `rise` metres go up with each. */
export const PACE_M = 0.66;
export function walkPose(P, s, { pace = PACE_M, rise = 0 } = {}) {
  const c = s / (2 * pace), STANCE = 0.6, half = STANCE * pace;
  set3(P, HIPS, 0.018 * sin(c * 2 * PI), 0.918 + 0.016 * cos(c * 4 * PI + 0.5), 0);
  set3(P, TURN, 0.05, 0.09 * cos(c * 2 * PI), 0.03 * sin(c * 2 * PI));
  set3(P, BEND, 0.02, -0.17 * cos(c * 2 * PI), -0.03 * sin(c * 2 * PI));
  set3(P, LOOK, 0.04, 0, 0);
  SIDE.forEach((e, i) => {
    const f = ((c + i / 2) % 1 + 1) % 1;
    let y = ANKLE, z, pitch;
    if (f < STANCE) {
      const u = f / STANCE, off = smooth(0.55, 1, u);
      z = half - 2 * half * u;
      pitch = -0.32 * (1 - smooth(0, 0.16, u)) + 0.62 * off;
      y += 0.085 * off + 0.012 * (1 - smooth(0, 0.16, u)); z += 0.035 * off;
    } else {
      const u = (f - STANCE) / (1 - STANCE);
      z = lerp(-half + 0.035, half, smooth(0, 1, u) * 0.5 + u * 0.5);
      pitch = lerp(0.62, -0.32, smooth(0, 0.85, u));
      y += lerp(0.085, 0.012, u) + 0.06 * sin(PI * u);
    }
    foot(P, i, e * 0.085, y + max(rise * z, rise ? -0.2 : 0), z, rise ? pitch * 0.4 : pitch, e * 0.1);
    knee(P, i, e * 0.12, 0, 1);
    // The arms against the legs.
    const sw = cos((c + i / 2) * 2 * PI);
    hand(P, i, e * (0.25 - 0.02 * sw), 0.86 + 0.045 * abs(sw) - 0.02 * sw, 0.07 - 0.23 * sw, -e * 0.3, 0, 1, 0);
    elbow(P, i, e * 0.35, 0, -1);
  });
  return P;
}

/** Shaking hands with someone facing him `apart` metres off, or only offering to (`k` 0..1). */
export function shakePose(P, t, apart, k = 1, nod = 0) {
  standPose(P, t, { nod });
  if (k <= 0) return P;
  const at = HANDS + 7, was = [P[at], P[at + 1], P[at + 2]];
  hand(P, 1, lerp(was[0], -0.02, k), lerp(was[1], 1.03 + 0.028 * sin(t * 13) * k, k) + 0.1 * sin(PI * k), lerp(was[2], apart / 2, k), lerp(0.35, 0.25, k), k, lerp(1, 0.2, k), k);
  elbow(P, 1, -0.45, -0.7 * k, -1);
  P[HIPS + 2] += 0.05 * k; P[TURN] += 0.05 * k; P[BEND] += 0.06 * k; P[BEND + 1] += 0.16 * k;
  return P;
}

/**
 * On a pilot ladder in front of him. `L`: `z` how far ahead of him its steps are, `half` its side ropes' distance
 * from the middle, `step` between steps, `out` its distance off the hull; `y` his height up it over its lowest step and
 * `top` that of the deck, where the steps end and two stanchions `rail` from the middle take his hands. The other
 * hand and foot go up at each step, always one of each holding; his weight comes up in between.
 */
export function ladderPose(P, L, y) {
  const S = L.step, at = y / S, n = floor(at + 1e-6), f = clamp(at - n, 0, 1);
  const rise = f - 0.6 * sin(2 * PI * f) / (2 * PI), body = (n + rise) * S - y;
  const u = smooth(0.06, 0.76, f), high = L.top - 0.06;
  let zs = 0;
  /** A foot on step k: [x, y, z] of its ankle; over the last step it is on the deck. */
  const tread = (k, e) => (k * S > high ? [e * 0.115, L.top - y + ANKLE, L.z + L.out + 0.17] : [e * 0.105, k * S - y + 0.015 + ANKLE, L.z - 0.094]);
  /** A hand's hold after step k: on the rope between two steps, or on the stanchion over the deck. */
  const hold = (k, e) => { let h = k * S + 1.49; if (h > high && h < high + 0.58) h = high; return h > high + 0.08 ? [e * L.rail, min(h, L.top + 1.08) - y, L.z + L.out + L.inboard] : [e * L.half, h - y, L.z]; };
  const m = (n % 2 + 2) % 2;            // the foot that goes up in this step; the hand of the other side with it
  SIDE.forEach((e, i) => {
    if (i === m) {
      const a = tread(n - 1, e), b = tread(n + 1, e), arc = sin(PI * u);
      foot(P, i, lerp(a[0], b[0], u) + e * 0.02 * arc, lerp(a[1], b[1], smooth(0, 0.86, u)) + 0.03 * arc, lerp(a[2], b[2], smooth(0.45, 1, u)) - 0.1 * arc, 0.12 + 0.38 * sin(PI * min(1, u * 1.35)) * (u < 0.74 ? 1 : 0), e * 0.14);
    } else { const a = tread(n, e); foot(P, i, ...a, 0.12 - 0.1 * f, e * 0.14); }
    zs += P[FEET + i * 5 + 2] / 2;
    if (i !== m) {
      const v = smooth(0.12, 0.7, f), a = hold(n - 1, e), b = hold(n + 1, e), arc = sin(PI * v);
      hand(P, i, lerp(a[0], b[0], v) + e * 0.035 * arc, lerp(a[1], b[1], v), lerp(a[2], b[2], v) - 0.075 * arc, 0, 1, 0, 1 - 0.35 * arc);
    } else { const a = hold(n, e); hand(P, i, ...a, 0, 1, 0, 1); }
    elbow(P, i, e * 0.62, -0.75, -0.55);
  });
  // The hips: out from the ladder, further as the knee comes up, over the foot that carries him.
  const e = SIDE[1 - m], bent = sin(PI * clamp(f * 1.15 - 0.05, 0, 1)), on = clamp((zs - (L.z - 0.094)) / (L.out + 0.26), 0, 1);
  // In towards the stanchions as he takes hold of them.
  const grab = clamp(((P[HANDS + 2] + P[HANDS + 9]) / 2 - L.z) / (L.out + L.inboard), 0, 1);
  const hx = e * 0.028 * sin(PI * clamp(f, 0, 1)), hy = 0.555 + body + 0.12 * on, hz = lerp(L.z - 0.455 - 0.045 * bent + 0.26 * grab, zs - 0.17, on);
  set3(P, HIPS, hx, hy, hz);
  const yaw = -e * 0.1 * bent, roll = -e * 0.075 * bent;
  set3(P, TURN, 0.12 + 0.1 * bent + 0.3 * grab * (1 - on) + 0.15 * on, yaw, roll);
  set3(P, BEND, 0.05 - 0.05 * bent, -yaw * 1.5, -roll * 1.2);
  set3(P, LOOK, -0.38 + 0.3 * on, 0.1 * sin(y * 1.3), 0);
  // A knee may not come into the ladder: it goes out past the side rope as far as it has to.
  SIDE.forEach((s, i) => {
    const a = FEET + i * 5, x0 = hx + s * J.hip[0], y0 = hy + J.hip[1] - J.hips[1] + s * roll * J.hip[0], z0 = hz - s * yaw * J.hip[0];
    const dx = P[a] - x0, dy = P[a + 1] - y0, dz = P[a + 2] - z0, d = clamp(hypot(dx, dy, dz), 0.1, (THIGH + SHIN) * 0.998);
    const ux = dx / d, uy = dy / d, uz = dz / d, k = (d * d + THIGH * THIGH - SHIN * SHIN) / (2 * d), h = sqrt(max(1e-6, THIGH * THIGH - k * k));
    // Ahead and sideways, both square to the line from the hip to the ankle.
    const fl = hypot(-uz * ux, -uz * uy, 1 - uz * uz) || 1, F = [-uz * ux / fl, -uz * uy / fl, (1 - uz * uz) / fl];
    const G = [uy * F[2] - uz * F[1], uz * F[0] - ux * F[2], ux * F[1] - uy * F[0]], g = G[0] * s >= 0 ? 1 : -1;
    const limit = lerp(L.z - 0.155, 9, on), c = clamp((limit - (z0 + uz * k)) / (h * F[2]), -0.25, 0.94), q = sqrt(1 - c * c) * g;
    knee(P, i, F[0] * c + G[0] * q, F[1] * c + G[1] * q, F[2] * c + G[2] * q);
  });
  return P;
}

const A = newPose(), Z = newPose();
/** How long (s) and how far in from the deck edge (m) he steps aboard. */
export const BOARD_S = 3.2, BOARD_IN_M = 0.88;
/**
 * From the head of the ladder onto the deck, `k` 0..1: between the stanchions, a hand on each, a foot at a time, then
 * a pace in. In the frame of his place on the ladder; `ahead` how far ahead of it he comes to stand.
 */
export function boardPose(P, L, k, ahead, t = 0) {
  ladderPose(A, L, L.top);
  shiftPose(standPose(Z, t), 0, 0, ahead);
  const w = smooth(0, 1, k);
  mixPose(A, Z, w, P);
  // The body up over the deck edge first, then in.
  P[HIPS + 1] = lerp(A[HIPS + 1], Z[HIPS + 1], smooth(0, 0.62, k));
  P[HIPS + 2] = lerp(A[HIPS + 2], Z[HIPS + 2], smooth(0.02, 0.95, k));
  P[TURN] += 0.22 * sin(PI * clamp(k * 1.6, 0, 1)); P[BEND] += 0.1 * sin(PI * clamp(k * 1.5, 0, 1));
  const n = floor(L.top / L.step + 1e-6), m = (n % 2 + 2) % 2, edge = L.z + L.out;
  const move = (i, a, b, u, lift) => {
    const at = FEET + i * 5, v = smooth(0, 1, u), arc = sin(PI * v);
    set3(P, at, lerp(a[0], b[0], v), lerp(a[1], b[1], smooth(0, 0.8, v)) + lift * arc, lerp(a[2], b[2], smooth(0.12, 1, v)));
    P[at + 3] = lerp(0.12, 0, v) + 0.4 * sin(PI * clamp(v * 1.4, 0, 1)) * (v < 0.72 ? 1 : 0);
  };
  const from = (i) => [A[FEET + i * 5], A[FEET + i * 5 + 1], A[FEET + i * 5 + 2]], to = (i) => [Z[FEET + i * 5], Z[FEET + i * 5 + 1], Z[FEET + i * 5 + 2]];
  const lead = m, trail = 1 - m, eL = SIDE[lead], first = [eL * 0.115, L.top - L.top + ANKLE, edge + 0.24];
  // The leading foot onto the deck, the other past it, then the first beside it.
  if (k < 0.66) move(lead, from(lead), first, k / 0.26, 0.05); else move(lead, first, to(lead), (k - 0.66) / 0.28, 0.07);
  move(trail, from(trail), to(trail), (k - 0.26) / 0.42, 0.13);
  SIDE.forEach((e, i) => {
    const at = HANDS + i * 7, a = [A[at], A[at + 1], A[at + 2]], off = i === lead ? 0.16 : 0.3, v = smooth(off, off + 0.34, k), q = smooth(0, 0.3, k);
    // Up onto the stanchion if he still had the rope, down it to a push at hip height, then to his side.
    const g = [lerp(a[0], e * L.rail, q), lerp(a[1], 0.98, smooth(0, 0.36, k)), lerp(a[2], edge + L.inboard, q)];
    set3(P, at, lerp(g[0], Z[at], v) + e * 0.05 * sin(PI * v), lerp(g[1], Z[at + 1], v), lerp(g[2], Z[at + 2], v));
    P[at + 6] = 1 - v; set3(P, at + 3, lerp(0, Z[at + 3], v), 1 - v, lerp(0, Z[at + 5], v));
    // The elbow out as he pushes himself up past the stanchion, then back.
    elbow(P, i, e * lerp(lerp(0.62, 0.95, q), 0.45, v), lerp(lerp(-0.75, 0.25, q), 0, v), lerp(lerp(-0.55, -0.35, q), -1, v));
    const j = KNEES + i * 3, n2 = smooth(0, 0.4, k);
    knee(P, i, lerp(A[j], e * 0.3, n2), lerp(A[j + 1], 0.1, n2), lerp(A[j + 2], 1, n2));
  });
  P[LOOK] = lerp(A[LOOK], 0.05, w) + 0.25 * sin(PI * clamp(k * 1.7, 0, 1));
  return P;
}

/** At a wheel `y` up and `z` ahead, `r` its radius, turned by `a`; his knees give with the sea. */
export function helmPose(P, t, { y = 0.84, z = 0.37, r = 0.16, a = 0 } = {}) {
  standPose(P, t);
  const give = 0.02 * sin(t * 2.1);
  set3(P, HIPS, 0.01 * sin(t * 1.1), 0.875 + give, -0.07); set3(P, TURN, 0.16, 0, 0.02 * sin(t * 1.1)); set3(P, BEND, 0.06, 0, 0); set3(P, LOOK, 0.02, 0.18 * sin(t * 0.33), 0);
  SIDE.forEach((e, i) => {
    const q = a + (i ? PI - 0.25 : 0.25);
    hand(P, i, cos(q) * r, y + sin(q) * r * 0.94, z - sin(q) * r * 0.34, -sin(q) * e, cos(q) * e * 0.94, -cos(q) * e * 0.34, 1);
    elbow(P, i, e * 0.7, -1, -0.3);
    foot(P, i, e * 0.17, ANKLE, i ? 0.05 : -0.06, 0, e * 0.25);
    knee(P, i, e * 0.25, 0, 1);
  });
  return P;
}

/** Down on one knee, both hands on something low ahead of him (`y`, `z`). */
export function kneelPose(P, t, { y = 0.5, z = 0.42, spread = 0.13 } = {}) {
  const w = sin(t * 1.3);
  set3(P, HIPS, 0, 0.56, -0.02); set3(P, TURN, 0.3 + 0.02 * w, 0, 0); set3(P, BEND, 0.26, 0.05 * w, 0); set3(P, LOOK, 0.62, 0.06 * w, 0);
  foot(P, 0, 0.13, ANKLE, 0.3, 0, 0.15); knee(P, 0, 0.3, 0.3, 1);
  foot(P, 1, -0.12, 0.135, -0.44, 1.05, 0); knee(P, 1, -0.2, -0.6, 1);
  SIDE.forEach((e, i) => { hand(P, i, e * spread + 0.02 * w * e, y + 0.012 * w, z, -e * 0.8, 0.1, 0.6, 0.4); elbow(P, i, e * 0.8, -0.3, -0.7); });
  return P;
}

/** Up on both knees, a hand flare held high and clear in his right hand, his face turned from it; `FLARE` where it burns. */
export const FLARE = Object.freeze({ hand: [-0.36, 1.53, 0.16], tip: [-0.38, 1.86, 0.17] });
export function flarePose(P, t) {
  const w = 0.012 * sin(t * 1.9);
  set3(P, HIPS, 0, 0.525, 0); set3(P, TURN, 0.02, 0.05, 0.05); set3(P, BEND, -0.03, -0.12, 0.08); set3(P, LOOK, 0.05, 0.45 + 0.1 * sin(t * 0.5), -0.05);
  SIDE.forEach((e, i) => { foot(P, i, e * 0.12, 0.09, -0.39, 1.35, 0); knee(P, i, e * 0.25, -1, 0.75); });
  hand(P, 0, 0.27, 0.42, 0.13, -0.5, 0.2, 0.8, 0.3); elbow(P, 0, 0.7, -0.2, -0.7);
  hand(P, 1, FLARE.hand[0] + w, FLARE.hand[1], FLARE.hand[2] + w, -0.06, 1, 0.03, 0.85); elbow(P, 1, -0.9, -0.4, -0.3);
  return P;
}

/** Sitting `seat` metres above his feet, huddled, his forearms on his knees. */
export function sitPose(P, t, { seat = 0.31 } = {}) {
  const w = sin(t * 1.5);
  set3(P, HIPS, 0, seat + 0.115, -0.03); set3(P, TURN, 0.12, 0, 0); set3(P, BEND, 0.4 + 0.01 * w, 0, 0); set3(P, LOOK, 0.36, 0.15 * sin(t * 0.4), 0);
  SIDE.forEach((e, i) => {
    foot(P, i, e * 0.12, ANKLE, 0.4, 0, e * 0.2); knee(P, i, e * 0.22, 1, 0.6);
    hand(P, i, e * 0.06, seat + 0.3, 0.43, -e * 0.9, 0.3, 0.2, 0); elbow(P, i, e * 0.9, -0.4, -0.2);
  });
  return P;
}

/** On his back once his group is turned to lie: straight, his hands on his chest. */
export function liePose(P, t) {
  standPose(P, 0);
  set3(P, HIPS, 0, 0.96, 0); set3(P, TURN, 0, 0, 0); set3(P, BEND, 0.05 + 0.006 * sin(t * 1.7), 0, 0); set3(P, LOOK, 0.22, 0.12 * sin(t * 0.3), 0);
  SIDE.forEach((e, i) => { foot(P, i, e * 0.13, ANKLE + 0.005, 0.02, 0.35, e * 0.35); knee(P, i, e * 0.3, 0, 1); hand(P, i, e * 0.04, 1.12 + i * 0.06, 0.24, -e, 0.2, 0, 0.6); elbow(P, i, e, -0.2, -0.3); });
  return P;
}

/** On a helicopter's wire, his legs loose under him, his hands on the strop before his chest; `rail` (0..1) on a stretcher's rail beside him instead, `y` up and `z` ahead. */
export function hangPose(P, t, { rail = 0, y = 0.72, z = 0.35 } = {}) {
  const w = sin(t * 1.1);
  set3(P, HIPS, 0, 0.95, -0.02); set3(P, TURN, -0.08, 0.03 * w, 0); set3(P, BEND, 0.12, 0, 0); set3(P, LOOK, 0.1 + 0.3 * rail, 0.12 * sin(t * 0.6), 0);
  SIDE.forEach((e, i) => {
    foot(P, i, e * 0.11, 0.14 + 0.02 * i, 0.03 + (i ? 0.07 : -0.05) + 0.02 * w, 0.6, e * 0.12); knee(P, i, e * 0.15, 0, 1);
    hand(P, i, lerp(e * 0.03, e * 0.3, rail), lerp(1.44 + 0.09 * i, y, rail), lerp(0.24 + 0.03 * i, z, rail), lerp(-e * 0.1, -e, rail), lerp(1, 0.1, rail), 0, 0.9); elbow(P, i, e * 0.8, -0.7, -0.3);
  });
  return P;
}

/** Floating in a lifejacket: legs and arms treading water, `wave` (0..1) an arm up for help. */
export function floatPose(P, t, wave = 0) {
  set3(P, HIPS, 0, 0.96, 0); set3(P, TURN, -0.2, 0, 0); set3(P, BEND, 0.05, 0.06 * sin(t * 1.2), 0); set3(P, LOOK, -0.1, 0.25 * sin(t * 0.5), 0);
  SIDE.forEach((e, i) => {
    const q = t * 2.4 + i * PI;
    foot(P, i, e * (0.16 + 0.05 * sin(q)), 0.27 + 0.07 * cos(q), 0.03 + 0.2 * sin(q), 0.75, e * 0.2); knee(P, i, e * 0.3, 0.2, 1);
    hand(P, i, e * (0.52 + 0.08 * cos(q)), 1.29 + 0.05 * sin(q * 1.1), 0.27 + 0.1 * sin(q), -e * 0.2, 0.5, 1, 0); elbow(P, i, e * 0.7, -0.4, -0.7);
  });
  if (wave > 0) {
    const at = HANDS + 7;
    hand(P, 1, lerp(P[at], -0.33 + 0.16 * sin(t * 7), wave), lerp(P[at + 1], 1.98, wave), lerp(P[at + 2], 0.06, wave), lerp(0.2, 0.9, wave), 0.4, lerp(1, 0.2, wave), 0);
    elbow(P, 1, -1, 0.1, -0.1);
  }
  return P;
}

/* ── The figures ───────────────────────────────────────────────────────── */

const jobs = new Map(), done = new Map();
/** Works on the shapes asked for until `ms` have gone by (a few ms a frame: they are asked for well before they are seen). */
export function workOnPeople(ms = 5) {
  if (!jobs.size) return true;
  const until = performance.now() + ms;
  for (const [key, job] of jobs) {
    for (;;) {
      const r = job.next();
      if (r.done) { done.set(key, r.value); jobs.delete(key); break; }
      if (performance.now() > until) return false;
    }
  }
  return true;
}
const ask = (name, coarse) => { const key = `${name}:${coarse}`; if (!done.has(key) && !jobs.has(key)) jobs.set(key, pieceJob(name, coarse)); return done.has(key); };
/** A shape at once. */
export function shapeOf(name, coarse) {
  const key = `${name}:${coarse}`;
  if (!done.has(key)) { const job = jobs.get(key) ?? pieceJob(name, coarse); let r; do r = job.next(); while (!r.done); done.set(key, r.value); jobs.delete(key); }
  return done.get(key);
}

const PAINT_VERTEX = ['attribute vec3 aMark;\nattribute vec3 aSecond;\nvarying vec3 vMark;\nvarying vec3 vSecond;\nvarying vec3 vWorn;', 'vMark = aMark; vSecond = aSecond; vWorn = position;'];
const PAINT_FRAGMENT = `varying vec3 vMark;
varying vec3 vSecond;
varying vec3 vWorn;
float peopleHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float peopleNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(peopleHash(i), peopleHash(i + vec3(1, 0, 0)), f.x), mix(peopleHash(i + vec3(0, 1, 0)), peopleHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(peopleHash(i + vec3(0, 0, 1)), peopleHash(i + vec3(1, 0, 1)), f.x), mix(peopleHash(i + vec3(0, 1, 1)), peopleHash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float peopleBand(float v, float at, float half_) { return half_ - abs(v - at); }
/* Where on a garment there is tape (x) and its second colour (y): metres in from the edge, by the place on it as built. */
vec2 peopleMarks(int g, vec3 p) {
  float x = abs(p.x), a = (x - 0.185) * 0.766044 - (p.y - 1.425) * 0.642788;
  if (g == 1) return x > 0.24 ? vec2(max(peopleBand(a, 0.15, 0.024), peopleBand(a, 0.42, 0.022)), 0.2 - a) : vec2(peopleBand(p.y, 1.075, 0.026), p.y - 1.265 - 0.12 * max(0.0, x - 0.1));
  if (g == 2) return vec2(peopleBand(p.y, 0.36, 0.026), -1.0);
  if (g == 3) return vec2(-1.0, 0.026 - p.y);
  if (g == 4) return vec2(p.z > 0.02 ? max(peopleBand(p.y, 1.345, 0.024), peopleBand(p.y, 1.16, 0.012)) : p.z < -0.05 ? 0.05 - x : -1.0, -1.0);
  if (g == 5) return vec2(p.z > 0.03 ? peopleBand(p.y, 1.27, 0.027) : p.y > 1.45 ? peopleBand(x, 0.1, 0.028) : -1.0, -1.0);
  if (g == 6) return vec2(p.z < -0.24 ? peopleBand(p.y, 1.315, 0.014) : -1.0, -1.0);
  if (g == 7) return vec2(-1.0, p.z > 0.04 ? 0.0046 - abs(p.y - 1.691 - 0.0032 * cos((x - 0.03) * 70.0)) - 0.07 * max(0.0, x - 0.036) - 2.0 * max(0.0, 0.015 - x) - 2.0 * max(0.0, x - 0.05) : -1.0);
  if (g == 8) return vec2(-1.0, 0.0062 - length(vec2(x - 0.0305, p.y - 1.6668)));
  return vec2(-1.0);
}
`;

/**
 * The people of one view. `figure(outfit)` a person: { group, pose, apply(distance), ready }; put its numbers in
 * `pose` with the poses above, then `apply`. `work()` once a frame.
 */
export function createPeople(THREE, { lite = false, glow = { value: 0 } } = {}) {
  const FINE = lite ? 1.9 : 1, COARSE = lite ? 2.6 : 1.7, NEAR_M = 14;
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  // `glow`: how much of their own colours they show in a light of their own (a helicopter's searchlight), with none in the scene for it.
  material.onBeforeCompile = (shader) => {
    shader.uniforms.peopleGlow = glow;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${PAINT_VERTEX[0]}`).replace('#include <begin_vertex>', `#include <begin_vertex>\n${PAINT_VERTEX[1]}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float peopleGlow;\n${PAINT_FRAGMENT}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * peopleGlow;')
      .replace('#include <color_fragment>', `#include <color_fragment>
  float worn = floor(vMark.x + 0.5), fine = max(length(fwidth(vWorn)) * 0.7, 1e-5);
  vec2 marks = clamp(peopleMarks(int(vMark.y + 0.5), vWorn) / fine + 0.5, 0.0, 1.0);
  float tape = marks.x;
  if (vMark.y > 6.5 && vMark.y < 7.5 && vWorn.z > 0.06) {
    // The mouth: lips a little redder, the line between them, a shadow under the lower one.
    float mx = abs(vWorn.x), my = vWorn.y - 1.6018 - 0.0022 * smoothstep(0.012, 0.026, mx), wide = 1.0 - smoothstep(0.018, 0.027, mx);
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.02, 0.7, 0.68), wide * smoothstep(0.0095, 0.004, abs(my + 0.0008)));
    diffuseColor.rgb *= 1.0 - 0.72 * wide * smoothstep(0.0011 + fine, 0.0, abs(my)) * min(1.0, 0.002 / fine) - 0.2 * wide * smoothstep(0.005, 0.0, abs(my + 0.0125));
  }
  diffuseColor.rgb = mix(diffuseColor.rgb, vSecond, marks.y);
  float grain = peopleNoise(vWorn * 34.0);
  if (worn < 0.5 || worn > 3.5) diffuseColor.rgb *= 0.9 + 0.2 * grain;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.65, 0.67), tape);
  diffuseColor.rgb *= mix(0.42, 1.0, vMark.z);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = worn < 0.5 ? 0.93 : worn < 1.5 ? 0.58 : worn < 2.5 ? 0.34 : worn < 3.5 ? 0.62 : 0.55;
  roughnessFactor = mix(roughnessFactor, 0.36, tape);`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>${lite ? '' : `
  {
    // The cloth's small creases, gone where they would be finer than a pixel.
    float px = length(fwidth(vWorn)), amount = (worn < 0.5 ? 1.0 : worn > 3.5 ? 0.35 : 0.0) * (1.0 - tape) * clamp(1.6 - px * 120.0, 0.0, 1.0);
    if (amount > 0.01) {
      float h = (peopleNoise(vWorn * vec3(30.0, 17.0, 30.0)) * 0.0045 + peopleNoise(vWorn * 85.0) * 0.0009) * amount;
      vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx);
      float det = dot(sx, r1);
      vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
      normal = normalize(abs(det) * normal - grad);
    }
  }`}`);
  };
  material.customProgramCacheKey = () => `people-${lite ? 'lite' : 'full'}-2`;

  /* One geometry an outfit and detail, shared by all who wear it. */
  const made = new Map(), figures = new Set(), color = new THREE.Color();
  function geometryOf(outfit, coarse, wait) {
    const key = `${outfit}:${coarse}`;
    if (made.has(key)) return made.get(key);
    let ready = true;
    for (const [name] of OUTFITS[outfit]) ready = ask(name, coarse) && ready;
    if (!ready && !wait) return null;
    const parts = OUTFITS[outfit].map(([name, first, second]) => ({ s: shapeOf(name, coarse), name, first, second: second ?? first }));
    const n = parts.reduce((a, p) => a + p.s.pos.length / 3, 0), m = parts.reduce((a, p) => a + p.s.idx.length, 0);
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), sec = new Float32Array(n * 3), mark = new Float32Array(n * 3), si = new Uint16Array(n * 4), sw = new Float32Array(n * 4), idx = new Uint32Array(m);
    let v = 0, q = 0;
    for (const { s, name, first, second } of parts) {
      const k = s.pos.length / 3;
      pos.set(s.pos, v * 3); nor.set(s.nor, v * 3); mark.set(s.mark, v * 3); si.set(s.skinIndex, v * 4); sw.set(s.skinWeight, v * 4);
      const a = color.setHex(first).toArray(), b = color.setHex(second).toArray();
      for (let i = 0; i < k; i++) {
        const o = (v + i) * 3;
        for (let c = 0; c < 3; c++) { col[o + c] = a[c]; sec[o + c] = b[c]; }
        if (name === 'head') tint(s.pos, i, col, o);
      }
      for (let i = 0; i < s.idx.length; i++) idx[q++] = s.idx[i] + v;
      v += k;
    }
    const g = new THREE.BufferGeometry();
    for (const [name2, data, size] of [['position', pos, 3], ['normal', nor, 3], ['color', col, 3], ['aSecond', sec, 3], ['aMark', mark, 3], ['skinIndex', si, 4], ['skinWeight', sw, 4]]) g.setAttribute(name2, new THREE.BufferAttribute(data, size));
    g.setIndex(new THREE.BufferAttribute(idx, 1));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.5);
    g.boundingBox = new THREE.Box3(new THREE.Vector3(-0.7, -0.1, -0.7), new THREE.Vector3(0.7, 2.1, 0.7));
    made.set(key, g);
    return g;
  }
  /** A face's colour: redder lips, nose, cheeks and ears, a shaven jaw. */
  function tint(p, i, col, o) {
    const x = abs(p[i * 3]), y = p[i * 3 + 1], z = p[i * 3 + 2], blob = (cx, cy, cz, r) => max(0, 1 - hypot(x - cx, (y - cy) * 1.4, z - cz) / r);
    const lips = 0, red = 0.5 * blob(0.045, 1.632, 0.075, 0.035) + 0.6 * blob(0, 1.64, 0.105, 0.022) + 0.55 * blob(0.08, 1.658, -0.006, 0.03);
    const beard = 0.2 * smooth(1.615, 1.585, y) * smooth(0, 0.05, z) * (1 - lips);
    col[o] *= (1 + 0.1 * red) * (1 - beard) * (1 - 0.15 * lips); col[o + 1] *= (1 - 0.2 * red) * (1 - beard * 0.9) * (1 - 0.45 * lips); col[o + 2] *= (1 - 0.2 * red) * (1 - beard * 0.75) * (1 - 0.4 * lips);
  }

  /* The skeleton: each bone placed on its own in the figure's frame, none under another. */
  const at0 = (name, e) => { const p = J[name.replace(/^upperArm$|^shoulderHalf$/, 'shoulder').replace(/^elbowHalf$|^forearm$/, 'elbow').replace(/^hand$/, 'wrist').replace(/^hipHalf$|^thigh$/, 'hip').replace(/^kneeHalf$|^shin$/, 'knee').replace(/^foot$/, 'ankle')]; return new THREE.Vector3(p[0] * e, p[1], p[2]); };
  const rest = [...TRUNK.map((n) => at0(n, 1)), ...LIMB.map((n) => at0(n, 1)), ...LIMB.map((n) => at0(n, -1))];
  const inverses = rest.map((p) => new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z));
  const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
  const e1 = new THREE.Euler(0, 0, 0, 'YXZ'), m1 = new THREE.Matrix4();
  const euler = (P, at, q) => q.setFromEuler(e1.set(P[at], P[at + 1], P[at + 2], 'YXZ'));
  const basis = (x, y, q, z = new THREE.Vector3()) => { z.crossVectors(x, y); return q.setFromRotationMatrix(m1.makeBasis(x, y, z)); };
  // As built: a limb's own axis and the way it bends (an elbow's forearm ahead, a knee ahead), as a turn to undo.
  const back = [1, -1].map((e) => {
    const x = V().set(ARM_DIR[0] * e, ARM_DIR[1], 0), ahead = V().set(0, 0, 1), leg = (a, b) => { const d = V().fromArray(J[b]).sub(V().fromArray(J[a])).normalize(); d.x *= e; return d; };
    const square = (d) => V().set(0, 0, 1).addScaledVector(d, -d.z).normalize();
    const thigh = leg('hip', 'knee'), shin = leg('knee', 'ankle');
    const f = V().set(HAND.f[0] * e, HAND.f[1], 0);
    return { arm: basis(x, ahead, Q()).invert(), thigh: basis(thigh, square(thigh), Q()).invert(), shin: basis(shin, square(shin), Q()).invert(), hand: basis(f, V().set(0, 0, 1), Q()).invert() };
  });
  const off = (a, b, e = 1) => V().set((J[b][0] - J[a][0]) * e, J[b][1] - J[a][1], J[b][2] - J[a][2]);
  const O = { spine: off('hips', 'spine'), chest: off('spine', 'chest'), neck: off('chest', 'neck'), head: off('neck', 'head'), clav: [1, -1].map((e) => off('chest', 'clavicle', e)), shoulder: [1, -1].map((e) => off('clavicle', 'shoulder', e)), hip: [1, -1].map((e) => off('hips', 'hip', e)) };
  const qH = Q(), qS = Q(), qC = Q(), qN = Q(), qD = Q(), qL = Q(), qU = Q(), qF = Q(), qW = Q(), q1 = Q();
  const pH = V(), pS = V(), pC = V(), pN = V(), pD = V(), pL = V(), pA = V(), pE = V(), pW = V(), tip = V(), d1 = V(), d2 = V(), pole = V(), axis = V(), thumb = V(), fing = V(), palm = V(), x1 = V(), y1 = V(), n1 = V(), z1 = V();

  /** Two bones from `a` towards `c` (moved in when out of reach), the joint between on the `pole`'s side: `b`; `x1`, `y1` the first's axis and the pole square to it. */
  function reach(a, c, l1, l2, b) {
    axis.subVectors(c, a);
    let d = axis.length() || 1e-6;
    axis.divideScalar(d);
    const most = (l1 + l2) * 0.9985, least = abs(l1 - l2) + 0.19;
    if (d > most || d < least) { d = clamp(d, least, most); c.copy(a).addScaledVector(axis, d); }
    pole.addScaledVector(axis, -pole.dot(axis));
    if (pole.lengthSq() < 1e-8) pole.set(0, 0, 1).addScaledVector(axis, -axis.z);
    pole.normalize();
    const k = (d * d + l1 * l1 - l2 * l2) / (2 * d), h = sqrt(max(0, l1 * l1 - k * k));
    b.copy(a).addScaledVector(axis, k).addScaledVector(pole, h);
  }

  function solve(P, bones) {
    const put = (i, p, q) => { bones[i].position.copy(p); bones[i].quaternion.copy(q); };
    euler(P, TURN, qH); euler(P, BEND, q1); qC.multiplyQuaternions(qH, q1); qS.slerpQuaternions(qH, qC, 0.5); euler(P, LOOK, qD); qN.slerpQuaternions(qC, qD, 0.5);
    pH.set(P[HIPS], P[HIPS + 1], P[HIPS + 2]);
    pS.copy(O.spine).applyQuaternion(qH).add(pH); pC.copy(O.chest).applyQuaternion(qS).add(pS); pN.copy(O.neck).applyQuaternion(qC).add(pC); pD.copy(O.head).applyQuaternion(qN).add(pN);
    put(0, pH, qH); put(1, pS, qS); put(2, pC, qC); put(3, pN, qN); put(4, pD, qD);
    for (let i = 0; i < 2; i++) {
      const e = i ? -1 : 1, base = TRUNK.length + i * LIMB.length, h = HANDS + i * 7;
      // The arm: the shoulder goes up and ahead with a hand that is up or ahead.
      tip.set(P[h], P[h + 1], P[h + 2]);
      pL.copy(O.clav[i]).applyQuaternion(qC).add(pC); pA.copy(O.shoulder[i]).applyQuaternion(qC).add(pL);
      d1.subVectors(tip, pA).normalize(); y1.set(0, 1, 0).applyQuaternion(qC); z1.set(0, 0, 1).applyQuaternion(qC);
      q1.setFromEuler(e1.set(0, -e * 0.28 * max(0, d1.dot(z1)), e * 0.5 * smooth(-0.15, 1, d1.dot(y1)), 'YXZ'));
      qL.multiplyQuaternions(qC, q1); pA.copy(O.shoulder[i]).applyQuaternion(qL).add(pL);
      thumb.set(P[h + 3], P[h + 4], P[h + 5]).normalize();
      let hold = P[h + 6];
      pE.copy(pA);
      for (let r = 0; r < 3; r++) {
        // The fingers in line with the forearm as far as what they hold lets them; an arm along it only rests on it.
        fing.subVectors(tip, pE).normalize(); hold = P[h + 6] * smooth(0.12, 0.5, sqrt(max(0, 1 - fing.dot(thumb) ** 2))); fing.addScaledVector(thumb, -hold * fing.dot(thumb)).normalize();
        d2.copy(thumb).addScaledVector(fing, -thumb.dot(fing)).normalize();
        if (i) palm.crossVectors(d2, fing); else palm.crossVectors(fing, d2);
        pW.copy(tip).addScaledVector(fing, -HAND.gripF).addScaledVector(palm, -HAND.gripN * hold);
        pole.set(P[ELBOWS + i * 3], P[ELBOWS + i * 3 + 1], P[ELBOWS + i * 3 + 2]);
        reach(pA, pW, UPPER_ARM, FOREARM, pE);
      }
      x1.subVectors(pE, pA).normalize(); y1.copy(pole).negate(); y1.addScaledVector(x1, -y1.dot(x1)).normalize();
      n1.crossVectors(x1, y1); basis(x1, y1, qU, z1).multiply(back[i].arm);
      x1.subVectors(pW, pE).normalize(); y1.crossVectors(n1, x1).normalize(); basis(x1, y1, qF, z1).multiply(back[i].arm);
      basis(fing, d2, qW, z1).multiply(back[i].hand);
      // The forearm turns part of the way with the hand.
      d1.copy(d2).addScaledVector(x1, -d2.dot(x1)).normalize();
      const turn = Math.atan2(z1.crossVectors(y1, d1).dot(x1), y1.dot(d1));
      qF.premultiply(q1.setFromAxisAngle(x1, turn * 0.55));
      put(base, pL, qL); put(base + 2, pA, qU); put(base + 1, pA, q1.slerpQuaternions(qL, qU, 0.5));
      put(base + 4, pE, qF); put(base + 3, pE, q1.slerpQuaternions(qU, qF, 0.5)); put(base + 5, pW, qW);
      // The leg.
      const f = FEET + i * 5, k = KNEES + i * 3;
      pA.copy(O.hip[i]).applyQuaternion(qH).add(pH); pW.set(P[f], P[f + 1], P[f + 2]); pole.set(P[k], P[k + 1], P[k + 2]);
      reach(pA, pW, THIGH, SHIN, pE);
      x1.subVectors(pE, pA).normalize(); y1.copy(pole).addScaledVector(x1, -pole.dot(x1)).normalize(); n1.crossVectors(x1, y1); basis(x1, y1, qU, z1).multiply(back[i].thigh);
      x1.subVectors(pW, pE).normalize(); y1.crossVectors(n1, x1).normalize(); basis(x1, y1, qF, z1).multiply(back[i].shin);
      qW.setFromEuler(e1.set(P[f + 3], P[f + 4], 0, 'YXZ'));
      put(base + 7, pA, qU); put(base + 6, pA, q1.slerpQuaternions(qH, qU, 0.5)); put(base + 9, pE, qF); put(base + 8, pE, q1.slerpQuaternions(qU, qF, 0.5)); put(base + 10, pW, qW);
    }
  }

  return {
    material,
    /** A person in an outfit (OUTFITS). His shape is worked on from now; he shows from when it is ready, at the latest when he is applied near by. */
    figure(outfit) {
      const group = new THREE.Group(), bones = rest.map((p, i) => { const b = new THREE.Bone(); b.name = BONES[i]; b.position.copy(p); return b; });
      const skeleton = new THREE.Skeleton(bones, inverses);
      let mesh = null;
      const pose = standPose(newPose());
      geometryOf(outfit, COARSE, false);
      const f = {
        group, pose, bones,
        get ready() { return !!mesh; },
        /** Takes `pose`; `distance` (m) from the eye sets the detail. */
        apply(distance = 0) {
          const near = distance < NEAR_M * (mesh?.userData.near ? 1.25 : 1);
          let g = near ? geometryOf(outfit, FINE, false) : null;
          const fine = !!g;
          g ??= geometryOf(outfit, COARSE, distance < 25 && !mesh) ?? mesh?.geometry;
          if (!g) return false;
          if (!mesh) {
            mesh = new THREE.SkinnedMesh(g, material);
            mesh.name = 'person';
            mesh.boundingSphere = g.boundingSphere; mesh.boundingBox = g.boundingBox;
            mesh.add(...bones);
            mesh.bind(skeleton, new THREE.Matrix4());
            group.add(mesh);
          } else if (mesh.geometry !== g) mesh.geometry = g;
          mesh.userData.near = fine;
          solve(pose, bones);
          return true;
        },
        /** The place of a joint in the group's frame (after apply). */
        joint(name, out) { return out.copy(bones[BONES.indexOf(name)].position); },
        dispose() { group.removeFromParent(); skeleton.dispose(); figures.delete(f); }
      };
      figures.add(f);
      return f;
    },
    work: (ms) => workOnPeople(ms),
    dispose() {
      for (const f of [...figures]) f.dispose();
      for (const g of made.values()) g.dispose();
      made.clear(); material.dispose();
    }
  };
}

/** A walk begun from standing: metres gone and how much of a walk it is (0..1), `t` seconds after, at `ms` metres a second. */
export function setOff(t, ms, out = {}) { const T = 0.45; out.s = t <= 0 ? 0 : ms * (t - T * (1 - exp(-t / T))); out.k = t <= 0 ? 0 : 1 - exp(-t / T); return out; }
