// Wire formats for the multiplayer bridge (M15). The host (the instructor's station) and the ships'
// stations exchange `b3d:*` messages over the site's netplay. Everything that arrives passes through
// here: a message that does not decode is dropped (null), and every number is checked and clamped.
import { SHIP_TYPES, STATUSES, makeShipSpec, mulberry32, colregEntryId } from '../colreg/sim-core.js';
import { OWN_SHIPS } from '../fleet.js';
import { IMAZU_CASE_NUMBERS } from '../colreg/imazu.js';
import { aisText } from '../ais.js';
import { LOADINGS } from '../keel.js';
import { VISIBILITY, SEA_STATES, PRECIP, DENSITIES, AIS_FITS } from '../sim.js';
import { isRoomFrame } from './frame.js';
import { WARP_WHY } from './warp.js';
import { REGION_GUIDE } from './regions.js';
import { decodeFlotsam } from '../flotsam.js';
import { DAYLIGHTS } from '../daylight.js';

// 4: the own-ship list grew (js/fleet.js); an older station would drop a hello naming a new ship.
// 5: fishing fleet vessels carry their gear, pair and fixed lights; snapshots carry up to 160 ships.
// 6: the fleet's agents (js/fleet-agents.js): a vessel the host's traffic takes from them carries her
//    agent's id, so every station leaves that craft out of the fleet it draws; stow nets as a gear.
// 7: a stow-net string carries how many nets it has, so every station draws the host's.
// 8: the fictional strait is gone; an older host's exercise there would ask for a chart this station lacks.
// 9: the Mediterranean as a shared sea: the set-up carries its voyage and the room's frame, and positions
//    on the wire are in that frame, not the station's own (js/net/frame.js).
// 10: one clock on a shared sea (js/net/warp.js): a station asks for time warp and answers an ask
//    (`b3d:warp`), the snapshots carry the ask; the weather may be the instructor's round one ship
//    (js/net/regions.js), `b3d:wx` carrying those regions.
// 11: a station's debrief says her run ended by her passage made (`result.p`): the instructor's card
//    complete from it alone (an older station never says so); the roster says whose debrief the host
//    has (`db`), and a station sends hers until it does.
// 12: GMDSS on the air (js/gmdss/dsc.js `fromNet`): a `say`/`vhf` call may be on a set's RT channel (`ch`) or a
//    DSC call (`dsc`), with where the caller is (`at`); the host puts her MMSI and position on it.
// 13: the radio's reach (js/gmdss/vhf.js): a `say`/`vhf` call carries the caller's power (`pw`, W) and, from
//    the host, how high her antennas are (`ah`, m); VHF voice (`b3d:talk` to the host, `b3d:voice` from it).
// 14: faults on her (`b3d:own`'s flags from bit 3) and the instructor's `fault` command.
// 15: signal lamps (js/lamp.js): a bridge's lamp keyed on and off (`b3d:lamp` to the host, `b3d:beam` from it).
// 22: a wandering gyro among the faults (FAULT_CODES 'gyro', `b3d:own`'s flag bit 8).
// 23: a life raft with an AIS-SART among the flotsam (js/flotsam.js kind code 9).
// 24: a person in the water and a disabled boat among the flotsam (kind codes 10 and 11); `b3d:sar`, the
//     On-Scene Coordinator's search assignment.
// 25: a raft's first rocket, hand flare and smoke times on its flotsam row in `b3d:snap`.
// 26: a place asked again in the muster (`b3d:hello` `pk`, the set-up's `pk` and `cr`; the `pick` command).
// 27: the muster's ready marks (`b3d:ready`, the roster's `rd` and `cq`), its words (`b3d:chat` to the host,
//     `b3d:muster` from it, with the places locked or not) and the instructor's `out` command.
export const NET_VERSION = 28;
/** The most ships one snapshot or ships message carries (traffic and trainees): Zhoushan's fleet at heavy density is some 120. */
export const MAX_SHIPS = 160;
/** Seats: the host's own ship (when the instructor takes one) and the guests' ships. */
export const MAX_SEATS = 6;
/** The host's own clock (ms since it began: a snapshot's and a debrief's `t`) goes up to this (~317 years). */
export const WALL_MAX_MS = 1e13;
export const WARP_FACTORS = Object.freeze([1, 2, 4, 8, 16]);

export const MSG = Object.freeze({
  setup: 'b3d:setup', seats: 'b3d:seats', ships: 'b3d:ships', snap: 'b3d:snap', wx: 'b3d:wx', cmd: 'b3d:cmd', end: 'b3d:end',
  vhf: 'b3d:vhf', hello: 'b3d:hello', own: 'b3d:own', req: 'b3d:req', debrief: 'b3d:debrief', say: 'b3d:say',
  sound: 'b3d:sound', sig: 'b3d:sig', warp: 'b3d:warp', talk: 'b3d:talk', voice: 'b3d:voice', lamp: 'b3d:lamp', beam: 'b3d:beam',
  crew: 'b3d:crew', order: 'b3d:order', bridge: 'b3d:bridge', sar: 'b3d:sar', line: 'b3d:line', tow: 'b3d:tow',
  ready: 'b3d:ready', chat: 'b3d:chat', muster: 'b3d:muster'
});
/** Sent by the host only: a station drops them from anyone else. */
export const HOST_TYPES = new Set([MSG.setup, MSG.seats, MSG.ships, MSG.snap, MSG.wx, MSG.cmd, MSG.end, MSG.vhf, MSG.sig, MSG.voice, MSG.beam, MSG.crew, MSG.bridge, MSG.tow, MSG.muster]);
/**
 * Sent by a ship's station: the host takes them only from a seated sender, for that sender's seat (the
 * host's word back on `b3d:warp`, her ask for real time heard, a station takes from the host alone).
 */
export const GUEST_TYPES = new Set([MSG.hello, MSG.own, MSG.req, MSG.debrief, MSG.say, MSG.sound, MSG.warp, MSG.talk, MSG.lamp, MSG.order, MSG.sar, MSG.line, MSG.ready, MSG.chat]);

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
export function encodeSnap({ k, w, p, r = 0, t, humans = [], ai = [], o }) {
  return cutOff({
    k, w, p: p ? 1 : 0, r, ...(t !== undefined ? { t } : {}), ...(o ? { o } : {}),
    h: humans.slice(0, MAX_SEATS).map((s) => [s.id, ...encodePose(s, true)]),
    a: ai.slice(0, MAX_SHIPS).map((s) => [s.id, ...encodePose(s)])
  }, Math.max(0, humans.length - MAX_SEATS) + Math.max(0, ai.length - MAX_SHIPS));
}

/**
 * A message that had to leave ships out says how many in `cut` (not sent: the sender's to log), so a
 * limit reached never passes in silence.
 */
function cutOff(msg, cut) {
  if (cut > 0) Object.defineProperty(msg, 'cut', { value: cut, enumerable: false });
  return msg;
}

export function decodeSnap(m) {
  if (!m || typeof m !== 'object') return null;
  if (!isInt(m.k, 0, 1e9) || !WARP_FACTORS.includes(m.w) || (m.p !== 0 && m.p !== 1) || !isInt(m.r, 0, 1e9)) return null;
  if (!Array.isArray(m.h) || !Array.isArray(m.a) || m.h.length > MAX_SEATS || m.a.length > MAX_SHIPS) return null;
  const humans = m.h.map((r) => decodePose(r, true, true));
  const ai = m.a.map((r) => decodePose(r, false, true));
  if (humans.some((x) => !x || seatOf(x.id) === null) || ai.some((x) => !x || x.id < 0)) return null;
  const out = { k: m.k, w: m.w, p: m.p === 1, r: m.r, humans, ai };
  // The host's own clock when it sent it (ms since it began; js/net/session.js).
  if (m.t !== undefined) {
    if (!isInt(m.t, 0, WALL_MAX_MS)) return null;
    out.t = m.t;
  }
  if (m.v !== undefined) {
    const v = decodeWarpState(m.v);
    if (!v) return null;
    out.v = v;
  }
  // The instructor's drifting objects (js/flotsam.js), when there are any.
  if (m.o !== undefined) {
    const o = decodeFlotsam(m.o);
    if (!o) return null;
    out.o = o;
  }
  return out;
}

