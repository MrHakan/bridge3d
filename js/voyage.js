/**
 * The voyage log: each ship's own record of a passage of days (the Mediterranean's shared sea, or a
 * single ship's): UTC, distance run, her track in latitude and longitude, the ports she passed, her
 * least under-keel clearance, her closest encounters, the weather, the reports and the incidents.
 *
 * Kept in latitude and longitude, so a move of the frame (js/rebase.js) moves nothing in it. The
 * track goes in chunks to a store (IndexedDB in the browser, `idbStore`): a passage of days keeps a
 * bounded memory (the chunk being filled), and every fix is there for the export. Exported as GPX (the track) and as text (the log).
 *
 * The exercise's recorder (js/exercise.js) keeps four hours for the replay; this keeps the voyage.
 */

const NM = 1852;
const RAD = Math.PI / 180;
/** How often a voyage open in a tab writes its mark of life (pruneVoyages keeps one marked within its age). */
const LIFE_MS = 86400e3;
/**
 * The Web Lock a voyage open in a tab holds for as long as it is open (a tab paused, asleep or frozen holds
 * it still): pruneVoyages leaves a voyage whose lock is held, however old its last write.
 */
export const VOYAGE_LOCK = 'bridge3d-voyage:';

export const VOYAGE_GUIDE = Object.freeze({
  /** A fix of her position every this many simulated seconds. */
  fixS: 60,
  /** Fixes a chunk of track holds (six hours) before it goes to the store. */
  chunkFixes: 360,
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

/**
 * What a record event is to the voyage log: 'incident', 'weather', 'report', 'arrival', 'note', or null
 * (not logged). Her run's end by its kind (`result`, the session's): an arrival only for the run ended by
 * the passage made (js/sim.js: `result.passage`); a person recovered, an anchor brought up or the
 * exercise ended a note; the rest incidents, wherever she is when it comes.
 */
export function entryKind(e, result = null) {
  if (e.kind === 'result') {
    if (result?.kind === 'success' && result.passage === true) return 'arrival';
    return result?.kind === 'success' || result?.kind === 'ended' ? 'note' : 'incident';
  }
  if (e.kind === 'warning' || (e.kind === 'alert' && e.level === 'alarm')) return 'incident';
  if (e.kind !== 'note') return null;
  if (/^(Weather changed|Visibility closing|Visibility clear)/.test(e.text)) return 'weather';
  if (/^(VTS|VHF|NAVTEX|Inmarsat-C)\b/.test(e.text)) return 'report';
  if (/^(Man overboard|Person recovered)/.test(e.text)) return 'incident';
  return null;
}

/**
 * A voyage's id for its store: when it began (ms), so a page closed on a voyage leaves chunks
 * `pruneVoyages` can find, then its seed and a word of its own (two tabs beginning the same voyage at once).
 */
export const voyageId = (seed, nowMs = Date.now()) => `${nowMs}-${seed}-${Math.random().toString(36).slice(2, 8)}`;

/** The browser's IndexedDB, or null: none, or refused (asking for it can itself throw, as in a sandboxed frame). */
export function indexedDbOf() {
  try {
    return globalThis.indexedDB ?? null;
  } catch {
    return null;
  }
}

/**
 * Voyages not written to for more than `maxAgeMs` (a page closed on its voyage) deleted from IndexedDB:
 * by each voyage's last chunk or mark of life written (`w`; idbStore marks a voyage open in a tab each
 * day), so one still open in another tab is kept however long ago it began or lay paused; and never one
 * whose Web Lock (`VOYAGE_LOCK`) a tab holds, however long that tab has been frozen. Resolves when done
 * (or when there is nothing to do).
 */
export async function pruneVoyages(maxAgeMs = 7 * 86400e3, idb = indexedDbOf(), nowMs = Date.now(), locks = globalThis.navigator?.locks) {
  let held = new Set();
  try { held = new Set(((await locks?.query?.())?.held ?? []).map((l) => l.name)); } catch { /* no locks: by age alone */ }
  return new Promise((resolve) => {
    if (!idb) { resolve(); return; }
    try {
      const req = idb.open('bridge3d-voyage', 1);
      req.onupgradeneeded = () => { req.result.createObjectStore('chunks', { keyPath: ['voyage', 'n'] }); };
      req.onerror = () => resolve();
      req.onsuccess = () => {
        const db = req.result, done = () => { db.close(); resolve(); };
        try {
          const tx = db.transaction('chunks', 'readwrite'), os = tx.objectStore('chunks'), cur = os.openCursor(), last = new Map();
          cur.onsuccess = () => {
            const c = cur.result;
            if (c) {
              const v = c.value.voyage, w = Number.isFinite(c.value.w) ? c.value.w : parseInt(v, 10);
              last.set(v, Math.max(last.get(v) ?? -Infinity, w));
              c.continue();
              return;
            }
            for (const [v, w] of last) if (!(nowMs - w <= maxAgeMs) && !held.has(VOYAGE_LOCK + v)) os.delete(IDBKeyRange.bound([v, -1], [v, Infinity]));
          };
          tx.oncomplete = tx.onabort = tx.onerror = done;
        } catch {
          done();
        }
      };
    } catch { resolve(); /* no store: nothing kept to prune */ }
  });
}

/** A store of chunks in memory (the tests', and a browser's without IndexedDB). */
export function memoryStore() {
  const chunks = [];
  return {
    put: async (c) => { chunks.push(structuredClone(c)); },
    all: async () => chunks.map((c) => structuredClone(c)),
    clear: async () => { chunks.length = 0; },
    close() {},
    get size() { return chunks.length; }
  };
}

/**
 * A store of one voyage's chunks in IndexedDB (database `bridge3d-voyage`, one object store; the
 * voyage `id` keys them), so a passage of days is not held in memory. Falls back to memory if the
 * browser has no IndexedDB or refuses it (a private window); a chunk the database will not take (its
 * quota full, a write aborted) is kept in memory too, still in the voyage, and the next one tried again.
 */
export function idbStore(id, idb = indexedDbOf(), locks = globalThis.navigator?.locks) {
  if (!idb) return memoryStore();
  const mem = memoryStore();
  // How many chunks the database has taken: none, and there is nothing in it to read back. `gone`: the
  // database given up to a newer page's version, the voyage's chunks read into memory first.
  // (`moving`: the chunks being read into memory; a read of the voyage waits for it. `life`: its mark's timer.)
  // (`lost`: chunks the database had that could not be read into memory as it was given up.)
  // (`unlock`: lets its Web Lock go.)
  let db = null, closed = false, taken = 0, gone = false, moving = null, life = null, lost = false, unlock = null;
  const touch = () => { if (!closed && !gone) tx('readwrite', (os) => os.put({ voyage: id, n: -1, w: Date.now() })).catch(() => {}); };
  const open = new Promise((resolve) => {
    let req;
    try { req = idb.open('bridge3d-voyage', 1); } catch { resolve(null); return; }
    req.onupgradeneeded = () => { req.result.createObjectStore('chunks', { keyPath: ['voyage', 'n'] }); };
    req.onsuccess = () => {
      db = req.result;
      // A newer page's database (a version to come) is not held up by this one: the voyage's chunks
      // read into memory, then the connection let go; the voyage goes on in memory.
      db.onversionchange = () => {
        // Every write from now on to memory: none can come after the read.
        gone = true;
        clearInterval(life);
        moving = new Promise((res) => {
          const done = () => { db.close(); res(); };
          try {
            const req = db.transaction('chunks', 'readonly').objectStore('chunks').getAll(range());
            req.onsuccess = () => { for (const { voyage, w, ...c } of req.result ?? []) mem.put(c); done(); };
            req.onerror = () => { lost = taken > 0; done(); };
          } catch {
            lost = taken > 0;
            done();
          }
        });
      };
      if (closed) { db.close(); resolve(null); return; }
      resolve(db);
      // Its lock, held while it is open (let go as it closes, or with the page).
      try {
        locks?.request?.(VOYAGE_LOCK + id, () => (closed ? null : new Promise((r) => { unlock = r; })))?.catch?.(() => {});
      } catch { /* no locks: its marks of life alone */ }
      // Her voyage's mark of life (`n` -1, outside its chunks): written as it opens and each day it is open,
      // so pruneVoyages in another tab leaves it however long it lies paused here.
      touch();
      life = setInterval(touch, LIFE_MS);
      life.unref?.();
    };
    req.onerror = () => resolve(null);
  });
  const tx = async (mode, fn) => {
    const d = await open;
    if (!d || closed || gone) throw new Error('the voyage store is closed');
    return new Promise((resolve, reject) => {
      let t, req;
      try {
        t = d.transaction('chunks', mode);
        req = fn(t.objectStore('chunks'));
      } catch (err) {
        reject(err);
        return;
      }
      t.oncomplete = () => resolve(req?.result ?? null);
      t.onerror = () => reject(t.error ?? new Error('a voyage store request failed'));
      t.onabort = () => reject(t.error ?? new Error('a voyage store transaction was aborted'));
    });
  };
  const range = () => IDBKeyRange.bound([id, 0], [id, Infinity]);
  return {
    async put(c) {
      if (!(await open) || gone) return mem.put(c);
      try {
        // (`w`: when it was written; a voyage's last chunk keeps it from pruneVoyages.)
        await tx('readwrite', (os) => os.put({ ...c, voyage: id, w: Date.now() }));
        taken++;
      } catch (err) {
        console.warn('[voyage] a chunk of the track kept in memory:', err?.message ?? err);
        await mem.put(c);
      }
    },
    /** Every chunk of the voyage; a read that fails rejects (an export of part of it is not given as the whole). */
    async all() {
      if (moving) await moving;
      if (lost) throw Object.assign(new Error('part of the voyage was lost from the browser\'s storage'), { lost: true });
      const got = (await open) && taken && !gone ? ((await tx('readonly', (os) => os.getAll(range()))) ?? []) : [];
      return [...got.map(({ voyage, w, ...c }) => c), ...(await mem.all())].sort((a, b) => a.n - b.n);
    },
    async clear() {
      await mem.clear();
      if (!(await open) || gone) return;
      try { await tx('readwrite', (os) => os.delete(IDBKeyRange.bound([id, -1], [id, Infinity]))); } catch { /* left for pruneVoyages */ }
    },
    /** Its connection to the database let go (the voyage discarded). */
    close() {
      closed = true;
      clearInterval(life);
      unlock?.();
      db?.close();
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
 * @param {(s:object) => boolean} [o.arrived] whether she has made the passage (at its end), for a passage
 * @param {(s:object) => boolean} [o.closed] whether her record is closed once her run is over (js/main.js:
 *   the result's own frame's alerts noted); till then the log reads the record on and nothing else
 * @param {object} [o.store] where the chunks of track go (memoryStore, idbStore)
 */
export function createVoyageLog({ ship, voyage, utc0 = 0, date0 = '2026-01-01', ports = [], progress = null, arrived = null, closed = () => true, store = memoryStore(), guide = VOYAGE_GUIDE } = {}) {
  // (`wxRev`: the weather's revision last seen; `wxTold`: her record told its change.)
  let wxRev = null, wxTold = false;
  let ended = false, over = false, endResult = null, next = 0, last = null, prev = null, cursor = 0, adopted = 0, chunkN = 0, fixN = 0, saving = Promise.resolve(), taken = false;
  const chunk = { fixes: [], entries: [] };
  // Chunks a store would not take: still the voyage's.
  const held = [];
  const near = new Map(), atPort = new Map(), offAtEnd = [];
  const log = {
    ship, voyage, utc0, date0,
    distanceNm: 0, sailedS: 0, startT: null, lastT: 0,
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
      // The host's verdict, a collision before her run's end, that reached her after it (js/net/session.js
      // `verdict`): her run's end the collision, the passage not made.
      if (over && s.result && s.result !== endResult && s.result.kind === 'collision' && endResult?.kind !== 'collision') {
        struckLate(s);
        return;
      }
      // Her run over, her log is: the world running on round her is not her voyage.
      if (ended || !own || !s.projection) return;
      // Over at an earlier step: the record's last (the alerts of the result's frame), then closed.
      if (over) {
        readRecord(s, last.t, last.lat, last.lon);
        if (closed(s)) log.end();
        return;
      }
      const [lat, lon] = s.projection.toLatLon(own.e, own.n), t = s.time;
      // (Her record read from its start: what came before her first frame, an instructor's call, is hers.)
      if (log.startT === null) { log.startT = t; next = t; adopted = s.adopted ?? 0; }
      // Taken back from the host (js/sim.js `adopt`), however short the jump, or a jump too long to have
      // been sailed between two frames: her track takes it as a new segment, nothing drawn or measured across it.
      const handed = (s.adopted ?? 0) !== adopted;
      adopted = s.adopted ?? 0;
      if (last) {
        const d = gcNm(last.lat, last.lon, lat, lon);
        if (handed || d > guide.jumpNm) { entry(t, 'note', `Position taken over ${d.toFixed(1)} NM from where she was last (not sailed).`, lat, lon); prev = null; taken = true; }
        else if (t > last.t) { log.distanceNm += d; log.sailedS += t - last.t; }
      }
      last = { t, lat, lon };
      log.lastT = t;
      // The least clearance: her session's, kept every step of the simulation (a frame's look misses
      // the least between two at a time warp), where she is when it is found.
      const ukc = Math.min(s.ukc && Number.isFinite(s.ukc.ukc) ? s.ukc.ukc : Infinity, s.stats?.minUkc ?? Infinity);
      if (Number.isFinite(ukc) && (!log.minUkc || ukc < log.minUkc.m)) log.minUkc = { m: ukc, t, lat, lon };
      ships(s, t, lat, lon);
      passPorts(t, lat, lon);
      // The passage made: at its end (not a projection on the route near it, nor another run's success).
      if (log.arrivedAt === null && arrived?.(s)) log.arrivedAt = t;
      readRecord(s, t, lat, lon);
      weatherSeen(s, t, lat, lon);
      if (progress) {
        const p = progress(s);
        if (p !== null && p !== undefined) log.share = log.arrivedAt !== null ? 1 : Math.min(p, 0.999);
      }
      if (t >= next) {
        fix(t, lat, lon, own);
        // On the fix's schedule (every `fixS` from her start), whatever the frames' steps: none lost to drift.
        next += guide.fixS * Math.max(1, Math.floor((t - next) / guide.fixS) + 1);
      }
      // Her run over: the ports and ships round her logged as they are, and her log closed once her
      // record is (the result's own frame's alerts in).
      if (s.result) {
        over = true;
        endResult = s.result;
        if (closed(s)) log.end();
      }
    },
    /** Her chunks let go (a new voyage of hers begins): nothing of this one kept in the store. */
    async discard() {
      await saving;
      held.length = 0;
      try { await store.clear(); } catch { /* left for pruneVoyages */ }
      store.close?.();
    },
    /** The voyage ends (her run over, or the page left): the ports and ships round her logged, the chunk stored. */
    end() {
      ended = true;
      for (const id of [...near.keys()]) leave(id);
      // The ports she is off as it ends: off them still, not passed.
      for (const [name, at] of atPort) {
        offAtEnd.push({ name, nm: at.nm, t: at.t });
        const e = portEntry(name, at, 'end');
        entry(e.t, e.kind, e.text, at.lat, at.lon);
      }
      atPort.clear();
      return flush();
    },
    /**
     * Every fix of the voyage, [t, lat, lon, cog, sog, (1: a segment begins, after a position taken)], from
     * the store and the chunk being filled. Rejects if the store cannot give back every chunk.
     */
    async track() {
      return (await whole()).flatMap((c) => c.fixes);
    },
    /** Every entry of the voyage, from the store and the chunk being filled. Rejects as `track` does. */
    async allEntries() {
      return (await whole()).flatMap((c) => c.entries);
    },
    /** Her track as GPX, the voyage as it is now (rejects as `track` does). */
    async gpxText() {
      return toGpx(log, await log.track());
    },
    /** Her log as text: her summary and her entries of one moment (rejects as `track` does). */
    async logText() {
      const m = log.summary(), parts = whole();
      return toText(log, (await parts).flatMap((c) => c.entries), m);
    },
    /** The ports she is off now (within `portNm`, not yet passed). */
    get portsOff() {
      return [...offAtEnd, ...[...atPort].map(([name, at]) => ({ name, nm: at.nm, t: at.t }))].sort((a, b) => a.t - b.t);
    },
    /** The closest encounters so far, the ships near her now with them. */
    get closestNow() {
      return [...log.closest, ...[...near.values()].map(encounter)].sort((a, b) => a.nm - b.nm).slice(0, guide.encounters);
    },
    summary() {
      const t = log.lastT - (log.startT ?? 0);
      return {
        ship, voyage: voyage?.label ?? '', began: utcOf(utc0, log.startT ?? 0).text, duration: t,
        distanceNm: log.distanceNm, avgKn: log.sailedS > 0 ? log.distanceNm / (log.sailedS / 3600) : 0,
        ports: log.ports.slice(), off: log.portsOff, closest: log.closestNow, minUkc: log.minUkc, share: log.share,
        arrivedAt: log.arrivedAt, fixes: fixN
      };
    }
  };
  /**
   * The voyage as it is now, every chunk in order and the one being filled last: taken at once (a chunk
   * stored while the store is read is in it once, from the chunk being filled), the store read again
   * once if a read fails, and a rejection if it still cannot give every chunk back.
   */
  async function whole() {
    // (The ports she is off now with the chunk being filled: logged as they stand.)
    const upto = chunkN, cur = { n: upto, fixes: chunk.fixes.slice(), entries: [...chunk.entries, ...[...atPort].map(([name, at]) => portEntry(name, at, 'now'))] }, saved = saving;
    await saved;
    let got = [];
    // Every chunk held here (none the store took): nothing to read back from it.
    if (held.filter((c) => c.n < upto).length < upto) {
      try {
        got = await store.all();
      } catch {
        await new Promise((r) => setTimeout(r, 100));
        got = await store.all();
      }
    }
    const byN = new Map();
    for (const c of [...got, ...held]) if (c.n < upto) byN.set(c.n, c);
    if (byN.size !== upto) throw new Error(`the voyage log could not be read whole (${byN.size} of ${upto} parts)`);
    return [...[...byN.values()].sort((a, b) => a.n - b.n), cur];
  }
  /** The record's events since the last look, those of the voyage logged. */
  /** Her run's end taken back by the host's late verdict: the collision logged, her arrival not hers. */
  function struckLate(s) {
    endResult = s.result;
    const arrived = log.arrivedAt !== null;
    log.arrivedAt = null;
    if (log.share !== null) log.share = Math.min(log.share, 0.999);
    if (!last) return;
    readRecord(s, last.t, last.lat, last.lon);
    entry(last.t, 'note', `The host's verdict, a collision, came before her run's end and reached her after it${arrived ? ': the passage not made' : ''}.`, last.lat, last.lon);
    if (ended) flush();
  }
  function readRecord(s, t, lat, lon) {
    if (!s.record) return;
    for (const e of s.record.since(cursor)) {
      const k = entryKind(e, s.result);
      if (k) entry(e.t, k, e.text, lat, lon);
      if (k === 'weather' && /^Weather changed/.test(e.text)) wxTold = true;
    }
    cursor = s.record.total;
  }
  function entry(t, kind, text, lat, lon) {
    const e = { t, kind, text, lat: +lat.toFixed(5), lon: +lon.toFixed(5) };
    log.entries.push(e);
    if (log.entries.length > guide.entries) log.entries.splice(0, log.entries.length - guide.entries);
    chunk.entries.push(e);
  }
  /** A fix: [t, lat, lon, course and speed made good since the last fix (°, kn)]. */
  function fix(t, lat, lon, own) {
    // No fix before (her first, or the first after a position taken): her course and speed over the
    // ground as her bridge has them (way through the water, astern too, and the drift).
    const h = (own.heading ?? 0) * RAD, ve = Math.sin(h) * (own.speed ?? 0) + (own.drift?.[0] ?? 0), vn = Math.cos(h) * (own.speed ?? 0) + (own.drift?.[1] ?? 0);
    let cog = ((Math.atan2(ve, vn) / RAD) + 360) % 360, sog = Math.hypot(ve, vn) * 3600 / NM;
    if (prev && t > prev.t) {
      const d = gcNm(prev.lat, prev.lon, lat, lon);
      sog = d / ((t - prev.t) / 3600);
      if (d > 0.001) cog = (Math.atan2((lon - prev.lon) * Math.cos(((lat + prev.lat) / 2) * RAD), lat - prev.lat) / RAD + 360) % 360;
    }
    prev = { t, lat, lon };
    const f = [t, +lat.toFixed(6), +lon.toFixed(6), Math.round(cog) % 360, +sog.toFixed(1)];
    if (taken && fixN > 0) f.push(1);
    taken = false;
    chunk.fixes.push(f);
    fixN++;
    if (chunk.fixes.length >= guide.chunkFixes) flush();
  }
  function flush() {
    if (!chunk.fixes.length && !chunk.entries.length) return saving;
    const c = { n: chunkN++, fixes: chunk.fixes.splice(0), entries: chunk.entries.splice(0) };
    // A store that will not take it (its quota full): kept here, and the next chunk tried again.
    saving = saving.then(() => store.put(c)).catch((err) => {
      console.warn('[voyage] a chunk of the track kept in memory:', err?.message ?? err);
      held.push(c);
    });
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
  function encounter(n) {
    return { name: n.name, nm: n.m / NM, t: n.t, lat: +n.lat.toFixed(5), lon: +n.lon.toFixed(5) };
  }
  function leave(id) {
    const n = near.get(id);
    near.delete(id);
    if (!n) return;
    log.closest.push(encounter(n));
    log.closest.sort((a, b) => a.nm - b.nm);
    if (log.closest.length > guide.encounters) log.closest.length = guide.encounters;
  }
  function passPorts(t, lat, lon) {
    for (const p of ports) {
      const d = gcNm(lat, lon, p.lat, p.lon), at = atPort.get(p.name);
      if (d > guide.portNm) { if (at) leavePort(p.name); continue; }
      if (!at) atPort.set(p.name, { nm: d, t, lat, lon });
      else if (d < at.nm) Object.assign(at, { nm: d, t, lat, lon });
    }
  }
  function leavePort(name) {
    const at = atPort.get(name);
    atPort.delete(name);
    if (!at) return;
    // (`left`: she began off it and only drew away: not a port passed.)
    log.ports.push({ name, nm: at.nm, t: at.t, ...(at.t === log.startT ? { left: true } : {}) });
    const e = portEntry(name, at, 'passed');
    entry(e.t, e.kind, e.text, at.lat, at.lon);
  }
  /**
   * Her weather as she began, and each change of it her record does not tell (a station's weather as her
   * run began comes after her first frame, not in her record: js/net/session.js, js/sim.js `quiet`).
   */
  function weatherSeen(s, t, lat, lon) {
    const w = s.weather;
    if (!w || !s.vis?.label || !s.sea?.label || w.rev === wxRev) return;
    const first = wxRev === null, told = wxTold;
    wxRev = w.rev;
    wxTold = false;
    if (told && !first) return;
    entry(t, 'weather', `${first ? 'Weather as she began' : 'Weather'}: ${s.vis.label}; sea ${s.sea.label.toLowerCase()}; ${w.rain > 0 ? String(w.label).toLowerCase() : 'no rain'}.`, lat, lon);
  }
  /** A port's entry, where she was at her closest: 'passed', or she is off it 'now', or was as the voyage ended ('end'). */
  function portEntry(name, at, state) {
    // A port she began off and only drew away from (her closest where she began): left, not passed.
    const left = at.t === log.startT;
    const text = state === 'passed' && left
      ? `${name}: ${at.nm < 1 ? 'departed' : `left astern (${at.nm.toFixed(1)} NM off as she began)`}.`
      : state === 'passed'
      ? `${name}: ${at.nm < 1 ? 'reached' : `passed ${at.nm.toFixed(1)} NM off`}.`
      : `${name}: ${at.nm < 1 ? 'reached' : `${at.nm.toFixed(1)} NM off at her closest`}${state === 'now' ? ' so far (she is off it now)' : ' (she was off it as the voyage ended)'}.`;
    return { t: at.t, kind: 'port', text, lat: +at.lat.toFixed(5), lon: +at.lon.toFixed(5) };
  }
  return log;
}

const xml = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The namespace of the GPX's extensions (GPX 1.1 takes them only in another namespace than its own). */
export const GPX_EXT_NS = 'https://mrhakan.github.io/bridge3d/gpx/1';

/** Her track as GPX 1.1: one track, a point a fix, the times in UTC; a new segment after a position taken. */
export function toGpx(log, fixes) {
  const segs = [[]];
  for (const f of fixes) {
    if (f[5] && segs.at(-1).length) segs.push([]);
    segs.at(-1).push(`      <trkpt lat="${f[1]}" lon="${f[2]}"><time>${isoOf(log.date0, log.utc0, f[0])}</time><extensions><b3d:sog>${f[4]}</b3d:sog></extensions></trkpt>`);
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="bridge3d" xmlns="http://www.topografix.com/GPX/1/1" xmlns:b3d="${GPX_EXT_NS}">
  <metadata><name>${xml(`${log.ship}: ${log.voyage?.label ?? 'voyage'}`)}</name><desc>Exercise track, simulated. Not for navigation.</desc></metadata>
  <trk>
    <name>${xml(log.ship)}</name>
${segs.map((pts) => `    <trkseg>\n${pts.length ? `${pts.join('\n')}\n` : ''}    </trkseg>`).join('\n')}
  </trk>
</gpx>
`;
}

const hms = (s) => `${Math.floor(s / 3600)} h ${String(Math.floor((s % 3600) / 60)).padStart(2, '0')} min`;
const pos = (lat, lon) => `${Math.abs(lat).toFixed(3)}°${lat < 0 ? 'S' : 'N'} ${Math.abs(lon).toFixed(3)}°${lon < 0 ? 'W' : 'E'}`;

/** The log as text: its summary, then every entry in time order (UTC, the day, where she was). */
/** Her log as text; `m`, her summary taken with the entries (an export of the voyage at one moment). */
export function toText(log, entries, m = log.summary()) {
  const at = (t) => { const u = utcOf(log.utc0, t); return `Day ${u.day} ${u.text}`; };
  const lines = [
    `Voyage log — ${log.ship}`,
    m.voyage,
    `Began ${at(log.startT ?? 0)}; ${hms(m.duration)} on passage.`,
    `Distance run ${m.distanceNm.toFixed(1)} NM, average ${m.avgKn.toFixed(1)} kn.`,
    m.share !== null ? `Passage made good ${Math.floor(m.share * 100)}%${m.arrivedAt !== null ? `, complete at ${at(m.arrivedAt)}` : ''}.` : 'Free sailing: no passage to complete.',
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
