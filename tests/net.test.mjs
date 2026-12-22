// The multiplayer core (M15a): wire formats, a station's mirror of the host's traffic, its clock, the
// host's seats and world, and a host and a station running one exercise headless.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeArea } from '../js/areas/areas.js';
import { createSession, STEP } from '../js/sim.js';
import { createOwnShip, makeShipSpec, mulberry32, stepOwnShip, KN, NM } from '../js/colreg/sim-core.js';
import {
  MSG, HOST_TYPES, GUEST_TYPES, MAX_SEATS, MAX_SHIPS, encodePose, decodePose, encodeSnap, decodeSnap, encodeOwn, decodeOwn,
  encodeShip, decodeShip, encodeShips, decodeShips, decodeAisStatic, seatId, seatOf, encodeHello, decodeHello, NET_VERSION
} from '../js/net/codec.js';
import { createRemoteTraffic, BLEND_S, STALE_S } from '../js/net/mirror.js';
import { createClock, LEAD_S, MAX_STEPS } from '../js/net/clock.js';
import { createSeats } from '../js/net/seats.js';
import { createWorld, seatSpecSeed, START_SPACING_M, REFEREE_GUIDE } from '../js/net/world.js';
import { aisText } from '../js/ais.js';
import { AGENT_GUIDE } from '../js/fleet-agents.js';
import { createHash } from 'node:crypto';

function load(id) {
  const chart = JSON.parse(readFileSync(new URL(`../data/areas/${id}.json`, import.meta.url)));
  const buf = readFileSync(new URL(`../data/areas/${chart.grid.file}`, import.meta.url));
  return makeArea(chart, new Int16Array(buf.buffer, buf.byteOffset, buf.byteLength / 2));
}
const istanbul = load('istanbul');
/** Through the wire and back, as netplay carries it. */
const wire = (m) => JSON.parse(JSON.stringify(m));
const near = (a, b, eps, what) => assert.ok(Math.abs(a - b) <= eps, `${what}: ${a} vs ${b}`);

test('net codec: poses, snapshots and reports go through the wire and back', () => {
  const ship = { e: -1234.56, n: 98765.43, heading: 359.96, speed: 7.123, status: 'anchored', rot: -0.4567, drift: [0.12, -0.34] };
  const p = decodePose(wire(encodePose(ship, true)), true);
  near(p.e, ship.e, 0.05, 'e'); near(p.n, ship.n, 0.05, 'n'); near(p.speed, ship.speed, 0.005, 'speed');
  assert.equal(p.heading, 0, 'heading rounds within 0–359.9');
  assert.equal(p.status, 'anchored');
  near(p.rot, ship.rot, 0.0005, 'rot'); near(p.drift[0], 0.12, 0.005, 'drift e'); near(p.drift[1], -0.34, 0.005, 'drift n');

  const snap = decodeSnap(wire(encodeSnap({ k: 1200, w: 4, p: true, humans: [{ ...ship, id: seatId(2) }], ai: [{ ...ship, id: 17, status: 'underway' }] })));
  assert.equal(snap.k, 1200); assert.equal(snap.w, 4); assert.equal(snap.p, true);
  assert.equal(snap.humans[0].id, -12); assert.equal(seatOf(snap.humans[0].id), 2);
  assert.equal(snap.ai[0].id, 17); assert.equal(snap.ai[0].status, 'underway');

  const own = { ...ship, rudder: -12, helm: -10, telegraph: 3, engine: 0.61 };
  const r = decodeOwn(wire(encodeOwn({ n: 5, k: 300, own, steerMode: 'auto', setHeading: 271.25, flags: 3 })));
  assert.deepEqual(r.controls, { rudder: -12, helm: -10, telegraph: 3, engine: 0.61, steerMode: 'auto', setHeading: 271.3, mob: 'lost', over: false, sees: null, faults: [] });
  assert.equal(r.n, 5); assert.equal(r.k, 300); assert.equal(r.flags, 3);
  for (const t of HOST_TYPES) assert.ok(!GUEST_TYPES.has(t), `${t} is the host's alone`);
  assert.ok(Object.values(MSG).every((t) => HOST_TYPES.has(t) || GUEST_TYPES.has(t)));
});

