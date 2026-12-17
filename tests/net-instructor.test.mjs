// The instructor's station (M15d): the overview's view, the ships' cards and the debriefs table
// (js/net/overview.js), and what the host does for the instructor (js/net/session.js): weather,
// man overboard, VHF, End exercise and each station's debrief coming back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { KN } from '../js/colreg/sim-core.js';
import { encodeCmd, decodeCmd, PILOT_ORDERS, encodeDebrief, decodeDebrief, encodeWx, decodeWx, encodeSay, decodeSay, encodeVhf, decodeVhf, MAX_CRITERIA, VHF_MAX, MSG, ownFlags, decodeOwn, encodeOwn, NET_VERSION, decodeHello } from '../js/net/codec.js';
import { createNetHost, createNetStation, passageMade } from '../js/net/session.js';
import { fitView, holds, cardReadout, canMob, canFault, FAULT_MENU, debriefTable, EDGE, MIN_SPAN_M } from '../js/net/overview.js';
import { createHub } from './helpers/fake-net.mjs';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const istanbul = load('istanbul');
const wire = (m) => JSON.parse(JSON.stringify(m));
const OPTS = { density: 'light', visibility: 'clear', sea: 'moderate', precip: 'none', ais: 'required', daylight: 'day', mode: 'training', drill: 1 };
const NM = 1852;

/** An exercise over the in-memory netplay: the host, its stations, frame by frame (as net-life's). */
function exercise({ seed = 21 } = {}) {
  const hub = createHub({ kind: 'peer' });
  const x = { hub, ms: 0, stations: [], heard: [], debriefs: [] };
  const host = x.host = createNetHost(hub.host(), { area: istanbul, areaId: 'istanbul', seed, opts: OPTS, me: { ship: 'container', loading: 'loaded', name: 'Instructor' }, now: () => x.ms });
  host.on('vhf', (m) => x.heard.push(m));
  host.on('debrief', (m) => x.debriefs.push(m));
  x.join = (id) => {
    const link = hub.guest(id);
    const st = createNetStation(link, { ship: 'ferry', loading: 'loaded', name: id }, { now: () => x.ms });
    const s = { id, link, st, start: null, session: null, heard: [], notes: [] };
    st.on('start', (v) => { s.start = v; });
    st.on('vhf', (m) => s.heard.push(m));
    st.on('note', (t) => s.notes.push(t));
    x.stations.push(s);
    st.tick(0.1, x.ms);
    return s;
  };
  x.attach = (s) => {
    if (s.session || !s.start) return;
    s.session = createSession(istanbul, { seed: s.start.setup.seed, ...s.start.setup.opts, net: s.start.net });
    const run = s.session;
    s.st.attach(run, { summary: () => ({ time: run.result?.time ?? run.time, distance: run.stats.distance, closest: run.stats.closest, minUkc: run.stats.minUkc, rows: [{ id: 'safe', pass: true, label: 'No collision or grounding', value: 'None' }, { id: 'closest', pass: null, label: 'Closest ship', value: '0.8 NM' }] }) });
  };
  x.begin = () => {
    hub.flush();
    x.hs = createSession(istanbul, { seed, ...OPTS, net: host.prepare() });
    host.begin(x.hs);
    hub.flush();
    for (const s of x.stations) x.attach(s);
  };
  x.run = (seconds, dt = 1 / 30) => {
    for (let t = 0; t < seconds; t += dt) {
      x.ms += dt * 1000;
      x.hs.advance(dt);
      host.tick(dt);
      for (const s of x.stations) { s.st.tick(dt, x.ms); x.attach(s); }
      hub.flush();
    }
  };
  return x;
}

test('instructor overview: the view holds every ship with water round her, at the canvas\'s aspect; it moves only near an edge', () => {
  const ships = [{ e: 0, n: 0 }, { e: 3000, n: 1000 }, { e: 1500, n: -500 }];
  const v = fitView(ships, 800, 400);
  assert.ok(Math.abs(v.w / v.h - 2) < 1e-9);
  const we = v.w / v.scale, wn = v.h / v.scale;
  assert.ok(Math.abs(we / wn - 2) < 1e-9, 'the aspect of the canvas');
  assert.ok(holds(v, ships), 'every ship well inside');
  assert.equal(holds(v, [{ e: v.e0 + we * (EDGE / 2), n: v.n0 + wn / 2 }]), false, 'one near an edge moves it');
  // One ship, or none yet: at least MIN_SPAN_M across.
  const one = fitView([{ e: 500, n: 500 }], 400, 400);
  assert.ok(one.w / one.scale >= MIN_SPAN_M - 1e-6);
  assert.ok(holds(one, [{ e: 500, n: 500 }]));
  // Ships far apart: a fresh fit holds them all the same (no refit on every draw).
  for (const nm of [3, 6.5, 8, 20]) {
    const far = [{ e: 0, n: 0 }, { e: nm * NM, n: nm * NM * 0.3 }];
    for (const [w, h] of [[960, 700], [700, 700], [400, 900]]) assert.ok(holds(fitView(far, w, h), far), `${nm} NM at ${w}×${h}`);
  }
  const none = fitView([], 300, 200);
  assert.ok(Number.isFinite(none.e0) && Number.isFinite(none.scale));
  // A ship with no position yet (in the muster) is left out.
  assert.deepEqual(fitView([{ e: NaN, n: 0 }, { e: 0, n: 0 }], 400, 400), fitView([{ e: 0, n: 0 }], 400, 400));
});

