// Wire formats for the multiplayer bridge (M15). The host (the instructor's station) and the ships'
// stations exchange `b3d:*` messages over the site's netplay. Everything that arrives passes through
// here: a message that does not decode is dropped (null), and every number is checked and clamped.
import { SHIP_TYPES, STATUSES, OWN_SHIPS, makeShipSpec, mulberry32 } from '../colreg/sim-core.js';
import { aisText } from '../ais.js';
import { LOADINGS } from '../keel.js';

export const NET_VERSION = 1;
/** The most ships one snapshot or ships message carries (traffic and trainees). */
export const MAX_SHIPS = 80;
/** Seats: the host's own ship (when the instructor takes one) and the guests' ships. */
export const MAX_SEATS = 6;
export const WARP_FACTORS = Object.freeze([1, 2, 4, 8, 16]);

export const MSG = Object.freeze({
  setup: 'b3d:setup', seats: 'b3d:seats', ships: 'b3d:ships', snap: 'b3d:snap', wx: 'b3d:wx', cmd: 'b3d:cmd', end: 'b3d:end',
  hello: 'b3d:hello', own: 'b3d:own', req: 'b3d:req', debrief: 'b3d:debrief'
});
/** Sent by the host only: a station drops them from anyone else. */
export const HOST_TYPES = new Set([MSG.setup, MSG.seats, MSG.ships, MSG.snap, MSG.wx, MSG.cmd, MSG.end]);
/** Sent by a ship's station: the host takes them only from a seated sender, for that sender's seat. */
export const GUEST_TYPES = new Set([MSG.hello, MSG.own, MSG.req, MSG.debrief]);

/** Status ids by wire code (append only: a code never changes meaning). */
export const STATUS_CODES = Object.freeze(['underway', 'anchored', 'moored', 'towing', 'towed', 'trawling', 'fishing', 'sailing', 'pilot', 'cbd', 'nuc', 'ram']);
const statusCode = (id) => Math.max(0, STATUS_CODES.indexOf(id));
/** Steering modes by wire code. */
export const STEER_CODES = Object.freeze(['hand', 'nfu', 'auto']);

// Positions to 0.1 m (areas are well inside ±10 000 km), headings to 0.1°, speeds to 1 cm/s,
// rate of turn to 0.001°/s.
const POS = 1e8, SPD = 3000, ROT = 20000;
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const isNum = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const round = Math.round;
const clampInt = (v, lo, hi) => Math.max(lo, Math.min(hi, round(Number.isFinite(v) ? v : 0)));
/** Ship ids: the traffic's are positive; trainees' seats are −10 − seat. */
export const seatId = (seat) => -10 - seat;
export const seatOf = (id) => (id <= -10 && id > -10 - MAX_SEATS ? -10 - id : null);
const isId = (v) => isInt(v, -10 - MAX_SEATS + 1, 1e7) && v !== 0 && !(v < 0 && v > -10);

/** A ship's pose and motion: [e, n, hdg, spd, status] for the traffic, plus [rot, driftE, driftN] for a trainee. */
export function encodePose(ship, human = false) {
  const row = [
    clampInt(ship.e * 10, -POS, POS), clampInt(ship.n * 10, -POS, POS),
    ((clampInt((ship.heading ?? 0) * 10, -36000, 36000) % 3600) + 3600) % 3600,
    clampInt((ship.speed ?? 0) * 100, -SPD, SPD), statusCode(ship.status)
  ];
  if (human) row.push(clampInt((ship.rot ?? 0) * 1000, -ROT, ROT), clampInt((ship.drift?.[0] ?? 0) * 100, -SPD, SPD), clampInt((ship.drift?.[1] ?? 0) * 100, -SPD, SPD));
  return row;
}

/** The inverse of encodePose (after the id when `withId`); null for anything malformed. */
export function decodePose(row, human = false, withId = false) {
  const off = withId ? 1 : 0;
  if (!Array.isArray(row) || row.length !== off + (human ? 8 : 5)) return null;
  if (withId && !isId(row[0])) return null;
  const [e, n, h, v, st, rot = 0, de = 0, dn = 0] = row.slice(off);
  if (!isInt(e, -POS, POS) || !isInt(n, -POS, POS) || !isInt(h, 0, 3599) || !isInt(v, -SPD, SPD) || !isInt(st, 0, STATUS_CODES.length - 1)) return null;
  if (human && (!isInt(rot, -ROT, ROT) || !isInt(de, -SPD, SPD) || !isInt(dn, -SPD, SPD))) return null;
  const pose = { e: e / 10, n: n / 10, heading: h / 10, speed: v / 100, status: STATUS_CODES[st] };
  if (human) { pose.rot = rot / 1000; pose.drift = [de / 100, dn / 100]; }
  if (withId) pose.id = row[0];
  return pose;
}

