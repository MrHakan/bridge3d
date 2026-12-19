/* ==========================================================================
   Drifting objects the instructor puts in the sea (the admin panel's spawn
   list, #131): a floating container awash, a life raft, drifting wreckage.
   The host's world drifts them with the current and, by how much of each
   stands out of the water, the wind (leeway); every station has them with
   the snapshots. On each station: a weak, low echo on the radar, the object
   in the 3D window, and a strike on her own hull in the record and the
   debrief. Not on the chart, and no AIS but an AIS-SART's. DOM-free.

   · FLOTSAM_KINDS / FLOTSAM_GUIDE
   · createFlotsam()      – the host's list: add, remove, step
   · flotsamEchoes()      – radar point targets
   · createAisSarts()     – the AIS-SARTs among them as transmitters for js/ais.js
   · createFlotsamWatch() – a station's strikes on her own hull
   · flotsamRows()        – the debrief row
   ========================================================================== */

import { isRaft } from './sar-pyro.js';

const RAD = Math.PI / 180;

/**
 * The kinds, by wire code (append only). `L`×`B` the footprint (m), `height` out of the water (m),
 * `rcs` the radar's relative echo (a buoy is 0.45), `leeway` the share of the wind speed it drifts
 * downwind at (IAMSAR Vol II: a 4–6 person life raft with drogue about 3–4 %, a swamped container ~1 %).
 */
export const FLOTSAM_KINDS = Object.freeze({
  container: { code: 0, label: 'Floating container', L: 12.2, B: 2.4, height: 0.5, rcs: 0.18, leeway: 0.012, struck: 'a drifting container' },
  raft: { code: 1, label: 'Life raft', L: 2.8, B: 2.8, height: 1.4, rcs: 0.3, leeway: 0.035, struck: 'a life raft' },
  wreckage: { code: 2, label: 'Drifting wreckage', L: 9, B: 4, height: 0.4, rcs: 0.1, leeway: 0.02, struck: 'drifting wreckage' },
  // A life raft with its radar SART switched on: twelve dots on every X-band radar in reach (js/radar.js).
  sart: { code: 3, label: 'Life raft with a SART', L: 2.8, B: 2.8, height: 1.4, rcs: 0.3, leeway: 0.035, struck: 'a life raft', sart: true },
  // A new wreck on the bottom (`overM` of water over it): no echo, nothing above the water; a ship
  // drawing more than that strikes it. Fixed where it sank.
  wreck: { code: 4, label: 'Wreck (new danger, 6 m over it)', L: 60, B: 12, height: 0, rcs: 0, leeway: 0, fixed: true, overM: 6, struck: 'a wreck' },
  // An emergency wreck marking buoy (IALA): a pillar in blue and yellow vertical stripes (4 to 8), a
  // yellow upright cross on top, a light alternating blue and yellow (Al.Bu.Y: 1 s blue, 0.5 s dark,
  // 1 s yellow, 0.5 s dark). Moored: it stays.
  ewmb: { code: 5, label: 'Emergency wreck marking buoy', L: 2.4, B: 2.4, height: 4, rcs: 0.45, leeway: 0, fixed: true, struck: 'a buoy' },
  // An oil slick, long downwind: it drifts with the current and 3 % of the wind (ITOPF), has no echo of
  // its own, and a ship that goes through it has that in her record.
  oil: { code: 6, label: 'Oil slick', L: 360, B: 140, height: 0, rcs: 0, leeway: 0.03, struck: 'an oil slick', hit: 'Went through an oil slick' },
  // Weather cells, long along the form's course: a ship inside has their weather (js/sim.js), and they
  // move with the wind alone (`air`: no current). A fog bank: fog, about 0.3 nm. A squall: heavy rain
  // (0.8 nm, rain clutter all through it on the radar) and gusts of `gustKn` more wind.
  fogbank: { code: 7, label: 'Fog bank (2 nm by 1.5 nm)', L: 3704, B: 2778, height: 0, rcs: 0, leeway: 0.6, air: true, cell: { visibility: 'fog', name: 'a fog bank' } },
  squall: { code: 8, label: 'Squall (1.5 nm across)', L: 2778, B: 2400, height: 0, rcs: 0, leeway: 0.8, air: true, cell: { precip: 'heavy', gustKn: 20, name: 'a squall' } },
  // A life raft with an AIS-SART switched on: position reports with the status "AIS-SART active" and the
  // text SART ACTIVE once a minute (IEC 61097-14), its own symbol on every AIS display in reach. No reply
  // to the radar: the 12 dots are a radar SART's.
  aissart: { code: 9, label: 'Life raft with an AIS-SART', L: 2.8, B: 2.8, height: 1.4, rcs: 0.3, leeway: 0.035, struck: 'a life raft', aisSart: true },
  // A person in the water in a lifejacket: no echo to speak of, a head and a collar above the sea; by night
  // its light (js/sar-drill.js). Leeway: IAMSAR's for a person in the water, upright.
  piw: { code: 10, label: 'Person in the water', L: 0.6, B: 0.6, height: 0.3, rcs: 0, leeway: 0.005, struck: 'a person in the water' },
  // A disabled motor cruiser, 9 m, drifting: a small echo; leeway IAMSAR's for a cabin cruiser.
  boat: { code: 11, label: 'Disabled boat (9 m cruiser)', L: 9, B: 3, height: 2.2, rcs: 1, leeway: 0.069, struck: 'a disabled boat' }
});
/**
 * The weather cell (fog bank or squall) round (e, n), the squall first where they overlap; null. Each
 * is an ellipse of its L along its heading by its B.
 */
