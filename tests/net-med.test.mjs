// The Mediterranean as a shared sea (M3): every station moves its own frame with its ship (js/rebase.js),
// the wire is in the room's (js/net/frame.js), and each sees the others where they are on the Earth.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadMed } from '../js/areas/med.js';
import { createSession } from '../js/sim.js';
import { createProjection, frameShift } from '../js/chart/geo.js';
import { MSG, decodeSetup, encodeSetup, encodeCmd, seatId } from '../js/net/codec.js';
import { createNetHost, createNetStation, HOST_GONE_S } from '../js/net/session.js';
import { rebaseFrame } from '../js/rebase.js';
import { createSeats, SEAT_RESERVE_S } from '../js/net/seats.js';
import { START_SPACING_M, OFFSHORE_M } from '../js/net/world.js';
import { createWireFrame, wireFrameFrom, isRoomFrame, chartAt } from '../js/net/frame.js';
import { createHub } from './helpers/fake-net.mjs';

const root = new URL('../', import.meta.url);
const NM = 1852;
const disk = async (url) => {
  try {
    const b = readFileSync(new URL(url, root));
    return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) };
  } catch { return { ok: false, status: 404 }; }
};
const VOYAGE = 'free-malta';
const OPTS = { density: 'light', visibility: 'clear', sea: 'moderate', precip: 'none', ais: 'required', daylight: 'day', mode: 'training', drill: 1 };
// Frames that move every few hundred metres: a run of minutes crosses many.
const MOVES = { rebaseM: 600, rebaseGridDeg: 0.004 };
const settle = () => new Promise((r) => setTimeout(r, 0));

/** Metres between two positions, each in its own frame. */
function apart(pa, a, pb, b) {
  const [la, lo] = pa.toLatLon(a.e, a.n), [lb, ob] = pb.toLatLon(b.e, b.n);
  const P = createProjection(la, lo);
  const [e, n] = P.toEN(lb, ob);
  return Math.hypot(e, n);
}

/** A shared Mediterranean: the host's area is its world's and its run's; each station has its own. */
async function sea({ seed = 31, voyage = VOYAGE } = {}) {
  const hub = createHub({ kind: 'peer' });
  const hostLink = hub.host();
  const hostArea = await loadMed({ fetchImpl: disk, voyage });
  const host = createNetHost(hostLink, { area: hostArea, areaId: 'med', seed, opts: OPTS, me: { ship: 'container', loading: 'loaded', name: 'Instructor' } });
  const x = { hub, hostLink, host, hostArea, ms: 0, stations: [] };
  // `fetchImpl`: a station's own (her own tile cache, as each browser has), else the shared disk's.
  x.join = (id, { fetchImpl = disk, waitMs } = {}) => {
    const link = hub.guest(id);
    const st = createNetStation(link, { ship: 'ferry', loading: 'loaded', name: id }, { now: () => x.ms });
    const s = { id, link, st, start: null, session: null, area: null, loading: false, fetchImpl, waitMs, error: null };
    st.on('start', (v) => { s.start = v; });
    x.stations.push(s);
    st.tick(0.1, x.ms);
    return s;
  };
  // As the page does: her own chart, opened on the set-up's voyage, then her session in it.
  x.attach = async (s) => {
    if (s.session || !s.start || s.loading) return;
    s.loading = true;
    s.area = await loadMed({ fetchImpl: s.fetchImpl, voyage: s.start.setup.vy, waitMs: s.waitMs });
    // Her chart where her run begins (js/main.js startSession); none made when it does not come.
    try { await chartAt(s.area, s.start.net); } catch (err) { s.error = err; return; }
    s.firstProj = s.area.projection;
    s.readyAtStart = s.area.basin.readyLL(...s.area.projection.toLatLon(0, 0));
    s.session = createSession(s.area, { seed: s.start.setup.seed, ...s.start.setup.opts, ship: 'ferry', net: s.start.net, ...MOVES });
    const area = s.area;
    s.st.attach(s.session, { prepare: (lat, lon) => area.prepareAt(lat, lon) });
  };
  x.begin = async () => {
    hub.flush();
    x.prep = host.prepare();
    x.hs = createSession(hostArea, { seed, ...OPTS, net: x.prep, ...MOVES });
    host.begin(x.hs);
    hub.flush();
    for (const s of x.stations) await x.attach(s);
  };
  x.run = async (seconds, dt = 0.1) => {
    for (let t = 0; t < seconds; t += dt) {
      x.ms += dt * 1000;
      x.hs.advance(dt);
      host.tick(dt);
      // As the page does: a station's run waits while she takes over a ship whose chart is still coming.
      for (const s of x.stations) { s.st.tick(dt, x.ms); if (s.session) { if (!s.st.taking) s.session.advance(dt); } else if (!s.error) await x.attach(s); }
      hub.flush();
    }
    await settle();
  };
  return x;
}