test('instructor cards: readouts as the panel shows them; a man overboard only on a bridge, in the run', () => {
  const r = cardReadout({ e: 0, n: 0, heading: 5.4, sog: 12 * KN, cog: 359.6, ukc: 4.26, state: 'human', controls: { rudder: -10, telegraph: 2, steerMode: 'auto', setHeading: 90 } });
  assert.deepEqual(r, { hdg: '005°', sog: '12.0 kn', cog: '000°', rudder: 'P 10°', telegraph: 'SLOW', steering: 'AUTO 090°', ukc: '4.3 m', made: '—', faults: '—', state: 'On the bridge' });
  assert.equal(cardReadout({ e: 0, n: 0, made: 0.4271 }).made, '42%');
  assert.equal(cardReadout({ e: 0, n: 0, made: 1 }).made, 'Complete');
  // Short of the passage's end (projected to it, or her run over elsewhere): not complete.
  assert.equal(cardReadout({ e: 0, n: 0, made: 0.999, over: true }).made, '99%');
  // Her card whole only by her own bridge's word (her run ended by the passage made), never by where she is reckoned.
  const sc = { done: (o) => o.e >= 1000, progress: (o) => Math.max(0, Math.min(1, o.e / 1000)) };
  assert.equal(passageMade(sc, { e: 900, n: 0 }), 0.9);
  assert.equal(passageMade(sc, { e: 1200, n: 0 }), 0.999);
  assert.equal(passageMade(sc, { e: 999.9, n: 0 }, true), 1);
  // Her debrief carries it.
  assert.deepEqual(decodeDebrief(encodeDebrief({ kind: 'success', text: 'Med: transit complete.', passage: true })).result, { kind: 'success', text: 'Med: transit complete.', passage: true });
  assert.deepEqual(decodeDebrief(encodeDebrief({ kind: 'success', text: 'Person recovered.' })).result, { kind: 'success', text: 'Person recovered.' });
  assert.equal(decodeDebrief({ result: { kind: 'success', text: 'x', p: 2 } }), null);
  assert.equal(decodeDebrief({ result: { kind: 'mob-lost', text: 'x', p: 1 } }).result.passage, undefined);
  // A station of the protocol before it (whose debrief never says so) is told to reload, not seated.
  assert.ok(NET_VERSION >= 12);
  assert.deepEqual(decodeHello({ v: NET_VERSION - 1, ship: 'ferry', loading: 'loaded', name: '' }), { mismatch: true });
  assert.equal(cardReadout({ e: 0, n: 0, heading: 0, sog: 0, cog: 0, state: 'bot', controls: { rudder: 0, telegraph: 0, steerMode: 'hand' } }).rudder, 'MID');
  assert.equal(cardReadout({ e: 0, n: 0, heading: 0, sog: 0, cog: 0, state: 'bot' }).cog, '—', 'no course when stopped');
  const muster = cardReadout({ seat: 1, name: 'A', state: 'human' });
  assert.equal(muster.hdg, '—');
  assert.equal(muster.telegraph, '—');
  assert.equal(canMob({ state: 'human' }), true);
  assert.equal(canMob({ state: 'bot' }), false, 'the host steers her: no one on her bridge');
  assert.equal(canMob({ state: 'out' }), false);
  assert.equal(canMob({ state: 'human' }, { run: false }), false);
  assert.equal(canMob({ state: 'human' }, { ended: true }), false);
  assert.equal(canMob({ state: 'human', mine: true, mob: 'overboard' }), false, 'one in the water already');
  assert.equal(canMob({ state: 'human', mine: true, mob: 'idle' }), true);
  assert.equal(canMob({ state: 'human', mob: 'overboard' }), false, 'her reports show one in the water');
  assert.equal(canMob({ state: 'human', mob: 'idle', over: true }), false, 'her run is over');
  assert.equal(canMob({ state: 'human', mob: null }), true, 'no report yet: the host sends it until one shows it');
});

test('instructor debriefs: a row per seat in its order; a run not over yet reads under way; the instructor\'s own from her page', () => {
  const seats = [{ seat: 0, name: 'INSTRUCTOR', mine: true, state: 'human' }, { seat: 1, name: 'SEA CAT', state: 'out' }, { seat: 2, name: 'B', state: 'human' }];
  const d = new Map([[1, { result: { kind: 'collision', text: 'Collision with B.' }, sum: { time: 754, distance: 2 * NM, closest: 0, minUkc: 6.02, rows: [{ id: 'safe', pass: false, label: 'Safe', value: 'Collision' }, { id: 'closest', pass: null, label: 'Closest', value: '0 NM' }] } }]]);
  const rows = debriefTable(seats, d, null);
  assert.deepEqual(rows.map((r) => [r.seat, r.done, r.result]), [[0, false, 'Under way'], [1, true, 'Collision'], [2, false, 'Under way']]);
  assert.deepEqual([rows[1].time, rows[1].distance, rows[1].closest, rows[1].minUkc, rows[1].score], ['00:12:34', '2.00 NM', '0.00 NM', '6.0 m', '0/1']);
  const own = { result: { kind: 'ended', text: 'You ended the exercise.' }, sum: null };
  const withOwn = debriefTable(seats, d, own);
  assert.equal(withOwn[0].result, 'Ended');
  assert.equal(withOwn[0].time, '—', 'no summary: dashes');
  assert.equal(debriefTable([{ seat: 3, name: 'X', state: 'out' }], new Map())[0].result, 'Out');
});

