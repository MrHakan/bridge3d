// The multiplayer exercise's life (M15c): a station that drops, comes back or joins late, the
// referee's last word, a run that ends, the host that goes, and the time warp the link allows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession, STEP, WARPS } from '../js/sim.js';
import { KN } from '../js/colreg/sim-core.js';
import { MSG, encodeCmd, decodeCmd, encodeOwn, encodeShips, encodeSnap, MAX_SHIPS, decodeShips, seatId, NET_VERSION } from '../js/net/codec.js';
import { createNetHost, createNetStation, rejoinKeys, sha256Hex, HOST_GONE_S, MAX_WARP, QUIET_S, FIRST_REPORT_S, RELINK_S } from '../js/net/session.js';
import { createSeats } from '../js/net/seats.js';
import { createWorld, BOT_MAX_KN, START_SPACING_M } from '../js/net/world.js';
import { createClock } from '../js/net/clock.js';
import { createRemoteTraffic, STALE_S } from '../js/net/mirror.js';
import { createHub } from './helpers/fake-net.mjs';
import { assess } from '../js/exercise.js';
import { roomCode, inviteLink, netplayUrl, loadNetplay, listRoom, NETPLAY_VERSION } from '../js/net/link.js';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const istanbul = load('istanbul');
const wire = (m) => JSON.parse(JSON.stringify(m));
const OPTS = { density: 'moderate', visibility: 'clear', sea: 'moderate', precip: 'none', ais: 'required', daylight: 'day', mode: 'training', drill: 1 };
const gap = (a, b) => Math.hypot(a.e - b.e, a.n - b.n);
const settle = () => new Promise((r) => setTimeout(r, 0));
/**
 * Delivers the queue and lets the host's hashing (WebCrypto, async) finish, until `done()`: one turn of
 * the event loop was not always enough on a busy CI runner.
 */
async function settleUntil(x, done, tries = 200) {
  for (let i = 0; i < tries && !done(); i++) { x.hub.flush(); await settle(); }
  x.hub.flush();
}
/** A tab's sessionStorage. */
const tabStore = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) }; };

/** An exercise: the host and its stations, run frame by frame over the in-memory netplay. */
function exercise({ kind = 'peer', seed = 21, rows = ['safe'] } = {}) {
  const hub = createHub({ kind });
  const hostLink = hub.host();
  const x = { hub, hostLink, seed, ms: 0, stations: [], notes: [] };
  const host = x.host = createNetHost(hostLink, { area: istanbul, areaId: 'istanbul', seed, opts: OPTS, me: { ship: 'container', loading: 'loaded', name: 'Instructor' }, now: () => x.ms });
  const notes = x.notes;
  host.on('note', (t) => notes.push(t));
  // (`rate`: her machine's clock against the host's.)
  x.join = (id, me = {}, { rate = 1 } = {}) => {
    const link = hub.guest(id);
    const st = createNetStation(link, { ship: 'ferry', loading: 'loaded', name: id, ...me }, { now: () => x.ms * rate });
    const s = { id, link, st, rate, start: null, session: null, events: [] };
    st.on('start', (v) => { s.start = v; });
    for (const t of ['refused', 'ended', 'down', 'note']) st.on(t, (v) => s.events.push([t, v]));
    x.stations.push(s);
    st.tick(0.1, x.ms);
    return s;
  };
  /** Makes a station's session once it was told to start (as the page does). */
  x.attach = (s) => {
    if (s.session || !s.start) return;
    s.session = createSession(istanbul, { seed: s.start.setup.seed, ...s.start.setup.opts, net: s.start.net });
    // (Her debrief's summary as the page gives it: its safety row hers, or the rows asked for.)
    s.st.attach(s.session, { summary: () => ({ time: s.session.time, distance: 0, closest: null, minUkc: null, rows: assess(s.session).filter((r) => rows.includes(r.id)) }) });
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
      for (const s of x.stations) { s.st.tick(dt, x.ms * s.rate); x.attach(s); }
      hub.flush();
    }
  };
  return x;
}

test('net life: a station that goes quiet leaves her ship to the host, who keeps her going (on a lane, with its flow)', () => {
  const x = exercise();
  const a = x.join('g0');
  x.begin();
  a.session.setTelegraph(3);
  x.run(20);
  const seat = a.st.seat;
  a.link.leave();
  x.stations.splice(x.stations.indexOf(a), 1);
  x.hub.flush();
  assert.equal(x.host.seats.get(seat.seat).state, 'bot');
  assert.ok(x.notes.some((t) => /host steers her/.test(t)), 'the instructor is told');
  const ship = x.host.world.shipOf(seat.seat);
  const from = { e: ship.e, n: ship.n };
  x.run(60);
  assert.ok(gap(ship, from) > 25, 'she made way under the host');
  if (ship.mode === 'route') assert.ok(ship.speed <= BOT_MAX_KN * KN + 1e-9, 'at no more than the bot\'s speed');
  // On the wire she is still her seat's ship, never one of the traffic's.
  const snap = wire(x.host.world.snapshot(1, 1, false));
  assert.ok(snap.h.some((r) => r[0] === seat.id));
  assert.ok(!snap.a.some((r) => r[0] === ship.id));
});

test('net life: back after a reload, a trainee proves her rejoin key and has her own ship again, where the host has her', async () => {
  const x = exercise();
  const store = tabStore();
  const a = x.join('g0', await rejoinKeys('ROOM', store));
  x.begin();
  a.session.setTelegraph(3);
  x.run(20);
  const seat = a.st.seat;
  assert.match(store.getItem('bridge3d.rejoin.ROOM'), /^[0-9a-f]{32}$/, 'her key kept in the tab once seated');
  assert.equal(x.host.seats.get(seat.seat).rejoinHash, await sha256Hex(store.getItem('bridge3d.rejoin.ROOM')), 'the host holds only its hash');
  // The page reloads: a new link, while the old one has not yet gone quiet.
  a.st.close();
  x.stations.splice(x.stations.indexOf(a), 1);
  x.run(3);
  const b = x.join('g0-again', await rejoinKeys('ROOM', store));
  assert.ok(b.st && store.getItem('bridge3d.rejoin.ROOM'), 'the old key stays until she is seated');
  await settleUntil(x, () => b.st.seat);
  assert.equal(b.st.seat?.seat, seat.seat, 'her own seat');
  assert.equal(x.host.seats.get(seat.seat).peer, 'g0-again');
  x.attach(b);
  assert.ok(b.session, 'her session made');
  const onHost = x.host.world.shipOf(seat.seat);
  assert.ok(gap(b.session.own, onHost) < 5, 'and her ship where the host had her');
  assert.ok(b.session.record.events.some((e) => /Taken over from the host/.test(e.text)), 'noted in her record');
  // (Counted: her voyage log breaks her track there, however short the jump.)
  assert.equal(b.session.adopted, 1);
  x.run(10);
  assert.ok(gap(b.session.own, onHost) < 30, 'her reports taken again (the referee started afresh)');
  assert.equal(onHost.net.strikes, 0);
  // The old link going quiet now changes nothing.
  x.hostLink.emit('player-leave', { id: 'g0' });
  assert.equal(x.host.seats.get(seat.seat).state, 'human');
  // A key she never had gets her a seat of her own, not this one.
  const c = x.join('g9', { rejoin: await sha256Hex('f'.repeat(32)), proof: 'e'.repeat(32) });
  await settleUntil(x, () => c.st.seat);
  assert.notEqual(c.st.seat?.seat, seat.seat);
});