test('net codec: anything malformed is dropped, never half-read', () => {
  const good = encodeSnap({ k: 1, w: 1, p: false, humans: [], ai: [{ id: 3, e: 0, n: 0, heading: 0, speed: 1, status: 'underway' }] });
  assert.ok(decodeSnap(good));
  const bad = [
    null, 'snap', {}, { ...good, k: -1 }, { ...good, k: 1.5 }, { ...good, w: 3 }, { ...good, p: true }, { ...good, a: 'x' },
    { ...good, a: [[3, 0, 0, 0, 1]] }, { ...good, a: [[3, 0, 0, 3600, 1, 0]] }, { ...good, a: [[3, NaN, 0, 0, 1, 0]] },
    { ...good, a: [[3, 0, 0, 0, 1, 99]] }, { ...good, a: [[-12, 0, 0, 0, 1, 0]] }, { ...good, a: [[3.5, 0, 0, 0, 1, 0]] },
    { ...good, h: [[3, 0, 0, 0, 1, 0, 0, 0, 0]] }, { ...good, a: Array(MAX_SHIPS + 1).fill(good.a[0]) },
    { ...good, h: Array(MAX_SEATS + 1).fill([-10, 0, 0, 0, 1, 0, 0, 0, 0]) }
  ];
  for (const m of bad) assert.equal(decodeSnap(m), null, JSON.stringify(m)?.slice(0, 80));
  assert.equal(decodeOwn({ n: 1, k: 1, f: 0, s: [0, 0, 0, 0, 0, 0, 0, 0], c: [99, 0, 0, 0, 0, 0] }), null, 'rudder beyond the stops');
  assert.equal(decodeOwn({ n: 1, k: 1, f: 0, s: [0, 0, 0, 0, 0, 0, 0, 0], c: [0, 0, 0, 0, 7, 0] }), null, 'no such steering mode');
  assert.equal(decodeOwn({ n: 1, k: 1, f: 0, s: [0, 0, 0, 0, 0], c: [0, 0, 0, 0, 0, 0] }), null, 'a pose without her motion');
  assert.equal(decodeShip({ id: 3, type: 'battleship', L: 100, T: 5, seed: 1, name: 'X', cl: 0, mode: 'route', ais: null }), null);
  assert.equal(decodeShip({ id: 3, type: 'tanker', L: 100, T: 5, seed: 1, name: 'X', cl: 0, mode: 'teleport', ais: null }), null);
  assert.equal(decodeAisStatic({ mmsi: 12345, cls: 'A', call: '', name: '', type: '', dims: [1, 1, 1, 1], draught: null }), undefined);
  assert.equal(decodeAisStatic({ mmsi: 271000001, cls: 'A', call: 'ab<i>', name: '', type: '', dims: [1, 1, 1, 1], draught: null }), undefined);
  assert.equal(decodeShips({ r: 1, full: 0, add: [], del: ['x'] }), null);
  // A station's hello: only the set-up's own ships and loadings, never a name off Object's prototype.
  assert.deepEqual(decodeHello(wire(encodeHello({ ship: 'ferry', loading: 'ballast', name: 'Sea Cat' }))), { ship: 'ferry', loading: 'ballast', name: 'SEA CAT', rejoin: null, proof: null });
  for (const bad of [{ ship: 'toString' }, { ship: '__proto__' }, { loading: 'toString' }, { loading: 'constructor' }, { name: 7 }, { rejoin: 'abc' }]) {
    assert.equal(decodeHello({ v: NET_VERSION, ship: 'ferry', loading: 'loaded', name: '', ...bad }), null, JSON.stringify(bad));
  }
  assert.deepEqual(decodeHello({ v: NET_VERSION + 1 }), { mismatch: true });
  // A ship whose particulars are not numbers is left out of the list, not the list's ruin.
  const sound = makeShipSpec('tanker', mulberry32(2), { L: 120 });
  const list = wire(encodeShips({ r: 1, add: [{ id: 3, spec: sound, mode: 'route' }, { id: 4, spec: { ...sound, T: NaN }, mode: 'route' }] }));
  assert.deepEqual(decodeShips(list).add.map((s) => s.id), [3]);
});

test('net codec: a ship is rebuilt on a station as the host built her', () => {
  const rng = mulberry32(5);
  const spec = makeShipSpec('tanker', rng, { L: 183 });
  const ais = { mmsi: 271123456, cls: 'A', callsign: 'TCAB1', name: 'MARMARA DAWN', type: 'Tanker', dims: { a: 150, b: 33, c: 16, d: 16 }, length: 183, beam: 32, draught: 9.4, hasHeading: true, hasRot: true };
  const host = { id: 42, spec, mode: 'anchored', status: 'anchored', e: 100, n: 200, heading: 45, speed: 0, ais };
  const s = decodeShip(wire(encodeShip(host)));
  for (const k of ['type', 'L', 'B', 'D', 'seed', 'combinedLantern']) assert.equal(s.spec[k], spec[k], k);
  assert.equal(s.spec.T, spec.T);
  assert.equal(s.spec.name, aisText(spec.name), 'her name as AIS spells it');
  assert.equal(s.ais.mmsi, 271123456); assert.equal(s.ais.callsign, 'TCAB1'); assert.deepEqual(s.ais.dims, ais.dims);
  assert.equal(s.mode, 'anchored'); assert.equal(s.placed, true); assert.equal(s.e, 100); assert.equal(s.status, 'anchored');
  const moving = decodeShip(wire(encodeShip({ ...host, mode: 'route', status: 'underway', ais: null })));
  assert.equal(moving.placed, undefined, 'a moving ship is placed by the snapshots');
  assert.equal(moving.ais, null);
});

