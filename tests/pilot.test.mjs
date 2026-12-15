// The pilot boarding drill (js/pilot.js): the boat's call, a lee and the speed asked for, the climb, and the
// pilot thrown off a ladder to weather.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPilot, pilotRows, seaOnSide, seaWords, PILOT_GUIDE } from '../js/pilot.js';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { assess } from '../js/exercise.js';

const KN = 1852 / 3600;
const RAD = Math.PI / 180;

/** Her ship on a steady course; `drive(t)` may change her speed, rate of turn or telegraph. */
function bench({ seed = 4, heading = 0, kn = 7, seaFrom, sea = 'moderate', drive = null, seconds = 600 } = {}) {
  const own = { e: 0, n: 0, heading, speed: kn * KN, rot: 0, telegraph: 2, spec: { L: 180, B: 28 } };
  const events = [];
  const said = [];
  const p = createPilot({ seed, drill: true, own, record: { event: (t, kind, text) => events.push({ t, kind, text }) }, say: (t) => said.push(t) });
  const dt = 0.1;
  let t = 0;
  const run = (s) => {
    for (const end = t + s; t < end; t += dt) {
      drive?.(t, own, p);
      own.heading = (own.heading + own.rot * dt + 360) % 360;
      own.e += Math.sin(own.heading * RAD) * own.speed * dt;
      own.n += Math.cos(own.heading * RAD) * own.speed * dt;
      p.step(dt, t + dt, { windFrom: seaFrom(p), sea });
    }
  };
  run(seconds);
  return { own, p, events, said, run };
}
const lee = (p) => (p.side > 0 ? 320 : 40);       // the sea 40° on the bow away from the ladder
const weather = (p) => (p.side > 0 ? 40 : 320);   // the sea 40° on the ladder side's bow

test('the sea on a side: to weather, a lee, ahead; in words', () => {
  assert.ok(Math.abs(seaOnSide(0, 90, 1) - 1) < 1e-9, 'abeam to starboard: starboard side to weather');
  assert.ok(Math.abs(seaOnSide(0, 90, -1) + 1) < 1e-9, 'a full lee to port');
  assert.ok(Math.abs(seaOnSide(0, 0, 1)) < 1e-9);
  assert.ok(seaOnSide(350, 20, 1) > 0.4, 'across north');
  assert.equal(seaWords(0, 320), '40° on the port bow');
  assert.equal(seaWords(10, 190), 'right astern');
  assert.equal(seaWords(0, 95), 'on the starboard beam');
  assert.equal(seaWords(0, 210), '30° on the port quarter');
});

test('a lee on the ladder side at the speed asked: the boat comes alongside, the pilot climbs and is on the bridge', () => {
  const { p, events, said } = bench({ seaFrom: lee });
  assert.ok(p.callAt >= PILOT_GUIDE.callS[0] && p.callAt <= PILOT_GUIDE.callS[1]);
  assert.equal(p.state, 'bridge', events.map((e) => e.text).join(' | '));
  assert.match(said[0], /^PILOT BOAT: PILOT LADDER ON YOUR (PORT|STARBOARD) SIDE/);
  assert.ok(events.some((e) => /^Pilot boat alongside, (port|starboard) side, at 7\.0 kn/.test(e.text)));
  assert.ok(events.some((e) => e.text === 'Pilot on the bridge.'));
  assert.ok(p.boat.gone, 'the boat has gone');
  const rows = pilotRows(p, { over: true });
  assert.deepEqual(rows.map((r) => [r.id, r.pass]), [['pilot-ready', true], ['pilot-lee', true], ['pilot-aboard', true]]);
  assert.match(rows[1].value, /^A lee on the (port|starboard) side \(sea 40° on the (port|starboard) bow\)$/);
});