test('net life: the same link back after netplay took her for gone is handed her ship as the host has it', () => {
  const x = exercise();
  const a = x.join('g0');
  x.begin();
  a.session.setTelegraph(3);
  x.run(10);
  const seat = a.st.seat.seat;
  x.hostLink.emit('player-leave', { id: 'g0' });   // six seconds of silence, her link alive
  assert.equal(x.host.seats.get(seat).state, 'bot');
  const ship = x.host.world.shipOf(seat);
  ship.e += 40;                                     // the host's bot and her station part ways
  x.run(3);
  assert.equal(x.host.seats.get(seat).state, 'human', 'hers again from her next report');
  assert.ok(a.events.some(([t]) => t === 'note'), 'her station is told');
  assert.ok(gap(a.session.own, ship) < 30, 'her station took the host\'s pose');
});

test('net life: in the run, a station the host\'s netplay roster no longer lists says hello on the link again, at most once every RELINK_S', () => {
  const x = exercise();
  const a = x.join('g0');
  x.begin();
  a.session.setTelegraph(3);
  x.run(5);
  let relinks = 0;
  a.link.announceProfile = () => { relinks++; };
  a.link.players = [{ id: 'host', host: true }, { id: 'g0', me: true }];
  x.run(10);
  assert.equal(relinks, 0, 'not while the roster lists her');
  // The host's netplay lets her go (its silence watch, her tab busy too long): she runs on.
  a.link.players = [{ id: 'host', host: true }];
  x.run(4 * RELINK_S + 0.5);
  assert.ok(relinks >= 4 && relinks <= 5, `once every RELINK_S (${relinks})`);
  assert.ok(a.session && !a.session.result, 'her run goes on');
  // Seated on the link again: no more of it.
  a.link.players = [{ id: 'host', host: true }, { id: 'g0', me: true }];
  const had = relinks;
  x.run(3 * RELINK_S);
  assert.equal(relinks, had);
});

test('net life: a first-time station that is not on the host\'s link takes no seat, until netplay seats her (then at once)', () => {
  const x = exercise();
  const b = x.join('g1');
  x.begin();
  x.run(3);
  assert.ok(b.session, 'a station on the link has her run');
  // Netplay's room: the host and g1. g0 is not in it (its silence watch let her go before she ever had a seat).
  x.hostLink.players = [{ id: 'host', host: true }, { id: 'g1' }];
  const a = x.join('g0');
  x.run(3 * RELINK_S);
  assert.equal(x.host.seats.byPeer('g0'), null, 'no seat for a peer netplay does not have');
  assert.equal(a.st.seat, null);
  assert.equal(x.host.seats.public().length, 2);
  // Netplay seats her: her last hello is answered now, not on her next one.
  x.hostLink.players.push({ id: 'g0' });
  x.hostLink.emit('player-join', { id: 'g0', name: 'g0' });
  x.hub.flush();
  assert.equal(x.host.seats.byPeer('g0')?.state, 'human', 'seated');
  assert.ok(a.st.seat, 'and told so');
  x.run(3);
  assert.ok(a.session, 'her run under way');
});

test('net life: a newcomer to a full exercise takes the ship the host has steered longest; the referee\'s refusals bar a peer', () => {
  const seats = createSeats({ seed: 3, max: 3 });
  seats.claim('host', { name: 'Instructor' }, 'instructor');
  const a = seats.claim('a'), b = seats.claim('b');
  assert.equal(seats.claim('c'), null, 'full');
  seats.release('b');
  seats.release('a');
  const c = seats.claim('c', { name: 'Late' });
  assert.equal(c, b, 'the longest under the host');
  assert.equal(c.peer, 'c');
  assert.equal(c.name, b.name, 'under her seat\'s identity');
  assert.equal(seats.claim('a'), a, 'a dropped link back: her own seat');
  assert.equal(seats.byPeer(null), null);
  seats.release('a', { refused: true });
  assert.equal(seats.claim('a'), null, 'refused: no seat again');
  assert.ok(seats.barred('a'));
});

test('net life: ten reports beyond her ship take it from her station; her run ends there, and she gets no other', async () => {
  const x = exercise();
  const a = x.join('g0');
  x.begin();
  x.run(5);
  const seat = a.st.seat.seat;
  const own = a.session.own;
  for (let i = 0; i < 10; i++) {
    x.hub.forge('g0', 'host', MSG.own, wire(encodeOwn({ n: 1000 + i, k: Math.round(x.hs.time / STEP), own: { ...own, e: own.e + 5000 }, steerMode: 'hand', setHeading: 0 })));
    x.hub.flush();
  }
  assert.equal(x.host.seats.get(seat).state, 'bot');
  assert.equal(a.session.result?.kind, 'ended', 'her run is over');
  assert.ok(a.events.some(([t, v]) => t === 'ended' && /beyond/.test(v)));
  // A fresh hello from the same link is refused.
  x.hub.forge('g0', 'host', MSG.hello, { v: NET_VERSION, ship: 'ferry', loading: 'loaded', name: 'again' });
  let said = null;
  const off = a.link.on(MSG.cmd, (d) => { said = decodeCmd(d); });
  x.hub.flush();
  off();
  assert.equal(said?.kind, 'off');
});

test('net life: a run that ends is out for everyone (her ship stopped, not under command); others run on', () => {
  const x = exercise();
  const a = x.join('g0'), b = x.join('g1');
  x.begin();
  a.session.setTelegraph(3); b.session.setTelegraph(3);
  x.run(10);
  a.session.end('Test: her run is over.');
  x.run(2);
  const seat = a.st.seat.seat;
  assert.equal(x.host.seats.get(seat).state, 'out');
  const ship = x.host.world.shipOf(seat);
  assert.equal(ship.status, 'nuc');
  const at = { e: ship.e, n: ship.n };
  x.run(10);
  assert.ok(gap(ship, at) < 1, 'she lies where she ended');
  assert.equal(b.session.result, null, 'the other trainee runs on');
  assert.equal(b.st.mirror.byId(a.st.seat.id)?.status, 'nuc', 'and sees her not under command');
});

test('net life: the host ends the exercise, or goes quiet for long enough: each station\'s run is over', () => {
  const x = exercise();
  const a = x.join('g0'), b = x.join('g1');
  x.begin();
  x.run(3);
  x.host.close();
  x.hub.flush();
  assert.equal(a.session.result?.kind, 'ended');
  assert.match(a.session.result.text, /ended the exercise/);

  const y = exercise();
  const c = y.join('g0');
  y.begin();
  y.run(3);
  c.link.emit('net:down', 'the host went quiet');
  y.run(10);
  c.link.emit('net:up');
  y.run(HOST_GONE_S);
  assert.equal(c.session.result, null, 'back in time: runs on');
  c.link.emit('net:down', 'the host went quiet');
  for (let t = 0; t < HOST_GONE_S + 1; t += 0.5) { y.ms += 500; c.st.tick(0.5, y.ms); }
  assert.equal(c.session.result?.kind, 'ended');
  assert.ok(b.session.result, 'and the first exercise\'s second station too');
});

