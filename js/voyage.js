/**
 * The voyage log: each ship's own record of a passage of days (the Mediterranean's shared sea, or a
 * single ship's): UTC, distance run, her track in latitude and longitude, the ports she passed, her
 * least under-keel clearance, her closest encounters, the weather, the reports and the incidents.
 *
 * Kept in latitude and longitude, so a move of the frame (js/rebase.js) moves nothing in it. The
 * track goes in chunks to a store (IndexedDB in the browser, `idbStore`): a passage of days keeps a
 * bounded memory (the chunk being filled, and an overview of every tenth fix for the debrief), and
 * every fix is there for the export. Exported as GPX (the track) and as text (the log).
 *
 * The exercise's recorder (js/exercise.js) keeps four hours for the replay; this keeps the voyage.
 */

const NM = 1852;
const RAD = Math.PI / 180;

export const VOYAGE_GUIDE = Object.freeze({
  /** A fix of her position every this many simulated seconds. */
  fixS: 60,
  /** Fixes a chunk of track holds (six hours) before it goes to the store. */
  chunkFixes: 360,
  /** The overview the debrief draws keeps every this-many-th fix. */
  overviewEvery: 10,
  /** A port within this (NM) is passed (or left, or reached): its least distance logged. */
  portNm: 20,
  /** A ship nearer than this (NM) is an encounter: the nearest she came logged. */
  encounterNm: 3,
  /** The closest encounters kept. */
  encounters: 10,
  /** Log entries kept in memory (every one goes to the store with the chunks). */
  entries: 400,
  /** A move further than this (NM) between two looks is a position taken, not sailed (a hand-over). */
  jumpNm: 1
});

/** Great-circle distance (NM) between two latitudes and longitudes (degrees). */
export function gcNm(lat1, lon1, lat2, lon2) {
  const p1 = lat1 * RAD, p2 = lat2 * RAD, dp = p2 - p1, dl = (lon2 - lon1) * RAD;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * Math.asin(Math.min(1, Math.sqrt(a))) * 6371008.8 / NM;
}

/** UTC time of day `hh:mm` and the day of the voyage (day 1 from its start) for simulated time `t`. */
export function utcOf(utc0, t) {
  const s = utc0 + t, day = Math.floor(s / 86400) + 1, d = ((s % 86400) + 86400) % 86400;
  const hh = Math.floor(d / 3600), mm = Math.floor((d % 3600) / 60);
  return { day, text: `${String(hh).padStart(2, '0')}${String(mm).padStart(2, '0')} UTC` };
}

/** An ISO 8601 time for simulated time `t` of a voyage that began on `date0` (YYYY-MM-DD) at `utc0` s. */
export function isoOf(date0, utc0, t) {
  return new Date(Date.parse(`${date0}T00:00:00Z`) + Math.round(utc0 + t) * 1000).toISOString().replace('.000Z', 'Z');
}

/** What a record event is to the voyage log: 'incident', 'weather', 'report', 'arrival', or null (not logged). */
export function entryKind(e) {
  if (e.kind === 'result') return /complete|recovered|brought up/i.test(e.text) ? 'arrival' : 'incident';
  if (e.kind === 'warning' || (e.kind === 'alert' && e.level === 'alarm')) return 'incident';
  if (e.kind !== 'note') return null;
  if (/^(Weather changed|Visibility closing)/.test(e.text)) return 'weather';
  if (/^(VTS|VHF|NAVTEX|Inmarsat-C)\b/.test(e.text)) return 'report';
  if (/^(Man overboard|Person recovered)/.test(e.text)) return 'incident';
  return null;
}

/** A voyage's id for its store: when it began (ms), so a page closed on a voyage leaves chunks `pruneVoyages` can find. */
export const voyageId = (seed, nowMs = Date.now()) => `${nowMs}-${seed}`;

/** Chunks of voyages begun more than `maxAgeMs` ago (a page closed on its voyage) deleted from IndexedDB. */
export function pruneVoyages(maxAgeMs = 7 * 86400e3, idb = globalThis.indexedDB, nowMs = Date.now()) {
  if (!idb) return;
  try {
    const req = idb.open('bridge3d-voyage', 1);
    req.onupgradeneeded = () => { req.result.createObjectStore('chunks', { keyPath: ['voyage', 'n'] }); };
    req.onsuccess = () => {
      const db = req.result, tx = db.transaction('chunks', 'readwrite'), cur = tx.objectStore('chunks').openCursor();
      cur.onsuccess = () => {
        const c = cur.result;
        if (!c) return;
        if (nowMs - parseInt(c.value.voyage, 10) > maxAgeMs) c.delete();
        c.continue();
      };
      tx.oncomplete = () => db.close();
    };
  } catch { /* no store: nothing kept to prune */ }
}

