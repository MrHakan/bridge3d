// The voyage log (M6): each ship's own record of a passage of days, kept in latitude and longitude, its
// track stored in chunks (a bounded memory), exported as GPX and as text.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createVoyageLog, memoryStore, idbStore, indexedDbOf, pruneVoyages, voyageId, toGpx, toText, utcOf, isoOf, gcNm, entryKind, VOYAGE_GUIDE, GPX_EXT_NS } from '../js/voyage.js';
import { readFileSync } from 'node:fs';
import { MED_PORTS, loadMed } from '../js/areas/med.js';
import { createSession, STEP } from '../js/sim.js';

const NM = 1852, KN = NM / 3600, RAD = Math.PI / 180;

/** A local plane round (lat0, lon0) (east, north in metres), as an area's projection. */
function plane(lat0, lon0) {
  const k = Math.cos(lat0 * RAD) * 60 * NM;
  return { toLatLon: (e, n) => [lat0 + n / (60 * NM), lon0 + e / k], toEN: (lat, lon) => [(lon - lon0) * k, (lat - lat0) * 60 * NM] };
}

/** A session as the log reads it: her ship, the time, its record, the ships round her, her clearance. */
function fakeSession(P) {
  const events = [];
  return {
    projection: P, time: 0, result: null, ukc: { ukc: 30 },
    own: { e: 0, n: 0, heading: 90, speed: 15 * KN },
    traffic: { ships: [] },
    record: { events, get total() { return events.length; }, since: (from) => events.slice(from) },
    note(text) { events.push({ t: this.time, kind: 'note', text }); }
  };
}

test('a voyage of three days: distance, fixes in chunks, a bounded memory, ports and ships passed, the log', async () => {
  const P = plane(36, 0), s = fakeSession(P), store = memoryStore();
  // A port 5 NM north of her track a day on; a ship that passes 1 NM off on the second day.
  const [plat, plon] = P.toLatLon(15 * NM * 24, 5 * NM);
  const log = createVoyageLog({ ship: 'SEA CAT', voyage: { id: 'x', label: 'Gibraltar to Piraeus' }, utc0: 6 * 3600, date0: '2026-03-01', ports: [{ name: 'Testport', lat: plat, lon: plon }], store, progress: (x) => Math.min(1, x.time / (72 * 3600)), arrived: (x) => x.time >= 72 * 3600 });
  const other = { id: 7, e: 0, n: 0, alive: true, spec: { name: 'NORD STAR' } };
  const dt = 10;
  for (let t = 0; t <= 72 * 3600; t += dt) {
    s.time = t;
    s.own.e = 15 * KN * t;
    // The other ship on the reciprocal course a mile north of her track, abeam on day 2 at 1200 (her 30th hour).
    const tc = 30 * 3600;
    other.e = 15 * KN * tc - 15 * KN * (t - tc); other.n = NM;
    s.traffic.ships = Math.abs(t - tc) < 3600 ? [other] : [];
    if (t === 40 * 3600) { s.ukc = { ukc: 4.2 }; s.note('Weather changed: Fog — about 0.3 nm; sea moderate; no rain.'); }
    else if (t === 40 * 3600 + dt) s.ukc = { ukc: 30 };
    if (t === 72 * 3600) s.result = { kind: 'success', time: t };
    log.step(s);
  }
  await log.end();
  const m = log.summary();
  assert.ok(Math.abs(m.distanceNm - 1080) < 1080 * 0.005, `${m.distanceNm} NM`);
  assert.ok(Math.abs(m.avgKn - 15) < 0.1, `${m.avgKn} kn`);
  assert.equal(m.fixes, 72 * 60 + 1);
  // The track in chunks of six hours: memory holds the chunk being filled.
  assert.ok(store.size >= 12, `${store.size} chunks`);
  const track = await log.track();
  assert.equal(track.length, m.fixes);
  assert.ok(track.every((f, i) => i === 0 || f[0] > track[i - 1][0]), 'in time order');
  assert.ok(track.slice(1).every((f) => Math.abs(f[4] - 15) < 0.2 && Math.abs(f[3] - 90) <= 1), 'course and speed made good');
  // The port passed, the ship that crossed, her least clearance, the weather, the arrival.
  assert.equal(m.ports.length, 1);
  assert.ok(Math.abs(m.ports[0].nm - 5) < 0.1, `${m.ports[0].nm} NM off`);
  assert.equal(m.closest[0].name, 'NORD STAR');
  assert.ok(Math.abs(m.closest[0].nm - 1) < 0.05, `${m.closest[0].nm} NM`);
  assert.equal(utcOf(log.utc0, m.closest[0].t).text, '1200 UTC');
  assert.equal(utcOf(log.utc0, m.closest[0].t).day, 2);
  assert.equal(m.minUkc.m, 4.2);
  assert.equal(m.arrivedAt, 72 * 3600);
  assert.equal(m.share, 1);
  const entries = await log.allEntries();
  assert.deepEqual(entries.map((e) => e.kind), ['port', 'weather']);
  // Its exports: GPX, a point a fix in UTC; the text log.
  const gpx = toGpx(log, track);
  assert.equal((gpx.match(/<trkpt /g) ?? []).length, m.fixes);
  assert.match(gpx, /<trkpt lat="36" lon="0"><time>2026-03-01T06:00:00Z<\/time>/);
  assert.match(gpx, /<time>2026-03-04T06:00:00Z<\/time><extensions><b3d:sog>15<\/b3d:sog><\/extensions><\/trkpt>\s*<\/trkseg>/);
  assert.match(gpx, new RegExp(`<gpx version="1\\.1" creator="bridge3d" xmlns="http://www\\.topografix\\.com/GPX/1/1" xmlns:b3d="${GPX_EXT_NS}">`));
  assert.equal((gpx.match(/<trkseg>/g) ?? []).length, 1);
  assert.match(gpx, /Not for navigation/);
  const text = toText(log, entries);
  assert.match(text, /^Voyage log — SEA CAT\nGibraltar to Piraeus\nBegan Day 1 0600 UTC; 72 h 00 min on passage\./);
  assert.match(text, /Distance run 108\d\.\d NM, average 15\.0 kn\./);
  assert.match(text, /Passage made good 100%, complete at Day 4 0600 UTC\./);
  assert.match(text, /Least UKC 4\.2 m at Day 2 2200 UTC/);
  assert.match(text, /NORD STAR: 1\.00 NM at Day 2 1200 UTC/);
  assert.match(text, /Day 2 0600 UTC .*\[port\] Testport: passed 5\.0 NM off\./);
  // (Where she was at her closest, not the harbour.)
  const port = entries.find((e) => e.kind === 'port');
  assert.ok(gcNm(port.lat, port.lon, ...P.toLatLon(15 * NM * 24, 0)) < 0.05, JSON.stringify(port));
  assert.match(text, /Day 2 2200 UTC .*\[weather\] Weather changed: Fog/);
});