test('net: Zhoushan\'s fleet on the wire: the host\'s Tier A whole, with gear, pairs, lights and agents\' ids; a station draws the same Tier B without them', () => {
  const zhoushan = load('zhoushan'), seed = 5, density = 'heavy';
  const seats = createSeats({ seed, mid: zhoushan.chart.mid });
  const world = createWorld({ area: zhoushan, seed, density, seats });
  const hostSeat = seats.claim('host', { ship: 'container', name: 'Instructor' });
  const host = createSession(zhoushan, { seed, density, net: { traffic: world.traffic, specSeed: seatSpecSeed(seed, hostSeat.seat), name: hostSeat.name, start: world.startFor(world.seatSpec(hostSeat)), seat: hostSeat, t0: 0 } });
  world.setHostShip(hostSeat, host.own);
  const guest = seats.claim('guest', { ship: 'ferry', name: 'Trainee One' });
  const start = world.startFor(world.seatSpec(guest));
  world.addSeat(guest, start);
  for (let k = 0; k < 20; k++) host.step(STEP);
  // The host's traffic places no fleet of its own: the agents' nearest join it, round both seats' ships.
  const fleet = world.traffic.ships.filter((s) => s.fleet && s.alive !== false);
  assert.ok(fleet.length >= 6 && fleet.length <= 2 * AGENT_GUIDE.tierA, `Tier A (${fleet.length})`);
  assert.ok(fleet.every((s) => s.agent >= 1e9 && world.agents.groups.some((g) => g.members.some((m) => m.id === s.agent))), 'each one an agent');
  assert.ok(host.agents.remote && !world.agents.remote, 'the instructor\'s own view draws the fleet; the world takes it in');
  // A stow-net string goes with its count of nets (none came near in this seed: one is made so).
  const stow = fleet.find((s) => s.gear?.kind === 'nets');
  stow.gear = { ...stow.gear, kind: 'stow', nets: 9 };
  world.shipsDelta();
  const list = world.shipsFull(), snap = world.snapshot(Math.round(world.time / STEP), 1, false);
  assert.equal(list.cut, undefined, 'the whole list goes');
  assert.equal(snap.cut, undefined, 'every moving ship is in the snapshot');
  const mirror = createRemoteTraffic({ selfId: guest.id });
  assert.ok(mirror.applyShips(decodeShips(wire(list))));
  mirror.applySnap(decodeSnap(wire(snap)), 0);
  const got = mirror.ships.filter((s) => s.fleet);
  assert.equal(got.length, fleet.length, 'every fleet vessel');
  for (const h of fleet) {
    const s = mirror.byId(h.id);
    assert.equal(s.agent, h.agent, 'her agent\'s id');
    assert.equal(s.gear.kind, h.gear.kind);
    near(s.gear.length, h.gear.length, 0.5, 'gear length');
    if (h.gear.bearing !== undefined) near(s.gear.bearing, h.gear.bearing, 0.05, 'net bearing');
    assert.equal(s.gear.nets, h.gear.nets, `${h.spec.name}'s nets`);
    assert.equal(s.pair, h.pair, 'her mate');
    assert.equal(s.entryId, h.entryId, `${h.spec.name}'s lights`);
  }
  assert.ok(got.some((s) => s.pair !== undefined), 'a pair among them');
  // A list that says nonsense about her gear, or gives a craft that is not the fleet's an agent, is dropped whole.
  const bad = wire(list);
  bad.add.find((m) => m.fl).fl = [7, 400, -1, 0];
  assert.equal(decodeShips(bad), null);
  const odd = wire(list);
  odd.add.find((m) => !m.fl).ag = 1e9 + 2;
  assert.equal(decodeShips(odd), null);

  // Her station: the same fleet on the host's clock, the host's Tier A from the wire and not drawn again.
  const t0 = world.time;
  const station = createSession(zhoushan, { seed, density, net: { traffic: mirror, specSeed: seatSpecSeed(seed, guest.seat), name: guest.name, start, seat: guest, t0 } });
  const byId = (w) => new Map(w.groups.flatMap((g) => g.members.map((m) => [m.id, m])));
  let checked = 0, held = 0;
  for (let k = 1; k <= 360; k++) {
    host.step(STEP);
    station.step(STEP);
    if (k % 4) continue;
    const d = world.shipsDelta();
    if (d) assert.ok(mirror.applyShips(decodeShips(wire(d))));
    mirror.applySnap(decodeSnap(wire(world.snapshot(Math.round(world.time / STEP), 1, false))), mirror.time);
    if (k % 40) continue;
    const onHost = byId(world.agents), here = byId(station.agents);
    const carried = new Set(mirror.ships.filter((s) => s.agent).map((s) => s.agent));
    held += carried.size;
    for (const m of station.agents.visible) {
      assert.ok(!carried.has(m.id), `${m.spec.name} drawn twice`);
      const h = onHost.get(m.id);
      if (!h) continue;
      assert.ok(Math.hypot(h.e - m.e, h.n - m.n) < 1, `${m.spec.name} where the host has her`);
      assert.equal(h.spec.name, m.spec.name);
      checked++;
    }
    // The host's Tier A on the wire is where the station's own draw has that agent.
    for (const s of mirror.ships) {
      if (!s.agent || !here.has(s.agent)) continue;
      const m = here.get(s.agent);
      assert.ok(Math.hypot(s.e - m.e, s.n - m.n) < 30, `${s.spec.name} on the wire ${Math.hypot(s.e - m.e, s.n - m.n).toFixed(0)} m off her track`);
    }
  }
  assert.ok(checked > 500 && held > 20, `${checked} craft compared, ${held} held by the host`);
});