/** A store of chunks in memory (the tests', and a browser's without IndexedDB). */
export function memoryStore() {
  const chunks = [];
  return {
    put: async (c) => { chunks.push(structuredClone(c)); },
    all: async () => chunks.map((c) => structuredClone(c)),
    clear: async () => { chunks.length = 0; },
    get size() { return chunks.length; }
  };
}

/**
 * A store of one voyage's chunks in IndexedDB (database `bridge3d-voyage`, one object store; the
 * voyage `id` keys them), so a passage of days is not held in memory. Falls back to memory if the
 * browser has no IndexedDB or refuses it (a private window).
 */
export function idbStore(id, idb = globalThis.indexedDB) {
  if (!idb) return memoryStore();
  let fallback = null;
  const open = new Promise((resolve) => {
    let req;
    try { req = idb.open('bridge3d-voyage', 1); } catch { resolve(null); return; }
    req.onupgradeneeded = () => { req.result.createObjectStore('chunks', { keyPath: ['voyage', 'n'] }); };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => resolve(null);
  });
  const mem = () => (fallback ??= memoryStore());
  const tx = async (mode, fn) => {
    const db = await open;
    if (!db) return null;
    return new Promise((resolve, reject) => {
      const t = db.transaction('chunks', mode), out = fn(t.objectStore('chunks'));
      t.oncomplete = () => resolve(out?.result ?? null);
      t.onerror = () => reject(t.error);
    });
  };
  return {
    async put(c) { if (!(await open)) return mem().put(c); await tx('readwrite', (os) => os.put({ ...c, voyage: id })); },
    async all() {
      if (!(await open)) return mem().all();
      const got = await tx('readonly', (os) => os.getAll(IDBKeyRange.bound([id, 0], [id, Infinity])));
      return (got ?? []).sort((a, b) => a.n - b.n).map(({ voyage, ...c }) => c);
    },
    async clear() {
      if (!(await open)) return mem().clear();
      await tx('readwrite', (os) => os.delete(IDBKeyRange.bound([id, 0], [id, Infinity])));
    }
  };
}

/**
 * The voyage log of one ship. `step(s)` after each advance of her session (any number of steps): it
 * takes a fix every `fixS` of simulated time, and between fixes the distance, the clearance and the
 * ships round her.
 * @param {object} o
 * @param {string} o.ship her name
 * @param {{id:string, label:string}} o.voyage the voyage (a passage or free sailing)
 * @param {number} o.utc0 UTC seconds of the day her run began
 * @param {string} o.date0 the UTC date her voyage began (YYYY-MM-DD), for the export's times
 * @param {{name:string, lat:number, lon:number}[]} [o.ports] the ports she may pass
 * @param {(s:object) => number|null} [o.progress] a passage's share made good (0–1), or null for none
 * @param {object} [o.store] where the chunks of track go (memoryStore, idbStore)
 */
