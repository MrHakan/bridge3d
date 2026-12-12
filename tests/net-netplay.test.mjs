// The multiplayer exercise over the site's real netplay (the pinned copy in tests/vendor/), on its
// `local` transport (BroadcastChannel, which Node has too): one host and two stations, each with its
// own netplay as three browser tabs would have.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { makeArea } from '../js/areas/areas.js';
import { createSession, STEP, WARPS } from '../js/sim.js';
import { createNetHost, createNetStation, rejoinKeys } from '../js/net/session.js';
import { NETPLAY_VERSION, GAME_ID } from '../js/net/link.js';

const VENDOR = new URL('./vendor/netplay.js', import.meta.url);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** A fresh netplay, as one tab loads it. */
function tab() {
  const store = new Map();
  const localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  const win = { localStorage, crypto: globalThis.crypto, performance, BroadcastChannel, navigator: { onLine: true }, addEventListener() {}, removeEventListener() {} };
  win.window = win;
  const document = { currentScript: null, readyState: 'complete', hidden: false, createElement: () => ({}), head: { appendChild() {} }, addEventListener() {} };
  // eslint-disable-next-line no-new-func
  new Function('window', 'localStorage', 'performance', 'WebSocket', 'document', 'Peer', 'fetch', 'location', readFileSync(VENDOR, 'utf8'))(
    win, localStorage, performance, class {}, document, undefined, undefined, { origin: 'http://127.0.0.1', pathname: '/bridge3d/', search: '' });
  return win.Netplay;
}

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const OPTS = { density: 'light', visibility: 'clear', sea: 'calm', precip: 'none', ais: 'required', daylight: 'day', mode: 'training', drill: 1 };

test('netplay copy: the pinned file is the one the manifest names, and speaks the version this build expects', () => {
  const manifest = JSON.parse(readFileSync(new URL('./vendor/MANIFEST.json', import.meta.url)));
  assert.equal(createHash('sha256').update(readFileSync(VENDOR)).digest('hex'), manifest.files['tests/vendor/netplay.js']);
  assert.equal(tab().VERSION, NETPLAY_VERSION);
});

test('netplay: a host and two stations muster and run one exercise over the local transport', async (t) => {
  const istanbul = load('istanbul');
  const [NPh, NP1, NP2] = [tab(), tab(), tab()];
  const hostLink = await NPh.host('local', GAME_ID, null, () => {}, { background: true });
  t.after(() => hostLink.leave());
  const code = hostLink.code;
  assert.match(code, /^[A-Z0-9]{4,5}$/);
  const host = createNetHost(hostLink, { area: istanbul, areaId: 'istanbul', seed: 5, opts: OPTS, me: { ship: 'container', loading: 'loaded', name: 'Instructor' } });
  let ms = 0;
  const stations = [];
  for (const [i, NP] of [NP1, NP2].entries()) {
    const link = await NP.join('local', code, () => {}, { background: true });
    t.after(() => link.leave());
    const st = createNetStation(link, { ship: i ? 'ferry' : 'coaster', loading: 'loaded', name: `Trainee ${i + 1}` }, { now: () => ms });
    const s = { link, st, start: null };
    st.on('start', (x) => { s.start = x; });
    stations.push(s);
  }
  // The muster: hellos until every station has its seat.
  for (let i = 0; i < 100 && !stations.every((s) => s.st.seat); i++) {
    for (const s of stations) s.st.tick(0.1, ms);
    await sleep(10);
  }
  assert.deepEqual(host.seats.public().map((x) => x.name), ['INSTRUCTOR', 'TRAINEE 1', 'TRAINEE 2']);
  assert.deepEqual(stations.map((s) => s.st.seat.seat), [1, 2]);

  // The instructor starts the exercise; each station makes its session from the set-up it is sent.
  const hs = createSession(istanbul, { seed: 5, ...OPTS, net: host.prepare() });
  host.begin(hs);
  for (let i = 0; i < 100 && !stations.every((s) => s.start); i++) await sleep(10);
  for (const s of stations) {
    assert.ok(s.start, 'told to start');
    s.session = createSession(istanbul, { seed: s.start.setup.seed, ...s.start.setup.opts, net: s.start.net });
    s.st.attach(s.session);
    s.session.setTelegraph(3);
  }
  hs.setTelegraph(3);
  const run = async (seconds, dt = 0.1) => {
    for (let x = 0; x < seconds; x += dt) {
      ms += dt * 1000;
      hs.advance(dt);
      host.tick(dt);
      for (const s of stations) s.st.tick(dt, ms);
      await sleep(2);
    }
  };
  await run(20);
  for (const s of stations) {
    assert.ok(s.session.time + s.st.clock.offset > hs.time - 2, `the station keeps the host's time (${(s.session.time + s.st.clock.offset).toFixed(1)} vs ${hs.time.toFixed(1)})`);
    for (const other of host.seats.public().filter((o) => o.seat !== s.st.seat.seat)) {
      const ship = s.st.mirror.byId(other.id);
      assert.ok(ship, `seat ${s.st.seat.seat} sees seat ${other.seat}`);
      assert.equal(s.session.ais.unit(ship).mmsi, other.mmsi);
      const truth = other.seat === 0 ? hs.own : host.world.shipOf(other.seat);
      assert.ok(Math.hypot(truth.e - ship.e, truth.n - ship.n) < 40, `seat ${other.seat} where the host has her`);
    }
    const onHost = host.world.shipOf(s.st.seat.seat);
    assert.ok(Math.hypot(onHost.e - s.session.own.e, onHost.n - s.session.own.n) < 40, 'and the host has her where she is');
  }
  // Pause and warp are the host's.
  hs.paused = true;
  await run(2);
  assert.ok(stations.every((s) => s.session.paused));
  hs.paused = false;
  hs.setWarp(WARPS.indexOf(4));
  await run(2);
  assert.ok(stations.every((s) => WARPS[s.session.warpIndex] === 4));
  // A trainee who leaves: the host keeps her ship going (her seat is the host's to steer).
  stations[1].link.leave();
  for (let i = 0; i < 100 && host.seats.get(2).state === 'human'; i++) await sleep(10);
  assert.equal(host.seats.get(2).state, 'bot');
  assert.ok(STEP > 0);
});

