// One clock on a shared sea (M5): time warp by every ship's leave, back to real time by any of them or by
// the host as the sea calls for it; and the weather round one ship, met by whoever sails into it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { loadMed } from '../js/areas/med.js';
import { loadArea } from '../js/areas/areas.js';
import { createSession, WARPS, VISIBILITY } from '../js/sim.js';
import { createVisibility } from '../js/fog.js';
import { MSG, encodeWx, decodeWx, encodeWarp, decodeWarp, encodeWarpState, encodeSnap, decodeSnap, encodeOwn, decodeOwn, decodeSetup, SEES_MAX_NM } from '../js/net/codec.js';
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
async function sea({ seed = 31, kind = 'peer', ids = ['A', 'B'], quiet = true, lead = 3 } = {}) {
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
      // A station's run goes on the host's clock (its tick drives her session).
      for (const s of x.stations) { s.st.tick(dt, x.ms); if (!s.session) await x.attach(s); }
      hub.flush();
    }
    await settle();
  };
  for (const id of ids) x.join(id);
  await x.begin();
  if (lead) await x.run(lead);
  x.traffic = () => x.host.world.traffic.ships.filter((v) => v.seat === undefined && v.alive !== false);
  return x;
}
const warpOf = (session) => WARPS[session.warpIndex];
const seatOf = (x, s) => x.host.seats.byPeer(s.id).seat;
const wire = (m) => JSON.parse(JSON.stringify(m));
/** How far the host reckons station `s`'s ship sees, against what her bridge has (nm, within `tol` of it). */
const reckons = (x, s, tol = 0.03) => {
  const sees = x.host.cards().find((c) => c.seat === seatOf(x, s)).sees, nm = s.session.vis.nm;
  return Math.abs(sees - nm) <= tol * Math.max(1, nm) || `host ${sees?.toFixed(3)} nm, her bridge ${nm.toFixed(3)} nm at ${s.session.time.toFixed(0)} s`;
};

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
  // Her under-keel clearance were she at (e, n): here the depth less her 6 m.
  const keel = (depthAt) => (e, n) => depthAt(e, n) - 6;
  const calm = { people: [{ ship, ready: true, worse: false, ukc: keel(() => 500) }], others: [ship] };
  assert.equal(warpStop(calm), '');
  assert.equal(warpStop({ ...calm, people: [{ ship, ready: false }] }), 'chart');
  assert.equal(warpStop({ ...calm, people: [{ ship, ready: true, worse: true }] }), 'visibility');
  // Shoaling 6 minutes ahead (1.2 nm at 12 kn): 14 m under her 6 m draught leaves 8 m, under the 10 m.
  const ahead = (e, n) => (n > 1.1 * NM ? 14 : 500);
  const with_ = (ukc) => ({ ...calm, people: [{ ...calm.people[0], ukc }] });
  assert.equal(warpStop(with_(keel(ahead))), 'shallow');
  assert.equal(warpStop(with_(keel((e, n) => (n > 1.3 * NM ? 14 : 500)))), '', 'beyond what she makes in 6 minutes');
  assert.equal(warpStop(with_(keel((e, n) => (n > 0.55 * NM && n < 0.65 * NM ? 14 : 500)))), 'shallow', 'a shoal on the way, deep water either side');
  assert.equal(warpStop(with_(() => null)), '', 'off the chart her clearance is not known');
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
  for (const w of [{ want: 4, seq: 1 }, { id: 3, yes: true, seq: 2 }, { id: 3, yes: false, seq: 3 }, { slow: true, seq: 4, ask: 0 }]) assert.deepEqual(decodeWarp(JSON.parse(JSON.stringify(encodeWarp(w)))), w);
  // Every say of a station has her sequence.
  for (const w of [{ w: 1, q: 1 }, { w: 3, q: 1 }, { w: 32, q: 1 }, { a: 0, y: 1, q: 1 }, { a: 2, y: 2, q: 1 }, { w: 2 }, { a: 2, y: 1 }, { s: 1 }, { s: 1, q: 1 }, null, 'x']) assert.equal(decodeWarp(w), null, JSON.stringify(w));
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
  // Real time asked for in real time, nothing asked: no word to any bridge.
  x.host.askWarp(1);
  await x.run(1);
  assert.deepEqual([...a.notes, ...x.hostNotes].filter((t) => t === WARP_TEXT.asked), []);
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
  // A fog bank round a place just ahead of A, its edge a cable off, set at the start: she sails into it
  // and is told so; it is as it is there, closed in from its own start (a fog bank has an edge).
  a.session.setTelegraph?.(4);
  const [lat, lon] = a.session.projection.toLatLon(a.session.own.e, a.session.own.n), h = a.session.own.heading * Math.PI / 180;
  const off = (REGION_GUIDE.nm + 0.1) / 60;
  const region = { lat: lat + Math.cos(h) * off, lon: lon + Math.sin(h) * off / Math.cos(lat * Math.PI / 180), nm: REGION_GUIDE.nm, visibility: 'bank', sea: 'rough', precip: 'none', k: 1e6, vk: 1 };
  const wx = encodeWx({ visibility: 'clear', sea: 'rough', precip: 'none', k: 1e6, vk: 0, regions: [region] });
  const before = a.notes.length;
  x.hostLink.send(MSG.wx, wx);
  x.hub.flush();
  await x.run(1);
  assert.equal(a.session.options.visibility, 'clear', 'not yet in it');
  // The instructor changes the weather far away meanwhile, again and again: nothing where she is.
  let since = 0;
  for (let i = 0; i < 240 && a.session.options.visibility === 'clear'; i++) {
    since = a.session.time;
    const far = { ...region, lat: region.lat + 1, sea: i % 2 ? 'high' : 'smooth', visibility: 'clear', k: 1e6 + i + 1 };
    x.hostLink.send(MSG.wx, encodeWx({ visibility: 'clear', sea: 'rough', precip: 'none', k: 1e6 + i + 1, vk: 0, regions: [region, far] }));
    x.hub.flush();
    await x.run(0.5, 0.5);
  }
  assert.equal(a.session.options.visibility, 'bank', `${(distNm(lat, lon, ...a.session.projection.toLatLon(a.session.own.e, a.session.own.n)) * 1852).toFixed(0)} m made good`);
  // Told once, as she comes into it (the instructor changed nothing where she was).
  assert.deepEqual(a.notes.slice(before), ['The weather has changed where you are.']);
  const onset = createVisibility(VISIBILITY.bank, VISIBILITY.fog, a.session.seed, 0).onset;
  assert.ok(a.session.vis.onset - onset < since, `the bank closes in from ${(a.session.vis.onset - onset).toFixed(0)} s, before she came into it after ${since.toFixed(0)} s`);
});

