// One clock on a shared sea (M5): time warp by every ship's leave, back to real time by any of them or by
// the host as the sea calls for it; and the weather round one ship, met by whoever sails into it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadMed } from '../js/areas/med.js';
import { createSession, WARPS } from '../js/sim.js';
import { MSG, encodeWx, decodeWx, encodeWarp, decodeWarp, encodeWarpState, encodeSnap, decodeSnap } from '../js/net/codec.js';
import { createNetHost, createNetStation } from '../js/net/session.js';
import { createWarpVote, warpStop, WARP_GUIDE, WARP_TEXT } from '../js/net/warp.js';
import { weatherAt, addRegion, distNm, REGION_GUIDE } from '../js/net/regions.js';
import { chartAt } from '../js/net/frame.js';
import { createHub } from './helpers/fake-net.mjs';

const root = new URL('../', import.meta.url);
const NM = 1852, KN = 1852 / 3600;
const disk = async (url) => {
  try {
    const b = readFileSync(new URL(url, root));
    return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) };
  } catch { return { ok: false, status: 404 }; }
};
const OPTS = { density: 'light', visibility: 'clear', sea: 'moderate', precip: 'none', ais: 'required', daylight: 'day', mode: 'training', drill: 1 };
const settle = () => new Promise((r) => setTimeout(r, 0));

/** A shared Mediterranean with two trainees' stations (as tests/net-med.test.mjs). */
async function sea({ seed = 31, kind = 'peer', ids = ['A', 'B'], quiet = true } = {}) {
  const hub = createHub({ kind });
  const hostLink = hub.host();
  const hostArea = await loadMed({ fetchImpl: disk, voyage: 'free-malta' });
  // A sea with no traffic of its own: the encounters the tests make are the only ones.
  if (quiet) for (const k of ['populate', 'maintain']) if (hostArea.scenario[k]) hostArea.scenario[k] = () => {};
  const host = createNetHost(hostLink, { area: hostArea, areaId: 'med', seed, opts: OPTS, me: { ship: 'container', loading: 'loaded', name: 'Instructor' } });
  const x = { hub, hostLink, host, hostArea, ms: 0, stations: [], hostNotes: [], hostAsks: [] };
  host.on('note', (t) => x.hostNotes.push(t));
  host.on('warp-ask', (a) => x.hostAsks.push(a));
  x.join = (id) => {
    const link = hub.guest(id);
    const st = createNetStation(link, { ship: 'ferry', loading: 'loaded', name: id }, { now: () => x.ms });
    const s = { id, link, st, start: null, session: null, notes: [], asks: [] };
    st.on('start', (v) => { s.start = v; });
    st.on('note', (t) => s.notes.push(t));
    st.on('warp-ask', (a) => s.asks.push(a));
    x.stations.push(s);
    st.tick(0.1, x.ms);
    return s;
  };
  x.attach = async (s) => {
    if (s.session || !s.start || s.loading) return;
    s.loading = true;
    s.area = await loadMed({ fetchImpl: disk, voyage: s.start.setup.vy });
    await chartAt(s.area, s.start.net);
    s.session = createSession(s.area, { seed: s.start.setup.seed, ...s.start.setup.opts, ship: 'ferry', net: s.start.net });
    const area = s.area;
    s.st.attach(s.session, { prepare: (lat, lon) => area.prepareAt(lat, lon) });
  };
  x.begin = async () => {
    hub.flush();
    x.hs = createSession(hostArea, { seed, ...OPTS, net: host.prepare() });
    host.begin(x.hs);
    hub.flush();
    for (const s of x.stations) await x.attach(s);
  };
  x.run = async (seconds, dt = 0.1) => {
    for (let t = 0; t < seconds; t += dt) {
      x.ms += dt * 1000;
      x.hs.advance(dt);
      host.tick(dt);
      for (const s of x.stations) { s.st.tick(dt, x.ms); if (s.session) { if (!s.st.taking) s.session.advance(dt); } else await x.attach(s); }
      hub.flush();
    }
    await settle();
  };
  for (const id of ids) x.join(id);
  await x.begin();
  await x.run(3);
  x.traffic = () => x.host.world.traffic.ships.filter((v) => v.seat === undefined && v.alive !== false);
  return x;
}
const warpOf = (session) => WARPS[session.warpIndex];
const seatOf = (x, s) => x.host.seats.byPeer(s.id).seat;