test('a position taken, not sailed (a hand-over, a reset) is logged and not run; the log keeps its entries bounded', async () => {
  const P = plane(40, 10), s = fakeSession(P);
  const log = createVoyageLog({ ship: 'A', voyage: { id: 'free', label: 'Free sailing' }, guide: { ...VOYAGE_GUIDE, entries: 5 } });
  log.step(s);
  s.time = 60; s.own.e = 15 * KN * 60; log.step(s);
  s.time = 120; s.own.e += 10 * NM; log.step(s);
  s.time = 180; s.own.e += 15 * KN * 60; log.step(s);
  assert.ok(Math.abs(log.distanceNm - 0.5) < 0.01, `${log.distanceNm} NM`);
  assert.match(log.entries.at(-1).text, /^Position taken over 10\.0 NM from where she was last \(not sailed\)\.$/);
  for (let i = 0; i < 9; i++) { s.time += 60; s.note(`VTS: report ${i}.`); log.step(s); }
  assert.equal(log.entries.length, 5);
  assert.equal(log.entries.at(-1).text, 'VTS: report 8.');
  assert.equal((await log.allEntries()).length, 10);
  assert.match(toText(log, await log.allEntries()), /Free sailing: no passage to complete\./);
  // Her track a new segment from the position taken: the jump neither drawn nor measured.
  const track = await log.track();
  assert.deepEqual(track.map((f) => f[5] ?? 0), [0, 0, 1, ...track.slice(3).map(() => 0)]);
  const gpx = toGpx(log, track);
  assert.equal((gpx.match(/<trkseg>/g) ?? []).length, 2);
  assert.equal((gpx.match(/<trkpt /g) ?? []).length, track.length);
});

test('a fix every minute on its schedule, whatever the frames: an hour at ×16 and 10 frames a second is 61', () => {
  const s = fakeSession(plane(36, 0));
  const log = createVoyageLog({ ship: 'A', voyage: { id: 'free', label: 'Free sailing' } });
  for (let k = 0; k <= 2250; k++) { s.time = k * 1.6; s.own.e = 15 * KN * s.time; log.step(s); }
  assert.equal(log.fixes, 61);
});

test('a passage made only at its end; the ships near her now in the summary; nothing logged once her run is over', async () => {
  const P = plane(36, 0), s = fakeSession(P);
  let at = false;
  const log = createVoyageLog({ ship: 'A', voyage: { id: 'x', label: 'X' }, progress: () => 1, arrived: () => at });
  const other = { id: 3, e: NM, n: 0, alive: true, spec: { name: 'NEAR ONE' } };
  s.traffic.ships = [other];
  log.step(s);
  // On the route's last leg, projected to its end but not there.
  s.time = 60; log.step(s);
  assert.equal(log.share, 0.999);
  assert.equal(log.arrivedAt, null);
  assert.match(toText(log, await log.allEntries()), /Passage made good 99%\./);
  // Mid-run, the ship a mile off is among her closest.
  assert.deepEqual(log.summary().closest.map((c) => c.name), ['NEAR ONE']);
  at = true; s.time = 120; log.step(s);
  assert.equal(log.arrivedAt, 120);
  assert.equal(log.share, 1);
  s.result = { kind: 'success', time: 120 }; s.time = 180; log.step(s);
  const done = log.summary();
  // The world runs on round her: another ship, another fix, none of it hers.
  s.traffic.ships = [other, { id: 4, e: 0.5 * NM, n: 0, alive: true, spec: { name: 'LATE ONE' } }];
  for (let t = 240; t < 1200; t += 60) { s.time = t; s.own.e += 900; log.step(s); }
  assert.deepEqual(log.summary(), done);
  assert.deepEqual(log.summary().closest.map((c) => c.name), ['NEAR ONE']);
  // A run ended in success elsewhere (a man overboard recovered) is not her passage made.
  const s2 = fakeSession(P), log2 = createVoyageLog({ ship: 'B', voyage: { id: 'x', label: 'X' }, progress: () => 0.4, arrived: () => false });
  log2.step(s2);
  s2.time = 60; s2.result = { kind: 'success', text: 'Person recovered.', time: 60 }; log2.step(s2);
  assert.equal(log2.arrivedAt, null);
  assert.equal(log2.share, 0.4);
});