test('wire frame: exact between frames anywhere; nothing mapped where the frame never moves', () => {
  const room = createProjection(36, 14.65);
  const w = createWireFrame(room);
  assert.ok(w.moves && isRoomFrame(w.fr));
  const p = { e: 1234.5, n: -987.25, heading: 33, drift: [0.4, -0.2] };
  assert.equal(w.out(p), p, 'in the room\'s frame itself nothing moves');
  // A station some 300 nm off: through her frame and back again, to a micrometre.
  const far = createProjection(39.75, 25.8);
  w.follow(far);
  const back = w.out(w.in(p));
  assert.ok(Math.abs(back.e - p.e) < 1e-6 && Math.abs(back.n - p.n) < 1e-6);
  assert.equal(back.heading, 33);
  // In her frame it is the same latitude and longitude.
  const [la, lo] = room.toLatLon(p.e, p.n), mine = w.in(p), [lb, ob] = far.toLatLon(mine.e, mine.n);
  assert.ok(Math.abs(la - lb) < 1e-12 && Math.abs(lo - ob) < 1e-12);
  const T = frameShift(room, far);
  assert.deepEqual(mine.drift, [0.4 * T.sx, -0.2 * T.sy], 'a velocity takes the scales');
  // No room frame: identity, and a set-up's bad frame is none.
  const none = createWireFrame();
  none.follow(far);
  assert.equal(none.out(p), p);
  assert.equal(none.in(p), p);
  for (const fr of [undefined, [91, 0], [0, 600], [NaN, 1], [1], 'x']) assert.equal(wireFrameFrom(fr).moves, false, String(fr));
});

test('codec: a shared sea\'s set-up carries its voyage and the room\'s frame; anything else is refused', () => {
  const base = { area: 'med', seed: 7, opts: OPTS, seats: [], you: -1 };
  const m = decodeSetup(JSON.parse(JSON.stringify(encodeSetup({ ...base, vy: 'free-malta', fr: [36, 14.666666666666666] }))));
  assert.equal(m.vy, 'free-malta');
  assert.deepEqual(m.fr, [36, 14.666666666666666], 'the frame\'s origin exactly');
  const plain = decodeSetup(JSON.parse(JSON.stringify(encodeSetup(base))));
  assert.ok(plain && plain.vy === undefined && plain.fr === undefined);
  for (const bad of [{ vy: 'Free Malta' }, { vy: 3 }, { fr: [95, 0] }, { fr: [36] }, { fr: ['36', 14] }]) {
    assert.equal(decodeSetup({ ...JSON.parse(JSON.stringify(encodeSetup(base))), ...bad }), null, JSON.stringify(bad));
  }
});

