// The muster arranged live (js/net/session.js over js/net/seats.js and js/net/codec.js): each station marks
// herself ready, a word said in the muster reaches every station, the instructor moves a trainee to another
// place, sends one out of the exercise (and lets her back), locks the places, and the site's open lobby list
// shows the exercise under the name it has now.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { makeArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import {
  MSG, HOST_TYPES, GUEST_TYPES, NET_VERSION, CMD_KINDS, REQ_WHAT, encodeReady, decodeReady, encodeChat, decodeChat,
  encodeMuster, decodeMuster, encodeSeats, decodeSeats, encodeCmd, decodeCmd, decodeReq, CHAT_MAX, CHAT_KEEP
} from '../js/net/codec.js';
import { createNetHost, createNetStation, OUT_TEXT, LOCKED_TEXT, MUSTER_GAP_S, CHAT_BURST } from '../js/net/session.js';
import { createHub } from './helpers/fake-net.mjs';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const istanbul = load('istanbul');
const wire = (m) => JSON.parse(JSON.stringify(m));
const OPTS = { density: 'light', visibility: 'clear', sea: 'moderate', precip: 'none', ais: 'required', daylight: 'day', mode: 'training', drill: 1 };
const sha = (t) => createHash('sha256').update(t).digest('hex');
/** A station's rejoin keys as rejoinKeys makes them: her key's hash now, and the key from before a reload. */
const keys = (proof = null) => { const key = randomBytes(16).toString('hex'); return { key, rejoin: sha(key), proof }; };

/** A muster over the in-memory netplay: each station's notes, refusals and muster words collected. */
function muster({ seed = 41 } = {}) {
  const hub = createHub({ kind: 'peer' });
  const link = hub.host();
  // The site's open lobby listing (games/lobbies.js): the name it shows is its own; `set` says it again.
  link.listing = { name: 'Instructor', said: [], set(o) { this.said.push({ ...o, name: this.name }); } };
  const x = { hub, link, ms: 0, stations: [], notes: [] };
  const host = x.host = createNetHost(link, { area: istanbul, areaId: 'istanbul', seed, opts: OPTS, me: { ship: 'container', loading: 'loaded', name: 'Instructor' }, now: () => x.ms });
  host.on('seats', (list) => { x.seats = list; });
  host.on('note', (t) => x.notes.push(t));
  x.join = (id, { name = id, crew = null, ship = 'ferry', rejoin, proof } = {}) => {
    const l = hub.guest(id);
    const st = createNetStation(l, { ship, loading: 'loaded', name, crew, ...(rejoin ? { rejoin } : {}), ...(proof ? { proof } : {}) }, { now: () => x.ms });
    const s = { id, link: l, st, notes: [], refused: null, words: null };
    st.on('note', (t) => s.notes.push(t));
    st.on('refused', (t) => { s.refused = t; });
    st.on('muster', (m) => { s.words = m; });
    x.stations.push(s);
    st.tick(0.1, x.ms);
    return s;
  };
  /** Real seconds of the muster: every station and the host tick; the wire is flushed each step. */
  x.run = (seconds, dt = 0.1) => {
    for (let t = 0; t < seconds - 1e-9; t += dt) {
      x.ms += dt * 1000;
      host.tick(dt);
      for (const s of x.stations) s.st.tick(dt, x.ms);
      hub.flush();
    }
  };
  /** The wire flushed until the hashes the host works out (a reload's proof) are done. */
  // Delivers the queue and lets the host's key hashing (WebCrypto, async) finish, until `done()`: a fixed
  // count of turns was not always enough on a busy machine (as tests/net-life.test.mjs found on CI).
  x.settle = async (done = () => false, tries = 200) => {
    for (let i = 0; i < tries && !done(); i++) { hub.flush(); await new Promise((r) => setTimeout(r, 0)); }
    hub.flush();
  };
  x.row = (name) => x.seats.find((r) => r.name === name);
  return x;
}