test('warp vote: warp only once every station has agreed; a no ends the ask; an ask unanswered lapses', () => {
  const v = createWarpVote();
  const a = v.propose(1, 4, 0);
  assert.equal(v.agreed([0, 1, 2]), null, 'the asker alone has agreed');
  assert.ok(v.vote(2, a.id, true));
  assert.equal(v.agreed([0, 1, 2]), null);
  assert.equal(v.vote(0, a.id + 1, true), false, 'a yes to another ask counts for nothing');
  assert.ok(v.vote(0, a.id, true));
  assert.equal(v.agreed([0, 1, 2]), 4);
  assert.equal(v.ask, null, 'agreed, the ask is done');
  const b = v.propose(0, 8, 10);
  assert.ok(v.vote(2, b.id, false));
  assert.equal(v.ask, null);
  assert.equal(v.why, 'refused');
  v.propose(0, 2, 20);
  assert.equal(v.lapse(20 + WARP_GUIDE.askS), false);
  assert.equal(v.lapse(20.1 + WARP_GUIDE.askS), true);
  assert.equal(v.why, 'lapsed');
  v.propose(0, 2, 100);
  v.stop('risk');
  assert.deepEqual([v.ask, v.why], [null, 'risk']);
});

test('warp stop: real time for a chart still coming, worse visibility, shoaling water ahead, and a risk of collision', () => {
  const ship = { e: 0, n: 0, heading: 0, speed: 12 * KN, spec: { T: 6 } };
  const deep = () => 500;
  const calm = { people: [{ ship, ready: true, worse: false }], others: [ship], depthAt: deep };
  assert.equal(warpStop(calm), '');
  assert.equal(warpStop({ ...calm, people: [{ ship, ready: false }] }), 'chart');
  assert.equal(warpStop({ ...calm, people: [{ ship, ready: true, worse: true }] }), 'visibility');
  // Shoaling 6 minutes ahead (1.2 nm at 12 kn): 14 m under her 6 m draught leaves 8 m, under the 10 m.
  const ahead = (e, n) => (n > 1.1 * NM ? 14 : 500);
  assert.equal(warpStop({ ...calm, depthAt: ahead }), 'shallow');
  assert.equal(warpStop({ ...calm, depthAt: (e, n) => (n > 1.3 * NM ? 14 : 500) }), '', 'beyond what she makes in 6 minutes');
  // Head on 4 nm off at 12 kn: CPA 0 in 10 minutes.
  const other = { e: 0, n: 4 * NM, heading: 180, speed: 12 * KN };
  assert.equal(warpStop({ ...calm, others: [ship, other] }), 'risk');
  // The same, 30 cables to one side: passes 3 nm clear.
  assert.equal(warpStop({ ...calm, others: [ship, { ...other, e: 3 * NM }] }), '');
  // Keeping station half a mile abeam, and lying stopped a cable off: no risk.
  assert.equal(warpStop({ ...calm, others: [ship, { ...ship, e: 0.5 * NM }] }), '');
  assert.equal(warpStop({ ...calm, people: [{ ship: { ...ship, speed: 0 }, ready: true }], others: [{ e: 185, n: 0, heading: 0, speed: 0 }] }), '');
  // Opening: astern and going away.
  assert.equal(warpStop({ ...calm, others: [ship, { ...other, n: -1 * NM, heading: 180 }] }), '');
  // 13 minutes off: not yet.
  assert.equal(warpStop({ ...calm, others: [ship, { ...other, n: 5.2 * NM }] }), '');
});

test('regions: the newest round a place is its weather; one over another\'s centre replaces it; at most REGION_GUIDE.max', () => {
  const base = { visibility: 'clear', sea: 'calm', precip: 'none', vk: 0 };
  const fog = { lat: 36, lon: 15, nm: 30, visibility: 'fog', sea: 'calm', precip: 'none', k: 10, vk: 10 };
  assert.equal(weatherAt(base, [fog], 36.3, 15), fog, '18 nm north is in it');
  assert.equal(weatherAt(base, [fog], 36.6, 15), base, '36 nm north is not');
  const haze = { ...fog, lat: 36.4, visibility: 'haze', k: 20, vk: 20 };
  assert.equal(weatherAt(base, [fog, haze], 36.2, 15), haze, 'the newer where both are');
  assert.equal(addRegion([fog], { ...haze, lat: 36.6 }).length, 2, '36 nm apart: both kept');
  assert.deepEqual(addRegion([fog], { ...haze, lat: 36.1 }).map((r) => r.lat), [36.1], 'one over its centre replaces it');
  let many = [];
  for (let i = 0; i < REGION_GUIDE.max + 3; i++) many = addRegion(many, { ...fog, lon: 10 + i });
  assert.equal(many.length, REGION_GUIDE.max);
  assert.equal(many[0].lon, 13, 'the oldest go');
  assert.ok(Math.abs(distNm(36, 15, 37, 15) - 60) < 0.1);
});