test('a store that will not take a chunk (its quota full): the chunk kept, the voyage whole, the next one stored, the exports and the discard work', async () => {
  const base = memoryStore();
  let refuse = 1;
  const store = { ...base, put: async (c) => { if (refuse-- > 0) throw new DOMException('quota', 'QuotaExceededError'); return base.put(c); }, all: base.all, clear: base.clear };
  const s = fakeSession(plane(36, 0));
  const log = createVoyageLog({ ship: 'A', voyage: { id: 'free', label: 'Free sailing' }, store, guide: { ...VOYAGE_GUIDE, chunkFixes: 10 } });
  const warn = console.warn;
  console.warn = () => {};
  try {
    for (let t = 0; t <= 3600; t += 10) { s.time = t; s.own.e = 15 * KN * t; log.step(s); }
    await log.end();
    const track = await log.track();
    assert.equal(track.length, 61);
    assert.ok(track.every((f, i) => i === 0 || f[0] > track[i - 1][0]), 'in time order');
    assert.ok(base.size >= 5, `${base.size} chunks stored after the one refused`);
    assert.ok(toGpx(log, track).includes('<trkpt '));
    await log.discard();
    assert.equal(base.size, 0);
  } finally {
    console.warn = warn;
  }
});

test('an export while a chunk is stored (a station runs on in her debrief): every fix once, none lost', async () => {
  const base = memoryStore();
  let gate = null;
  // The store's read held up while the 10th fix rolls the chunk over and stores it.
  // (A chunk in the store before the export: the store is read, and the read held at the gate.)
  let atGate = false;
  const store = { ...base, all: async () => { const got = await base.all(); if (gate) { atGate = true; await gate; } return got; } };
  const s = fakeSession(plane(36, 0));
  const log = createVoyageLog({ ship: 'A', voyage: { id: 'free', label: 'Free sailing' }, store, guide: { ...VOYAGE_GUIDE, chunkFixes: 10 } });
  for (let k = 0; k < 19; k++) { s.time = k * 60; s.own.e = 15 * KN * s.time; log.step(s); }
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(base.size, 1);
  let open;
  gate = new Promise((r) => { open = r; });
  const reading = log.track();
  await new Promise((r) => setTimeout(r, 0));
  assert.ok(atGate, 'the store read, and held');
  for (let k = 19; k < 22; k++) { s.time = k * 60; s.own.e = 15 * KN * s.time; log.step(s); }
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(base.size, 2, 'the chunk stored while the read was out');
  open();
  const got = await reading;
  assert.deepEqual(got.map((f) => f[0] / 60), [...Array(19).keys()]);
  gate = null;
  assert.deepEqual((await log.track()).map((f) => f[0] / 60), [...Array(22).keys()]);
});

test('a read of the store that fails: tried again once, else the export refused (never part of the voyage as the whole)', async () => {
  const base = memoryStore();
  let fail = 0;
  const store = { ...base, all: async () => { if (fail-- > 0) throw new DOMException('aborted', 'AbortError'); return base.all(); } };
  const s = fakeSession(plane(36, 0));
  const log = createVoyageLog({ ship: 'A', voyage: { id: 'free', label: 'Free sailing' }, store, guide: { ...VOYAGE_GUIDE, chunkFixes: 2 } });
  for (let k = 0; k < 5; k++) { s.time = k * 60; s.own.e = 15 * KN * s.time; log.step(s); }
  fail = 1;
  assert.equal((await log.track()).length, 5);
  fail = 2;
  await assert.rejects(log.allEntries(), /aborted/);
  // A store that gives back less than it took: refused too.
  const base2 = memoryStore(), lossy = { ...base2, all: async () => (await base2.all()).slice(1) };
  const log2 = createVoyageLog({ ship: 'A', voyage: { id: 'free', label: 'Free sailing' }, store: lossy, guide: { ...VOYAGE_GUIDE, chunkFixes: 2 } });
  for (let k = 0; k < 5; k++) { s.time = k * 60; log2.step(s); }
  await assert.rejects(log2.track(), /could not be read whole/);
});