test('netplay: back after a reload, a station the host\'s netplay has let go says hello on the link again, and has her ship back', async (t) => {
  const istanbul = load('istanbul');
  const [NPh, NP1, NP1b] = [tab(), tab(), tab()];
  const hostLink = await NPh.host('local', GAME_ID, null, () => {}, { background: true });
  t.after(() => hostLink.leave());
  const host = createNetHost(hostLink, { area: istanbul, areaId: 'istanbul', seed: 5, opts: OPTS, me: { ship: 'container', loading: 'loaded', name: 'Instructor' } });
  const store = new Map();
  const tabStore = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
  const station = async (NP) => {
    const link = await NP.join('local', hostLink.code, () => {}, { background: true });
    t.after(() => link.leave());
    const st = createNetStation(link, { ship: 'coaster', loading: 'loaded', name: 'Trainee 1', ...(await rejoinKeys(hostLink.code, tabStore)) }, { now: () => 0 });
    return { link, st };
  };
  const a = await station(NP1);
  for (let i = 0; i < 100 && !a.st.seat; i++) { a.st.tick(0.1, 0); await sleep(10); }
  const seat = a.st.seat.seat;
  assert.ok(store.get(`bridge3d.rejoin.${hostLink.code}`), 'her key kept');
  // The tab reloads: the old link goes quiet and the host lets it go.
  a.st.close?.();
  hostLink._onLeave(a.link.id);
  const b = await station(NP1b);
  for (let i = 0; i < 100 && !b.link.seated; i++) await sleep(10);
  assert.ok(b.link.seated, 'her new link in the room');
  // Her new link is in the room, then the host's netplay lets it go too, as its silence watch does a tab busy too long.
  hostLink._onLeave(b.link.id);
  assert.ok(!hostLink.players.some((p) => p.id === b.link.id));
  for (let i = 0; i < 150 && !b.st.seat; i++) { b.st.tick(0.1, 0); await sleep(10); }
  assert.ok(b.st.seat, 'seated after all');
  assert.equal(b.st.seat.seat, seat, 'her own seat');
});

test('netplay: in the run, a station the host\'s netplay lets go while she is still there is back in its room on her own, and has her ship again', async (t) => {
  const istanbul = load('istanbul');
  const [NPh, NP1] = [tab(), tab()];
  const hostLink = await NPh.host('local', GAME_ID, null, () => {}, { background: true });
  t.after(() => hostLink.leave());
  const host = createNetHost(hostLink, { area: istanbul, areaId: 'istanbul', seed: 5, opts: OPTS, me: { ship: 'container', loading: 'loaded', name: 'Instructor' } });
  let ms = 0;
  const link = await NP1.join('local', hostLink.code, () => {}, { background: true });
  t.after(() => link.leave());
  const st = createNetStation(link, { ship: 'coaster', loading: 'loaded', name: 'Trainee 1' }, { now: () => ms });
  let start = null;
  st.on('start', (x) => { start = x; });
  for (let i = 0; i < 100 && !st.seat; i++) { st.tick(0.1, ms); await sleep(10); }
  const seat = st.seat.seat;
  const hs = createSession(istanbul, { seed: 5, ...OPTS, net: host.prepare() });
  host.begin(hs);
  for (let i = 0; i < 100 && !start; i++) await sleep(10);
  const session = createSession(istanbul, { seed: start.setup.seed, ...start.setup.opts, net: start.net });
  st.attach(session);
  const run = async (seconds, dt = 0.1) => {
    for (let x = 0; x < seconds; x += dt) { ms += dt * 1000; hs.advance(dt); host.tick(dt); st.tick(dt, ms); await sleep(2); }
  };
  await run(3);
  assert.equal(host.seats.get(seat).state, 'human');
  // The host's netplay lets her go as its silence watch does a tab busy too long, and tells the room.
  hostLink._onLeave(link.id);
  assert.ok(!hostLink.players.some((p) => p.id === link.id));
  assert.equal(host.seats.get(seat).state, 'bot', 'the host steers her');
  // Her netplay, not her station (which does not tick meanwhile), says hello again: she is back in its room.
  for (let i = 0; i < 300 && !hostLink.players.some((p) => p.id === link.id); i++) await sleep(10);
  assert.ok(hostLink.players.some((p) => p.id === link.id), 'back in the host\'s room');
  assert.ok(link.seated && link.players.some((p) => p.id === link.id), 'and she knows it');
  await run(3);
  assert.equal(host.seats.get(seat).state, 'human', 'her ship hers again');
  assert.equal(host.seats.get(seat).peer, link.id);
  assert.ok(!session.result, 'her run goes on');
});