test('the ladder to weather in a moderate sea: the pilot falls; stopping the engine in time is judged', () => {
  const { p, events, said } = bench({
    seaFrom: weather,
    drive: (t, own, p) => { if (p.state === 'fell' && t - p.fellAt > 8) own.telegraph = 0; }
  });
  assert.equal(p.state, 'picked');
  assert.ok(p.fellAt - p.alongsideAt >= PILOT_GUIDE.fallS.moderate - 0.2 && p.fellAt - p.alongsideAt <= PILOT_GUIDE.fallS.moderate + 0.5, `${p.fellAt - p.alongsideAt}`);
  assert.ok(events.some((e) => /^The pilot fell from the ladder, (port|starboard) side: the sea was on the ladder side \(sea|40°/.test(e.text)));
  assert.ok(said.some((s) => /THE PILOT IS IN THE WATER/.test(s)));
  const rows = pilotRows(p, { over: true });
  assert.deepEqual(rows.map((r) => [r.id, r.pass]), [['pilot-ready', true], ['pilot-lee', false], ['pilot-aboard', false], ['pilot-stop', true]]);
  assert.match(rows[1].value, /^The ladder side to weather for 14 s \(sea 40° on the (port|starboard) bow\)$/);
  // Not stopped: that row fails too.
  const late = bench({ seaFrom: weather });
  assert.deepEqual(pilotRows(late.p, { over: true }).map((r) => r.pass), [true, false, false, false]);
});

test('calm water does not throw him off, but a ladder to weather is still marked', () => {
  const { p } = bench({ seaFrom: weather, sea: 'calm' });
  assert.equal(p.state, 'bridge');
  assert.deepEqual(pilotRows(p, { over: true }).map((r) => r.pass), [true, false, true]);
});

test('too fast: the boat stands by and calls again; she slows, it comes alongside; she speeds up on the climb: he steps back', () => {
  let slowAt = 500;
  const x = bench({
    kn: 12, seaFrom: lee, seconds: 420,
    drive: (t, own) => { if (t >= slowAt) own.speed = 7 * KN; }
  });
  assert.equal(x.p.state, 'coming');
  assert.ok(x.p.boat.by && x.p.boat.off === PILOT_GUIDE.standM);
  assert.ok(x.said.filter((s) => /REDUCE TO 7 KNOTS/.test(s)).length >= 1);
  assert.deepEqual(pilotRows(x.p).map((r) => r.pass), [null, null, null], 'not over yet');
  assert.equal(pilotRows(x.p, { over: true })[0].pass, false);
  // She slows; then on the ladder she speeds up.
  x.run(140);
  assert.equal(x.p.state, 'alongside');
  x.own.speed = 11 * KN;
  slowAt = Infinity;
  x.run(2);
  assert.equal(x.p.state, 'coming');
  assert.equal(x.p.aborts, 1);
  assert.ok(x.events.some((e) => e.text === 'The pilot stepped back onto the boat: she was too fast.'));
  x.own.speed = 7 * KN;
  x.run(200);
  assert.equal(x.p.state, 'bridge');
  const rows = pilotRows(x.p, { over: true });
  assert.equal(rows[0].pass, false);
  assert.match(rows[0].value, /the pilot stepped back once/);
});

test('swinging hard on the climb: he steps back; the drill off: nothing happens and no rows', () => {
  const x = bench({ seaFrom: lee, seconds: 450, drive: (t, own, p) => { own.rot = p.state === 'alongside' && p.climb > 0.3 ? 0.4 : 0; } });
  assert.ok(x.p.aborts >= 1);
  assert.ok(x.events.some((e) => e.text === 'The pilot stepped back onto the boat: she was swinging.'));
  const own = { e: 0, n: 0, heading: 0, speed: 7 * KN, rot: 0, spec: { L: 100, B: 16 } };
  const off = createPilot({ seed: 1, drill: false, own });
  for (let t = 0; t < 600; t += 1) off.step(1, t, { windFrom: 0 });
  assert.equal(off.state, 'idle');
  assert.deepEqual(pilotRows(off, { over: true }), []);
  // An inject calls the boat whatever the setup.
  assert.equal(off.call(10), true);
  assert.equal(off.state, 'coming');
  assert.equal(off.call(11), false);
});

test('in a session: pilot=drill sets it, familiarisation does not; the boat calls and the debrief has its rows', () => {
  const chart = JSON.parse(readFileSync(new URL('../data/areas/istanbul.json', import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  const area = makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
  const s = createSession(area, { seed: 21, density: 'light', pilot: 'drill' });
  assert.equal(s.pilot.drill, true);
  assert.equal(createSession(area, { seed: 21, density: 'light', pilot: 'drill', familiarise: true }).pilot.drill, false);
  assert.equal(createSession(area, { seed: 21, density: 'light' }).pilot.drill, false);
  assert.deepEqual(assess(s).filter((r) => r.id.startsWith('pilot')), []);
  for (let i = 0; i < 30 * 160 && s.pilot.state === 'idle'; i++) s.advance(1 / 30);
  assert.equal(s.pilot.state, 'coming');
  assert.deepEqual(assess(s).filter((r) => r.id.startsWith('pilot')).map((r) => [r.id, r.pass]), [['pilot-ready', null], ['pilot-lee', null], ['pilot-aboard', null]]);
});