test('her run over: the result frame\'s alarms noted after the log\'s look are logged, then nothing; a man overboard lost is no arrival', async () => {
  const s = fakeSession(plane(36, 0));
  s.recordClosed = false;
  const log = createVoyageLog({ ship: 'A', voyage: { id: 'x', label: 'X' }, progress: () => 0.5, arrived: () => false, closed: (x) => !!x.recordClosed });
  log.step(s);
  s.time = 30;
  s.result = { kind: 'mob-lost', text: 'The person was not recovered within 20 minutes.', time: 30 };
  s.record.events.push({ t: 30, kind: 'result', text: s.result.text, level: 'alarm' });
  log.step(s);
  // (js/main.js: the result frame's alerts noted after the log's step, the record then closed.)
  s.record.events.push({ t: 30, kind: 'alert', level: 'alarm', text: 'Anchor watch: dragging' });
  s.recordClosed = true;
  s.own.e += 5000; s.time = 31;
  log.step(s);
  s.record.events.push({ t: 40, kind: 'alert', level: 'alarm', text: 'Too late' });
  s.time = 40; log.step(s);
  const kinds = (await log.allEntries()).map((e) => `${e.kind}: ${e.text}`);
  assert.deepEqual(kinds, ['incident: The person was not recovered within 20 minutes.', 'incident: Anchor watch: dragging']);
  assert.equal(log.arrivedAt, null);
  assert.equal(log.summary().distanceNm, 0, 'nothing sailed once her run is over');
});

test('the least clearance her session kept between two looks; a port she is off now in the summary', () => {
  const P = plane(36, 0), s = fakeSession(P);
  const [plat, plon] = P.toLatLon(0, 2 * NM);
  const log = createVoyageLog({ ship: 'A', voyage: { id: 'free', label: 'Free sailing' }, ports: [{ name: 'Nearport', lat: plat, lon: plon }] });
  s.stats = { minUkc: 12.3 };
  log.step(s);
  s.time = 60; s.ukc = { ukc: 14 }; s.stats.minUkc = 9.8; log.step(s);
  assert.equal(log.summary().minUkc.m, 9.8);
  // Off it now, not passed.
  assert.deepEqual(log.summary().off.map((p) => p.name), ['Nearport']);
  assert.deepEqual(log.summary().ports, []);
});

test('her record read from its start: what came before her first frame logged; a port she is off as it ends off it still', async () => {
  const P = plane(36, 0), s = fakeSession(P);
  const [plat, plon] = P.toLatLon(0, 0.5 * NM);
  s.record.events.push({ t: 0, kind: 'note', text: 'VHF ch 16 — Instructor: all stations, report your positions.' });
  const log = createVoyageLog({ ship: 'A', voyage: { id: 'x', label: 'X' }, ports: [{ name: 'Nearport', lat: plat, lon: plon }] });
  log.step(s);
  s.time = 60;
  log.step(s);
  await log.end();
  const es = await log.allEntries();
  assert.ok(es.some((e) => /report your positions/.test(e.text)), JSON.stringify(es));
  assert.deepEqual(log.summary().ports, []);
  assert.deepEqual(log.summary().off.map((p) => p.name), ['Nearport']);
  assert.match(es.find((e) => e.kind === 'port').text, /^Nearport: reached \(she was off it as the voyage ended\)\.$/);
});

test('taken back from the host, however short the jump: a new segment, nothing measured across it', async () => {
  const s = fakeSession(plane(36, 0));
  const log = createVoyageLog({ ship: 'A', voyage: { id: 'free', label: 'Free sailing' } });
  for (let k = 0; k <= 3; k++) { s.time = k * 60; s.own.e = 15 * KN * s.time; log.step(s); }
  const before = log.distanceNm;
  // The host steered her while her station was away: 0.6 NM on from where her station last had her.
  s.time = 240; s.own.e += 0.6 * NM + 15 * KN * 60;
  s.adopted = 1;
  log.step(s);
  assert.equal(log.distanceNm, before);
  for (let k = 5; k <= 6; k++) { s.time = k * 60; s.own.e += 15 * KN * 60; log.step(s); }
  const tr = await log.track();
  assert.equal(tr.filter((f) => f[5] === 1).length, 1);
  assert.ok(tr.every((f) => f[4] < 16), JSON.stringify(tr.map((f) => f[4])));
  assert.equal((await log.gpxText()).match(/<trkseg>/g).length, 2);
  assert.ok((await log.allEntries()).some((e) => /^Position taken over 0\.\d NM/.test(e.text)));
});

test('her first fix after a position taken: her course and speed over the ground, sternway and drift with it', async () => {
  const s = fakeSession(plane(36, 0));
  const log = createVoyageLog({ ship: 'A', voyage: { id: 'free', label: 'Free sailing' } });
  // Heading 090°, making sternway at 10 kn (west over the ground), a 1 kn set to the north.
  Object.assign(s.own, { heading: 90, speed: -10 * KN, drift: [0, 1 * KN] });
  log.step(s);
  const [f] = await log.track();
  assert.equal(f[4], +Math.hypot(10, 1).toFixed(1));
  assert.equal(f[3], Math.round((Math.atan2(-10, 1) / (Math.PI / 180) + 360) % 360));
  assert.ok(f[3] > 270 && f[3] < 280, String(f[3]));
});