test('net life: a trainee who joins under way starts clear of every ship, on the host\'s clock', () => {
  const x = exercise();
  const a = x.join('g0');
  x.begin();
  a.session.setTelegraph(3);
  x.hs.setTelegraph(3);
  x.run(30);
  const late = x.join('late');
  x.run(5);
  assert.ok(late.session, 'her run started');
  const t0 = late.start.net.t0;
  assert.ok(t0 > 25, `at the host's time (${t0})`);
  assert.ok(Math.abs(late.session.time + late.st.clock.offset - x.hs.time) <= 1 + STEP, 'and keeps it');
  // Her GMDSS sets' clocks read the exercise's UTC, as the host's do.
  for (const k of ['satc', 'navtex', 'dsc']) assert.ok(Math.abs(late.session[k].utc() - x.hs[k].utc()) <= 1 + STEP, `${k}: ${late.session[k].utc()} / ${x.hs[k].utc()}`);
  const seat = late.st.seat;
  const others = [x.hs.own, x.host.world.shipOf(a.st.seat.seat)];
  for (const o of others) assert.ok(gap(seat.start, o) >= START_SPACING_M - 1, 'clear of the others');
});

test('net life: through the relays the time warp goes to ×4 at most; direct, ×8', () => {
  for (const [kind, max] of [['relay', MAX_WARP.relays], ['peer', MAX_WARP.direct]]) {
    const x = exercise({ kind });
    x.join('g0');
    x.begin();
    x.hs.setWarp(WARPS.length - 1);
    x.run(1);
    assert.equal(WARPS[x.hs.warpIndex], max, kind);
    assert.equal(WARPS[x.host.maxWarp()], max);
  }
});

test('net life: a vessel that weighs anchor goes to the stations as gone and added again; a list ship never placed goes stale', () => {
  const seats = createSeats({ seed: 5 });
  const world = createWorld({ area: istanbul, seed: 5, density: 'heavy', seats });
  const still = world.traffic.ships.find((s) => s.mode === 'anchored' || s.mode === 'moored');
  assert.ok(still, 'a vessel at anchor or moored in the area');
  world.shipsDelta();
  still.mode = 'route';
  const d = decodeShips(wire(world.shipsDelta()));
  assert.ok(d.del.includes(still.id) && d.add.some((s) => s.id === still.id), 'del and add in one');
  assert.equal(d.add.find((s) => s.id === still.id).mode, 'route');
  assert.equal(world.shipsDelta(), null, 'once');

  const m = createRemoteTraffic({ selfId: -10 });
  m.applyShips(decodeShips(wire(encodeShips({ r: 0, full: true, add: [{ ...still, id: 77, mode: 'route' }] }))));
  assert.ok(m.byId(77));
  for (let t = 0; t <= STALE_S + 1; t += 1) { m.step(1); m.applySnap({ humans: [], ai: [] }, m.time); }
  assert.equal(m.byId(77), undefined, 'listed and never placed: gone after STALE_S');
});

test('net life: the clock is not pulled back by a late snapshot, and sees a pause at the same step', () => {
  const c = createClock({ t0: 10 });
  assert.equal(c.offset, 10);
  c.onSnap(100, 1, false, 0);                       // host at step 100 at 0 ms
  const before = c.target(1000);
  assert.ok(Math.abs(before - (100 * STEP + 1 - 10)) < 1e-9, 'run on a second (the lead)');
  c.onSnap(101, 1, false, 900);                    // a late snapshot: the host was predicted further on
  assert.ok(c.target(1000) >= before - 1e-9, 'not pulled back');
  assert.equal(c.onSnap(101, 1, false, 950), null, 'a duplicate');
  assert.notEqual(c.onSnap(101, 1, true, 1000), null, 'the host paused at the same step');
  assert.ok(c.paused);
  const t = c.target(1000);
  assert.equal(c.target(5000), t, 'and the clock holds');
  assert.equal(createClock({ lead: 2 }).lead, 2);
});

test('net codec: the host\'s take carries her state; too many ships are counted, never cut in silence', () => {
  const state = { k: 1200, e: 1234.56, n: -987.6, heading: 359.95, speed: 5.1234, rot: 0.01234, drift: [0.1, -0.2], telegraph: 3 };
  const c = decodeCmd(wire(encodeCmd({ kind: 'take', text: 'You have the con.', state })));
  assert.equal(c.kind, 'take');
  assert.equal(c.state.k, 1200);
  assert.ok(Math.abs(c.state.e - 1234.56) < 0.1 && Math.abs(c.state.n + 987.6) < 0.1);
  assert.equal(c.state.telegraph, 3);
  assert.equal(decodeCmd({ kind: 'take', text: '', state: [1, 2] }), null, 'a short state');
  assert.equal(decodeCmd({ kind: 'take', text: '' }), null, 'no state');
  const ship = { id: 5, e: 0, n: 0, heading: 0, speed: 0, rot: 0, drift: [0, 0], status: 'underway' };
  const snap = encodeSnap({ k: 1, w: 1, p: false, ai: Array.from({ length: MAX_SHIPS + 3 }, (_, i) => ({ ...ship, id: i + 1 })) });
  assert.equal(snap.a.length, MAX_SHIPS);
  assert.equal(snap.cut, 3);
  assert.equal(JSON.stringify(snap).includes('cut'), false, 'not on the wire');
  assert.equal(seatId(0), -10);
});

test('net clock: a station\'s drawn time (time + acc) rises every frame, as the host\'s does', () => {
  const c = createClock();
  const ss = { time: 0, acc: 0, result: null, step(dt) { this.time += dt; } };
  let ms = 0, last = -1, still = 0;
  for (let f = 0; f < 600; f++) {
    if (f % 15 === 0) c.onSnap(Math.round((ms / 1000 + 1) / STEP), 1, false, ms);
    c.drive(ss, ms);
    assert.ok(ss.acc >= 0 && ss.acc < STEP + 1e-9);
    const drawn = ss.time + ss.acc;
    if (f > 30 && drawn <= last + 1e-9) still++;
    last = drawn;
    ms += 1000 / 60;
  }
  assert.equal(still, 0, 'never stands still at 60 fps');
});

test('net link: room codes, invite links, where netplay is, and a netplay of another version', async () => {
  assert.equal(roomCode(' ab-c 1 2x '), 'ABC12');
  assert.equal(roomCode(null), '');
  const loc = new URL('https://mrhakan.github.io/bridge3d/?area=istanbul#x');
  assert.equal(inviteLink('ab12', 'auto', loc), 'https://mrhakan.github.io/bridge3d/?play=join&room=AB12');
  assert.equal(inviteLink('ab12', 'local', loc), 'https://mrhakan.github.io/bridge3d/?play=join&room=AB12&net=local');
  assert.equal(netplayUrl('https://mrhakan.github.io/bridge3d/'), 'https://mrhakan.github.io/games/netplay.js');
  const was = globalThis.Netplay;
  try {
    globalThis.Netplay = { VERSION: NETPLAY_VERSION + 1, host() {}, join() {} };
    await assert.rejects(loadNetplay('x'), /reload the page/);
  } finally { globalThis.Netplay = was; }
});