test('shared sea: real time as the rain closes in round a ship, her chart there is still coming, or her keel nears the ground', async () => {
  const x = await sea();
  const [a, b] = x.stations;
  const agree = async () => {
    x.host.askWarp(4);
    await x.run(1);
    for (const s of [a, b]) s.st.answerWarp(s.asks.at(-1).id, true);
    await x.run(1);
    assert.equal(warpOf(x.hs), 4, x.hostNotes.join(' | '));
  };
  const stopped = async (why) => {
    await x.run(2);
    assert.equal(warpOf(x.hs), 1, why);
    assert.equal(x.hostNotes.at(-1), WARP_TEXT[why]);
  };
  // Heavy rain: the visibility set is as it was, but she sees under a mile.
  await agree();
  assert.ok(x.host.weather({ precip: 'heavy' }));
  await stopped('visibility');
  assert.equal(reckons(x, a), true);
  assert.ok(x.host.weather({ precip: 'none' }));
  // What A's bridge sees is hers to say: under 2 miles there (whatever the host would make of it).
  await agree();
  const vis = a.session.vis;
  a.session.vis = { ...vis, nm: 1.9 };
  await stopped('visibility');
  assert.equal(x.host.cards().find((c) => c.seat === seatOf(x, a)).sees, 1.9);
  a.session.vis = vis;
  await x.run(2);
  // On the chart's coverage, its soundings round her not yet loaded.
  await agree();
  const basin = x.hostArea.basin, ready = basin.readyLL;
  basin.readyLL = () => false;
  await stopped('chart');
  basin.readyLL = ready;
  // A twentieth of a metre more than the 10 m under her mean draught: less what she squats, trims and heels.
  await agree();
  const ships = [x.hs.own, ...[a, b].map((s) => x.host.world.shipOf(seatOf(x, s)))];
  const depthAt = x.hostArea.depthAt, T = Math.max(...ships.map((s) => s.spec.T));
  x.hostArea.depthAt = () => T + WARP_GUIDE.ukcM + 0.05;
  try { await stopped('shallow'); } finally { x.hostArea.depthAt = depthAt; }
});

test('shared sea: an ask reaches a paused sea; a ship gone has no say; with the instructor\'s run over the clock stays real', async () => {
  const x = await sea();
  const [a, b] = x.stations;
  // Paused, the host's snapshots are of one step: its ask goes all the same.
  x.hs.paused = true;
  x.host.askWarp(4);
  await x.run(1);
  for (const s of [a, b]) assert.equal(s.asks.at(-1)?.want, 4, s.id);
  x.hs.paused = false;
  // A agrees; B, who has not, leaves the exercise: every ship left has agreed.
  a.st.answerWarp(a.asks.at(-1).id, true);
  await x.run(1);
  assert.equal(warpOf(x.hs), 1, 'B has yet to agree');
  b.link.leave();
  x.stations.splice(x.stations.indexOf(b), 1);
  await x.run(2);
  assert.equal(warpOf(x.hs), 4, x.hostNotes.join(' | '));
  assert.equal(warpOf(a.session), 4);
  // The instructor's run is over: the world runs on in real time, and an ask is told so.
  x.hs.end('Over.');
  await x.run(1);
  const asked = x.hostAsks.length;
  a.st.askWarp(4);
  await x.run(1);
  assert.equal(x.host.warpAsk, null);
  assert.deepEqual(x.hostAsks.slice(asked).filter(Boolean), [], 'the instructor is not asked');
  assert.equal(warpOf(a.session), 1);
  assert.ok(a.notes.includes(WARP_TEXT.over), a.notes.join(' | '));
  assert.ok(x.hostNotes.includes(WARP_TEXT.over));
  // Asked again, she is told again (no ask goes); the instructor's own ask is none.
  const said = a.notes.filter((t) => t === WARP_TEXT.over).length;
  assert.equal(a.st.askWarp(4), false);
  assert.equal(a.notes.filter((t) => t === WARP_TEXT.over).length, said + 1);
  assert.equal(x.host.askWarp(4), false);
});

test('open ocean: the weather round one ship, where the frame is the ocean\'s projection', async () => {
  const hub = createHub({ kind: 'peer' });
  const area = await loadArea('ocean');
  const host = createNetHost(hub.host(), { area, areaId: 'ocean', seed: 5, opts: OPTS, me: { ship: 'container', loading: 'loaded', name: 'Instructor' } });
  assert.ok(host.sharedClock);
  const hs = createSession(area, { seed: 5, ...OPTS, net: host.prepare() });
  host.begin(hs);
  for (let t = 0; t < 2; t += 0.1) { hs.advance(0.1); host.tick(0.1); hub.flush(); }
  assert.ok(host.weather({ visibility: 'fog' }, { seat: host.mine.seat }));
  assert.equal(host.regions.length, 1);
  assert.equal(hs.options.visibility, 'fog');
});

test('shared sea: a fog bank round one ship stops the warp as it closes, the sea changed round her since', async () => {
  const x = await sea();
  const [a, b] = x.stations;
  // A fog bank round A; the warp agreed before it closes.
  assert.ok(x.host.weather({ visibility: 'bank' }, { seat: seatOf(x, a) }));
  await x.run(2);
  const onset = x.hs.time + createVisibility(VISIBILITY.bank, VISIBILITY.fog, x.hs.seed, 0).onset;
  x.host.askWarp(4);
  await x.run(1);
  for (const s of [a, b]) s.st.answerWarp(s.asks.at(-1).id, true);
  await x.run(1);
  assert.equal(warpOf(x.hs), 4, x.hostNotes.join(' | '));
  while (x.hs.time < onset - 30) await x.run(1);
  // Then a rougher sea round her: her bank is the same bank (sim.js setWeather), closing as it was.
  assert.ok(x.host.weather({ sea: 'rough' }, { seat: seatOf(x, a) }));
  await x.run(1);
  assert.equal(a.session.options.sea, 'rough');
  // (Within what the bank closes in a look and a report at ×4.)
  while (x.hs.time < onset + 120 && warpOf(x.hs) > 1) { await x.run(1); assert.equal(reckons(x, a, 0.08), true); }
  assert.equal(warpOf(x.hs), 1, `${a.session.vis.nm.toFixed(2)} nm at ${x.hs.time.toFixed(0)} s`);
  for (let i = 0; i < 20; i++) { await x.run(10); assert.equal(reckons(x, a), true); }
  assert.equal(x.hostNotes.at(-1), WARP_TEXT.visibility);
});

