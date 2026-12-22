// The pilot boat's own way (js/pilot-path.js, js/pilot.js): where it meets her, round land and shallows,
// and round her stern to change side, never across her bow.
import test from 'node:test';
import assert from 'node:assert/strict';
import { interceptPoint, clearLine, planPath } from '../js/pilot-path.js';
import { readFileSync } from 'node:fs';
import { createPilot, PILOT_GUIDE } from '../js/pilot.js';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { shipsCollide } from '../js/colreg/sim-core.js';

const KN = 1852 / 3600;
const RAD = Math.PI / 180;

test('the lead point: a still point is itself; a moving one is met where the boat gets in the same time', () => {
  assert.deepEqual(interceptPoint({ e: 0, n: 0 }, { e: 300, n: 400 }, 0, 0, 10), { e: 300, n: 400, t: 50 });
  const from = { e: 0, n: 0 }, at = { e: 1000, n: 0 }, v = 8;
  const m = interceptPoint(from, at, 0, 3, v);
  assert.ok(m.n > 0 && m.t > 0);
  assert.ok(Math.abs(Math.hypot(m.e - from.e, m.n - from.n) - v * m.t) < 1e-6, JSON.stringify(m));
  assert.ok(Math.abs(m.n - 3 * m.t) < 1e-6);
  // Too slow to catch her: the point itself.
  const slow = interceptPoint(from, { e: 0, n: 100 }, 0, 10, 5);
  assert.deepEqual([slow.e, slow.n], [0, 100]);
});

const island = (e0, n0, r) => (e, n) => Math.hypot(e - e0, n - n0) > r;
const legsClear = (from, path, water) => path.every((p, i) => clearLine(i ? path[i - 1] : from, p, water, 5));

test('round an island and through the gap in a bar of shallows, on straight legs; none to a point walled in', () => {
  const from = { e: -1500, n: 0 }, to = { e: 1500, n: 0 };
  const isle = island(0, 0, 400);
  assert.deepEqual(planPath(from, { e: -1500, n: 900 }, isle), [{ e: -1500, n: 900 }], 'a clear leg is one waypoint');
  const round = planPath(from, to, isle);
  assert.ok(round && round.length >= 2 && round.length <= 5, JSON.stringify(round));
  assert.deepEqual(round.at(-1), to);
  assert.ok(legsClear(from, round, isle), 'every leg in the water');
  // A bar of shallows (under 4 m) across the way, with a gap 200 m wide to the north.
  const depth = (e, n) => (Math.abs(e) < 100 && !(n > 600 && n < 800) ? 2 : 20);
  const deep = (e, n) => depth(e, n) >= 4;
  const gap = planPath(from, to, deep);
  assert.ok(gap && legsClear(from, gap, deep), JSON.stringify(gap));
  assert.ok(gap.some((p) => p.n > 500 && p.n < 900), 'by the gap');
  // Walled in by land all round.
  const walled = (e, n) => { const d = Math.hypot(e - 1500, n); return d < 200 || d > 400; };
  assert.equal(planPath(from, to, (e, n) => walled(e, n) && isle(e, n)), null);
});

/** Her ship on a steady course with the drill on; `water` the boat's; `each(t, own, p)` after every step. */
function bench({ seed = 4, heading = 0, kn = 7, water = null, each = null, seconds = 900 } = {}) {
  const own = { e: 0, n: 0, heading, speed: kn * KN, rot: 0, telegraph: 2, spec: { L: 180, B: 28 } };
  const events = [];
  const p = createPilot({ seed, drill: true, own, water: water && ((e, n) => water(e, n, p)), record: { event: (t, kind, text) => events.push(text) } });
  const dt = 0.1;
  let t = 0;
  const run = (s) => {
    for (const end = t + s; t < end; t += dt) {
      own.e += Math.sin(own.heading * RAD) * own.speed * dt;
      own.n += Math.cos(own.heading * RAD) * own.speed * dt;
      // A lee on the ladder side.
      p.step(dt, t + dt, { windFrom: p.side > 0 ? 320 : 40, sea: 'moderate' });
      each?.(t, own, p);
    }
  };
  run(seconds);
  return { own, p, events, run };
}

test('an island between the boat and her: it goes round it and comes alongside; the pilot is on the bridge', () => {
  let isle = null, aground = 0, planned = false;
  const { p, events } = bench({
    water: (e, n) => !isle || Math.hypot(e - isle.e, n - isle.n) > 250,
    each: (t, own, p) => {
      if (p.state === 'coming' && !isle) {
        // Right on its straight way to where it stands by off her side.
        const h = own.heading * RAD, out = p.side * (own.spec.B / 2 + PILOT_GUIDE.standM + PILOT_GUIDE.boatB / 2);
        const stand = { e: own.e + Math.cos(h) * out, n: own.n - Math.sin(h) * out };
        isle = { e: (p.boat.e + stand.e) / 2, n: (p.boat.n + stand.n) / 2 };
      }
      if (isle && p.boat.shown && Math.hypot(p.boat.e - isle.e, p.boat.n - isle.n) < 240) aground++;
      if (p.path?.length > 1) planned = true;
    }
  });
  assert.ok(planned, 'a path round the island');
  assert.equal(aground, 0, 'never on the island');
  assert.equal(p.state, 'bridge', events.join(' | '));
});