test('instructor wire: debrief summary, weather inject and VHF calls are checked as they come', () => {
  const sum = { time: 100.04, distance: 1234.56, closest: Infinity, minUkc: -0.3, rows: [{ id: 'safe', pass: true, label: 'x'.repeat(90), value: 'ok' }, { id: 'Bad id', pass: false, label: 'l', value: 'v' }, { id: 'ukc', pass: null, label: 'UKC', value: '—' }] };
  const m = decodeDebrief(wire(encodeDebrief({ kind: 'ended', text: 'Over.' }, sum)));
  assert.deepEqual(m.result, { kind: 'ended', text: 'Over.' });
  assert.equal(m.sum.closest, null, 'no closest ship: null, not Infinity');
  assert.equal(m.sum.time, 100);
  assert.deepEqual(m.sum.rows.map((r) => [r.id, r.pass]), [['safe', true], ['ukc', null]], 'a bad id is left out');
  assert.equal(m.sum.rows[0].label.length, 60);
  assert.equal(decodeDebrief(wire(encodeDebrief({ kind: 'ended', text: 'Over.' }))).sum, null);
  // Her end on the host's clock: carried whole, absent when she does not know it, a bad one refused.
  assert.equal(decodeDebrief(wire(encodeDebrief({ kind: 'ended', text: 'Over.' }, null, 402.6))).t, 403);
  assert.equal(decodeDebrief(wire(encodeDebrief({ kind: 'ended', text: 'Over.' }))).t, null);
  for (const t of [-1, 1.5, '4', 2e13]) assert.equal(decodeDebrief({ result: { kind: 'ended', text: 'Over.' }, t }), null, `t ${t}`);
  // The host's verdict that reached her after her run's end: what she struck, as a strike's.
  assert.deepEqual(decodeCmd(wire(encodeCmd({ kind: 'verdict', with: 7, text: 'Collision.' }))), { kind: 'verdict', with: 7, text: 'Collision.' });
  assert.equal(decodeCmd({ kind: 'verdict', with: 0, text: 'Collision.' }), null);
  const many = { ...sum, rows: Array.from({ length: MAX_CRITERIA + 5 }, (_, i) => ({ id: `c${i}`, pass: true, label: 'l', value: 'v' })) };
  assert.equal(decodeDebrief(wire(encodeDebrief({ kind: 'ended', text: '' }, many))).sum.rows.length, MAX_CRITERIA);
  assert.equal(decodeDebrief({ result: { kind: 'ended', text: '' }, sum: { t: 1, d: 1, c: 1, u: 1, r: [['safe', 2, 'l', 'v']] } }), null, 'a pass that is not 0, 1 or null');
  assert.equal(decodeDebrief({ result: { kind: 'ENDED', text: '' } }), null);

  assert.deepEqual(decodeWx(wire(encodeWx({ visibility: 'fog', sea: 'rough', precip: 'heavy', k: 40, vk: 12 }))), { visibility: 'fog', sea: 'rough', precip: 'heavy', k: 40, vk: 12 });
  assert.equal(decodeWx({ visibility: 'fog', sea: 'rough', precip: 'heavy', k: 40 }).vk, 0, 'no vk: the start');
  assert.equal(decodeWx({ visibility: 'fog', sea: 'rough', precip: 'heavy', k: 40, vk: 41 }), null, 'a visibility from after the inject');
  assert.equal(decodeWx({ visibility: 'smog', sea: 'rough', precip: 'heavy', k: 40 }), null);
  assert.equal(decodeWx({ visibility: 'fog', sea: 'rough', precip: 'heavy', k: -1 }), null);

  assert.equal(encodeSay(`  ${'a'.repeat(VHF_MAX + 30)}  `).text.length, VHF_MAX);
  assert.equal(decodeSay({ text: 'Over.\u0007' })?.text, 'Over.');
  assert.equal(decodeSay({ text: '   ' }), null, 'an empty call is none');
  const heard = decodeVhf(wire(encodeVhf({ seat: 2, from: 'Sea Cat', text: 'What are your intentions?', k: 12 })));
  assert.equal(heard.from, 'SEA CAT', 'under her AIS name');
  assert.equal(heard.seat, 2);
  assert.equal(heard.ch, undefined, 'the VHF window\'s call: no set channel');

  // A GMDSS set's calls: its RT channel, a DSC call, where she is.
  const alert = { kind: 'distress', cat: 'distress', mmsi: '271000001', to: 'all', nat: 'fire', lat: 41.0123456, lon: 29.01, utc: 34200 };
  const said = decodeSay(wire(encodeSay({ text: 'DSC DISTRESS', dsc: alert, at: [41.01, 29.02] })));
  assert.deepEqual(said.dsc, { ...alert, lat: 41.01235 });
  assert.deepEqual(said.at, [41.01, 29.02]);
  assert.equal(decodeSay(wire(encodeSay({ text: 'MAYDAY', ch: 16 }))).ch, 16);
  const vhf = decodeVhf(wire(encodeVhf({ seat: 1, from: 'g1', text: 'DSC DISTRESS', k: 3, dsc: said.dsc, at: said.at })));
  assert.equal(vhf.dsc.mmsi, '271000001');
  for (const bad of [{ ch: 0 }, { ch: 89 }, { dsc: { ...alert, kind: 'hello' } }, { dsc: { ...alert, mmsi: '27100' } }, { dsc: { ...alert, to: 'some' } },
    { dsc: { ...alert, lat: 91 } }, { dsc: { ...alert, utc: 86400 } }, { dsc: { ...alert, nat: 'Fire!' } }, { dsc: { ...alert, of: 12 } }, { at: [41, 'x'] }, { at: [41] },
    // Not strings that look like MMSIs; distress traffic only in the distress category; an ack or relay of a ship; RT or DSC, not both.
    { dsc: { ...alert, mmsi: 271000001 } }, { dsc: { ...alert, mmsi: ['271000001'] } }, { dsc: { ...alert, to: 271000002 } }, { dsc: { ...alert, kind: 'ack', of: ['271000003'] } },
    { dsc: { ...alert, cat: 'routine' } }, { dsc: { ...alert, kind: 'all' } }, { dsc: { ...alert, kind: 'ack' } }, { dsc: { ...alert, kind: 'relay' } }, { ch: 16, dsc: alert }]) {
    assert.equal(decodeSay({ text: 'x', ...bad }), null, JSON.stringify(bad));
  }
  assert.ok(decodeSay({ text: 'x', dsc: { ...alert, kind: 'ack', of: '271000003', to: '271000003' } }), 'an acknowledgement of her');
  // The set's own MAYDAY and false-alert cancel go whole.
  assert.equal(VHF_MAX, 400);
});