test('codec: the weather round single ships, a station\'s say on the clock, and the snapshots\' ask; anything else is refused', () => {
  const r = { lat: 36.12345, lon: -5.4321, nm: 30, visibility: 'fog', sea: 'rough', precip: 'heavy', k: 40, vk: 30 };
  const m = decodeWx(JSON.parse(JSON.stringify(encodeWx({ visibility: 'clear', sea: 'calm', precip: 'none', k: 40, vk: 0, regions: [r] }))));
  assert.deepEqual(m.regions, [{ ...r, lat: 36.1235, lon: -5.4321 }]);
  assert.equal(decodeWx(encodeWx({ visibility: 'clear', sea: 'calm', precip: 'none', k: 4 })).regions, undefined, 'none: as before');
  const bad = (x) => decodeWx({ ...encodeWx({ visibility: 'clear', sea: 'calm', precip: 'none', k: 40 }), r: x });
  for (const x of [[[0, 0, 30, 'smog', 'rough', 'none', 1, 0]], [[0, 0, 0, 'fog', 'rough', 'none', 1, 0]], [[0, 0, 30, 'fog', 'rough', 'none', 1, 2]], 'x', Array(REGION_GUIDE.max + 1).fill([0, 0, 30, 'fog', 'rough', 'none', 1, 0])]) assert.equal(bad(x), null, JSON.stringify(x).slice(0, 40));
  for (const w of [{ want: 4 }, { id: 3, yes: true }, { id: 3, yes: false }, { slow: true }]) assert.deepEqual(decodeWarp(JSON.parse(JSON.stringify(encodeWarp(w)))), w);
  for (const w of [{ w: 1 }, { w: 3 }, { w: 32 }, { a: 0, y: 1 }, { a: 2, y: 2 }, null, 'x']) assert.equal(decodeWarp(w), null, JSON.stringify(w));
  const snap = (v) => decodeSnap(JSON.parse(JSON.stringify({ ...encodeSnap({ k: 5, w: 1, p: false, r: 0, humans: [], ai: [] }), v })));
  assert.deepEqual(snap(encodeWarpState({ id: 2, want: 8, by: 0, why: '' })).v, { id: 2, want: 8, by: 0, why: '' });
  assert.deepEqual(snap(encodeWarpState({ why: 'risk' })).v, { id: 0, want: 1, by: -1, why: 'risk' });
  assert.equal(snap(undefined).v, undefined);
  for (const v of [[1, 3, 0, 0], [1, 4, 9, 0], [1, 4, 0, 99], [1, 4, 0]]) assert.equal(snap(v), null, JSON.stringify(v));
  for (const why of Object.keys(WARP_TEXT)) assert.ok(WARP_TEXT[why].endsWith('.'));
});

test('shared sea: time warp only by every ship\'s leave; any station has real time again at once', async () => {
  const x = await sea();
  const [a, b] = x.stations;
  assert.deepEqual(x.traffic().map((v) => v.id), [], 'a quiet sea');
  assert.ok(x.host.sharedClock && a.st.sharedClock);
  assert.ok(a.st.askWarp(4));
  await x.run(1);
  assert.equal(warpOf(x.hs), 1, 'asked, not yet agreed');
  assert.equal(x.hostAsks.at(-1)?.want, 4);
  assert.equal(x.hostAsks.at(-1)?.by, 'A');
  assert.deepEqual(b.asks.at(-1), { id: x.host.warpAsk.id, want: 4, by: 'A' }, 'every other station is asked');
  assert.ok(!a.asks.some(Boolean), 'not the one that asked');
  b.st.answerWarp(b.asks.at(-1).id, true);
  await x.run(1);
  assert.equal(warpOf(x.hs), 1, 'the instructor has yet to agree');
  assert.ok(x.host.answerWarp(x.host.warpAsk.id, true));
  assert.equal(warpOf(x.hs), 4);
  await x.run(2);
  for (const s of x.stations) assert.equal(warpOf(s.session), 4, `${s.id} runs at ×4`);
  assert.equal(b.asks.at(-1), null, 'the question goes once agreed');
  // Any of them: real time at once, and every bridge is told why.
  b.st.askWarp(1);
  await x.run(2);
  assert.equal(warpOf(x.hs), 1);
  for (const s of x.stations) assert.equal(warpOf(s.session), 1);
  assert.ok(a.notes.includes(WARP_TEXT.asked), a.notes.join(' | '));
  assert.ok(x.hostNotes.includes(WARP_TEXT.asked));
  // A no ends an ask; the clock stays as it was.
  x.host.askWarp(8);
  await x.run(1);
  a.st.answerWarp(a.asks.at(-1).id, false);
  await x.run(1);
  assert.equal(x.host.warpAsk, null);
  assert.equal(warpOf(x.hs), 1);
  assert.ok(b.notes.includes(WARP_TEXT.refused));
  // An ask left unanswered lapses.
  x.host.askWarp(2);
  await x.run(WARP_GUIDE.askS + 2, 0.5);
  assert.equal(x.host.warpAsk, null);
  assert.equal(warpOf(x.hs), 1);
  assert.ok(a.notes.includes(WARP_TEXT.lapsed));
});