test('seats: a dropped trainee\'s ship waits SEAT_RESERVE_S for her before a newcomer to a full exercise takes it', () => {
  let t = 0;
  const seats = createSeats({ seed: 3, max: 3, now: () => t, reserveS: SEAT_RESERVE_S });
  seats.claim('host', { name: 'Instructor' }, 'instructor');
  const a = seats.claim('a', { rejoinHash: 'h'.repeat(32) }), b = seats.claim('b');
  seats.release('a');
  assert.equal(seats.taken(), 3, 'the list shows hers taken while it is kept for her');
  t = SEAT_RESERVE_S - 1;
  assert.equal(seats.claim('c'), null, 'hers still');
  t = SEAT_RESERVE_S;
  assert.equal(seats.taken(), 2, 'then free');
  assert.equal(seats.claim('c'), a, 'then the newcomer\'s');
  assert.equal(seats.taken(), 3);
  // A ship the referee took is nobody's to come back for: at once.
  seats.release('b', { refused: true });
  assert.equal(seats.taken(), 2);
  assert.equal(seats.claim('d'), b);
  const open = createSeats({ seed: 4, max: 6 });
  open.claim('host', {}, 'instructor');
  assert.equal(open.taken(), 1, 'seats never claimed are free');
});

test('shared sea: every station moves its own frame, and each sees the other where she is on the Earth', async () => {
  const x = await sea();
  const a = x.join('g0');
  x.hub.flush();
  await x.begin();
  assert.ok(a.session, 'her run made on her own chart');
  assert.equal(a.start.setup.vy, VOYAGE);
  assert.deepEqual(a.start.setup.fr, [x.hostArea.projection.lat0, x.hostArea.projection.lon0], 'the room\'s frame is the one the host opened in');
  const first = x.host.seats.get(a.st.seat.seat).start;
  const [slat, slon] = x.hs.projection.toLatLon(first.e, first.n);
  const startAt = { lat: slat, lon: slon, pose: { ...first } };
  // Both under way, on courses that part them: the frames move at different times.
  x.hs.setTelegraph(3);
  a.session.setTelegraph(4);
  await x.run(240);
  assert.ok(x.hs.frameRev > 2 && a.session.frameRev > 2, `both frames moved (host ${x.hs.frameRev}, station ${a.session.frameRev})`);
  assert.notEqual(a.session.projection.lon0, x.hs.projection.lon0, 'and are not the same frame');
  const seat = a.st.seat;
  // Her start, kept in the host's world as the host's frame moved, is where it was on the Earth.
  const kept = x.host.seats.get(seat.seat).start;
  assert.ok(Math.abs(x.hs.projection.toLatLon(kept.e, kept.n)[0] - startAt.lat) < 1e-9 && Math.abs(x.hs.projection.toLatLon(kept.e, kept.n)[1] - startAt.lon) < 1e-9, 'her start, where it was');
  const onHost = x.host.world.shipOf(seat.seat);
  // The host's world has her where her station has her (a report's age at most).
  assert.ok(apart(x.hs.projection, onHost, a.session.projection, a.session.own) < 40, `host's world vs her station: ${apart(x.hs.projection, onHost, a.session.projection, a.session.own).toFixed(1)} m`);
  assert.equal(onHost.net.strikes, 0, 'her reports all taken');
  // Free sailing: no passage to make good on the instructor's cards.
  assert.deepEqual(x.host.cards().map((c) => c.made), [null, null]);
  // Her mirror has the instructor's ship where the instructor's session has her.
  const hostShip = a.session.traffic.byId(seatId(x.host.seats.list.find((s) => s.role === 'instructor').seat));
  assert.ok(hostShip, 'the instructor\'s ship in her traffic');
  assert.ok(apart(a.session.projection, hostShip, x.hs.projection, x.hs.own) < 40, `her mirror vs the instructor: ${apart(a.session.projection, hostShip, x.hs.projection, x.hs.own).toFixed(1)} m`);
  // And the traffic: each of the host's vessels she knows lies where the host has it.
  let seen = 0;
  for (const ship of a.session.traffic.ships) {
    if (ship.id < 0) continue;
    const there = x.host.world.traffic.byId(ship.id);
    if (!there) continue;
    seen++;
    assert.ok(apart(a.session.projection, ship, x.hs.projection, there) < 60, `traffic ${ship.id}: ${apart(a.session.projection, ship, x.hs.projection, there).toFixed(1)} m`);
  }
  assert.ok(seen > 0, 'some traffic to compare');
});