test('net mirror: ships follow the snapshots smoothly and go when the host drops them', () => {
  const m = createRemoteTraffic({ selfId: seatId(1) });
  const spec = makeShipSpec('container', mulberry32(1), { L: 200 });
  const ship = (id, mode = 'route') => ({ id, spec, mode, status: 'underway', ais: null });
  assert.ok(m.applyShips(decodeShips(wire(encodeShips({ r: 0, full: true, add: [ship(5), ship(seatId(0), 'helmed'), ship(seatId(1), 'helmed')] })))));
  assert.equal(m.ships.length, 0, 'nobody is drawn before a snapshot places her');
  const row = (id, e, heading, speed, rot = 0) => ({ id, e, n: 0, heading, speed, status: 'underway', rot, drift: [0, 0] });
  const snap = (k, ai, humans = []) => decodeSnap(wire(encodeSnap({ k, w: 1, p: false, ai, humans })));
  assert.deepEqual(m.applySnap(snap(0, [row(5, 0, 90, 5), row(9, 0, 0, 1)], [row(seatId(0), 500, 0, 3), row(seatId(1), 900, 0, 3)]), 0), [9],
    'an unknown ship is asked for');
  assert.equal(m.ships.length, 2, 'own seat is never mirrored');
  assert.equal(m.byId(seatId(1)), undefined);
  // Dead reckoning: 2 s at 5 m/s due east.
  for (let i = 0; i < 4; i++) m.step(0.5);
  near(m.byId(5).e, 10, 0.01, 'dead-reckoned');
  // A fix 6 m further on: she eases onto it, never jumping.
  let last = m.byId(5).e;
  m.applySnap(snap(Math.round(2 / STEP), [row(5, 16, 90, 5)], [row(seatId(0), 506, 0, 3)]), 2);
  let maxJump = 0;
  for (let t = 0; t < BLEND_S * 2; t += STEP) { m.step(STEP); maxJump = Math.max(maxJump, m.byId(5).e - last); last = m.byId(5).e; }
  assert.ok(maxJump < 5 * STEP + 6 * STEP / BLEND_S + 1e-6, `eases on (largest step ${maxJump.toFixed(2)} m)`);
  near(m.byId(5).e, 16 + 5 * (m.time - 2), 0.01, 'on the new fix once eased');
  // A missed revision is noticed; a whole list sets it right.
  assert.equal(m.applyShips(decodeShips(wire(encodeShips({ r: 2, add: [ship(7)] })))), false);
  assert.equal(m.applyShips(decodeShips(wire(encodeShips({ r: 1, del: [seatId(0)] })))), true);
  assert.equal(m.byId(seatId(0)), undefined);
  // Gone from the snapshots for longer than STALE_S: dropped.
  m.applySnap(snap(Math.round((3 + STALE_S) / STEP), []), 3 + STALE_S);
  assert.equal(m.byId(5), undefined);
  // A snapshot of a later list revision than hers says a list went missing; an older whole list is no news.
  assert.ok(m.applyShips(decodeShips(wire(encodeShips({ r: 5, full: true, add: [ship(7)] })))));
  assert.equal(m.missed(decodeSnap(wire(encodeSnap({ k: 1, w: 1, p: false, r: 5 })))), false);
  assert.equal(m.missed(decodeSnap(wire(encodeSnap({ k: 1, w: 1, p: false, r: 6 })))), true);
  assert.ok(m.applyShips(decodeShips(wire(encodeShips({ r: 4, full: true, add: [] })))));
  assert.ok(m.byId(7), 'an older whole list leaves the newer state');
});