export function cellAt(list, e, n) {
  let found = null;
  for (const o of list ?? []) {
    const k = FLOTSAM_KINDS[o.kind];
    if (!k?.cell || (found && found.kind === 'squall')) continue;
    if (inEllipse(o, k, e, n)) found = o;
  }
  return found;
}
/** Whether (e, n) is inside object `o` (kind `k`), an ellipse of k.L along its heading by k.B. */
export function inEllipse(o, k, e, n) {
  const hd = o.heading * RAD, dx = e - o.e, dy = n - o.n;
  const along = dx * Math.sin(hd) + dy * Math.cos(hd), across = dx * Math.cos(hd) - dy * Math.sin(hd);
  return (along / (k.L / 2)) ** 2 + (across / (k.B / 2)) ** 2 <= 1;
}
export const FLOTSAM_CODES = Object.freeze(Object.keys(FLOTSAM_KINDS));
/** Groups put in at once: `n` of `kind` spread within `spreadM` of the spot. */
export const FLOTSAM_GROUPS = Object.freeze({
  debris: { label: 'Debris field (5 pieces of wreckage)', kind: 'wreckage', n: 5, spreadM: 120 },
  // A wreck with its emergency wreck marking buoy just off it, up-current of nothing: on its north side.
  marked: { label: 'Wreck with an emergency wreck marking buoy', parts: [['wreck', 0, 0], ['ewmb', 0, 45]] }
});
/** The light of an emergency wreck marking buoy at time `t` (s): 'blue', 'yellow' or null (dark). */
export function ewmbLight(t, phase = 0) {
  const k = (((t + phase) % 3) + 3) % 3;
  return k < 1 ? 'blue' : k < 1.5 ? null : k < 2.5 ? 'yellow' : null;
}

export const FLOTSAM_GUIDE = Object.freeze({
  /** At most this many in the sea at once. */
  max: 16,
  /** Placed this far (m) from a ship at least. */
  clearM: 150,
  /** Struck when her hull comes within this (m) of it (its own half-size added). */
  touchM: 2,
  /** Passed clear: at least this far (m), hull to object. */
  clearPassM: 50
});