test('net link: an exercise on the site\'s open lobby list: its area and the host\'s name, while it musters (a shared sea\'s while it runs)', async () => {
  const was = globalThis.Netplay;
  const calls = [];
  const L = { announce(s, opts) { calls.push({ options: { ...s.gameOptions }, opts }); return (s.listing = { stop() { s.listing = null; } }); } };
  let lobbies = () => Promise.resolve(L);
  const link = (o = {}) => ({ isHost: true, alive: true, state: 'lobby', gameOptions: {}, listing: null, ...o });
  try {
    globalThis.Netplay = { VERSION: NETPLAY_VERSION, host() {}, join() {}, loadLobbies: () => lobbies() };
    const l = link();
    const listing = await listRoom(l, { area: 'canakkale', name: 'Capt Demo' });
    assert.equal(listing, l.listing);
    assert.deepEqual(calls, [{ options: { area: 'canakkale' }, opts: { name: 'Capt Demo', keepFull: false, running: false } }]);
    // A shared sea's stays on the list full, and shows it under way.
    await listRoom(link(), { area: 'med', name: 'Capt Demo', keepFull: true, running: true });
    assert.deepEqual(calls[1], { options: { area: 'med' }, opts: { name: 'Capt Demo', keepFull: true, running: true } });
    // A room that is not (or no longer) a host's open lobby is not listed.
    for (const o of [{ isHost: false }, { alive: false }, { state: 'game' }]) assert.equal(await listRoom(link(o), { area: 'istanbul' }), null);
    assert.equal(calls.length, 2);
    lobbies = () => Promise.reject(new Error('the open lobby list did not load'));
    await assert.rejects(listRoom(link(), {}), /^Error: The open lobby list could not be reached: The open lobby list did not load\.$/);
  } finally { globalThis.Netplay = was; }
});

test('net life: a station silent for QUIET_S is gone, whatever netplay says; one just handed her ship has longer', () => {
  const x = exercise();
  const a = x.join('g0'), b = x.join('g1');
  x.begin();
  a.session.setTelegraph(3);
  x.run(10);
  const seat = a.st.seat.seat;
  // Netplay takes her for gone and says so once; her reports seat her again, and then her tab closes:
  // netplay has no more to say of her.
  x.hostLink.emit('player-leave', { id: 'g0' });
  x.run(3);
  assert.equal(x.host.seats.get(seat).state, 'human', 'hers again');
  x.stations.splice(x.stations.indexOf(a), 1);
  x.run(QUIET_S - 2, 0.25);
  assert.equal(x.host.seats.get(seat).state, 'human', 'not before QUIET_S');
  x.run(4, 0.25);
  assert.equal(x.host.seats.get(seat).state, 'bot', 'the host steers her');
  assert.ok(x.notes.some((t) => /gone quiet/.test(t)));
  // A station whose chart is still loading has not reported yet: she has FIRST_REPORT_S.
  const c = x.join('g2');
  x.stations.splice(x.stations.indexOf(c), 1);   // seated, never attached, never reports
  x.run(QUIET_S + 4, 0.25);
  const cs = x.host.seats.byPeer('g2');
  assert.equal(cs?.state, 'human', 'still hers while her chart loads');
  x.run(FIRST_REPORT_S - QUIET_S, 0.5);
  assert.equal(cs.state, 'bot', 'gone after FIRST_REPORT_S');
  assert.equal(x.host.seats.get(b.st.seat.seat).state, 'human', 'a station that reports stays');
});

test('net life: a station netplay took for gone in the muster is seated again (by the roster, or by asking for the set-up)', () => {
  const x = exercise();
  const a = x.join('g0'), b = x.join('g1');
  x.hub.flush();
  assert.ok(a.st.seat);
  const tick = (s) => { for (let i = 0; i < 2 * s; i++) { x.ms += 500; for (const st of x.stations) st.st.tick(0.5, x.ms); x.hub.flush(); } };
  // The roster that shows her seat free reaches her: she says hello again and has a seat.
  x.hostLink.emit('player-leave', { id: 'g1' });
  x.hub.flush();
  assert.equal(b.st.seat, null, 'no seat for her now');
  tick(5);
  assert.equal(x.host.seats.byPeer('g1')?.state, 'human', 'seated again');
  assert.ok(b.st.seat);
  // The roster is lost: she keeps her old seat until the snapshots show her an exercise with no ship of
  // hers, asks for the set-up, is told she has no seat, and joins as a late comer.
  const send = x.hostLink.send;
  x.hostLink.send = (t, d, to) => { if (t !== MSG.seats) send(t, d, to); };
  x.hostLink.emit('player-leave', { id: 'g0' });
  x.hub.flush();
  x.hostLink.send = send;
  assert.ok(a.st.seat, 'she still thinks she has her seat');
  x.begin();
  x.run(8);
  assert.ok(a.session, 'her run under way');
  assert.equal(x.host.seats.byPeer('g0')?.state, 'human');
  assert.equal(a.st.seat.seat, x.host.seats.byPeer('g0').seat);
});

test('net life: a host gone quiet in the muster ends the wait; snapshots coming in mean it is not gone', () => {
  const x = exercise();
  const a = x.join('g0');
  x.hub.flush();
  a.link.emit('net:down', 'the host went quiet');
  for (let i = 0; i < HOST_GONE_S + 2; i++) { x.ms += 1000; a.st.tick(1, x.ms); }
  assert.ok(a.events.some(([t]) => t === 'refused'), 'told, and back to the set-up');
  assert.ok(a.st.closed);
  // In the run, a snapshot after one net:down clears it.
  const y = exercise();
  const b = y.join('g0');
  y.begin();
  y.run(2);
  b.link.emit('net:down', 'a hiccup');
  y.run(HOST_GONE_S + 5, 0.25);
  assert.ok(!b.session.result, 'her run goes on');
});

test('net life: a take that was lost is sent again when her reports show she never had it, not counted against her', () => {
  const x = exercise();
  const a = x.join('g0');
  x.begin();
  a.session.setTelegraph(3);
  x.run(10);
  const seat = a.st.seat.seat;
  x.hostLink.emit('player-leave', { id: 'g0' });
  const ship = x.host.world.shipOf(seat);
  const h = ship.heading * Math.PI / 180;
  ship.e += Math.sin(h) * 800; ship.n += Math.cos(h) * 800;   // the host's bot far from where her station has her
  const send = x.hostLink.send;
  let takes = 0;
  x.hostLink.send = (t, d, to) => { if (t === MSG.cmd && d.kind === 'take' && takes++ === 0) return; send(t, d, to); };
  x.run(6);
  x.hostLink.send = send;
  assert.ok(takes >= 2, 'the take lost once and sent again');
  assert.equal(x.host.seats.get(seat).state, 'human');
  assert.equal(ship.net.strikes, 0, 'no strikes for it');
  assert.ok(gap(a.session.own, ship) < 30, 'her station has the host\'s ship');
  assert.ok(!a.session.result);
});

test('net life: a peer the referee barred does not get round it with a reload', () => {
  const seats = createSeats({ seed: 3 });
  seats.claim('host', { name: 'Instructor' }, 'instructor');
  seats.claim('a', { rejoinHash: 'h1' });
  seats.release('a', { refused: true });
  assert.equal(seats.rejoin('a2', 'h1', 'h2'), null);
  assert.ok(seats.barred('a2'), 'her new link is barred too');
  assert.equal(seats.claim('a2'), null);
});

test('net life: a station quiet as her run ends, her seat released, then back with her result: her seat hers again and read out with it', () => {
  const x = exercise();
  const a = x.join('g0');
  const told = [];
  x.host.on('debrief', (d) => told.push(d));
  x.begin();
  a.session.setTelegraph(3);
  x.run(5);
  const seat = a.st.seat;
  // Her link down across her arrival: her run ends by her passage made, the host takes her for gone.
  x.hub.drop = (m) => m.to === 'g0' || m.from === 'g0';
  a.session.scenario.done = (o) => o === a.session.own;
  x.run(12);
  assert.equal(a.session.result?.passage, true, a.session.result?.text);
  assert.equal(x.host.seats.get(seat.seat).state, 'bot');
  assert.equal(told.length, 0);
  // Her link back: her result again, and it is taken.
  x.hub.drop = null;
  x.run(8);
  assert.equal(a.session.result?.passage, true, a.session.result?.text);
  assert.equal(x.host.seats.get(seat.seat).state, 'out');
  assert.equal(x.host.seats.get(seat.seat).peer, 'g0');
  assert.equal(told.length, 1);
  assert.equal(told[0].seat, seat.seat);
  assert.equal(told[0].result.passage, true);
});