/**
 * The clock on a shared sea, as a snapshot carries it (`v`): the ask standing (its id, 0 for none, and
 * the warp factor asked for, the seat that asked) and why the clock last went back to ×1 (WARP_WHY).
 */
export const encodeWarpState = ({ id = 0, want = 1, by = -1, why = '' } = {}) => [id, want, by + 1, Math.max(0, WARP_WHY.indexOf(why))];
function decodeWarpState(v) {
  if (!Array.isArray(v) || v.length !== 4 || !isInt(v[0], 0, 1e9) || !WARP_FACTORS.includes(v[1])) return null;
  if (!isInt(v[2], 0, MAX_SEATS) || !isInt(v[3], 0, WARP_WHY.length - 1)) return null;
  return { id: v[0], want: v[1], by: v[2] - 1, why: WARP_WHY[v[3]] };
}

/**
 * `b3d:warp`, a station's say on the clock of a shared sea: an ask for warp factor `want`, a yes or no to
 * ask `id`, or real time now (`slow`, with the ask `ask` standing as she had it, 0 for none); each with
 * her sequence `seq` (her order of them). From the host, `ack`: her ask for real time `seq` heard.
 */
export function encodeWarp({ want, id, yes, slow, seq, ask = 0, ack } = {}) {
  if (ack !== undefined) return { k: ack };
  if (slow) return { s: 1, q: seq, x: ask };
  if (id !== undefined) return { a: id, y: yes ? 1 : 0, q: seq };
  return { w: want, q: seq };
}
export function decodeWarp(m) {
  if (!m || typeof m !== 'object') return null;
  if (m.k !== undefined) return isInt(m.k, 1, 1e9) ? { ack: m.k } : null;
  if (!isInt(m.q, 1, 1e9)) return null;
  if (m.s === 1) return isInt(m.x, 0, 1e9) ? { slow: true, seq: m.q, ask: m.x } : null;
  if (m.a !== undefined) return isInt(m.a, 1, 1e9) && (m.y === 0 || m.y === 1) ? { id: m.a, yes: m.y === 1, seq: m.q } : null;
  return WARP_FACTORS.includes(m.w) && m.w > 1 ? { want: m.w, seq: m.q } : null;
}

/** A station's own ship, for the host: sequence `n`, its step `k`, pose and the bridge's controls. */
/** A man overboard's state as a station reports it (the low two bits of `b3d:own`'s flags). */
export const MOB_CODES = Object.freeze(['idle', 'overboard', 'recovered', 'lost']);
/** Faults on her (js/faults.js), as `b3d:own`'s flags from bit 3, and as the instructor's `fault` command names them. */
export const FAULT_CODES = Object.freeze(['steering', 'jam', 'blackout', 'gnssLost', 'gnssSpoof', 'gyro']);
/** `b3d:own` flags: her man overboard's state (MOB_CODES), her run over, and the faults on her. */
export const ownFlags = ({ mob = 'idle', over = false, faults = [] } = {}) => {
  let f = Math.max(0, MOB_CODES.indexOf(mob)) | (over ? 4 : 0);
  for (const k of faults) { const i = FAULT_CODES.indexOf(k); if (i >= 0) f |= 8 << i; }
  return f;
};
/** The most a station's report says she sees (nm): any more is as clear as the simulator's clearest. */
export const SEES_MAX_NM = 30;
/** `sees`: how far her bridge sees (nm), for the shared clock's stop as her visibility closes in. */
export function encodeOwn({ n, k, own, steerMode = 'hand', setHeading = 0, flags = 0, sees }) {
  return {
    ...(Number.isFinite(sees) ? { v: clampInt(Math.min(sees, SEES_MAX_NM) * 100, 0, SEES_MAX_NM * 100) } : {}),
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
  if (m.v !== undefined && !isInt(m.v, 0, SEES_MAX_NM * 100)) return null;
  const pose = decodePose(m.s, true);
  const c = m.c;
  if (!pose || !Array.isArray(c) || c.length !== 6) return null;
  if (!isInt(c[0], -45, 45) || !isInt(c[1], -45, 45) || !isInt(c[2], -5, 5) || !isInt(c[3], -1000, 1000) || !isInt(c[4], 0, STEER_CODES.length - 1) || !isInt(c[5], 0, 3599)) return null;
  return {
    n: m.n, k: m.k, pose, flags: m.f,
    controls: {
      rudder: c[0], helm: c[1], telegraph: c[2], engine: c[3] / 1000, steerMode: STEER_CODES[c[4]], setHeading: c[5] / 10,
      mob: MOB_CODES[m.f & 3], over: (m.f & 4) !== 0, sees: m.v === undefined ? null : m.v / 100,
      faults: FAULT_CODES.filter((_, i) => (m.f & (8 << i)) !== 0)
    }
  };
}

const MMSI_RE = /^\d{9}$/, CALL_RE = /^[A-Z0-9]{0,7}$/;
/** An AIS ship-type text: the AIS character set (cased as the host wrote it), at most 24 characters. */
const typeText = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9 .,'\-/()&]/g, '').slice(0, 24).trim();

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
  // A fishing fleet vessel (js/fishing.js): her gear (kind, length, bearing of a net), her mate, and a
  // stow-net string's count of nets.
  const g = ship.fleet ? ship.gear : null, kind = g ? GEAR_KINDS.indexOf(g.kind) : -1;
  if (kind >= 0 && Number.isFinite(g.length)) {
    out.fl = [kind, Math.round(g.length), Number.isFinite(g.bearing) ? Math.round(g.bearing * 10) % 3600 : -1, ship.pair ?? 0];
    if (isInt(g.nets, 1, MAX_NETS)) out.fl.push(g.nets);
  }
  // One of the fleet's agents in the host's traffic (Tier A): her agent's id.
  if (ship.fleet && isAgent(ship.agent)) out.ag = ship.agent;
  // Lights other than her status's (a drift-netter lying to her nets): the entry, while that status holds.
  const st = STATUS_CODES.indexOf(ship.status);
  if (ship.entryId && st >= 0 && ENTRY_RE.test(ship.entryId) && ship.entryId !== colregEntryId(sp, ship.status)) out.ent = [ship.entryId, st];
  return out;
}

/** The most nets a stow-net string carries on the wire. */
const MAX_NETS = 32;
/** The fishing gear kinds a fleet vessel can carry, by their wire code (append only). */
const GEAR_KINDS = Object.freeze(['trawl', 'nets', 'stow']);
/** The fleet's agents' ids (js/fleet-agents.js: 1e9 + twice a group's key + her place in it). */
const isAgent = (v) => isInt(v, 1e9, 2 ** 31 - 1);
const ENTRY_RE = /^[a-z0-9-]{1,40}$/;

