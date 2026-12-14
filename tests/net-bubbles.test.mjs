// M4: traffic bubbles on the shared Mediterranean. Six ships hundreds of miles apart each have traffic
// of their own; a vessel between two bubbles is for one of them, and changes bubble once only; the relays
// carry the traffic in a budget; a station draws only the traffic near her; and the host's verdicts hold
// wherever on the basin a collision is.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadMed } from '../js/areas/med.js';
import { createSession } from '../js/sim.js';
import { createSeats } from '../js/net/seats.js';
import { createWorld } from '../js/net/world.js';
import { createWireFrame } from '../js/net/frame.js';
import { createRemoteTraffic, STALE_S } from '../js/net/mirror.js';
import { BUBBLE_GUIDE, createBubbles } from '../js/net/bubbles.js';
import { decodeShips, decodeSnap, encodeShips, encodeSnap, seatId } from '../js/net/codec.js';
import { makeShipSpec, mulberry32 } from '../js/colreg/sim-core.js';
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

test('shared sea: on the relays a snapshot keeps to its budget; the traffic in an encounter is always in it, the rest before a station would forget her', async () => {
  const { world, ships } = await farWorld({ seed: 43, density: 'heavy' });
  for (let t = 0; t < 120; t += STEP) world.step(STEP);
  // Six bubbles of heavy traffic fit the relays' budget as they are…
  const all = JSON.stringify(world.snapshot(1, 1, false)).length;
  assert.ok(all <= RELAY_SNAP_BYTES, `six bubbles' heavy traffic in ${all} bytes`);
  // …so it is tried at 60% of what they need, as a larger sea's would be.
  const budget = Math.round(all * 0.6);
  const last = new Map(), gaps = [];
  let k = Math.round(world.time / STEP), worst = 0;
  for (let i = 0; i < 120; i++) {
    for (let j = 0; j < 5; j++) world.step(STEP);     // 2 Hz
    k += 5;
    const snap = world.snapshot(k, 1, false, { bytes: budget });
    const size = JSON.stringify(snap).length;
    worst = Math.max(worst, size);
    const m = decodeSnap(snap);
    assert.equal(m.humans.length, 6, 'every trainee\'s ship in each');
    const named = new Set(m.ai.map((r) => r.id));
    const core = moving(world).filter((s) => ships.some((h) => near(h, s) <= BUBBLE_GUIDE.coreM));
    for (const s of core) assert.ok(named.has(s.id), `vessel ${s.id} in an encounter named`);
    // Over the budget only with the encounters' traffic alone.
    assert.ok(size <= budget || named.size === core.length, `${size} bytes of ${budget}`);
    for (const id of named) {
      if (last.has(id)) gaps.push((k - last.get(id)) * STEP);
      last.set(id, k);
    }
  }
  // With no room at all, the traffic in an encounter still goes, and nothing else.
  const room = decodeSnap(world.snapshot(k + 5, 1, false, { bytes: 1 }));
  const core = world.traffic.ships.filter((s) => s.seat === undefined && s.alive !== false && !['helmed', 'anchored', 'moored'].includes(s.mode))
    .filter((s) => ships.some((h) => near(h, s) <= BUBBLE_GUIDE.coreM));
  assert.ok(core.length >= 3, `${core.length} in an encounter`);
  assert.deepEqual(room.ai.map((r) => r.id).sort(), core.map((s) => s.id).sort());
  const longest = Math.max(...gaps);
  assert.ok(longest < STALE_S / 1.5, `every vessel named well within the ${STALE_S} s a station keeps her unnamed (longest gap ${longest.toFixed(1)} s, largest snapshot ${worst} bytes)`);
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
  for (const [kind, want] of [['relay', RELAY_SNAP_BYTES], ['peer', Infinity]]) {
    const { host, run } = await sharedSea(kind);
    const seen = new Set(), snapshot = host.world.snapshot;
    host.world.snapshot = (k, w, p, o) => { seen.add(o?.bytes); return snapshot(k, w, p, o); };
    run(2);
    assert.deepEqual([...seen], [want], kind);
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
