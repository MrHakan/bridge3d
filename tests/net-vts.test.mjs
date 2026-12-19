// The instructor as the VTS (js/net/vts-seat.js): a shore seat with no ship of his own. The host's
// world has no ship for him, the cards and the crews leave him out, his session watches from the shore
// (js/sim.js `shore`), and his calls go out with a message marker his service allows (IMO A.1158(32),
// SMCP A.918(22), IALA G1132/G1089).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { decodeSeats, encodeSeats } from '../js/net/codec.js';
import { createNetHost, createNetStation } from '../js/net/session.js';
import { VTS_LEVELS, VTS_MARKERS, VTS_PHRASES, VTS_AERIAL_M, VTS_ANSWER_S, vtsCall, vtsSite, vtsInstructionRows } from '../js/net/vts-seat.js';
import { vtsName } from '../js/vts.js';
import { assess } from '../js/exercise.js';
import { createHub } from './helpers/fake-net.mjs';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const istanbul = load('istanbul');
const OPTS = { density: 'light', visibility: 'clear', sea: 'moderate', precip: 'none', ais: 'required', daylight: 'day', mode: 'training', drill: 1 };

/** An exercise with the instructor as the VTS: the host and one trainee's station over the in-memory netplay. */
function exercise(seed = 33) {
  const hub = createHub({ kind: 'peer' });
  const x = { hub, ms: 0, heard: [] };
  const host = x.host = createNetHost(hub.host(), { area: istanbul, areaId: 'istanbul', seed, opts: OPTS, me: { ship: 'container', loading: 'loaded', name: vtsName('istanbul'), vts: true }, now: () => x.ms });
  host.on('vhf', (m) => x.heard.push(m));
  const st = x.st = createNetStation(hub.guest('g0'), { ship: 'ferry', loading: 'loaded', name: 'Sea Cat' }, { now: () => x.ms });
  st.on('start', (v) => { x.start = v; });
  st.on('vhf', (m) => x.heard.push({ ...m, who: 'station' }));
  st.tick(0.1, x.ms);
  hub.flush();
  x.begin = () => {
    x.hs = createSession(istanbul, { seed, ...OPTS, net: host.prepare() });
    host.begin(x.hs);
    hub.flush();
    x.gs = createSession(istanbul, { seed: x.start.setup.seed, ...x.start.setup.opts, net: x.start.net });
    st.attach(x.gs, { summary: () => ({ time: x.gs.time, distance: 0, closest: null, minUkc: null, rows: [] }) });
  };
  x.run = (seconds, dt = 1 / 10) => {
    for (let t = 0; t < seconds; t += dt) {
      x.ms += dt * 1000;
      x.hs.advance(dt);
      host.tick(dt);
      st.tick(dt, x.ms);
      hub.flush();
    }
  };
  return x;
}