export function encodeAisStatic(st) {
  return {
    mmsi: st.mmsi, cls: st.cls, call: st.callsign ?? '', name: aisText(st.name ?? ''), type: typeText(st.type ?? 'Other'),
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
    mmsi: a.mmsi, cls: a.cls, callsign: a.call, name: aisText(a.name), type: typeText(a.type),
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
  if (m.fl !== undefined) {
    const f = m.fl;
    if (!Array.isArray(f) || (f.length !== 4 && f.length !== 5) || !isInt(f[0], 0, GEAR_KINDS.length - 1) || !isInt(f[1], 0, 5000) || !isInt(f[2], -1, 3599) || !(f[3] === 0 || isId(f[3]))
      || (f.length === 5 && !isInt(f[4], 1, MAX_NETS))) return null;
    ship.fleet = true;
    ship.gear = { kind: GEAR_KINDS[f[0]], length: f[1] };
    if (f[2] >= 0) ship.gear.bearing = f[2] / 10;
    if (f.length === 5) ship.gear.nets = f[4];
    if (f[3] !== 0) ship.pair = f[3];
  }
  if (m.ag !== undefined) {
    if (!ship.fleet || !isAgent(m.ag)) return null;
    ship.agent = m.ag;
  }
  if (m.ent !== undefined) {
    if (!Array.isArray(m.ent) || m.ent.length !== 2 || typeof m.ent[0] !== 'string' || !ENTRY_RE.test(m.ent[0]) || !isInt(m.ent[1], 0, STATUS_CODES.length - 1)) return null;
    ship.fixedEntry = { entryId: m.ent[0], status: STATUS_CODES[m.ent[1]] };
  }
  return ship;
}

/**
 * The traffic list, whole (`full`) or what changed since revision `r - 1`: ships added (`add`) and
 * gone (`del`). A station that misses a revision asks for the whole list again.
 */
export function encodeShips({ r, full = false, add = [], del = [] }) {
  // A ship whose particulars are not numbers would make the whole list undecodable: she is left out.
  const sound = add.filter((s) => Number.isFinite(s.spec?.L) && Number.isFinite(s.spec?.T));
  const max = MAX_SHIPS + MAX_SEATS;
  return cutOff(
    { r, full: full ? 1 : 0, add: sound.slice(0, max).map(encodeShip), del: del.slice(0, max) },
    Math.max(0, sound.length - max) + Math.max(0, del.length - max) + (add.length - sound.length)
  );
}

export function decodeShips(m) {
  if (!m || typeof m !== 'object' || !isInt(m.r, 0, 1e9) || (m.full !== 0 && m.full !== 1)) return null;
  if (!Array.isArray(m.add) || !Array.isArray(m.del) || m.add.length > MAX_SHIPS + MAX_SEATS || m.del.length > MAX_SHIPS + MAX_SEATS) return null;
  if (!m.del.every(isId)) return null;
  const add = m.add.map(decodeShip);
  if (add.some((s) => !s)) return null;
  return { r: m.r, full: m.full === 1, add, del: m.del };
}

/* ── The muster and the exercise: set-up, seats, a station's hello, requests and the host's orders ── */

const own = (o, k) => typeof k === 'string' && Object.hasOwn(o, k);
/** Area ids are the setup's (js/areas/areas.js); the station checks it knows the one it is sent. */
const AREA_RE = /^[a-z][a-z0-9-]{0,23}$/;
/** A voyage's id (js/areas/med.js MED_VOYAGES): which the station's chart opens on is the page's to check. */
const VOYAGE_RE = /^[a-z][a-z0-9-]{0,31}$/;
const DATE_RE = /^\d{4}-\d\d-\d\d$/;
/** A real day of the calendar, YYYY-MM-DD (not 2026-13-01, nor 2026-02-30). */
function isDay(d) {
  if (typeof d !== 'string' || !DATE_RE.test(d)) return false;
  const ms = Date.parse(`${d}T00:00:00Z`);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === d;
}
/** The exercise's conditions, as the set-up dialog offers them. */
export const SETUP_CHOICES = Object.freeze({
  density: (v) => DENSITIES.includes(v), visibility: (v) => own(VISIBILITY, v), sea: (v) => own(SEA_STATES, v),
  precip: (v) => own(PRECIP, v), ais: (v) => own(AIS_FITS, v), daylight: (v) => DAYLIGHTS.includes(v),
  mode: (v) => v === 'training' || v === 'assessment', drill: (v) => IMAZU_CASE_NUMBERS.includes(v)
});
// (The instructor as the VTS has no ship: js/net/vts-seat.js.)
const ROLES = ['ship', 'instructor', 'vts'];
/** A ship's bridge team beyond her master (js/net/crew.js): the helmsman and the officer of the watch. */
export const CREW_ROLES = Object.freeze(['helm', 'oow']);
const SEAT_STATES = ['human', 'bot', 'out'];

/** A seat as every station knows it (seats.public()), with its ship's start once the exercise is on. */
function encodeSeat(s) {
  const out = { seat: s.seat, id: s.id, role: s.role, ship: s.ship, loading: s.loading, name: aisText(s.name ?? ''), mmsi: s.mmsi, call: s.call, state: s.state };
  // Her debrief is the host's (`db`): her station stops sending it on this word alone.
  if (s.debriefed) out.db = 1;
  // The host's verdict on her ship (`hit`: what she struck, what it says), with the word that she is out:
  // her station's run ends on it, not on a bare end.
  if (s.hit && isId(s.hit.with)) out.hit = { w: s.hit.with, t: plain(s.hit.text, 120) };
  if (s.start) out.start = encodePose({ ...s.start, speed: s.start.speed ?? 0, status: 'underway' });
  // Her bridge team beyond her master (the crew's roles aboard: js/net/crew.js).
  if (s.crew?.length) out.cr = s.crew.filter((r) => CREW_ROLES.includes(r)).slice(0, CREW_ROLES.length);
  // In the muster, who aboard her has marked herself ready: her master (`rd`), and her crew's roles (`cq`).
  if (s.ready) out.rd = 1;
  const cq = (s.crewReady ?? []).filter((r) => out.cr?.includes(r));
  if (cq.length) out.cq = cq;
  return out;
}

function decodeSeat(m) {
  if (!m || typeof m !== 'object' || !isInt(m.seat, 0, MAX_SEATS - 1) || m.id !== seatId(m.seat)) return null;
  if (!ROLES.includes(m.role) || !own(OWN_SHIPS, m.ship) || !own(LOADINGS, m.loading) || !SEAT_STATES.includes(m.state)) return null;
  if (typeof m.name !== 'string' || !isInt(m.mmsi, 1e8, 999999999) || typeof m.call !== 'string' || !CALL_RE.test(m.call)) return null;
  if (m.db !== undefined && m.db !== 1) return null;
  const seat = { seat: m.seat, id: m.id, role: m.role, ship: m.ship, loading: m.loading, name: aisText(m.name) || `TRAINEE ${m.seat + 1}`, mmsi: m.mmsi, call: m.call, state: m.state };
  if (m.db === 1) seat.debriefed = true;
  if (m.hit !== undefined) {
    if (!m.hit || typeof m.hit !== 'object' || !isId(m.hit.w) || typeof m.hit.t !== 'string') return null;
    seat.hit = { with: m.hit.w, text: plain(m.hit.t, 120) };
  }
  if (m.start !== undefined) {
    const p = decodePose(m.start);
    if (!p) return null;
    seat.start = { e: p.e, n: p.n, heading: p.heading, speed: p.speed };
  }
  if (m.cr !== undefined) {
    if (!Array.isArray(m.cr) || m.cr.length > CREW_ROLES.length || m.cr.some((r) => !CREW_ROLES.includes(r)) || new Set(m.cr).size !== m.cr.length) return null;
    seat.crew = [...m.cr];
  }
  if (m.rd !== undefined && m.rd !== 1) return null;
  if (m.rd === 1) seat.ready = true;
  if (m.cq !== undefined) {
    if (!Array.isArray(m.cq) || m.cq.some((r) => !seat.crew?.includes(r)) || new Set(m.cq).size !== m.cq.length) return null;
    seat.crewReady = [...m.cq];
  }
  return seat;
}

export function encodeSeats(list) { return { s: list.slice(0, MAX_SEATS).map(encodeSeat) }; }

export function decodeSeats(m) {
  if (!m || typeof m !== 'object' || !Array.isArray(m.s) || m.s.length > MAX_SEATS) return null;
  const list = m.s.map(decodeSeat);
  if (list.some((s) => !s) || new Set(list.map((s) => s.seat)).size !== list.length) return null;
  return list;
}

/**
 * The exercise as the host set it up: area, seed and conditions, whether it is under way (`on`, with
 * the host's step, warp and pause), the seats, and which of them is the receiving station's (`you`, −1
 * for none). On a sea whose frame moves with each ship, the voyage its chart opens on (`vy`) and the
 * room's frame (`fr`, [lat0, lon0]: js/net/frame.js), in which every position on the wire is, and the
 * exercise's date (`d0`, YYYY-MM-DD: every bridge's voyage log on the one calendar).
 */
export function encodeSetup({ area, seed, opts, on = false, k = 0, w = 1, p = false, seats = [], you = -1, wk = 0, vk = 0, vy, fr, d0, crew, pick }) {
  const o = {};
  for (const key of Object.keys(SETUP_CHOICES)) if (opts[key] !== undefined) o[key] = opts[key];
  const m = { v: NET_VERSION, area, seed: seed >>> 0, o, on: on ? 1 : 0, k, w, p: p ? 1 : 0, ...encodeSeats(seats), you, wk, vk };
  if (typeof vy === 'string') m.vy = vy;
  if (fr) m.fr = [fr[0], fr[1]];
  if (isDay(d0)) m.d0 = d0;
  // `cr`: the station is on the bridge of ship `you` as one of her crew (js/net/crew.js), not her master.
  if (CREW_ROLES.includes(crew)) m.cr = crew;
  // `pk`: her place asked again in the muster (encodeHello), answered by this set-up up to that count.
  if (isInt(pick, 1, 1e6)) m.pk = pick;
  return m;
}

export function decodeSetup(m) {
  if (!m || typeof m !== 'object' || m.v !== NET_VERSION) return null;
  if (typeof m.area !== 'string' || !AREA_RE.test(m.area) || !isInt(m.seed, 0, 2 ** 32 - 1)) return null;
  if (!m.o || typeof m.o !== 'object' || Array.isArray(m.o)) return null;
  const opts = {};
  for (const [key, ok] of Object.entries(SETUP_CHOICES)) {
    if (!Object.hasOwn(m.o, key)) continue;
    if (!ok(m.o[key])) return null;
    opts[key] = m.o[key];
  }
  if ((m.on !== 0 && m.on !== 1) || !isInt(m.k, 0, 1e9) || !WARP_FACTORS.includes(m.w) || (m.p !== 0 && m.p !== 1)) return null;
  const seats = decodeSeats(m);
  if (!seats || !isInt(m.you, -1, MAX_SEATS - 1) || (m.you >= 0 && !seats.some((s) => s.seat === m.you))) return null;
  // The last weather inject's step, and the step its visibility began (setup's weather: 0).
  const wk = m.wk ?? 0, vk = m.vk ?? 0;
  // (An inject at step 0, paused, is on step 1: one ahead of the set-up's.)
  if (!isInt(wk, 0, Math.max(1, m.k)) || !isInt(vk, 0, wk)) return null;
  if (m.vy !== undefined && (typeof m.vy !== 'string' || !VOYAGE_RE.test(m.vy))) return null;
  if (m.fr !== undefined && !isRoomFrame(m.fr)) return null;
  if (m.d0 !== undefined && !isDay(m.d0)) return null;
  if (m.cr !== undefined && (!CREW_ROLES.includes(m.cr) || m.you < 0)) return null;
  if (m.pk !== undefined && !isInt(m.pk, 1, 1e6)) return null;
  const out = { area: m.area, seed: m.seed, opts, on: m.on === 1, k: m.k, w: m.w, p: m.p === 1, seats, you: m.you, wk, vk };
  if (m.vy !== undefined) out.vy = m.vy;
  if (m.fr !== undefined) out.fr = [m.fr[0], m.fr[1]];
  if (m.d0 !== undefined) out.d0 = m.d0;
  if (m.cr !== undefined) out.crew = m.cr;
  if (m.pk !== undefined) out.pick = m.pk;
  return out;
}

/** A station asks again for what it missed: the set-up, the whole traffic list, or the muster's words. */
export const REQ_WHAT = Object.freeze(['setup', 'ships', 'muster']);
export const encodeReq = (what) => ({ what });
export const decodeReq = (m) => (m && typeof m === 'object' && REQ_WHAT.includes(m.what) ? m.what : null);

/**
 * The host's word to one station: `strike` (a collision the host judged, with the ship `with`), `take`
 * (her ship back from the host, in `state`), `full` (no seat for her) or `off` (the host took her ship
 * from her); `text` says what happened.
 */
// (`verdict`: the host's verdict on her ship that came before her run's end and reached her after it.)
// (`fault`: a fault the instructor puts on her, or clears: `fault` one of FAULT_CODES, or 'all' to clear;
// a jam's `angle` (°), a spoofed fix's `offset` (m east, north) and `jump`.)
// (`out`: the instructor has taken her out of the exercise in the muster; she may not come back unless he
// lets her.)
export const CMD_KINDS = Object.freeze(['strike', 'full', 'take', 'off', 'mob', 'verdict', 'fault', 'pilot', 'line', 'pick', 'out']);
/** The instructor's orders to a ship's pilot boat (append only): send it, the ladder to port or starboard, late, recall. */
export const PILOT_ORDERS = Object.freeze(['call', 'port', 'starboard', 'late', 'recall']);
/** The most a spoofed fix is put off her, each way (m). */
export const SPOOF_MAX_M = 20000;
export function encodeCmd({ kind, with: withId = 0, text = '', state = null, side = 1, fault = null, clear = false, angle = null, offset = null, jump = false, move = null, order = null }) {
  const m = { kind, with: withId, text: String(text).slice(0, 120) };
  // A man overboard the instructor injects: the side she falls from (−1 port, 1 starboard).
  if (kind === 'mob') m.side = side < 0 ? -1 : 1;
  if (kind === 'pilot') m.p = PILOT_ORDERS.indexOf(order);
  if (kind === 'fault') {
    m.f = fault === 'all' ? -1 : FAULT_CODES.indexOf(fault);
    m.x = clear ? 1 : 0;
    if (Number.isFinite(angle)) m.a = Math.round(Math.max(-35, Math.min(35, angle)));
    if (Array.isArray(offset) && offset.every(Number.isFinite)) m.o = offset.map((v) => Math.round(Math.max(-SPOOF_MAX_M, Math.min(SPOOF_MAX_M, v))));
    if (jump) m.j = 1;
  }
  // Her state: the host's step, her pose and motion as a trainee's snapshot row, and her telegraph.
  if (kind === 'take' && state) m.state = [state.k, ...encodePose({ ...state, status: 'underway' }, true), Number.isInteger(state.telegraph) ? state.telegraph : null];
  // The instructor has moved her (1), or put her back at a start with her run going on again (2).
  if (kind === 'take' && (move === 'move' || move === 'respawn')) m.r = move === 'respawn' ? 2 : 1;
  return m;
}

export function decodeCmd(m) {
  if (!m || typeof m !== 'object' || !CMD_KINDS.includes(m.kind) || typeof m.text !== 'string') return null;
  if ((m.kind === 'strike' || m.kind === 'verdict') && !isId(m.with)) return null;
  if (m.kind === 'mob' && m.side !== -1 && m.side !== 1) return null;
  if (m.kind === 'pilot' && !isInt(m.p, 0, PILOT_ORDERS.length - 1)) return null;
  if (m.kind === 'fault') {
    if (!isInt(m.f, -1, FAULT_CODES.length - 1) || (m.x !== 0 && m.x !== 1) || (m.f === -1 && m.x !== 1)) return null;
    if (m.a !== undefined && !isInt(m.a, -35, 35)) return null;
    if (m.o !== undefined && !(Array.isArray(m.o) && m.o.length === 2 && m.o.every((v) => isInt(v, -SPOOF_MAX_M, SPOOF_MAX_M)))) return null;
    if (m.j !== undefined && m.j !== 1) return null;
  }
  const out = { kind: m.kind, with: m.with, text: m.text.slice(0, 120).replace(/[\u0000-\u001f]/g, ' ') };
  if (m.kind === 'mob') out.side = m.side;
  if (m.kind === 'pilot') out.order = PILOT_ORDERS[m.p];
  if (m.kind === 'fault') {
    out.fault = m.f === -1 ? 'all' : FAULT_CODES[m.f];
    out.clear = m.x === 1;
    if (m.a !== undefined) out.angle = m.a;
    if (m.o !== undefined) out.offset = [m.o[0], m.o[1]];
    if (m.j === 1) out.jump = true;
  }
  if (m.kind === 'take') {
    const s = m.state;
    if (!Array.isArray(s) || s.length !== 10 || !isInt(s[0], 0, 1e9) || (s[9] !== null && !isInt(s[9], -9, 9))) return null;
    const pose = decodePose(s.slice(1, 9), true);
    if (!pose) return null;
    out.state = { k: s[0], e: pose.e, n: pose.n, heading: pose.heading, speed: pose.speed, rot: pose.rot, drift: pose.drift, telegraph: s[9] };
    if (m.r !== undefined && m.r !== 1 && m.r !== 2) return null;
    if (m.r) out.move = m.r === 2 ? 'respawn' : 'move';
  }
  return out;
}

/**
 * The host ends the exercise for every station: what it says, and the host's verdicts on the ships out
 * (`hits`: [seat, what she struck, what it says]), each station's run ending on hers, not on the end.
 */
export const encodeEnd = ({ text, hits = [] }) => ({
  text: String(text ?? '').slice(0, 120),
  ...(hits.some(([, w]) => isId(w)) ? { h: hits.filter(([, w]) => isId(w)).slice(0, MAX_SEATS).map(([seat, w, t]) => [seat, w, plain(t, 120)]) } : {})
});
export function decodeEnd(m) {
  if (!m || typeof m !== 'object' || typeof m.text !== 'string') return null;
  const out = { text: m.text.slice(0, 120).replace(/[\u0000-\u001f]/g, ' '), hits: [] };
  if (m.h !== undefined) {
    if (!Array.isArray(m.h) || m.h.length > MAX_SEATS) return null;
    for (const h of m.h) {
      if (!Array.isArray(h) || h.length !== 3 || !isInt(h[0], 0, MAX_SEATS - 1) || !isId(h[1]) || typeof h[2] !== 'string') return null;
      out.hits.push({ seat: h[0], with: h[1], text: plain(h[2], 120) });
    }
  }
  return out;
}

/** Free text from a station, as it may be shown: no control characters, at most `n` characters. */
const plain = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, n);
/** The debrief's criteria a station sends with her result: at most this many. */
export const MAX_CRITERIA = 12;
const CRIT_ID = /^[a-z][a-z0-9-]{0,23}$/;