/**
 * The host's snapshot: host step `k` (STEP each), warp factor `w`, paused `p`, every trainee's ship
 * (`humans`, with ids) and the moving traffic (`ai`). Ships at anchor or alongside come in `b3d:ships`.
 */
export function encodeSnap({ k, w, p, r = 0, humans = [], ai = [] }) {
  return {
    k, w, p: p ? 1 : 0, r,
    h: humans.slice(0, MAX_SEATS).map((s) => [s.id, ...encodePose(s, true)]),
    a: ai.slice(0, MAX_SHIPS).map((s) => [s.id, ...encodePose(s)])
  };
}

export function decodeSnap(m) {
  if (!m || typeof m !== 'object') return null;
  if (!isInt(m.k, 0, 1e9) || !WARP_FACTORS.includes(m.w) || (m.p !== 0 && m.p !== 1) || !isInt(m.r, 0, 1e9)) return null;
  if (!Array.isArray(m.h) || !Array.isArray(m.a) || m.h.length > MAX_SEATS || m.a.length > MAX_SHIPS) return null;
  const humans = m.h.map((r) => decodePose(r, true, true));
  const ai = m.a.map((r) => decodePose(r, false, true));
  if (humans.some((x) => !x || seatOf(x.id) === null) || ai.some((x) => !x || x.id < 0)) return null;
  return { k: m.k, w: m.w, p: m.p === 1, r: m.r, humans, ai };
}

/** A station's own ship, for the host: sequence `n`, its step `k`, pose and the bridge's controls. */
export function encodeOwn({ n, k, own, steerMode = 'hand', setHeading = 0, flags = 0 }) {
  return {
    n, k, s: encodePose(own, true),
    c: [
      clampInt(own.rudder ?? 0, -45, 45), clampInt(own.helm ?? 0, -45, 45), clampInt(own.telegraph ?? 0, -5, 5),
      clampInt((own.engine ?? 0) * 1000, -1000, 1000), Math.max(0, STEER_CODES.indexOf(steerMode)), clampInt(setHeading * 10, 0, 3599)
    ],
    f: flags & 0xffff
  };
}

export function decodeOwn(m) {
  if (!m || typeof m !== 'object' || !isInt(m.n, 0, 2 ** 31) || !isInt(m.k, 0, 1e9) || !isInt(m.f, 0, 0xffff)) return null;
  const pose = decodePose(m.s, true);
  const c = m.c;
  if (!pose || !Array.isArray(c) || c.length !== 6) return null;
  if (!isInt(c[0], -45, 45) || !isInt(c[1], -45, 45) || !isInt(c[2], -5, 5) || !isInt(c[3], -1000, 1000) || !isInt(c[4], 0, STEER_CODES.length - 1) || !isInt(c[5], 0, 3599)) return null;
  return {
    n: m.n, k: m.k, pose, flags: m.f,
    controls: { rudder: c[0], helm: c[1], telegraph: c[2], engine: c[3] / 1000, steerMode: STEER_CODES[c[4]], setHeading: c[5] / 10 }
  };
}

const MMSI_RE = /^\d{9}$/, CALL_RE = /^[A-Z0-9]{0,7}$/;

/** A ship as the stations need her once: built from her type, length and seed as the host built her. */
export function encodeShip(ship) {
  const sp = ship.spec;
  const out = {
    id: ship.id, type: sp.type, L: sp.L, T: sp.T, seed: sp.seed >>> 0, name: aisText(sp.name ?? ''), cl: sp.combinedLantern ? 1 : 0,
    mode: ship.mode === 'helmed' ? 'helmed' : ship.mode === 'anchored' || ship.mode === 'moored' ? ship.mode : 'route',
    ais: ship.ais ? encodeAisStatic(ship.ais) : null
  };
  // Ships that do not move are placed here once; the snapshot carries only the ones that do.
  if (out.mode === 'anchored' || out.mode === 'moored') out.pose = encodePose(ship);
  return out;
}

export function encodeAisStatic(st) {
  return {
    mmsi: st.mmsi, cls: st.cls, call: st.callsign ?? '', name: aisText(st.name ?? ''), type: String(st.type ?? 'Other').slice(0, 24),
    dims: [st.dims.a, st.dims.b, st.dims.c, st.dims.d], draught: st.draught ?? null, hh: st.hasHeading ? 1 : 0, hr: st.hasRot ? 1 : 0
  };
}