test('muster wire: ready marks, a word in the muster, the places locked, the instructor\'s `out`', () => {
  assert.equal(NET_VERSION, 28);
  assert.ok(GUEST_TYPES.has(MSG.ready) && GUEST_TYPES.has(MSG.chat) && HOST_TYPES.has(MSG.muster));
  assert.ok(!HOST_TYPES.has(MSG.chat) && !GUEST_TYPES.has(MSG.muster), 'a station never says the muster as the host');
  assert.ok(CMD_KINDS.includes('out') && REQ_WHAT.includes('muster'));
  assert.equal(decodeReq(wire({ what: 'muster' })), 'muster');
  const out = decodeCmd(wire(encodeCmd({ kind: 'out', text: OUT_TEXT })));
  assert.equal(out.kind, 'out');
  assert.equal(out.text, OUT_TEXT);
  // Ready: on or off, nothing else.
  assert.equal(decodeReady(wire(encodeReady(true))), true);
  assert.equal(decodeReady(wire(encodeReady(false))), false);
  for (const bad of [null, {}, { r: 2 }, { r: '1' }, { r: true }]) assert.equal(decodeReady(bad), null, JSON.stringify(bad));
  // A line: plain text, one line, CHAT_MAX characters at most; control and turning marks gone.
  assert.equal(decodeChat(wire(encodeChat('  Ready when\nyou are\u202e  '))), 'Ready when you are');
  assert.equal(decodeChat(wire(encodeChat('x'.repeat(500)))).length, CHAT_MAX);
  assert.equal(decodeChat(wire(encodeChat('<b>Hold</b> & wait'))), '<b>Hold</b> & wait', 'the text as said: the page shows it as text');
  for (const bad of [null, {}, { t: 5 }, { t: '   ' }, { t: '\u0007' }, { t: 'x'.repeat(4 * CHAT_MAX + 1) }]) assert.equal(decodeChat(bad), null, JSON.stringify(bad));
  // The muster: locked or not, the newest line's number, the lines oldest first.
  const lines = Array.from({ length: 40 }, (_, i) => ({ n: i + 1, from: 'SEA CAT', text: `line ${i + 1}` }));
  const m = decodeMuster(wire(encodeMuster({ locked: true, n: 40, lines })));
  assert.equal(m.locked, true);
  assert.equal(m.n, 40);
  assert.equal(m.lines.length, CHAT_KEEP, 'the last CHAT_KEEP');
  assert.deepEqual(m.lines[0], { n: 11, from: 'SEA CAT', text: 'line 11' });
  assert.deepEqual(decodeMuster(wire(encodeMuster({ locked: false, n: 3 }))), { locked: false, n: 3, lines: [] });
  for (const bad of [null, { lk: 2, n: 0 }, { lk: 0, n: -1 }, { lk: 0, n: 1.5 }, { lk: 0, n: 2, l: [[3, 'A', 'x']] }, { lk: 0, n: 2, l: [[2, 'A', 'x'], [1, 'B', 'y']] },
    { lk: 0, n: 1, l: [[1, 'A', '  ']] }, { lk: 0, n: 1, l: [[1, 5, 'x']] }, { lk: 0, n: 1, l: 'x' }, { lk: 0, n: 40, l: Array.from({ length: 31 }, (_, i) => [i + 1, 'A', 'x']) }]) {
    assert.equal(decodeMuster(bad), null, JSON.stringify(bad));
  }
  // The roster: who aboard each ship is ready (her master, her crew's roles).
  const seats = [{ seat: 1, id: -11, name: 'SEA CAT', ship: 'ferry', loading: 'loaded', mmsi: 271000101, call: 'TCA1', state: 'human', role: 'ship', crew: ['helm', 'oow'], ready: true, crewReady: ['oow'] }];
  const back = decodeSeats(wire(encodeSeats(seats)))[0];
  assert.equal(back.ready, true);
  assert.deepEqual(back.crewReady, ['oow']);
  const plain = decodeSeats(wire(encodeSeats([{ ...seats[0], ready: false, crewReady: [] }])))[0];
  assert.ok(!plain.ready && !plain.crewReady);
  const raw = wire(encodeSeats(seats));
  assert.equal(decodeSeats({ ...raw, s: raw.s.map((r) => ({ ...r, cq: ['cook'] })) }), null, 'a ready role is one aboard');
});