/**
 * A station's run is over (a result of her own, or the host's verdict): its kind and what happened, and
 * for the instructor's table a summary of her debrief (`sum`): the run's time (s), distance (m), closest
 * ship (m), least under-keel clearance (m), and the criteria as judged ([id, pass, label, value], pass
 * true, false or null for not judged).
 */
/** Her result, her run's summary, and `t`: her run's end on the host's own clock (ms since the host began), when she knows it. */
export function encodeDebrief(result, sum = null, t = null, { regrades = false } = {}) {
  const m = { result: { kind: String(result.kind).slice(0, 16), text: plain(result.text, 160) } };
  if (Number.isFinite(t) && t >= 0) m.t = Math.min(WALL_MAX_MS, Math.round(t));
  // Her station grades her run again on a host's verdict that reaches her late (`verdict`, CMD_KINDS);
  // one from before (0.21.0) does not say so, and is never asked.
  if (regrades) m.g = 1;
  // Her run ended by her passage made (js/sim.js): the instructor's card complete from it.
  if (result.passage === true) m.result.p = 1;
  if (sum) {
    const num = (v, lo, hi) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v * 10) / 10)) : null);
    m.sum = {
      t: num(sum.time, 0, 1e7), d: num(sum.distance, 0, 1e7), c: num(sum.closest, 0, 1e6), u: num(sum.minUkc, -100, 1000),
      r: (sum.rows ?? []).filter((r) => CRIT_ID.test(r.id)).slice(0, MAX_CRITERIA)
        .map((r) => [r.id, r.pass === true ? 1 : r.pass === false ? 0 : null, plain(r.label, 60), plain(r.value, 80)])
    };
  }
  return m;
}
export function decodeDebrief(m) {
  const r = m && typeof m === 'object' ? m.result : null;
  if (!r || typeof r !== 'object' || typeof r.kind !== 'string' || !/^[a-z-]{1,16}$/.test(r.kind) || typeof r.text !== 'string') return null;
  if (r.p !== undefined && r.p !== 1) return null;
  if (m.t !== undefined && !isInt(m.t, 0, WALL_MAX_MS)) return null;
  if (m.g !== undefined && m.g !== 1) return null;
  const out = { result: { kind: r.kind, text: plain(r.text, 160), ...(r.p === 1 && r.kind === 'success' ? { passage: true } : {}) }, sum: null, t: m.t ?? null, regrades: m.g === 1 };
  const s = m.sum;
  if (s !== undefined) {
    const num = (v, lo, hi) => v === null || isNum(v, lo, hi);
    if (!s || typeof s !== 'object' || !num(s.t, 0, 1e7) || !num(s.d, 0, 1e7) || !num(s.c, 0, 1e6) || !num(s.u, -100, 1000)) return null;
    if (!Array.isArray(s.r) || s.r.length > MAX_CRITERIA) return null;
    const rows = [];
    for (const row of s.r) {
      if (!Array.isArray(row) || row.length !== 4 || typeof row[0] !== 'string' || !CRIT_ID.test(row[0]) || ![0, 1, null].includes(row[1])
        || typeof row[2] !== 'string' || typeof row[3] !== 'string') return null;
      rows.push({ id: row[0], pass: row[1] === null ? null : row[1] === 1, label: plain(row[2], 60), value: plain(row[3], 80) });
    }
    out.sum = { time: s.t, distance: s.d, closest: s.c, minUkc: s.u, rows };
  }
  return out;
}