test('instructor: a weather inject reaches every station\'s run, and a station that starts later starts in it', () => {
  const x = exercise();
  const a = x.join('g0');
  x.begin();
  x.run(2);
  assert.equal(x.host.weather({ visibility: 'smog' }), false, 'an unknown id is refused');
  assert.ok(x.host.weather({ visibility: 'fog', precip: 'rain' }));
  x.run(1);
  for (const s of [x.hs, a.session]) {
    assert.equal(s.options.visibility, 'fog');
    assert.equal(s.weather.precip, 'rain');
    assert.equal(s.options.sea, 'moderate', 'what was not changed stays');
  }
  assert.ok(a.notes.some((t) => /changed the weather/.test(t)), 'her bridge is told');
  assert.ok(a.session.record.events.some((e) => /Weather changed/.test(e.text)), 'and her debrief has it');
  assert.equal(x.host.conditions.visibility, 'fog');
  const late = x.join('late');
  x.run(4);
  assert.ok(late.session, 'her run started');
  assert.equal(late.session.options.visibility, 'fog');
  assert.equal(late.session.weather.precip, 'rain');
});

test('instructor: a man overboard from a trainee\'s ship or her own; none from a ship the host steers or after the end', () => {
  const x = exercise();
  const a = x.join('g0'), b = x.join('g1');
  x.begin();
  x.run(2);
  const seatA = a.st.seat.seat;
  assert.ok(x.host.mob(seatA, -1));
  x.run(1);
  assert.notEqual(a.session.mob.state, 'idle', 'her alarm');
  assert.equal(b.session.mob.state, 'idle', 'not another ship\'s');
  assert.ok(x.host.mob(x.host.mine.seat, 1));
  assert.notEqual(x.hs.mob.state, 'idle');
  assert.equal(x.host.mob(x.host.mine.seat, 1), false, 'one in the water already');
  assert.equal(x.host.mob(99), false);
  // A station gone: the host steers her ship, no one is on her bridge.
  b.link.leave();
  x.stations.splice(x.stations.indexOf(b), 1);
  x.hub.flush();
  const seatB = x.host.seats.list.find((s) => s.state === 'bot')?.seat;
  assert.ok(seatB !== undefined);
  assert.equal(x.host.mob(seatB, 1), false);
  const card = x.host.cards().find((c) => c.seat === seatB);
  assert.equal(canMob(card), false);
});

test('instructor: a fault on a trainee\'s ship or her own; her report carries it to the card; cleared; none after the end', () => {
  const x = exercise();
  const a = x.join('g0'), b = x.join('g1');
  x.begin();
  x.run(2);
  const seatA = a.st.seat.seat;
  assert.ok(x.host.fault(seatA, 'jam', { angle: 12 }));
  x.run(1);
  assert.deepEqual(a.session.faults.active, ['jam'], 'her steering gear');
  assert.equal(a.session.own.rudder, 12);
  assert.deepEqual(b.session.faults.active, [], 'not another ship\'s');
  assert.ok(a.session.record.events.some((e) => e.kind === 'note' && /jammed/.test(e.text)), 'in her record');
  const card = () => x.host.cards().find((c) => c.seat === seatA);
  assert.deepEqual(card().faults, ['jam'], 'her report says so');
  assert.equal(cardReadout(card()).faults, 'JAM');
  // A spoofed fix: off where the instructor puts it, and nothing in her record.
  const notes = a.session.record.events.length;
  assert.ok(x.host.fault(seatA, 'gnssSpoof', { offset: [-1800, 4100], jump: true }));
  x.run(1);
  const own = a.session.own, fix = a.session.faults.fix;
  assert.ok(Math.abs(fix[0] - own.e + 1800) < 1 && Math.abs(fix[1] - own.n - 4100) < 1, `${fix} vs ${own.e},${own.n}`);
  assert.equal(a.session.record.events.length, notes);
  assert.deepEqual(card().faults.sort(), ['gnssSpoof', 'jam']);
  // The instructor's own ship.
  assert.ok(x.host.fault(x.host.mine.seat, 'blackout'));
  assert.deepEqual(x.hs.faults.active, ['blackout']);
  // Cleared, every one.
  assert.ok(x.host.fault(seatA, 'all', { clear: true }));
  x.run(1);
  assert.deepEqual(a.session.faults.active, []);
  assert.deepEqual(card().faults, []);
  assert.ok(a.session.record.events.some((e) => /spoofing stopped/.test(e.text)), 'its end is in her record');
  assert.equal(x.host.fault(seatA, 'nonsense'), false);
  assert.equal(x.host.fault(seatA, 'all'), false, '"all" only clears');
  assert.equal(x.host.fault(99, 'jam'), false);
  // A ship the host steers: no one to tell.
  b.link.leave();
  x.stations.splice(x.stations.indexOf(b), 1);
  x.hub.flush();
  const seatB = x.host.seats.list.find((s) => s.state === 'bot')?.seat;
  assert.equal(x.host.fault(seatB, 'jam'), false);
  assert.equal(canFault(x.host.cards().find((c) => c.seat === seatB)), false);
  assert.ok(FAULT_MENU.every((f) => ['steering', 'jam', 'blackout', 'gnssLost', 'gnssSpoof', 'gyro'].includes(f.fault)));
});