test('ready: each station marks herself, the instructor sees how many are not; a place changed loses it', () => {
  const x = muster();
  const a = x.join('a', { name: 'SEA CAT' }), b = x.join('b', { name: 'GULF' });
  x.run(1);
  const h = x.join('h', { name: 'SEA CAT', crew: 'helm' });
  x.run(1);
  assert.equal(x.host.notReady(), 3, 'two masters and a helmsman; the instructor never counts');
  // The first ready mark is lost on the way: sent again until the roster shows it.
  let lost = 1;
  x.hub.drop = ({ type }) => type === MSG.ready && lost-- > 0;
  assert.ok(a.st.setReady(true));
  x.run(2);
  x.hub.drop = null;
  assert.equal(a.st.ready, true);
  assert.equal(a.st.readyAsked, null, 'the roster shows it: no more sent');
  assert.equal(x.row('SEA CAT').ready, true);
  assert.ok(h.st.setReady(true));
  x.run(0.5);
  assert.equal(h.st.ready, true, 'the helmsman\'s own mark, under her role');
  assert.deepEqual(x.row('SEA CAT').crewReady, ['helm']);
  assert.equal(x.host.notReady(), 1);
  assert.equal(b.st.ready, false);
  // She takes it back.
  a.st.setReady(false);
  x.run(0.5);
  assert.equal(a.st.ready, false);
  assert.equal(x.host.notReady(), 2);
  a.st.setReady(true); b.st.setReady(true);
  x.run(0.5);
  assert.equal(x.host.notReady(), 0);
  // A change of her place (her ship's type here) loses her ready mark; her helmsman's stays (her place is the same).
  assert.ok(a.st.repick({ ship: 'tanker', loading: 'loaded', name: 'SEA CAT' }));
  x.run(1);
  assert.equal(a.st.seat.ship, 'tanker');
  assert.equal(a.st.ready, false);
  assert.equal(h.st.ready, true);
  assert.equal(x.host.notReady(), 1);
  // Asked again for the same place: nothing changed, the mark stays.
  a.st.setReady(true); x.run(0.5);
  a.st.repick({ ship: 'tanker', loading: 'loaded', name: 'SEA CAT' }); x.run(1);
  assert.equal(a.st.ready, true);
  // The marks are the muster's: once the exercise is on, none.
  x.net = x.host.prepare();
  x.host.begin(createSession(istanbul, { seed: 41, ...OPTS, net: x.net }));
  x.hub.flush();
  assert.equal(x.host.notReady(), 0);
  assert.ok(!x.seats.some((r) => r.ready || r.crewReady), 'no ready marks on the run\'s roster');
});

test('a word in the muster: relayed to all under the station\'s name, the last kept, a missed one asked again', () => {
  const x = muster();
  const a = x.join('a', { name: 'SEA CAT' }), b = x.join('b', { name: 'GULF' });
  x.run(1);
  const o = x.join('o', { name: 'GULF', crew: 'oow' });
  x.run(1);
  assert.ok(a.st.chat('Morning all. <i>Ready</i> in two minutes.'));
  assert.ok(o.st.chat('OOW aboard'));
  x.run(0.2);
  assert.ok(x.host.chat('Start at ten past.'));
  x.run(0.5);
  const want = [
    { n: 1, from: 'SEA CAT', text: 'Morning all. <i>Ready</i> in two minutes.' },
    { n: 2, from: 'GULF, officer of the watch', text: 'OOW aboard' },
    { n: 3, from: 'Instructor', text: 'Start at ten past.' }
  ];
  for (const s of [a, b, o]) assert.deepEqual(s.st.muster.lines, want, s.id);
  assert.deepEqual(x.host.muster.lines, want);
  // A station joining later has every line kept.
  const c = x.join('c', { name: 'CAPE' });
  x.run(1);
  assert.deepEqual(c.st.muster.lines, want);
  // A line lost on the way to one station: the host's next word on the muster shows it missing; she asks.
  x.hub.drop = ({ to, type }) => to === 'b' && type === MSG.muster;
  x.host.chat('Lost to GULF');
  x.run(0.2);
  x.hub.drop = null;
  assert.equal(b.st.muster.lines.length, 3);
  x.run(MUSTER_GAP_S + 1);
  assert.equal(b.st.muster.lines.at(-1).text, 'Lost to GULF');
  // A station says no more than CHAT_BURST lines at once, then one each gap.
  for (let i = 0; i < CHAT_BURST + 3; i++) c.st.chat(`c ${i}`);
  x.run(0.2);
  assert.equal(x.host.muster.lines.filter((l) => l.from === 'CAPE').length, CHAT_BURST);
  // The last CHAT_KEEP lines are kept.
  for (let i = 0; i < CHAT_KEEP + 5; i++) x.host.chat(`line ${i}`);
  x.run(1);
  assert.equal(x.host.muster.lines.length, CHAT_KEEP);
  assert.equal(a.st.muster.lines.length, CHAT_KEEP);
  assert.equal(a.st.muster.lines.at(-1).text, `line ${CHAT_KEEP + 4}`);
  // A station with no place in the exercise, or a forged line from one: nothing said.
  const before = x.host.muster.lines.length;
  x.hub.forge('nobody', 'host', MSG.chat, encodeChat('Hello'));
  x.hub.forge('a', 'host', MSG.chat, { t: '\u0000\u0001' });
  x.run(0.2);
  assert.equal(x.host.muster.lines.at(-1).text, `line ${CHAT_KEEP + 4}`);
  assert.equal(x.host.muster.lines.length, before);
  // Not kept once the exercise starts: the run has its own radio.
  x.net = x.host.prepare();
  x.host.begin(createSession(istanbul, { seed: 41, ...OPTS, net: x.net }));
  x.hub.flush();
  assert.deepEqual(x.host.muster.lines, []);
  assert.equal(x.host.chat('Too late'), false);
});