test('her weather as she began logged, and a change her record does not tell; one it tells logged once', async () => {
  const s = fakeSession(plane(36, 0));
  Object.assign(s, { weather: { rain: 1, label: 'Heavy rain', rev: 0 }, vis: { label: 'Fog' }, sea: { label: 'Rough' } });
  const log = createVoyageLog({ ship: 'A', voyage: { id: 'x', label: 'X' } });
  log.step(s);
  // A station's weather as her run began, after her first frame (not in her record).
  s.time = 30;
  Object.assign(s, { weather: { rain: 0, label: 'None', rev: 1 }, vis: { label: 'Good' }, sea: { label: 'Slight' } });
  log.step(s);
  // An inject her record tells.
  s.time = 60;
  Object.assign(s, { weather: { rain: 0, label: 'None', rev: 2 }, vis: { label: 'Moderate' }, sea: { label: 'Moderate' } });
  s.record.events.push({ t: 60, kind: 'note', text: 'Weather changed: Moderate; sea moderate; no rain.' });
  log.step(s);
  s.time = 90;
  log.step(s);
  assert.deepEqual((await log.allEntries()).filter((e) => e.kind === 'weather').map((e) => e.text), [
    'Weather as she began: Fog; sea rough; heavy rain.',
    'Weather: Good; sea slight; no rain.',
    'Weather changed: Moderate; sea moderate; no rain.'
  ]);
});

test('a voyage open in a tab marks its life in the store as it opens (outside its chunks); none once it is closed', async () => {
  const puts = [];
  const idb = {
    open() {
      const req = {};
      setTimeout(() => {
        req.result = {
          transaction() {
            const t = {};
            return Object.assign(t, { objectStore: () => ({ put(v) { puts.push(v); setTimeout(() => t.oncomplete?.(), 0); return {}; } }) });
          },
          close() {}
        };
        req.onsuccess();
      }, 0);
      return req;
    }
  };
  const before = Date.now();
  // Its Web Lock held while it is open, let go as it closes.
  const held = new Set();
  const locks = { request(name, fn) { held.add(name); return Promise.resolve(fn({ name })).then(() => held.delete(name)); } };
  const st = idbStore('v-live', idb, locks);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(puts.length, 1);
  assert.equal(puts[0].voyage, 'v-live');
  assert.equal(puts[0].n, -1);
  assert.ok(puts[0].w >= before);
  assert.deepEqual([...held], ['bridge3d-voyage:v-live']);
  st.close();
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual([...held], []);
});

test('chunks the database had and could not read into memory as a newer page took it: an export says so, not \'try again\'', async () => {
  let db;
  const idb = {
    open() {
      const req = {};
      setTimeout(() => {
        db = req.result = {
          transaction() {
            const t = {};
            return Object.assign(t, { objectStore: () => ({
              put() { setTimeout(() => t.oncomplete?.(), 0); return {}; },
              getAll() { const r = {}; setTimeout(() => r.onerror?.(), 0); return r; }
            }) });
          },
          close() {}
        };
        req.onsuccess();
      }, 0);
      return req;
    }
  };
  const had = globalThis.IDBKeyRange;
  globalThis.IDBKeyRange = { bound: () => ({}) };
  try {
    const store = idbStore('v-lost', idb, null);
    await store.put({ n: 0, fixes: [[0, 36, 0, 0, 0]], entries: [] });
    db.onversionchange();
    await assert.rejects(store.all(), (err) => err.lost === true);
    store.close();
  } finally {
    globalThis.IDBKeyRange = had;
  }
});

test('ports in range as she began: one she only drew away from left astern (departed, if she lay at it); one she drew nearer to passed', async () => {
  const P = plane(36, 0), s = fakeSession(P);
  const at = (e, n) => { const [lat, lon] = P.toLatLon(e * NM, n * NM); return { lat, lon }; };
  const ports = [{ name: 'Northport', ...at(0, 9.5) }, { name: 'Homeport', ...at(0, 0.5) }, { name: 'Eastport', ...at(15, 3) }];
  const log = createVoyageLog({ ship: 'A', voyage: { id: 'x', label: 'X' }, ports });
  for (let k = 0; k <= 160; k++) { s.time = k * 60; s.own.e = 15 * KN * s.time; log.step(s); }
  const texts = (await log.allEntries()).filter((e) => e.kind === 'port').map((e) => e.text);
  assert.deepEqual(texts.sort(), ['Eastport: passed 3.0 NM off.', 'Homeport: departed.', 'Northport: left astern (9.5 NM off as she began).']);
  // Only the one she passed is a port passed (the debrief's "Ports passed").
  assert.deepEqual(log.summary().ports.map((p) => `${p.name}${p.left ? ' (left)' : ''}`).sort(), ['Eastport', 'Homeport (left)', 'Northport (left)']);
});