test('shared sea: a trainee\'s keel in her wind; the exercise ended takes the instructor\'s ask, and a run over a station\'s', async () => {
  // The exercise's wind from the north: on the beam of the ships, which head east.
  const x = await sea({ seed: 1 });
  const [a, b] = x.stations;
  assert.ok(x.host.weather({ sea: 'rough' }));
  await x.run(2);
  // The depth round A where her bridge's clearance (heeled in the wind) is 9.95 m.
  const bed = a.area.scenario, had = Object.hasOwn(bed, 'seabedAt'), was = bed.seabedAt;
  bed.seabedAt = () => -40;
  await x.run(2);
  const windy = a.session.ukc.ukc, kn = a.session.own.env.windKn;
  a.session.own.env.windKn = 0;
  await x.run(2);
  const still = a.session.ukc.ukc;
  a.session.own.env.windKn = kn;
  await x.run(2);
  // Her heel in the wind takes this much off her clearance: half of it under the 10 m.
  const heel = still - windy;
  assert.ok(heel > 0.04 && Math.abs(a.session.ukc.ukc - windy) < 0.005, `${heel} m`);
  const D = 40 - windy + WARP_GUIDE.ukcM - heel / 2;
  bed.seabedAt = () => -D;
  await x.run(1);
  assert.ok(a.session.ukc.ukc < WARP_GUIDE.ukcM, `${a.session.ukc.ukc} m`);
  x.host.askWarp(4);
  await x.run(1);
  for (const s of [a, b]) s.st.answerWarp(s.asks.at(-1).id, true);
  await x.run(1);
  assert.equal(warpOf(x.hs), 4, x.hostNotes.join(' | '));
  const pa = x.host.world.shipOf(seatOf(x, a)), depthAt = x.hostArea.depthAt;
  // Shoal water round A only (stopped, she stays in it; the others are well off and not closing it).
  assert.ok(pa.speed < 0.5, `A makes ${pa.speed} m/s`);
  const patch = (e, n) => Math.hypot(e - pa.e, n - pa.n) < 300;
  for (const p of [x.hs.own, x.host.world.shipOf(seatOf(x, b))]) {
    const toward = ((pa.e - p.e) * Math.sin(p.heading * Math.PI / 180) + (pa.n - p.n) * Math.cos(p.heading * Math.PI / 180)) * p.speed;
    assert.ok(Math.hypot(p.e - pa.e, p.n - pa.n) > 700 && toward <= 0.1, 'another ship near A');
  }
  x.hostArea.depthAt = (e, n) => (patch(e, n) ? D : depthAt(e, n));
  try {
    await x.run(2);
    assert.equal(warpOf(x.hs), 1, x.hostNotes.join(' | '));
    assert.equal(x.hostNotes.at(-1), WARP_TEXT.shallow);
  } finally { x.hostArea.depthAt = depthAt; if (had) bed.seabedAt = was; else delete bed.seabedAt; }
  // B's run over by her own hand: an ask to her goes; A asks, and the instructor ends the exercise.
  x.host.askWarp(4);
  await x.run(1);
  assert.ok(b.asks.at(-1));
  const shown = b.asks.length;
  b.session.end('Done.');
  await x.run(1);
  assert.equal(b.asks.at(-1), null);
  a.st.answerWarp(a.asks.at(-1).id, false);
  await x.run(1);
  a.st.askWarp(4);
  await x.run(1);
  assert.ok(x.host.warpAsk);
  // Her page told once that the question went, and not asked again.
  assert.deepEqual(b.asks.slice(shown), [null]);
  assert.ok(x.host.end());
  await x.run(1);
  assert.equal(x.host.warpAsk, null);
  assert.equal(x.hostAsks.at(-1), null);
});

test('codec: a station\'s report says how far she sees, to the hundredth of a mile up to SEES_MAX_NM', () => {
  const own = { e: 0, n: 0, heading: 90, speed: 5, rudder: 0, helm: 0, telegraph: 2, engine: 0.4 };
  assert.equal(decodeOwn(wire(encodeOwn({ n: 1, k: 2, own, sees: 0.304 }))).controls.sees, 0.3);
  assert.equal(decodeOwn(wire(encodeOwn({ n: 1, k: 2, own, sees: Infinity }))).controls.sees, null);
  assert.equal(decodeOwn(wire(encodeOwn({ n: 1, k: 2, own, sees: 99 }))).controls.sees, SEES_MAX_NM);
  assert.equal(decodeOwn(wire(encodeOwn({ n: 1, k: 2, own }))).controls.sees, null);
  for (const v of [-1, SEES_MAX_NM * 100 + 1, 1.5, '3']) assert.equal(decodeOwn({ ...wire(encodeOwn({ n: 1, k: 2, own })), v }), null, String(v));
});

