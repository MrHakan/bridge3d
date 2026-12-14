// A station's mirror of the host's traffic (M15): the ships the host runs (the traffic and the other
// trainees' ships) as the station's own session sees them. It has the traffic's shape (`ships`, `step`,
// `byId`, `time`), so AIS, radar, ARPA, the 3D view and the encounter log work on it unchanged.
//
// Between snapshots each ship is dead-reckoned from her last fix at her speed and rate of turn; a new
// fix is blended in over BLEND_S, so a correction never jumps her across the screen; a fix more than
// JUMP_M away (an instructor's target moved) is taken at once, so she never sweeps past anyone.
import { colregEntryId } from '../colreg/sim-core.js';
import { norm360 } from '../colreg/navigation.js';

const RAD = Math.PI / 180;

/** Seconds over which a ship's drawn pose eases onto a new fix. */
export const BLEND_S = 0.5;
/** A fix further than this (m) from where she is drawn is taken at once: the instructor moved her. */
export const JUMP_M = 200;
/** A ship the snapshots have not named for this long (host seconds) is dropped. */
export const STALE_S = 20;

/**
 * @param {object} opts
 * @param {number|null} [opts.selfId] this station's own seat id, never mirrored
 * @param {(p: {e: number, n: number}, drawn: boolean) => boolean} [opts.near] whether a traffic vessel at
 *   `p` is the station's to draw (`drawn`: she is drawn now): one that is not is kept, named and unplaced,
 *   until a snapshot puts her near. The trainees' ships are always drawn.
 */
/** Ships gone from her traffic kept, as she last had them (`departed`). */
const GONE_KEPT = 32;