test('net mirror: a turning ship in a current is reckoned as she goes', () => {
  const m = createRemoteTraffic({ selfId: seatId(1) });
  const spec = makeShipSpec('ferry', mulberry32(3), { L: 90 });
  // A trainee's or the instructor's ship: the snapshots carry their rate of turn and drift.
  const id = seatId(0);
  m.applyShips(decodeShips(wire(encodeShips({ r: 0, full: true, add: [{ id, spec, mode: 'helmed', status: 'underway', ais: null }] }))));
  const start = { id, e: 0, n: 0, heading: 10, speed: 6, status: 'underway', rot: 0.8, drift: [0.6, -0.4] };
  m.applySnap(decodeSnap(wire(encodeSnap({ k: 0, w: 1, p: false, humans: [start] }))), 0);
  // The same motion in small steps: heading by the rate of turn, the position by heading and speed plus the drift.
  const truth = { ...start };
  for (let t = 0; t < 4; t += 0.01) {
    truth.heading += truth.rot * 0.01;
    truth.e += (Math.sin(truth.heading * Math.PI / 180) * truth.speed + truth.drift[0]) * 0.01;
    truth.n += (Math.cos(truth.heading * Math.PI / 180) * truth.speed + truth.drift[1]) * 0.01;
  }
  for (let i = 0; i < 4 / STEP; i++) m.step(STEP);
  const s = m.byId(id);
  near(s.heading, truth.heading, 0.05, 'heading after 4 s');
  assert.ok(Math.hypot(s.e - truth.e, s.n - truth.n) < 0.5, `within half a metre (${Math.hypot(s.e - truth.e, s.n - truth.n).toFixed(2)} m)`);
});

test('net clock: a station runs to the host time and no further than the lead', () => {
  const c = createClock();
  const k = (t) => Math.round(t / STEP);
  const session = { time: 0, step(dt) { this.time += dt; }, result: null };
  assert.equal(c.drive(session, 0), 0, 'nothing before the first snapshot');
  c.onSnap(k(30), 1, false, 1000);   // host at 30 s; the station starts there
  assert.equal(c.local(30), 0);
  c.drive(session, 1500);
  near(session.time, 0.5, STEP, 'half a second on');
  c.drive(session, 60000);
  near(session.time, LEAD_S, STEP, 'never past the lead without a snapshot');
  assert.equal(c.onSnap(k(20), 1, false, 60000), null, 'an older snapshot is dropped');
  c.onSnap(k(31), 4, false, 60000);   // host at 31 s, warp ×4
  c.drive(session, 60250);
  near(session.time, 1 + 0.25 * 4, STEP, 'warp ×4 runs four times as fast');
  c.onSnap(k(60), 4, false, 61000);   // a station far behind catches up a frame at a time
  assert.equal(c.drive(session, 61000), MAX_STEPS);
  c.onSnap(k(61), 4, true, 62000);    // paused at 61 s
  for (let i = 0; i < 10; i++) c.drive(session, 70000 + i);
  near(session.time, 31, STEP, 'paused: runs to the paused time and stops');
});

test('net seats: one seat a trainee, kept going when she drops, hers again when she proves it', () => {
  const seats = createSeats({ seed: 9, mid: 271, max: 3 });
  const a = seats.claim('peer-a', { ship: 'ferry', name: 'Blue Star', rejoinHash: 'h1' });
  const b = seats.claim('peer-b', { name: 'blue star' });
  assert.equal(seats.claim('peer-a'), a, 'the same peer keeps her seat');
  assert.equal(a.id, seatId(0)); assert.equal(b.id, seatId(1));
  assert.notEqual(a.name, b.name, 'names never clash');
  assert.notEqual(a.mmsi, b.mmsi); assert.notEqual(a.call, b.call);
  assert.match(String(a.mmsi), /^271\d{6}$/);
  seats.claim('peer-c');
  assert.equal(seats.claim('peer-d'), null, 'full');
  assert.equal(seats.release('peer-a').state, 'bot');
  assert.equal(seats.rejoin('peer-x', 'wrong'), null);
  const back = seats.rejoin('peer-x', 'h1', 'h2');
  assert.equal(back, a); assert.equal(a.peer, 'peer-x'); assert.equal(a.state, 'human'); assert.equal(a.rejoinHash, 'h2');
  for (const p of seats.public()) { assert.equal(p.peer, undefined); assert.equal(p.rejoinHash, undefined); }
});

/** A host with the instructor on a ship, one trainee's seat, and the world between them. */
function exercise({ seed = 11, density = 'moderate', loading = 'loaded' } = {}) {
  const seats = createSeats({ seed, mid: istanbul.chart?.mid ?? 271 });
  const world = createWorld({ area: istanbul, seed, density, seats });
  const hostSeat = seats.claim('host', { ship: 'container', name: 'Instructor' });
  const hostStart = world.startFor(world.seatSpec(hostSeat));
  const host = createSession(istanbul, { seed, density, net: { traffic: world.traffic, specSeed: seatSpecSeed(seed, hostSeat.seat), name: hostSeat.name, start: hostStart, seat: hostSeat } });
  world.setHostShip(hostSeat, host.own);
  const guest = seats.claim('guest', { ship: 'ferry', loading, name: 'Trainee One' });
  const start = world.startFor(world.seatSpec(guest));
  const helmed = world.addSeat(guest, start);
  return { seats, world, host, hostSeat, guest, helmed, start };
}