test('instructor wire: a fault command and her faults in her report\'s flags, checked as they come', () => {
  const c = decodeCmd(wire(encodeCmd({ kind: 'fault', fault: 'gnssSpoof', offset: [-1800.4, 99999], jump: true })));
  assert.deepEqual(c, { kind: 'fault', with: 0, text: '', fault: 'gnssSpoof', clear: false, offset: [-1800, 20000], jump: true });
  assert.deepEqual(decodeCmd(wire(encodeCmd({ kind: 'fault', fault: 'jam', angle: 50 }))).angle, 35);
  assert.deepEqual(decodeCmd(wire(encodeCmd({ kind: 'fault', fault: 'all', clear: true }))).fault, 'all');
  for (const bad of [{ f: 9, x: 0 }, { f: -1, x: 0 }, { f: 0, x: 2 }, { f: 1, x: 0, a: 1.5 }, { f: 4, x: 0, o: [1] }, { f: 4, x: 0, o: [0, 1e6] }, { f: 4, x: 0, j: true }]) {
    assert.equal(decodeCmd({ kind: 'fault', with: 0, text: '', ...bad }), null, JSON.stringify(bad));
  }
  const flags = ownFlags({ mob: 'overboard', over: true, faults: ['steering', 'gnssSpoof'] });
  const r = decodeOwn(wire(encodeOwn({ n: 1, k: 1, own: { e: 0, n: 0, heading: 0, speed: 0, rot: 0, drift: [0, 0], rudder: 0, helm: 0, telegraph: 0, engine: 0 }, steerMode: 'hand', flags })));
  assert.equal(r.controls.mob, 'overboard');
  assert.equal(r.controls.over, true);
  assert.deepEqual(r.controls.faults, ['steering', 'gnssSpoof']);
});

test('instructor: VHF calls go to every station under the caller\'s ship\'s name, at most one a second from each, into each debrief', () => {
  const x = exercise();
  const a = x.join('Sea Cat'), b = x.join('g1');
  x.begin();
  x.run(2);
  assert.ok(a.st.say('What are your intentions? Over.'));
  assert.ok(a.st.say('Second call at once.'), 'sent; the host drops it');
  x.hub.flush();
  assert.deepEqual(x.heard.map((m) => [m.from, m.text]), [['SEA CAT', 'What are your intentions? Over.']]);
  for (const s of [a, b]) assert.deepEqual(s.heard.map((m) => m.text), ['What are your intentions? Over.'], `${s.id} hears it once`);
  assert.equal(x.heard[0].seat, a.st.seat.seat);
  assert.ok(Number.isInteger(x.heard[0].k), 'at the host\'s step');
  assert.ok(b.session.record.events.some((e) => e.kind === 'note' && e.text === 'VHF, SEA CAT: What are your intentions? Over.'));
  assert.ok(x.hs.record.events.some((e) => e.text.startsWith('VHF, SEA CAT')), 'and the instructor\'s');
  assert.ok(x.host.say('Sea Cat, Instructor: keep clear. Over.'));
  x.hub.flush();
  assert.equal(a.heard.at(-1).from, 'INSTRUCTOR');
  assert.equal(x.heard.at(-1).from, 'INSTRUCTOR', 'the instructor hears her own call');
  assert.equal(x.host.say('   '), false, 'no empty call');
});

test('instructor: the GMDSS sets on the air: each ship\'s MMSI her AIS one, a distress alert, its RT MAYDAY and an acknowledgement between ships, in VHF range', () => {
  const x = exercise();
  const a = x.join('Sea Cat'), b = x.join('g1');
  x.begin();
  x.run(2);
  // Every set's identity is her seat's: MMSI as on AIS, and IMO and Inmarsat numbers of her own.
  const seats = [x.hs, a.session, b.session];
  const mmsis = seats.map((s) => s.dsc.id.mmsi);
  assert.equal(new Set(mmsis).size, 3, mmsis.join());
  assert.equal(a.session.dsc.id.mmsi, String(a.st.seat.mmsi).padStart(9, '0'));
  assert.equal(new Set(seats.map((s) => s.satc.id?.imn ?? s.satc.identity?.imn)).size, 3, 'an Inmarsat mobile number each');
  // What a station's set sends goes through the host to every set, as main.js wires it (radioOn).
  const wire = (s, st) => { s.dsc.out = (m) => st.say({ ...m, at: [s.dsc.nav.lat, s.dsc.nav.lon] }); };
  const hear = (s, mine) => (m) => { if (m.seat !== mine) s.dsc.fromNet(m); };
  wire(a.session, a.st);
  b.st.on('vhf', hear(b.session, b.st.seat.seat));
  x.host.on('vhf', hear(x.hs, x.host.mine.seat));
  assert.ok(a.session.dsc.sendDistress('fire'));
  a.session.dsc.transmit('MAYDAY MAYDAY MAYDAY, THIS IS SEA CAT');
  x.hub.flush();
  for (const s of [x.hs, b.session]) {
    const alert = s.dsc.rx.find((m) => m.kind === 'distress');
    assert.equal(alert?.mmsi, mmsis[1], 'her alert, under her MMSI');
    assert.equal(alert.nature, 'fire');
    assert.equal(s.dsc.alarm, true, 'the alarm sounds');
    assert.deepEqual(s.dsc.rtLog.map((m) => m.text), ['MAYDAY MAYDAY MAYDAY, THIS IS SEA CAT'], 'her MAYDAY on 16');
  }
  // The instructor's set acknowledges it by DSC: her repeats stop, her RT goes to 16.
  wire(x.hs, x.host);
  a.st.on('vhf', hear(a.session, a.st.seat.seat));
  a.session.dsc.setChannel(12);
  assert.ok(x.hs.dsc.dscAck(x.hs.dsc.rx.find((m) => m.kind === 'distress').uid));
  x.hub.flush();
  assert.equal(a.session.dsc.distress.ackBy, 'INSTRUCTOR');
  assert.equal(a.session.dsc.channel, 16);
  const sent = a.session.dsc.tx.length;
  x.run(300);
  assert.equal(a.session.dsc.tx.length, sent, 'no repeat once acknowledged');
  // An individual call is only for the MMSI it is to; an RT call only on the set's channel.
  wire(b.session, b.st);
  b.session.dsc.call({ to: mmsis[0], category: 'routine', channel: 72 });
  x.hub.flush();
  assert.ok(x.hs.dsc.rx.some((m) => m.kind === 'individual' && m.mmsi === mmsis[2]));
  assert.ok(!a.session.dsc.rx.some((m) => m.kind === 'individual'), 'not hers');
  b.session.dsc.setChannel(72);
  b.session.dsc.transmit('INSTRUCTOR, G1 ON 72');
  x.hub.flush();
  assert.ok(!x.hs.dsc.rtLog.some((m) => /ON 72/.test(m.text)), 'her set is on 16');
  // GMDSS traffic goes in each debrief as her own set heard it, not as the channel carried it.
  assert.ok(!a.session.record.events.some((e) => /^VHF, G1: .*ON 72/.test(e.text)), 'not the RT on a channel she is not on');
});