test('pruneVoyages: by each voyage\'s last chunk written, so one begun long ago and sailing still is kept', async () => {
  const day = 86400e3, now = 100 * day;
  const rows = [
    { voyage: `${now - 30 * day}-1-a`, n: 0 }, { voyage: `${now - 30 * day}-1-a`, n: 1, w: now - 9 * day },
    { voyage: `${now - 20 * day}-2-b`, n: 0, w: now - 20 * day }, { voyage: `${now - 20 * day}-2-b`, n: 1, w: now - 1 * day },
    { voyage: `${now - 1 * day}-3-c`, n: 0, w: now - 1 * day },
    // Begun long ago, nothing written for 9 days, but open in a tab still (its mark of life a day old).
    { voyage: `${now - 30 * day}-4-d`, n: -1, w: now - 1 * day }, { voyage: `${now - 30 * day}-4-d`, n: 0, w: now - 9 * day },
    // Nothing written for 20 days, its tab frozen all that time: its lock held still.
    { voyage: `${now - 30 * day}-5-e`, n: -1, w: now - 20 * day }, { voyage: `${now - 30 * day}-5-e`, n: 0, w: now - 20 * day }
  ];
  const locks = { query: async () => ({ held: [{ name: `bridge3d-voyage:${now - 30 * day}-5-e` }, { name: 'something else' }] }) };
  const idb = {
    open() {
      const req = {};
      setTimeout(() => {
        req.result = {
          transaction() {
            const tx = {};
            const os = {
              openCursor() {
                const r = {}, list = rows.slice();
                let i = 0;
                const step = () => setTimeout(() => {
                  r.result = i < list.length ? { value: list[i++], continue: step } : null;
                  r.onsuccess();
                  if (!r.result) setTimeout(() => tx.oncomplete?.(), 0);
                }, 0);
                step();
                return r;
              },
              delete(range) { for (let k = rows.length - 1; k >= 0; k--) if (rows[k].voyage === range.v) rows.splice(k, 1); }
            };
            tx.objectStore = () => os;
            return tx;
          },
          close() {}
        };
        req.onsuccess();
      }, 0);
      return req;
    }
  };
  const had = globalThis.IDBKeyRange;
  globalThis.IDBKeyRange = { bound: (lo) => ({ v: lo[0] }) };
  try {
    await pruneVoyages(7 * day, idb, now, locks);
  } finally {
    globalThis.IDBKeyRange = had;
  }
  assert.deepEqual([...new Set(rows.map((r) => r.voyage.split('-')[1]))], ['2', '3', '4', '5']);
});

test('a run ended at the passage\'s end by a person lost: her share whole, her entry an incident, not an arrival', async () => {
  const s = fakeSession(plane(36, 0));
  const log = createVoyageLog({ ship: 'A', voyage: { id: 'x', label: 'X' }, progress: () => 1, arrived: () => true });
  log.step(s);
  s.time = 60;
  s.result = { kind: 'mob-lost', text: 'The person was not recovered within 60 minutes.', time: 60 };
  s.record.events.push({ t: 60, kind: 'result', text: s.result.text, level: 'alarm' });
  log.step(s);
  assert.deepEqual((await log.allEntries()).map((e) => e.kind), ['incident']);
  // The run ended by the passage made (js/sim.js): an arrival.
  const s2 = fakeSession(plane(36, 0)), log2 = createVoyageLog({ ship: 'B', voyage: { id: 'x', label: 'X' }, progress: () => 1, arrived: () => true });
  log2.step(s2);
  s2.time = 60;
  s2.result = { kind: 'success', text: 'X: transit complete.', time: 60, passage: true };
  s2.record.events.push({ t: 60, kind: 'result', text: s2.result.text, level: 'info' });
  log2.step(s2);
  assert.deepEqual((await log2.allEntries()).map((e) => e.kind), ['arrival']);
});

test('a store that takes nothing and cannot be read: every chunk held here, the export whole without a read', async () => {
  const store = { put: async () => { throw new DOMException('quota', 'QuotaExceededError'); }, all: async () => { throw new DOMException('gone', 'InvalidStateError'); }, clear: async () => {} };
  const s = fakeSession(plane(36, 0));
  const log = createVoyageLog({ ship: 'A', voyage: { id: 'free', label: 'Free sailing' }, store, guide: { ...VOYAGE_GUIDE, chunkFixes: 2 } });
  const warn = console.warn;
  console.warn = () => {};
  try {
    for (let k = 0; k < 7; k++) { s.time = k * 60; s.own.e = 15 * KN * s.time; log.step(s); }
    assert.deepEqual((await log.track()).map((f) => f[0] / 60), [0, 1, 2, 3, 4, 5, 6]);
    assert.match(await log.logText(), /Voyage log — A/);
  } finally {
    console.warn = warn;
  }
});