test('shared sea: the host has each ship\'s visibility as her bridge does: a late joiner in a region, a bank set again between looks', async () => {
  const x = await sea();
  const [a] = x.stations;
  // A fog bank round A, closed in.
  assert.ok(x.host.weather({ visibility: 'bank', sea: 'rough' }, { seat: seatOf(x, a) }));
  await x.run(2);
  assert.equal(a.session.options.visibility, 'bank');
  for (let i = 0; i < 120 && !a.session.vis.closed; i++) await x.run(10);
  assert.ok(a.session.vis.closed && a.session.vis.nm < 1, `${a.session.vis.nm} nm`);
  // C joins, her chart a while loading (the weather heard meanwhile): she begins in that region's
  // weather as it was set, the bank as closed as A's.
  const c = x.join('C');
  c.loading = true;
  await x.run(6);
  c.loading = false;
  await x.run(4);
  assert.ok(c.session, 'C sails');
  assert.equal(c.session.options.sea, 'rough');
  assert.ok(Math.abs(c.session.vis.nm - a.session.vis.nm) < 0.01, `C ${c.session.vis.nm} nm, A ${a.session.vis.nm} nm`);
  assert.ok(!c.notes.includes('The weather has changed where you are.'), c.notes.join(' | '));
  // A calmer sea round A: her bank stays as it is; the host has hers and C's as their bridges do.
  assert.ok(x.host.weather({ sea: 'moderate' }, { seat: seatOf(x, a) }));
  await x.run(2);
  assert.ok(a.session.vis.nm < 1, `${a.session.vis.nm} nm`);
  for (const s of [a, c]) assert.equal(reckons(x, s), true);
  // D joins after it, her chart quick: from her first step she is in that bank as A has it, told nothing.
  const d = x.join('D'), joined = x.ms;
  let began = null;
  for (let i = 0; i < 100 && !d.session; i++) { await x.run(0.1); if (d.start) began ??= x.ms; }
  assert.ok(d.session, 'D sails');
  // On the weather sent ahead of her set-up (not the next repeat, WX_GAP_S on).
  assert.ok(began - joined < 1000, `${began - joined} ms`);
  assert.equal(d.session.options.sea, 'moderate');
  assert.ok(Math.abs(d.session.vis.nm - a.session.vis.nm) < 0.01, `D ${d.session.vis.nm} nm, A ${a.session.vis.nm} nm`);
  await x.run(8);
  assert.deepEqual(d.notes.filter((t) => /weather/i.test(t)), []);
  assert.deepEqual(d.session.record.since(0).filter((e) => /Weather changed/.test(e.text)).map((e) => e.text), [], 'no inject in her record');
  // Clear round A and the bank again within a look: she is in a new bank, and the host has it so.
  assert.ok(x.host.weather({ visibility: 'clear' }, { seat: seatOf(x, a) }));
  await x.run(0.3);
  assert.ok(x.host.weather({ visibility: 'bank' }, { seat: seatOf(x, a) }));
  await x.run(2);
  assert.equal(a.session.vis.nm, VISIBILITY.bank.nm);
  assert.equal(reckons(x, a), true);
});

test('shared sea: a ship that joins as a fog bank is set again begins in the new bank', async () => {
  const x = await sea();
  const [a] = x.stations;
  // A fog bank for every ship, closed in.
  assert.ok(x.host.weather({ visibility: 'bank' }));
  await x.run(2);
  for (let i = 0; i < 120 && !a.session.vis.closed; i++) await x.run(10);
  assert.ok(a.session.vis.nm < 1, `${a.session.vis.nm} nm`);
  // C joins; while her chart loads the bank lifts and is set again.
  const c = x.join('C');
  c.loading = true;
  await x.run(2);
  assert.ok(x.host.weather({ visibility: 'clear' }));
  await x.run(1);
  assert.ok(x.host.weather({ visibility: 'bank' }));
  await x.run(3);
  c.loading = false;
  await x.run(3);
  assert.ok(c.session, 'C sails');
  assert.equal(a.session.vis.nm, VISIBILITY.bank.nm);
  assert.equal(c.session.vis.nm, VISIBILITY.bank.nm, 'the new bank, not the one she was set up in');
  // (Each run's clock from its own start: the bank closes in at one moment for both.)
  const until = (s) => s.session.vis.onset - s.session.time;
  assert.ok(Math.abs(until(c) - until(a)) < 0.5, `${until(c)} s, ${until(a)} s`);
});

test('shared sea: a joiner whose first weather is lost begins in the bank round her; a station that misses its clearing has the bank set again', async () => {
  const x = await sea();
  const [a] = x.stations;
  // A under way (slowly: the instructor ahead draws away), so each region round her is at a new place.
  a.session.setTelegraph(1);
  assert.ok(x.host.weather({ visibility: 'bank' }, { seat: seatOf(x, a) }));
  await x.run(2);
  assert.equal(a.session.options.visibility, 'bank');
  for (let i = 0; i < 120 && !a.session.vis.closed; i++) await x.run(10);
  assert.ok(a.session.vis.nm < 1, `${a.session.vis.nm} nm`);
  // D's first weather lost (the one ahead of her set-up): she begins on the next, in A's bank.
  let lost = 0, open = false, heardAt = null, startAt = null;
  x.hub.drop = ({ to, type }) => {
    if (to !== 'D' || type !== MSG.wx) return false;
    if (!open) { lost++; return true; }
    heardAt ??= x.ms;
    return false;
  };
  const d = x.join('D');
  await x.run(2);
  assert.ok(lost >= 1);
  assert.equal(d.start, null, 'she waits for the weather');
  open = true;
  for (let i = 0; i < 80 && !d.session; i++) { await x.run(0.1); if (d.start) startAt ??= x.ms; }
  x.hub.drop = null;
  assert.ok(d.session, 'D sails');
  assert.ok(startAt - heardAt <= 100, `on the weather as it came: ${heardAt} ms, ${startAt} ms`);
  assert.ok(Math.abs(d.session.vis.nm - a.session.vis.nm) < 0.01, `D ${d.session.vis.nm} nm, A ${a.session.vis.nm} nm`);
  await x.run(6);
  assert.deepEqual(d.notes.filter((t) => /weather/i.test(t)), []);
  assert.deepEqual(d.session.record.since(0).filter((e) => /Weather changed/.test(e.text)).map((e) => e.text), []);
  // The bank round A clears and is set again, the clearing lost on her link: she has the new bank.
  x.hub.drop = ({ to, type }) => to === a.id && type === MSG.wx;
  assert.ok(x.host.weather({ visibility: 'clear' }, { seat: seatOf(x, a) }));
  await x.run(1);
  x.hub.drop = null;
  assert.equal(a.session.options.visibility, 'bank');
  assert.ok(x.host.weather({ visibility: 'bank' }, { seat: seatOf(x, a) }));
  await x.run(2);
  for (const s of [a, d]) assert.equal(s.session.vis.nm, VISIBILITY.bank.nm, s.id);
  for (const s of [a, d]) assert.equal(reckons(x, s), true);
  // D gone: the instructor's card for her ship says nothing of what a bridge sees.
  const dSeat = seatOf(x, d);
  d.link.leave();
  x.stations.splice(x.stations.indexOf(d), 1);
  await x.run(2);
  assert.equal(x.host.cards().find((c) => c.seat === dSeat).sees, null);
});