/** A change of weather the instructor injects, from the host's step `k`: the set-up's ids. */
/**
 * The weather as the instructor last set it, at host step `k`; its visibility since host step `vk` (a fog
 * bank closes in from then). Sent again every few seconds: a station takes none older than she has.
 */
export const encodeWx = ({ visibility, sea, precip, k, vk = 0, regions = [] }) => ({
  visibility, sea, precip, k, vk,
  // The weather round one ship on a shared sea (js/net/regions.js): its centre to 1e-4°, radius, ids, steps.
  ...(regions.length ? { r: regions.slice(-REGION_GUIDE.max).map((x) => [Math.round(x.lat * 1e4), Math.round(x.lon * 1e4), x.nm, x.visibility, x.sea, x.precip, x.k, x.vk]) } : {})
});
const decodeRegion = (x) => {
  if (!Array.isArray(x) || x.length !== 8 || !isInt(x[0], -900000, 900000) || !isInt(x[1], -1800000, 1800000) || !isInt(x[2], 1, 200)) return null;
  if (!own(VISIBILITY, x[3]) || !own(SEA_STATES, x[4]) || !own(PRECIP, x[5]) || !isInt(x[6], 0, 1e9) || !isInt(x[7], 0, x[6])) return null;
  return { lat: x[0] / 1e4, lon: x[1] / 1e4, nm: x[2], visibility: x[3], sea: x[4], precip: x[5], k: x[6], vk: x[7] };
};
export function decodeWx(m) {
  if (!m || typeof m !== 'object' || !own(VISIBILITY, m.visibility) || !own(SEA_STATES, m.sea) || !own(PRECIP, m.precip) || !isInt(m.k, 0, 1e9)) return null;
  const vk = m.vk ?? 0;
  if (!isInt(vk, 0, m.k)) return null;
  const out = { visibility: m.visibility, sea: m.sea, precip: m.precip, k: m.k, vk };
  if (m.r === undefined) return out;
  if (!Array.isArray(m.r) || m.r.length > REGION_GUIDE.max) return null;
  out.regions = m.r.map(decodeRegion);
  return out.regions.some((x) => !x) ? null : out;
}

