// The wire's frame (M3). On a shared sea whose frame moves with each ship (the Mediterranean,
// js/rebase.js) every station keeps a frame of its own, near its own ship: a position on the wire is in
// none of them. It is metres east and north in the room's frame instead, the one the exercise opened in
// and kept for its whole life (the set-up's `fr`). Every frame is linear in latitude and longitude
// (js/chart/geo.js), so the map between the room's and a station's is exact however far apart they are:
// a position on the wire is a latitude and longitude, scaled.
//
// Where the frame never moves (every other area) the room's frame is the station's: nothing is mapped.
import { createProjection, frameShift } from '../chart/geo.js';

/** The furthest latitude and longitude (deg) a room's frame may have its origin at (js/rebase.js). */
const MAX_LAT = 80, MAX_LON = 540;

/** Whether `fr` is a room's frame as the set-up carries it: [lat0, lon0] in degrees. */
export const isRoomFrame = (fr) => Array.isArray(fr) && fr.length === 2 &&
  Number.isFinite(fr[0]) && Math.abs(fr[0]) <= MAX_LAT && Number.isFinite(fr[1]) && Math.abs(fr[1]) <= MAX_LON;

/**
 * The map between a station's frame and the wire's. `room`: the room's projection (null where the
 * frame never moves). Call `follow` with the station's projection whenever it moves; `out` takes a
 * position (an object with `e`, `n` and maybe a `drift` velocity pair) to the wire, `in` from it. Both
 * return a new object when anything is mapped, and the one given when nothing is.
 */
export function createWireFrame(room = null) {
  let toWire = null, toLocal = null, local = room;
  const map = (T, p) => {
    if (!T || !p) return p;
    const out = { ...p, e: T.e(p.e), n: T.n(p.n) };
    if (Array.isArray(p.drift)) out.drift = [p.drift[0] * T.sx, p.drift[1] * T.sy];
    return out;
  };
  return {
    /** The room's projection (null where the frame never moves). */
    get room() { return room; },
    /** The set-up's form of it: [lat0, lon0], or undefined. */
    get fr() { return room ? [room.lat0, room.lon0] : undefined; },
    /** Whether the stations' frames move on this sea. */
    get moves() { return !!room; },
    /** The station's frame now. */
    get local() { return local; },
    /** The station's frame has moved to `projection` (its first one too). */
    follow(projection) {
      if (!room || !projection) return;
      local = projection;
      const same = projection.lat0 === room.lat0 && projection.lon0 === room.lon0;
      toWire = same ? null : frameShift(projection, room);
      toLocal = same ? null : frameShift(room, projection);
    },
    out: (p) => map(toWire, p),
    in: (p) => map(toLocal, p)
  };
}

/**
 * A shared sea's station: her chart moved to where her run begins (her seat's start, or the ship she
 * takes over under way), its tiles fetched, before her session is made. Without it the chart is the
 * voyage start's, perhaps hundreds of miles off, and the physics would have only the overview round her
 * until her first frame's tiles came. `net`: the station's start (js/net/session.js); nothing elsewhere.
 */
export async function chartAt(area, net) {
  const at = net?.frame?.moves && typeof area?.moveTo === 'function' ? net.at?.() : null;
  if (!at || !Number.isFinite(at.e) || !Number.isFinite(at.n)) return;
  const [lat, lon] = net.frame.room.toLatLon(at.e, at.n);
  await area.moveTo(lat, lon);
}

/** The station's wire frame from a set-up's `fr` (none for a sea whose frame never moves). */
export const wireFrameFrom = (fr) => createWireFrame(isRoomFrame(fr) ? createProjection(fr[0], fr[1]) : null);