test('shared sea: a ship taken over far from where her run was is in the weather there as it began', async () => {
  const x = await sea();
  const [a] = x.stations;
  const seat = seatOf(x, a), R = REGION_GUIDE.nm * 1852;
  const at = { e: x.host.world.shipOf(seat).e, n: x.host.world.shipOf(seat).n };
  // A fog bank round a place east of A, its edge 10 km off her (the instructor's ship there for the call).
  const keep = [x.hs.own.e, x.hs.own.n];
  [x.hs.own.e, x.hs.own.n] = [at.e + R + 10000, at.n];
  assert.ok(x.host.weather({ visibility: 'bank' }, { seat: x.host.mine.seat }));
  [x.hs.own.e, x.hs.own.n] = keep;
  await x.run(800, 0.5);
  assert.equal(a.session.options.visibility, 'clear', 'A outside it');
  // Her station quiet, the host steers her: her ship is in the bank (closed in by now) when she is back.
  const tick = a.st.tick;
  a.st.tick = () => 0;
  for (let i = 0; i < 60 && x.host.seats.get(seat).state !== 'bot'; i++) await x.run(1);
  assert.equal(x.host.seats.get(seat).state, 'bot');
  Object.assign(x.host.world.shipOf(seat), { e: at.e + 13000, n: at.n });
  const notes = a.notes.length;
  a.st.tick = tick;
  for (let i = 0; i < 100 && Math.hypot(a.session.own.e - at.e - 13000, a.session.own.n - at.n) > 500; i++) await x.run(0.2);
  assert.equal(x.host.seats.get(seat).state, 'human');
  assert.ok(Math.hypot(a.session.own.e - at.e - 13000, a.session.own.n - at.n) < 500, 'she has her ship where the host had her');
  await x.run(3);
  assert.equal(a.session.options.visibility, 'bank');
  assert.ok(a.session.vis.nm < 1, `${a.session.vis.nm} nm`);
  assert.deepEqual(a.notes.slice(notes).filter((t) => /weather/i.test(t)), []);
  assert.equal(reckons(x, a), true);
});

test('codec: a set-up after a weather inject at step 0 (paused) is taken', async () => {
  const x = await sea({ ids: ['A'] });
  let got = null;
  x.hub.drop = ({ type, data }) => { if (type === MSG.setup && data.you >= 0) got = data; return false; };
  x.join('C');
  await x.run(1);
  x.hub.drop = null;
  assert.ok(got);
  assert.ok(decodeSetup({ ...got, k: 0, wk: 1, vk: 1 }));
  assert.equal(decodeSetup({ ...got, k: 0, wk: 2, vk: 1 }), null);
  assert.equal(decodeSetup({ ...got, k: 5, wk: 6, vk: 1 }), null);
});

test('shared sea: a region made elsewhere that comes to cover a ship brings her the weather as it is there, the bridges and the host as one', async () => {
  const x = await sea();
  const [a, b] = x.stations;
  const R = REGION_GUIDE.nm * 1852, hb = x.host.world.shipOf(seatOf(x, b));
  // The weather round the instructor's ship, put at a place east of B for the call.
  const round = (de, patch) => {
    const keep = [x.hs.own.e, x.hs.own.n];
    [x.hs.own.e, x.hs.own.n] = [hb.e + de, hb.n];
    const ok = x.host.weather(patch, { seat: x.host.mine.seat });
    [x.hs.own.e, x.hs.own.n] = keep;
    return ok;
  };
  // A fog bank 40 miles east of B, closed in there by now; B and A outside it.
  assert.ok(round(40 * 1852, { visibility: 'bank' }));
  await x.run(800, 0.5);
  for (const s of [a, b]) assert.equal(s.session.options.visibility, 'clear', s.id);
  // A rougher sea round a place in it 20 miles east of B: that region is the bank's (closed there), and
  // covers B (and A): the instructor's change brings them the bank as it is, closed.
  const notes = [a, b].map((s) => s.notes.length);
  assert.ok(round(20 * 1852, { sea: 'rough' }));
  assert.ok(R > 20 * 1852);
  await x.run(2);
  for (const [i, s] of [a, b].entries()) {
    assert.equal(s.session.options.visibility, 'bank', s.id);
    assert.equal(s.session.options.sea, 'rough', s.id);
    assert.ok(s.session.vis.nm < 1, `${s.id} ${s.session.vis.nm} nm`);
    assert.deepEqual(s.notes.slice(notes[i]), ['The instructor has changed the weather.'], s.id);
    assert.equal(reckons(x, s), true);
  }
  // The instructor's own ship there has it so too, and a repeat of the same weather changes nothing.
  [x.hs.own.e, x.hs.own.n] = [hb.e + 200, hb.n + 200];
  await x.run(8);
  assert.equal(x.hs.options.visibility, 'bank');
  assert.ok(Math.abs(x.hs.vis.nm - b.session.vis.nm) < 0.05, `${x.hs.vis.nm} nm, B ${b.session.vis.nm} nm`);
  assert.equal(b.notes.length, notes[1] + 1);
});