for (const away of [false, true]) {
  test(`net life: her debrief lost${away ? ' across a link down, her ship released to the host' : ''}, then the host's own verdict puts her out: she sends it until the roster says the host has it`, () => {
    const x = exercise();
    const a = x.join('g0');
    const told = [];
    x.host.on('debrief', (d) => told.push(d));
    x.begin();
    a.session.setTelegraph(3);
    x.run(5);
    const seat = a.st.seat;
    // Her first debrief lost (or all she sends, her link down).
    let lost = 0;
    x.hub.drop = (m) => (away ? m.to === 'g0' || m.from === 'g0' : m.from === 'g0' && m.type === 'b3d:debrief' && lost++ === 0);
    a.session.scenario.done = (o) => o === a.session.own;
    x.run(away ? 12 : 0.5);
    assert.equal(a.session.result?.passage, true, a.session.result?.text);
    if (away) assert.equal(x.host.seats.get(seat.seat).state, 'bot');
    // The host's own verdict on her ship (a collision in its world): out, no debrief of hers yet.
    const hits = x.host.world.collisions;
    let once = true;
    x.host.world.collisions = () => (once ? ((once = false), [{ seat: seat.seat, with: 'x', text: 'Collision.' }]) : hits.call(x.host.world));
    x.run(1);
    assert.equal(x.host.seats.get(seat.seat).state, 'out');
    assert.equal(told.length, 0);
    x.hub.drop = null;
    x.run(8);
    assert.equal(told.length, 1);
    assert.equal(told[0].result.passage, true);
    assert.equal(a.st.seat.debriefed, true);
    assert.equal(x.host.seats.get(seat.seat).peer, 'g0');
  });
}

test('net life: a link down both ways till she takes the host for gone: her own end of it does not put her kept ship out', () => {
  const x = exercise();
  const a = x.join('g0');
  const told = [];
  x.host.on('debrief', (d) => told.push(d));
  x.begin();
  a.session.setTelegraph(3);
  x.run(5);
  const seat = a.st.seat;
  x.hub.drop = (m) => m.to === 'g0' || m.from === 'g0';
  x.run(HOST_GONE_S + 5);
  assert.equal(a.session.result?.kind, 'ended', a.session.result?.text);
  assert.equal(x.host.seats.get(seat.seat).state, 'bot');
  x.hub.drop = null;
  x.run(8);
  assert.equal(told.length, 0);
  assert.equal(x.host.seats.get(seat.seat).state, 'bot', 'kept for her to come back to');
});

for (const gone of [false, true]) {
  test(`net life: her ship out by the host's verdict while her link was down${gone ? ' till she took the host for gone' : ''}, her link back: she hears it and the host has her debrief`, () => {
    const x = exercise();
    const a = x.join('g0');
    const told = [];
    x.host.on('debrief', (d) => told.push(d));
    x.begin();
    a.session.setTelegraph(3);
    x.run(5);
    const seat = a.st.seat;
    x.hub.drop = (m) => m.to === 'g0' || m.from === 'g0';
    x.run(10);
    assert.equal(x.host.seats.get(seat.seat).state, 'bot');
    // The host's own verdict on her ship, while she is away.
    const hits = x.host.world.collisions;
    let once = true;
    x.host.world.collisions = () => (once ? ((once = false), [{ seat: seat.seat, with: 1, text: 'Collision.' }]) : hits.call(x.host.world));
    x.run(gone ? HOST_GONE_S : 2);
    assert.equal(x.host.seats.get(seat.seat).state, 'out');
    assert.equal(a.session.result?.kind === 'ended', gone, a.session.result?.text);
    x.hub.drop = null;
    // (Her result at once on the host's first word after the silence, ended by her or by him.)
    x.run(6);
    assert.ok(a.session.result, 'her run over');
    assert.equal(told.length, gone ? 2 : 1, 'gone: the host\'s, then hers graded on his verdict');
    assert.equal(a.st.seat.debriefed, true);
  });
}

test('net life: a debrief the host never says it has is sent again less and less often', () => {
  const x = exercise();
  const a = x.join('g0');
  x.begin();
  a.session.setTelegraph(3);
  x.run(5);
  let sent = 0;
  x.hub.drop = (m) => { if (m.from === 'g0' && m.type === 'b3d:debrief') sent++; return m.to === 'g0' || m.from === 'g0'; };
  a.session.scenario.done = (o) => o === a.session.own;
  x.run(120);
  assert.ok(a.session.result);
  // 3, 6, 12, 24 s, then every 24 s: 7 in two minutes (every 3 s would be 40).
  assert.ok(sent >= 5 && sent <= 8, String(sent));
});

test('net life: the exercise ended while her link was down and her ship out: its end and the roster lost, the end told her again, her debrief the host\'s', () => {
  const x = exercise();
  const a = x.join('g0');
  const told = [];
  x.host.on('debrief', (d) => told.push(d));
  x.begin();
  a.session.setTelegraph(3);
  x.run(5);
  const seat = a.st.seat;
  x.hub.drop = (m) => m.to === 'g0' || m.from === 'g0';
  x.run(10);
  const hits = x.host.world.collisions;
  let once = true;
  x.host.world.collisions = () => (once ? ((once = false), [{ seat: seat.seat, with: 1, text: 'Collision.' }]) : hits.call(x.host.world));
  x.run(2);
  assert.equal(x.host.seats.get(seat.seat).state, 'out');
  assert.ok(x.host.end());
  // The end lost too, and her link back; the first roster to her lost.
  x.hub.flush();
  let lost = 0;
  x.hub.drop = (m) => m.to === 'g0' && m.type === 'b3d:seats' && lost++ === 0;
  x.run(10);
  assert.ok(lost >= 1);
  // Her run ended by the host's verdict on her, not by the exercise's end.
  assert.equal(a.session.result?.kind, 'collision');
  assert.equal(told.length, 1);
  assert.equal(told[0].result.kind, 'collision');
});

test('net life: her ship out by the host\'s verdict in a short outage, the roster that said so lost: told her again, her run ends and her debrief is the host\'s', () => {
  const x = exercise();
  const a = x.join('g0');
  const told = [];
  x.host.on('debrief', (d) => told.push(d));
  x.begin();
  a.session.setTelegraph(3);
  x.run(5);
  const seat = a.st.seat;
  // A few seconds with nothing from the host reaching her (her reports reach him: her seat stays hers).
  x.hub.drop = (m) => m.to === 'g0';
  const hits = x.host.world.collisions;
  let once = true;
  x.host.world.collisions = () => (once ? ((once = false), [{ seat: seat.seat, with: 1, text: 'Collision.' }]) : hits.call(x.host.world));
  x.run(3);
  assert.equal(x.host.seats.get(seat.seat).state, 'out');
  assert.equal(x.host.seats.get(seat.seat).peer, 'g0', 'her seat still hers');
  assert.equal(a.session.result, null);
  x.hub.drop = null;
  x.run(10);
  // Her run ended by the host's verdict, as it is without the outage: the collision, not a bare end.
  assert.equal(a.session.result?.kind, 'collision');
  assert.equal(a.session.result?.text, 'Collision.');
  assert.equal(assess(a.session).find((r) => r.id === 'safe').pass, false);
  assert.equal(told.length, 1);
  assert.equal(told[0].result.kind, 'collision');
});

