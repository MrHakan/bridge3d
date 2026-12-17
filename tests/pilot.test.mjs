// The pilot boarding drill (js/pilot.js): the boat's call, a lee and the speed asked for, the climb, and the
// pilot thrown off a ladder to weather.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createPilot, pilotRows, seaOnSide, seaWords, freeboardM, ladderArrangement, PILOT_GUIDE } from '../js/pilot.js';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { assess } from '../js/exercise.js';

const KN = 1852 / 3600;
const RAD = Math.PI / 180;

/** Her ship on a steady course; `drive(t)` may change her speed, rate of turn or telegraph. */
function bench({ seed = 4, heading = 0, kn = 7, seaFrom, sea = 'moderate', drive = null, seconds = 600, crew = true, spec = { L: 180, B: 28 } } = {}) {
  const own = { e: 0, n: 0, heading, speed: kn * KN, rot: 0, telegraph: 2, spec };
  const events = [];
  const said = [];
  const p = createPilot({ seed, drill: true, own, crew, record: { event: (t, kind, text) => events.push({ t, kind, text }) }, say: (t) => said.push(t) });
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
  assert.deepEqual(assess(s).filter((r) => r.id.startsWith('pilot')).map((r) => [r.id, r.pass]), [['pilot-ready', null], ['pilot-ladder', null], ['pilot-lee', null], ['pilot-aboard', null]]);
  // The bridge rigs it: no ladder until then.
  assert.equal(s.pilot.crew, false);
  assert.equal(s.pilot.rig, null);
  assert.equal(s.pilot.ask.arrangement, ladderArrangement(s.own.spec, s.pilot.ask.heightM));
  assert.ok(s.pilot.rigLadder({ side: s.pilot.ask.side, heightM: s.pilot.ask.heightM, arrangement: s.pilot.ask.arrangement }).ok);
  assert.equal(s.pilot.rigFault(), null);
});

test('the ladder from the bridge: the boat asks, the freeboard sets the arrangement, and it uses only a ladder rigged as asked', () => {
  // Freeboard: depth less draught; a climb over 9 m asks for a combination arrangement.
  assert.equal(freeboardM({ L: 200, D: 18, T: 11 }), 7);
  assert.equal(ladderArrangement({ L: 200, D: 18, T: 11 }, 2), 'pilot');
  assert.equal(ladderArrangement({ L: 280, D: 28, T: 11.8 }, 2), 'combination');
  // Not rigged: the boat stands by and says what it wants; the bridge rigs it too high, then right.
  const tall = { L: 280, B: 44, D: 28, T: 11.8 };
  const x = bench({ seaFrom: lee, crew: false, spec: tall, seconds: 0 });
  x.run(x.p.callAt + 1);
  assert.equal(x.p.state, 'coming');
  assert.equal(x.p.ask.arrangement, 'combination');
  assert.match(x.said[0], /^PILOT BOAT: COMBINATION ARRANGEMENT ON YOUR (PORT|STARBOARD) SIDE, (1\.5|2|2\.5|3) METRES ABOVE THE WATER/);
  x.run(240);
  assert.equal(x.p.state, 'coming', 'not alongside without a ladder');
  assert.ok(x.p.boat.by, 'standing by');
  assert.match(x.p.rigFaults[0].why, /^NO LADDER\. COMBINATION ARRANGEMENT ON YOUR/);
  // A pilot ladder alone for a climb over 9 m: refused.
  assert.ok(x.p.rigLadder({ side: x.p.side, heightM: x.p.ask.heightM, arrangement: 'pilot' }).ok);
  x.run(30);
  assert.match(x.p.rigFaults.at(-1).why, /FREEBOARD IS 16 METRES: A CLIMB OVER 9 METRES\. RIG A COMBINATION ARRANGEMENT/);
  // Too high.
  assert.ok(x.p.rigLadder({ side: x.p.side, heightM: x.p.ask.heightM + 2, arrangement: 'combination' }).ok);
  x.run(30);
  assert.match(x.p.rigFaults.at(-1).why, /TOO HIGH\. LOWER IT TO/);
  assert.equal(x.p.state, 'coming');
  // As asked: alongside, and the pilot climbs.
  assert.ok(x.p.rigLadder({ side: x.p.side, heightM: x.p.ask.heightM, arrangement: 'combination' }).ok);
  x.run(400);
  assert.equal(x.p.state, 'bridge', x.events.map((e) => e.text).join(' | '));
  const row = pilotRows(x.p, { over: true }).find((r) => r.id === 'pilot-ladder');
  assert.equal(row.pass, false, 'not at the first go');
  assert.match(row.value, /^The boat found: No ladder\./);
  // Rigged as asked before the boat is by: the row passes; on her other side, the boat comes round to it.
  const y = bench({ seaFrom: lee, crew: false, seconds: 0 });
  y.run(y.p.callAt + 1);
  const asked = y.p.side;
  assert.ok(y.p.rigLadder({ side: -asked, heightM: y.p.ask.heightM, arrangement: 'pilot' }).ok);
  assert.equal(y.p.side, -asked, 'the boat comes to the side rigged');
  y.run(600);
  assert.equal(y.p.state, 'bridge', y.events.map((e) => e.text).join(' | '));
  const ok = pilotRows(y.p, { over: true }).find((r) => r.id === 'pilot-ladder');
  assert.equal(ok.pass, true, ok.value);
  assert.match(ok.value, /^(Port|Starboard) side, (1\.5|2|2\.5|3) m above the water, pilot ladder \(a climb of \d+\.\d m\)$/);
  // Bad heights and arrangements are refused; crew-rigged drills have no ladder row.
  assert.match(y.p.rigLadder({ side: 1, heightM: 7, arrangement: 'pilot' }).why, /height/);
  assert.match(y.p.rigLadder({ side: 1, heightM: 2, arrangement: 'rope' }).why, /combination/);
  assert.ok(!pilotRows(bench({ seaFrom: lee }).p, { over: true }).some((r) => r.id === 'pilot-ladder'));
  // The instructor asks for her other side after it was rigged as asked: the boat says so, the bridge moves
  // it, and that is not held against her.
  const z = bench({ seaFrom: (p) => (p.side > 0 ? 270 : 90), crew: false, seconds: 0 });
  z.run(z.p.callAt + 1);
  assert.ok(z.p.rigLadder({ side: z.p.side, heightM: z.p.ask.heightM, arrangement: z.p.ask.arrangement }).ok);
  z.run(5);
  assert.ok(z.p.setSide(-z.p.side, z.p.callAt + 6));
  z.run(400);
  assert.equal(z.p.state, 'coming', 'not alongside to a ladder on her other side');
  assert.match(z.p.rigFaults.at(-1)?.why ?? '', /^THE LADDER IS ON YOUR/);
  assert.ok(z.p.rigLadder({ side: z.p.side, heightM: z.p.ask.heightM, arrangement: z.p.ask.arrangement }).ok);
  z.run(600);
  assert.equal(z.p.state, 'bridge', z.events.map((e) => e.text).join(' | '));
  assert.equal(pilotRows(z.p, { over: true }).find((r) => r.id === 'pilot-ladder').pass, true);
});