/** Whether there is land within `r` of (e, n): on four rings out to it, every 10°, as the world looks. */
const landNear = (area, e, n, r) => [0.25, 0.5, 0.75, 1].some((k) => Array.from({ length: 36 }, (_, i) => i * 10).some((b) => area.scenario.isLand(e + Math.sin(b * Math.PI / 180) * r * k, n + Math.cos(b * Math.PI / 180) * r * k)));

test('shared sea: a station joining under way starts beside the fleet, not at the voyage\'s start', async () => {
  const x = await sea({ seed: 44 });
  await x.begin();
  x.hs.setTelegraph(4);
  await x.run(900);
  assert.ok(x.hs.frameRev > 2, 'the instructor\'s frame has moved');
  const late = x.join('late');
  await x.run(2);
  assert.ok(late.session, 'her run under way');
  // Her chart was moved to her start, its tiles fetched, before her run was made there.
  const [sla, slo] = late.start.net.frame.room.toLatLon(late.start.net.at().e, late.start.net.at().n), want = rebaseFrame(sla, slo);
  assert.ok(late.firstProj.lat0 === want.lat0 && late.firstProj.lon0 === want.lon0, `her chart at her start (${late.firstProj.lat0}, ${late.firstProj.lon0})`);
  const d = apart(late.session.projection, late.session.own, x.hs.projection, x.hs.own);
  assert.ok(d >= START_SPACING_M - 1 && d < 1.2 * NM, `beside the instructor: ${(d / NM).toFixed(2)} nm`);
  assert.ok(!landNear(late.area, late.session.own.e, late.session.own.n, OFFSHORE_M), 'offshore');
});

test('shared sea: a newcomer never starts within OFFSHORE_M of land, though the fleet is close in', async () => {
  const x = await sea({ seed: 45 });
  await x.begin();
  const area = x.hostArea, P = area.projection;
  // Out from Malta's north-east coast: the first water with land some 0.7 nm off.
  const [e0, n0] = P.toEN(35.92, 14.42), [e1, n1] = P.toEN(36.1, 14.75);
  const len = Math.hypot(e1 - e0, n1 - n0), ue = (e1 - e0) / len, un = (n1 - n0) / len;
  let at = null;
  for (let s = 0; s < len; s += 25) {
    const e = e0 + ue * s, n = n0 + un * s;
    if (!landNear(area, e, n, 0.3 * NM)) { at = { e: e + ue * 0.4 * NM, n: n + un * 0.4 * NM }; break; }
  }
  assert.ok(at && landNear(area, at.e, at.n, OFFSHORE_M), 'a place close in');
  // The instructor there, along the coast.
  Object.assign(x.hs.own, at, { heading: (Math.atan2(un, -ue) * 180 / Math.PI + 360) % 360 });
  const late = x.join('late');
  await x.run(1);
  assert.ok(late.session, 'her run under way');
  const own = late.session.own;
  // In the host's frame now (it moved once she was out there): the chart's isLand is in it.
  const [lat, lon] = late.session.projection.toLatLon(own.e, own.n), [he, hn] = area.projection.toEN(lat, lon);
  assert.ok(!landNear(area, he, hn, OFFSHORE_M), 'no land within a mile of her');
  assert.ok(!landNear(late.area, own.e, own.n, OFFSHORE_M), 'nor on her own chart');
});

/**
 * A browser's own fetch (her own tile cache): each tile refused its first `failFirst` times, or
 * (`fail`) always; a tile in `held` (its file, e.g. 't/9-23.bin') waits until `release()`.
 */
