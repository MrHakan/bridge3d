// M4: traffic bubbles on the shared Mediterranean. Six ships hundreds of miles apart each have traffic
// of their own; a vessel between two bubbles is for one of them, and changes bubble once only; the relays
// carry the traffic in a budget; a station draws only the traffic near her; and the host's verdicts hold
// wherever on the basin a collision is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadMed } from '../js/areas/med.js';
import { loadArea } from '../js/areas/areas.js';
import { createSession } from '../js/sim.js';
import { createSeats } from '../js/net/seats.js';
import { createWorld } from '../js/net/world.js';
import { createWireFrame } from '../js/net/frame.js';
import { createRemoteTraffic, STALE_S } from '../js/net/mirror.js';
import { BUBBLE_GUIDE, createBubbles } from '../js/net/bubbles.js';
import { decodeShips, decodeSnap, encodeShips, encodeSnap, seatId } from '../js/net/codec.js';
import { createOwnShip, makeShipSpec, mulberry32 } from '../js/colreg/sim-core.js';
import { createProjection } from '../js/chart/geo.js';
import { STEP } from '../js/sim.js';
import { createNetHost, createNetStation, RELAY_SNAP_BYTES } from '../js/net/session.js';
import { createHub } from './helpers/fake-net.mjs';

const root = new URL('../', import.meta.url);
const NM = 1852;
const disk = async (url) => {
  try {
    const b = readFileSync(new URL(url, root));
    return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) };
  } catch { return { ok: false, status: 404 }; }
};
const OPTS = { density: 'light', visibility: 'clear', sea: 'moderate', precip: 'none', ais: 'required', daylight: 'day', mode: 'training', drill: 1 };

/** Six places in open water across the basin, hundreds of miles apart. */
const FAR = [[37.6, 3.2], [39.6, 12.4], [36.6, 18.8], [34.2, 23.6], [33.9, 28.6], [41.6, 6.0]];

/** The host's world on the Mediterranean with a ship at each of `where` ([lat, lon]), lying stopped. */
async function farWorld({ seed = 41, density = 'moderate', where = FAR } = {}) {
  const area = await loadMed({ fetchImpl: disk, voyage: 'free-malta' });
  const seats = createSeats({ seed });
  const world = createWorld({ area, seed, density, seats, frame: createWireFrame(area.projection) });
  const ships = where.map(([lat, lon], i) => {
    const seat = seats.claim(`p${i}`, { ship: 'ferry', name: `S${i}` });
    const [e, n] = area.projection.toEN(lat, lon);
    return world.addSeat(seat, { e, n, heading: 90, speed: 0 });
  });
  return { area, seats, world, ships };
}
const moving = (world) => world.traffic.ships.filter((s) => s.seat === undefined && s.alive !== false && s.mode === 'route');
const near = (a, b) => Math.hypot(a.e - b.e, a.n - b.n);
const wire = (m) => JSON.parse(JSON.stringify(m));

test('bubbles: ships close together share one, named for its lowest seat whoever came first; they part only well apart', () => {
  const b = createBubbles();
  const ship = (seat, e, n = 0) => ({ seat, e, n });
  const a = ship(3, 0), c = ship(1, 5 * NM), d = ship(4, 100 * NM);
  let g = b.update([d, a, c]);
  assert.deepEqual(g.map((x) => [x.id, x.ships.map((s) => s.seat)]), [[1, [1, 3]], [4, [4]]]);
  assert.deepEqual(b.update([c, d, a]).map((x) => x.id), [1, 4], 'the same whatever the order');
  // 7 nm apart: joined at 5, still joined (BUBBLE_GUIDE.splitM 8 nm); 9 nm: two bubbles.
  c.e = 7 * NM;
  assert.equal(b.update([a, c, d]).length, 2);
  c.e = 9 * NM;
  g = b.update([a, c, d]);
  assert.deepEqual(g.map((x) => x.id), [1, 3, 4]);
  // Apart, 7 nm is not near enough to join again (joinM 6 nm).
  c.e = 7 * NM;
  assert.equal(b.update([a, c, d]).length, 3);
});