export function createVoyageLog({ ship, voyage, utc0 = 0, date0 = '2026-01-01', ports = [], progress = null, store = memoryStore(), guide = VOYAGE_GUIDE } = {}) {
  let ended = false, next = 0, last = null, prev = null, cursor = 0, chunkN = 0, fixN = 0, saving = Promise.resolve();
  const chunk = { fixes: [], entries: [] };
  const near = new Map(), atPort = new Map();
  const log = {
    ship, voyage, utc0, date0,
    distanceNm: 0, sailedS: 0, startT: null, lastT: 0,
    /** Every `overviewEvery`-th fix, [t, lat, lon]: the debrief's picture of the whole voyage. */
    overview: [],
    /** The latest entries: { t, kind, text, lat, lon }. */
    entries: [],
    ports: [],
    closest: [],
    minUkc: null,
    share: null,
    arrivedAt: null,
    /** How many fixes she has (all chunks). */
    get fixes() { return fixN; },
    step(s) {
      const own = s.own;
      if (!own || !s.projection) return;
      const [lat, lon] = s.projection.toLatLon(own.e, own.n), t = s.time;
      if (log.startT === null) { log.startT = t; next = t; cursor = s.record?.total ?? 0; }
      if (last) {
        const d = gcNm(last.lat, last.lon, lat, lon);
        if (d > guide.jumpNm) { entry(t, 'note', `Position taken over ${d.toFixed(1)} NM from the last fix (not sailed).`, lat, lon); prev = null; }
        else if (t > last.t) { log.distanceNm += d; log.sailedS += t - last.t; }
      }
      last = { t, lat, lon };
      log.lastT = t;
      if (s.ukc && Number.isFinite(s.ukc.ukc) && (!log.minUkc || s.ukc.ukc < log.minUkc.m)) log.minUkc = { m: s.ukc.ukc, t, lat, lon };
      ships(s, t, lat, lon);
      passPorts(t, lat, lon);
      if (s.record) {
        for (const e of s.record.since(cursor)) { const k = entryKind(e); if (k) entry(e.t, k, e.text, lat, lon); }
        cursor = s.record.total;
      }
      if (progress) {
        const p = progress(s);
        if (p !== null && p !== undefined) log.share = p;
      }
      if (s.result?.kind === 'success' && log.arrivedAt === null) log.arrivedAt = t;
      // Her run over: the ports and ships round her logged as they are.
      if (s.result && !ended) { ended = true; log.end(); }
      if (t >= next) {
        next = t + guide.fixS;
        fix(t, lat, lon, own);
      }
    },
    /** Her chunks let go (a new voyage of hers begins): nothing of this one kept in the store. */
    async discard() { await saving; await store.clear(); },
    /** The voyage ends (her run over, or the page left): the ports and ships round her logged, the chunk stored. */
    end() {
      for (const id of [...near.keys()]) leave(id);
      for (const name of [...atPort.keys()]) leavePort(name);
      return flush();
    },
    /** Every fix of the voyage, [t, lat, lon, cog, sog], from the store and the chunk being filled. */
    async track() {
      await saving;
      const kept = await store.all();
      return [...kept.flatMap((c) => c.fixes), ...chunk.fixes];
    },
    /** Every entry of the voyage, from the store and the chunk being filled. */
    async allEntries() {
      await saving;
      const kept = await store.all();
      return [...kept.flatMap((c) => c.entries), ...chunk.entries];
    },
    summary() {
      const t = log.lastT - (log.startT ?? 0);
      return {
        ship, voyage: voyage?.label ?? '', began: utcOf(utc0, log.startT ?? 0).text, duration: t,
        distanceNm: log.distanceNm, avgKn: log.sailedS > 0 ? log.distanceNm / (log.sailedS / 3600) : 0,
        ports: log.ports.slice(), closest: log.closest.slice(), minUkc: log.minUkc, share: log.share,
        arrivedAt: log.arrivedAt, fixes: fixN
      };
    }
  };
  function entry(t, kind, text, lat, lon) {
    const e = { t, kind, text, lat: +lat.toFixed(5), lon: +lon.toFixed(5) };
    log.entries.push(e);
    if (log.entries.length > guide.entries) log.entries.splice(0, log.entries.length - guide.entries);
    chunk.entries.push(e);
  }
  /** A fix: [t, lat, lon, course and speed made good since the last fix (°, kn)]. */
  function fix(t, lat, lon, own) {
    let cog = own.heading ?? 0, sog = (own.speed ?? 0) * 3600 / NM;
    if (prev && t > prev.t) {
      const d = gcNm(prev.lat, prev.lon, lat, lon);
      sog = d / ((t - prev.t) / 3600);
      if (d > 0.001) cog = (Math.atan2((lon - prev.lon) * Math.cos(((lat + prev.lat) / 2) * RAD), lat - prev.lat) / RAD + 360) % 360;
    }
    prev = { t, lat, lon };
    const f = [t, +lat.toFixed(6), +lon.toFixed(6), Math.round(cog) % 360, +sog.toFixed(1)];
    chunk.fixes.push(f);
    if (fixN++ % guide.overviewEvery === 0) log.overview.push([t, f[1], f[2]]);
    if (chunk.fixes.length >= guide.chunkFixes) flush();
  }
  function flush() {
    if (!chunk.fixes.length && !chunk.entries.length) return saving;
    const c = { n: chunkN++, fixes: chunk.fixes.splice(0), entries: chunk.entries.splice(0) };
    saving = saving.then(() => store.put(c));
    return saving;
  }
  /** The ships round her: each one's nearest while she is within `encounterNm`, logged as it opens. */
  function ships(s, t, lat, lon) {
    const own = s.own, seen = new Set(), lim = guide.encounterNm * NM;
    for (const x of s.traffic?.ships ?? []) {
      if (x.alive === false || x === own) continue;
      const d = Math.hypot(x.e - own.e, x.n - own.n);
      const n = near.get(x.id);
      if (d > lim) { if (n) leave(x.id); continue; }
      seen.add(x.id);
      if (!n || d < n.m) near.set(x.id, { m: d, t, lat, lon, name: x.spec?.name ?? x.name ?? `Ship ${x.id}` });
    }
    for (const id of [...near.keys()]) if (!seen.has(id)) leave(id);
  }
  function leave(id) {
    const n = near.get(id);
    near.delete(id);
    if (!n) return;
    const c = { name: n.name, nm: n.m / NM, t: n.t, lat: +n.lat.toFixed(5), lon: +n.lon.toFixed(5) };
    log.closest.push(c);
    log.closest.sort((a, b) => a.nm - b.nm);
    if (log.closest.length > guide.encounters) log.closest.length = guide.encounters;
  }
  function passPorts(t, lat, lon) {
    for (const p of ports) {
      const d = gcNm(lat, lon, p.lat, p.lon), at = atPort.get(p.name);
      if (d > guide.portNm) { if (at) leavePort(p.name); continue; }
      if (!at) atPort.set(p.name, { nm: d, t, first: t });
      else if (d < at.nm) Object.assign(at, { nm: d, t });
    }
  }
  function leavePort(name) {
    const at = atPort.get(name);
    atPort.delete(name);
    if (!at) return;
    const p = ports.find((x) => x.name === name);
    log.ports.push({ name, nm: at.nm, t: at.t });
    entry(at.t, 'port', `${name}: ${at.nm < 1 ? 'reached' : `passed ${at.nm.toFixed(1)} NM off`}.`, p.lat, p.lon);
  }
  return log;
}