export function createRemoteTraffic({ selfId = null, near = null } = {}) {
  const ships = [];
  const byId = new Map();
  const gone = new Map();
  let time = 0;
  let rev = -1;

  function place(ship, fix) {
    ship.e = fix.e; ship.n = fix.n; ship.heading = fix.heading; ship.speed = fix.speed;
    ship.rot = fix.rot ?? 0; ship.drift = fix.drift ?? [0, 0];
    setStatus(ship, fix.status);
  }

  function setStatus(ship, status) {
    if (!status || ship.status === status) return;
    ship.status = status;
    ship.entryId = entryOf(ship, status);
  }

  /** Her lights' entry: the host's own (a drift-netter lying to her nets) while she keeps that status. */
  const entryOf = (ship, status) =>
    (ship.fixedEntry?.status === status ? ship.fixedEntry.entryId : colregEntryId(ship.spec, status));

  /** Where a ship's last fix puts her at station time `t`. */
  function reckon(ship, t) {
    const f = ship.fix;
    const dt = Math.max(0, Math.min(10, t - f.t));
    const rot = f.rot ?? 0;
    // Along the arc she is turning on: heading at mid-interval is a good enough chord.
    const hMid = (f.heading + rot * dt / 2) * RAD;
    const de = f.drift?.[0] ?? 0, dn = f.drift?.[1] ?? 0;
    return {
      e: f.e + (Math.sin(hMid) * f.speed + de) * dt,
      n: f.n + (Math.cos(hMid) * f.speed + dn) * dt,
      heading: norm360(f.heading + rot * dt)
    };
  }

  /** Her fix at station time `t`: the pose fields only. */
  const fixOf = (p, t) => ({ t, e: p.e, n: p.n, heading: p.heading, speed: p.speed, rot: p.rot ?? 0, drift: p.drift ?? [0, 0], status: p.status });

  function addShip(ship) {
    if (ship.id === selfId || byId.has(ship.id)) return;
    gone.delete(ship.id);
    ship.entryId = entryOf(ship, ship.status);
    ship.seen = time;
    byId.set(ship.id, ship);
    // A ship with no position yet waits for the first snapshot that places her.
    if (ship.placed) {
      ship.fix = fixOf(ship, time);
      ships.push(ship);
    }
  }

  function removeShip(id) {
    const ship = byId.get(id);
    if (!ship) return;
    byId.delete(id);
    ship.alive = false;
    gone.set(id, ship);
    if (gone.size > GONE_KEPT) gone.delete(gone.keys().next().value);
    const i = ships.indexOf(ship);
    if (i >= 0) ships.splice(i, 1);
  }

  return {
    ships,
    get time() { return time; },
    get rev() { return rev; },
    byId: (id) => byId.get(id),
    /** A ship gone from her traffic (the latest GONE_KEPT), as she last had her: a host's verdict may name her. */
    departed: (id) => gone.get(id),
    /**
     * A ships message (decoded). Returns false when a revision was missed: the station then asks for
     * the whole list.
     */
    applyShips(msg) {
      if (msg.full) {
        if (msg.r < rev) return true;   // an older list, overtaken by what came since
        for (const id of [...byId.keys()]) if (!msg.add.some((s) => s.id === id)) removeShip(id);
        for (const s of msg.add) {
          const cur = byId.get(s.id);
          // A ship already known keeps her motion; only her particulars are refreshed.
          if (cur) { cur.spec = s.spec; cur.ais = s.ais; cur.mode = s.mode; if (s.placed) { place(cur, s); cur.fix = fixOf(s, time); } }
          else addShip(s);
        }
        rev = msg.r;
        return true;
      }
      if (msg.r !== rev + 1) return msg.r <= rev;
      for (const id of msg.del) removeShip(id);
      for (const s of msg.add) addShip(s);
      rev = msg.r;
      return true;
    },
    /**
     * A snapshot (decoded) of the host's time `t`, in station time (net/clock.js `local`). Returns the
     * ids it names that this mirror does not know yet (the station asks for the list).
     */
    applySnap(snap, t) {
      const unknown = [];
      const people = snap.humans.length;
      for (const [i, row] of [...snap.humans, ...snap.ai].entries()) {
        if (row.id === selfId) continue;
        const ship = byId.get(row.id);
        if (!ship) { unknown.push(row.id); continue; }
        ship.seen = t;
        const fix = fixOf(row, t);
        const drawn = ships.includes(ship);
        // Traffic far from her: named (so kept), not drawn; one drawn that has gone far is let go.
        if (i >= people && near && !near(row, drawn)) {
          if (drawn) { ships.splice(ships.indexOf(ship), 1); ship.blend = null; }
          continue;
        }
        if (!drawn) {
          ship.fix = fix;
          place(ship, fix);
          ship.blend = null;
          ships.push(ship);
          continue;
        }
        // Ease from where she is drawn now onto where the new fix puts her now.
        const was = { e: ship.e, n: ship.n, heading: ship.heading };
        ship.fix = fix;
        const now = reckon(ship, time);
        if (Math.hypot(was.e - now.e, was.n - now.n) > JUMP_M) {
          ship.blend = null;
          ship.e = now.e; ship.n = now.n; ship.heading = norm360(now.heading);
        } else ship.blend = { t: time, de: was.e - now.e, dn: was.n - now.n, dh: ((was.heading - now.heading + 540) % 360) - 180 };
        ship.speed = fix.speed; ship.rot = fix.rot ?? 0; ship.drift = fix.drift ?? [0, 0];
        setStatus(ship, fix.status);
      }
      // Moving ships no longer in the snapshots (or listed and never placed by one): gone from the host's
      // traffic without a word.
      for (const ship of [...byId.values()]) {
        if (ship.mode !== 'anchored' && ship.mode !== 'moored' && t - ship.seen > STALE_S) removeShip(ship.id);
      }
      return unknown;
    },
    /** Station time follows the host's (net/clock.js); the ships move on their last fixes. */
    step(dt) {
      time += dt;
      for (const ship of ships) {
        if (!ship.fix || ship.mode === 'anchored' || ship.mode === 'moored') continue;
        const p = reckon(ship, time);
        const b = ship.blend;
        const k = b ? Math.max(0, 1 - (time - b.t) / BLEND_S) : 0;
        if (b && k === 0) ship.blend = null;
        ship.e = p.e + (b ? b.de * k : 0);
        ship.n = p.n + (b ? b.dn * k : 0);
        ship.heading = norm360(p.heading + (b ? b.dh * k : 0));
      }
    },
    /** Whether a snapshot (its traffic-list revision `r`) says a list message went missing. */
    missed: (snap) => snap.r > rev
  };
}
