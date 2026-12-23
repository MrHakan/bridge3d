import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from '../vendor/three/three.module.min.js';
import { createMob, MOB_GUIDE } from '../js/mob.js';
import { createMobVisual } from '../js/mob3d.js';

// The visual paints its glow and foam on canvases: here nobody looks at them.
const ctx = new Proxy({}, { get: (o, k) => o[k] ?? ((...a) => (k === 'createImageData' || k === 'getImageData' ? { data: new Uint8ClampedArray(4 * a.at(-1) * a.at(-2)) } : { addColorStop() {} })), set: (o, k, v) => { o[k] = v; return true; } });
globalThis.document ??= { createElement: () => ({ width: 1, height: 1, getContext: () => ctx }) };

const STEP = 0.25, KN = 1852 / 3600, turned = (a, b) => ((b - a) % 360 + 540) % 360 - 180;
const spec = { L: 200, B: 30, D: 18, T: 10 };

/** A drill from the order to the davit, the ship stopped (or making `kn`) on `heading`, the person `from` her: [ahead, to starboard] m. */
function drill({ heading = 40, kn = 0, from = [-60, 240] } = {}) {
  const h = heading * Math.PI / 180, own = { e: 0, n: 0, heading, speed: kn * KN, spec, telegraph: 0, engine: 0, rudder: 0, helm: 0 };
  const m = createMob({ seed: 3, drill: false, own });
  m.start({ side: Math.sign(from[1]), time: 0 });
  m.person.e = Math.sin(h) * from[0] + Math.cos(h) * from[1]; m.person.n = Math.cos(h) * from[0] - Math.sin(h) * from[1];
  m.lifebuoy.e = m.person.e; m.lifebuoy.n = m.person.n;
  const b = m.boat;
  b.side = Math.sign(from[1]); b.state = 'lowering'; b.launchAt = 20;
  let time = 0;
  return { m, own, b, get time() { return time; }, step() { time += STEP; own.e += Math.sin(h) * own.speed * STEP; own.n += Math.cos(h) * own.speed * STEP; own.pose0 = null; m.step(STEP, time, { windKn: 0, windFrom: 0 }); } };
}

test('the rescue boat gathers way and turns as a boat does, and lies along her side when it hooks on', () => {
  for (const o of [{}, { from: [90, -200] }, { heading: 200, from: [0, 300] }, { kn: 3, from: [-250, 60] }, { from: [-150, 25] }]) {
    const d = drill(o), { b, own } = d, seen = new Set();
    let was = null, alongside = null;
    while (b.state !== 'aboard' && d.time < 2400) {
      d.step();
      seen.add(b.state);
      if (was && was.state === b.state) {
        // Never faster than its 6 kn (and what the ship makes), nor round more than 18° a second.
        const v = Math.hypot(b.e - was.e, b.n - was.n) / STEP, most = Math.max(MOB_GUIDE.boatKn, (o.kn ?? 0) + 2) * KN + 0.05;
        assert.ok(v < most, `${b.state}: ${v.toFixed(2)} m/s ${JSON.stringify(o)}`);
        assert.ok(Math.abs(turned(was.heading, b.heading)) / STEP < 18.01, `${b.state}: turns ${turned(was.heading, b.heading) / STEP}°/s`);
        if (b.state !== 'hoisting') assert.ok(Math.abs(b.speed - was.speed) <= 1.2 * STEP + 1e-9, `${b.state}: ${was.speed} to ${b.speed}`);
      } else if (was) assert.ok(Math.hypot(b.e - was.e, b.n - was.n) < 1.5, `${was.state} to ${b.state}: ${Math.hypot(b.e - was.e, b.n - was.n)} m at once`);
      if (b.state === 'hoisting' && was.state !== 'hoisting') alongside = Math.abs(turned(own.heading, b.heading));
      was = { ...b };
    }
    assert.equal(b.state, 'aboard', JSON.stringify([o, b.state]));
    for (const s of ['out', 'pickup', 'returning', 'hoisting']) assert.ok(seen.has(s), s);
    if (!o.kn) assert.ok(alongside < 35, `it comes alongside ${alongside.toFixed(0)}° off her heading ${JSON.stringify(o)}`);
  }
});

test('the boat as drawn: no jump from the falls to the sea, on its way or back to the falls', () => {
  const d = drill(), { m, own, b } = d, root = new THREE.Group(), v = createMobVisual(THREE, root), boat = v.group.getObjectByName('mob-boat'), N = 8;
  const ownVisual = { at: own, holder: new THREE.Group() }, opts = { chop: 0.35, deckY: 11, dayMix: 1, dt: STEP / N, own, ownVisual, windKn: 0, elapsed: 0 };
  let was = null, most = 0, turn = 0;
  while (b.state !== 'aboard' && d.time < 2400) {
    d.step();
    for (let a = 0; a < N; a++) {
      opts.alpha = a / N;
      const t = d.time - STEP * (1 - a / N);
      opts.elapsed = t;
      v.update(m, t, opts);
      if (!boat.visible) continue;
      const now = { p: boat.position.clone(), yaw: boat.rotation.y, state: b.state };
      if (was) {
        const s = now.p.distanceTo(was.p) / opts.dt, w = Math.abs(Math.atan2(Math.sin(now.yaw - was.yaw), Math.cos(now.yaw - was.yaw))) / opts.dt * 180 / Math.PI;
        assert.ok(s < 4.2, `${was.state} to ${now.state}: ${s.toFixed(1)} m/s at ${t.toFixed(2)}`);
        most = Math.max(most, s); turn = Math.max(turn, w);
      }
      was = now;
    }
  }
  assert.equal(b.state, 'aboard');
  assert.ok(most > 2.5 && turn < 19, `${most.toFixed(1)} m/s, ${turn.toFixed(0)}°/s`);
  v.dispose();
});