test('a database that opens but takes nothing (its transactions throw): the voyage in memory, its exports whole, before and after a chunk', async () => {
  const idb = {
    open() {
      const req = {};
      setTimeout(() => { req.result = { transaction() { throw new DOMException('closing', 'InvalidStateError'); }, close() {} }; req.onsuccess?.(); }, 0);
      return req;
    }
  };
  const s = fakeSession(plane(36, 0));
  const log = createVoyageLog({ ship: 'A', voyage: { id: 'free', label: 'Free sailing' }, store: idbStore('v', idb), guide: { ...VOYAGE_GUIDE, chunkFixes: 3 } });
  const warn = console.warn;
  console.warn = () => {};
  try {
    log.step(s);
    assert.equal((await log.track()).length, 1, 'before the first chunk');
    for (let k = 1; k < 8; k++) { s.time = k * 60; s.own.e = 15 * KN * s.time; log.step(s); }
    assert.equal((await log.track()).length, 8);
    assert.match(await log.gpxText(), /<trkpt /);
  } finally {
    console.warn = warn;
  }
});

test('the text export: the summary and the entries of one moment; a port she is off now in its entries', async () => {
  const P = plane(36, 0), s = fakeSession(P), base = memoryStore();
  let gate = null;
  const store = { ...base, all: async () => { const got = await base.all(); if (gate) await gate; return got; } };
  const [plat, plon] = P.toLatLon(0, 2 * NM);
  const log = createVoyageLog({ ship: 'A', voyage: { id: 'x', label: 'X' }, ports: [{ name: 'Nearport', lat: plat, lon: plon }], store, progress: (x) => Math.min(1, x.time / 600), arrived: (x) => x.time >= 600, guide: { ...VOYAGE_GUIDE, chunkFixes: 2 } });
  for (let k = 0; k < 4; k++) { s.time = k * 60; log.step(s); }
  let open;
  gate = new Promise((r) => { open = r; });
  const text = log.logText();
  // The voyage runs on while the store is read: her passage made after the export was asked for.
  for (let k = 4; k <= 10; k++) { s.time = k * 60; log.step(s); }
  open();
  const body = await text;
  assert.match(body, /Passage made good 30%\./);
  assert.doesNotMatch(body, /complete/i);
  assert.match(body, /\[port\] Nearport: 2\.0 NM off at her closest so far \(she is off it now\)\./);
  assert.doesNotMatch(body, /Nothing logged/);
});

test('IndexedDB that cannot even be asked for (a sandboxed frame): a store in memory; voyage ids of their own', async () => {
  const desc = Object.getOwnPropertyDescriptor(globalThis, 'indexedDB');
  Object.defineProperty(globalThis, 'indexedDB', { configurable: true, get() { throw new DOMException('denied', 'SecurityError'); } });
  try {
    assert.equal(indexedDbOf(), null);
    const st = idbStore('v');
    await st.put({ n: 0, fixes: [[0, 1, 2, 3, 4]], entries: [] });
    assert.equal((await st.all()).length, 1);
  } finally {
    if (desc) Object.defineProperty(globalThis, 'indexedDB', desc);
    else delete globalThis.indexedDB;
  }
  assert.notEqual(voyageId(5, 1000), voyageId(5, 1000));
  assert.match(voyageId(5, 1000), /^1000-5-[a-z0-9]+$/);
});

test('voyage log pieces: UTC across days, ISO times, the distances, what an event is to the log, a store without IndexedDB', async () => {
  assert.deepEqual(utcOf(22 * 3600, 3 * 3600 + 59), { day: 2, text: '0100 UTC' });
  assert.equal(isoOf('2026-03-01', 23 * 3600, 3600.4), '2026-03-02T00:00:00Z');
  assert.ok(Math.abs(gcNm(36, 15, 37, 15) - 60) < 0.1);
  assert.equal(entryKind({ kind: 'note', text: 'VHF: Valencia Traffic, SEA CAT.' }), 'report');
  assert.equal(entryKind({ kind: 'note', text: 'Rudder 10 port.' }), null);
  assert.equal(entryKind({ kind: 'alert', level: 'alarm', text: 'Collision risk' }), 'incident');
  // Her run's end by its kind: an arrival only for a passage made.
  assert.equal(entryKind({ kind: 'result', text: 'Passage complete.' }, { kind: 'success', passage: true }), 'arrival');
  // At the passage's end, a man overboard lost or recovered is not her arrival.
  assert.equal(entryKind({ kind: 'result', text: 'Person recovered.' }, { kind: 'success' }), 'note');
  assert.equal(entryKind({ kind: 'result', text: 'The person was not recovered within 60 minutes.' }, { kind: 'mob-lost', passage: true }), 'incident');
  assert.equal(entryKind({ kind: 'result', text: 'Aground.' }, { kind: 'grounding' }), 'incident');
  assert.equal(entryKind({ kind: 'result', text: 'The person was not recovered within 20 minutes.' }, { kind: 'mob-lost' }), 'incident');
  assert.equal(entryKind({ kind: 'result', text: 'Person recovered.' }, { kind: 'success' }), 'note');
  assert.equal(entryKind({ kind: 'result', text: 'Exercise over.' }, { kind: 'ended' }), 'note');
  assert.equal(entryKind({ kind: 'note', text: 'Visibility clear again.' }), 'weather');
  const st = idbStore('v1', undefined);
  await st.put({ n: 0, fixes: [[0, 1, 2, 3, 4]], entries: [] });
  assert.deepEqual((await st.all()).map((c) => c.fixes.length), [1]);
  // Every port named is in the Mediterranean (or at its gates).
  for (const p of MED_PORTS) assert.ok(p.lat > 30 && p.lat < 46 && p.lon > -6 && p.lon < 36, p.name);
});