test('shared sea: a fog bank is the place\'s: a ship that sails into one and is taken over in it, and the instructor\'s ship, have it alike', async () => {
  const x = await sea();
  const [a] = x.stations;
  const seat = seatOf(x, a), R = REGION_GUIDE.nm * 1852;
  const at = { e: x.host.world.shipOf(seat).e, n: x.host.world.shipOf(seat).n };
  // A fog bank round a place east of A, its edge 1 km off her, closed in there by now.
  const keep = [x.hs.own.e, x.hs.own.n];
  [x.hs.own.e, x.hs.own.n] = [at.e + R + 1000, at.n];
  assert.ok(x.host.weather({ visibility: 'bank' }, { seat: x.host.mine.seat }));
  await x.run(800, 0.5);
  assert.ok(x.hs.vis.nm < 1, `the instructor's ship in it: ${x.hs.vis.nm} nm`);
  assert.equal(a.session.options.visibility, 'clear');
  // A taken into it (her ship set 2 km on, a sail in between looks) as the instructor changes the sea
  // far away: the bank there as it is, met as she sails, no change of the instructor's where she is.
  const notes = a.notes.length;
  Object.assign(a.session.own, { e: a.session.own.e + 2000 });
  [x.hs.own.e, x.hs.own.n] = [at.e - 4 * R, at.n];
  assert.ok(x.host.weather({ sea: 'rough' }, { seat: x.host.mine.seat }));
  [x.hs.own.e, x.hs.own.n] = [at.e + R + 1000, at.n];
  x.hub.flush();
  await x.run(2);
  assert.deepEqual(a.notes.slice(notes), ['The weather has changed where you are.']);
  assert.equal(a.session.options.visibility, 'bank');
  assert.ok(Math.abs(a.session.vis.nm - x.hs.vis.nm) < 0.05, `A ${a.session.vis.nm} nm, the instructor ${x.hs.vis.nm} nm`);
  const onset = a.session.vis.onset;
  // Her station quiet, the host steers her a kilometre farther in: back, she has it so still.
  const tick = a.st.tick;
  a.st.tick = () => 0;
  for (let i = 0; i < 60 && x.host.seats.get(seat).state !== 'bot'; i++) await x.run(1);
  assert.equal(x.host.seats.get(seat).state, 'bot');
  const ship = x.host.world.shipOf(seat);
  Object.assign(ship, { e: ship.e + 1000 });
  a.st.tick = tick;
  for (let i = 0; i < 100 && x.host.seats.get(seat).state !== 'human'; i++) await x.run(0.2);
  await x.run(3);
  assert.equal(a.session.options.visibility, 'bank');
  assert.ok(a.session.vis.nm < 1, `${a.session.vis.nm} nm`);
  assert.ok(Math.abs(a.session.vis.onset - onset) < 0.5, `the bank's own onset: ${a.session.vis.onset} s, ${onset} s`);
  [x.hs.own.e, x.hs.own.n] = keep;
  // A fog bank for every ship then: one set new, alike for her and the instructor (both in a bank before).
  [x.hs.own.e, x.hs.own.n] = [a.session.own.e, a.session.own.n];
  await x.run(2);
  assert.ok(x.host.weather({ visibility: 'bank' }));
  assert.equal(x.hs.vis.nm, VISIBILITY.bank.nm, 'her own ship at once');
  await x.run(2);
  assert.ok(Math.abs(a.session.vis.nm - x.hs.vis.nm) < 0.05, `A ${a.session.vis.nm} nm, the instructor ${x.hs.vis.nm} nm`);
  assert.equal(a.session.vis.nm, VISIBILITY.bank.nm, 'set new, not yet closed');
  await x.run(600, 0.5);
  assert.ok(Math.abs(a.session.vis.nm - x.hs.vis.nm) < 0.05, `A ${a.session.vis.nm} nm, the instructor ${x.hs.vis.nm} nm`);
  assert.equal(reckons(x, a), true);
});

test('shared sea: a warp agreed before the host\'s first look stops as the fog comes; a region\'s centre is the one every station has', async () => {
  // The run just begun: no look yet at what any bridge sees.
  const x = await sea({ lead: 0 });
  const [a, b] = x.stations;
  for (const s of [a, b]) assert.equal(x.host.cards().find((c) => c.seat === seatOf(x, s)).sees, null);
  x.host.askWarp(2);
  for (let i = 0; i < 9 && ![a, b].every((s) => s.asks.at(-1)); i++) await x.run(0.1);
  for (const s of [a, b]) s.st.answerWarp(s.asks.at(-1).id, true);
  await x.run(0.1);
  assert.equal(warpOf(x.hs), 2, `${x.hostNotes.join(' | ')} at ${x.hs.time.toFixed(1)} s`);
  for (const s of [a, b]) assert.equal(x.host.cards().find((c) => c.seat === seatOf(x, s)).sees, 15, 'seen as it came on');
  assert.ok(x.host.weather({ visibility: 'fog' }));
  for (let i = 0; i < 65 && warpOf(x.hs) > 1; i++) await x.run(0.1);
  for (const s of [a, b]) assert.ok(s.session.vis.nm < 1, `${s.id} ${s.session.vis.nm} nm`);
  assert.equal(warpOf(x.hs), 1);
  assert.equal(x.hostNotes.at(-1), WARP_TEXT.visibility);
  // Fog round A: its centre to the 1e-4 degree the wire has.
  assert.ok(x.host.weather({ visibility: 'bank' }, { seat: seatOf(x, a) }));
  const [r] = x.host.regions;
  assert.deepEqual([r.lat, r.lon], [Math.round(r.lat * 1e4) / 1e4, Math.round(r.lon * 1e4) / 1e4]);
  const [got] = decodeWx(wire(encodeWx({ visibility: 'clear', sea: 'moderate', precip: 'none', k: 9, vk: 0, regions: x.host.regions }))).regions;
  assert.deepEqual([got.lat, got.lon], [r.lat, r.lon]);
});