function ownFetch({ failFirst = 0, fail = false, held = [] } = {}) {
  const tries = new Map();
  let open;
  const gate = new Promise((r) => { open = r; });
  const f = async (url) => {
    const u = String(url), m = /\/(t\/\d+-\d+\.bin)$/.exec(u);
    if (m) {
      const n = (tries.get(u) ?? 0) + 1;
      tries.set(u, n);
      if (fail || n <= failFirst) return { ok: false, status: 503 };
      if (held.includes(m[1])) await gate;
    }
    return disk(url);
  };
  f.release = () => open();
  return f;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

test('shared sea: a late joiner on a cache of her own starts with her chart\'s tiles there, never on the overview alone', async () => {
  const x = await sea({ seed: 47 });
  await x.begin();
  x.hs.setTelegraph(4);
  await x.run(600);
  // Every tile refused the first time: asked for again until it comes.
  const late = x.join('slow', { fetchImpl: ownFetch({ failFirst: 1 }) });
  for (let i = 0; i < 40 && !late.session && !late.error; i++) { await x.run(0.2); await sleep(5); }
  assert.equal(late.error, null);
  assert.ok(late.session && late.readyAtStart, 'her run made once the tiles round her start were here');
  await x.run(5);
  assert.notEqual(late.session.result?.kind, 'grounding', 'not aground in deep water');
  assert.ok(late.area.depthAt(late.session.own.e, late.session.own.n) > 20, 'with the depth of her chart\'s tiles');
});

test('shared sea: a late joiner whose chart\'s tiles never come is told so, with no run made', async () => {
  const x = await sea({ seed: 48 });
  await x.begin();
  const late = x.join('cut', { fetchImpl: ownFetch({ fail: true }) });
  for (let i = 0; i < 20 && !late.session && !late.error; i++) { await x.run(0.2); await sleep(10); }
  assert.equal(late.session, null);
  assert.match(String(late.error?.message), /did not come/);
});

test('shared sea: her ship handed back far off waits for her chart there, then agrees with the host\'s', async () => {
  const x = await sea({ seed: 49 });
  // The gulf's tile (39.6°N 17.2°E: row 9, column 23) comes only when the test lets it.
  const fetchImpl = ownFetch({ held: ['t/9-23.bin'] });
  const a = x.join('g0', { fetchImpl });
  x.hub.flush();
  await x.begin();
  for (let i = 0; i < 40 && !a.session; i++) { await x.run(0.2); await sleep(5); }
  assert.ok(a.session);
  // The host's chart there, as the host's own page has it: to compare depths with hers.
  assert.ok(await x.hostArea.prepareAt(39.6, 17.2));
  a.session.setTelegraph(3);
  await x.run(5);
  const seat = a.st.seat.seat;
  // Netplay takes her for gone, her link alive: the host steers her ship, and it is in the open Ionian
  // now in the Gulf of Taranto (on another of the chart's tiles, one her chart has not got).
  x.hostLink.emit('player-leave', { id: 'g0' });
  assert.equal(x.host.seats.get(seat).state, 'bot');
  const [e, n] = x.hs.projection.toEN(39.6, 17.2);
  Object.assign(x.host.world.shipOf(seat), { e, n });
  assert.equal(a.area.basin.readyLL(39.6, 17.2), false, 'her chart has no tiles there yet');
  // Her next report: hers again, handed over as the host has her.
  for (let i = 0; i < 20 && !a.st.taking; i++) await x.run(0.1);
  assert.ok(a.st.taking, 'her run waits on the chart there');
  assert.equal(x.host.seats.get(seat).state, 'human');
  const t0 = a.session.time;
  a.st.tick(1, x.ms += 1000);
  assert.equal(a.session.time, t0, 'no steps meanwhile');
  await x.run(1);
  assert.ok(a.st.taking, 'still waiting while the tile is held');
  assert.equal(a.session.result, null);
  fetchImpl.release();
  for (let i = 0; i < 40 && a.st.taking; i++) { await x.run(0.1); await sleep(5); }
  assert.ok(!a.st.taking);
  await x.run(5);
  assert.equal(a.session.result, null, 'her run goes on');
  assert.equal(x.host.seats.get(seat).state, 'human', 'and the host has her as his trainee\'s');
  const there = x.host.world.shipOf(seat), d = apart(a.session.projection, a.session.own, x.hs.projection, there);
  assert.ok(d < 60, `where the host has her: ${d.toFixed(1)} m`);
  // The same water under her on both charts: hers where she is, the host's where he has her.
  const mine = a.area.depthAt(a.session.own.e, a.session.own.n), his = x.hostArea.depthAt(there.e, there.n);
  assert.ok(mine > 100 && Math.abs(mine - his) < 5, `depth: hers ${mine.toFixed(1)} m, the host's ${his.toFixed(1)} m`);
});

test('shared sea: her ship handed back where her chart never comes ends her run, saying so', async () => {
  const x = await sea({ seed: 50 });
  let cut = false;
  const base = ownFetch();
  const a = x.join('g0', { fetchImpl: async (url) => (cut && /\/t\//.test(String(url)) ? { ok: false, status: 503 } : base(url)) });
  x.hub.flush();
  await x.begin();
  for (let i = 0; i < 40 && !a.session; i++) { await x.run(0.2); await sleep(5); }
  await x.run(3);
  cut = true;
  const seat = a.st.seat.seat;
  x.hostLink.emit('player-leave', { id: 'g0' });
  const [e, n] = x.hs.projection.toEN(39.6, 17.2);
  Object.assign(x.host.world.shipOf(seat), { e, n });
  for (let i = 0; i < 40 && !a.session.result; i++) { await x.run(0.1); await sleep(5); }
  assert.match(String(a.session.result?.text), /could not be loaded/);
});

test('shared sea: a newcomer never starts off the chart, though the fleet is at its edge', async () => {
  const x = await sea({ seed: 46, voyage: 'free-gibraltar' });
  await x.begin();
  const P = x.hostArea.projection;
  // The instructor eastbound just inside the meridian of 6°W, where the chart ends: astern is off it.
  const [e, n] = P.toEN(35.85, -5.995);
  Object.assign(x.hs.own, { e, n, heading: 90 });
  const late = x.join('late');
  await x.run(1);
  assert.ok(late.session, 'her run under way');
  const st = x.host.seats.get(late.st.seat.seat).start, A = x.hostArea.projection;
  const [lat, lon] = A.toLatLon(st.e, st.n);
  assert.ok(lon > -6 && x.hostArea.covers(st.e, st.n), `on the chart: ${lat.toFixed(4)}, ${lon.toFixed(4)}`);
});

test('shared sea: a station whose host has gone quiet ends her run, though her link stays up', async () => {
  const x = await sea();
  const a = x.join('g0');
  x.hub.flush();
  const shown = [];
  x.hostLink.listing = { set: (o) => shown.push(o) };
  await x.begin();
  await x.run(3);
  assert.equal(a.session.result, null);
  assert.deepEqual(shown.at(-1), { taken: 2 }, 'the list told what is taken');
  // The host says nothing more that is his snapshot (garbage under his name is not); the other
  // stations' reports keep netplay's link up (no net:down).
  for (let t = 0; t < HOST_GONE_S - 1; t += 0.5) {
    x.ms += 500;
    if (t % 2 === 0) a.link.emit(MSG.snap, { k: 'x' }, { id: a.link.hostId });
    a.st.tick(0.5, x.ms); a.session.advance(0.5);
  }
  assert.equal(a.session.result, null, 'not yet');
  for (let t = 0; t < 2; t += 0.5) { x.ms += 500; a.st.tick(0.5, x.ms); a.session.advance(0.5); }
  assert.equal(a.session.result?.kind, 'ended');
});

test('shared sea: her own page asleep past HOST_GONE_S is not the host\'s silence', async () => {
  const x = await sea();
  const a = x.join('g0');
  x.hub.flush();
  await x.begin();
  await x.run(3);
  // A laptop's lid shut 40 s: the host runs on, his snapshots wait for her page to wake.
  for (let t = 0; t < HOST_GONE_S + 10; t += 0.5) { x.ms += 500; x.hs.advance(0.5); x.host.tick(0.5); }
  a.st.tick(0.5, x.ms);
  assert.equal(a.session.result, null, 'her first frame awake does not end her run');
});

test('shared sea: the host\'s set-up message names the voyage; another area\'s names none', async () => {
  const x = await sea();
  const a = x.join('g0');
  const seen = [];
  a.link.on(MSG.setup, (d) => seen.push(d));
  x.hub.flush();
  assert.ok(seen.length && seen[0].vy === VOYAGE && isRoomFrame(seen[0].fr));
  // The exercise's date, every bridge's voyage log on the one calendar.
  assert.match(seen[0].d0, /^\d{4}-\d\d-\d\d$/);
  assert.equal(decodeSetup(seen[0]).d0, seen[0].d0);
  assert.equal(decodeSetup({ ...seen[0], d0: 'tomorrow' }), null);
  // Only a real day of the calendar.
  for (const d0 of ['2026-13-01', '2026-02-30', '2026-00-10']) assert.equal(decodeSetup({ ...seen[0], d0 }), null, d0);
  assert.equal(decodeSetup({ ...seen[0], d0: '2028-02-29' }).d0, '2028-02-29');
});

test('shared sea: on a passage the instructor\'s cards show each ship\'s passage made good, as her own bridge reckons it', async () => {
  const x = await sea({ voyage: 'gibraltar-portsaid' });
  const a = x.join('g0');
  x.hub.flush();
  await x.begin();
  x.hs.setTelegraph(4);
  a.session.setTelegraph(4);
  // Her voyage log's clock the host's: its date, and her run's start at the host's time.
  assert.equal(a.start.net.date0, x.prep.date0);
  assert.match(x.prep.date0, /^\d{4}-\d\d-\d\d$/);
  assert.equal(a.start.net.t0, a.start.setup.k * 0.25);
  await x.run(60);
  // (A station's start may be astern of the passage's first waypoint: nothing made good yet.)
  for (const c of x.host.cards()) {
    const own = c.mine ? x.hs : a.session, mine = own.scenario.progress(own.own);
    assert.ok(c.made >= 0 && c.made < 0.01 && Math.abs(c.made - mine) < 1e-4 && (!c.mine || c.made > 0), `${c.name}: ${c.made} vs ${mine}`);
  }
  // Her run ended by her passage made (her bridge's word, in her debrief): her card whole, wherever the host reckons her.
  const done = a.session.scenario.done;
  a.session.scenario.done = (o) => o === a.session.own || done(o);
  await x.run(2);
  assert.equal(a.session.result?.passage, true, a.session.result?.text);
  const cards = x.host.cards();
  assert.deepEqual(cards.map((c) => [c.mine, c.made === 1]), [[true, false], [false, true]], JSON.stringify(cards.map((c) => c.made)));
});

test('shared sea: a station\'s NAVTEX dates its messages on the exercise\'s day, the host\'s, not her page\'s', async () => {
  const x = await sea();
  const a = x.join('g0');
  // (The host's day another than hers.)
  x.hub.drop = (m) => { if (m.type === MSG.setup && m.data?.d0) m.data.d0 = '2028-02-29'; return false; };
  x.hub.flush();
  await x.begin();
  assert.equal(a.start.net.date0, '2028-02-29');
  assert.match(a.session.navtex.dtg(), /^29\d{4} UTC FEB 28$/);
});