test('bubbles: a vessel between two is for the nearer, and changes bubble once the other is nearer by the margin', () => {
  const b = createBubbles();
  const A = { seat: 0, e: 0, n: 0 }, B = { seat: 1, e: 20 * NM, n: 0 };
  b.update([A, B]);
  const v = { e: 9.5 * NM, n: 0 };
  assert.equal(b.assign(v).id, 0);
  v.e = 10.4 * NM;    // B nearer by 0.8 nm: still A's
  assert.equal(b.assign(v).id, 0);
  assert.equal(b.handovers, 0);
  v.e = 10.6 * NM;    // by 1.2 nm: B's
  assert.equal(b.assign(v).id, 1);
  assert.equal(v.cell, 1);
  assert.equal(b.handovers, 1);
  v.e = 9.6 * NM;     // back towards A by less than the margin: B's still, no flapping
  assert.equal(b.assign(v).id, 1);
  assert.equal(b.handovers, 1);
  // Her bubble gone (its ship out): the nearest one's.
  b.update([A]);
  assert.equal(b.assign(v).id, 0);
  assert.equal(b.handovers, 2);
});

test('shared sea: six ships hundreds of miles apart each have traffic of their own, made round her', async () => {
  const { world, ships } = await farWorld();
  const check = (when, least) => {
    const traffic = moving(world);
    for (const ship of ships) {
      const mine = traffic.filter((s) => s.cell === ship.seat);
      const round = mine.filter((s) => near(s, ship) < 12 * NM);
      assert.ok(round.length >= least, `${when}: seat ${ship.seat}, ${round.length} of her traffic round her`);
      assert.equal(round.length, mine.length, `${when}: and all of it round her`);
    }
    // The density's quota (moderate: 8 under way) each, not one quota for the basin.
    assert.ok(traffic.length >= 6 * 5 && traffic.length <= 6 * 8 + 6, `${when}: ${traffic.length} under way`);
  };
  // At once, as a run's start has (the top-up's first round is at 6 s)…
  for (let t = 0; t < 8; t += STEP) world.step(STEP);
  assert.equal(world.bubbles.groups.length, 6);
  check('at once', 5);
  // …and kept up to the quota as her traffic passes and goes: each bubble's meetings staggered among its
  // own (were they among all six bubbles', there would be no room for them).
  for (let t = 0; t < 1200; t += STEP) world.step(STEP);
  check('twenty minutes on', 7);
});

test('shared sea: on the relays a snapshot keeps to its budget; the traffic in an encounter is always in it, and no vessel goes unnamed as long as a station would keep her', async () => {
  // At the relays' cadence (2 Hz) and their fastest warp (×4): a snapshot every 2 s of the run.
  const every = Math.round((4 * 0.5) / STEP), overdue = STALE_S / 2 / STEP;
  for (const share of [0.85, 0.6, 0]) {
    const { world, ships } = await farWorld({ seed: 43, density: 'heavy' });
    for (let t = 0; t < 120; t += STEP) world.step(STEP);
    // Six bubbles of heavy traffic fit the relays' budget as they are…
    const all = JSON.stringify(world.snapshot(1, 1, false)).length;
    assert.ok(all <= RELAY_SNAP_BYTES, `six bubbles' heavy traffic in ${all} bytes`);
    // …so it is tried at 85% and 60% of what they need, as a larger sea's would be; and with no room at
    // all beyond the trainees' ships, where the encounters alone would take it all.
    const budget = share ? Math.round(all * share) : 1;
    const last = new Map();
    let k = Math.round(world.time / STEP), worst = 0, longest = 0, encounters = 0;
    for (let i = 0; i < 150; i++) {
      for (let j = 0; j < every; j++) world.step(STEP);
      k += every;
      const traffic = world.traffic.ships.filter((s) => s.seat === undefined && s.alive !== false && !['helmed', 'anchored', 'moored'].includes(s.mode));
      // A vessel new since the last snapshot came at the soonest just after it.
      for (const s of traffic) if (!last.has(s.id)) last.set(s.id, k - every);
      const snap = world.snapshot(k, 4, false, { bytes: budget });
      const size = JSON.stringify(snap).length;
      worst = Math.max(worst, size);
      const m = decodeSnap(snap);
      assert.equal(m.humans.length, 6, 'every trainee\'s ship in each');
      const named = new Set(m.ai.map((r) => r.id));
      const core = new Set(traffic.filter((s) => ships.some((h) => near(h, s) <= BUBBLE_GUIDE.coreM)).map((s) => s.id));
      encounters = Math.max(encounters, core.size);
      for (const id of core) assert.ok(named.has(id), `vessel ${id} in an encounter named`);
      // Over the budget only with the encounters' traffic, and vessels a station would soon forget.
      assert.ok(size <= budget || m.ai.every((r) => core.has(r.id) || k - last.get(r.id) >= overdue), `${share}: ${size} bytes of ${budget}`);
      for (const s of traffic) {
        longest = Math.max(longest, (k - last.get(s.id)) * STEP);
        if (named.has(s.id)) last.set(s.id, k);
      }
    }
    assert.ok(encounters >= 3, `${encounters} in an encounter at once`);
    // Never sent, left out at the end, or between two: each well within what a station keeps unnamed.
    // Where the budget leaves room enough, by turns alone, before any is overdue.
    const limit = share > 0.8 ? STALE_S / 2 : STALE_S * 0.75;
    assert.ok(longest < limit, `${share}: every vessel named within ${limit} s (a station keeps one unnamed ${STALE_S} s) (longest gap ${longest.toFixed(1)} s, largest snapshot ${worst} bytes)`);
  }
});