test('the ladder moved to her other side: the boat goes round her stern, never across her bow, and the pilot boards', () => {
  let moved = false, across = [], side0 = null, lastLat = null;
  const { p, events } = bench({
    seconds: 1200,
    each: (t, own, p) => {
      if (!moved && p.boat.by) { side0 = p.side; moved = p.setSide(-p.side, t); assert.ok(moved); }
      if (!moved || !p.boat.shown || p.boat.leaving !== null) return;
      const h = own.heading * RAD, re = p.boat.e - own.e, rn = p.boat.n - own.n;
      const along = re * Math.sin(h) + rn * Math.cos(h), lat = re * Math.cos(h) - rn * Math.sin(h);
      if (lastLat !== null && Math.sign(lat) !== Math.sign(lastLat)) across.push(Math.round(along));
      lastLat = lat;
    }
  });
  assert.ok(moved);
  assert.equal(p.side, -side0);
  assert.ok(across.length >= 1, 'it crossed to her other side');
  assert.ok(across.every((a) => a < -90 - 50), `astern of her every time: ${across}`);
  assert.ok(events.some((e) => /^The pilot ladder moved to her (port|starboard) side\.$/.test(e)));
  assert.equal(p.state, 'bridge', events.join(' | '));
  assert.equal(p.setSide(side0), false, 'no change once he is aboard');
});

function istanbul() {
  const chart = JSON.parse(readFileSync(new URL('../data/areas/istanbul.json', import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}

test('in a session: the boat is a pilot vessel in the traffic, in the water, no encounter; alongside it is no collision', () => {
  const area = istanbul();
  const s = createSession(area, { seed: 21, density: 'light', pilot: 'drill' });
  const boat = () => s.traffic.ships.find((t) => t.pilotBoat);
  assert.equal(boat(), undefined, 'not out yet');
  for (let i = 0; i < 30 * 160 && s.pilot.state === 'idle'; i++) s.advance(1 / 30);
  assert.equal(s.pilot.state, 'coming');
  s.advance(1 / 30);
  const t = boat();
  assert.ok(t, 'out: in the traffic');
  assert.deepEqual([t.spec.type, t.mode, t.status], ['pilot', 'helmed', 'pilot']);
  assert.ok(t.spec.L >= 14 && t.spec.L <= 20);
  let dry = 0;
  for (let i = 0; i < 30 * 120 && !s.result; i++) {
    s.advance(1 / 30);
    const b = s.pilot.boat;
    if (b.shown && (area.scenario.isLand(b.e, b.n) || !(area.depthAt(b.e, b.n) > 2))) dry++;
    assert.deepEqual([boat()?.e, boat()?.n], [b.e, b.n]);
  }
  assert.equal(dry, 0, 'never in water under 2 m');
  assert.ok(![...s.encounters.contacts?.values?.() ?? []].some((c) => c.id === t.id || c.name === t.spec.name), 'no encounter with it');
  // Lying by her side, touching (the collision test comes before the boat's step): no collision, no
  // closest approach; the same touch from a boat not working by her is a collision.
  const touch = () => {
    const h = s.own.heading * Math.PI / 180, out = s.own.spec.B * 0.3;
    Object.assign(boat(), { e: s.own.e + Math.cos(h) * out, n: s.own.n - Math.sin(h) * out, heading: s.own.heading });
    assert.ok(shipsCollide(s.own, boat()), 'touching her');
  };
  const closest = s.stats.closest;
  s.pilot.boat.by = true;
  touch();
  s.advance(0.26);
  assert.equal(s.result, null);
  assert.ok(s.stats.closest > 100 && s.stats.closest <= closest, `no closest approach from it: ${s.stats.closest}`);
  s.pilot.boat.by = false;
  s.pilot.state = 'coming';
  touch();
  s.advance(0.26);
  assert.equal(s.result?.kind, 'collision');
});

for (const ship of ['container', 'ferry', 'bulk']) {
  test(`in a session: the pilot boards the ${ship} and the boat casts off: no collision, he gets to the bridge`, () => {
    const s = createSession(istanbul(), { seed: 4, density: 'light', pilot: 'drill', ship });
    s.setTelegraph(1);
    s.own.speed = 6.5 * KN;
    s.pilot.call();
    s.pilot.rigLadder(s.pilot.ask);
    for (let i = 0; i < 10 * 420 && !s.result && s.pilot.state !== 'bridge'; i++) s.advance(0.1);
    assert.equal(s.result, null, s.result?.text);
    assert.equal(s.pilot.state, 'bridge');
  });
}

test('in a session: the boat recalled from her side casts off without a collision', () => {
  const s = createSession(istanbul(), { seed: 4, density: 'light', pilot: 'drill', ship: 'container' });
  s.setTelegraph(1);
  s.own.speed = 6.5 * KN;
  s.pilot.call();
  s.pilot.rigLadder(s.pilot.ask);
  for (let i = 0; i < 10 * 300 && !s.result && s.pilot.state !== 'alongside'; i++) s.advance(0.1);
  assert.equal(s.pilot.state, 'alongside');
  assert.ok(s.pilot.order('recall'));
  s.advance(30);
  assert.equal(s.result, null, s.result?.text);
});