test('shared sea: a warp raised while a visibility closes still stops (what each bridge saw is kept); a station\'s ask for real time is sent again until the host is at ×1', async () => {
  const x = await sea({ lead: 0 });
  const [a, b] = x.stations, ms0 = x.ms;
  // The host looks round every eleventh tick of 0.1 s (lookClock): the ticks are counted from her start.
  const ticks = () => Math.round((x.ms - ms0) / 100);
  const agree = async (want, who = [a, b]) => {
    x.host.askWarp(want);
    for (let i = 0; i < 9 && !who.every((s) => s.asks.at(-1)?.want === want); i++) await x.run(0.1);
    return who.map((s) => s.asks.at(-1).id);
  };
  const [ia, ib] = await agree(2);
  a.st.answerWarp(ia, true); b.st.answerWarp(ib, true);
  await x.run(0.1);
  assert.equal(warpOf(x.hs), 2, x.hostNotes.join(' | '));
  // ×4 asked: A agrees; B's yes comes as a fog has reached every bridge, before the next look.
  const [ja, jb] = await agree(4);
  a.st.answerWarp(ja, true);
  while (ticks() % 11 !== 0) await x.run(0.1);
  assert.equal(warpOf(x.hs), 2);
  assert.ok(x.host.weather({ visibility: 'fog' }));
  await x.run(0.8);
  b.st.answerWarp(jb, true);
  await x.run(0.1);
  for (let i = 0; i < 40 && warpOf(x.hs) > 1; i++) await x.run(0.1);
  assert.equal(warpOf(x.hs), 1, `still ×${warpOf(x.hs)}: ${x.hostNotes.join(' | ')}`);
  assert.equal(x.hostNotes.at(-1), WARP_TEXT.visibility);
  // Clear again, ×4 agreed; A's ask for real time is lost on her link: she sends it again.
  assert.ok(x.host.weather({ visibility: 'clear' }));
  await x.run(1.2);
  const [ka, kb] = await agree(4);
  a.st.answerWarp(ka, true); b.st.answerWarp(kb, true);
  await x.run(0.2);
  assert.equal(warpOf(x.hs), 4, x.hostNotes.join(' | '));
  let tries = 0;
  x.hub.drop = ({ type }) => type === MSG.warp && ++tries === 1;
  assert.equal(a.st.askWarp(1), true);
  for (let i = 0; i < 30 && warpOf(x.hs) > 1; i++) await x.run(0.1);
  x.hub.drop = null;
  assert.equal(warpOf(x.hs), 1, `still ×${warpOf(x.hs)}`);
  assert.ok(tries >= 2, `${tries} asks`);
  assert.equal(x.hostNotes.at(-1), WARP_TEXT.asked);
  // Heard at ×1: no more asks for real time from her (a later warp is not taken back by an old one).
  const sent = [];
  x.hub.drop = ({ type, from }) => (type === MSG.warp && sent.push(from), false);
  await x.run(2);
  x.hub.drop = null;
  assert.deepEqual(sent, []);
  // At ×1 A asks for ×2, then withdraws it, the withdrawal lost: sent again until her ask is gone at the host.
  const hostAsks = [];
  x.host.on('warp-ask', (q) => hostAsks.push(q));
  assert.equal(a.st.askWarp(2), true);
  for (let i = 0; i < 9 && !hostAsks.at(-1); i++) await x.run(0.1);
  const mine = hostAsks.at(-1);
  assert.equal(mine?.want, 2);
  tries = 0;
  x.hub.drop = ({ type }) => type === MSG.warp && ++tries === 1;
  assert.equal(a.st.askWarp(1), true);
  await x.run(3);
  x.hub.drop = null;
  assert.ok(tries >= 2, `${tries} withdrawals`);
  assert.equal(hostAsks.at(-1), null, 'her ask withdrawn at the host');
  assert.equal(x.host.answerWarp(mine.id, true), false);
  await x.run(1);
  assert.equal(warpOf(x.hs), 1);
  // Another ship's later ask is not hers to take back: A's ask for real time heard, its word back to her
  // lost, B asks at once; A's ask again (the same, as she had it: none standing) leaves B's standing.
  let acks = 0;
  const seen = [];
  x.hub.drop = ({ type, from, to }) => {
    if (type !== MSG.warp) return false;
    if (to === 'A') return ++acks === 1;
    seen.push(from);
    return false;
  };
  assert.equal(a.st.askWarp(1), true);
  await x.run(0.1);
  assert.equal(b.st.askWarp(2), true);
  await x.run(3);
  x.hub.drop = null;
  assert.ok(acks >= 2, `${acks} words back to A`);
  assert.deepEqual(seen.filter((f) => f === 'A').length, 2, 'A asked twice, then heard');
  assert.equal(hostAsks.at(-1)?.want, 2, 'B\'s ask stands');
  assert.equal(warpOf(x.hs), 1);
  // The same when her ask (none standing as she had it) is first heard after B's ask: its first send lost,
  // B asks, then her ask comes again. B's stands.
  assert.equal(b.st.askWarp(1), true);
  await x.run(1);
  assert.equal(hostAsks.at(-1), null);
  let first = 0;
  x.hub.drop = ({ type, from, data }) => type === MSG.warp && from === 'A' && data.s === 1 && ++first === 1;
  assert.equal(a.st.askWarp(1), true);
  await x.run(0.1);
  assert.equal(b.st.askWarp(2), true);
  await x.run(3);
  x.hub.drop = null;
  assert.ok(first >= 2, `${first} asks`);
  assert.equal(hostAsks.at(-1)?.want, 2, 'B\'s ask stands after A\'s came');
  assert.equal(warpOf(x.hs), 1);
  // Her says overtaken on the way are not taken again. B withdraws her ask and is heard; then the ask
  // she sent before it comes late (a relay's late batch): nothing asked, still ×1.
  const held = [];
  x.hub.drop = ({ type, from, to, data }) => type === MSG.warp && from === 'B' && data.w !== undefined && held.push({ from, to, type, data }) > 0;
  assert.equal(b.st.askWarp(4), true);
  await x.run(0.5);
  x.hub.drop = null;
  assert.equal(held.length, 1);
  assert.equal(b.st.askWarp(1), true);
  await x.run(1);
  assert.equal(hostAsks.at(-1), null, 'B\'s ask taken back');
  for (const h of held) x.hub.forge(h.from, h.to, h.type, h.data);
  await x.run(1);
  assert.equal(hostAsks.at(-1), null, 'her late ask not taken');
  assert.equal(warpOf(x.hs), 1);
  // Her real time takes back another ship's ask she was shown.
  assert.equal(b.st.askWarp(2), true);
  for (let i = 0; i < 20 && !a.asks.at(-1); i++) await x.run(0.1);
  assert.equal(a.asks.at(-1)?.want, 2);
  assert.equal(a.st.askWarp(1), true);
  await x.run(1);
  assert.equal(hostAsks.at(-1), null, 'the ask she was shown taken back');
  // A word back for another of her asks is not this one's: she asks again.
  const again = [];
  let lose = true;
  x.hub.drop = ({ type, from, to, data }) => {
    if (type !== MSG.warp) return false;
    if (from === 'A' && data.s === 1) { again.push(data.q); return false; }
    return lose && to === 'A' && data.k !== undefined && data.k !== 999;
  };
  assert.equal(a.st.askWarp(1), true);
  x.hub.forge('host', 'A', MSG.warp, encodeWarp({ ack: 999 }));
  await x.run(2.5);
  assert.ok(again.length >= 3 && new Set(again).size === 1, `${again}`);
  lose = false;
  await x.run(1.5);
  const after = again.length;
  await x.run(2);
  x.hub.drop = null;
  assert.equal(again.length, after, 'heard at last: no more');
  // A repeat of an ask for real time already heard (its word back lost) is acknowledged, not taken again:
  // a warp agreed since stands.
  const acked = [];
  let repeat = null;
  x.hub.drop = ({ type, from, to, data }) => {
    if (type !== MSG.warp) return false;
    if (from === 'A' && data.s === 1 && !repeat) { repeat = { from, to, type, data }; return false; }
    if (to === 'A' && data.k !== undefined) { acked.push(data.k); return acked.length === 1; }
    return false;
  };
  assert.equal(a.st.askWarp(1), true);
  await x.run(0.3);
  assert.equal(x.host.askWarp(2), true);
  await x.run(0.5);
  for (const s of [a, b]) s.st.answerWarp(s.asks.at(-1).id, true);
  await x.run(1);
  assert.equal(warpOf(x.hs), 2, 'a warp agreed since');
  x.hub.forge(repeat.from, repeat.to, repeat.type, repeat.data);
  await x.run(0.5);
  x.hub.drop = null;
  assert.equal(warpOf(x.hs), 2, 'her old ask for real time not taken again');
  assert.ok(acked.length >= 2 && acked.every((k) => k === repeat.data.q), `acknowledged again: ${acked}`);
  // Her no to another ship's ask, said while her ask for real time is unheard (its first send lost): the ask
  // goes again after her no, and is taken: ×1.
  assert.equal(b.st.askWarp(4), true);
  for (let i = 0; i < 20 && a.asks.at(-1)?.want !== 4; i++) await x.run(0.1);
  assert.equal(a.asks.at(-1)?.want, 4);
  let lost = 0;
  x.hub.drop = ({ type, from, data }) => type === MSG.warp && from === 'A' && data.s === 1 && ++lost === 1;
  assert.equal(a.st.askWarp(1), true);
  assert.equal(a.st.answerWarp(a.asks.at(-1).id, false), true);
  for (let i = 0; i < 40 && warpOf(x.hs) > 1; i++) await x.run(0.1);
  x.hub.drop = null;
  assert.equal(warpOf(x.hs), 1, `still ×${warpOf(x.hs)} after ${lost} asks: ${x.hostNotes.join(' | ')}`);
  assert.equal(x.hostNotes.at(-1), WARP_TEXT.asked);
  // At ×1, her ask for real time unheard as yet (its words back held up); B asks ×2, the host agrees, A
  // says no. Her no and her ask sent again after it come the other way round: her ask takes back the one
  // she refused (her no, overtaken, is not taken), and B's ask does not stand.
  await x.run(2);
  assert.equal(hostAsks.at(-1), null);
  let no = null;
  x.hub.drop = ({ type, from, to, data }) => {
    if (type !== MSG.warp) return false;
    if (to === 'A' && data.k !== undefined) return true;
    if (from === 'A' && data.a !== undefined && data.y === 0 && !no) { no = { from, to, type, data }; return true; }
    return false;
  };
  assert.equal(a.st.askWarp(1), true);
  await x.run(0.3);
  const shownBefore = a.asks.at(-1)?.id;
  assert.equal(b.st.askWarp(2), true);
  for (let i = 0; i < 20 && !(a.asks.at(-1)?.want === 2 && a.asks.at(-1).id !== shownBefore); i++) await x.run(0.1);
  assert.equal(hostAsks.at(-1)?.want, 2);
  assert.equal(x.host.answerWarp(hostAsks.at(-1).id, true), true);
  assert.equal(a.st.answerWarp(a.asks.at(-1).id, false), true);
  await x.run(0.5);
  assert.ok(no, 'her no held');
  x.hub.forge(no.from, no.to, no.type, no.data);
  await x.run(1);
  x.hub.drop = null;
  await x.run(1.5);
  assert.equal(hostAsks.at(-1), null, 'the ask she refused taken back');
  assert.equal(warpOf(x.hs), 1);
  // On the wire: her ask for real time, its sequence and the ask she had; the host's word back.
  assert.deepEqual(decodeWarp(encodeWarp({ want: 4, seq: 9 })), { want: 4, seq: 9 });
  assert.deepEqual(decodeWarp(encodeWarp({ id: 2, yes: false, seq: 10 })), { id: 2, yes: false, seq: 10 });
  assert.equal(decodeWarp({ w: 2, q: 1.5 }), null);
  assert.deepEqual(decodeWarp(encodeWarp({ slow: true, seq: 7, ask: 3 })), { slow: true, seq: 7, ask: 3 });
  assert.deepEqual(decodeWarp(encodeWarp({ ack: 7 })), { ack: 7 });
  assert.equal(decodeWarp({ s: 1, q: 0, x: 0 }), null);
  assert.equal(decodeWarp({ k: -1 }), null);
});