test('shared sea: the traffic in an encounter is measured where the host has it, not on the wire\'s frame', async () => {
  const { area, world, ships } = await farWorld({ where: [FAR[1]] });
  for (let t = 0; t < 8; t += STEP) world.step(STEP);
  // The room opened far south of where the host's frame is now: its miles east are some 16% longer.
  world.frame.follow(area.projection);
  const room = createWireFrame(createProjection(20, area.projection.lon0));
  room.follow(area.projection);
  const shifted = createWorld({ area, seed: 41, density: 'moderate', seats: createSeats({ seed: 41 }), frame: room });
  const ship = shifted.addSeat(createSeats({ seed: 41 }).claim('p', { ship: 'ferry', name: 'S' }), { e: ships[0].e, n: ships[0].n, heading: 90, speed: 0 });
  for (let t = 0; t < 8; t += STEP) shifted.step(STEP);
  const vessel = shifted.traffic.ships.find((s) => s.seat === undefined && s.mode === 'route');
  Object.assign(vessel, { e: ship.e + 2.9 * NM, n: ship.n });
  const m = decodeSnap(shifted.snapshot(1, 1, false, { bytes: 1 }));
  const row = m.ai.find((r) => r.id === vessel.id), at = m.humans[0];
  assert.ok(row, 'the vessel 2.9 nm off is in the encounter\'s traffic');
  assert.ok(Math.hypot(row.e - at.e, row.n - at.n) > BUBBLE_GUIDE.coreM, 'though the wire\'s frame has her beyond 3 nm');
});