/** The longest VHF call (characters): the GMDSS set's MAYDAY and false-alert cancel with her name, call sign, MMSI, position and nature fit (#dsc-handset). */
export const VHF_MAX = 400;
/** A DSC call's kinds on the wire (js/gmdss/dsc.js): an alert, its self-cancel, its acknowledgement and relay, calls. */
export const DSC_WIRE = Object.freeze(['distress', 'cancel', 'ack', 'relay', 'all', 'individual']);
const DSC_CATS = Object.freeze(['distress', 'urgency', 'safety', 'routine']);
const MMSI9 = /^\d{9}$/;
const isMmsi = (v) => typeof v === 'string' && MMSI9.test(v);
/** The kinds that are distress traffic: their category is distress, and only theirs. */
const DISTRESS_KINDS = Object.freeze(['distress', 'cancel', 'ack', 'relay']);
const NATURE = /^[a-z]{2,12}$/;
/**
 * A DSC call as it goes on the wire: its kind and category, the sender's MMSI, whom it is to (`all` or an
 * MMSI), the working channel, and for an alert (or its acknowledgement and relay) the nature, the position
 * and its UTC (s of the day), `of` the ship in distress. Null when any part is not one.
 */
export function decodeDscCall(c) {
  if (!c || typeof c !== 'object' || !DSC_WIRE.includes(c.kind) || !DSC_CATS.includes(c.cat) || !isMmsi(c.mmsi)) return null;
  if (DISTRESS_KINDS.includes(c.kind) !== (c.cat === 'distress')) return null;
  if ((c.kind === 'ack' || c.kind === 'relay') && !isMmsi(c.of)) return null;
  if (c.to !== 'all' && !isMmsi(c.to)) return null;
  const out = { kind: c.kind, cat: c.cat, mmsi: c.mmsi, to: c.to };
  if (c.ch !== undefined) { if (!isInt(c.ch, 1, 88)) return null; out.ch = c.ch; }
  if (c.of !== undefined) { if (!isMmsi(c.of)) return null; out.of = c.of; }
  if (c.nat !== undefined) { if (typeof c.nat !== 'string' || !NATURE.test(c.nat)) return null; out.nat = c.nat; }
  if (c.lat !== undefined || c.lon !== undefined) {
    if (!isNum(c.lat, -90, 90) || !isNum(c.lon, -180, 180)) return null;
    out.lat = c.lat; out.lon = c.lon;
  }
  if (c.utc !== undefined) { if (!isInt(c.utc, 0, 86399)) return null; out.utc = c.utc; }
  return out;
}
const encodeDscCall = (c) => {
  const m = { kind: c.kind, cat: c.cat, mmsi: String(c.mmsi), to: String(c.to) };
  for (const k of ['ch', 'of', 'nat', 'utc']) if (c[k] !== undefined && c[k] !== null) m[k] = c[k];
  if (Number.isFinite(c.lat) && Number.isFinite(c.lon)) { m.lat = Math.round(c.lat * 1e5) / 1e5; m.lon = Math.round(c.lon * 1e5) / 1e5; }
  return m;
};
/** Where the caller's antenna is (lat, lon): who hears her is who is within VHF range. */
const decodeAt = (a) => (Array.isArray(a) && a.length === 2 && isNum(a[0], -90, 90) && isNum(a[1], -180, 180) ? [a[0], a[1]] : null);
const encodeAt = (a) => (Array.isArray(a) && Number.isFinite(a[0]) && Number.isFinite(a[1]) ? [Math.round(a[0] * 1e5) / 1e5, Math.round(a[1] * 1e5) / 1e5] : undefined);
/** A call's optional parts (the RT channel, a DSC call, the caller's position), on both of its messages. */
function radioParts(m, out) {
  // On the set's RT, or a DSC call: not both.
  if (m.ch !== undefined && m.dsc !== undefined) return null;
  if (m.ch !== undefined) { if (!isInt(m.ch, 1, 88)) return null; out.ch = m.ch; }
  if (m.dsc !== undefined) { const c = decodeDscCall(m.dsc); if (!c) return null; out.dsc = c; }
  if (m.at !== undefined) { const a = decodeAt(m.at); if (!a) return null; out.at = a; }
  return power(m, out);
}
/** The caller's power (1 or 25 W) and antenna height (m), when the call says. */
function power(m, out) {
  if (m.pw !== undefined) { if (m.pw !== 1 && m.pw !== 25) return null; out.pw = m.pw; }
  if (m.ah !== undefined) { if (!isNum(m.ah, 1, ANTENNA_MAX_M)) return null; out.ah = m.ah; }
  return out;
}
/** The highest antenna a call may say it has (m): a cruise ship's mast is some 60 m up. */
export const ANTENNA_MAX_M = 120;
/**
 * A station's VHF call, to the host: the text (the VHF window's call, or one on the GMDSS set's RT with its
 * channel `ch`), or a DSC call (`dsc`, with its text as the set logs it), and where she is (`at`).
 */
export const encodeSay = (x) => {
  const o = x && typeof x === 'object' ? x : { text: x };
  const m = { text: plain(String(o.text ?? '').trim(), VHF_MAX).trim() };
  if (o.ch !== undefined && o.ch !== null) m.ch = o.ch;
  if (o.pw !== undefined && o.pw !== null) m.pw = o.pw;
  if (o.dsc) m.dsc = encodeDscCall(o.dsc);
  const at = encodeAt(o.at);
  if (at) m.at = at;
  return m;
};
export const decodeSay = (m) => {
  if (!m || typeof m !== 'object' || typeof m.text !== 'string') return null;
  const text = plain(m.text, VHF_MAX).trim();
  return text ? radioParts(m, { text }) : null;
};
/** A VHF call as every station hears it: who called (her ship's AIS name, and seat), at the host's step `k`. */
export const encodeVhf = ({ seat, from, text, k, ch, dsc, at, pw, ah }) => ({
  seat, from: aisText(String(from ?? '')).slice(0, 20), text: plain(text, VHF_MAX), k,
  ...(ch !== undefined ? { ch } : {}), ...(dsc ? { dsc } : {}), ...(at ? { at } : {}),
  ...(pw !== undefined ? { pw } : {}), ...(Number.isFinite(ah) ? { ah: Math.round(ah * 10) / 10 } : {})
});
export function decodeVhf(m) {
  if (!m || typeof m !== 'object' || !isInt(m.seat, 0, MAX_SEATS - 1) || typeof m.from !== 'string' || typeof m.text !== 'string' || !isInt(m.k, 0, 1e9)) return null;
  const text = plain(m.text, VHF_MAX).trim();
  return text ? radioParts(m, { seat: m.seat, from: aisText(m.from).slice(0, 20), text, k: m.k }) : null;
}

/** The most base64 one block of voice may be: 100 ms of 8 kHz IMA ADPCM is 404 bytes, 540 characters. */
export const VOICE_B64_MAX = 600;
const isVoice = (a) => typeof a === 'string' && a.length >= 8 && a.length <= VOICE_B64_MAX && a.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(a);
/**
 * A block of a station's voice on her set's RT, to the host: its channel, its number in the call (`n`, from 0),
 * the speech (`a`, base64 IMA ADPCM: js/net/adpcm.js), her power; `e`: the call's last block (the key let go).
 */