const xml = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Her track as GPX 1.1: one track, a point a fix, the times in UTC. */
export function toGpx(log, fixes) {
  const pts = fixes.map(([t, lat, lon, , sog]) => `      <trkpt lat="${lat}" lon="${lon}"><time>${isoOf(log.date0, log.utc0, t)}</time><extensions><sog>${sog}</sog></extensions></trkpt>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="bridge3d" xmlns="http://www.topografix.com/GPX/1/1">
  <metadata><name>${xml(`${log.ship}: ${log.voyage?.label ?? 'voyage'}`)}</name><desc>Exercise track, simulated. Not for navigation.</desc></metadata>
  <trk>
    <name>${xml(log.ship)}</name>
    <trkseg>
${pts.join('\n')}
    </trkseg>
  </trk>
</gpx>
`;
}

const hms = (s) => `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')} min`;
const pos = (lat, lon) => `${Math.abs(lat).toFixed(3)}°${lat < 0 ? 'S' : 'N'} ${Math.abs(lon).toFixed(3)}°${lon < 0 ? 'W' : 'E'}`;

/** The log as text: its summary, then every entry in time order (UTC, the day, where she was). */
export function toText(log, entries) {
  const m = log.summary(), at = (t) => { const u = utcOf(log.utc0, t); return `Day ${u.day} ${u.text}`; };
  const lines = [
    `Voyage log — ${log.ship}`,
    m.voyage,
    `Began ${at(log.startT ?? 0)}; ${hms(m.duration)} on passage.`,
    `Distance run ${m.distanceNm.toFixed(1)} NM, average ${m.avgKn.toFixed(1)} kn.`,
    m.share !== null ? `Passage made good ${Math.round(m.share * 100)}%${m.arrivedAt !== null ? `, complete at ${at(m.arrivedAt)}` : ''}.` : 'Free sailing: no passage to complete.',
    m.minUkc ? `Least UKC ${m.minUkc.m.toFixed(1)} m at ${at(m.minUkc.t)}, ${pos(m.minUkc.lat, m.minUkc.lon)}.` : 'Least UKC: not known (off the chart).',
    '',
    'Closest encounters',
    ...(m.closest.length ? m.closest.map((c) => `  ${c.name}: ${c.nm.toFixed(2)} NM at ${at(c.t)}, ${pos(c.lat, c.lon)}`) : ['  None within 3 NM.']),
    '',
    'Log',
    ...(entries.length ? entries.slice().sort((a, b) => a.t - b.t).map((e) => `  ${at(e.t)}  ${pos(e.lat, e.lon)}  [${e.kind}] ${e.text}`) : ['  Nothing logged.']),
    '',
    'Exercise log, simulated. Not for navigation.'
  ];
  return lines.join('\n') + '\n';
}