test('shared sea: clear weather has no edge: a fog cleared again where it was is no news to a ship that crosses into it', async () => {
  const x = await sea();
  const [a] = x.stations;
  const seat = seatOf(x, a), R = REGION_GUIDE.nm * 1852;
  const at = { e: x.host.world.shipOf(seat).e, n: x.host.world.shipOf(seat).n };
  // Fog round the instructor's ship east of A, its edge 1 km off her; then clear there again.
  [x.hs.own.e, x.hs.own.n] = [at.e + R + 1000, at.n];
  assert.ok(x.host.weather({ visibility: 'fog' }, { seat: x.host.mine.seat }));
  await x.run(2);
  assert.ok(x.host.weather({ visibility: 'clear' }, { seat: x.host.mine.seat }));
  await x.run(2);
  assert.equal(x.hs.options.visibility, 'clear');
  const wxNews = (s, from) => s.record.since(from).filter((e) => /weather/i.test(e.text)).map((e) => e.text);
  const notes = a.notes.length, mine = a.session.record.total, hers = x.hs.record.total;
  // The instructor's ship out of it and back; A sails into it.
  [x.hs.own.e, x.hs.own.n] = [at.e - 4 * R, at.n];
  await x.run(1.2);
  [x.hs.own.e, x.hs.own.n] = [at.e + R + 1000, at.n];
  await x.run(1.2);
  Object.assign(a.session.own, { e: a.session.own.e + 2000 });
  await x.run(2.4);
  assert.deepEqual(a.notes.slice(notes).filter((n) => /weather/i.test(n)), []);
  assert.deepEqual(wxNews(a.session, mine), []);
  assert.deepEqual(wxNews(x.hs, hers), []);
  assert.equal(a.session.options.visibility, 'clear');
});