test('net life: her debrief sent again as the host is heard after a silence, then the gaps from the first', () => {
  const x = exercise();
  const a = x.join('g0');
  x.begin();
  x.run(5);
  // Her run over while her link is down: her result lost.
  const sent = [];
  x.hub.drop = (m) => { if (m.from === 'g0' && m.type === 'b3d:debrief') sent.push(x.ms); return m.to === 'g0' || m.from === 'g0'; };
  a.session.end('Test: her run is over.');
  x.run(12);
  // The host heard again; his roster to her lost, her first result again lost too.
  sent.length = 0;
  let first = true;
  x.hub.drop = (m) => {
    if (m.from === 'g0' && m.type === 'b3d:debrief') { sent.push(x.ms); if (first) { first = false; return true; } }
    return m.to === 'g0' && m.type === 'b3d:seats';
  };
  x.run(5);
  assert.ok(sent.length >= 2, `${sent}`);
  const gap = (sent[1] - sent[0]) / 1000;
  assert.ok(gap >= 2.5 && gap <= 3.5, `the first gap again: ${gap} s`);
});

test('net life: a station\'s NAVTEX dates its messages on the host\'s day off a voyage too', () => {
  const x = exercise();
  const a = x.join('g0');
  // (The host's day another than hers.)
  x.hub.drop = (m) => { if (m.type === MSG.setup && m.data?.d0) m.data.d0 = '2028-02-29'; return false; };
  x.begin();
  assert.equal(a.start.net.date0, '2028-02-29');
  assert.match(a.session.navtex.dtg(), /^29\d{4} UTC FEB 28$/);
});

for (const after of ['only its strike lost', 'a trainee joins as her link is back', 'the exercise is ended as her link is back', 'her ship the host\'s, her reports lost']) {
  test(`net life: the host's verdict on her ship, its strike lost (${after}): her result and her debrief the collision`, () => {
    const x = exercise();
    const a = x.join('g0');
    const told = [];
    x.host.on('debrief', (d) => told.push(d));
    x.begin();
    a.session.setTelegraph(3);
    x.run(5);
    const seat = a.st.seat;
    x.hub.drop = after === 'only its strike lost' ? (m) => m.to === 'g0' && m.type === MSG.cmd : (m) => m.to === 'g0';
    if (after === 'her ship the host\'s, her reports lost') {
      // Her reports lost till the host steers her ship; what the host says reaches her.
      x.hub.drop = (m) => m.from === 'g0';
      x.run(QUIET_S + 3);
      assert.equal(x.host.seats.get(seat.seat).state, 'bot');
    }
    const hits = x.host.world.collisions;
    let once = true;
    x.host.world.collisions = () => (once ? ((once = false), [{ seat: seat.seat, with: 1, text: 'Collision.' }]) : hits.call(x.host.world));
    x.run(after === 'only its strike lost' ? 1 : 3);
    assert.equal(x.host.seats.get(seat.seat).state, 'out');
    x.hub.drop = null;
    if (after === 'a trainee joins as her link is back') x.join('g1');
    if (after === 'the exercise is ended as her link is back') assert.ok(x.host.end());
    x.run(10);
    assert.equal(a.session.result?.kind, 'collision', a.session.result?.text);
    assert.equal(told.length, 1);
    assert.equal(told[0].result.kind, 'collision');
  });
}

test('net life: the host\'s verdict on her ship as her link went down, she takes the host for gone: her debrief is the collision, not her bare end', () => {
  const x = exercise();
  const a = x.join('g0');
  const told = [];
  x.host.on('debrief', (d) => told.push(d));
  x.begin();
  a.session.setTelegraph(3);
  x.run(5);
  const seat = a.st.seat;
  x.hub.drop = (m) => m.to === 'g0' || m.from === 'g0';
  const hits = x.host.world.collisions;
  let once = true;
  x.host.world.collisions = () => (once ? ((once = false), [{ seat: seat.seat, with: 1, text: 'Collision.' }]) : hits.call(x.host.world));
  x.run(2);
  assert.equal(x.host.seats.get(seat.seat).state, 'out');
  x.run(HOST_GONE_S + 5);
  assert.equal(a.session.result?.kind, 'ended', 'she took the host for gone');
  x.hub.drop = null;
  x.run(30);
  assert.equal(told.length, 2, 'the host\'s, then hers graded on his verdict');
  assert.equal(told[1].result.kind, 'collision');
  assert.equal(told[1].result.text, 'Collision.');
  const safe = told[1].sum?.rows.find((r) => r.id === 'safe');
  assert.equal(safe?.pass, false);
});

for (const link of ['her link still down', 'her link back before it']) {
  test(`net life: a collision on her ship after her run was over (the host gone for her, it steers her ship; ${link}) is not hers`, () => {
    const x = exercise();
    const a = x.join('g0');
    const told = [];
    x.host.on('debrief', (d) => told.push(d));
    x.begin();
    a.session.setTelegraph(3);
    x.run(5);
    const seat = a.st.seat;
    x.hub.drop = (m) => m.to === 'g0' || m.from === 'g0';
    x.run(HOST_GONE_S + 5);
    assert.equal(a.session.result?.kind, 'ended', 'she took the host for gone');
    assert.equal(x.host.seats.get(seat.seat).state, 'bot', 'the host steers her ship');
    if (link === 'her link back before it') { x.hub.drop = null; x.run(20); }
    const hits = x.host.world.collisions;
    let once = true;
    x.host.world.collisions = () => (once ? ((once = false), [{ seat: seat.seat, with: 1, text: 'Collision.' }]) : hits.call(x.host.world));
    x.run(2);
    assert.equal(x.host.seats.get(seat.seat).state, 'out');
    x.hub.drop = null;
    x.run(40);
    assert.equal(told.length, 1);
    assert.equal(told[0].result.kind, 'ended', told[0].result.text);
    assert.notEqual(told[0].sum?.rows.find((r) => r.id === 'safe')?.pass, false);
  });
}

test('net life: the host\'s verdict on her ship, then her passage made before its strike reached her: her debrief is the collision', () => {
  const x = exercise();
  const a = x.join('g0');
  const told = [];
  x.host.on('debrief', (d) => told.push(d));
  x.begin();
  a.session.setTelegraph(3);
  x.run(5);
  const seat = a.st.seat;
  // What the host says lost a moment: his verdict among it.
  x.hub.drop = (m) => m.to === 'g0';
  const hits = x.host.world.collisions;
  let once = true;
  x.host.world.collisions = () => (once ? ((once = false), [{ seat: seat.seat, with: 1, text: 'Collision.' }]) : hits.call(x.host.world));
  x.run(0.5);
  assert.equal(x.host.seats.get(seat.seat).state, 'out');
  // Her passage made on her own screen just after (js/sim.js finishes it so).
  a.session.result = { kind: 'success', text: 'Transit complete.', time: a.session.time, passage: true };
  x.hub.drop = null;
  x.run(10);
  assert.equal(told.length, 2, 'the host\'s, then hers graded on his verdict');
  assert.equal(told[1].result.kind, 'collision');
  assert.equal(told[1].result.text, 'Collision.');
  assert.equal(told[1].sum?.rows.find((r) => r.id === 'safe')?.pass, false);
});