/** The host's objects: `water(e, n)` true where one may float. */
export function createFlotsam({ water = () => true } = {}) {
  const list = [];
  let next = 1;
  /** Why an object may not go in at (e, n), or null. */
  const whyNot = (e, n, ships, air = false) => (!Number.isFinite(e) || !Number.isFinite(n) ? 'Choose a spot on the overview.'
    : air ? null
    : !water(e, n) ? 'Not there: that is land.'
    : ships.some((s) => Math.hypot(s.e - e, s.n - n) < FLOTSAM_GUIDE.clearM + (s.spec?.L ?? 0) / 2) ? `Not there: within ${FLOTSAM_GUIDE.clearM} m of a ship.` : null);
  return {
    list,
    /** One in at (e, n): {ok, obj} or {ok: false, why} (a sentence for the instructor). */
    add({ kind, e, n, heading = 0 }, ships = []) {
      // A group: its pieces round the spot (a ring at uneven radii), those in water; {ok, obj, objs}.
      const g = FLOTSAM_GROUPS[kind];
      if (g?.parts) {
        // Set pieces (a wreck and its buoy): all of them or none, each at its offset turned by `heading`.
        if (list.length + g.parts.length > FLOTSAM_GUIDE.max) return { ok: false, why: `At most ${FLOTSAM_GUIDE.max} objects at once: take ${list.length + g.parts.length - FLOTSAM_GUIDE.max} out first.` };
        const hd = heading * RAD, at = g.parts.map(([k, de, dn]) => ({ kind: k, e: e + de * Math.cos(hd) + dn * Math.sin(hd), n: n - de * Math.sin(hd) + dn * Math.cos(hd), heading }));
        const why = at.map((p) => whyNot(p.e, p.n, ships)).find(Boolean);
        if (why) return { ok: false, why };
        const objs = at.map((p) => this.add(p, ships).obj);
        return { ok: true, obj: objs[0], objs };
      }
      if (g) {
        if (list.length + g.n > FLOTSAM_GUIDE.max) return { ok: false, why: `At most ${FLOTSAM_GUIDE.max} objects at once: take ${list.length + g.n - FLOTSAM_GUIDE.max} out first.` };
        const objs = [];
        let why = null;
        for (let i = 0; i < g.n; i++) {
          const a = (heading + i * 360 / g.n + 23 * i) * RAD, r = g.spreadM * (0.25 + 0.75 * ((i * 0.618) % 1));
          const one = this.add({ kind: g.kind, e: e + Math.sin(a) * r, n: n + Math.cos(a) * r, heading: heading + 71 * i }, ships);
          if (one.ok) objs.push(one.obj);
          else why ??= one.why;
        }
        return objs.length ? { ok: true, obj: objs[0], objs } : { ok: false, why };
      }
      const k = FLOTSAM_KINDS[kind];
      if (!k) return { ok: false, why: 'No such object.' };
      if (list.length >= FLOTSAM_GUIDE.max) return { ok: false, why: `At most ${FLOTSAM_GUIDE.max} objects at once: take one out first.` };
      // Weather may go anywhere, over a ship as over the land.
      const why = whyNot(e, n, ships, !!FLOTSAM_KINDS[kind]?.air);
      if (why) return { ok: false, why };
      const obj = { id: next++, kind, e, n, heading: ((heading % 360) + 360) % 360 };
      list.push(obj);
      return { ok: true, obj };
    },
    remove(id) {
      const i = list.findIndex((o) => o.id === id);
      if (i < 0) return false;
      list.splice(i, 1);
      return true;
    },
    /**
     * Drifts each for `dt` s: the current at it (`current(e, n)` → [e, n] m/s) and its leeway downwind of
     * `windFrom` (°) at `windKn`. One that drifts onto land stays where it was.
     */
    step(dt, { current = null, windFrom = 0, windKn = 0 } = {}) {
      const wd = (windFrom + 180) * RAD, ws = windKn * 1852 / 3600;
      for (const o of list) {
        const k = FLOTSAM_KINDS[o.kind];
        if (k.fixed) continue;
        // Weather moves with the wind alone, over land as over the sea.
        const [ce, cn] = k.air ? [0, 0] : current?.(o.e, o.n) ?? [0, 0];
        const lw = ws * k.leeway;
        const e = o.e + (ce + Math.sin(wd) * lw) * dt, n = o.n + (cn + Math.cos(wd) * lw) * dt;
        if (k.air || water(e, n)) { o.e = e; o.n = n; }
        // A slow yaw, so a container's long side turns about (not a slick or a weather cell).
        if (k.L < 50) o.heading = (o.heading + dt * 0.4) % 360;
      }
    }
  };
}

