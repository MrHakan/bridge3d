import { test } from 'node:test';
import assert from 'node:assert/strict';
import { OWN_SHIPS } from '../js/fleet.js';
import { KN, makeShipSpec, createOwnShip, mulberry32 } from '../js/colreg/sim-core.js';
import { loadingCondition } from '../js/keel.js';
import { createMmg, mmgShip, mmgForces, mmgApplies, KVLCC2, MMG_MIN_L } from '../js/mmg.js';
import { wheelhousePoster } from '../js/poster.js';
import { loadArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';

const DT = 0.25;
const norm180 = (d) => ((d % 360) + 540) % 360 - 180;
const specOf = (id) => makeShipSpec(OWN_SHIPS[id].type, mulberry32(7), { L: OWN_SHIPS[id].L });

/** Her own ship on the MMG model at a steady full ahead on 000°, at the origin. */
function approach(id, loading = 'loaded') {
  const spec = specOf(id), m = createMmg(spec, loadingCondition(spec, loading));
  const st = createOwnShip(spec, { e: 0, n: 0, heading: 0, telegraph: 4 });
  st.helm = 0;
  for (let t = 0; t < 1500; t += DT) m.step(st, DT);
  Object.assign(st, { e: 0, n: 0, heading: 0 });
  return { st, m, spec };
}

test('MMG: the KVLCC2 at her own particulars keeps the paper\'s coefficients', () => {
  const K = KVLCC2;
  const c = mmgShip({ L: K.L, B: K.B, T: K.d, type: 'tanker', maxSpeedKn: 15.5 }, { mean: K.d, cb: K.cb, vol: K.cb * K.L * K.B * K.d });
  for (const k of ['Yv', 'Nv', 'Nr', 'R0']) assert.ok(Math.abs(c[k] / K[k] - 1) < 1e-9, `${k}: ${c[k]} against ${K[k]}`);
  // m' = ∇/(½ L² d) and the added masses as published.
  assert.ok(Math.abs(c.mx / (0.5 * 1025 * K.L ** 2 * K.d) - K.mx) < 1e-9);
  assert.ok(Math.abs(c.my / (0.5 * 1025 * K.L ** 2 * K.d) - K.my) < 1e-9);
});

test('MMG: depth follows her current draught at rest and the correction clears in deep water', () => {
  const spec = specOf('tanker'), keel = loadingCondition(spec, 'ballast');
  const m = createMmg(spec, keel), deep = m.coefficients;
  const st = createOwnShip(spec, { e: 0, n: 0, heading: 0 });
  let depth = 1.5 * keel.mean;
  st.env = { depthAt: () => -depth };
  m.step(st, DT);
  const c = m.state.coefficients;
  // Furukawa et al. (2016), eq. 17, relative to h/T 4. Nguyen et al. (2020), table 3.
  assert.ok(Math.abs(c.R0 / deep.R0 - (1 + 0.388 / 1.5 ** 2) / (1 + 0.388 / 4 ** 2)) < 1e-12);
  assert.ok(Math.abs(c.Nvvr / deep.Nvvr - 0.634 / 0.160) < 1e-12);
  assert.ok(c.mx > deep.mx && c.my > deep.my && c.Jz > deep.Jz);
  depth = 1.2 * keel.mean;
  m.step(st, DT);
  assert.equal(m.state.coefficients, c);
  assert.ok(Math.abs(c.Nvvr / deep.Nvvr - 0.931 / 0.160) < 1e-12);
  for (depth of [5 * keel.mean, NaN]) {
    m.step(st, DT);
    assert.equal(m.state.coefficients, deep);
  }
});

test('MMG: the KVLCC2 at 20% UKC, first check and period of the FHR 10/−2.5 zig-zag', () => {
  // Eloot et al. (2015), Tables 1 and 4. Release at 7 kn (Kim et al. 2017 §5.2), constant rpm.
  // Their positive rudder turns her to port. Compare at model scale, within two reported standard deviations.
  const K = KVLCC2, scale = 75;
  const spec = { L: K.L, B: K.B, T: K.d, type: 'tanker', maxSpeedKn: 7 };
  const m = createMmg(spec, { mean: K.d, cb: K.cb, vol: 311600 });
  const st = createOwnShip(spec, { e: 0, n: 0, heading: 0, telegraph: 4 });
  st.env = { depthAt: () => -1.2 * K.d };
  st.helm = -10;
  let first = 0, peak = 0, distance = 0, checks = 0;
  const near = (v, mean, sd) => assert.ok(Math.abs(v - mean) <= 2 * sd, `${v} against ${mean} ± ${2 * sd}`);
  for (let t = DT; t <= 1200; t += DT) {
    const e = st.e, n = st.n;
    m.step(st, DT);
    const heading = norm180(st.heading);
    if (!checks) distance += Math.hypot(st.e - e, st.n - n);
    if (checks === 1) peak = Math.min(peak, heading);
    if (heading * Math.sign(st.helm) < 2.5) continue;
    st.helm = -st.helm;
    if (++checks === 1) first = t;
    if (checks === 3) {
      near(first / Math.sqrt(scale), 11.286, 1.071);
      near(distance / scale, 4.675, 0.437);
      near(peak, -3.803, 0.582);
      near((t - first) / Math.sqrt(scale), 58.554, 2.550);
      return;
    }
  }
  assert.fail('did not complete a zig-zag');
});

test('MMG: ships of MMG_MIN_L and over, small craft keep the steering model', () => {
  for (const [id, def] of Object.entries(OWN_SHIPS)) assert.equal(mmgApplies(specOf(id)), def.L >= MMG_MIN_L, id);
});

test('MMG: at full ahead she makes her full speed, and the forces balance there', () => {
  for (const id of ['container', 'tanker', 'ferry']) {
    const { st, m, spec } = approach(id);
    assert.ok(Math.abs(st.speed / KN - spec.maxSpeedKn) < 0.3, `${id}: ${(st.speed / KN).toFixed(2)} kn against ${spec.maxSpeedKn}`);
    const f = mmgForces(m.coefficients, st.speed, 0, 0, 0, m.coefficients.nMax);
    assert.ok(Math.abs(f.X) < 0.01 * f.XP, `${id}: X ${f.X.toFixed(0)} N against thrust ${f.XP.toFixed(0)} N`);
  }
});

test('MMG: in a hard-over turn she drifts, her stern outside her track, and loses speed', () => {
  for (const id of ['container', 'tanker']) {
    const { st, m } = approach(id);
    const v0 = st.speed;
    st.helm = 35;
    for (let t = 0; t < 600; t += DT) m.step(st, DT);
    // Turning to starboard her bow is inside the turn: the water meets her on the port bow (sway to port).
    assert.ok(m.state.v < 0, `${id}: sway ${m.state.v.toFixed(2)} m/s`);
    assert.ok(m.state.drift > 8 && m.state.drift < 30, `${id}: drift ${m.state.drift.toFixed(1)}°`);
    assert.ok(st.speed < 0.65 * v0, `${id}: ${(st.speed / KN).toFixed(1)} kn of ${(v0 / KN).toFixed(1)}`);
    assert.ok(st.rot > 0.3, `${id}: ${st.rot.toFixed(2)}°/s`);
  }
});

test('MMG: a kick ahead steers her from rest; with the engine stopped and no way the rudder does nothing', () => {
  const spec = specOf('container'), keel = loadingCondition(spec, 'loaded');
  const kick = createMmg(spec, keel), still = createMmg(spec, keel);
  const a = createOwnShip(spec, { e: 0, n: 0, heading: 0, telegraph: 3 }), b = createOwnShip(spec, { e: 0, n: 0, heading: 0, telegraph: 0 });
  for (const st of [a, b]) Object.assign(st, { speed: 0, engine: 0, helm: 35, rudder: 35 });
  for (let t = 0; t < 30; t += DT) { kick.step(a, DT); still.step(b, DT); }
  assert.ok(a.heading > 4 && a.heading < 40, `kick: ${a.heading.toFixed(1)}° at ${(a.speed / KN).toFixed(1)} kn`);
  assert.ok(a.speed < 3 * KN, `kick: ${(a.speed / KN).toFixed(1)} kn`);
  assert.equal(b.heading, 0);
  assert.equal(b.speed, 0);
});

test('MMG: a full tanker answers slower and overshoots more on a zig-zag than a container ship', () => {
  const zig = (id) => {
    const { st, m } = approach(id);
    let side = 1, hd = 0, last = 0, peak = 0, checks = 0, first = null;
    st.helm = 10;
    for (let t = 0; t < 3600 && first === null; t += DT) {
      m.step(st, DT);
      hd += norm180(st.heading - last); last = st.heading;
      if (checks > 0) peak = Math.max(peak, hd);
      if (side > 0 && hd >= 10) { checks++; side = -1; st.helm = -10; peak = hd; }
      else if (side < 0 && peak > hd + 0.01 && checks === 1) first = peak - 10;
    }
    return first;
  };
  const box = zig('container'), tank = zig('tanker');
  assert.ok(tank > box, `tanker ${tank.toFixed(1)}° against container ${box.toFixed(1)}°`);
});

test('MMG: the poster\'s trials on the MMG model show her drift: a tighter circle and a quicker start than the steering model', () => {
  const spec = specOf('container'), keel = loadingCondition(spec, 'loaded');
  const steering = wheelhousePoster(spec), mmg = wheelhousePoster(spec, () => createMmg(spec, keel).step);
  assert.ok(mmg.turns[0].tactical < steering.turns[0].tactical, `${mmg.turns[0].tactical.toFixed(0)} m against ${steering.turns[0].tactical.toFixed(0)} m`);
  assert.ok(mmg.turns[0].speedKn < steering.turns[0].speedKn);
  assert.ok(mmg.crash[0].done && mmg.accel.done);
  // Ahead her speeds are the steering model's: the screw's revolutions go with the order.
  for (const [i, s] of mmg.speeds.entries()) if (s.order > 0) assert.ok(Math.abs(s.kn - steering.speeds[i].kn) < 0.3, `${s.label}: ${s.kn.toFixed(1)} kn`);
});

test('MMG: a session on it holds her course on the autopilot in a rough sea and alters by it; small craft keep the steering model', async () => {
  const area = await loadArea('ocean');
  for (const ship of ['container', 'tanker', 'tug']) {
    const s = createSession(area, { seed: 3, density: 'light', sea: 'rough', ship, hull: 'mmg', familiarise: true });
    assert.equal(s.hull.model, ship === 'tug' ? 'steering' : 'mmg', ship);
    s.steering.setMode('auto'); s.steering.setTo(90);
    let worst = 0;
    for (let i = 0; i < 2400; i++) { s.step(DT); if (i * DT > 300) worst = Math.max(worst, Math.abs(norm180(s.own.heading - 90))); }
    s.steering.setTo(150);
    for (let i = 0; i < 1600; i++) s.step(DT);
    if (ship === 'tug') continue;
    // The autopilot carries a standing error against the wind's turning moment (as on the steering model).
    assert.ok(worst < 2, `${ship}: off her course by ${worst.toFixed(2)}°`);
    assert.ok(Math.abs(norm180(s.own.heading - 150)) < 2, `${ship}: ${s.own.heading.toFixed(1)}° after the alteration`);
  }
  assert.equal(createSession(area, { seed: 3, hull: 'nonsense', familiarise: true }).hull.model, 'steering');
});

test('MMG: the wind turns her with the helm amidships, as on the steering model, and the autopilot holds her', async () => {
  const area = await loadArea('ocean');
  const run = (auto) => {
    const s = createSession(area, { seed: 3, density: 'light', sea: 'rough', ship: 'container', hull: 'mmg', familiarise: true });
    if (auto) { s.steering.setMode('auto'); s.steering.setTo(s.own.heading); }
    const h0 = s.own.heading;
    for (let i = 0; i < 2400; i++) s.step(DT);
    return Math.abs(norm180(s.own.heading - h0));
  };
  const free = run(false), held = run(true);
  assert.ok(free > 20, `the wind should turn her: ${free.toFixed(1)}°`);
  // The autopilot's standing error against the wind's moment, as on the steering model (~1.3° there).
  assert.ok(held < 2, `on the autopilot: ${held.toFixed(2)}°`);
});