test('net world: trainees start apart and afloat, in the traffic as helmed vessels the host never retires', () => {
  const { world, host, hostSeat, guest, helmed, start } = exercise();
  assert.ok(Math.hypot(start.e - host.own.e, start.n - host.own.n) >= START_SPACING_M - 1, 'half a mile from the instructor');
  assert.ok(!istanbul.scenario.isLand(start.e, start.n));
  assert.equal(world.shipOf(guest.seat), helmed);
  assert.equal(helmed.spec.name, guest.name);
  assert.equal(helmed.ais.mmsi, guest.mmsi);
  assert.equal(world.seatSpec(guest).L, helmed.spec.L);
  for (let t = 0; t < 120; t += STEP) host.step(STEP);
  assert.ok(world.traffic.ships.includes(helmed), 'never retired');
  // The host's own session sees her like any vessel: on AIS under her seat's MMSI.
  assert.equal(host.ais.unit(helmed).mmsi, guest.mmsi);
  const snap = decodeSnap(wire(world.snapshot(Math.round(world.time / STEP), 1, false)));
  assert.deepEqual(snap.humans.map((h) => h.id).sort(), [seatId(0), seatId(1)].sort());
  assert.ok(snap.ai.every((s) => s.id > 0));
  assert.ok(decodeShips(wire(world.shipsDelta())).add.some((s) => s.id === guest.id), 'her seat comes to all in a delta');
  const full = decodeShips(wire(world.shipsFull()));
  assert.ok(full.add.some((s) => s.id === guest.id && s.mode === 'helmed'));
  assert.equal(full.add.find((s) => s.id === hostSeat.id)?.spec.name, hostSeat.name, 'the instructor\'s ship under her seat');
  assert.equal(world.shipsDelta(), null, 'nothing new since the whole list');
});

test('net world: the referee takes what her ship can do and keeps out what she cannot', () => {
  const { world, guest, helmed } = exercise();
  const k0 = Math.round(world.time / STEP);
  const report = (n, k, pose) => decodeOwn(wire(encodeOwn({ n, k, own: { ...helmed, ...pose } })));
  assert.equal(world.report(guest, report(1, k0 + 20, { e: helmed.e + 5, speed: 5 })), 'ok');
  near(helmed.e, helmed.net.fix.e, 1, 'she is where she said');
  assert.equal(world.report(guest, report(1, k0 + 40, { e: helmed.e + 5 })), 'stale', 'an old report');
  assert.equal(world.report(guest, report(2, k0 + 40, { e: helmed.e + 5000 })), 'refused', 'five kilometres in a second');
  assert.equal(world.report(guest, report(3, k0 + 40, { speed: helmed.spec.maxSpeedKn * KN * 2 })), 'refused', 'twice her full speed');
  // Her own clock is no licence: a report from far ahead of the host's time, or from before her last one.
  assert.equal(world.report(guest, report(4, k0 + 4e6, { e: helmed.e + 9000 })), 'refused', 'a report a million seconds on');
  assert.equal(world.report(guest, report(5, k0 + 10, { e: helmed.e + 1 })), 'refused', 'a report older than the last taken');
  assert.equal(world.report(guest, report(6, k0 + 30, { status: 'ram', speed: 3 })), 'refused', 'restricted in her ability to manoeuvre is not hers to say');
  assert.equal(world.report(guest, report(7, k0 + 30, { status: 'anchored', speed: 5 })), 'refused', 'at anchor at 5 m/s');
  const verdicts = [];
  for (let n = 8; n < 8 + REFEREE_GUIDE.strikes - 4; n++) verdicts.push(world.report(guest, report(n, k0 + 40, { e: helmed.e + 9000 })));
  assert.equal(verdicts.filter((v) => v === 'bot').length, 1, 'refused too often: the host steers her');
  assert.equal(verdicts.at(-1), 'stale', 'and takes no more of her reports');
  assert.equal(guest.state, 'bot');
});

test('net world: the host judges every seat\'s collisions, the instructor\'s own ship\'s too, each pair once', () => {
  const { world, host, hostSeat, guest, helmed } = exercise();
  const ai = world.traffic.ships.find((x) => x.mode !== 'helmed' && x.alive !== false);
  Object.assign(ai, { e: host.own.e, n: host.own.n });
  let hits = world.collisions();
  assert.deepEqual(hits.map((h) => [h.seat, h.with]), [[hostSeat.seat, ai.id]], 'the instructor\'s ship and the AI ship');
  assert.equal(world.collisions().length, 0, 'once');
  Object.assign(helmed, { e: host.own.e + 2000, n: host.own.n });
  Object.assign(host.own, { e: host.own.e + 2000 + 5 });
  hits = world.collisions();
  assert.deepEqual(hits.map((h) => h.seat).sort(), [hostSeat.seat, guest.seat].sort(), 'a trainee and the instructor: both hit');
  assert.equal(hits.find((h) => h.seat === guest.seat).with, hostSeat.id);
});