export const encodeTalk = ({ ch, n, a, pw, e }) => ({ ch, n, a, pw, ...(e ? { e: 1 } : {}) });
export function decodeTalk(m) {
  // Channel 70 is DSC only: no voice on it. The last block says `e: 1`; anything else there is no block.
  if (!m || typeof m !== 'object' || !isInt(m.ch, 1, 88) || m.ch === 70 || !isInt(m.n, 0, 1e6) || !isVoice(m.a)) return null;
  if (m.e !== undefined && m.e !== 1) return null;
  return power({ pw: m.pw }, { ch: m.ch, n: m.n, a: m.a, pw: 25, e: m.e === 1 });
}
/** A block of a ship's voice as the host passes it on: who (seat, her AIS name), where, her antenna and power. */
export const encodeVoice = ({ seat, from, ch, n, a, pw, e, at, ah }) => ({
  seat, from: aisText(String(from ?? '')).slice(0, 20), ch, n, a, pw, at: encodeAt(at), ah: Math.round(ah * 10) / 10, ...(e ? { e: 1 } : {})
});
export function decodeVoice(m) {
  if (!m || typeof m !== 'object' || !isInt(m.seat, 0, MAX_SEATS - 1) || typeof m.from !== 'string') return null;
  const t = decodeTalk(m), at = decodeAt(m.at);
  if (!t || !at || !isNum(m.ah, 1, ANTENNA_MAX_M)) return null;
  return { ...t, seat: m.seat, from: aisText(m.from).slice(0, 20), at, ah: m.ah };
}

/** A rejoin key's hash: 64 hex digits (SHA-256). */
const HEX64 = /^[0-9a-f]{64}$/;
/** A rejoin key: 32 hex digits (128 bits). */
const HEX32 = /^[0-9a-f]{32}$/;

/**
 * A station asks for a seat: her ship's type, loading and name; `rejoin`, the hash of the key she will
 * keep for this exercise; and, back after a reload, `proof`: the key whose hash the host holds for her.
 */
export function encodeHello({ ship, loading, name, rejoin = null, proof = null, crew = null, pick = 0 }) {
  // `crew`: she comes aboard a ship already in the exercise as one of her crew (`name`: that ship's, or
  // any ship's for none), not as the master of a ship of her own. `pk`: her place asked again in the muster,
  // counted from 1 (a later one stands over an earlier one still on the way).
  return {
    v: NET_VERSION, ship, loading, name: aisText(String(name ?? '').slice(0, 40)), ...(rejoin ? { rejoin } : {}), ...(proof ? { proof } : {}),
    ...(CREW_ROLES.includes(crew) ? { cr: crew } : {}), ...(isInt(pick, 1, 1e6) ? { pk: pick } : {})
  };
}

/** The inverse of encodeHello: null for anything malformed, `{mismatch: true}` for another version. */
export function decodeHello(m) {
  if (!m || typeof m !== 'object') return null;
  if (m.v !== NET_VERSION) return { mismatch: true };
  if (typeof m.ship !== 'string' || !Object.hasOwn(OWN_SHIPS, m.ship)) return null;
  if (typeof m.loading !== 'string' || !Object.hasOwn(LOADINGS, m.loading)) return null;
  if (typeof m.name !== 'string' || (m.rejoin !== undefined && (typeof m.rejoin !== 'string' || !HEX64.test(m.rejoin)))) return null;
  if (m.proof !== undefined && (typeof m.proof !== 'string' || !HEX32.test(m.proof))) return null;
  if (m.cr !== undefined && !CREW_ROLES.includes(m.cr)) return null;
  if (m.pk !== undefined && !isInt(m.pk, 1, 1e6)) return null;
  return {
    ship: m.ship, loading: m.loading, name: aisText(m.name.slice(0, 40)), rejoin: m.rejoin ?? null, proof: m.proof ?? null,
    ...(m.cr !== undefined ? { crew: m.cr } : {}), ...(m.pk !== undefined ? { pick: m.pk } : {})
  };
}

/**
 * A word on one ship's bridge (js/net/crew.js): from a station on it to the host (`b3d:order`), and from the
 * host to the others on that bridge (`b3d:bridge`, with `from`, the role that said it). Kinds: `helm` (a
 * helm order, ° to starboard), `mode` (steering mode), `set` (the autopilot's set heading, °), `tiller`
 * (NFU: −1, 0 or +1) and `word` (`text`: an order or a report, said aloud on the bridge).
 */
export const ORDER_KINDS = Object.freeze(['helm', 'mode', 'set', 'tiller', 'word']);
export function encodeOrder({ kind, v = 0, text = '', from = null }) {
  const m = { k: ORDER_KINDS.indexOf(kind) };
  if (kind === 'word') m.t = plain(String(text ?? '').trim(), 120);
  else if (kind === 'mode') m.v = Math.max(0, STEER_CODES.indexOf(v));
  else m.v = Math.round(Number.isFinite(v) ? v : 0);
  if (from && (from === 'master' || CREW_ROLES.includes(from))) m.f = from;
  return m;
}
export function decodeOrder(m) {
  if (!m || typeof m !== 'object' || !isInt(m.k, 0, ORDER_KINDS.length - 1)) return null;
  const kind = ORDER_KINDS[m.k];
  const out = { kind };
  if (kind === 'word') {
    if (typeof m.t !== 'string' || !m.t.trim()) return null;
    out.text = plain(m.t.trim(), 120);
  } else if (kind === 'mode') {
    if (!isInt(m.v, 0, STEER_CODES.length - 1)) return null;
    out.v = STEER_CODES[m.v];
  } else {
    const [lo, hi] = kind === 'helm' ? [-45, 45] : kind === 'set' ? [0, 359] : [-1, 1];
    if (!isInt(m.v, lo, hi)) return null;
    out.v = m.v;
  }
  if (m.f !== undefined) {
    if (m.f !== 'master' && !CREW_ROLES.includes(m.f)) return null;
    out.from = m.f;
  }
  return out;
}

/**
 * Sound signals a bridge gives (M15e): her fog signal programme's (one prolonged, two prolonged, the bell,
 * the bell and the gong) and her whistle's, blast by blast. Nothing else comes from a bridge.
 */
export const BRIDGE_SIGNALS = Object.freeze(['P', 'S', 'PP', 'B', 'BG']);

/** A station's signal, for the host: `pattern` from her host step `k`. */
export const encodeSound = ({ pattern, k }) => ({ p: pattern, k });
export function decodeSound(m) {
  if (!m || typeof m !== 'object' || !BRIDGE_SIGNALS.includes(m.p) || !isInt(m.k, 0, 1e9)) return null;
  return { pattern: m.p, k: m.k };
}

/**
 * A bridge's signal lamp keyed on or off, for the host: `on`, when on her own clock (`w`, ms: only the
 * times between her edges count) and where it is aimed (`a`, deg true). `m` when it is the all-round light at
 * her mast (left out for the aimed lamp; an older page takes it as aimed).
 */
export const encodeLamp = ({ on, w, a, mast }) => ({ o: on ? 1 : 0, w: Math.round(w), a: Math.round(a) % 360, ...(mast ? { m: 1 } : {}) });
export function decodeLamp(m) {
  if (!m || typeof m !== 'object' || (m.o !== 0 && m.o !== 1) || !isInt(m.w, 0, 4e12) || !isInt(m.a, 0, 359)) return null;
  return { on: m.o === 1, w: m.w, a: m.a, ...(m.m === 1 ? { mast: true } : {}) };
}
/** A bridge's lamp, from the host to every station: ship `id` (a seat's). */
export const encodeBeam = ({ id, ...x }) => ({ id, ...encodeLamp(x) });
export function decodeBeam(m) {
  if (!m || typeof m !== 'object' || !isId(m.id) || seatOf(m.id) === null) return null;
  const l = decodeLamp(m);
  return l && { id: m.id, ...l };
}