test('the instructor\'s orders to the boat: late (it holds off, then comes), recalled (it goes; sent again it comes back)', () => {
  const x = bench({ seaFrom: lee, seconds: 0 });
  x.run(x.p.callAt + 1);
  assert.equal(x.p.state, 'coming');
  const t0 = x.p.callAt + 1;
  assert.ok(x.p.order('late', t0));
  assert.match(x.said.at(-1), /^PILOT BOAT: THE PILOT IS DELAYED ABOUT 5 MINUTES/);
  x.run(PILOT_GUIDE.lateS - 20);
  assert.equal(x.p.state, 'coming', 'held off while late');
  assert.equal(x.p.alongsideAt, null);
  x.run(200);
  assert.ok(x.said.some((s) => /THE PILOT IS READY\. COMING ALONGSIDE/.test(s)));
  assert.ok(x.p.alongsideAt >= t0 + PILOT_GUIDE.lateS, 'alongside only after');
  // Recalled while it climbs: it goes, no rows; sent again once gone, it comes back and he boards.
  const y = bench({ seaFrom: lee, seconds: 0 });
  y.run(y.p.callAt + 1);
  assert.equal(y.p.order('recall'), true);
  assert.equal(y.p.state, 'recalled');
  assert.deepEqual(pilotRows(y.p, { over: true }), []);
  assert.equal(y.p.call(), false, 'not while it is still on its way off');
  y.run(PILOT_GUIDE.leaveS + 1);
  assert.ok(y.p.boat.gone);
  assert.equal(y.p.order('recall'), false);
  assert.equal(y.p.call(y.p.callAt + PILOT_GUIDE.leaveS + 2), true);
  y.run(600);
  assert.equal(y.p.state, 'bridge', y.events.map((e) => e.text).join(' | '));
  // Late before the call: it calls that much later.
  const z = createPilot({ seed: 4, drill: true, own: { e: 0, n: 0, heading: 0, speed: 0, spec: { L: 180, B: 28 } } });
  const at = z.callAt;
  assert.ok(z.order('late', 1));
  assert.equal(z.callAt, at + PILOT_GUIDE.lateS);
  assert.equal(createPilot({ seed: 4, own: { e: 0, n: 0, heading: 0, speed: 0, spec: { L: 180, B: 28 } } }).order('late', 1), false);
});