test('net: a host and a station run one exercise headless, through the wire', () => {
  const seed = 11;
  const { world, host, hostSeat, guest, start } = exercise({ seed, loading: 'ballast' });
  // The station: its own session on a mirror of the host's traffic.
  const mirror = createRemoteTraffic({ selfId: guest.id });
  const clock = createClock();
  const station = createSession(istanbul, {
    seed, density: 'moderate', net: { traffic: mirror, specSeed: seatSpecSeed(seed, guest.seat), name: guest.name, start, seat: guest }
  });
  const onHost = world.shipOf(guest.seat);
  assert.equal(station.own.spec.L, onHost.spec.L, 'the same ship on both');
  assert.equal(station.own.spec.T, onHost.spec.T, 'at the same draught (her seat\'s loading)');
  assert.equal(station.familiarise, false);
  // Both under way and turning: the instructor slowly to port, the trainee to starboard.
  host.setTelegraph(3); host.setHelm(-5);
  station.setTelegraph(3); station.setHelm(10);
  assert.ok(mirror.applyShips(decodeShips(wire(world.shipsFull()))));
  // Snapshots at 2 Hz, her reports at 1 Hz and half a second late; positions are compared every step,
  // between fixes too.
  let n = 0, ms = 0;
  const late = [];
  const worst = { traffic: 0, instructor: 0, trainee: 0 };
  for (let k = 0; k < Math.round(180 / STEP); k++) {
    host.step(STEP);
    ms += STEP * 1000;
    if (k % 2 === 1) {
      const delta = world.shipsDelta();
      if (delta && !mirror.applyShips(decodeShips(wire(delta)))) mirror.applyShips(decodeShips(wire(world.shipsFull())));
      const snap = decodeSnap(wire(world.snapshot(Math.round(world.time / STEP), 1, false)));
      const hostT = clock.onSnap(snap.k, snap.w, snap.p, ms);
      if (mirror.missed(snap) || mirror.applySnap(snap, clock.local(hostT)).length) mirror.applyShips(decodeShips(wire(world.shipsFull())));
    }
    clock.drive(station, ms);
    if (k % 4 === 3) late.push({ due: k + 2, r: wire(encodeOwn({ n: ++n, k: Math.round((station.time + clock.offset) / STEP), own: station.own })) });
    while (late[0]?.due === k) assert.equal(world.report(guest, decodeOwn(late.shift().r)), 'ok');
    if (k < 8) continue;
    // Station and host agree on where everybody is, at the same instant.
    near(station.time + clock.offset, world.time, STEP / 2, 'one time');
    for (const s of mirror.ships) {
      const h = s.id > 0 ? world.traffic.byId(s.id) : s.id === hostSeat.id ? host.own : null;
      if (!h || h.alive === false) continue;
      const d = Math.hypot(h.e - s.e, h.n - s.n);
      if (s.id > 0) worst.traffic = Math.max(worst.traffic, d);
      else worst.instructor = Math.max(worst.instructor, d);
    }
    worst.trainee = Math.max(worst.trainee, Math.hypot(onHost.e - station.own.e, onHost.n - station.own.n));
  }
  assert.ok(station.time > 170, `the station kept up (${station.time.toFixed(1)} s)`);
  assert.ok(mirror.ships.length > 3, 'the station sees the traffic');
  assert.ok(worst.traffic < 5, `traffic on the station within ${worst.traffic.toFixed(1)} m of the host's`);
  assert.ok(worst.instructor > 0 && worst.instructor < 3, `the instructor's ship on the station within ${worst.instructor.toFixed(1)} m`);
  assert.ok(worst.trainee < 1.5, `her ship on the host within ${worst.trainee.toFixed(1)} m of her station's`);
  // Each side sees the other on AIS under the same MMSI.
  const hostOnStation = mirror.byId(seatId(0));
  assert.equal(station.ais.unit(hostOnStation).mmsi, world.seats.get(0).mmsi);
  const some = mirror.ships.find((s) => s.id > 0 && s.ais);
  if (some) assert.equal(station.ais.unit(some).mmsi, host.ais.unit(world.traffic.byId(some.id)).mmsi);
  assert.equal(station.result, null);
  assert.ok(Math.hypot(station.own.e - start.e, station.own.n - start.n) > 0.05 * NM, 'she made way');
});

test('net world: a verdict names her by her seat on the host too; a seat whose run is over lies stopped', () => {
  const { world, host, hostSeat, guest, helmed } = exercise();
  assert.equal(world.traffic.byId(guest.id), helmed, 'a trainee by her seat id');
  Object.assign(helmed, { e: host.own.e + 5, n: host.own.n });
  const hit = world.collisions().find((h) => h.seat === hostSeat.seat);
  assert.equal(hit.with, guest.id);
  host.strike(hit.with, hit.text);
  assert.equal(host.result?.kind, 'collision');
  assert.ok(host.encounters.list.some((c) => c.collided), 'in the instructor\'s debrief');
  // Her run is over: she lies stopped, not under command, and the host's reckoning keeps her there.
  helmed.speed = 6; helmed.rot = 1;
  world.out(guest);
  world.out(hostSeat);
  const was = { e: helmed.e, n: helmed.n };
  for (let t = 0; t < 30; t += STEP) world.step(STEP);
  assert.deepEqual([helmed.e, helmed.n, helmed.speed], [was.e, was.n, 0]);
  assert.equal(helmed.status, 'nuc');
  assert.equal(host.own.status, 'nuc');
  assert.equal(host.own.speed, 0);
  const snap = decodeSnap(wire(world.snapshot(Math.round(world.time / STEP), 1, false)));
  assert.ok(snap.humans.every((h) => h.status === 'nuc' && h.speed === 0));
});