for (const after of [3, 12]) {
  test(`net life: the host's verdict on her ship ${after} s after her link went down, she takes the host for gone: her debrief is the collision`, () => {
    const x = exercise();
    const a = x.join('g0');
    const told = [];
    x.host.on('debrief', (d) => told.push(d));
    x.begin();
    a.session.setTelegraph(3);
    x.run(5);
    const seat = a.st.seat;
    x.hub.drop = (m) => m.to === 'g0' || m.from === 'g0';
    x.run(after);
    const hits = x.host.world.collisions;
    let once = true;
    x.host.world.collisions = () => (once ? ((once = false), [{ seat: seat.seat, with: 1, text: 'Collision.' }]) : hits.call(x.host.world));
    x.run(1);
    assert.equal(x.host.seats.get(seat.seat).state, 'out');
    x.run(HOST_GONE_S + 5 - after);
    assert.equal(a.session.result?.kind, 'ended', 'she took the host for gone');
    x.hub.drop = null;
    x.run(30);
    assert.equal(told.length, 2, 'the host\'s, then hers graded on his verdict');
    assert.equal(told[1].result.kind, 'collision');
    assert.equal(told[1].sum?.rows.find((r) => r.id === 'safe')?.pass, false);
  });
}

test('net life: the host paused in her outage hears her end, then the ship he steers collides: not hers', () => {
  const x = exercise();
  const a = x.join('g0');
  const told = [];
  x.host.on('debrief', (d) => told.push(d));
  x.begin();
  a.session.setTelegraph(3);
  x.run(1.5);
  const seat = a.st.seat;
  x.hub.drop = (m) => m.to === 'g0' || m.from === 'g0';
  x.hs.paused = true;
  x.run(HOST_GONE_S + 5);
  assert.equal(a.session.result?.kind, 'ended', 'she took the host for gone');
  // Her end reaches the host while he is paused, her ship his to steer (not taken back on her own end).
  x.hub.drop = null;
  x.run(10);
  assert.equal(told.length, 0);
  x.hs.paused = false;
  const hits = x.host.world.collisions;
  let once = true;
  x.host.world.collisions = () => (once ? ((once = false), [{ seat: seat.seat, with: 1, text: 'Collision.' }]) : hits.call(x.host.world));
  x.run(1);
  assert.equal(x.host.seats.get(seat.seat).state, 'out');
  x.run(30);
  assert.equal(told.length, 1);
  assert.equal(told[0].result.kind, 'ended', told[0].result.text);
  assert.notEqual(told[0].sum?.rows.find((r) => r.id === 'safe')?.pass, false);
});

/** Strikes her ship on the host's world once, at the next step. */
const strikeOnce = (x, seat, withId = 1) => {
  const hits = x.host.world.collisions;
  let once = true;
  x.host.world.collisions = () => (once ? ((once = false), [{ seat, with: withId, text: 'Collision.' }]) : hits.call(x.host.world));
};

for (const back of [6, 36]) {
  test(`net life: the host paused as her link went down, resumed in her outage: his verdict on her ship then is hers (link back after ${back} s)`, () => {
    const x = exercise();
    const a = x.join('g0');
    const told = [];
    x.host.on('debrief', (d) => told.push(d));
    x.begin();
    a.session.setTelegraph(3);
    x.run(5);
    const seat = a.st.seat;
    x.hs.paused = true;
    x.run(1);
    x.hub.drop = (m) => m.to === 'g0' || m.from === 'g0';
    x.run(2);
    x.hs.paused = false;
    x.run(2);
    strikeOnce(x, seat.seat);
    x.run(0.5);
    assert.equal(x.host.seats.get(seat.seat).state, 'out');
    x.run(back - 4.5);
    x.hub.drop = null;
    x.run(30);
    // Back in time, the host's word reaches her; after she took him for gone, his verdict comes with her
    // debrief and her run is graded again on it.
    assert.equal(a.session.result?.kind, 'collision');
    assert.equal(told.length, back < HOST_GONE_S ? 1 : 2);
    assert.equal(told.at(-1).result.kind, 'collision');
  });
}

test('net life: the host from x8 to x1 in her outage; a collision on her ship after she took him for gone is not hers', () => {
  const x = exercise();
  const a = x.join('g0');
  const told = [];
  x.host.on('debrief', (d) => told.push(d));
  x.begin();
  a.session.setTelegraph(3);
  x.hs.warpIndex = WARPS.indexOf(8);
  x.run(5);
  assert.equal(WARPS[x.hs.warpIndex], 8);
  const seat = a.st.seat;
  x.hub.drop = (m) => m.to === 'g0' || m.from === 'g0';
  x.run(1);
  x.hs.warpIndex = 0;
  x.run(HOST_GONE_S + 1);
  assert.equal(a.session.result?.kind, 'ended', 'she took the host for gone');
  x.run(5);
  strikeOnce(x, seat.seat);
  x.run(1);
  x.hub.drop = null;
  x.run(30);
  assert.equal(told.length, 1);
  assert.equal(told[0].result.kind, 'ended', told[0].result.text);
});

test('net life: the host\'s verdict her debrief takes is in all her rows: the passage not made, her distress alert a real emergency\'s', () => {
  const x = exercise({ rows: ['safe', 'encounters', 'done', 'satc-alert', 'satc-false-alert'] });
  const a = x.join('g0');
  const told = [];
  x.host.on('debrief', (d) => told.push(d));
  x.begin();
  a.session.setTelegraph(3);
  x.run(5);
  // Her Inmarsat-C distress alert, acknowledged by the LES.
  a.session.satc.distress = { at: 3, ackAt: 4, les: 'LES' };
  const seat = a.st.seat;
  x.hub.drop = (m) => m.to === 'g0' || m.from === 'g0';
  x.run(3);
  // A ship of the traffic she knows: the contact struck.
  const other = a.session.traffic.ships.find((s) => s.id > 0);
  strikeOnce(x, seat.seat, other.id);
  x.run(HOST_GONE_S + 2);
  assert.equal(a.session.result?.kind, 'ended');
  x.hub.drop = null;
  x.run(30);
  assert.equal(told.length, 2, 'the host\'s, then hers graded on his verdict');
  assert.equal(told[1].result.kind, 'collision');
  assert.equal(a.session.result.kind, 'collision');
  assert.equal(a.session.encounters.contacts.get(other.id)?.collided, true, 'the contact struck graded as one');
  const rows = Object.fromEntries(told[1].sum.rows.map((r) => [r.id, r]));
  assert.deepEqual(Object.keys(rows).filter((id) => id !== 'encounters'), ['safe', 'satc-alert', 'done']);
  assert.equal(rows.safe.pass, false);
  assert.equal(rows.safe.value, 'Collision.');
  assert.equal(rows['satc-alert'].pass, true);
  assert.deepEqual([rows.done.pass, rows.done.value], [false, 'No']);
});

test('net life: a snapshot that came late before her outage never dates her end earlier: the host\'s verdict before it is hers', () => {
  const x = exercise();
  const a = x.join('g0');
  const told = [];
  x.host.on('debrief', (d) => told.push(d));
  x.begin();
  a.session.setTelegraph(3);
  x.run(5);
  const seat = a.st.seat;
  let held = null;
  x.hub.drop = (m) => { if (!held && m.to === 'g0' && m.type === MSG.snap) { held = m; return true; } return false; };
  x.run(0.2);
  assert.ok(held, 'a snapshot held back');
  const outage = (m) => m.to === 'g0' || m.from === 'g0';
  x.hub.drop = outage;
  x.run(0.4);
  // It comes 0.4 s late, the link down for the rest.
  x.hub.drop = null;
  x.hub.forge(held.from, 'g0', held.type, held.data);
  x.hub.flush();
  x.hub.drop = outage;
  strikeOnce(x, seat.seat);
  x.run(0.1);
  assert.equal(x.host.seats.get(seat.seat).state, 'out');
  x.run(0.15);
  a.session.end('Over.');
  x.run(1);
  x.hub.drop = null;
  x.run(30);
  assert.equal(told.at(-1).result.kind, 'collision', told.at(-1).result.text);
});