test('instructor: a station\'s GMDSS set calls under her own MMSI, from where her ship is: a forged one is not', () => {
  const x = exercise();
  const a = x.join('Sea Cat'), b = x.join('g1');
  x.begin();
  x.run(2);
  const mmsiA = String(a.st.seat.mmsi).padStart(9, '0'), mmsiB = String(b.st.seat.mmsi).padStart(9, '0');
  // Her client forges b's MMSI and a position beside the host's ship: the host puts her own on it.
  assert.ok(a.st.say({ text: 'DSC DISTRESS', dsc: { kind: 'distress', cat: 'distress', mmsi: mmsiB, to: 'all', nat: 'fire' }, at: [0, 0] }));
  x.hub.flush();
  const m = x.heard.at(-1);
  assert.equal(m.dsc.mmsi, mmsiA, 'her MMSI, not the one she sent');
  const ship = x.host.cards().find((c) => c.seat === a.st.seat.seat);
  assert.ok(Math.abs(m.at[0] - 0) > 1 && Number.isFinite(ship.e), 'where her ship is, not where she says');
  // No position (the 25 NM range unchecked): no set hears it.
  assert.equal(x.hs.dsc.fromNet({ ...m, at: undefined }), false);
  // A self-cancel can only silence her own alert, and the set on 16 hears her RT only on 16.
  assert.ok(x.hs.dsc.fromNet(m));
  assert.equal(x.hs.dsc.alarm, true);
  x.hs.dsc.fromNet({ ...m, dsc: { ...m.dsc, kind: 'cancel', mmsi: mmsiB } });
  assert.equal(x.hs.dsc.alarm, true, 'not cancelled by another ship');
  x.hs.dsc.fromNet({ ...m, dsc: { ...m.dsc, kind: 'cancel' } });
  assert.equal(x.hs.dsc.alarm, false);
  // A new alert after her cancel is a new one, not a repeat.
  x.hs.dsc.fromNet(m);
  assert.ok(!/REPEATED/.test(x.hs.dsc.rx.at(-1).text), x.hs.dsc.rx.at(-1).text);
  x.hs.dsc.fromNet(m);
  assert.match(x.hs.dsc.rx.at(-1).text, /REPEATED/);
  // Nothing goes on the air after the end.
  assert.ok(x.host.end());
  x.run(1);
  const n = x.heard.length;
  a.st.say('After the end.');
  x.hub.flush();
  assert.equal(x.heard.length, n);
});

test('instructor: a relayed alert: her self-cancel silences it, an acknowledgement of it names her, and a second acknowledgement leaves her RT where it is', () => {
  const x = exercise();
  const a = x.join('Sea Cat'), b = x.join('g1');
  x.begin();
  x.run(2);
  const hs = x.hs.dsc, mmsiA = a.session.dsc.id.mmsi, mmsiB = b.session.dsc.id.mmsi;
  const at = [hs.nav.lat, hs.nav.lon];
  const alertA = { kind: 'distress', cat: 'distress', mmsi: mmsiA, to: 'all', nat: 'fire', lat: at[0], lon: at[1], utc: 100 };
  hs.fromNet({ from: 'G1', seat: 2, dsc: { ...alertA, kind: 'relay', mmsi: mmsiB, of: mmsiA }, at });
  assert.equal(hs.alarm, true);
  hs.fromNet({ from: 'SEA CAT', seat: 1, dsc: { ...alertA, kind: 'cancel' }, at });
  assert.equal(hs.alarm, false, 'her self-cancel silences the relay of her alert');
  // Acknowledging the relay acknowledges her, the casualty.
  const sent = [];
  hs.out = (m) => sent.push(m);
  hs.fromNet({ from: 'G1', seat: 2, dsc: { ...alertA, kind: 'relay', mmsi: mmsiB, of: mmsiA }, at });
  assert.ok(hs.dscAck(hs.rx.at(-1).uid));
  assert.equal(sent.at(-1).dsc.of, mmsiA);
  assert.match(hs.tx.at(-1).text, new RegExp(`TO ${mmsiA}$`));
  // Her own alert acknowledged twice: the first takes her RT to 16, the second leaves her on her working channel.
  const sa = a.session.dsc, here = [sa.nav.lat, sa.nav.lon];
  assert.ok(sa.sendDistress('fire'));
  sa.setChannel(12);
  sa.fromNet({ from: 'INSTRUCTOR', seat: 0, dsc: { kind: 'ack', cat: 'distress', mmsi: hs.id.mmsi, to: mmsiA, of: mmsiA }, at: here });
  assert.equal(sa.channel, 16);
  sa.setChannel(6);
  sa.fromNet({ from: 'G1', seat: 2, dsc: { kind: 'ack', cat: 'distress', mmsi: mmsiB, to: mmsiA, of: mmsiA }, at: here });
  assert.equal(sa.channel, 6);
});