test('shared sea: the host takes the clock back to real time as a ship joins, or as a risk of collision develops', async () => {
  const x = await sea({ kind: 'relay' });
  const [a, b] = x.stations;
  const agree = async (want) => {
    x.host.askWarp(want);
    await x.run(1);
    for (const s of [a, b]) s.st.answerWarp(s.asks.at(-1).id, true);
    await x.run(1);
  };
  // Through the relays the clock goes no faster than ×4.
  await agree(16);
  assert.equal(warpOf(x.hs), 4);
  assert.ok(x.hostNotes.includes('Time warp ×4: every ship has agreed.'), x.hostNotes.join(' | '));
  await x.run(3);
  assert.equal(warpOf(x.hs), 4, `no stop on a quiet sea: ${x.hostNotes.join(' | ')}`);
  x.join('C');
  await x.run(2);
  assert.equal(warpOf(x.hs), 1);
  assert.ok(a.notes.includes(WARP_TEXT.join));
  // A target set 3 nm ahead of A, head on at 12 kn: a CPA of none in under 12 minutes.
  const c = x.stations[2];
  await x.run(2);
  x.host.askWarp(4);
  await x.run(1);
  for (const s of [a, b, c]) s.st.answerWarp(s.asks.at(-1).id, true);
  await x.run(1);
  assert.equal(warpOf(x.hs), 4);
  const own = x.host.world.shipOf(seatOf(x, a)), rad = own.heading * Math.PI / 180;
  const r = x.host.target('add', { type: 'bulk', e: own.e + Math.sin(rad) * 3 * NM, n: own.n + Math.cos(rad) * 3 * NM, course: (own.heading + 180) % 360, kn: 12 });
  assert.ok(r.ok, r.why);
  await x.run(2);
  assert.equal(warpOf(x.hs), 1);
  for (const s of x.stations) assert.ok(s.notes.includes(WARP_TEXT.risk), `${s.id}: ${s.notes.join(' | ')}`);
});

test('shared sea: the weather round one ship is hers and her neighbours\', and met by a ship that sails into it', async () => {
  const x = await sea();
  const [a, b] = x.stations;
  assert.ok(x.host.weather({ visibility: 'fog' }, { seat: seatOf(x, a) }));
  await x.run(1);
  // The fleet starts together: the fog round A takes in B and the instructor's ship.
  for (const s of [a, b]) assert.equal(s.session.options.visibility, 'fog', s.id);
  assert.equal(x.hs.options.visibility, 'fog');
  assert.equal(x.host.conditions.visibility, 'clear', 'the exercise\'s own weather is unchanged');
  assert.ok(a.notes.includes('The instructor has changed the weather.'));
  // The weather for every ship clears the regions.
  assert.ok(x.host.weather({ sea: 'rough' }));
  await x.run(1);
  assert.deepEqual(x.host.regions, []);
  for (const s of [a, b]) assert.deepEqual([s.session.options.visibility, s.session.options.sea], ['clear', 'rough'], s.id);
  // A fog bank just ahead of A, its edge a cable off: she sails into it, and is told so.
  a.session.setTelegraph?.(4);
  const [lat, lon] = a.session.projection.toLatLon(a.session.own.e, a.session.own.n), h = a.session.own.heading * Math.PI / 180;
  const off = (REGION_GUIDE.nm + 0.1) / 60;
  const region = { lat: lat + Math.cos(h) * off, lon: lon + Math.sin(h) * off / Math.cos(lat * Math.PI / 180), nm: REGION_GUIDE.nm, visibility: 'fog', sea: 'rough', precip: 'none', k: 1e6, vk: 1e6 };
  x.hostLink.send(MSG.wx, encodeWx({ visibility: 'clear', sea: 'rough', precip: 'none', k: 1e6, vk: 0, regions: [region] }));
  x.hub.flush();
  await x.run(1);
  assert.equal(a.session.options.visibility, 'clear', 'not yet in it');
  await x.run(120, 0.5);
  assert.equal(a.session.options.visibility, 'fog', `${(distNm(lat, lon, ...a.session.projection.toLatLon(a.session.own.e, a.session.own.n)) * 1852).toFixed(0)} m made good`);
  assert.ok(a.notes.includes('The weather has changed where you are.'), a.notes.join(' | '));
});