test('shared sea: a ship whose run is over has no traffic made round her; the traffic left there counts for no bubble, and the instructor\'s ship is kept clear of', async () => {
  // Her ship some 360 nm off, with and without the instructor's (north of the other, and east: a tow's
  // barge where seed 2381 puts one); and 10 nm off, where the traffic left round her is in the other's sea.
  const cases = [
    { withHost: true, seed: 7, where: [FAR[1], FAR[2]], off: [0, 6.1] },
    { withHost: false, seed: 7, where: [FAR[1], FAR[2]] },
    { withHost: true, seed: 2381, where: [FAR[1], FAR[2]], off: [6.1, 0] },
    { withHost: false, seed: 7, where: [[FAR[2][0] + 10 / 60, FAR[2][1]], FAR[2]], close: true }
  ];
  for (const { withHost, seed, where, off, close } of cases) {
    const { seats, world, ships } = await farWorld({ seed, density: 'heavy', where });
    const [done, on] = ships;
    // The instructor's ship, 6.1 nm from the second trainee's: a bubble of her own, and its traffic near her.
    let own = null;
    if (withHost) {
      const hostSeat = seats.claim('host', { ship: 'ferry', name: 'H' }, 'instructor');
      own = createOwnShip(world.seatSpec(hostSeat), { e: on.e + off[0] * NM, n: on.n + off[1] * NM, heading: 90, speed: 0 });
      world.setHostShip(hostSeat, own);
    }
    const step = (s) => { for (let t = 0; t < s; t += STEP) world.traffic.step(STEP, own); };
    // Where each vessel is when first seen (at most a few seconds after she joins).
    let closest = Infinity;
    const seen = new Set();
    // Every vessel, a tow's barge too.
    const watch = () => { if (own) for (const s of world.traffic.ships) if (s.seat === undefined && s.alive !== false && !seen.has(s.id)) { seen.add(s.id); closest = Math.min(closest, near(s, own)); } };
    step(8);
    watch();
    // The first trainee's run is over: her ship lies stopped, and no more traffic is made for her. Without
    // the instructor's ship hers is the first helmed one, which sim-core would top the traffic up round.
    seats.out(done.seat);
    done.speed = 0;
    // 10 nm off, the other sails on east at 12 kn (the world reckons her on): the traffic left round
    // the ship whose run is over is in her sea a while.
    if (close) Object.assign(on, { heading: 90, speed: 12 * 0.514444 });
    const there = (r = 30 * NM) => moving(world).filter((s) => near(s, done) < r);
    const before = new Set(there().map((s) => s.id));
    assert.ok(before.size >= 5, `${before.size} round her as her run ends`);
    let least = Infinity;
    for (let i = 0; i < 400; i++) {
      step(3);
      watch();
      if (i < 100) continue;
      least = Math.min(least, moving(world).filter((s) => near(s, on) < 12 * NM).length);
    }
    assert.equal(world.bubbles.groups.length, withHost ? 2 : 1);
    // The vessels left round her ship (some 360 nm off) are for the nearer bubble, and count in none:
    // the other's sea is kept up to the quota (heavy: 12 under way) all the while, and none is made round her.
    // 10 nm off, what is left round her ship counts only within the traffic's reach of the other's (sim-core's
    // 16 km): counted to 26 nm, it keeps that sea below 12 (seed 7).
    assert.ok(least >= (close ? 12 : 7), `${seed} ${withHost}: ${least} at the least round the second trainee's ship`);
    if (!close) assert.deepEqual(there().filter((s) => !before.has(s.id)).map((s) => s.id), [], 'no vessel made round her since');
    if (!own) continue;
    assert.ok(moving(world).filter((s) => near(s, own) < 12 * NM).length >= 5, 'traffic round the instructor\'s');
    assert.ok(closest > 2500, `no vessel joins within 2.5 km of the instructor's ship (closest ${Math.round(closest)} m)`);
  }
});

test('shared sea: the room closed, the host\'s chart gives up the bubbles\' tiles', async () => {
  const { area, world } = await farWorld({ where: FAR.slice(0, 3) });
  const held = new Set(), release = area.basin.release, want = area.basin.want;
  area.basin.want = (lat, lon, near, owner) => { held.add(owner); return want.call(area.basin, lat, lon, near, owner); };
  area.basin.release = (owner) => { held.delete(owner); return release.call(area.basin, owner); };
  for (let t = 0; t < 8; t += STEP) world.step(STEP);
  assert.equal(held.size, 3, 'a window round each bubble');
  world.close();
  assert.equal(held.size, 0);
});

test('open ocean: every ship of an encounter, a tow\'s barge too, joins clear of the helmed ships', async () => {
  const area = await loadArea('ocean');
  for (const seed of [633]) {
    const seats = createSeats({ seed });
    const world = createWorld({ area, seed, density: 'heavy', seats, frame: createWireFrame(area.projection) });
    const hostSeat = seats.claim('host', { ship: 'ferry', name: 'H' }, 'instructor');
    // 200 nm from where the traffic began (the bubble's own, then), the instructor's ship 6.1 nm east of
    // the trainee's: seed 633 has a tow join there, her barge 2.49 km off one of them but for the guard.
    const own = createOwnShip(world.seatSpec(hostSeat), { e: 6.1 * NM, n: 200 * NM, heading: 90, speed: 0 });
    world.setHostShip(hostSeat, own);
    const on = world.addSeat(seats.claim('p0', { ship: 'ferry', name: 'S0' }), { e: 0, n: 200 * NM, heading: 90, speed: 0 });
    // The vessels that join from now on.
    const seen = new Set(world.traffic.ships.map((s) => s.id)), first = seen.size;
    let closest = Infinity;
    for (let t = 0; t < 60; t += STEP) {
      world.traffic.step(STEP, own);
      for (const s of world.traffic.ships) if (s.seat === undefined && s.alive !== false && !seen.has(s.id)) {
        seen.add(s.id);
        closest = Math.min(closest, near(s, own), near(s, on));
      }
    }
    assert.ok(seen.size - first >= 3, `${seed}: vessels joining (${seen.size - first})`);
    assert.ok(closest > 2500, `${seed}: no vessel joins within 2.5 km of a helmed ship (closest ${Math.round(closest)} m)`);
  }
});