test('instructor: End exercise: every run is over, each station\'s debrief with its summary comes to the table; the channel closes', () => {
  const x = exercise();
  const a = x.join('g0'), b = x.join('g1');
  x.begin();
  a.session.setTelegraph(3);
  x.run(20);
  const cards = x.host.cards();
  assert.equal(cards.length, 3);
  const ca = cards.find((c) => c.seat === a.st.seat.seat);
  assert.ok(Number.isFinite(ca.e) && Number.isFinite(ca.heading) && ca.sog > 0.2, 'her ship, gathering way');
  assert.equal(ca.controls.telegraph, 3, 'her engine order as she reported it');
  assert.ok(Number.isFinite(ca.ukc), 'her under-keel clearance from the chart');
  assert.equal(cards.find((c) => c.mine).controls.steerMode, x.hs.steering.mode);

  assert.ok(x.host.end());
  assert.equal(x.host.end(), false, 'once');
  x.run(1);
  for (const s of [a, b]) assert.equal(s.session.result?.kind, 'ended');
  assert.equal(x.hs.result?.kind, 'ended');
  assert.equal(x.debriefs.length, 2);
  const rows = debriefTable(x.host.cards(), x.host.debriefs, null);
  for (const r of rows.filter((row) => !row.mine)) {
    assert.equal(r.done, true);
    assert.equal(r.result, 'Ended');
    assert.equal(r.score, '1/1');
    assert.notEqual(r.time, '—');
  }
  assert.equal(x.host.mob(a.st.seat.seat), false, 'no man overboard after the end');
  assert.equal(x.host.say('Anyone?'), false, 'the channel is closed');
  assert.equal(x.host.weather({ sea: 'rough' }), true, 'the conditions can still be set (for the record)');
  x.run(5);
  assert.equal(x.debriefs.length, 2, 'each debrief once');
});

test('instructor wire: a station reports her man overboard and her run over in her report\'s flags', () => {
  const own = { e: 1, n: 2, heading: 3, speed: 4, status: 'underway', rot: 0, drift: [0, 0], rudder: 0, helm: 0, telegraph: 0, engine: 0 };
  const m = decodeOwn(wire(encodeOwn({ n: 1, k: 2, own, flags: ownFlags({ mob: 'overboard', over: true }) })));
  assert.equal(m.controls.mob, 'overboard');
  assert.equal(m.controls.over, true);
  const idle = decodeOwn(wire(encodeOwn({ n: 1, k: 2, own })));
  assert.deepEqual([idle.controls.mob, idle.controls.over], ['idle', false]);
});

test('instructor: after End, a newcomer is refused, a lost end comes again, and a lost debrief is sent again', () => {
  const x = exercise();
  const a = x.join('g0'), b = x.join('g1');
  x.begin();
  x.run(3);
  // b's end and her first debrief go missing; a's debrief goes missing once.
  let aDebriefs = 0;
  x.hub.drop = ({ to, from, type }) => (to === 'g1' && type === MSG.end && x.ended < 1)
    || (from === 'g0' && type === MSG.debrief && aDebriefs++ < 1);
  x.ended = 0;
  assert.ok(x.host.end());
  x.run(0.1);
  x.ended = 1;
  assert.equal(a.session.result?.kind, 'ended');
  assert.equal(b.session.result, null, 'her end went missing');
  x.run(5);
  assert.equal(b.session.result?.kind, 'ended', 'her next report brought the end again');
  assert.deepEqual(x.debriefs.map((d) => d.seat).sort(), [a.st.seat.seat, b.st.seat.seat].sort(), 'both debriefs in, the lost one sent again');
  // A newcomer after the end: refused, no seat.
  const late = x.join('late');
  let refused = null;
  late.st.on('refused', (t) => { refused = t; });
  x.run(3);
  assert.match(refused ?? '', /ended the exercise/);
  assert.equal(late.session, null);
  assert.equal(x.host.cards().length, 3, 'no row for her');
});

test('instructor: a weather inject reaches a station whose message went missing, and an older one is not taken', () => {
  const x = exercise();
  const a = x.join('g0'), b = x.join('g1');
  x.begin();
  x.run(2);
  x.hub.drop = ({ to, type }) => to === 'g1' && type === MSG.wx && !x.wxOk;
  assert.ok(x.host.weather({ visibility: 'fog' }));
  x.run(1);
  assert.equal(a.session.options.visibility, 'fog');
  assert.equal(b.session.options.visibility, 'clear', 'lost');
  x.wxOk = true;
  x.run(6);
  assert.equal(b.session.options.visibility, 'fog', 'it came again');
  // Sent again every few seconds, it is one change: one note and one record event at each station.
  x.run(30);
  for (const s of [a, b]) {
    assert.equal(s.notes.filter((t) => /changed the weather/.test(t)).length, 1, `${s.id}: one note`);
    assert.equal(s.session.record.events.filter((e) => /^Weather changed/.test(e.text)).length, 1, `${s.id}: one record event`);
  }
  // An old inject, late: not taken.
  x.hub.forge('host', 'g1', MSG.wx, encodeWx({ visibility: 'haze', sea: 'moderate', precip: 'none', k: 1, vk: 1 }));
  x.hub.flush();
  assert.equal(b.session.options.visibility, 'fog');
});