test('the instructor\'s hand: a trainee moved to another place, and the places locked', () => {
  const x = muster();
  const a = x.join('a', { name: 'SEA CAT' }), b = x.join('b', { name: 'GULF' });
  x.run(1);
  const seatOf = (name) => x.row(name).seat;
  a.st.setReady(true); x.run(0.5);
  // Aboard GULF as her helmsman, chosen for her: her ship leaves the muster; she is told and loses her mark.
  assert.equal(x.host.moveStation(`${seatOf('SEA CAT')}:master`, { crew: 'helm', name: 'GULF' }), null);
  x.run(1);
  assert.equal(a.st.crew, 'helm');
  assert.equal(a.st.seat.name, 'GULF');
  assert.ok(!x.seats.some((r) => r.name === 'SEA CAT' && r.state === 'human'));
  assert.deepEqual(x.row('GULF').crew, ['helm']);
  assert.ok(a.notes.includes('The instructor has made you helmsman aboard GULF.'), a.notes.join(' | '));
  assert.equal(a.st.ready, false);
  // Her hello says the place she has now (a lost link's hello again gets her the same place, not another).
  a.st.repick({ crew: 'helm', name: 'GULF' });
  x.run(1);
  assert.equal(a.st.crew, 'helm');
  assert.equal(x.seats.filter((r) => r.state === 'human').length, 2, 'the instructor and GULF');
  // Back to a ship of her own, named for her.
  assert.equal(x.host.moveStation(`${seatOf('GULF')}:helm`, { ship: 'tanker', loading: 'ballast', name: 'NEW DAWN' }), null);
  x.run(1);
  assert.equal(a.st.crew, null);
  assert.equal(a.st.seat.name, 'NEW DAWN');
  assert.equal(a.st.seat.ship, 'tanker');
  // Not done: no such place, or her own ship's crew aboard.
  assert.match(x.host.moveStation(`${seatOf('GULF')}:master`, { crew: 'oow', name: 'NOWHERE' }), /not in this exercise/);
  assert.equal(x.host.moveStation('99:master', { name: 'X' }), 'That station is no longer in the muster.');
  // Locked: a trainee may not change places (her page says so, and the host refuses a forged ask).
  assert.ok(x.host.lock(true));
  x.run(0.5);
  assert.equal(b.st.muster.locked, true);
  assert.equal(b.st.repick({ ship: 'tanker', loading: 'loaded', name: 'GULF' }), false);
  assert.ok(b.notes.includes(LOCKED_TEXT));
  // (A station whose page did not hear of the lock, its word lost on the way: the host refuses her ask.)
  x.host.lock(false);
  x.run(0.5);
  x.hub.drop = ({ to, type }) => to === 'b' && type === MSG.muster;
  x.host.lock(true);
  x.run(0.2);
  assert.equal(b.st.muster.locked, false);
  b.notes.length = 0;
  assert.ok(b.st.repick({ ship: 'tanker', loading: 'loaded', name: 'GULF' }));
  x.run(1);
  x.hub.drop = null;
  assert.equal(b.st.seat.ship, 'ferry');
  assert.equal(b.st.picking, false, 'answered: her place as it was');
  assert.ok(b.notes.includes(LOCKED_TEXT), b.notes.join(' | '));
  // The instructor's hand is not held by the lock.
  assert.equal(x.host.moveStation(`${seatOf('GULF')}:master`, { ship: 'bulk', loading: 'loaded', name: 'GULF' }), null);
  x.run(0.5);
  assert.equal(b.st.seat.ship, 'bulk');
  // The lock she missed reaches her with the host's next word on the muster.
  x.run(MUSTER_GAP_S + 0.5);
  assert.equal(b.st.muster.locked, true);
  // Freed: her ask is heard again. A lost word on the lock is made good by the host's next.
  x.hub.drop = ({ type }) => type === MSG.muster;
  x.host.lock(false);
  x.run(0.5);
  x.hub.drop = null;
  assert.equal(b.st.muster.locked, true);
  x.run(MUSTER_GAP_S + 0.5);
  assert.equal(b.st.muster.locked, false);
  assert.ok(b.st.repick({ ship: 'ferry', loading: 'loaded', name: 'GULF' }));
  x.run(1);
  assert.equal(b.st.seat.ship, 'ferry');
});