test('shared sea: the host leaving gives up its chart\'s windows round the bubbles', async () => {
  const hub = createHub({ kind: 'peer' });
  const area = await loadMed({ fetchImpl: disk, voyage: 'free-malta' });
  const held = new Set(), release = area.basin.release, want = area.basin.want;
  area.basin.want = (lat, lon, near, owner) => { if (owner) held.add(owner); return want.call(area.basin, lat, lon, near, owner); };
  area.basin.release = (owner) => { held.delete(owner); return release.call(area.basin, owner); };
  const host = createNetHost(hub.host(), { area, areaId: 'med', seed: 5, opts: OPTS, me: { ship: 'container', loading: 'loaded', name: 'Instructor' } });
  const hs = createSession(area, { seed: 5, ...OPTS, net: host.prepare() });
  host.begin(hs);
  for (let t = 0; t < 8; t += 0.1) { hs.advance(0.1); host.tick(0.1); hub.flush(); }
  assert.equal(held.size, 1, 'a window round the instructor\'s bubble');
  host.close();
  assert.equal(held.size, 0);
});

test('shared sea: a collision hundreds of miles from the host is judged for both ships, each naming the other', async () => {
  const { world, ships } = await farWorld({ where: [[36.0, 14.65], [33.9, 28.6], [33.9, 28.6005]] });
  const [, b, c] = ships;
  // Two trainees' ships off the Levant, end on: the host's referee is some 750 nm away.
  Object.assign(b, { heading: 90, speed: 3 });
  Object.assign(c, { heading: 270, speed: 3 });
  let hits = [];
  for (let t = 0; t < 60 && !hits.length; t += STEP) { world.step(STEP); hits = world.collisions(); }
  assert.deepEqual(hits.map((h) => [h.seat, h.with]).sort(), [[1, seatId(2)], [2, seatId(1)]]);
  assert.equal(world.collisions().length, 0, 'once');
});

test('station: the traffic far from her is named and kept, never drawn; she draws it once it is near', () => {
  const own = { e: 0, n: 0 };
  const interest = (p, drawn) => Math.hypot(p.e - own.e, p.n - own.n) < (drawn ? BUBBLE_GUIDE.interestOutM : BUBBLE_GUIDE.interestM);
  const m = createRemoteTraffic({ selfId: seatId(1), near: interest });
  const spec = makeShipSpec('container', mulberry32(1), { L: 200 });
  const ship = (id, mode = 'route') => ({ id, spec, mode, status: 'underway', ais: null });
  assert.ok(m.applyShips(decodeShips(wire(encodeShips({ r: 0, full: true, add: [ship(5), ship(6), ship(seatId(0), 'helmed')] })))));
  const row = (id, e) => ({ id, e, n: 0, heading: 90, speed: 5, status: 'underway', rot: 0, drift: [0, 0] });
  const human = (e) => row(seatId(0), e);
  const snapOf = (s) => decodeSnap(wire(encodeSnap({ w: 1, p: false, ...s })));
  m.applySnap(snapOf({ k: 1, r: 0, humans: [human(200 * NM)], ai: [row(5, 10 * NM), row(6, 100 * NM)] }), 1);
  assert.deepEqual(m.ships.map((s) => s.id).sort(), [seatId(0), 5], 'a trainee\'s ship far off is drawn; the far traffic not');
  assert.ok(m.byId(6), 'but kept');
  m.applySnap(snapOf({ k: 2, r: 0, humans: [human(200 * NM)], ai: [row(5, 25 * NM), row(6, 100 * NM)] }), 2);
  assert.ok(m.ships.includes(m.byId(5)), 'drawn until well out');
  m.applySnap(snapOf({ k: 3, r: 0, humans: [human(200 * NM)], ai: [row(5, 27 * NM), row(6, 20 * NM)] }), 3);
  assert.deepEqual(m.ships.map((s) => s.id).sort(), [seatId(0), 6]);
  assert.ok(Math.abs(m.byId(6).e - 20 * NM) < 1, 'placed where the snapshot has her');
  // Kept while named, far off for longer than the mirror keeps a ship unnamed; placed again once near, no
  // list asked for.
  for (let t = 4; t < 40; t++) assert.deepEqual(m.applySnap(snapOf({ k: t * 10, r: 0, humans: [], ai: [row(5, 30 * NM)] }), t), []);
  assert.ok(m.byId(5) && !m.ships.includes(m.byId(5)));
  assert.deepEqual(m.applySnap(snapOf({ k: 400, r: 0, humans: [], ai: [row(5, 12 * NM)] }), 40), []);
  assert.ok(m.ships.includes(m.byId(5)));
});