export function decodeAisStatic(a) {
  if (a === null) return null;
  if (!a || typeof a !== 'object' || !MMSI_RE.test(String(a.mmsi)) || !isInt(a.mmsi, 1e8, 999999999)) return undefined;
  if (a.cls !== 'A' && a.cls !== 'B') return undefined;
  if (typeof a.call !== 'string' || !CALL_RE.test(a.call) || typeof a.name !== 'string' || typeof a.type !== 'string') return undefined;
  if (!Array.isArray(a.dims) || a.dims.length !== 4 || !a.dims.every((d) => isInt(d, 0, 511))) return undefined;
  if (a.draught !== null && !isNum(a.draught, 0, 30)) return undefined;
  const [da, db, dc, dd] = a.dims;
  return {
    mmsi: a.mmsi, cls: a.cls, callsign: a.call, name: aisText(a.name), type: a.type.slice(0, 24),
    dims: { a: da, b: db, c: dc, d: dd }, length: da + db, beam: dc + dd, draught: a.draught,
    hasHeading: a.hh === 1, hasRot: a.hr === 1
  };
}

/** The inverse of encodeShip: a ship object for a station's mirror of the traffic, or null. */
export function decodeShip(m) {
  if (!m || typeof m !== 'object' || !isId(m.id) || !Object.hasOwn(SHIP_TYPES, m.type)) return null;
  if (!isNum(m.L, 2, 500) || !isNum(m.T, 0.2, 30) || !isInt(m.seed, 0, 2 ** 32 - 1) || typeof m.name !== 'string' || (m.cl !== 0 && m.cl !== 1)) return null;
  if (!['route', 'helmed', 'anchored', 'moored'].includes(m.mode)) return null;
  const ais = decodeAisStatic(m.ais);
  if (ais === undefined) return null;
  const spec = makeShipSpec(m.type, mulberry32(m.seed), { L: m.L, seed: m.seed, name: aisText(m.name) || 'Unknown', combinedLantern: m.cl === 1 });
  spec.T = m.T;
  const ship = { id: m.id, spec, mode: m.mode, status: 'underway', ais, alive: true, e: 0, n: 0, heading: 0, speed: 0, rot: 0, drift: [0, 0] };
  if (m.pose !== undefined) {
    const p = decodePose(m.pose);
    if (!p) return null;
    Object.assign(ship, p);
    ship.placed = true;
  }
  if (!Object.hasOwn(STATUSES, ship.status)) ship.status = 'underway';
  return ship;
}

/**
 * The traffic list, whole (`full`) or what changed since revision `r - 1`: ships added (`add`) and
 * gone (`del`). A station that misses a revision asks for the whole list again.
 */
export function encodeShips({ r, full = false, add = [], del = [] }) {
  // A ship whose particulars are not numbers would make the whole list undecodable: she is left out.
  const sound = add.filter((s) => Number.isFinite(s.spec?.L) && Number.isFinite(s.spec?.T));
  return { r, full: full ? 1 : 0, add: sound.slice(0, MAX_SHIPS + MAX_SEATS).map(encodeShip), del: del.slice(0, MAX_SHIPS + MAX_SEATS) };
}

export function decodeShips(m) {
  if (!m || typeof m !== 'object' || !isInt(m.r, 0, 1e9) || (m.full !== 0 && m.full !== 1)) return null;
  if (!Array.isArray(m.add) || !Array.isArray(m.del) || m.add.length > MAX_SHIPS + MAX_SEATS || m.del.length > MAX_SHIPS + MAX_SEATS) return null;
  if (!m.del.every(isId)) return null;
  const add = m.add.map(decodeShip);
  if (add.some((s) => !s)) return null;
  return { r: m.r, full: m.full === 1, add, del: m.del };
}

/** A rejoin proof or its hash: 64 hex digits. */
const HEX64 = /^[0-9a-f]{64}$/;

/** A station asks for a seat: her ship's type, loading and name, and (back after a reload) her rejoin hash. */
export function encodeHello({ ship, loading, name, rejoin = null }) {
  return { v: NET_VERSION, ship, loading, name: aisText(String(name ?? '').slice(0, 40)), ...(rejoin ? { rejoin } : {}) };
}

/** The inverse of encodeHello: null for anything malformed, `{mismatch: true}` for another version. */
export function decodeHello(m) {
  if (!m || typeof m !== 'object') return null;
  if (m.v !== NET_VERSION) return { mismatch: true };
  if (typeof m.ship !== 'string' || !Object.hasOwn(OWN_SHIPS, m.ship)) return null;
  if (typeof m.loading !== 'string' || !Object.hasOwn(LOADINGS, m.loading)) return null;
  if (typeof m.name !== 'string' || (m.rejoin !== undefined && (typeof m.rejoin !== 'string' || !HEX64.test(m.rejoin)))) return null;
  return { ship: m.ship, loading: m.loading, name: aisText(m.name.slice(0, 40)), rejoin: m.rejoin ?? null };
}
