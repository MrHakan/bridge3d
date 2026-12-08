// The host's seats (M15): who steers which ship. A seat is a trainee's (`human`), kept going by the host
// after its trainee dropped (`bot`), or finished (`out`). Seat ids on the wire are −10 − seat.
import { mulberry32 } from '../colreg/sim-core.js';
import { aisText } from '../ais.js';
import { MAX_SEATS, seatId } from './codec.js';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * @param {{seed:number, mid?:number, max?:number}} opts `mid`: the area's maritime identification digits
 *   (the trainees' ships are under the local flag).
 */
export function createSeats({ seed, mid = 271, max = MAX_SEATS }) {
  const rng = mulberry32((seed ^ 0x5ea75) >>> 0);
  const seats = [];
  const used = { mmsi: new Set(), call: new Set(), name: new Set() };

  function identity(seat, wanted) {
    let mmsi;
    do mmsi = mid * 1e6 + Math.floor(rng() * 1e6); while (used.mmsi.has(mmsi));
    let call;
    do call = `TC${LETTERS[Math.floor(rng() * 26)]}${LETTERS[Math.floor(rng() * 26)]}${Math.floor(rng() * 10)}`; while (used.call.has(call));
    let name = aisText(wanted || '') || `TRAINEE ${seat + 1}`;
    for (let n = 2; used.name.has(name); n++) name = `${aisText(wanted || `TRAINEE ${seat + 1}`, 17)} ${n}`;
    used.mmsi.add(mmsi); used.call.add(call); used.name.add(name);
    return { mmsi, call, name };
  }

  const api = {
    list: seats,
    get(seat) { return seats[seat] ?? null; },
    byPeer(peer) { return seats.find((x) => x.peer === peer && x.state !== 'free') ?? null; },
    byId(id) { return seats.find((x) => x.id === id) ?? null; },
    /**
     * Seats a peer: her own seat again if she has one, else a free seat. Returns the seat, or null when
     * the exercise is full. `ship` and `loading` are the set-up's ids; `name` her ship's name.
     */
    claim(peer, { ship = 'container', loading = 'loaded', name = '', rejoinHash = null } = {}, role = 'ship') {
      const mine = api.byPeer(peer);
      if (mine) return mine;
      // A seat left in the muster is free again, under a new identity.
      const free = seats.find((x) => x.state === 'free');
      if (!free && seats.length >= max) return null;
      const seat = free ? free.seat : seats.length;
      const s = { seat, id: seatId(seat), peer, role, ship, loading, state: 'human', rejoinHash, ...identity(seat, name) };
      seats[seat] = s;
      return s;
    },
    /** A trainee leaves the muster, before the exercise: her seat is free for the next. */
    leave(peer) {
      const s = api.byPeer(peer);
      if (!s) return null;
      for (const k of ['mmsi', 'call', 'name']) used[k].delete(s[k]);
      s.state = 'free';
      s.peer = null;
      return s;
    },
    /** Her trainee has gone: the host keeps the ship going. */
    release(peer) {
      const s = api.byPeer(peer);
      if (!s || s.state !== 'human') return null;
      s.state = 'bot';
      s.peer = null;
      return s;
    },
    /**
     * A trainee back after a reload: the seat whose rejoin hash she proves (`hash` of the key she kept)
     * is hers again. Returns the seat, or null.
     */
    rejoin(peer, hash, nextHash) {
      const s = seats.find((x) => x.state === 'bot' && x.rejoinHash && x.rejoinHash === hash);
      if (!s) return null;
      s.peer = peer;
      s.state = 'human';
      s.rejoinHash = nextHash ?? null;
      return s;
    },
    /** The seat's run is over (a collision, grounding or the like): her ship stays where she is. */
    out(seat) { const s = seats[seat]; if (s) s.state = 'out'; return s ?? null; },
    /** What every station is told of the seats (no peers, no rejoin hashes). */
    public() {
      return seats.filter((s) => s.state !== 'free').map((s) => ({
        seat: s.seat, id: s.id, role: s.role, ship: s.ship, loading: s.loading, name: s.name, mmsi: s.mmsi, call: s.call, state: s.state,
        ...(s.start ? { start: s.start } : {})
      }));
    }
  };
  return api;
}