/** An AIS-SART's MMSI: 970, the maker's two digits (the exercise's 01), and a number of four (ITU-R M.585). */
export const aisSartMmsi = (id) => 970010000 + (id % 10000);

/**
 * The AIS-SARTs among the objects as transmitters for js/ais.js: no hull, an antenna about a metre up,
 * their course and speed over the ground from their own GNSS (the last minute's drift; a station has
 * only the positions the snapshots bring). `with(ships, list, time)`: the ships, and the AIS-SARTs
 * after them (the same array when there are none).
 */
export function createAisSarts() {
  const units = new Map(), out = [];
  return {
    /** Each AIS-SART's transmitter, by the object's id (positions to move when the frame moves). */
    units,
    with(ships, list, time) {
      if (!list?.length || !list.some((o) => FLOTSAM_KINDS[o.kind]?.aisSart)) return ships;
      out.length = 0;
      for (const s of ships) out.push(s);
      for (const o of list) {
        if (!FLOTSAM_KINDS[o.kind]?.aisSart) continue;
        let u = units.get(o.id);
        if (!u) {
          const mmsi = aisSartMmsi(o.id);
          u = {
            id: 4e9 + o.id, e: o.e, n: o.n, heading: 0, speed: 0, alive: true, status: 'sart', aisSart: true,
            spec: { type: 'SART', name: 'SART ACTIVE', L: 1, B: 1, D: 1, T: 0, antennaM: 1 },
            ais: { mmsi, cls: 'SART', callsign: '', name: 'SART ACTIVE', type: 'SART', dims: { a: 0.5, b: 0.5, c: 0.5, d: 0.5 }, length: 1, beam: 1, draught: null, hasHeading: false, hasRot: false, sart: true },
            fix: { e: o.e, n: o.n, t: time }
          };
          units.set(o.id, u);
        }
        u.e = o.e; u.n = o.n;
        const dt = time - u.fix.t;
        if (dt >= 60) {
          const ve = (o.e - u.fix.e) / dt, vn = (o.n - u.fix.n) / dt;
          u.speed = Math.hypot(ve, vn);
          u.heading = u.speed > 0.01 ? ((Math.atan2(ve, vn) / RAD) + 360) % 360 : u.heading;
          u.fix = { e: o.e, n: o.n, t: time };
        }
        out.push(u);
      }
      return out;
    }
  };
}

/** The radar's point targets for `list` (weak, low echoes; a little different each sweep, as a buoy's). */
export function flotsamEchoes(list, rnd = Math.random) {
  const out = [];
  for (const o of list ?? []) {
    const k = FLOTSAM_KINDS[o.kind] ?? FLOTSAM_KINDS.container;
    if (k.rcs > 0) out.push({ e: o.e, n: o.n, rcs: k.rcs * (0.6 + 0.8 * rnd()), size: k.L, height: k.height });
  }
  return out;
}

/** The gap (m) from her hull (a box L×B at `heading`) to the object, its own half-size taken off. */
function gapTo(own, o) {
  const L = own.spec?.L ?? 100, B = own.spec?.B ?? L * 0.16, hd = (own.heading ?? 0) * RAD;
  const dx = o.e - own.e, dy = o.n - own.n;
  const along = dx * Math.sin(hd) + dy * Math.cos(hd), across = dx * Math.cos(hd) - dy * Math.sin(hd);
  const c = Math.max(-L / 2, Math.min(L / 2, along));
  const k = FLOTSAM_KINDS[o.kind] ?? FLOTSAM_KINDS.container;
  return Math.hypot(along - c, Math.max(0, Math.abs(across) - B / 2)) - Math.max(k.L, k.B) / 2;
}

/**
 * A station's watch on the objects round her: each one's closest gap to her hull, and a strike (once an
 * object) in her record. `step(list, own, t)` after each of her steps.
 */
