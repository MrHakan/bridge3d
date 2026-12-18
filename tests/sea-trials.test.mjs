// Sea trials for every own ship, against the IMO Standards for Ship Manoeuvrability (MSC.137(76)):
// a 35° turning circle, 10°/10° and 20°/20° zig-zags and a full-astern stop from full ahead, each from
// a steady approach at full ahead in deep, calm water. The standards apply to ships of 100 m and over;
// smaller craft get a looser sanity check (they turn and they stop).
import test from 'node:test';
import assert from 'node:assert/strict';
import { OWN_SHIPS } from '../js/fleet.js';
import { makeShipSpec, createOwnShip, stepOwnShip, mulberry32 } from '../js/colreg/sim-core.js';
import { loadingCondition, rollPeriod } from '../js/keel.js';
import { createMmg, mmgApplies, KVLCC2 } from '../js/mmg.js';

const DT = 0.25;
const norm180 = (d) => ((d % 360) + 540) % 360 - 180;

/** Her own ship at a steady full ahead on 000°, at the origin, on the steering model or the MMG one (`trial`). */
function approach(def, model = 'steering', ratio) {
  // Reference tanker: Eloot et al. (2015), table 1. Use the same 15.5 kn as the deep MMG fixture.
  const spec = def === KVLCC2 ? { type: 'tanker', L: def.L, B: def.B, T: def.d, maxSpeedKn: 15.5 }
    : makeShipSpec(def.type, mulberry32(7), { L: def.L });
  const st = createOwnShip(spec, { e: 0, n: 0, heading: 0, telegraph: 4 });
  st.helm = 0;
  const keel = def === KVLCC2 ? { mean: def.d, cb: def.cb, vol: 311600 } : loadingCondition(spec, 'loaded');
  if (ratio !== undefined) st.env = { depthAt: () => -ratio * keel.mean };
  st.trial = model === 'mmg' ? createMmg(spec, keel).step : stepOwnShip;
  for (let t = 0; t < 1500; t += DT) st.trial(st, DT);
  Object.assign(st, { e: 0, n: 0, heading: 0 });
  return st;
}

/** 35° to starboard: advance at 90° of turn and tactical diameter at 180°, in her lengths. */
function turningCircle(def, model, ratio) {
  const st = approach(def, model, ratio), L = st.spec.L;
  const speed = st.speed;
  st.helm = 35;
  let advance = null, tactical = null, turned = 0, last = 0, time10 = null;
  for (let t = 0; t < 3600 && tactical === null; t += DT) {
    st.trial(st, DT);
    turned += norm180(st.heading - last);
    last = st.heading;
    if (time10 === null && turned >= 10) time10 = t + DT;
    if (advance === null && turned >= 90) advance = st.n / L;
    if (turned >= 180) tactical = st.e / L;
  }
  return { advance, tactical, time10, speed };
}

/** Full astern from full ahead: the track reach (her lengths) until she stops. */
function crashStop(def, model) {
  const st = approach(def, model), L = st.spec.L;
  st.telegraph = -3;
  let reach = 0, e = st.e, n = st.n;
  for (let t = 0; t < 7200 && st.speed > 0; t += DT) {
    st.trial(st, DT);
    reach += Math.hypot(st.e - e, st.n - n);
    e = st.e; n = st.n;
  }
  return reach / L;
}

/** A zig-zag of `a`° rudder at `a`° of heading: the first two overshoots (°) and her L/V (s). */
function zigZag(def, a, model, ratio) {
  const st = approach(def, model, ratio), LV = st.spec.L / st.speed;
  const over = [];
  let side = 1, checks = 0, hd = 0, peak = 0, last = 0;
  st.helm = a;
  for (let t = 0; t < 3600 && over.length < 2; t += DT) {
    st.trial(st, DT);
    hd += norm180(st.heading - last);
    last = st.heading;
    if (checks > 0) peak = side < 0 ? Math.max(peak, hd) : Math.min(peak, hd);
    if ((side > 0 && hd >= a) || (side < 0 && hd <= -a)) {
      if (++checks > 1) over.push(Math.abs(peak) - a);
      side = -side;
      st.helm = side * a;
      peak = hd;
    }
  }
  return { LV, over };
}

// MSC.137(76) 5.3: the overshoot limits by L/V (s).
const firstOver10 = (LV) => (LV < 10 ? 10 : LV >= 30 ? 20 : 5 + LV / 2);
const secondOver10 = (LV) => (LV < 10 ? 25 : LV >= 30 ? 40 : 17.5 + 0.75 * LV);