test('instructor: a fog bank closes in on every ship alike, one that starts later and the instructor\'s own included', () => {
  const x = exercise();
  const a = x.join('g0');
  x.begin();
  // Every ship stopped: no run ends (and stops its clock) on the way.
  const stop = () => { for (const s of [x.hs, ...x.stations.map((t) => t.session)]) s?.setTelegraph(0); };
  stop();
  x.run(30, 0.25);
  assert.ok(x.host.weather({ visibility: 'bank' }));
  x.run(60, 0.25);
  const late = x.join('late');
  x.run(5, 0.25);
  stop();
  for (let i = 0; i < 4; i++) {
    x.run(150, 0.25);
    assert.equal(x.hs.result, null);
    const nm = [x.hs, a.session, late.session].map((s) => s.vis.nm);
    assert.ok(late.session, 'her run started');
    assert.ok(Math.max(...nm) - Math.min(...nm) < 0.05 * Math.max(...nm) + 0.01, `alike: ${nm.map((v) => v.toFixed(2)).join(', ')}`);
  }
  assert.ok(x.hs.vis.restricted, 'closed in by now');
});

test('instructor: weather set in the muster is the exercise\'s: every station starts in it', () => {
  const x = exercise();
  const a = x.join('g0');
  x.hub.flush();
  assert.ok(x.host.weather({ visibility: 'fog', precip: 'rain' }));
  assert.equal(x.host.conditions.visibility, 'fog');
  x.begin();
  x.run(1);
  assert.equal(a.session.options.visibility, 'fog');
  assert.equal(a.session.weather.precip, 'rain');
});

test('instructor: a man overboard goes to her bridge until her reports show it; not again while one is in the water', () => {
  const x = exercise();
  const a = x.join('g0');
  x.begin();
  x.run(2);
  const seatA = a.st.seat.seat;
  let lost = 2;
  x.hub.drop = ({ to, type, data }) => to === 'g0' && type === MSG.cmd && data.kind === 'mob' && lost-- > 0;
  assert.ok(x.host.mob(seatA, -1));
  assert.equal(x.host.mob(seatA, -1), false, 'one on its way');
  x.run(1);
  assert.equal(a.session.mob.state, 'idle', 'lost on the way');
  x.run(4);
  assert.equal(a.session.mob.state, 'overboard', 'sent again');
  const card = x.host.cards().find((c) => c.seat === seatA);
  assert.equal(card.mob, 'overboard', 'her reports show it');
  assert.equal(canMob(card), false);
  assert.equal(x.host.mob(seatA, 1), false, 'not again while one is in the water');
  assert.equal(a.notes.filter((t) => /Man overboard/.test(t)).length, 1, 'her bridge told once');
});

test('instructor: VHF calls a second apart at her station both reach the channel through the link\'s jitter', () => {
  const x = exercise();
  const a = x.join('g0');
  x.begin();
  x.run(2);
  assert.ok(a.st.say('First call.'));
  x.hub.flush();
  x.run(0.85);
  assert.ok(a.st.say('Second call.'));
  x.hub.flush();
  assert.deepEqual(x.heard.map((m) => m.text), ['First call.', 'Second call.']);
});

test('instructor: orders to a trainee\'s pilot boat (send, the ladder side, late, recall) on her bridge, and on the wire', () => {
  const x = exercise();
  const a = x.join('g0'), b = x.join('g1');
  x.begin();
  x.run(2);
  const seatA = a.st.seat.seat;
  assert.ok(x.host.pilot(seatA, 'call'));
  x.run(1);
  assert.equal(a.session.pilot.state, 'coming', 'her boat comes out');
  assert.equal(b.session.pilot.state, 'idle', 'not another ship\'s');
  assert.ok(a.session.pilot.ask, 'and asks for the ladder');
  const side = a.session.pilot.side;
  assert.ok(x.host.pilot(seatA, side > 0 ? 'port' : 'starboard'));
  x.run(1);
  assert.equal(a.session.pilot.side, -side);
  assert.equal(a.session.pilot.ask.side, -side, 'the ladder asked there now');
  assert.ok(x.host.pilot(seatA, 'late'));
  x.run(1);
  assert.ok(a.session.pilot.lateUntil > a.session.time);
  assert.ok(x.host.pilot(seatA, 'recall'));
  x.run(1);
  assert.equal(a.session.pilot.state, 'recalled');
  // The instructor's own ship, at once; and no order where there is no one to tell.
  assert.ok(x.host.pilot(x.host.mine.seat, 'call'));
  assert.equal(x.hs.pilot.state, 'coming');
  assert.equal(x.host.pilot(x.host.mine.seat, 'call'), false, 'out already');
  assert.equal(x.host.pilot(seatA, 'nonsense'), false);
  assert.equal(x.host.pilot(99, 'call'), false);
  // On the wire.
  for (const order of PILOT_ORDERS) assert.equal(decodeCmd(wire(encodeCmd({ kind: 'pilot', order, text: 'x' }))).order, order);
  assert.equal(decodeCmd({ kind: 'pilot', text: 'x', p: 9 }), null);
  assert.equal(decodeCmd({ kind: 'pilot', text: 'x' }), null);
});