test('net world: a ship added after a delta reaches every station; the whole list for one leaves the rest their delta', () => {
  const { world } = exercise();
  world.shipsDelta();
  const before = new Set(decodeShips(wire(world.shipsFull())).add.map((s) => s.id));
  // The world's traffic spawns as it runs; take the first newcomer.
  let fresh = null;
  for (let t = 0; t < 1200 && !fresh; t += STEP) {
    world.step(STEP);
    fresh = world.traffic.ships.find((s) => s.mode !== 'helmed' && !before.has(s.id) && s.alive !== false);
  }
  assert.ok(fresh, 'a newcomer');
  assert.ok(!decodeShips(wire(world.shipsFull())).add.some((s) => s.id === fresh.id), 'the whole list is of the present revision');
  const delta = decodeShips(wire(world.shipsDelta()));
  assert.ok(delta.add.some((s) => s.id === fresh.id), 'and the next delta brings her to all');
});

test('net session: the host judges collisions between ships; a verdict and a take-back reach the session', () => {
  const seed = 11;
  const { world, guest, start } = exercise({ seed });
  const mirror = createRemoteTraffic({ selfId: guest.id });
  const station = createSession(istanbul, { seed, density: 'moderate', net: { traffic: mirror, specSeed: seatSpecSeed(seed, guest.seat), name: guest.name, start, seat: guest } });
  world.shipsDelta();
  mirror.applyShips(decodeShips(wire(world.shipsFull())));
  // A ship laid right on top of her: in a multiplayer exercise the station does not end it by itself.
  const row = { id: seatId(0), e: station.own.e, n: station.own.n, heading: station.own.heading, speed: 0, status: 'underway', rot: 0, drift: [0, 0] };
  mirror.applySnap(decodeSnap(wire(encodeSnap({ k: Math.round(world.time / STEP), w: 1, p: false, humans: [row], ai: [] }))), 0);
  for (let i = 0; i < 8; i++) station.step(STEP);
  assert.equal(station.result, null, 'no local verdict on ship against ship');
  const r = station.strike(seatId(0), 'Collision with INSTRUCTOR.');
  assert.equal(r.kind, 'collision');
  assert.equal(station.strike(seatId(0), 'again'), r, 'one verdict');
  assert.ok(station.encounters.list.some((c) => c.collided), 'the collision is in her debrief');

  const back = createSession(istanbul, { seed, density: 'moderate', net: { traffic: createRemoteTraffic({ selfId: guest.id }), specSeed: seatSpecSeed(seed, guest.seat), name: guest.name, start, seat: guest } });
  back.steering.setMode('hand');
  back.adopt({ e: start.e + 300, n: start.n - 200, heading: 123.4, speed: 4.2, rot: 0.1, drift: [0.2, 0], telegraph: 2 });
  assert.equal(back.own.e, start.e + 300); assert.equal(back.own.heading, 123.4); assert.equal(back.own.telegraph, 2);
  assert.equal(back.steering.mode, 'auto');
  assert.equal(back.steering.setHeading, 123, 'the autopilot on her present heading');
});

test('net: without a multiplayer exercise a session runs exactly as before', () => {
  // Own ship and every traffic ship after 300 s, hashed: pinned to the values main gave before M15
  // (0.14.1), and pinned anew in 0.15.48, when she began to start on her passage plan's track and
  // course, in 0.55.0, when the wind and the stream's shear began to act on her as forces, and
  // in 0.83.5, when the ferries of the far crossings began to stay (two in each strait were gone at once),
  // and in 0.92.2, when the ferries began to stop at their terminals.
  // A change here is a change to the single-ship simulation; pin anew only on purpose.
  const PINNED = { istanbul: 'a3c4a984f1f0a8c1', canakkale: '0a81c81bb63111ca' };
  for (const [id, want] of Object.entries(PINNED)) {
    const s = createSession(id === 'istanbul' ? istanbul : load(id), { seed: 7, density: 'heavy' });
    s.own.telegraph = 3;
    for (let t = 0; t < 300; t += STEP) s.step(STEP);
    const j = JSON.stringify([s.own.e, s.own.n, s.own.heading, s.own.speed, s.traffic.ships.map((x) => [x.id, x.e, x.n, x.heading, x.speed, x.spec.name])]);
    assert.equal(createHash('sha256').update(j).digest('hex').slice(0, 16), want, id);
  }
  assert.ok(!createSession(istanbul, { seed: 7 }).traffic.ships.some((x) => x.mode === 'helmed'));
});