const TRIALS = Object.entries(OWN_SHIPS).flatMap(([id, def]) => [[id, def, 'steering'],
  ...(mmgApplies(makeShipSpec(def.type, mulberry32(7), { L: def.L })) ? [[id, def, 'mmg']] : [])]);
for (const [id, def, model] of TRIALS) {
  const imo = def.L >= 100;
  test(`sea trials: ${id} (${def.L} m${model === 'mmg' ? ', MMG' : ''})${imo ? ', within the IMO manoeuvring standards' : ', turns and stops'}`, () => {
    const turn = turningCircle(def, model), stop = crashStop(def, model), z10 = zigZag(def, 10, model), z20 = zigZag(def, 20, model);
    const told = `advance ${turn.advance?.toFixed(2)} L, tactical ${turn.tactical?.toFixed(2)} L, stop ${stop.toFixed(1)} L, L/V ${z10.LV.toFixed(1)} s, 10/10 ${z10.over.map((v) => v.toFixed(1)).join('/')}°, 20/20 ${z20.over.map((v) => v.toFixed(1)).join('/')}°`;
    assert.ok(turn.tactical !== null && z10.over.length === 2 && z20.over.length === 2, told);
    // Every ship overshoots a little: the rudder takes her past the check before the counter-rudder bites.
    assert.ok(z10.over[0] > 0.5, `no overshoot: ${told}`);
    if (imo) {
      assert.ok(turn.advance <= 4.5, `advance: ${told}`);
      assert.ok(turn.tactical <= 5, `tactical diameter: ${told}`);
      assert.ok(stop <= 15, `track reach: ${told}`);
      assert.ok(z10.over[0] <= firstOver10(z10.LV), `10/10 first overshoot: ${told}`);
      assert.ok(z10.over[1] <= secondOver10(z10.LV), `10/10 second overshoot: ${told}`);
      assert.ok(z20.over[0] <= 25, `20/20 first overshoot: ${told}`);
    } else {
      assert.ok(turn.tactical <= 6 && turn.advance <= 7, `turning: ${told}`);
      assert.ok(stop <= 8, `stopping: ${told}`);
    }
  });
}

for (const [id, def] of [['KVLCC2', KVLCC2], ['tanker', OWN_SHIPS.tanker], ['container', OWN_SHIPS.container]]) {
  test(`MMG: ${id} turns wider, answers later and checks sooner as the water shoals`, () => {
    const run = (ratio) => ({ ...turningCircle(def, 'mmg', ratio), ...zigZag(def, 10, 'mmg', ratio) });
    let previous = run();
    assert.deepEqual(run(4), previous);
    for (const ratio of [3, 1.5, 1.2]) {
      const now = run(ratio);
      assert.ok(now.tactical > previous.tactical, `35° tactical diameter at h/T ${ratio}: ${now.tactical} L`);
      assert.ok(now.time10 > previous.time10, `time to 10° at h/T ${ratio}: ${now.time10} s`);
      assert.ok(now.speed < previous.speed, `approach at h/T ${ratio}: ${now.speed} m/s`);
      assert.equal(now.over.length, 2);
      assert.ok(now.over[0] > 0 && now.over[0] < previous.over[0], `10/10 at h/T ${ratio}: ${now.over[0]}°`);
      previous = now;
    }
    assert.deepEqual(run(1.1), previous);
  });
}

test('her natural roll period from her loading (IS Code 2.3.4): in a seagoing range, and a stiffer ship rolls quicker', () => {
  for (const [id, def] of Object.entries(OWN_SHIPS)) {
    const spec = makeShipSpec(def.type, mulberry32(7), { L: def.L });
    for (const loading of ['loaded', 'ballast']) {
      const c = loadingCondition(spec, loading);
      const T = rollPeriod(c);
      assert.ok(T > 2.5 && T < 35, `${id} ${loading}: ${T.toFixed(1)} s (GM ${c.gmFluid.toFixed(2)} m)`);
    }
  }
  const c = { B: 32, mean: 12, L: 225, gmFluid: 1 };
  assert.ok(rollPeriod({ ...c, gmFluid: 4 }) < rollPeriod(c));
  // C = 0.373 + 0.023·32/12 − 0.043·2.25 = 0.3376…; T = 2·C·32/√1.
  assert.ok(Math.abs(rollPeriod(c) - 2 * (0.373 + 0.023 * 32 / 12 - 0.043 * 2.25) * 32) < 1e-9);
});
