// The host's seats (M15): who steers which ship. A seat is a trainee's (`human`), kept going by the host
// after its trainee dropped (`bot`), or finished (`out`). Seat ids on the wire are −10 − seat.
import { mulberry32 } from '../colreg/sim-core.js';
import { aisText } from '../ais.js';
import { MAX_SEATS, seatId } from './codec.js';

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
/** A trainee who dropped keeps her ship this long (s) before a newcomer to a full exercise may take it. */
export const SEAT_RESERVE_S = 120;

/**
 * @param {{seed:number, mid?:number, max?:number, now?:() => number, reserveS?:number}} opts `mid`: the area's
 *   maritime identification digits (the trainees' ships are under the local flag). `reserveS`: how long
 *   (s of `now`, the host's clock) a dropped trainee's ship waits for her before a newcomer may take it.
 */
export function createSeats({ seed, mid = 271, max = MAX_SEATS, now = () => 0, reserveS = 0 }) {
  const rng = mulberry32((seed ^ 0x5ea75) >>> 0);
  const seats = [];
  const used = { mmsi: new Set(), call: new Set(), name: new Set() };
  const barred = new Set();   // peers the referee took off their ship
  const barredHashes = new Set();   // and the rejoin hashes they held: a reload does not get round it
  // Peers and rejoin hashes the instructor sent out of the exercise in the muster: peer → { text, hash },
  // hash → text (a peer found out by her hash keeps it, so letting the hash back lets her back too).
  const sentOut = new Map(), sentOutHashes = new Map();
  let botClock = 0;

  /** A trainee takes the seat's ship (her own back, or one the host was steering). */
  function take(s, peer, rejoinHash) {
    s.peer = peer;
    s.state = 'human';
    s.lastPeer = null;
    s.rejoinHash = rejoinHash ?? null;
    s.takes = (s.takes ?? 0) + 1;
    return s;
  }

  /** A ship the host steers that a newcomer may take: none whose trainee may still come back for her. */
  const takeable = (x) => x.state === 'bot' && (!(x.lastPeer != null || x.rejoinHash) || now() - (x.botAt ?? -Infinity) >= reserveS);

  function identity(seat, wanted) {
    let mmsi;
    do mmsi = mid * 1e6 + Math.floor(rng() * 1e6); while (used.mmsi.has(mmsi));
    let call;
    do call = `TC${LETTERS[Math.floor(rng() * 26)]}${LETTERS[Math.floor(rng() * 26)]}${Math.floor(rng() * 10)}`; while (used.call.has(call));
    const name = nameFor(seat, wanted);
    used.mmsi.add(mmsi); used.call.add(call); used.name.add(name);
    return { mmsi, call, name };
  }
  /** Her ship's name as she wants it, made one of a kind (a number after it). */
  function nameFor(seat, wanted) {
    let name = aisText(wanted || '') || `TRAINEE ${seat + 1}`;
    for (let n = 2; used.name.has(name); n++) name = `${aisText(wanted || `TRAINEE ${seat + 1}`, 17)} ${n}`;
    return name;
  }

  const api = {
    list: seats,
    get(seat) { return seats[seat] ?? null; },
    byPeer(peer) { return peer == null ? null : seats.find((x) => x.peer === peer && x.state !== 'free') ?? null; },
    byId(id) { return seats.find((x) => x.id === id) ?? null; },
    /** Whether the referee took this peer off her ship (she gets no other), or the instructor sent her out. */
    barred: (peer) => barred.has(peer) || sentOut.has(peer),
    /**
     * In the muster the instructor sends a station out of the exercise: her link (`peer`) and the rejoin
     * hash she holds (`hash`, a reload's proof of it) get no place in it until he lets her back (`letBack`).
     * `text`: what she is told when she comes back.
     */
    sendOut(peer, hash, text) {
      if (peer != null) sentOut.set(peer, { text, hash: hash ?? null });
      if (hash) sentOutHashes.set(hash, text);
    },
    letBack(peer, hash) {
      sentOut.delete(peer);
      if (!hash) return;
      sentOutHashes.delete(hash);
      for (const [p, x] of sentOut) if (x.hash === hash) sentOut.delete(p);
    },
    /** What a station sent out is told (her link's, or the rejoin hash `hash` she proves), or null. */
    whyOut(peer, hash = null) { return sentOut.get(peer)?.text ?? (hash ? sentOutHashes.get(hash) : undefined) ?? null; },
    /** Whether any rejoin hash is sent out: a station that proves one is checked before she has a place. */
    get anySentOut() { return sentOutHashes.size > 0; },
    /**
     * Seats a peer. In order: her seat if she has one; the seat she dropped from, when the same link
     * comes back; a free seat; and in a full exercise the ship the host has steered longest (once her
     * own trainee's `reserveS` to come back for her is up). Returns the
     * seat (its `takes` counts the times a trainee took a ship already under way), or null when full.
     * `ship` and `loading` are the set-up's ids; `name` her ship's name.
     */
    claim(peer, { ship = 'container', loading = 'loaded', name = '', rejoinHash = null } = {}, role = 'ship') {
      if (peer == null || api.barred(peer)) return null;
      const mine = api.byPeer(peer);
      if (mine) return mine;
      const back = seats.find((x) => x.state === 'bot' && x.lastPeer === peer);
      if (back) return take(back, peer, rejoinHash ?? back.rejoinHash);
      // A seat left in the muster is free again, under a new identity.
      const free = seats.find((x) => x.state === 'free');
      if (!free && seats.length >= max) {
        const bot = seats.filter(takeable).sort((a, b) => a.botSince - b.botSince)[0];
        return bot ? take(bot, peer, rejoinHash) : null;
      }
      const seat = free ? free.seat : seats.length;
      const s = { seat, id: seatId(seat), peer, role, ship, loading, state: 'human', rejoinHash, ...identity(seat, name) };
      seats[seat] = s;
      return s;
    },
    /**
     * The seats a newcomer could not have now, of `max`: the people's, and the ships kept for a trainee
     * who may come back or out of the exercise. What the open lobby list shows taken.
     */
    taken() {
      const open = (max - seats.length) + seats.filter((x) => x.state === 'free' || takeable(x)).length;
      return Math.max(0, max - open);
    },
    /**
     * In the muster: her ship changed, its type, loading or name (her MMSI and call sign kept). `ship` and
     * `loading` the set-up's ids.
     */
    update(s, { ship = s.ship, loading = s.loading, name = '' } = {}) {
      used.name.delete(s.name);
      s.ship = ship;
      s.loading = loading;
      s.name = nameFor(s.seat, name);
      used.name.add(s.name);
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
    /**
     * Her trainee has gone (or, `refused`, the referee took her off): the host keeps the ship going.
     * A trainee who dropped gets her seat back on the same link; one refused gets none.
     */
    release(peer, { refused = false } = {}) {
      const s = api.byPeer(peer);
      if (!s || s.state !== 'human') return null;
      s.state = 'bot';
      s.lastPeer = refused ? null : peer;
      if (refused) { barred.add(peer); if (s.rejoinHash) barredHashes.add(s.rejoinHash); s.rejoinHash = null; }
      s.peer = null;
      s.botSince = ++botClock;
      s.botAt = now();
      return s;
    },
    /**
     * A trainee back after a reload: the seat whose rejoin hash she proves (`hash` of the key she kept)
     * is hers again, whether the host steers it by now or her old link has not yet gone quiet; she keeps
     * `nextHash` for the next time. Returns the seat (one that is out stays out, and is not hers to
     * take), or null.
     */
    rejoin(peer, hash, nextHash) {
      if (peer == null || api.barred(peer) || !hash) return null;
      if (barredHashes.has(hash)) { barred.add(peer); return null; }
      if (sentOutHashes.has(hash)) { sentOut.set(peer, { text: sentOutHashes.get(hash), hash }); return null; }
      const s = seats.find((x) => x.state !== 'free' && x.rejoinHash && x.rejoinHash === hash);
      if (!s || s.state === 'out') return s ?? null;
      return take(s, peer, nextHash);
    },
    /** The seat's run is over (a collision, grounding or the like): her ship stays where she is. */
    out(seat) { const s = seats[seat]; if (s) s.state = 'out'; return s ?? null; },
    /**
     * A link the host took for gone, back: the seat it kept for her (the host steering it, or out since),
     * hers again (one steered by the host is hers to take, unless `steered` is false; one out stays out).
     * Null if none.
     */
    reclaim(peer, { steered = true } = {}) {
      if (peer == null || api.barred(peer) || api.byPeer(peer)) return null;
      const s = seats.find((x) => (x.state === 'bot' || x.state === 'out') && x.lastPeer === peer);
      if (!s) return null;
      if (s.state === 'bot') return steered ? take(s, peer, s.rejoinHash) : null;
      s.peer = peer;
      s.lastPeer = null;
      return s;
    },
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