/** fetch from the repository, as the page would. */
const root = new URL('../', import.meta.url);
const diskFetch = async (url) => {
  try {
    const b = readFileSync(new URL(url, root));
    return { ok: true, status: 200, json: async () => JSON.parse(b), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.length) };
  } catch { return { ok: false, status: 404 }; }
};

test('a passage sailed on the Mediterranean through many moves of the frame: her log runs on in latitude and longitude, never a jump', async () => {
  const area = await loadMed({ fetchImpl: diskFetch, voyage: 'gibraltar-portsaid' });
  const s = createSession(area, { seed: 5, density: 'light' });
  const route = area.voyage.route;
  const log = createVoyageLog({ ship: 'SEA CAT', voyage: { id: area.voyage.id, label: area.voyage.label }, ports: MED_PORTS, progress: (x) => x.scenario.progress(x.own) });
  s.steering.setMode('auto');
  s.setTelegraph(4);
  let wp = 1, rebases = 0, frame = s.projection;
  const hours = 48;
  log.step(s);
  for (let k = 0; s.time < hours * 3600 && !s.result; k++) {
    // The tiles round her come as she sails (an hour at a time).
    if (k % 14400 === 0) await new Promise((done) => setImmediate(done));
    // Her autopilot on the plan's next waypoint (a minute at a time); the traffic kept out of her way.
    if (k % 240 === 0) {
      for (const t of [...s.traffic.ships]) if (t.alive !== false) s.traffic.remove(t.id);
      const [lat, lon] = s.projection.toLatLon(s.own.e, s.own.n);
      if (wp < route.length - 1 && gcNm(lat, lon, ...route[wp]) < 3) wp++;
      const [la, lo] = route[wp];
      s.steering.setTo((Math.atan2((lo - lon) * Math.cos(lat * Math.PI / 180), la - lat) * 180 / Math.PI + 360) % 360);
    }
    s.step(STEP);
    if (s.projection !== frame) { rebases++; frame = s.projection; }
    log.step(s);
  }
  assert.equal(s.result, null, s.result?.text);
  await log.end();
  const m = log.summary(), track = await log.track();
  assert.ok(rebases >= 4, `${rebases} moves of the frame`);
  assert.equal(m.fixes, hours * 60 + 1);
  // What she ran is what the session ran (its own distance, in the frame of the moment).
  assert.ok(Math.abs(m.distanceNm - s.stats.distance / 1852) < 0.01 * m.distanceNm, `${m.distanceNm} against ${s.stats.distance / 1852}`);
  assert.ok(m.distanceNm > 50, `${m.distanceNm} NM`);
  assert.ok(!log.entries.some((e) => /not sailed/.test(e.text)), 'no position taken');
  for (let i = 1; i < track.length; i++) assert.ok(gcNm(track[i - 1][1], track[i - 1][2], track[i][1], track[i][2]) < 0.4, `fix ${i}`);
  const [lat, lon] = s.projection.toLatLon(s.own.e, s.own.n), last = track.at(-1);
  assert.ok(gcNm(lat, lon, last[1], last[2]) < 0.01);
  assert.ok(m.share > 0.2 && m.share < 0.6, `${m.share} made good`);
  assert.ok(m.ports.length >= 2, 'the ports she passed');
});

test('the host\'s verdict, a collision before her run\'s end, heard after it: the collision logged, her arrival not hers', async () => {
  const P = plane(36, 0), s = fakeSession(P);
  let at = false;
  const log = createVoyageLog({ ship: 'A', voyage: { id: 'x', label: 'X' }, progress: () => 1, arrived: () => at });
  log.step(s);
  at = true; s.time = 120; s.own.e += 900; log.step(s);
  s.result = { kind: 'success', passage: true, text: 'Passage completed.', time: 120 };
  s.record.events.push({ t: 120, kind: 'result', text: 'Passage completed.' });
  s.time = 121; log.step(s);
  assert.equal(log.arrivedAt, 120);
  assert.match(toText(log, await log.allEntries()), /Passage made good 100%, complete at/);
  // Her run graded again on it (js/sim.js strike, late): a new result, its record event.
  s.result = { kind: 'collision', text: 'Collision with FERRY.', time: 121 };
  s.record.events.push({ t: 121, kind: 'result', text: 'Collision with FERRY.' });
  s.time = 122; log.step(s);
  assert.equal(log.arrivedAt, null);
  assert.equal(log.share, 0.999);
  const text = toText(log, await log.allEntries());
  assert.doesNotMatch(text, /complete at/);
  assert.match(text, /Collision with FERRY\./);
  assert.match(text, /reached her after it: the passage not made\./);
  // Once only: the world running on round her is still not hers.
  const n = (await log.allEntries()).length;
  s.time = 200; s.own.e += 900; log.step(s);
  assert.equal((await log.allEntries()).length, n);
});