test('net life: her run over, her page stalled before her debrief goes: the host\'s verdict after her end is not hers', () => {
  const x = exercise();
  const a = x.join('g0');
  const told = [];
  x.host.on('debrief', (d) => told.push(d));
  x.begin();
  a.session.setTelegraph(3);
  x.run(5);
  const seat = a.st.seat;
  // Her run ends in a step her station runs, and her page stalls the next 0.4 s (the host on, his
  // snapshots coming); the host's verdict on her ship 0.2 s into it.
  const step = a.session.step;
  a.session.step = (dt) => { step(dt); a.session.result ??= { kind: 'ended', text: 'Over.', time: a.session.time }; };
  for (let i = 0; !a.session.result && i < 60; i++) { x.ms += 1000 / 30; x.hs.advance(1 / 30); x.host.tick(1 / 30); a.st.tick(1 / 30, x.ms); x.hub.flush(); }
  assert.ok(a.session.result, 'her run over');
  const stalled = x.ms;
  let struck = false;
  while (x.ms < stalled + 400) {
    x.ms += 1000 / 30;
    if (!struck && x.ms >= stalled + 200) { struck = true; strikeOnce(x, seat.seat); }
    x.hs.advance(1 / 30);
    x.host.tick(1 / 30);
    x.hub.flush();
  }
  assert.equal(x.host.seats.get(seat.seat).state, 'out');
  x.run(30);
  assert.equal(told.length, 1);
  assert.equal(told[0].result.kind, 'ended', told[0].result.text);
});

test('net life: a station from before (0.21.0, no regrading): the host keeps its own verdict, says it has her debrief, and asks her nothing', () => {
  const x = exercise();
  const a = x.join('g0');
  const told = [];
  x.host.on('debrief', (d) => told.push(d));
  x.begin();
  a.session.setTelegraph(3);
  x.run(5);
  const seat = a.st.seat;
  // Her debriefs as one from before sends them: no `g`.
  const before = (m) => { if (m.type === MSG.debrief) delete m.data.g; return false; };
  x.hub.drop = (m) => before(m) || m.to === 'g0' || m.from === 'g0';
  x.run(1);
  strikeOnce(x, seat.seat);
  x.run(HOST_GONE_S + 2);
  assert.equal(a.session.result?.kind, 'ended');
  const verdicts = [];
  x.hub.drop = (m) => { if (m.type === MSG.cmd && m.data.kind === 'verdict') verdicts.push(m); return before(m); };
  x.run(60);
  assert.equal(verdicts.length, 0);
  assert.equal(a.session.result.kind, 'ended');
  assert.equal(told.length, 1);
  assert.equal(told[0].result.kind, 'collision');
  assert.equal(a.st.seat.debriefed, true);
});

test('net life: the host\'s words lost to her for 55 s after his verdict, hers reaching him: her run graded again on it once they come', () => {
  const x = exercise();
  const a = x.join('g0');
  const told = [];
  x.host.on('debrief', (d) => told.push(d));
  x.begin();
  a.session.setTelegraph(3);
  x.run(5);
  const seat = a.st.seat;
  x.hub.drop = (m) => m.to === 'g0' || m.from === 'g0';
  x.run(1);
  strikeOnce(x, seat.seat);
  x.run(HOST_GONE_S + 2);
  assert.equal(a.session.result?.kind, 'ended');
  // One way: her debriefs reach the host, his words (the verdict asked again each time) never her.
  x.hub.drop = (m) => m.to === 'g0';
  x.run(55);
  assert.equal(a.session.result.kind, 'ended');
  assert.notEqual(x.host.seats.get(seat.seat).debriefed, true);
  x.hub.drop = null;
  x.run(30);
  assert.equal(a.session.result.kind, 'collision');
  assert.equal(told.length, 2);
  assert.equal(told[1].result.kind, 'collision');
  assert.equal(a.st.seat.debriefed, true);
});

test('net life: the ship she struck taken out of the exercise before the host\'s verdict reached her: her contact with her graded as struck, as had she stayed', () => {
  const graded = [];
  for (const takenOut of [false, true]) {
    const x = exercise({ rows: ['safe', 'encounters'] });
    const a = x.join('g0');
    const told = [];
    x.host.on('debrief', (d) => told.push(d));
    x.begin();
    a.session.setTelegraph(3);
    x.run(5);
    const seat = a.st.seat;
    // A ship she tracks (a contact of her encounters log).
    x.run(1);
    const other = a.session.traffic.ships.find((s) => s.id > 0 && a.session.encounters.contacts.has(s.id));
    assert.ok(other, 'a contact');
    x.hub.drop = (m) => m.to === 'g0' || m.from === 'g0';
    strikeOnce(x, seat.seat, other.id);
    x.run(0.5);
    if (takenOut) assert.ok(x.host.world.traffic.remove(other.id) !== false);
    x.run(3.2);
    // Back: the verdict (the roster's or the cmd) reaches her only after the list without that ship.
    let goneAt = null;
    x.hub.drop = (m) => {
      if (goneAt === null && a.session.traffic.byId(other.id) === undefined) goneAt = x.ms;
      return takenOut && m.to === 'g0' && (m.type === MSG.seats || m.type === MSG.cmd) && (goneAt === null || x.ms < goneAt + 1000);
    };
    x.run(10);
    x.hub.drop = null;
    x.run(10);
    if (takenOut) {
      assert.equal(a.session.traffic.byId(other.id), undefined, 'gone from her traffic');
      assert.ok(goneAt !== null);
    }
    assert.equal(a.session.result?.kind, 'collision');
    const struck = a.session.encounters.list.filter((c) => c.id === other.id);
    assert.equal(struck.length, 1, 'one contact with her');
    assert.equal(struck[0].collided, true);
    assert.equal(struck[0].lost, false);
    graded.push(told.at(-1).sum.rows.find((r) => r.id === 'encounters'));
  }
  assert.deepEqual(graded[1], graded[0]);
});

test('net life: her clock runs fast against the host\'s over a long run: her end is dated on the latest snapshots, not the drift of all of them', () => {
  // Her ms 1% fast: after 600 s the first snapshots' offset is 6 s more than the latest's.
  const x = exercise();
  const a = x.join('g0', {}, { rate: 1.01 });
  const told = [];
  x.host.on('debrief', (d) => told.push(d));
  x.begin();
  a.session.setTelegraph(3);
  // On the autopilot: the wind's turning moment would set her ashore with the helm left amidships.
  a.session.steering.setMode('auto');
  x.run(600);
  const seat = a.st.seat;
  // Her link down; her run ended by her 1 s after, the host's verdict on her ship (his to steer) 2 s after that.
  x.hub.drop = (m) => m.to === 'g0' || m.from === 'g0';
  x.run(1);
  a.session.end('Over.');
  x.run(2);
  strikeOnce(x, seat.seat);
  x.run(2);
  x.hub.drop = null;
  x.run(30);
  assert.equal(told.at(-1).result.kind, 'ended', 'her end came first');
});