test('sent out of the exercise: told why, back to her set-up, and kept out until the instructor lets her', async () => {
  const x = muster();
  const ka = keys(), ko = keys();
  const a = x.join('a', { name: 'SEA CAT', rejoin: ka.rejoin });
  x.run(1);
  const o = x.join('o', { name: 'SEA CAT', crew: 'oow', rejoin: ko.rejoin });
  const b = x.join('b', { name: 'GULF' });
  x.run(1);
  // Her helmsman's place first: one of a crew sent out alone.
  assert.equal(x.host.sendOut(`${x.row('SEA CAT').seat}:oow`), 'SEA CAT, officer of the watch');
  x.run(0.5);
  assert.equal(o.refused, OUT_TEXT);
  assert.ok(!x.row('SEA CAT').crew);
  // The master: her ship leaves the muster.
  assert.equal(x.host.sendOut(`${x.row('SEA CAT').seat}:master`), 'SEA CAT');
  x.run(0.5);
  assert.equal(a.refused, OUT_TEXT);
  assert.ok(!x.seats.some((r) => r.name === 'SEA CAT' && r.state === 'human'));
  assert.deepEqual(x.host.sentOut.map((s) => s.name), ['SEA CAT, officer of the watch', 'SEA CAT']);
  a.link.leave(); o.link.leave();
  x.hub.flush();
  // The same link again: told why, no place.
  const a2 = x.join('a', { name: 'SEA CAT' });
  x.run(1);
  assert.equal(a2.refused, OUT_TEXT);
  // A reload under another netplay name, proving her rejoin key: no place either (as master or crew).
  const a3 = x.join('a3', { name: 'SEA CAT', ...keys(ka.key) });
  await x.settle(() => a3.refused !== null);
  x.run(0.5);
  assert.equal(a3.refused, OUT_TEXT);
  const o2 = x.join('o2', { name: 'GULF', crew: 'oow', ...keys(ko.key) });
  await x.settle(() => o2.refused !== null);
  x.run(0.5);
  assert.equal(o2.refused, OUT_TEXT);
  assert.ok(!x.row('GULF').crew);
  // The instructor lets the master back: her link and her key have a place again.
  assert.ok(x.host.letBack(x.host.sentOut.find((s) => s.name === 'SEA CAT').id));
  a2.link.leave(); a3.link.leave();
  x.hub.flush();
  const a4 = x.join('a3', { name: 'SEA CAT', ...keys(ka.key) });
  await x.settle(() => !!a4.st.seat);
  x.run(1);
  assert.equal(a4.refused, null);
  assert.equal(a4.st.seat?.name, 'SEA CAT');
  // Others are not touched.
  assert.equal(b.refused, null);
  assert.equal(b.st.seat.name, 'GULF');
  // The officer of the watch is still out.
  o2.link.leave(); x.hub.flush();
  const o3 = x.join('o2', { name: 'GULF', crew: 'oow' });
  x.run(1);
  assert.equal(o3.refused, OUT_TEXT);
});

test('the open lobby list shows the exercise under the instructor\'s ship\'s name as it is now', () => {
  const x = muster();
  x.join('a', { name: 'SEA CAT' });
  x.run(1);
  const said = x.link.listing.said.length;
  // Another type, the same name: the list is not told again.
  assert.ok(x.host.setMine({ ship: 'tanker' }));
  assert.equal(x.link.listing.said.length, said);
  assert.ok(x.host.setMine({ name: 'BLUE STAR' }));
  assert.equal(x.host.listName, 'BLUE STAR');
  assert.equal(x.link.listing.name, 'BLUE STAR');
  assert.equal(x.link.listing.said.at(-1).name, 'BLUE STAR');
  // Long names are cut to what the list shows.
  x.host.setMine({ name: 'A VERY LONG SHIP NAME' });
  assert.equal(x.link.listing.name, 'A VERY LONG SHIP');
  // No listing (a local link, or taken off): nothing to tell, no harm.
  x.link.listing = null;
  assert.ok(x.host.setMine({ name: 'RED STAR' }));
  assert.equal(x.host.listName, 'RED STAR');
});