/** A host and one station on the Mediterranean over a link of `kind`, the exercise begun. */
async function sharedSea(kind, seed = 45) {
  const hub = createHub({ kind });
  const hostLink = hub.host();
  const hostArea = await loadMed({ fetchImpl: disk, voyage: 'free-malta' });
  const host = createNetHost(hostLink, { area: hostArea, areaId: 'med', seed, opts: OPTS, me: { ship: 'container', loading: 'loaded', name: 'Instructor' } });
  const link = hub.guest('g0');
  let ms = 0, start = null;
  const st = createNetStation(link, { ship: 'ferry', loading: 'loaded', name: 'g0' }, { now: () => ms });
  st.on('start', (v) => { start = v; });
  st.tick(0.1, ms);
  hub.flush();
  const hs = createSession(hostArea, { seed, ...OPTS, net: host.prepare() });
  host.begin(hs);
  hub.flush();
  const area = await loadMed({ fetchImpl: disk, voyage: start.setup.vy });
  const session = createSession(area, { seed: start.setup.seed, ...start.setup.opts, ship: 'ferry', net: start.net });
  st.attach(session);
  const run = (s) => { for (let t = 0; t < s; t += 0.1) { ms += 100; hs.advance(0.1); host.tick(0.1); st.tick(0.1, ms); session.advance(0.1); hub.flush(); } };
  return { host, hs, session, start, run };
}

test('shared sea: the snapshots keep to the relays\' budget on the relays only', async () => {
  for (const [kind, relays] of [['relay', true], ['peer', false]]) {
    const { host, run } = await sharedSea(kind);
    const seen = new Set(), snapshot = host.world.snapshot;
    host.world.snapshot = (k, w, p, o) => { seen.add(o?.bytes); return snapshot(k, w, p, o); };
    run(2);
    assert.ok(seen.size > 0, kind);
    // On the relays the budget less the clock's ask the snapshot carries on a shared sea (js/net/warp.js).
    for (const b of seen) assert.ok(relays ? b < RELAY_SNAP_BYTES && b >= RELAY_SNAP_BYTES - 32 : b === Infinity, `${kind}: ${b}`);
  }
});

test('shared sea: a station draws the traffic of her own sea only, though the host runs a bubble hundreds of miles off', async () => {
  const { host, hs, start, run } = await sharedSea('peer');
  run(2);
  // Another trainee's ship off the Levant, hundreds of miles from her: a bubble of traffic of its own.
  const seat = host.seats.claim('far', { ship: 'bulk', name: 'FAR' });
  const [fe, fn] = hs.projection.toEN(33.9, 28.6);
  const ship = host.world.addSeat(seat, { e: fe, n: fn, heading: 90, speed: 0 });
  run(8);
  const theirs = host.world.traffic.ships.filter((s) => s.cell === seat.seat && s.alive !== false);
  const ours = host.world.traffic.ships.filter((s) => s.seat === undefined && s.alive !== false && s.cell !== undefined && s.cell !== seat.seat);
  assert.ok(theirs.length >= 4 && ours.length >= 4, `${theirs.length} vessels made round hers, ${ours.length} round ours`);
  const mirror = start.net.traffic;
  for (const s of theirs) {
    assert.ok(mirror.byId(s.id), `vessel ${s.id}, ${(near(s, ship) / NM).toFixed(1)} nm from hers, named to ours`);
    assert.ok(!mirror.ships.includes(mirror.byId(s.id)), `and never drawn: ${(near(s, ship) / NM).toFixed(1)} nm from hers`);
  }
  for (const s of ours) assert.ok(mirror.ships.includes(mirror.byId(s.id)), `vessel ${s.id} round ours drawn`);
  assert.ok(mirror.ships.includes(mirror.byId(seatId(seat.seat))), 'the far trainee\'s ship is drawn, as every trainee\'s is');
});