export function createFlotsamWatch({ record = null } = {}) {
  const seen = new Map();
  return {
    seen,
    get struck() { return [...seen.values()].filter((x) => x.struckAt !== null); },
    step(list, own, t) {
      if (!list?.length || !own) return;
      for (const o of list) {
        if (FLOTSAM_KINDS[o.kind]?.cell) continue;
        let x = seen.get(o.id);
        // (`rescue`: a search and rescue drill's survivors, js/sar-drill.js: she goes alongside them.)
        if (!x) seen.set(o.id, x = { kind: o.kind, minGap: Infinity, at: null, struckAt: null, rescue: !!o.sar });
        const g = gapTo(own, o);
        if (g < x.minGap) { x.minGap = g; x.at = t; }
        // A wreck only under a ship drawing more than the water over it.
        const deep = !(FLOTSAM_KINDS[o.kind]?.overM > 0) || (own.spec?.T ?? 0) > FLOTSAM_KINDS[o.kind].overM;
        if (g <= FLOTSAM_GUIDE.touchM && deep && x.struckAt === null) {
          x.struckAt = t;
          const k = FLOTSAM_KINDS[o.kind] ?? FLOTSAM_KINDS.container;
          record?.event(t, 'warning', `${k.hit ?? `Struck ${k.struck}`}.`);
        }
      }
    }
  };
}

/** The debrief row: clear of the drifting objects that came near her (none near, no row). */
export function flotsamRows(watch) {
  if (!watch) return [];
  // What she went alongside to rescue counts only if she struck it.
  const near = [...watch.seen.values()].filter((x) => x.minGap < 1852 && (!x.rescue || x.struckAt !== null));
  if (!near.length) return [];
  const hit = near.filter((x) => x.struckAt !== null);
  const least = near.reduce((a, x) => (x.minGap < a.minGap ? x : a));
  return [{
    id: 'flotsam-clear',
    label: `Clear of drifting objects (guide: ${FLOTSAM_GUIDE.clearPassM} m and more)`,
    pass: hit.length ? false : least.minGap >= FLOTSAM_GUIDE.clearPassM,
    value: hit.length ? hit.map((x, i) => { const k = FLOTSAM_KINDS[x.kind]; return k?.hit ? (i ? k.hit.toLowerCase() : k.hit) : `${i ? 'struck' : 'Struck'} ${k?.struck ?? 'an object'}`; }).join(', ')
      : `Closest ${Math.max(0, Math.round(least.minGap))} m (${FLOTSAM_KINDS[least.kind]?.label.toLowerCase() ?? 'an object'})`,
    at: hit[0]?.struckAt ?? least.at
  }];
}

/** [id, kind code, e×10, n×10, heading×10]. A signalling raft adds the first starts in host ms:
 *  smoke by day, or rocket and hand flare at night (-1 until a ship closes). */
export const encodeFlotsam = (list) => (list ?? []).slice(0, FLOTSAM_GUIDE.max).map((o) => {
  const row = [o.id, FLOTSAM_KINDS[o.kind]?.code ?? 0, Math.round(o.e * 10), Math.round(o.n * 10), Math.round(o.heading * 10) % 3600];
  if (o.smokeAt != null) row.push(Math.round(o.smokeAt * 1000));
  else if (o.rocketAt != null) row.push(Math.round(o.rocketAt * 1000), o.handAt == null ? -1 : Math.round(o.handAt * 1000));
  return row;
});
export function decodeFlotsam(rows) {
  if (!Array.isArray(rows) || rows.length > FLOTSAM_GUIDE.max) return null;
  const out = [];
  for (const r of rows) {
    if (!Array.isArray(r) || r.length < 5 || r.length > 7 || !r.every(Number.isInteger)) return null;
    const kind = FLOTSAM_CODES[r[1]];
    if (!kind || r[0] <= 0 || Math.abs(r[2]) > 1e8 || Math.abs(r[3]) > 1e8 || r[4] < 0 || r[4] >= 3600) return null;
    const o = { id: r[0], kind, e: r[2] / 10, n: r[3] / 10, heading: r[4] / 10 };
    if (r.length > 5) {
      if (!isRaft(kind) || r[5] < 0 || r[5] > 1e12) return null;
      if (r.length === 6) o.smokeAt = r[5] / 1000;
      else {
        o.rocketAt = r[5] / 1000;
        if (r[6] !== -1) {
          if (r[6] < r[5] + 44000 || r[6] > 1e12) return null;
          o.handAt = r[6] / 1000;
        }
      }
    }
    out.push(o);
  }
  return out;
}