/** A bridge's signal, from the host to every station: ship `id` (a seat's), `pattern` from host step `k`. */
export const encodeSig = ({ id, pattern, k }) => ({ id, p: pattern, k });
export function decodeSig(m) {
  if (!m || typeof m !== 'object' || !isId(m.id) || seatOf(m.id) === null) return null;
  const s = decodeSound(m);
  return s && { id: m.id, ...s };
}

/**
 * The On-Scene Coordinator's search assignment (#121 step 5, js/sar.js `assignSearch`): the area
 * { centre {e, n}, axis, lengthNm, widthNm }, the track spacing (m), what is searched for and the ships
 * (seat ids) in the order of their sub-areas. From her station to the host; the host sends it on to every
 * station with the OSC's id (`osc`), and a number (`no`).
 */
export const SAR_OBJECT_MAX = 24;
export const encodeSarPlan = ({ area, spacingM, object, ids, osc, no }) => {
  const m = { c: [Math.round(area.centre.e), Math.round(area.centre.n)], x: Math.round(((area.axis % 360) + 360) % 360 * 10) % 3600, l: Math.round(area.lengthNm * 1000), w: Math.round(area.widthNm * 1000), s: Math.round(spacingM), o: String(object ?? '').slice(0, SAR_OBJECT_MAX), a: [...(ids ?? [])] };
  if (osc !== undefined) m.osc = osc;
  if (no !== undefined) m.no = no;
  return m;
};
export function decodeSarPlan(m) {
  if (!m || typeof m !== 'object' || !Array.isArray(m.c) || m.c.length !== 2 || !m.c.every((v) => isInt(v, -1e8, 1e8))) return null;
  if (!isInt(m.x, 0, 3599) || !isInt(m.l, 50, 50000) || !isInt(m.w, 50, 50000) || !isInt(m.s, 50, 20000)) return null;
  if (typeof m.o !== 'string' || m.o.length > SAR_OBJECT_MAX || !/^[a-z0-9-]*$/.test(m.o)) return null;
  if (!Array.isArray(m.a) || !m.a.length || m.a.length > MAX_SEATS || !m.a.every((id) => isId(id) && seatOf(id) !== null) || new Set(m.a).size !== m.a.length) return null;
  const out = { area: { centre: { e: m.c[0], n: m.c[1] }, axis: m.x / 10, lengthNm: m.l / 1000, widthNm: m.w / 1000 }, spacingM: m.s, object: m.o, ids: [...m.a] };
  if (m.osc !== undefined) { if (!isId(m.osc) || seatOf(m.osc) === null) return null; out.osc = m.osc; }
  if (m.no !== undefined) { if (!isInt(m.no, 1, 9999)) return null; out.no = m.no; }
  return out;
}

/** A tug's master's word on her line (js/net/towline.js): pass it, or let it go. */
export const LINE_OPS = Object.freeze(['fast', 'go']);
export function encodeLine({ op }) { return { op: LINE_OPS.indexOf(op) }; }
export function decodeLine(m) {
  if (!m || typeof m !== 'object' || !isInt(m.op, 0, LINE_OPS.length - 1)) return null;
  return { op: LINE_OPS[m.op] };
}
/** Most lines one ship's word carries: her own as a tug, and the tugs on her fairleads. */
export const TOW_LINES_MAX = 4;
const TOW_FORCE_MAX = 1e8;   // N (and N·m for the moment, per 100 m)
/**
 * The host's word to one ship on the lines she has: their pull on her hull ({ X, Y, N } in N and N·m, her
 * frame) and each line (her end of it, the other ship's name, the fairlead, the tension in tonnes).
 */
export function encodeTow({ X, Y, N, lines = [] }) {
  const r = (v, k = 1) => Math.round(v / k);
  return { f: [r(X), r(Y), r(N, 100)], ls: lines.slice(0, TOW_LINES_MAX).map((l) => [l.end === 'tug' ? 0 : 1, String(l.with).slice(0, 40), l.at === 'stern' ? 1 : 0, Math.round(l.t * 10) / 10]) };
}
export function decodeTow(m) {
  if (!m || typeof m !== 'object' || !Array.isArray(m.f) || m.f.length !== 3 || !Array.isArray(m.ls) || m.ls.length > TOW_LINES_MAX) return null;
  if (!m.f.every((v) => Number.isFinite(v) && Math.abs(v) <= TOW_FORCE_MAX)) return null;
  const lines = [];
  for (const l of m.ls) {
    if (!Array.isArray(l) || l.length !== 4 || (l[0] !== 0 && l[0] !== 1) || typeof l[1] !== 'string' || l[1].length > 40 || (l[2] !== 0 && l[2] !== 1) || !Number.isFinite(l[3]) || l[3] < 0 || l[3] > 1000) return null;
    lines.push({ end: l[0] ? 'ship' : 'tug', with: l[1], at: l[2] ? 'stern' : 'bow', t: l[3] });
  }
  return { X: m.f[0], Y: m.f[1], N: m.f[2] * 100, lines };
}

// ---- The muster: ready marks, a word in the muster, the places locked ----

/** A station's ready mark in the muster (`b3d:ready`): on or taken back. */
export const encodeReady = (on) => ({ r: on ? 1 : 0 });
export const decodeReady = (m) => (m && typeof m === 'object' && (m.r === 0 || m.r === 1) ? m.r === 1 : null);

/** The longest line said in the muster (characters), and how many of the last lines are kept. */
export const CHAT_MAX = 140, CHAT_KEEP = 30;
/** Who said a line, as the host names her station. */
const CHAT_FROM_MAX = 40;
// A line is plain text: no control characters, and none of the marks that turn the text round or hide it.
const chatText = (s, n) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n).trim();

/** A line a station says in the muster (`b3d:chat`, to the host). */
export const encodeChat = (text) => ({ t: chatText(text, CHAT_MAX) });
/** Its text, or null for none (or not a line). */
export function decodeChat(m) {
  if (!m || typeof m !== 'object' || typeof m.t !== 'string' || m.t.length > 4 * CHAT_MAX) return null;
  return chatText(m.t, CHAT_MAX) || null;
}

/**
 * The muster as the host has it (`b3d:muster`, to every station): whether the places are locked (`lk`),
 * the number of the last line said (`n`), and lines (`l`: [n, who said it, what], oldest first): the new
 * one, or the last CHAT_KEEP to a station that missed some. A station that has not every line up to `n`
 * (of the last CHAT_KEEP) asks for them again.
 */
export function encodeMuster({ locked = false, n = 0, lines = null }) {
  const m = { lk: locked ? 1 : 0, n };
  if (lines) m.l = lines.slice(-CHAT_KEEP).map((x) => [x.n, chatText(x.from, CHAT_FROM_MAX), chatText(x.text, CHAT_MAX)]);
  return m;
}
export function decodeMuster(m) {
  if (!m || typeof m !== 'object' || (m.lk !== 0 && m.lk !== 1) || !isInt(m.n, 0, 1e9)) return null;
  const out = { locked: m.lk === 1, n: m.n, lines: [] };
  if (m.l === undefined) return out;
  if (!Array.isArray(m.l) || m.l.length > CHAT_KEEP) return null;
  let last = 0;
  for (const x of m.l) {
    if (!Array.isArray(x) || x.length !== 3 || !isInt(x[0], last + 1, m.n) || typeof x[1] !== 'string' || typeof x[2] !== 'string') return null;
    if (x[1].length > 4 * CHAT_FROM_MAX || x[2].length > 4 * CHAT_MAX) return null;
    const text = chatText(x[2], CHAT_MAX);
    if (!text) return null;
    out.lines.push({ n: x[0], from: chatText(x[1], CHAT_FROM_MAX) || 'A station', text });
    last = x[0];
  }
  return out;
}