test('vts seat: a call goes out with its marker first; one beyond the service is refused', () => {
  assert.deepEqual(vtsCall('INFORMATION', 'Vessel Gulf is crossing the fairway.', 'ins'), { ok: true, text: 'INFORMATION. Vessel Gulf is crossing the fairway.' });
  assert.equal(vtsCall('ADVICE', 'Advise you to reduce speed.', 'ins').ok, false, 'information only: no advice');
  assert.match(vtsCall('ADVICE', 'Advise you to reduce speed.', 'ins').why, /beyond this VTS's service/);
  assert.equal(vtsCall('ADVICE', 'Advise you to reduce speed.', 'nas').ok, true);
  assert.equal(vtsCall('INSTRUCTION', 'Do not enter the fairway.', 'nas').ok, false, 'assistance: no instructions');
  assert.equal(vtsCall('INSTRUCTION', 'Do not enter the fairway.', 'tos').text, 'INSTRUCTION. Do not enter the fairway.');
  // A marker typed as well is not said twice.
  assert.equal(vtsCall('WARNING', 'warning: you are running into danger.', 'ins').text, 'WARNING. you are running into danger.');
  assert.equal(vtsCall('', 'Good morning.', 'ins').text, 'Good morning.');
  assert.equal(vtsCall('WARNING', '  ', 'tos').ok, false);
  assert.equal(vtsCall('INTENTION', 'I intend to overtake.', 'tos').ok, false, 'INTENTION is a ship\'s');
  // Each level allows its markers and every lower level's.
  for (const m of VTS_LEVELS.ins.markers) assert.ok(VTS_LEVELS.nas.markers.includes(m));
  for (const m of VTS_LEVELS.nas.markers) assert.ok(VTS_LEVELS.tos.markers.includes(m));
  // IALA G1089: what to achieve, never a helm or engine order.
  for (const p of VTS_PHRASES) {
    assert.ok(VTS_MARKERS.includes(p.marker), p.text);
    assert.doesNotMatch(p.text, /\b(hard a?-?(port|starboard)|(port|starboard) \d+|wheel|rudder|engine|(slow|half|full|dead slow) (ahead|astern))\b/i, p.text);
  }
  const site = vtsSite(istanbul);
  const b = istanbul.chart.bounds;
  assert.ok(site.e > b.e0 && site.e < b.e1 && site.n > b.n0 && site.n < b.n1);
  assert.equal(vtsName('istanbul'), 'ISTANBUL VTS');
  assert.equal(vtsName('imazu'), null);
  assert.equal(vtsName('dover'), 'DOVER COASTGUARD', 'a reporting system answers as its station');
});

test('vts seat: the instructor as the VTS has no ship in the world, no card, no crew, and no ship to move', () => {
  const x = exercise();
  const seats = x.host.seats.public();
  assert.equal(seats[0].role, 'vts');
  assert.equal(decodeSeats(JSON.parse(JSON.stringify(encodeSeats(seats))))[0].role, 'vts', 'the stations hear it');
  // A crew finds no place on the VTS: no ship there to come aboard.
  const crew = createNetStation(x.hub.guest('g1'), { ship: 'ferry', loading: 'loaded', name: 'ISTANBUL VTS', crew: 'oow' }, { now: () => x.ms });
  let refused = null;
  crew.on('refused', (t) => { refused = t; });
  crew.tick(0.1, x.ms);
  x.hub.flush();
  assert.match(refused ?? '', /not in this exercise|has an officer of the watch|no ship/i);
  x.begin();
  x.run(4);
  assert.equal(x.hs.shore, true, 'his session watches from the shore');
  assert.equal(x.host.vts, true);
  const cards = x.host.cards();
  assert.equal(cards.length, 1, 'only the trainee\'s ship has a card');
  assert.equal(cards[0].name, 'SEA CAT');
  assert.ok(!cards.some((c) => c.mine));
  // Her station's traffic has no ship of his.
  assert.ok(!x.gs.traffic.ships.some((t) => /ISTANBUL VTS/i.test(t.name ?? '')), 'no VTS ship in her traffic');
  assert.equal(x.host.world.shipOf(x.host.seats.public()[0].seat), null);
  assert.deepEqual(x.host.move(seats[0].seat, { e: 0, n: 0 }), { ok: false, why: 'The VTS has no ship.' });
  assert.equal(x.host.mob(seats[0].seat), false);
  assert.equal(x.host.lamp({ text: 'A' }), false, 'no lamp ashore');
  // His session stands where the VTS is, and runs on with no result of its own.
  const site = vtsSite(istanbul);
  assert.ok(Math.hypot(x.hs.own.e - site.e, x.hs.own.n - site.n) < 1);
  x.run(30);
  assert.equal(x.hs.result, null, 'the shore has no run to end');
  assert.equal(x.hs.own.speed, 0);
  assert.ok(x.hs.time > 30, 'his clock runs');
  assert.ok(x.gs.time > 20, 'her clock runs on his');
  // The traffic runs on with no ship of his to keep clear of.
  assert.ok(x.hs.traffic.ships.length > 0);
});

test('vts seat: the VTS\'s call reaches her station with its marker, from the shore mast', () => {
  const x = exercise();
  x.begin();
  x.run(4);
  const r = vtsCall('INFORMATION', 'Vessel Gulf is crossing the fairway.', 'nas');
  assert.ok(x.host.say({ text: r.text }));
  x.run(1);
  const heard = x.heard.find((m) => m.who === 'station' && /INFORMATION\. Vessel Gulf/.test(m.text ?? ''));
  assert.ok(heard, `her station hears it: ${JSON.stringify(x.heard)}`);
  assert.equal(heard.from, 'ISTANBUL VTS');
  assert.ok(VTS_AERIAL_M >= 30, 'a shore mast');
});

test('the debrief: each VTS INSTRUCTION to her answered on the VHF, that she complies or why she cannot', () => {
  const vhf = (t, from, text) => ({ t, kind: 'note', text: `VHF, ${from}: ${text}` });
  const row = (events, o = {}) => vtsInstructionRows(events, 'Sea Cat', { over: true, ...o })[0] ?? null;
  // None to her (to another ship, or no marker): no row.
  assert.equal(row([vhf(10, 'ISTANBUL VTS', 'INSTRUCTION. Sea Dog, do not enter the fairway.'), vhf(20, 'ISTANBUL VTS', 'Sea Cat, traffic information.')]), null);
  assert.deepEqual(vtsInstructionRows([], null), []);
  // Complies, and unable with a safety reason: both pass.
  const ok = row([
    vhf(100, 'ISTANBUL VTS', 'INSTRUCTION. Sea Cat, remain west of No 1 buoy.'),
    vhf(130, 'SEA CAT', 'Istanbul VTS, Sea Cat. I will remain west of No 1 buoy.'),
    vhf(300, 'ISTANBUL VTS', 'INSTRUCTION. Sea Cat, do not enter the fairway.'),
    vhf(340, 'SEA CAT', 'Unable to comply: steering gear failure, I am not under command.')
  ]);
  assert.equal(ok.pass, true, ok.value);
  assert.equal(ok.value, '2 instructions: complies with 1; unable with a reason for 1');
  assert.equal(ok.id, 'vts-instructions');
  // "Unable" alone, or no answer in time: fails, with the instruction quoted.
  const bare = row([vhf(100, 'ISTANBUL VTS', 'INSTRUCTION. Sea Cat, do not overtake.'), vhf(120, 'SEA CAT', 'Unable.')]);
  assert.deepEqual([bare.pass, bare.value, bare.at], [false, '"Unable" with no reason to "Sea Cat, do not overtake."', 100]);
  const late = row([vhf(100, 'ISTANBUL VTS', 'INSTRUCTION. Sea Cat, do not overtake.'), vhf(100 + VTS_ANSWER_S + 5, 'SEA CAT', 'Roger.')]);
  assert.deepEqual([late.pass, late.value], [false, 'No answer to "Sea Cat, do not overtake."']);
  // While the run goes on and her time to answer is not up: open.
  const open = vtsInstructionRows([vhf(100, 'ISTANBUL VTS', 'INSTRUCTION. Sea Cat, do not overtake.')], 'SEA CAT', { over: false, time: 150 })[0];
  assert.equal(open.pass, null);
  assert.match(open.value, /waits for her answer/);
});

test('the debrief over the net: the VTS\'s INSTRUCTION and her answer in her record, and the row in her assessment', () => {
  const x = exercise();
  x.begin();
  x.run(4);
  assert.ok(x.host.say({ text: vtsCall('INSTRUCTION', 'Sea Cat, remain west of No 1 buoy.', 'tos').text }));
  x.run(3);
  assert.ok(x.st.say('Istanbul VTS, Sea Cat. I will remain west of No 1 buoy.'));
  x.run(3);
  const said = x.gs.record.events.filter((e) => /^VHF, /.test(e.text)).map((e) => e.text);
  assert.deepEqual(said, ['VHF, ISTANBUL VTS: INSTRUCTION. Sea Cat, remain west of No 1 buoy.', 'VHF, SEA CAT: Istanbul VTS, Sea Cat. I will remain west of No 1 buoy.']);
  const row = assess(x.gs).find((r) => r.id === 'vts-instructions');
  assert.ok(row, 'the row');
  assert.deepEqual([row.pass, row.value], [true, '1 instruction: complies with 1']);
});
