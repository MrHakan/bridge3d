// A multiplayer exercise over the site's netplay (M15): the host's side (the muster, the world, the
// referee and what it sends) and a ship's station's side (its seat, the mirror of the traffic, the
// clock and its reports). Both take a netplay Session (`link`: on, send, sendToHost, id, hostId,
// transport) and never touch the page; js/main.js shows what they say.
import { STEP, WARPS, VISIBILITY, PRECIP, SEA_STATES, RESPAWN_KINDS, airDraught } from '../sim.js';
import { createVisibility } from '../fog.js';
import { loadingCondition, keelClearance, RHO_SW } from '../keel.js';
import { KN, mulberry32 } from '../colreg/sim-core.js';
import {
  MSG, encodeSetup, decodeSetup, encodeSeats, decodeSeats, encodeHello, decodeHello, encodeReq, decodeReq,
  encodeCmd, decodeCmd, PILOT_ORDERS, decodeOwn, encodeOwn, ownFlags, FAULT_CODES, decodeSnap, decodeShips, encodeEnd, decodeEnd, encodeDebrief, decodeDebrief, WARP_FACTORS,
  encodeWx, decodeWx, encodeWarp, decodeWarp, encodeWarpState, encodeSay, decodeSay, encodeVhf, decodeVhf, SETUP_CHOICES,
  encodeSound, decodeSound, encodeSig, decodeSig, BRIDGE_SIGNALS, seatId, seatOf as shipSeat, SEES_MAX_NM, MAX_SEATS, WALL_MAX_MS,
  encodeTalk, decodeTalk, encodeVoice, decodeVoice, encodeLamp, decodeLamp, encodeBeam, decodeBeam, encodeOrder, decodeOrder,
  encodeSarPlan, decodeSarPlan, LINE_OPS, encodeLine, decodeLine, encodeTow, decodeTow, CREW_ROLES,
  decodeReady, encodeReady, encodeChat, decodeChat, encodeMuster, decodeMuster, CHAT_KEEP
} from './codec.js';
import { createTowlines, TOWLINE_GUIDE, LINE_TEXT } from './towline.js';
import { crewMay, CREW_TEXT } from './crew.js';

/** A role with its article: a helmsman, an officer of the watch. */
const an = (w) => `${/^[aeiou]/i.test(w) ? 'an' : 'a'} ${w}`;
import { createSeats, SEAT_RESERVE_S } from './seats.js';
import { createWorld, seatSpecSeed } from './world.js';
import { createWireFrame, wireFrameFrom } from './frame.js';
import { createRemoteTraffic } from './mirror.js';
import { BUBBLE_GUIDE } from './bubbles.js';
import { createClock, LEAD_S } from './clock.js';
import { createWarpVote, warpStop, WARP_TEXT } from './warp.js';
import { weatherAt, addRegion, REGION_GUIDE } from './regions.js';
import { vtsSite, VTS_AERIAL_M } from './vts-seat.js';

/** How often (Hz) the host sends the snapshot and a station its own ship: direct links, and the relays. */
export const RATES = Object.freeze({ direct: { snap: 4, own: 4 }, relays: { snap: 2, own: 1 } });
/**
 * A snapshot's budget on the relays (its JSON's length) on a sea whose frame moves, where six bubbles of
 * traffic could be hundreds of miles apart: 2 KiB at RATES.relays.snap is 4 KiB/s (js/net/world.js).
 */
export const RELAY_SNAP_BYTES = 2048;
/** The fastest a station asks again for the traffic list or the set-up (s). */
export const REQ_GAP_S = 2;
/** How often a station without a seat says hello again (s). */
export const HELLO_GAP_S = 1.5;
/**
 * Every this many unanswered hellos a station without a seat says hello on the link (netplay) too:
 * a host's netplay that let her go (its silence watch, a tab busy too long) hears her no more.
 */
const RELINK_HELLOS = 3;
/**
 * In any phase (the run too), a station that the host's netplay roster no longer lists says hello on
 * the link again, at most this often (s).
 */
export const RELINK_S = HELLO_GAP_S * RELINK_HELLOS;
/** The host answers a station's request for the whole list at most this often (s). */
const FULL_GAP_S = 2;
/**
 * A trainee's station that has said nothing for this long (real seconds) in the exercise is taken for
 * gone: netplay says so only once, and not at all for a link it already took for gone. A ship just
 * handed to a station waits longer for her first report (her chart loads first).
 */
export const QUIET_S = 8, FIRST_REPORT_S = 90;
/**
 * In the muster the host tells every station how it stands (the places locked or not, the last line said)
 * this often (s): one lost on the relays is made good, and a station missing a line asks for it.
 */
export const MUSTER_GAP_S = 5;
/** A station's lines in the muster: this many at once, then one each CHAT_GAP_S (s). */
export const CHAT_BURST = 3, CHAT_GAP_S = 1.5;
/** A station's ready mark not yet on the roster is sent again this often (s), for at most READY_TRY_S. */
const READY_GAP_S = 1.5, READY_TRY_S = 15;
/** What a station the instructor sends out of the exercise is told (and again, if she comes back). */
export const OUT_TEXT = 'The instructor has taken you out of this exercise.';
/** The place the instructor locked in the muster: what a station that asks for another is told. */
export const LOCKED_TEXT = 'The instructor has locked the places: yours stays as it is.';
/** The most characters of the exercise's name the site's open lobby list shows. */
const LIST_NAME_MAX = 16;
/** The take again, to a station whose reports show she never had it: no more often than this (s). */
const RETAKE_GAP_S = 2;
/** A station's result again, until the host's roster says it has it: first after this (s), each gap twice the last up to the most. */
const DEBRIEF_GAP_S = 3, DEBRIEF_MAX_GAP_S = 24;
/**
 * A station's VHF calls: her page takes no more than one in VHF_GAP_MS; the host, one in HOST_VHF_GAP_MS
 * (shorter: the two clocks and the link's jitter differ).
 */
export const VHF_GAP_MS = 1000, HOST_VHF_GAP_MS = 700;
/** A station's DSC calls the host takes at once (then one each HOST_VHF_GAP_MS). */
export const DSC_BURST = 4;
/**
 * VHF voice: a channel is one ship's while she talks and VOICE_HOLD_MS after her last block (one set at a
 * time on a channel: the host passes on the first and not one that comes in over her); a station's blocks
 * by a budget (VOICE_BURST, one more each VOICE_GAP_MS: some 12 a second, a block being 100 ms). One ship
 * talks on one channel at a time, for VOICE_MAX_MS at most; then she is off the air VOICE_REST_MS, so a
 * set that never lets go (or a station made to) cannot keep a channel from the others.
 */
export const VOICE_HOLD_MS = 700, VOICE_BURST = 20, VOICE_GAP_MS = 80, VOICE_MAX_MS = 60000, VOICE_REST_MS = 2000;
/** The weather again to every station this often (s), and the end to a station still running this often (ms). */
const WX_GAP_S = 5, END_GAP_MS = 1000;
/** A station's offset to the host's clock: the quickest snapshot of the last this long (ms). */
const OFF_WINDOW_MS = 30000;
/** A station's ask for real time: sent again every SLOW_GAP_S until the host says it is heard, for SLOW_ASK_S at most. */
const SLOW_GAP_S = 1, SLOW_ASK_S = 10;
/** Hellos from peers netplay has not seated (yet) the host keeps for when it does, at most this many. */
const OFF_LINK_MAX = 32;
/** A man overboard again to her station every MOB_GAP_S until her reports show it, for at most MOB_TRY_S (s). */
const MOB_GAP_S = 1, MOB_TRY_S = 30;
const END_TEXT = 'The instructor has ended the exercise.';
/**
 * A bridge's sound signals (M15e), as the host passes them on: a burst of SOUND_BURST, then one each
 * SOUND_GAP_MS; and only from within SOUND_WINDOW_S of the host's time (a whistle's blasts queue a little ahead).
 */
export const SOUND_BURST = 8, SOUND_GAP_MS = 1500, SOUND_WINDOW_S = 20;
/**
 * A bridge's signal lamp edges, as the host passes them on: a burst of LAMP_BURST, then one each LAMP_GAP_MS
 * (Morse at 12 words a minute is some 8 a second at most). A lamp put out always goes.
 */
export const LAMP_BURST = 60, LAMP_GAP_MS = 100;
/** An On-Scene Coordinator's search assignments: one every this long (ms) a bridge. */
export const SAR_GAP_MS = 2000;
/** A station reports an order at once, but not more often than this (s). */
const ORDER_GAP_S = 0.2;
/** How often the host passes its own ship's state to her crew (s): a trainee master's goes on with each report. */
export const CREW_GAP_S = 0.25;
/** How long a helmsman's own wheel stands over her master's reports (ms): his station has her order by then. */
export const CREW_HOLD_MS = 1500;
/**
 * The longest a helmsman's wheel, moved and not yet seen on her own frame, stands over his reports (ms).
 * Normally her next frame sees it at once (`wheelMoved`); this only bounds a page that stops drawing.
 */
export const CREW_MOVED_MS = 10000;
/** The fastest time warp of an exercise: on a direct link, and through the relays. */
export const MAX_WARP = Object.freeze({ direct: 8, relays: 4 });
/** How long a station waits for a host gone quiet before her run is over (s). */
export const HOST_GONE_S = 30;
/** A gap between a station's frames this long (ms) is her own page stalled (asleep), not the host's silence. */
const STALL_MS = 10000;

/**
 * Whether a link goes through relays (fewer messages a second): anything but a direct connection or
 * two tabs of one browser. Netplay's automatic link says which road it is on now.
 */
export const onRelays = (link) => !['peer', 'local'].includes(link?.transport?.kind);
/** VHF voice goes on a direct link only: a relay's rate limits and its second or two of delay would break it up. */
export const voiceOn = (link) => !onRelays(link);
const rates = (link) => (onRelays(link) ? RATES.relays : RATES.direct);
const warpCode = (i) => (WARP_FACTORS.includes(WARPS[i]) ? WARPS[i] : 1);
/** The highest time warp (an index of WARPS) the host may set on this link. */
export function maxWarpIndex(link) {
  const lim = onRelays(link) ? MAX_WARP.relays : MAX_WARP.direct;
  let i = 0;
  WARPS.forEach((w, k) => { if (w <= lim) i = k; });
  return i;
}

const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
/** SHA-256 of a string, in hex. */
export async function sha256Hex(text) {
  return hex(new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))));
}

/**
 * A station's rejoin keys for exercise `code` (M15c): a fresh 128-bit key, of which the host holds
 * only the hash (`rejoin`), and the key kept from before a reload (`proof`), if any. `keep()` stores the
 * fresh key in the tab once she has her seat; until then the one from before stays.
 */
export async function rejoinKeys(code, store = globalThis.sessionStorage) {
  const slot = `bridge3d.rejoin.${code}`;
  let proof = null;
  try { proof = store?.getItem(slot) ?? null; } catch { /* storage off */ }
  if (proof !== null && !/^[0-9a-f]{32}$/.test(proof)) proof = null;
  const key = hex(globalThis.crypto.getRandomValues(new Uint8Array(16)));
  return {
    rejoin: await sha256Hex(key), proof,
    keep() { try { store?.setItem(slot, key); } catch { /* storage off */ } }
  };
}

/** A tiny event hub for the page. */
function emitter() {
  const on = new Map();
  return {
    on(type, fn) { (on.get(type) ?? on.set(type, []).get(type)).push(fn); return () => { const a = on.get(type); a.splice(a.indexOf(fn), 1); }; },
    emit(type, data) { for (const fn of [...(on.get(type) ?? [])]) fn(data); }
  };
}

/**
 * The host (the instructor's station). Before the exercise it musters the trainees into seats; once it
 * starts, it runs the world, judges collisions between ships and sends the snapshot.
 * @param {object} link a netplay Session, as host
 * @param {object} p
 * @param {object} p.area the exercise's area (loaded)
 * @param {string} p.areaId its id
 * @param {number} p.seed the exercise's seed
 * @param {object} p.opts the conditions (codec SETUP_CHOICES: density, visibility, …)
 * @param {{ship:string, loading:string, name:string}} p.me the instructor's own ship
 * @param {() => number} [p.now] the page's clock in ms (the tests give their own)
 */
/**
 * A ship's passage made good for the instructor's card: whole (1) once her run has ended by it (`passage`:
 * her own bridge's word, js/sim.js, in her debrief), never from where she is reckoned; else her share
 * along it, short of the whole.
 */
export function passageMade(scenario, ship, passage = false) {
  return passage ? 1 : Math.min(scenario.progress(ship), 0.999);
}

export function createNetHost(link, { area, areaId, seed, opts: given, me, now = () => globalThis.performance?.now?.() ?? Date.now() }) {
  const ev = emitter();
  // The conditions as they are now: the instructor's weather injects change them, and a station that
  // joins later starts in them.
  const opts = { ...given };
  /** The exercise's date (UTC, YYYY-MM-DD), every bridge's on a shared sea: its voyage logs' one calendar. */
  const date0 = new Date().toISOString().slice(0, 10);
  /** Each station's debrief once her run is over (seat → {result, sum}). */
  const debriefs = new Map();
  // (`toldOut`: when a link whose ship is out and whose run goes on may be told the roster again, in the
  // exercise's real time. Once the exercise is ended her end comes as the end itself, again: endAgain.)
  const toldOut = new Map();
  /** The host's verdict on each seat's ship (seat → {with, text, t: the host's clock}), for her station when it went missing. */
  const struck = new Map();
  /** Peer → the host's clock (wallT) when he first heard her run's end (a debrief). */
  const heardEnd = new Map();
  /** Seat → the host's verdict her debrief is to be graded again on (her station told: `verdict`). */
  const regrade = new Map();
  /** A seat's passage made good (0–1) for her card, or null off a voyage with a plan. */
  function madeOf(seat, ship) {
    if (!area.voyage?.route || !area.scenario?.progress) return null;
    const result = seat === mine ? session?.result : debriefs.get(seat.seat)?.result;
    return passageMade(area.scenario, ship, result?.passage === true);
  }
  const lastCall = new Map(), lastDsc = new Map();
  // VHF voice: who has each channel (seat, until when: ms), and each seat's budget of blocks.
  const onAir = new Map(), voiceBudget = new Map(), voiceRest = new Map();
  const soundBudget = new Map(), lampBudget = new Map(), sarAt = new Map();
  /** The On-Scene Coordinator's assignments sent on so far: their number. */
  let sarNo = 0;
  // Trainees' tugs' lines to other ships (#120 step 7, js/net/towline.js): the host has the line physics.
  // Each seat's last word on a line (ms), the exercise time of the last step, and the seats told of a pull.
  let towlines = createTowlines(), towT = null, towClock = 0;
  const lineAt = new Map(), towed = new Set();
  let ended = false, soundCursor = 0;
  // The last weather inject (host step `wk`; its visibility since `vk`), and when it went out last (s).
  let wk = 0, vk = 0, wxClock = 0;
  /** End again to a station whose run goes on after the end (peer → page ms). */
  const lastEnd = new Map();
  /** Man overboard commands not yet shown in her reports (seat → {side, text, at, next}). */
  const mobs = new Map();
  // Faults the instructor put on (or cleared from) trainees' ships, by `seat:fault`: sent again until
  // her reports show it, as a man overboard is.
  const faultSends = new Map();
  // The host's own real time (s, from its ticks), and when each seated peer must next be heard from.
  let realT = 0, watchClock = 0;
  const due = new Map();
  /** A message from a seated peer: she is there. */
  const heard = (peer, s = QUIET_S) => { if (due.has(peer)) due.set(peer, Math.max(due.get(peer), realT + s)); };
  // A dropped trainee's ship waits SEAT_RESERVE_S of the host's real time for her before a newcomer may take it.
  // The reservation runs on the page's clock (seconds), not the run's: a stalled tab does not lengthen it.
  const seats = createSeats({ seed, mid: area.chart?.mid ?? 271, now: () => now() / 1000, reserveS: SEAT_RESERVE_S });
  // What the open lobby list shows taken (js/net/link.js listRoom), and the listing it was told to.
  let shownTaken = -1, shownTo = null;
  // On a sea whose frame moves with each ship (js/net/frame.js), the wire's is the frame the room opened in.
  const frame = createWireFrame(area.scenario?.rebases && area.projection ? area.projection : null);
  /** The seats as the stations are told of them: their starts in the wire's frame. */
  // (`debriefed`: her debrief is the host's, the word her station stops sending it on.)
  const wireSeats = () => seats.public().map((s) => ({
    ...s, ...(s.start ? { start: frame.out(s.start) } : {}), ...(debriefs.has(s.seat) && !regrade.has(s.seat) ? { debriefed: true } : {}),
    ...(s.state === 'out' && struck.has(s.seat) ? { hit: struck.get(s.seat) } : {}),
    ...(crewRoles(s.seat).length ? { crew: crewRoles(s.seat) } : {}), ...readyOf(s)
  }));
  /** The stations aboard a trainee's ship beyond her master (peer → { seat, role, rejoin }: js/net/crew.js). */
  const crew = new Map();
  const crewRoles = (seatNo) => [...crew.values()].filter((c) => c.seat === seatNo).map((c) => c.role).sort();
  const crewPeers = (seatNo) => [...crew].filter(([, c]) => c.seat === seatNo).map(([peer]) => peer);
  // The muster: the stations marked ready (peers), whether the places are locked, its lines (the last
  // CHAT_KEEP, numbered from 1) and each station's budget of them, and the stations the instructor sent out.
  const ready = new Set(), chat = [], chatBudget = new Map(), sentOut = [];
  let locked = false, chatN = 0, outN = 0, musterClock = 0;
  /** Who aboard seat `s` (its public row) is marked ready: her master (`ready`), her crew's roles (`crewReady`). */
  function readyOf(s) {
    if (phase !== 'muster') return {};
    const seat = seats.get(s.seat), out = {};
    if (seat && seat !== mine && seat.peer != null && ready.has(seat.peer)) out.ready = true;
    const cq = [...crew].filter(([p, c]) => c.seat === s.seat && ready.has(p)).map(([, c]) => c.role).sort();
    if (cq.length) out.crewReady = cq;
    return out;
  }
  /** The exercise's name on the site's open lobby list, once changed in the muster (null: the name it was listed under). */
  let listName = null;
  /** The end, with the host's verdicts on the ships out. */
  const endMsg = (text) => encodeEnd({ text, hits: [...struck].map(([seat, h]) => [seat, h.with, h.text]) });
  // As the VTS (`me.vts`) the instructor has a seat but no ship: none in the world, no card, no crew.
  const vtsSeat = !!me.vts;
  /** The height of the instructor's VHF aerial: her ship's mast, or the VTS's on the shore. */
  const aerial = () => (vtsSeat ? VTS_AERIAL_M : airDraught(session.own.spec));
  const mine = seats.claim(link.id, { ship: me.ship, loading: me.loading, name: me.name }, vtsSeat ? 'vts' : 'instructor');
  let world = null, session = null, phase = 'muster', closed = false;
  let sendClock = 0, acc = 0, crewClock = 0, crewN = 0;
  const lastFull = new Map();
  const hostK = () => (world ? Math.round(world.time / STEP) : 0);
  // The host's own clock, in ms since it began (pause, time warp and a stalled frame aside): each
  // snapshot carries it, and a station dates her run's end on it.
  const born = now();
  const wallT = () => Math.min(WALL_MAX_MS, Math.max(0, Math.round(now() - born)));
  const offs = [];

  /** Each station's last place asked again in the muster (peer → its count, encodeHello `pk`). */
  const picks = new Map();
  // (`peer`: the station it goes to, answered up to her last ask for another place.)
  const setupFor = (seat, crewRole, peer = null) => encodeSetup({
    area: areaId, seed, opts, on: phase === 'run', k: hostK(), wk, vk,
    w: session ? warpCode(session.warpIndex) : 1, p: !!session?.paused, seats: wireSeats(), you: seat ? seat.seat : -1,
    // (The exercise's day on every set-up: her GMDSS sets' and voyage log's calendar the host's.)
    d0: date0, ...(frame.moves ? { vy: area.voyage?.id, fr: frame.fr } : {}), crew: crewRole, pick: peer === null ? undefined : picks.get(peer)
  });
  const seatOf = (from) => (from && from.id !== link.id ? seats.byPeer(from.id) : null);
  const say = (peer, kind, text) => link.send(MSG.cmd, encodeCmd({ kind, text }), peer);
  const proving = new Set();
  /** The last hello of each peer not on the link, until netplay seats her (peer → hello). */
  const offLink = new Map();
  // Crew whom netplay let go of (six seconds of silence: a phone locked, a tab held up): peer → her place in `crew`,
  // hers again when she is back on the link. Her station keeps its run and says no new hello by itself.
  const crewAway = new Map();
  const weatherNow = () => ({ visibility: opts.visibility, sea: opts.sea, precip: opts.precip });
  // On a sea whose frame moves, one clock by every ship's leave (js/net/warp.js), and the weather round
  // one ship (js/net/regions.js): elsewhere the clock and the weather are the instructor's alone.
  const shared = !!frame.moves;
  const vote = createWarpVote();
  /** Each station's last say on the clock, by her peer (her sequence): one overtaken is not taken again. */
  const warpSeqs = new Map();
  let regions = [], lookClock = 0, ownVk = 0;
  /** The visibility (nm) where each sailing ship was at the last look (seat → nm). */
  const visSeen = new Map();
  /** A trainee's ship's loading condition (her keel), by her ship's spec. */
  const keels = new WeakMap();
  const rho = area.waterDensity ?? area.scenario?.waterDensity ?? RHO_SW;
  /** The seats whose leave the clock waits on: every ship sailing with her station, and the instructor's while her run goes on. */
  const voters = () => seats.list.filter((s) => s.state === 'human' && (s === mine ? !!session && !session.result : !!s.peer && !!world?.shipOf(s.seat)));
  const shipFor = (s) => (s === mine ? session?.own : world?.shipOf(s.seat)) ?? null;
  const warpNow = () => (session && !session.result ? warpCode(session.warpIndex) : 1);
  /** Lat and lon of a point of the host's frame (the Mediterranean's, or the open ocean's). */
  const latLonOf = (p) => area.projection.toLatLon(p.e, p.n);
  /** The weather where a ship of the host's frame is: a region round her, else the exercise's. */
  const weatherHere = (ship) => (regions.length ? weatherAt({ ...weatherNow(), vk }, regions, ...latLonOf(ship)) : { ...weatherNow(), vk });
  /**
   * How far the ship of seat `s` sees (nm) at host time `t`: the instructor's as her session has it; a
   * trainee's as her bridge reports it (encodeOwn `sees`). Before her first report, the weather `w`
   * where she is from its step (a fog bank as far closed as it is then, the rain where it is the thicker).
   */
  function seesNm(s, ship, w, t) {
    if (s === mine) return session?.vis?.nm ?? Infinity;
    if (Number.isFinite(ship.controls?.sees)) return ship.controls.sees;
    const def = VISIBILITY[w.visibility] ?? VISIBILITY.clear;
    const vis = createVisibility(def, VISIBILITY[def.bank] ?? null, session?.seed ?? seed, w.vk * STEP);
    vis.step(t);
    return Math.min(vis.nm, PRECIP[w.precip]?.nm || Infinity, SEES_MAX_NM);
  }
  /**
   * Her under-keel clearance (m) were she at (e, n): the simulator's keel (squat, trim, heel, her
   * footprint) over the chart, in the wind where she is (`w`: from the exercise's seed, as sim.js has it).
   */
  function ukcFor(s, ship, w) {
    let c = s === mine ? session?.keel : keels.get(ship.spec);
    if (!c) { c = loadingCondition({ ...ship.spec, T: ship.spec.designT ?? ship.spec.T }, s.loading, rho); keels.set(ship.spec, c); }
    const seabed = (e, n) => -(area.depthAt?.(e, n) ?? Infinity), covers = (e, n) => area.covers?.(e, n) !== false;
    const windFrom = Math.round(mulberry32((session?.seed ?? seed) ^ 0x3d1)() * 36) * 10 % 360;
    const env = s === mine && session ? { windFrom: session.own.env.windFrom, windKn: session.own.env.windKn, covers } : { windFrom, windKn: (SEA_STATES[w.sea] ?? SEA_STATES.moderate).windKn, covers };
    return (e, n) => keelClearance({ ...ship, e, n }, c, seabed, env).ukc;
  }
  /** Back to real time, and any ask with it, for `why` (WARP_WHY): every bridge is told. */
  function realTime(why) {
    const had = warpNow() > 1 || !!vote.ask;
    // Nothing to take back: no word to any bridge (but why an ask goes unheard once her run is over).
    if (!had && why !== 'over') return;
    if (vote.ask) ev.emit('warp-ask', null);
    vote.stop(why);
    if (session && !session.result) session.setWarp(0);
    ev.emit('note', WARP_TEXT[why]);
  }
  /** Time warp ×`want` once every ship's station has agreed: at once if hers is the only one. */
  function askWarp(seat, want) {
    // Once the instructor's run is over the world runs on in real time (tick).
    if (!session || session.result) { realTime('over'); return false; }
    const w = Math.min(want, WARPS[maxWarpIndex(link)]);
    if (w <= 1) { realTime('asked'); return; }
    const ask = vote.propose(seat.seat, w, realT);
    ev.emit('warp-ask', { id: ask.id, want: w, by: seat.name, mine: seat === mine });
    settle();
  }
  function settle() {
    if (!session || session.result) { if (vote.ask) realTime('over'); return; }
    const want = vote.agreed(voters().map((s) => s.seat));
    if (!want) return;
    ev.emit('warp-ask', null);
    // What each bridge sees as it comes on from real time: a visibility that closes before the next look
    // stops it. A warp raised keeps what they saw (a visibility closing as it is agreed still stops it).
    if (session.warpIndex === 0) seeRound();
    session.setWarp(WARPS.indexOf(want));
    ev.emit('note', `Time warp ×${want}: every ship has agreed.`);
  }
  /**
   * The instructor's ship's weather, where she is (on a shared sea she may sail into another's). A fog
   * bank is the place's: as it began there (its step), for every bridge in it, whenever she is there.
   */
  function weatherOwn() {
    if (!session || session.result) return;
    // A fog bank she comes into, or set again: from its own step. Clear weather has no edge to cross.
    const w = weatherHere(session.own), fresh = w.vk !== ownVk && !!VISIBILITY[w.visibility]?.bank;
    ownVk = w.vk;
    if (sameWeather(session.options, w) && !fresh) return;
    session.setWeather({ visibility: w.visibility, sea: w.sea, precip: w.precip }, { visFrom: w.vk * STEP, fresh });
  }
  /** How far the bridge of seat `s`'s ship sees now (nm). */
  function seesNow(s, ship, w = weatherHere(ship)) {
    return Math.min(seesNm(s, ship, w, hostK() * STEP), SEES_MAX_NM);
  }
  /** What each sailing ship's bridge sees now: the visibility a stop is measured from. */
  function seeRound() {
    for (const s of voters()) {
      const ship = shipFor(s);
      if (ship) visSeen.set(s.seat, seesNow(s, ship));
    }
  }
  /** Each second on a shared sea: what each sailing ship's visibility is, and whether the clock must go back to ×1. */
  function lookRound() {
    // A ship gone from the exercise has no say: an ask every one left has agreed to is on.
    if (vote.ask) settle();
    const people = [], looked = new Set();
    for (const s of voters()) {
      const ship = shipFor(s);
      if (!ship) continue;
      looked.add(s.seat);
      const w = weatherHere(ship), nm = seesNow(s, ship, w), was = visSeen.get(s.seat);
      visSeen.set(s.seat, nm);
      // Her chart there: the area's, and its soundings round her loaded (the Mediterranean's tiles).
      const ready = (area.covers?.(ship.e, ship.n) ?? true) && (area.basin?.readyLL?.(...latLonOf(ship)) ?? true);
      people.push({ ship, ready, worse: was !== undefined && nm < was, ukc: ukcFor(s, ship, w) });
    }
    // A ship gone from the exercise sees nothing the instructor's cards should show.
    for (const k of visSeen.keys()) if (!looked.has(k)) visSeen.delete(k);
    if (warpNow() <= 1) return;
    const others = world.traffic.ships.filter((x) => x.alive !== false);
    if (session?.own && !others.includes(session.own)) others.push(session.own);
    const why = warpStop({ people, others });
    if (why) realTime(why);
  }
  /** The instructor's weather round the ship of seat `at` alone (a shared sea's, while it runs). */
  function weatherRound(at, patch) {
    const s = seats.get(at), ship = s && shipFor(s);
    if (!shared || phase !== 'run' || ended || !ship) return false;
    // Its centre as every station has it (to 1e-4°, codec.js encodeWx): one edge for every bridge.
    const [lat, lon] = latLonOf(ship).map((v) => Math.round(v * 1e4) / 1e4), here = weatherHere(ship);
    const next = { visibility: here.visibility, sea: here.sea, precip: here.precip, ...patch };
    if (!['visibility', 'sea', 'precip'].every((k) => SETUP_CHOICES[k](next[k]))) return false;
    wk = Math.max(1, hostK());
    // A new visibility in it starts from now; the same named again keeps a fog bank as it is there (as
    // sim.js setWeather does on each bridge), so a ship that joins in it meets it as the others have it.
    regions = addRegion(regions, { lat, lon, nm: REGION_GUIDE.nm, ...next, k: wk, vk: next.visibility !== here.visibility ? wk : here.vk });
    weatherOwn();
    wxClock = 0;
    link.send(MSG.wx, encodeWx({ ...weatherNow(), k: wk, vk, regions }));
    return true;
  }
  function tellSeats() {
    link.send(MSG.seats, encodeSeats(wireSeats()));
    ev.emit('seats', seats.public().map((s) => ({ ...s, ...(crewRoles(s.seat).length ? { crew: crewRoles(s.seat) } : {}), ...readyOf(s) })));
  }
  function sendFull(peer) {
    const now = world?.time ?? 0;
    if (now - (lastFull.get(peer) ?? -Infinity) < FULL_GAP_S && phase === 'run') return;
    lastFull.set(peer, now);
    link.send(MSG.ships, world.shipsFull(), peer);
  }
  /**
   * Puts a trainee's ship in the running exercise, and gives her station the set-up and the traffic.
   * False when there is no clear water left for her.
   */
  function launch(seat) {
    const pose = world.startFor(world.seatSpec(seat));
    if (!pose) return false;
    seat.start = { e: pose.e, n: pose.n, heading: pose.heading, speed: pose.speed ?? 0 };
    world.addSeat(seat, seat.start);
    // A ship joining (or back) takes the clock to real time, and any ask with it: hers is a new say.
    if (shared && (warpNow() > 1 || vote.ask)) realTime('join');
    // Her weather is the exercise's from its step again (a new run).
    visSeen.delete(seat.seat);
    due.set(seat.peer, realT + FIRST_REPORT_S);
    wxTo(seat.peer);
    link.send(MSG.setup, setupFor(seat), seat.peer);
    sendFull(seat.peer);
    crewSetups(seat);
    return true;
  }
  /** The set-up (and the traffic, in the run) to the stations aboard her ship as her crew. */
  function crewSetups(seat) {
    for (const peer of crewPeers(seat.seat)) {
      wxTo(peer);
      link.send(MSG.setup, setupFor(seat, crew.get(peer).role, peer), peer);
      if (phase === 'run') sendFull(peer);
    }
  }
  /**
   * A station comes aboard a ship in the exercise as one of her crew (`h.crew`): the ship named in her hello
   * (any with that place free, for none) whose master is a person, the instructor's ship too.
   */
  function crewJoin(peer, h) {
    if (ended) { say(peer, 'off', END_TEXT); return; }
    const had = crew.get(peer);
    if (had) { const seat = seats.get(had.seat); if (seat) { wxTo(peer); link.send(MSG.setup, setupFor(seat, had.role, peer), peer); } return; }
    const role = CREW_TEXT[h.crew].toLowerCase();
    const free = (x) => x.state === 'human' && !crewRoles(x.seat).includes(h.crew) && !(vtsSeat && x === mine);
    const want = h.name || '';
    // Left blank: a trainee's ship first, the instructor's last.
    const seat = want ? seats.list.find((x) => free(x) && x.name === want) : seats.list.find((x) => free(x) && x !== mine) ?? (free(mine) ? mine : null);
    if (!seat) {
      say(peer, 'full', want ? `${want} is not in this exercise, or has ${an(role)} already.` : `No ship in this exercise has a place for ${an(role)}.`);
      return;
    }
    crew.set(peer, { seat: seat.seat, role: h.crew, rejoin: h.rejoin ?? null });
    wxTo(peer);
    link.send(MSG.setup, setupFor(seat, h.crew), peer);
    if (phase === 'muster') musterTo(peer);
    if (phase === 'run' && world) {
      // Her ship as the host has her now: the crew's run begins where she is.
      const o = session?.own;
      const state = world.takeState(seat) ?? (seat === mine && o ? frame.out({ k: hostK(), e: o.e, n: o.n, heading: o.heading, speed: o.speed, rot: o.rot ?? 0, drift: [...(o.drift ?? [0, 0])], telegraph: o.telegraph }) : null);
      if (state) link.send(MSG.cmd, encodeCmd({ kind: 'take', text: `Aboard ${seat.name} as ${role}.`, state }), peer);
      sendFull(peer);
    }
    tellSeats();
    ev.emit('note', `${seat.name}: ${an(role)} has come aboard.`);
  }
  /**
   * In the muster a station's place changes: her own ask (her hello again, a later `pick`) or the instructor's
   * hand (`theirs` false). A ship of her own, its type, loading or name changed, or aboard a ship named in `h`
   * as one of her crew. Done, she has her set-up (the place she has now, and her ask's count) and loses her
   * ready mark if her place is another; null. Not done: why not (in her words, or the instructor's).
   */
  function place(peer, h, theirs = true) {
    const had = seats.byPeer(peer), was = crew.get(peer);
    if (h.crew) {
      const role = CREW_TEXT[h.crew].toLowerCase();
      // Her own ship's crew would have no ship: they leave her first.
      if (had && crewRoles(had.seat).length) return `${theirs ? 'Your ship' : had.name} has her ${crewRoles(had.seat).map((r) => CREW_TEXT[r].toLowerCase()).join(' and ')} aboard: they leave her bridge first.`;
      const others = (no) => [...crew].filter(([p, c]) => p !== peer && c.seat === no).map(([, c]) => c.role);
      const seat = seats.list.find((x) => x.state === 'human' && x !== had && !(vtsSeat && x === mine) && x.name === h.name && !others(x.seat).includes(h.crew));
      if (!seat) return `${h.name || 'That ship'} is not in this exercise, or has ${an(role)} already.`;
      if (had) seats.leave(peer);
      crew.set(peer, { seat: seat.seat, role: h.crew, rejoin: had?.rejoinHash ?? was?.rejoin ?? h.rejoin ?? null });
      const moved = !was || was.seat !== seat.seat || was.role !== h.crew;
      if (moved) ready.delete(peer);
      placeTo(peer);
      tellSeats();
      if (moved) ev.emit('note', `${seat.name}: ${an(role)} has come aboard.`);
      return null;
    }
    if (had) {
      // Her own ship, another type, loading or name: her crew stay aboard.
      const before = `${had.ship}|${had.loading}|${had.name}`;
      seats.update(had, { ship: h.ship, loading: h.loading, name: h.name });
      if (`${had.ship}|${had.loading}|${had.name}` !== before) ready.delete(peer);
      placeTo(peer);
      crewSetups(had);
      tellSeats();
      return null;
    }
    // From her place in a crew to a ship of her own: a seat, if one is left.
    const seat = seats.claim(peer, { ship: h.ship, loading: h.loading, name: h.name, rejoinHash: h.rejoin ?? was?.rejoin ?? null });
    if (!seat) return 'Every seat in this exercise is taken.';
    crew.delete(peer);
    warpSeqs.delete(peer);
    ready.delete(peer);
    placeTo(peer);
    tellSeats();
    return null;
  }
  /** Her set-up, to the station `peer`: the place she has (answered up to her last ask for another). */
  function placeTo(peer) {
    const own = seats.byPeer(peer), c = crew.get(peer), ship = own ?? (c ? seats.get(c.seat) : null);
    wxTo(peer);
    if (ship) link.send(MSG.setup, setupFor(ship, own ? undefined : c.role, peer), peer);
  }
  /** Her place as the instructor's roster names it: a ship's master, or one of her crew. */
  function placeText(peer) {
    const own = seats.byPeer(peer), c = crew.get(peer);
    if (own) return `master of ${own.name}`;
    return c ? `${CREW_TEXT[c.role].toLowerCase()} aboard ${seats.get(c.seat)?.name ?? 'a ship'}` : 'no place';
  }
  /** The station `peer` as the muster names her: her ship's name, and her place aboard if she is crew. */
  function stationName(peer) {
    if (peer === link.id) return 'Instructor';
    const own = seats.byPeer(peer), c = crew.get(peer);
    if (own) return own.name;
    return c ? `${seats.get(c.seat)?.name ?? 'A ship'}, ${CREW_TEXT[c.role].toLowerCase()}` : null;
  }
  /** A station in the muster by the roster's key (`seat:role`, role 'master' or a crew's): { peer, seat, role }. */
  function stationAt(key) {
    const [no, role] = String(key ?? '').split(':');
    const seat = seats.get(Number(no));
    if (!seat || seat.state !== 'human') return null;
    if (role === 'master') return seat !== mine && seat.peer != null ? { peer: seat.peer, seat, role } : null;
    const e = [...crew].find(([, c]) => c.seat === seat.seat && c.role === role);
    return e ? { peer: e[0], seat, role } : null;
  }
  const goneText = (seat) => `${seat?.name ?? 'Your ship'} has gone from the exercise: choose another place and join again.`;
  /** Her ship's crew go ashore (their ship has gone from the muster): each is told why, and joins again. */
  function crewAshore(seat, text) {
    for (const peer of crewPeers(seat.seat)) {
      crew.delete(peer);
      ready.delete(peer);
      say(peer, 'full', text);
    }
  }
  /** The muster as it stands to every station (`lines`: with the new line, or all of them, to `peer` alone). */
  function musterTo(peer = null, lines = chat) {
    const m = encodeMuster({ locked, n: chatN, lines });
    if (peer === null) link.send(MSG.muster, m);
    else link.send(MSG.muster, m, peer);
  }
  /** A line said in the muster, by the station named `from`: every station has it. */
  function addLine(from, text) {
    const line = { n: ++chatN, from, text };
    chat.push(line);
    if (chat.length > CHAT_KEEP) chat.shift();
    musterClock = 0;
    musterTo(null, [line]);
    ev.emit('muster', { locked, lines: chat.slice() });
  }
  /** Whether the station `peer` may say another line now (CHAT_BURST, then one each CHAT_GAP_S). */
  function chatOk(peer) {
    const t = now() / 1000, b = chatBudget.get(peer) ?? { n: CHAT_BURST, t };
    b.n = Math.min(CHAT_BURST, b.n + (t - b.t) / CHAT_GAP_S);
    b.t = t;
    chatBudget.set(peer, b);
    if (b.n < 1) return false;
    b.n -= 1;
    return true;
  }
  /**
   * The exercise's name on the site's open lobby list, changed: the list shows `listName` from now. The
   * site's list keeps the name it shows as its listing's own (`name`); its `set` takes the rest.
   */
  function relist() {
    const listing = link.listing;
    if (!listing?.set) return;
    const name = Array.from(String(listName ?? '').trim()).slice(0, LIST_NAME_MAX).join('');
    if (!name) return;
    if ('name' in listing) listing.name = name;
    listing.set({ name });
  }
  /** The set-up again to every station, its conditions changed in the muster. */
  function tellSetups() {
    for (const s of seats.list) if (s.state === 'human' && s.peer != null && s.peer !== link.id) link.send(MSG.setup, setupFor(s, undefined, s.peer), s.peer);
    for (const [peer, c] of crew) { const s = seats.get(c.seat); if (s) link.send(MSG.setup, setupFor(s, c.role, peer), peer); }
  }
  /**
   * A word on a ship's bridge from `role` aboard her: an order of the master's to the helmsman, the
   * helmsman's wheel to the master's station (where the ship is run), and any word to everyone else aboard.
   * The host's own ship's bridge hears it here (`bridge`).
   */
  function bridgeWord(seat, role, o, fromPeer = null) {
    if (o.kind !== 'word' && !crewMay(role, o.kind) && role !== 'master') return false;
    const m = encodeOrder({ ...o, from: role });
    const aboard = crewPeers(seat.seat);
    let to;
    if (o.kind === 'word') to = [seat === mine ? null : seat.peer, ...aboard].filter((p) => p !== fromPeer);
    else if (role === 'master') to = aboard.filter((p) => crew.get(p).role === 'helm');
    else to = [seat === mine ? null : seat.peer];
    for (const peer of to) {
      if (peer === null) { const heard = decodeOrder(JSON.parse(JSON.stringify(m))); if (heard) ev.emit('bridge', heard); }
      else if (peer) link.send(MSG.bridge, m, peer);
    }
    return true;
  }
  /** The weather as it is (its regions too) to one station, ahead of her set-up: her run begins in it. */
  function wxTo(peer) {
    if (wk > 0) link.send(MSG.wx, encodeWx({ ...weatherNow(), k: wk, vk, regions }), peer);
  }
  /** A trainee takes a ship under way (her own again, or one the host steered): as the host has her now. */
  function handOver(seat) {
    const state = world.take(seat);
    if (shared && (warpNow() > 1 || vote.ask)) realTime('join');
    // What she sees is her new bridge's to say: the last one's report goes.
    visSeen.delete(seat.seat);
    const proxy = world.shipOf(seat.seat);
    if (proxy?.controls) proxy.controls = { ...proxy.controls, sees: null };
    due.set(seat.peer, realT + FIRST_REPORT_S);
    seat.retakeAt = realT;
    wxTo(seat.peer);
    link.send(MSG.setup, setupFor(seat), seat.peer);
    link.send(MSG.cmd, encodeCmd({ kind: 'take', text: `You have the con of ${seat.name}.`, state }), seat.peer);
    sendFull(seat.peer);
    ev.emit('note', `${seat.name}: a trainee has the con again.`);
  }
  /**
   * The take again, for a station that shows she never had it (her reports are of another place, or she
   * asks for the set-up again): as the host has her ship now.
   */
  function retake(seat, force = false) {
    if (!force && realT - (seat.retakeAt ?? -Infinity) < RETAKE_GAP_S) return;
    const state = world.takeState(seat);
    if (!state) return;
    seat.retakeAt = realT;
    link.send(MSG.cmd, encodeCmd({ kind: 'take', text: `You have the con of ${seat.name}.`, state }), seat.peer);
  }
  /** The set-up again for a seated station (and the take, if she has not had it by her reports). */
  function resend(seat, peer) {
    wxTo(peer);
    link.send(MSG.setup, setupFor(seat, undefined, peer), peer);
    if (phase === 'run' && world?.awaitingTake(seat)) retake(seat, true);
  }
  /**
   * The roster to a link whose ship is out and whose run goes on (the host's verdict on her in it): her run
   * ends with it (at most once a report gap).
   */
  function tellOut(peer) {
    if (realT < (toldOut.get(peer) ?? -Infinity)) return;
    toldOut.set(peer, realT + DEBRIEF_GAP_S);
    link.send(MSG.seats, encodeSeats(wireSeats()), peer);
  }
  /** The end again, to a station whose run went on after it (her `b3d:end` went missing). */
  function endAgain(peer) {
    const t = now();
    if (t - (lastEnd.get(peer) ?? -Infinity) < END_GAP_MS) return;
    lastEnd.set(peer, t);
    link.send(MSG.end, endMsg(END_TEXT), peer);
  }
  /** Whether netplay has this peer in the room (a link with no roster, as the tests' hub, has everyone). */
  const onLink = (peer) => !link.players?.length || link.players.some((p) => p.id === peer);
  /** A seat for a station (a new one, or one the host keeps going), or a word why not. */
  function seatNew(peer, h) {
    if (ended) { say(peer, 'off', END_TEXT); return; }
    // Not on the host's link (its netplay let her go, or has not seated her yet): no seat, and no word,
    // which would not reach her there. Her hello waits for netplay to seat her ('player-join'); a station
    // it let go says hello on the link again (createNetStation).
    if (!onLink(peer)) { offLink.delete(peer); offLink.set(peer, h); if (offLink.size > OFF_LINK_MAX) offLink.delete(offLink.keys().next().value); return; }
    const seat = seats.claim(peer, { ship: h.ship, loading: h.loading, name: h.name, rejoinHash: h.rejoin });
    if (!seat) { say(peer, 'full', 'Every seat in this exercise is taken.'); return; }
    // A station new to her seat counts her says from the first.
    warpSeqs.delete(peer);
    if (phase === 'run') {
      if (world.shipOf(seat.seat)) handOver(seat);
      else if (!launch(seat)) { seats.leave(peer); say(peer, 'full', 'There is no clear water left for another ship in this exercise.'); return; }
    } else link.send(MSG.setup, setupFor(seat), peer);
    if (phase === 'muster') musterTo(peer);
    tellSeats();
  }
  /** A station back after a reload proves her rejoin key: her seat, if she has one. */
  async function prove(peer, h) {
    proving.add(peer);
    let seat = null;
    let hash = null;
    try { hash = await sha256Hex(h.proof); }
    finally { proving.delete(peer); }
    if (closed) return;
    if (ended) { say(peer, 'off', END_TEXT); return; }
    // Her link left while the hash was worked out: no seat for it (netplay has told its leaving already).
    if (!onLink(peer)) return;
    seat = seats.rejoin(peer, hash, h.rejoin);
    if (seats.barred(peer)) { say(peer, 'off', seats.whyOut(peer) ?? 'The host has taken your ship from you in this exercise.'); return; }
    if (!seat) { seatNew(peer, h); return; }
    if (seat.state === 'out') { say(peer, 'off', `The run of ${seat.name} in this exercise is over.`); return; }
    warpSeqs.delete(peer);
    if (phase === 'run') handOver(seat);
    else { link.send(MSG.setup, setupFor(seat), peer); musterTo(peer); }
    tellSeats();
  }
  /** One of a ship's crew back after a reload: her key's hash is checked against those sent out first. */
  async function proveCrew(peer, h) {
    proving.add(peer);
    let hash = null;
    try { hash = await sha256Hex(h.proof); }
    catch { hash = null; }
    finally { proving.delete(peer); }
    if (closed || !onLink(peer)) return;
    const why = hash && seats.whyOut(peer, hash);
    if (why) { seats.sendOut(peer, hash, why); say(peer, 'off', why); return; }
    crewJoin(peer, h);
  }
  /** Her trainee has gone: the host keeps her ship going. */
  function drop(seat, why) {
    due.delete(seat.lastPeer);
    world?.bot(seat);
    tellSeats();
    ev.emit('note', `${seat.name}: ${why}; the host steers her now.`);
  }

  offs.push(link.on(MSG.hello, (data, from) => {
    if (!from || from.id === link.id || proving.has(from.id)) return;
    const h = decodeHello(data);
    if (!h) return;
    if (h.mismatch) { say(from.id, 'full', 'This exercise runs another version of bridge3d: reload the page.'); return; }
    if (seats.barred(from.id)) { say(from.id, 'off', seats.whyOut(from.id) ?? 'The host has taken your ship from you in this exercise.'); return; }
    // Her place asked again (a later count than the last heard): in the muster, done or refused (the places
    // locked, or no such place); once the exercise is on, her place stays as it is (her set-up says so).
    if ((h.pick ?? 0) > (picks.get(from.id) ?? 0)) {
      picks.set(from.id, h.pick);
      if (picks.size > 4 * MAX_SEATS) picks.delete(picks.keys().next().value);
      if (phase === 'muster' && !ended && (seats.byPeer(from.id) || crew.has(from.id))) {
        const why = locked ? LOCKED_TEXT : place(from.id, h);
        if (why) { say(from.id, 'pick', why); placeTo(from.id); }
        return;
      }
    }
    // A station back after a reload as one of a ship's crew proves her key first, if the instructor has
    // sent anyone out: one of them gets no place again by it.
    if (h.crew && h.proof && seats.anySentOut && !crew.has(from.id)) { proveCrew(from.id, h); return; }
    if (h.crew) { crewJoin(from.id, h); return; }
    const had = seats.byPeer(from.id);
    if (had && ended) { if (!debriefs.has(had.seat)) endAgain(from.id); return; }
    if (had) { heard(from.id); resend(had, from.id); return; }
    if (h.proof) { prove(from.id, h); return; }
    seatNew(from.id, h);
  }));
  offs.push(link.on(MSG.own, (data, from) => {
    if (!world || !from || from.id === link.id) return;
    let seat = seatOf(from);
    if (!seat) {
      // Her link went quiet long enough for netplay to take her for gone, and lives on: hers again.
      const back = seats.list.find((x) => (x.state === 'bot' || x.state === 'out') && x.lastPeer === from.id);
      // Her run goes on after the end (the end went missing while she was away): the end again.
      if (ended) { if (back && !debriefs.has(back.seat)) endAgain(from.id); }
      else if (back?.state === 'bot' && phase === 'run' && seats.claim(from.id) === back) { handOver(back); tellSeats(); }
      // Her ship out while her link was away (the roster that said so went missing): the roster to her.
      else if (back?.state === 'out') tellOut(from.id);
      return;
    }
    const msg = decodeOwn(data);
    if (!msg) return;
    const peer = seat.peer;
    heard(peer);
    // Her run goes on after the end: her end went missing.
    if (ended) { if (!debriefs.has(seat.seat)) endAgain(peer); return; }
    // Her ship out, her run going on (the verdict and the roster that said so went missing in a short
    // outage): both to her.
    if (seat.state === 'out') { tellOut(peer); return; }
    const v = world.report(seat, msg);
    if (v === 'ok' && due.has(peer)) due.set(peer, realT + QUIET_S);
    // Her crew's bridges show her as her master's station has her.
    if (v === 'ok') for (const p of crewPeers(seat.seat)) link.send(MSG.crew, data, p);
    else if (v === 'retake') retake(seat);
    else if (v === 'bot') {
      say(peer, 'off', 'Your reports went beyond what your ship can do: the host steers her from now.');
      drop(seat, 'reports beyond what her ship can do');
    }
  }));
  offs.push(link.on(MSG.warp, (data, from) => {
    const seat = seatOf(from), m = decodeWarp(data);
    if (!shared || !seat || !m || phase !== 'run' || ended || seat.state !== 'human' || !world.shipOf(seat.seat)) return;
    heard(from.id);
    // Her says in her order: one overtaken on the way (a relay's late batch, a repeat) is not taken again;
    // an ask for real time already heard is acknowledged again, so she asks no more.
    if (m.ack) return;
    const last = warpSeqs.get(from.id) ?? 0;
    if (m.seq <= last) { if (m.slow) link.send(MSG.warp, encodeWarp({ ack: m.seq }), seat.peer); return; }
    warpSeqs.delete(from.id);
    warpSeqs.set(from.id, m.seq);
    if (warpSeqs.size > 4 * MAX_SEATS) warpSeqs.delete(warpSeqs.keys().next().value);
    if (m.slow) {
      // Her ask for real time: a warp on goes back to ×1; at ×1 an ask is taken back if it is hers, or the
      // one standing as she had it (not another ship's later one). Heard: she is told, so she asks no more.
      const ask = vote.ask, theirs = ask && ask.by !== seat.seat && ask.id !== m.ask;
      if (warpNow() > 1 || (ask && !theirs)) realTime('asked');
      link.send(MSG.warp, encodeWarp({ ack: m.seq }), seat.peer);
    } else if (m.want) askWarp(seat, m.want);
    else if (vote.vote(seat.seat, m.id, m.yes)) {
      if (m.yes) settle();
      else { ev.emit('warp-ask', null); ev.emit('note', `${seat.name}: ${WARP_TEXT.refused}`); }
    }
  }));
  offs.push(link.on(MSG.req, (data, from) => {
    const seat = seatOf(from);
    const what = decodeReq(data);
    if (!what || !from || from.id === link.id) return;
    // The muster's lines she missed: all the host keeps, to a station with a place in it.
    if (what === 'muster') { if (phase === 'muster' && !ended && (seatOf(from) || crew.has(from.id))) musterTo(from.id); return; }
    // A station with no seat here (netplay took her for gone in the muster): she is told so, and says
    // hello again.
    const c = !seat && crew.get(from.id);
    if (c) { const ship = seats.get(c.seat); if (what === 'setup' && ship) link.send(MSG.setup, setupFor(ship, c.role), from.id); else if (world) sendFull(from.id); return; }
    if (!seat) { if (what === 'setup') link.send(MSG.setup, setupFor(null), from.id); return; }
    heard(from.id);
    if (ended && !debriefs.has(seat.seat)) endAgain(from.id);
    if (what === 'setup') resend(seat, from.id);
    else if (world) sendFull(from.id);
  }));
  offs.push(link.on(MSG.debrief, (data, from) => {
    let seat = seatOf(from);
    const m = decodeDebrief(data);
    // Her link back with her result, her seat still kept for her (released while she was quiet, steered
    // by the host or out since): hers again, to read out (her debrief kept, her run's end with it).
    // (A ship the host steers is not taken back on her own end of a run she took the host for gone in:
    // kept for her to come back to, unless the host has ended the exercise. One out is read out with it.)
    if (!seat && m && world && !closed) seat = seats.reclaim(from?.id, { steered: m.result.kind !== 'ended' || ended });
    // Her run was over by the time the host first heard its end, whether or not her seat came back with it.
    if (m && world && from?.id && !heardEnd.has(from.id)) heardEnd.set(from.id, wallT());
    if (seat) heard(from.id);
    if (!seat || !m || !world) return;
    // Her result again: the roster that says the host has it went missing. One the host's verdict is to
    // be graded in: hers graded on it (her rows as her station gives them), or the verdict again, however
    // long the host's words take to reach her (a link down one way only).
    const { regrades, ...msg } = m;
    const due = regrade.get(seat.seat);
    if (due && msg.result.kind === 'collision') {
      regrade.delete(seat.seat);
      debriefs.set(seat.seat, { ...msg, t: debriefs.get(seat.seat).t, result: { kind: 'collision', text: due.text } });
      tellSeats();
      ev.emit('debrief', { seat: seat.seat, ...debriefs.get(seat.seat) });
      return;
    }
    if (due) { link.send(MSG.cmd, encodeCmd({ kind: 'verdict', with: due.with, text: due.text }), from.id); return; }
    if (debriefs.has(seat.seat)) { link.send(MSG.seats, encodeSeats(wireSeats()), from.id); return; }
    // The host's own verdict on her ship, a collision, that never reached her before her run ended, is her
    // result: one by the time her run ended, in real time on the host's clock (what she sends; a station
    // that sends none, a bare end) and before the host first heard that end. Her ship is hers until then,
    // the host steering it or not, paused or at any warp; a collision after it is not hers. Her station is
    // told (`verdict`) and grades her run again on it, as on a collision heard in time (the contact
    // struck, the passage, distress alerts): until hers comes, the safety and passage rows say it.
    const hit = struck.get(seat.seat);
    const by = Math.min(msg.t ?? Infinity, heardEnd.get(from.id) ?? Infinity);
    if (hit && hit.t <= by && (msg.t !== null || msg.result.kind === 'ended')) {
      // (A station from before that cannot: the host's rows below are her debrief.)
      if (msg.result.kind !== 'collision' && regrades) {
        regrade.set(seat.seat, hit);
        link.send(MSG.cmd, encodeCmd({ kind: 'verdict', with: hit.with, text: hit.text }), from.id);
      }
      msg.result = { kind: 'collision', text: hit.text };
      if (msg.sum) {
        msg.sum.rows = msg.sum.rows.map((r) => (r.id === 'safe' ? { ...r, pass: false, value: hit.text }
          : r.id === 'done' ? { ...r, pass: false, value: 'No' } : r));
      }
    }
    debriefs.set(seat.seat, msg);
    // Out already or not (the host's own verdict on her, a collision, may have come first), the roster
    // says the host has her debrief.
    if (seat.state === 'human') world.out(seat);
    tellSeats();
    if (!ended) ev.emit('note', `${seat.name}: ${msg.result.text}`);
    ev.emit('debrief', { seat: seat.seat, ...msg });
  }));
  // The muster: a station's ready mark, and a line she says (her place's name on it). Neither once the
  // exercise is on (the run has its own radio).
  offs.push(link.on(MSG.ready, (data, from) => {
    const on = decodeReady(data);
    if (on === null || !from || from.id === link.id || phase !== 'muster' || ended) return;
    if (!seatOf(from) && !crew.has(from.id)) return;
    if (on === ready.has(from.id)) { tellSeats(); return; }   // the roster that said so went missing
    if (on) ready.add(from.id);
    else ready.delete(from.id);
    tellSeats();
  }));
  offs.push(link.on(MSG.chat, (data, from) => {
    const text = decodeChat(data);
    if (!text || !from || from.id === link.id || phase !== 'muster' || ended) return;
    const who = stationName(from.id);
    if (!who || !chatOk(from.id)) return;
    addLine(who, text);
  }));
  offs.push(link.on(MSG.say, (data, from) => {
    const seat = seatOf(from);
    const m = decodeSay(data);
    if (seat) heard(from.id);
    if (!seat || !m || phase !== 'run' || ended) return;
    // Every call goes out from where her ship is, with her antenna's height (who hears it is her VHF reach,
    // js/gmdss/vhf.js), and a GMDSS set's DSC call under her own MMSI: never what the station says.
    const ship = world?.shipOf(seat.seat);
    if (!ship) return;
    m.at = latLonOf(ship);
    m.ah = airDraught(ship.spec);
    if (m.dsc) m.dsc.mmsi = String(seat.mmsi).padStart(9, '0');
    const t = now();
    if (m.dsc) {
      // DSC calls by a budget (DSC_BURST, one more each HOST_VHF_GAP_MS): an alert and its self-cancel, or a
      // call and then an alert, go a moment apart. RT calls one a gap: her MAYDAY on 16 right after her alert.
      const b = lastDsc.get(seat.seat) ?? { n: DSC_BURST, t };
      b.n = Math.min(DSC_BURST, b.n + (t - b.t) / HOST_VHF_GAP_MS);
      b.t = t;
      lastDsc.set(seat.seat, b);
      if (b.n < 1) return;
      b.n -= 1;
    } else {
      if (t - (lastCall.get(seat.seat) ?? -Infinity) < HOST_VHF_GAP_MS) return;
      lastCall.set(seat.seat, t);
    }
    call(seat, m);
  }));
  offs.push(link.on(MSG.sound, (data, from) => {
    const seat = seatOf(from);
    const m = decodeSound(data);
    if (seat) heard(from.id);
    if (!seat || !m || seat === mine || seat.state !== 'human' || phase !== 'run' || ended) return;
    if (Math.abs(m.k - hostK()) * STEP > SOUND_WINDOW_S || !soundOk(seat.seat)) return;
    signal(seat, m.pattern, m.k);
  }));
  offs.push(link.on(MSG.lamp, (data, from) => {
    const seat = seatOf(from);
    const m = decodeLamp(data);
    if (seat) heard(from.id);
    if (!seat || !m || seat === mine || seat.state !== 'human' || phase !== 'run' || ended) return;
    if (m.on && !lampOk(seat.seat)) return;
    beam(seat, m);
  }));
  offs.push(link.on(MSG.sar, (data, from) => {
    const seat = seatOf(from);
    const m = decodeSarPlan(data);
    if (seat) heard(from.id);
    if (!seat || !m || seat.state !== 'human' || phase !== 'run' || ended || !world?.shipOf(seat.seat)) return;
    osc(seat, m);
  }));
  offs.push(link.on(MSG.line, (data, from) => {
    const seat = seatOf(from);
    const m = decodeLine(data);
    if (seat) heard(from.id);
    if (!seat || !m || seat.state !== 'human') return;
    towline(seat, m.op);
  }));
  /** A seat's ship as the lines have her: in the exercise and her run going on, or null. */
  function poseOf(n) {
    const seat = seats.get(n);
    if (!seat || seat.state !== 'human' || phase !== 'run' || ended) return null;
    if (seat === mine) return session && !session.result && !vtsSeat ? session.own : null;
    const ship = world?.shipOf(n);
    return ship && !ship.controls?.over ? ship : null;
  }
  /** A seat's lines as her station shows them: her end, the other ship's name, the fairlead, the tension (t). */
  const linesFor = (n) => towlines.of(n).map((l) => (l.tug === n ? { end: 'tug', with: l.shipName, at: l.at, t: l.tension } : { end: 'ship', with: l.tugName, at: l.at, t: l.tension }));
  /** A word to one seat's bridge on her lines: the instructor's in her own record. */
  function lineWord(seat, text) {
    if (!seat || !text) return;
    if (seat === mine) {
      if (session) session.record.event(session.time, 'note', text, { id: 'tow' });
      ev.emit('note', text);
    } else if (seat.peer) link.send(MSG.cmd, encodeCmd({ kind: 'line', text }), seat.peer);
  }
  const lineTell = (l, texts) => { lineWord(seats.get(l.tug), texts.tug); lineWord(seats.get(l.ship), texts.ship); };
  /**
   * A master's word on a line: her tug's line passed to the ship whose fairlead is in reach (`fast`), or
   * her lines let go (`go`, a tug's own or the tugs' fast to her). One a second a bridge.
   */
  function towline(seat, op) {
    const t = now();
    if (t - (lineAt.get(seat.seat) ?? -Infinity) < 1000 || !poseOf(seat.seat)) return null;
    lineAt.set(seat.seat, t);
    if (op === 'go') {
      const gone = towlines.letGo(seat.seat);
      if (!gone.length) { lineWord(seat, 'No line is fast.'); return null; }
      for (const l of gone) lineTell(l, LINE_TEXT.go(l));
      return gone;
    }
    const ships = seats.list.filter((s) => s !== seat).map((s) => ({ seat: s.seat, ship: poseOf(s.seat) })).filter((x) => x.ship);
    const r = towlines.fast(seat.seat, poseOf(seat.seat), ships);
    if (r.why) { lineWord(seat, r.why); return null; }
    lineTell(r.line, LINE_TEXT.fast(r.line));
    return r.line;
  }
  /**
   * The lines' pull on each ship, a step of the exercise's time: the instructor's ship's at once, the
   * trainees' by word every TOWLINE_GUIDE.gapS (and once more, nothing, when her last line has gone).
   */
  function towStep(dt) {
    if (!towlines.size && !towed.size) { towT = null; return; }
    const t = world.time, h = towT === null ? 0 : t - towT;
    towT = t;
    const { forces, ended: gone } = towlines.step(h, poseOf);
    for (const l of gone) lineTell(l, LINE_TEXT[l.why](l));
    if (session && !vtsSeat && (towed.has(mine.seat) || forces.has(mine.seat) || towlines.of(mine.seat).length)) session.setTow(forces.get(mine.seat) ?? null, linesFor(mine.seat));
    towClock += dt;
    if (towClock < TOWLINE_GUIDE.gapS && !gone.length) return;
    towClock = 0;
    const live = new Set();
    for (const l of towlines.list) { live.add(l.tug); live.add(l.ship); }
    for (const n of new Set([...live, ...towed])) {
      const seat = seats.get(n);
      if (!seat || seat === mine || !seat.peer) continue;
      link.send(MSG.tow, encodeTow({ X: 0, Y: 0, N: 0, ...forces.get(n), lines: linesFor(n) }), seat.peer);
    }
    towed.clear();
    for (const n of live) towed.add(n);
  }
  /**
   * A bridge's search assignment as On-Scene Coordinator (#121 step 5): she is the OSC from now, and every
   * station has it. One every SAR_GAP_MS a bridge; only ships in the exercise.
   */
  function osc(seat, m) {
    const t = now();
    if (t - (sarAt.get(seat.seat) ?? -Infinity) < SAR_GAP_MS) return false;
    const live = new Set(seats.list.filter((s) => s.state === 'human' && (s === mine ? !!session && !vtsSeat : !!world?.shipOf(s.seat))).map((s) => seatId(s.seat)));
    if (!m.ids.every((id) => live.has(id))) return false;
    sarAt.set(seat.seat, t);
    const out = { ...m, osc: seatId(seat.seat), no: ++sarNo };
    link.send(MSG.sar, encodeSarPlan(out));
    ev.emit('sar', out);
    ev.emit('note', `${seat.name}: On-Scene Coordinator, search assignment ${out.no} to ${m.ids.length} ship${m.ids.length === 1 ? '' : 's'}.`);
    return true;
  }
  /** A bridge's budget of lamp edges: false when she keys faster than a hand can. */
  function lampOk(seatNo) {
    const t = now();
    const b = lampBudget.get(seatNo) ?? { n: LAMP_BURST, t };
    b.n = Math.min(LAMP_BURST, b.n + (t - b.t) / LAMP_GAP_MS);
    b.t = t;
    lampBudget.set(seatNo, b);
    if (b.n < 1) return false;
    b.n -= 1;
    return true;
  }
  /** A bridge's lamp keyed on or off: every station sees it (where it reaches), and so does the instructor's. */
  function beam(seat, m) {
    link.send(MSG.beam, encodeBeam({ id: seatId(seat.seat), ...m }));
    const ship = seat === mine ? null : world?.shipOf(seat.seat);
    if (ship && session && !session.result) ev.emit('lamp', { ship, ...m });
  }
  /** A bridge's budget of sound signals: false when she has given too many too fast. */
  function soundOk(seatNo) {
    const t = now();
    const b = soundBudget.get(seatNo) ?? { n: SOUND_BURST, t };
    b.n = Math.min(SOUND_BURST, b.n + (t - b.t) / SOUND_GAP_MS);
    b.t = t;
    soundBudget.set(seatNo, b);
    if (b.n < 1) return false;
    b.n -= 1;
    return true;
  }
  /** A sound signal from a seat's bridge: every station hears it (where it carries), and so does the instructor's. */
  function signal(seat, pattern, k) {
    link.send(MSG.sig, encodeSig({ id: seatId(seat.seat), pattern, k }));
    const ship = seat === mine ? null : world?.shipOf(seat.seat);
    if (ship && session && !session.result) session.fog.remote(ship, pattern, k * STEP);
  }
  /**
   * A VHF call: every station hears it, under the caller's ship's name; a GMDSS set's (an RT channel, a DSC
   * call) with where she is, for the sets in her range (js/gmdss/dsc.js `fromNet`).
   */
  function call(seat, { text, ch, dsc, at, pw, ah }) {
    const m = encodeVhf({ seat: seat.seat, from: seat.name, text, k: hostK(), ch, dsc, at, pw, ah });
    link.send(MSG.vhf, m);
    const heard = decodeVhf(JSON.parse(JSON.stringify(m)));
    if (!heard) return;
    // The VHF window's calls go in the debrief; a GMDSS set's, as her own set heard them (js/gmdss/dsc.js).
    if (session && !session.result && !heard.dsc && heard.ch === undefined) session.record.event(session.time, 'note', `VHF, ${heard.from}: ${heard.text}`);
    ev.emit('vhf', heard);
  }
  // A word on a ship's bridge, from her master or her crew (js/net/crew.js).
  offs.push(link.on(MSG.order, (data, from) => {
    if (!from || from.id === link.id || phase !== 'run' || ended) return;
    const o = decodeOrder(data);
    if (!o) return;
    const c = crew.get(from.id), seat = c ? seats.get(c.seat) : seatOf(from);
    if (!seat || seat.state !== 'human' || (!c && seat === mine)) return;
    if (!c) heard(from.id);
    bridgeWord(seat, c ? c.role : 'master', o, from.id);
  }));
  offs.push(link.on(MSG.talk, (data, from) => {
    const seat = seatOf(from);
    const m = decodeTalk(data);
    if (seat) heard(from.id);
    if (!seat || !m || seat === mine || seat.state !== 'human' || phase !== 'run' || ended || !voiceOn(link)) return;
    const ship = world?.shipOf(seat.seat);
    if (!ship || !voiceOk(seat.seat)) return;
    talked(seat, { ...m, at: latLonOf(ship), ah: airDraught(ship.spec) });
  }));
  /** A seat's budget of voice blocks: false when she sends more than a talker can. */
  function voiceOk(seatNo) {
    const t = now();
    const b = voiceBudget.get(seatNo) ?? { n: VOICE_BURST, t };
    b.n = Math.min(VOICE_BURST, b.n + (t - b.t) / VOICE_GAP_MS);
    b.t = t;
    voiceBudget.set(seatNo, b);
    if (b.n < 1) return false;
    b.n -= 1;
    return true;
  }
  /**
   * A block of a ship's voice on channel `ch`: to every station (each set hears it within its reach and on
   * that channel, js/gmdss/dsc.js `signal`), and to the instructor's. Not while another ship has the channel.
   */
  function talked(seat, m) {
    const t = now(), held = onAir.get(m.ch);
    if (held && held.seat !== seat.seat && t < held.until) return false;
    if (t < (voiceRest.get(seat.seat) ?? -Infinity)) return false;
    // Her set is on one channel: a block on another lets go of the one she had.
    for (const [ch, h] of onAir) if (h.seat === seat.seat && ch !== m.ch) onAir.delete(ch);
    const since = held?.seat === seat.seat && t < held.until ? held.since : t;
    // Too long on the air: the channel is free and she is off it for a while.
    if (t - since >= VOICE_MAX_MS) {
      onAir.delete(m.ch);
      voiceRest.set(seat.seat, t + VOICE_REST_MS);
      return false;
    }
    if (m.e) onAir.delete(m.ch);
    else onAir.set(m.ch, { seat: seat.seat, since, until: t + VOICE_HOLD_MS });
    const v = encodeVoice({ seat: seat.seat, from: seat.name, ...m });
    link.send(MSG.voice, v);
    const heard = decodeVoice(JSON.parse(JSON.stringify(v)));
    if (heard) ev.emit('voice', heard);
    return true;
  }
  // Netplay seats a station whose hello came first: her hello is answered now, not on her next one.
  offs.push(link.on('player-join', (p) => {
    const c = p && crewAway.get(p.id);
    if (c) {
      crewAway.delete(p.id);
      const seat = seats.get(c.seat);
      // Her ship left the muster meanwhile: the seat is free, or another ship's by now.
      if (!closed && !ended && !seats.barred(p.id) && (seat !== c.of || seat?.state === 'free')) { say(p.id, 'full', goneText(c.of)); return; }
      // (Another may have come aboard in that place meanwhile.)
      if (closed || ended || !seat || seat.state === 'out' || crewRoles(c.seat).includes(c.role) || crew.has(p.id) || seats.barred(p.id)) return;
      crew.set(p.id, { seat: c.seat, role: c.role, rejoin: c.rejoin });
      if (phase === 'run' && world) sendFull(p.id);
      tellSeats();
      ev.emit('note', `${seat.name}: the ${CREW_TEXT[c.role].toLowerCase()} is back on the bridge.`);
      return;
    }
    const h = p && offLink.get(p.id);
    if (!h) return;
    offLink.delete(p.id);
    if (!closed && !seats.byPeer(p.id) && !proving.has(p.id) && !seats.barred(p.id)) seatNew(p.id, h);
  }));
  offs.push(link.on('player-leave', (p) => {
    if (!p || p.id === link.id) return;
    offLink.delete(p.id);
    ready.delete(p.id);
    chatBudget.delete(p.id);
    const c = crew.get(p.id);
    if (c) {
      crew.delete(p.id);
      crewAway.set(p.id, { ...c, of: seats.get(c.seat) });
      if (crewAway.size > OFF_LINK_MAX) crewAway.delete(crewAway.keys().next().value);
      tellSeats();
      ev.emit('note', `${seats.get(c.seat)?.name ?? 'A ship'}: the ${CREW_TEXT[c.role].toLowerCase()} has left the bridge.`);
      return;
    }
    if (phase === 'muster') {
      const own = seats.byPeer(p.id);
      if (own) { crewAshore(own, goneText(own)); seats.leave(p.id); tellSeats(); }
      return;
    }
    const seat = seats.release(p.id);
    if (seat) drop(seat, 'her station has gone quiet');
    due.delete(p.id);
  }));

  return {
    on: ev.on,
    seats,
    mine,
    get phase() { return phase; },
    /** The instructor is the VTS: a shore seat, no ship of his own. */
    get vts() { return vtsSeat; },
    get world() { return world; },
    /** The highest time warp (an index of WARPS) on this link. */
    maxWarp: () => maxWarpIndex(link),
    /** Whether the clock is every ship's (a sea whose frame moves): warp only by their leave. */
    get sharedClock() { return shared; },
    /** The ask for time warp standing ({id, want, by, yes}), or null. */
    get warpAsk() { return vote.ask; },
    /** The weather round single ships, newest last (a shared sea's). */
    get regions() { return regions; },
    /** Her ask for time warp ×`want` (×1: real time); false when none is taken (no shared clock, the run over). */
    askWarp(want) { return shared && phase === 'run' && !ended ? askWarp(mine, want) !== false : false; },
    /** The instructor's yes or no to ask `id`. */
    answerWarp(id, yes) {
      if (!vote.vote(mine.seat, id, yes)) return false;
      if (yes) settle();
      else ev.emit('warp-ask', null);
      return true;
    },
    /** The roles aboard ship `seatNo` beyond her master (js/net/crew.js). */
    crewOf: (seatNo) => crewRoles(seatNo),
    /** A word or an order on the instructor's own ship's bridge, as her master (js/net/crew.js). */
    order(o) { return phase === 'run' && !ended && !!o && bridgeWord(mine, 'master', o); },
    /** The instructor's ship's session options (`net`), from the world; call `begin` with her session. */
    prepare() {
      world = createWorld({ area, seed, density: opts.density, drill: opts.drill, daylight: opts.daylight, seats, frame });
      towlines = createTowlines(); towT = null; towed.clear();
      // The VTS watches from the shore: her session's ship stands there, out of the world (sim.js `shore`).
      const pose = vtsSeat ? { ...vtsSite(area), heading: 0, speed: 0 } : world.startFor(world.seatSpec(mine));
      mine.start = { e: pose.e, n: pose.n, heading: pose.heading, speed: pose.speed ?? 0 };
      return {
        traffic: world.traffic, specSeed: seatSpecSeed(seed, mine.seat), name: mine.name, start: pose, seat: mine, t0: 0, date0,
        // Her frame moves with her where the sea's does, and the world's every position with it (sim.js `rebase`).
        frame, rebaseRoots: world.rebaseRoots,
        // The instructor's drifting objects, as the world drifts them.
        flotsam: () => world.flotsam,
        // A trainee's ship sounds what her bridge sounds (MSG.sound); the host's fog log gives her none of its own.
        bridged: (ship) => ship.seat !== undefined && seats.get(ship.seat)?.state === 'human',
        ...(vtsSeat ? { shore: true } : {})
      };
    },
    /** The exercise is on: the instructor's ship is `s`; every mustered trainee's ship joins. */
    begin(s) {
      session = s;
      soundCursor = s.fog.soundsTotal;
      if (!vtsSeat) world.setHostShip(mine, s.own);
      phase = 'run';
      // The muster's words and ready marks are the muster's: the run has its own radio.
      chat.length = 0; ready.clear(); chatBudget.clear();
      for (const seat of seats.list) {
        if (seat.state !== 'human' || seat === mine || launch(seat)) continue;
        say(seat.peer, 'full', 'There is no clear water left for another ship in this exercise.');
        seats.leave(seat.peer);
      }
      crewSetups(mine);
      tellSeats();
    },
    /**
     * After each frame of the instructor's session (real seconds `dt`): the referee, then what the
     * stations are sent. Once her own run is over the world runs on without her session.
     */
    tick(dt) {
      // In the muster: how it stands, to every station now and then (one lost on the relays made good).
      if (phase === 'muster' && !ended && !closed) {
        musterClock += dt;
        if (musterClock >= MUSTER_GAP_S) { musterClock = 0; musterTo(null, null); }
        return;
      }
      // Once the instructor has ended the exercise the world stops: the stations' debriefs still come.
      if (phase !== 'run' || !session || ended) return;
      realT += dt;
      // The instructor's own ship's signals, as her bridge gives them.
      soundCursor = ownSounds(session.fog, soundCursor, (x) => signal(mine, x.pattern, Math.max(0, Math.round(x.at / STEP))));
      // A trainee's station that has said nothing for QUIET_S is gone, whatever netplay says.
      watchClock += dt;
      if (watchClock >= 1) {
        watchClock = 0;
        // The list counts the seats a newcomer could not have (a dropped trainee's ship kept for her,
        // a ship out), not just the people in the room, so it never offers a seat there is not.
        const taken = seats.taken(), listing = link.listing;
        if (listing?.set && (taken !== shownTaken || listing !== shownTo)) { listing.set({ taken }); shownTaken = taken; shownTo = listing; }
        for (const seat of seats.list) {
          if (seat === mine || seat.state !== 'human' || !seat.peer) continue;
          const d = due.get(seat.peer);
          if (d === undefined || realT <= d) continue;
          const peer = seat.peer;
          due.delete(peer);
          if (seats.release(peer) === seat) drop(seat, 'her station has gone quiet');
        }
      }
      // The fastest warp is the link's: through the relays the snapshots come too seldom for more.
      const lim = maxWarpIndex(link);
      if (session.warpIndex > lim) session.warpIndex = lim;
      if (shared) {
        if (session.result && vote.ask) realTime('over');
        if (vote.lapse(realT)) { ev.emit('warp-ask', null); ev.emit('note', WARP_TEXT.lapsed); }
        lookClock += dt;
        // Her own weather first: what her bridge sees is in the look.
        if (lookClock >= 1) { lookClock = 0; weatherOwn(); lookRound(); }
      }
      if (session.result) {
        // Her run is over: her ship lies stopped in everyone's traffic, and the world runs on.
        if (mine.state !== 'out') { world.out(mine); tellSeats(); }
        // Her pause and warp end with her run (sim.js): the world runs on in real time.
        acc += dt;
        for (let i = 0; acc >= STEP && i < 64; i++) { world.step(STEP); acc -= STEP; }
        if (acc >= STEP) acc = 0;
      }
      let outs = 0;
      for (const hit of world.collisions()) {
        const seat = seats.get(hit.seat);
        if (seat === mine) session.strike(hit.with, hit.text);
        else if (seat) {
          // The host's verdict ends her run: her station hears it, and her ship lies stopped.
          if (seat.peer) link.send(MSG.cmd, encodeCmd({ kind: 'strike', with: hit.with, text: hit.text }), seat.peer);
          // (Her first: the one that ended her run.)
          if (!struck.has(seat.seat)) struck.set(seat.seat, { with: hit.with, text: hit.text, t: wallT() });
          world.out(seat);
          ev.emit('note', `${seat.name}: ${hit.text}`);
          outs++;
        }
      }
      if (outs) tellSeats();
      towStep(dt);
      // The weather as last set, again: one lost on the relays leaves no station in other weather.
      wxClock += dt;
      if (wk > 0 && wxClock >= WX_GAP_S) { wxClock = 0; link.send(MSG.wx, encodeWx({ ...weatherNow(), k: wk, vk, regions })); }
      for (const [seatNo, m] of mobs) {
        const seat = seats.get(seatNo), c = world.shipOf(seatNo)?.controls;
        if (!seat || seat.state !== 'human' || !seat.peer || c?.over || (c?.mob && c.mob !== 'idle') || realT - m.at > MOB_TRY_S) { mobs.delete(seatNo); continue; }
        if (realT < m.next) continue;
        m.next = realT + MOB_GAP_S;
        link.send(MSG.cmd, encodeCmd({ kind: 'mob', side: m.side, text: m.text }), seat.peer);
      }
      for (const [key, m] of faultSends) {
        const seat = seats.get(m.seat), c = world.shipOf(m.seat)?.controls, on = c?.faults ?? [];
        const shown = m.clear ? (m.fault === 'all' ? on.length === 0 : !on.includes(m.fault)) : on.includes(m.fault);
        if (!seat || seat.state !== 'human' || !seat.peer || c?.over || shown || realT - m.at > MOB_TRY_S) { faultSends.delete(key); continue; }
        if (realT < m.next) continue;
        m.next = realT + MOB_GAP_S;
        link.send(MSG.cmd, m.cmd, seat.peer);
      }
      // Her own crew's bridges (the instructor's ship's): her state as her session has it.
      crewClock += dt;
      if (crewClock >= CREW_GAP_S) {
        crewClock = 0;
        const aboard = mine && session ? crewPeers(mine.seat) : [];
        if (aboard.length) {
          const s = session, flags = ownFlags({ mob: s.mob?.state, over: !!s.result, faults: s.faults?.active });
          const m = encodeOwn({ n: ++crewN, k: hostK(), own: frame.out(s.own), steerMode: s.steering.mode, setHeading: s.steering.setHeading ?? 0, flags, sees: s.vis?.nm });
          for (const p of aboard) link.send(MSG.crew, m, p);
        }
      }
      sendClock += dt;
      const gap = 1 / rates(link).snap;
      if (sendClock < gap) return;
      sendClock = Math.min(sendClock - gap, gap);
      const delta = world.shipsDelta();
      if (delta?.cut) console.warn(`[net] ${delta.cut} ships left out of the list`);
      if (delta) link.send(MSG.ships, delta);
      // On a shared sea the snapshots carry the clock's ask, and why it last went back to real time
      // (`"v":`, within the relays' budget).
      const v = shared ? encodeWarpState({ id: vote.ask?.id, want: vote.ask?.want, by: vote.ask?.by, why: vote.why }) : null;
      const bytes = onRelays(link) && world.frame.moves ? RELAY_SNAP_BYTES - (v ? JSON.stringify(v).length + 5 : 0) : Infinity;
      const snap = world.snapshot(hostK(), session.result ? 1 : warpCode(session.warpIndex), session.paused && !session.result, { bytes, t: wallT() });
      if (snap.cut) console.warn(`[net] ${snap.cut} ships left out of the snapshot`);
      if (v) snap.v = v;
      link.send(MSG.snap, snap);
    },
    /** Whether the instructor has ended the exercise. */
    get ended() { return ended; },
    /** The conditions now (the set-up's, with the weather injects since). */
    get conditions() { return { ...opts }; },
    /**
     * In the muster: the instructor changes the exercise's conditions (any of traffic `density`, `visibility`,
     * `sea`, `precip`, `daylight`, `mode`); every station is told. False for an unknown value, or once it runs.
     */
    setConditions(patch = {}) {
      if (phase !== 'muster' || ended) return false;
      const keys = ['density', 'visibility', 'sea', 'precip', 'daylight', 'mode'];
      const next = { ...opts };
      for (const k of keys) if (patch[k] !== undefined) next[k] = patch[k];
      if (!keys.every((k) => next[k] === undefined || SETUP_CHOICES[k](next[k]))) return false;
      Object.assign(opts, next);
      tellSetups();
      return true;
    },
    /** In the muster: the instructor's own ship, another type, loading or name. False once it runs (or as the VTS). */
    setMine({ ship = mine.ship, loading = mine.loading, name = mine.name } = {}) {
      if (phase !== 'muster' || ended || vtsSeat) return false;
      const was = mine.name;
      seats.update(mine, { ship, loading, name });
      crewSetups(mine);
      tellSeats();
      // The exercise goes by her name on the site's open lobby list: the list shows it as it is now.
      if (mine.name !== was) { listName = mine.name; relist(); }
      return true;
    },
    /**
     * The name the site's open lobby list shows for this exercise: the instructor's ship's, once he has
     * changed it in the muster (null till then: the name he set it up under).
     */
    get listName() { return listName; },
    /** The muster's lines (oldest first, the last CHAT_KEEP: {n, from, text}) and whether the places are locked. */
    get muster() { return { locked, lines: chat.slice() }; },
    /** Whether the places are locked in the muster. */
    get locked() { return locked; },
    /** How many stations in the muster (masters and crew, the instructor's aside) have not marked themselves ready. */
    notReady() {
      if (phase !== 'muster') return 0;
      let n = 0;
      for (const s of seats.list) if (s.state === 'human' && s !== mine && s.peer != null && !ready.has(s.peer)) n++;
      for (const peer of crew.keys()) if (!ready.has(peer)) n++;
      return n;
    },
    /** The instructor says a line in the muster: every station has it. False for none, or once it runs. */
    chat(text) {
      if (phase !== 'muster' || ended || closed) return false;
      const t = decodeChat(encodeChat(text));
      if (!t) return false;
      addLine(vtsSeat ? 'VTS' : 'Instructor', t);
      return true;
    },
    /** The instructor locks the places in the muster (`on`), or frees them: every station is told. */
    lock(on) {
      if (phase !== 'muster' || ended) return false;
      locked = !!on;
      musterClock = 0;
      musterTo(null, null);
      ev.emit('muster', { locked, lines: chat.slice() });
      return true;
    },
    /**
     * The instructor's hand in the muster: the station at roster key `key` (`seat:master`, or `seat:helm` and
     * the like for her crew) is given another place, `h` as her own ask would have it ({ship, loading, name},
     * or {crew, name} for a place aboard the ship named). She is told so. Null when done; why not, if not
     * (the places locked do not hold the instructor's hand).
     */
    moveStation(key, h = {}) {
      if (phase !== 'muster' || ended) return 'The exercise is under way: places stay as they are.';
      const at = stationAt(key);
      if (!at) return 'That station is no longer in the muster.';
      const before = placeText(at.peer);
      const own = seats.byPeer(at.peer);
      const ask = h.crew ? { crew: h.crew, name: h.name } : {
        ship: h.ship ?? own?.ship ?? 'container', loading: h.loading ?? own?.loading ?? 'loaded',
        name: String(h.name ?? own?.name ?? '').trim()
      };
      if (!ask.crew && !ask.name) return 'Her ship needs a name.';
      if (ask.crew && !CREW_ROLES.includes(ask.crew)) return 'No such place aboard.';
      const why = place(at.peer, ask, false);
      if (why) return why;
      const after = placeText(at.peer);
      if (after !== before) say(at.peer, 'pick', `The instructor has made you ${after}.`);
      return null;
    },
    /**
     * The instructor sends the station at roster key `key` out of the exercise: she is told why and goes back
     * to her set-up; her link and her rejoin key get no place in it again until he lets her back (`letBack`).
     * Her ship's crew go ashore with her ship. Her name, or null if no such station.
     */
    sendOut(key) {
      if (phase !== 'muster' || ended) return null;
      const at = stationAt(key);
      if (!at) return null;
      const name = at.role === 'master' ? at.seat.name : `${at.seat.name}, ${CREW_TEXT[at.role].toLowerCase()}`;
      const hash = at.role === 'master' ? at.seat.rejoinHash : crew.get(at.peer)?.rejoin;
      say(at.peer, 'out', OUT_TEXT);
      ready.delete(at.peer);
      if (at.role === 'master') {
        crewAshore(at.seat, goneText(at.seat));
        seats.leave(at.peer);
      } else crew.delete(at.peer);
      seats.sendOut(at.peer, hash, OUT_TEXT);
      sentOut.push({ id: ++outN, name, peer: at.peer, hash });
      tellSeats();
      ev.emit('note', `${name} is out of this exercise.`);
      return name;
    },
    /** The stations sent out ({id, name}), for the instructor to let one back. */
    get sentOut() { return sentOut.map(({ id, name }) => ({ id, name })); },
    /** The instructor lets the station sent out (`id`) come back with her link. */
    letBack(id) {
      const i = sentOut.findIndex((x) => x.id === id);
      if (i < 0) return false;
      const [x] = sentOut.splice(i, 1);
      seats.letBack(x.peer, x.hash);
      ev.emit('muster', { locked, lines: chat.slice() });
      return true;
    },
    /** The stations' debriefs so far (seat → {result, sum}). */
    get debriefs() { return debriefs; },
    /**
     * The instructor changes the weather (any of `visibility`, `sea`, `precip`): her own ship's session,
     * every station's, and the conditions a later station starts in. False for an unknown id.
     */
    weather(patch = {}, { seat: at } = {}) {
      if (at !== undefined && at !== null) return weatherRound(at, patch);
      const next = { visibility: opts.visibility, sea: opts.sea, precip: opts.precip, ...patch };
      if (!['visibility', 'sea', 'precip'].every((k) => SETUP_CHOICES[k](next[k]))) return false;
      // The weather for every ship: the weather round any one goes.
      regions = [];
      // In the muster it is the set-up's weather: every run starts in it, the instructor's too (prepare).
      if (phase === 'run') {
        wk = Math.max(1, hostK());
        if (next.visibility !== opts.visibility) vk = wk;
      }
      Object.assign(opts, { visibility: next.visibility, sea: next.sea, precip: next.precip });
      weatherOwn();
      if (phase === 'run' && !ended) { wxClock = 0; link.send(MSG.wx, encodeWx({ ...weatherNow(), k: wk, vk })); }
      else if (phase === 'muster') tellSetups();
      return true;
    },
    /** The instructor's target ships (M15f) as the panel lists them. */
    targets() {
      if (!world) return [];
      return world.targets().map((s) => ({
        id: s.id, type: s.spec.type, name: s.ais?.name ?? s.spec.name, e: s.e, n: s.n, heading: s.heading,
        course: s.course, kn: s.cruiseSpeed / KN, sog: s.speed / KN, L: s.spec.L, B: s.spec.B, status: s.status
      }));
    },
    /**
     * The instructor's targets during the run: add {type, e, n, course, kn}, steer (id, {course, kn}),
     * move (id, {e, n}), remove (id). Each returns {ok, why?}; the stations have her with the next list.
     */
    target(what, id, o = {}) {
      if (phase !== 'run' || ended || !world) return { ok: false, why: 'Targets go in while the exercise runs.' };
      const r = what === 'add' ? world.addTarget(id ?? {}) : what === 'steer' ? world.steerTarget(id, o)
        : what === 'move' ? world.moveTarget(id, o) : what === 'remove' ? { ok: world.removeTarget(id) } : { ok: false, why: 'No such order.' };
      return r.ok ? { ok: true, id: r.ship?.id ?? id } : { ok: false, why: r.why ?? 'That target has left the exercise.' };
    },
    /** The instructor's drifting objects (js/flotsam.js), in his frame. */
    objects() { return world ? world.flotsam.map((o) => ({ ...o })) : []; },
    /** Puts a drifting object in at {kind, e, n}, or takes one out (`remove`, id): {ok, id?, why?}. */
    object(what, o) {
      if (phase !== 'run' || ended || !world) return { ok: false, why: 'Objects go in while the exercise runs.' };
      if (what === 'remove') return world.removeObject(o) ? { ok: true, id: o } : { ok: false, why: 'That object is gone.' };
      const r = what === 'add' ? world.addObject(o) : { ok: false, why: 'No such order.' };
      return r.ok ? { ok: true, id: r.obj.id, n: r.objs?.length ?? 1 } : r;
    },
    /**
     * A man overboard from ship `seatNo` (side −1 port, 1 starboard): the instructor's own ship, or a
     * trainee's on the bridge. False when there is no one to tell, or her run is over.
     */
    mob(seatNo, side = 1) {
      const seat = seats.get(seatNo);
      if (!seat || phase !== 'run' || ended || (vtsSeat && seat === mine)) return false;
      if (seat === mine) {
        if (!session || session.result || session.mob.state !== 'idle') return false;
        session.mob.start({ side: side < 0 ? -1 : 1 });
        return true;
      }
      // Her bridge, if her reports show her run going on and no one in the water; again until they show it.
      const c = world.shipOf(seat.seat)?.controls;
      if (seat.state !== 'human' || !seat.peer || mobs.has(seat.seat) || c?.over || (c?.mob && c.mob !== 'idle')) return false;
      mobs.set(seat.seat, { side, text: `Man overboard ${side < 0 ? 'port' : 'starboard'} side!`, at: realT, next: realT });
      link.send(MSG.cmd, encodeCmd({ kind: 'mob', side, text: mobs.get(seat.seat).text }), seat.peer);
      mobs.get(seat.seat).next = realT + MOB_GAP_S;
      return true;
    },
    /**
     * An order to ship `seatNo`'s pilot boat (PILOT_ORDERS): the instructor's own ship's at once, a
     * trainee's on her bridge. False when there is no one to tell, or her run is over (or, on his own
     * ship, the boat could not take it).
     */
    pilot(seatNo, order) {
      const seat = seats.get(seatNo);
      if (!seat || phase !== 'run' || ended || !PILOT_ORDERS.includes(order) || (vtsSeat && seat === mine)) return false;
      if (seat === mine) return !!session && !session.result && applyPilotOrder(session, order, session.time);
      const c = world.shipOf(seat.seat)?.controls;
      if (seat.state !== 'human' || !seat.peer || c?.over) return false;
      link.send(MSG.cmd, encodeCmd({ kind: 'pilot', order, text: PILOT_ORDER_TEXT[order] }), seat.peer);
      return true;
    },
    /**
     * A fault on ship `seatNo` (FAULT_CODES), or cleared (`clear`; 'all' clears every one): the
     * instructor's own ship, or a trainee's on her bridge, again until her reports show it. Options: a
     * jam's `angle` (°), a spoofed fix's `offset` ([m east, m north]) and `jump`. False when there is no
     * one to tell, or her run is over.
     */
    fault(seatNo, fault, { clear = false, angle = null, offset = null, jump = false } = {}) {
      const seat = seats.get(seatNo);
      if (!seat || phase !== 'run' || ended || (vtsSeat && seat === mine)) return false;
      if (fault === 'all' ? !clear : !FAULT_CODES.includes(fault)) return false;
      if (seat === mine) {
        if (!session || session.result) return false;
        if (clear) session.faults.clear(fault);
        else session.faults.inject(fault, { angle, offset, jump });
        return true;
      }
      const c = world.shipOf(seat.seat)?.controls;
      if (seat.state !== 'human' || !seat.peer || c?.over) return false;
      const cmd = encodeCmd({ kind: 'fault', fault, clear, angle, offset, jump });
      faultSends.set(`${seat.seat}:${fault}`, { seat: seat.seat, fault, clear, cmd, at: realT, next: realT + MOB_GAP_S });
      link.send(MSG.cmd, cmd, seat.peer);
      return true;
    },
    /**
     * The instructor moves ship `seatNo` (a trainee's with her station on the link, or her own) to the
     * overview's (e, n), on the heading she had, at her speed: her station has her there with the take, on
     * the autopilot. `respawn`: to a start (the area's, or beside the fleet's lead), stopped; a run a
     * grounding, a collision or leaving the area ended goes on from there (RESPAWN_KINDS). Returns
     * {ok, why?}.
     */
    move(seatNo, at = {}, { respawn = false } = {}) {
      const seat = seats.get(seatNo);
      if (!seat || phase !== 'run' || ended || !world) return { ok: false, why: 'Ships are moved while the exercise runs.' };
      if (vtsSeat && seat === mine) return { ok: false, why: 'The VTS has no ship.' };
      const own = seat === mine;
      const ship = own ? session?.own : world.shipOf(seat.seat);
      if (!ship) return { ok: false, why: `${seat.name} is not in the exercise.` };
      if (!own && !seat.peer) return { ok: false, why: `${seat.name} has no trainee on her bridge just now.` };
      const over = own ? !!session.result : seat.state === 'out' || !!ship.controls?.over;
      const result = own ? session.result : debriefs.get(seat.seat)?.result ?? null;
      if (over && !respawn) return { ok: false, why: `The run of ${seat.name} is over: Respawn puts her back at a start.` };
      if (over && !result) return { ok: false, why: `The result of ${seat.name} is not in yet: a moment.` };
      if (over && !RESPAWN_KINDS.includes(result.kind)) return { ok: false, why: `The run of ${seat.name} cannot go on: ${result.text}` };
      const pose = respawn ? world.startFor(ship.spec)
        : { e: at.e, n: at.n, heading: Number.isFinite(at.heading) ? at.heading : ship.heading, speed: Math.max(0, ship.speed ?? 0), telegraph: own ? ship.telegraph : ship.controls?.telegraph ?? ship.telegraph };
      if (!pose) return { ok: false, why: 'No clear water at the start just now.' };
      if (respawn) Object.assign(pose, { speed: 0, telegraph: 0 });
      const r = world.moveSeat(seat, pose, { revive: over });
      if (!r.ok) return r;
      if (over) {
        // Her run goes on: the result the host had of it goes, and the roster says so before the take.
        debriefs.delete(seat.seat);
        struck.delete(seat.seat);
        regrade.delete(seat.seat);
        if (seat.peer) heardEnd.delete(seat.peer);
        tellSeats();
        ev.emit('debrief', { seat: seat.seat, gone: true });
      }
      const hdg = String(Math.round(pose.heading) % 360).padStart(3, '0');
      if (own) {
        if (!session.relocate(pose, over ? { revive: true, note: 'Put back at a start: the run goes on, on the autopilot.' } : {})) return { ok: false, why: 'She could not be moved.' };
        return { ok: true };
      }
      const text = respawn ? `The instructor has put ${seat.name} back at a start${over ? ': your run goes on' : ''}, stopped, on the autopilot.`
        : `The instructor has moved ${seat.name}: on the autopilot, heading ${hdg}.`;
      if (r.state) link.send(MSG.cmd, encodeCmd({ kind: 'take', text, state: r.state, move: respawn ? 'respawn' : 'move' }), seat.peer);
      seat.retakeAt = realT;
      ev.emit('note', respawn ? `${seat.name}: back at a start.` : `${seat.name}: moved.`);
      return { ok: true };
    },
    /** The instructor's VHF call (a string), or her ship's GMDSS set's ({ text, ch, dsc, at }). */
    say(x) {
      const m = decodeSay(encodeSay(x));
      if (!m || phase !== 'run' || ended) return false;
      if (session) {
        m.at ??= latLonOf(session.own);
        m.ah = aerial();
      }
      call(mine, m);
      return true;
    },
    /** Whether VHF voice works on this exercise's link (a direct one). */
    get voice() { return voiceOn(link); },
    /** The instructor's ship's word on a towline: `fast` (her tug's line passed) or `go` (her lines let go). */
    line(op) {
      if (!LINE_OPS.includes(op) || !session || session.result || phase !== 'run' || ended || vtsSeat) return false;
      return towline(mine, op) !== null;
    },
    /** The lines her ship has (js/net/towline.js), as her station shows them. */
    get towLines() { return mine ? linesFor(mine.seat) : []; },
    /** The instructor's ship's search assignment as On-Scene Coordinator ({ area, spacingM, object, ids }). */
    sar(x) {
      const m = decodeSarPlan(encodeSarPlan(x ?? {}));
      if (!m || !session || session.result || phase !== 'run' || ended || vtsSeat) return false;
      return osc(mine, m);
    },
    /** The instructor's ship's signal lamp keyed on or off ({ on, w, a }: js/lamp.js `key`): every station sees it. */
    lamp(x) {
      const m = decodeLamp(encodeLamp(x ?? {}));
      if (!m || !session || session.result || phase !== 'run' || ended || vtsSeat) return false;
      beam(mine, m);
      return true;
    },
    /**
     * A block of the instructor's voice on her set's RT ({ ch, n, a, pw, e }), from where her ship is (`at`):
     * false when another ship has the channel, or the exercise is not running.
     */
    talk(x) {
      const m = decodeTalk(encodeTalk(x ?? {}));
      if (!m || !session || session.result || phase !== 'run' || ended || !voiceOn(link)) return false;
      const at = Array.isArray(x.at) && x.at.length === 2 && x.at.every(Number.isFinite) && Math.abs(x.at[0]) <= 90 && Math.abs(x.at[1]) <= 180 ? x.at : latLonOf(session.own);
      return talked(mine, { ...m, at, ah: aerial() });
    },
    /**
     * The instructor ends the exercise for every station: each run is over and its debrief comes back;
     * the world stops. The link stays open until the host closes.
     */
    end() {
      if (phase !== 'run' || ended) return false;
      ended = true;
      mobs.clear();
      faultSends.clear();
      // The clock goes with the exercise: no ask stands.
      if (vote.ask) { vote.stop('over'); ev.emit('warp-ask', null); }
      link.send(MSG.end, endMsg(END_TEXT));
      if (session && !session.result) session.end('You ended the exercise.');
      return true;
    },
    /**
     * Each seat's ship for the instructor's cards: where she is, her heading and speed over the ground,
     * the bridge's controls as last reported, and her under-keel clearance from the chart.
     */
    cards() {
      return seats.list.filter((seat) => !(vtsSeat && seat === mine)).map((seat) => {
        const base = { seat: seat.seat, id: seat.id, name: seat.name, ship: seat.ship, role: seat.role, state: seat.state, mine: seat === mine };
        const ship = !world ? null : seat === mine ? session?.own : world.shipOf(seat.seat);
        if (!ship) return base;
        const h = ship.heading * Math.PI / 180, v = ship.speed ?? 0;
        const ve = v * Math.sin(h) + (ship.drift?.[0] ?? 0), vn = v * Math.cos(h) + (ship.drift?.[1] ?? 0);
        const controls = seat === mine
          ? { rudder: ship.rudder ?? 0, helm: ship.helm ?? 0, telegraph: ship.telegraph ?? 0, steerMode: session.steering.mode, setHeading: session.steering.setHeading ?? null }
          : ship.controls ?? null;
        const depth = area.depthAt?.(ship.e, ship.n);
        const draught = ship.spec?.T;
        return {
          ...base, e: ship.e, n: ship.n, heading: ship.heading, sog: Math.hypot(ve, vn), cog: ((Math.atan2(ve, vn) * 180 / Math.PI) + 360) % 360,
          controls, ukc: Number.isFinite(depth) && Number.isFinite(draught) ? depth - draught : null,
          mob: seat === mine ? session?.mob?.state ?? null : ship.controls?.mob ?? null,
          // The faults on her (js/faults.js keys): her own session's, or as her reports show them.
          faults: seat === mine ? session?.faults?.active ?? [] : ship.controls?.faults ?? [],
          over: seat === mine ? !!session?.result : !!ship.controls?.over,
          // How far she sees (nm) as the shared clock last reckoned it where she is (null off a shared sea).
          sees: visSeen.get(seat.seat) ?? null,
          // Her passage made good (0–1) on a voyage with a plan (the Mediterranean's), else null: whole once
          // her run has ended by it (her debrief's word), short of it till then.
          made: madeOf(seat, ship),
          L: ship.spec?.L ?? null, B: ship.spec?.B ?? null
        };
      });
    },
    /** The host leaves: an exercise under way ends for every station. */
    close() {
      if (closed) return;
      closed = true;
      if (phase === 'run' && !ended) link.send(MSG.end, endMsg(END_TEXT));
      else if (phase !== 'run') link.send(MSG.end, encodeEnd({ text: 'The instructor has closed the exercise.' }));
      for (const off of offs.splice(0)) off();
      world?.close();
    }
  };
}

/**
 * A ship's station: says hello until the host seats it, keeps a mirror of the host's traffic, runs its
 * own session to the host's clock and reports its ship.
 * @param {object} link a netplay Session, as guest
 * @param {{ship:string, loading:string, name:string, rejoin?:string, proof?:string|null, keep?:() => void}} me
 *   the ship she asks for, and her rejoin keys (rejoinKeys)
 * @param {{now?: () => number}} [o] the page's clock in ms (the tests give their own)
 */
/** The same visibility, sea and rain. */
const sameWeather = (a, b) => a.visibility === b.visibility && a.sea === b.sea && a.precip === b.precip;

/** What a trainee's bridge is told of the instructor's order to her pilot boat. */
const PILOT_ORDER_TEXT = Object.freeze({
  call: 'The pilot station has sent the pilot boat to you.', port: 'The pilot boat asks for the ladder on your port side.',
  starboard: 'The pilot boat asks for the ladder on your starboard side.', late: 'The pilot station says the pilot is late.',
  recall: 'The pilot station has recalled the pilot boat.'
});
/** The instructor's order to a session's pilot boat (js/pilot.js); true when the boat took it. */
export function applyPilotOrder(session, order, time) {
  const p = session.pilot;
  if (!p) return false;
  if (order === 'call') return p.call(time);
  if (order === 'port' || order === 'starboard') return p.setSide(order === 'port' ? -1 : 1, time);
  return p.order(order, time);
}
/** A station's drifting objects when the host has none. */
const NO_FLOTSAM = Object.freeze([]);

/** A station with no word from the host on her lines' pull for this long (ms) has none. */
const TOW_STALE_MS = 2000;

export function createNetStation(link, me, { now = () => performance.now() } = {}) {
  const ev = emitter();
  let setup = null, mirror = null, clock = null, session = null, seat = null, seatList = [];
  let helloClock = HELLO_GAP_S, hellos = 0, relinkClock = RELINK_S, reqClock = 0, ownClock = 0, n = 0, wanted = null, closed = false, starting = false, mirrorFor = null;
  // hostOff: the host's clock less hers (ms), from the snapshot that came quickest in the last
  // OFF_WINDOW_MS (each's `t` less when it came; a late one never moves it back, and the clocks' drift
  // over days does not build up). endT: her run's end on the host's clock, taken as it ended:
  // whether a verdict of his on her ship that never reached her came first, the host paused, at a warp or
  // stalled in between or not.
  let hostOff = -Infinity, endT = null, endTaken = false;
  const seenOff = [];
  /** Whether her set hears a call from where the host says the caller was (one that does not say: yes). */
  const inReach = (m) => !m.at || !session?.dsc?.signal || session.dsc.signal({ at: m.at, ah: m.ah, pw: m.pw }) > 0;
  /** Her run ended at local time `ms` (the first call only). */
  const endAt = (ms) => {
    if (endTaken) return;
    endTaken = true;
    endT = Number.isFinite(hostOff) ? Math.max(0, ms + hostOff) : null;
  };
  // `crewRole`: she is aboard her seat's ship as one of her crew (js/net/crew.js), not her master: her ship
  // is run on her master's station and shown here as the host passes it on; her wheel goes to him.
  // `crewHeld`: until when (ms) her own wheel stands here over his reports (they lag her orders).
  // `crewMoved`: her wheel moved by her hand and not yet seen on her own frame (until when, ms): it stands
  // over his reports until then too, however long that frame is in coming.
  let crewRole = null, crewHeld = -Infinity, crewMoved = -Infinity, crewEnd = false;
  // Her place asked again in the muster (repick): its count, and the hello's clock until a set-up answers it.
  let pickN = 0, picking = false, pickClock = 0;
  // The muster as the host last told it: the places locked or not, and its last lines (`n` the newest's).
  // `readyWant`: her ready mark as she last set it, sent again until the roster shows it (`readyClock`,
  // `readyFor`: the gap's clock and how long she has been sending it).
  const muster = { locked: false, lines: [], n: 0 };
  let readyWant = null, readyClock = 0, readyFor = 0;
  let take = null, told = false, downSince = null, lastOrders = '', startT0 = 0, wx = null, summary = null, debriefClock = 0, debriefMsg = null, debriefGap = DEBRIEF_GAP_S;
  // The page's time (ms) of the host's last good snapshot in her run: on relays the other stations'
  // reports keep netplay's link up after the host has gone, so his own word is what counts. A stall of
  // her own page (a sleeping laptop) is not his silence: the watch starts again after one.
  // (`snapHeard`: the host's last snapshot, her run over or not.)
  let hostHeard = null, lastTickMs = null, snapHeard = -Infinity;
  /** Her ask for real time, sent again until the host says it is heard (one message may be lost). */
  let slow = null, warpSeq = 0;
  // The page's way to have the chart ready where she is about to be (attach), and the take waiting on it.
  let prepare = null, takeWait = null;
  // The weather as the host last told it (the exercise's, and round single ships on a shared sea), the
  // one she is in, and when she last looked where she is.
  let wxBase = null, wxRegions = [], lookClock = 0;
  // The shared clock's last ask she was asked about (and whether her page shows it), and why it last
  // went back to ×1 (null: not yet heard).
  let warpAsked = 0, askShown = false, warpWhy = null, warpK = -1;
  /** The weather where her ship is now, in the exercise's `base` and the `regions` round single ships. */
  function wxAt(base, list) {
    const own = session?.own;
    return own && list.length ? weatherAt(base, list, ...session.projection.toLatLon(own.e, own.n)) : base;
  }
  /**
   * Her weather where her ship is now. A fog bank is the place's: as it began there (its step), for
   * every bridge in it, whenever she is there (her start, a ship she takes over, one she sails into: a
   * fog bank has an edge). `told`: the instructor has just changed it where she is. `start`: her run
   * begins in it, or she has a ship taken over in it (no news to her).
   */
  function weatherHere(told, start = false) {
    if (!wxBase) return;
    const w = wxAt(wxBase, wxRegions);
    const patch = { visibility: w.visibility, sea: w.sea, precip: w.precip };
    if (!session) { wx = patch; visK = w.vk; return; }
    const fresh = w.vk !== visVk && !!VISIBILITY[w.visibility]?.bank;
    visVk = w.vk;
    if (sameWeather(session.options, patch) && !fresh) return;
    if (session.setWeather(patch, { visFrom: w.vk * STEP - startT0, fresh, quiet: start }) && !start) {
      ev.emit('note', told ? 'The instructor has changed the weather.' : 'The weather has changed where you are.');
    }
  }
  /** The shared clock as a snapshot has it: an ask for her leave, or why it went back to real time. */
  function warpState(v) {
    if (v.id !== warpAsked) {
      warpAsked = v.id;
      // A new ask (not hers) wants her leave; with none standing, the question goes (once).
      // Only a ship on her run has a say: one whose run is over is not asked.
      const asked = v.id && v.by !== seat?.seat && session && !session.result && seat?.state === 'human' && !crewRole;
      if (asked || askShown) ev.emit('warp-ask', asked ? { id: v.id, want: v.want, by: seatList.find((x) => x.seat === v.by)?.name ?? 'A ship' } : null);
      askShown = !!asked;
    }
    if (warpWhy !== null && v.why && v.why !== warpWhy) ev.emit('note', WARP_TEXT[v.why]);
    warpWhy = v.why;
  }
  /**
   * Whether the traffic at `p` is hers to draw (her mirror's `near`): on a sea whose frame moves, within
   * BUBBLE_GUIDE.interestM of her ship, and once drawn until interestOutM. The traffic of a bubble
   * hundreds of miles off is named in the snapshots and never drawn here.
   */
  const interest = (p, drawn) => {
    const own = session?.own;
    if (!frame.moves || !own) return true;
    return Math.hypot(p.e - own.e, p.n - own.n) < (drawn ? BUBBLE_GUIDE.interestOutM : BUBBLE_GUIDE.interestM);
  };
  /**
   * Her ship as the host has her now (a take). On a sea whose frame moves, only once the chart round
   * that place is here: adopted far off on the overview alone she would be aground in deep water. If it
   * never comes she stays as she is; the host sees her reports elsewhere and gives the take again.
   */
  function adoptTake(state, how = null) {
    if (!session) { take = state; return; }
    if (!frame.moves || !prepare) { adopted(state, how); return; }
    const [lat, lon] = frame.room.toLatLon(state.e, state.n), ready = prepare(lat, lon);
    if (ready === true) { takeWait = null; adopted(state, how); return; }
    // Her run waits (no steps, no reports) until it is: then her ship as the host had her, run on to now.
    const mine = takeWait = Promise.resolve(ready).catch(() => false);
    mine.then((ok) => {
      if (takeWait !== mine || !session || (session.result && how !== 'respawn') || closed) return;
      takeWait = null;
      if (ok) adopted(state, how);
      else end('The chart where the host has your ship could not be loaded: the exercise is over for this station.');
    });
  }
  /** Her ship where the host has her: in the weather there as it began there (not one she sails into). */
  function adopted(state, how = null) {
    const p = frame.in(state);
    if (!how) session.adopt(p);
    else if (session.relocate(p, how === 'respawn' ? { revive: true, note: 'Put back at a start by the instructor: the run goes on, on the autopilot.' } : {}) && how === 'respawn') revived();
    weatherHere(false, true);
  }
  /**
   * The instructor has put her back at a start (a respawn) and her run goes on: its end is to be told
   * again when it comes, and the host's time she was out of it is skipped, not run through.
   */
  function revived() {
    told = false;
    debriefMsg = null;
    endTaken = false;
    endT = null;
    clock?.skipTo(session.time, now());
    ev.emit('revived');
  }
  let soundCursor = 0;
  /** The wire's frame (js/net/frame.js), from the first set-up: her session follows her own frame with it. */
  let frame = createWireFrame();
  /** A host's rows (snapshot or list) into her frame. */
  const inFrame = (rows) => (frame.moves ? rows.map((r) => frame.in(r)) : rows);
  /**
   * The latest weather inject she has (host step), and the host step its visibility began; the newest
   * inject's step she has heard a `b3d:wx` of; the step the visibility she has began (her fog bank's).
   */
  let wxK = 0, visK = 0, heardK = 0, visVk = 0;
  // The host's last word on her lines' pull (ms): with none for TOW_STALE_MS, no pull.
  let towAt = -Infinity;
  const offs = [];
  const fromHost = (from) => !!from && !!link.hostId && from.id === link.hostId;
  const ask = (what) => {
    if (reqClock > 0) { wanted = what; return; }
    reqClock = REQ_GAP_S;
    wanted = null;
    link.sendToHost(MSG.req, encodeReq(what));
  };
  const hello = () => link.sendToHost(MSG.hello, encodeHello(me));
  /** Her place in set-up `m` (her ship's seat, type, loading and name, and her role aboard), to tell a change. */
  const placeOf = (m) => {
    const row = m && m.you >= 0 ? m.seats.find((x) => x.seat === m.you) : null;
    return row ? `${m.crew ?? ''}:${row.seat}:${row.ship}:${row.loading}:${row.name}` : '';
  };
  /** Whether the host's roster has her marked ready in the muster (as her ship's master, or as one of her crew). */
  const readyMark = () => {
    const row = seat && seatList.find((x) => x.seat === seat.seat);
    return !!row && (crewRole ? !!row.crewReady?.includes(crewRole) : !!row.ready);
  };
  /** Hello on the link (netplay) again; the next no sooner than RELINK_S, or RELINK_HELLOS hellos, from now. */
  const relink = () => { relinkClock = 0; hellos = 0; link.announceProfile?.(); };
  /** Another trainee's ship (or the instructor's) sounds what her bridge sounds: none of the fog log's own for her. */
  const bridged = (ship) => { const no = shipSeat(ship.id); return no !== null && seatList.some((x) => x.seat === no && x.state === 'human'); };
  /** Her run is over from outside (the host's end, or the host gone): the debrief, and no more reports. */
  function end(text) {
    if (session && !session.result) { endAt(now()); session.end(text); }
    tellResult();
    closed = true;
    // Her say on the clock goes with her run.
    if (askShown) { askShown = false; ev.emit('warp-ask', null); }
    ev.emit('ended', text);
  }
  /** Her result, once, with her debrief's summary for the instructor's table. */
  function tellResult() {
    if (told || !session?.result) return;
    told = true;
    // A crew's run is her master's: his station's debrief is the ship's.
    if (crewRole) return;
    let sum = null;
    try { sum = summary?.() ?? null; } catch (err) { console.warn('[net] debrief summary', err); }
    debriefMsg = encodeDebrief(session.result, sum, endT, { regrades: true });
    debriefClock = 0;
    debriefGap = DEBRIEF_GAP_S;
    link.sendToHost(MSG.debrief, debriefMsg);
  }
  const report = () => {
    const k = Math.round((session.time + clock.offset) / STEP);
    const flags = ownFlags({ mob: session.mob?.state, over: !!session.result, faults: session.faults?.active });
    link.sendToHost(MSG.own, encodeOwn({ n: ++n, k, own: frame.out(session.own), steerMode: session.steering.mode, setHeading: session.steering.setHeading ?? 0, flags, sees: session.vis?.nm }));
  };
  /**
   * Her result again until the host's roster says it has it (her seat out is not that: the host's own
   * verdict on her may have put her out first), her run over by her own or the host's end.
   */
  function resendDebrief(dt) {
    if (!debriefMsg || seat?.debriefed) return;
    debriefClock += dt;
    // Each gap twice the last, up to DEBRIEF_MAX_GAP_S: a host that never says it has it is not sent it for ever.
    if (debriefClock >= debriefGap) { debriefClock = 0; debriefGap = Math.min(debriefGap * 2, DEBRIEF_MAX_GAP_S); link.sendToHost(MSG.debrief, debriefMsg); }
  }

  offs.push(link.on(MSG.setup, (data, from) => {
    if (!fromHost(from)) return;
    const m = decodeSetup(data);
    if (!m) return;
    const first = !setup;
    // The room's frame is the room's for its life: a set-up that says otherwise is not his.
    if (!first && String(m.fr) !== String(setup.fr)) return;
    seatList = m.seats;
    // Her place is the host's to say until her run is made: in the muster it may change (repick).
    const mustering = !session && !starting;
    if (first || mustering) crewRole = m.crew ?? null;
    const mineNow = m.you >= 0 ? m.seats.find((x) => x.seat === m.you) : null;
    // Her ask for another place answered, or the instructor's hand gave her another (no ask of hers
    // standing): her hello says the place she has (asked again from there).
    const answered = picking && (m.pick ?? 0) >= pickN;
    if (answered) picking = false;
    if ((answered || !picking) && mineNow && mustering) Object.assign(me, crewRole ? { crew: crewRole, name: mineNow.name } : { crew: null, ship: mineNow.ship, loading: mineNow.loading, name: mineNow.name });
    // Her place changed (by her ask or the instructor's hand): her ready mark went with it.
    if (!first && mustering && placeOf(m) !== placeOf(setup)) readyWant = null;
    if (first) frame = wireFrameFrom(m.fr);
    setup = m;
    if (mineNow) {
      if (!seat) me.keep?.();
      seat = mineNow;
    } else if (seat && !session && !starting) seat = null;   // no seat for her (any more): hello again
    // Her traffic is kept as seen from her own seat (made afresh if her seat changed before her run).
    if (seat && (!mirror || (mirrorFor !== seat.id && !session && !starting))) { mirror = createRemoteTraffic({ selfId: seat.id, near: interest }); mirrorFor = seat.id; }
    if (first) ev.emit('setup', m);
    // In the muster a set-up again may bring her another place or other conditions.
    else if (mustering) ev.emit('place', m);
    ev.emit('seats', seatList);
    begin();
  }));
  // The muster as the host has it: the places locked or not, and its lines. A line missed on the way (one
  // numbered past the last she has) is asked for again: the host sends all it keeps.
  offs.push(link.on(MSG.muster, (data, from) => {
    if (!fromHost(from) || closed || session || starting) return;
    const m = decodeMuster(data);
    if (!m) return;
    let changed = m.locked !== muster.locked;
    muster.locked = m.locked;
    const have = new Set(muster.lines.map((x) => x.n));
    for (const x of m.lines) if (!have.has(x.n)) { muster.lines.push(x); changed = true; }
    if (changed) {
      muster.lines.sort((a, b) => a.n - b.n);
      if (muster.lines.length > CHAT_KEEP) muster.lines.splice(0, muster.lines.length - CHAT_KEEP);
    }
    // Every line from the oldest the host still keeps up to its newest: one missing, she asks again.
    const lo = Math.max(1, m.n - CHAT_KEEP + 1), got = new Set(muster.lines.map((x) => x.n));
    muster.n = Math.max(muster.n, m.n);
    for (let n = lo; n <= m.n; n++) if (!got.has(n)) { ask('muster'); break; }
    if (changed) ev.emit('muster', { locked: muster.locked, lines: muster.lines.slice() });
  }));
  /**
   * The exercise is on and her ship has its start: the page makes her session (attach). Her run starts
   * at the host's time of the set-up, once she has heard the weather it names (a `b3d:wx` the host sends
   * ahead of it and every WX_GAP_S: one lost, the next), so she begins in the weather round her ship.
   */
  function begin() {
    const m = setup;
    if (!m?.on || !seat?.start || session || starting || m.wk > heardK) return;
    {
      starting = true;
      const t0 = startT0 = m.k * STEP;
      visVk = m.vk;
      // Her run starts in the weather as it is now (the set-up's options); a fog bank closes in from
      // the host's step its visibility began, as for every other ship.
      if (m.wk >= wxK) { wxK = m.wk; visK = m.vk; }
      ev.emit('start', {
        setup: m, seat,
        // `at`: where her run begins in the wire's frame, the ship she takes over under way if the host said (js/net/frame.js chartAt).
        // `start`: the ship she takes over under way if the host has said so by the time her run is made.
        net: {
          traffic: mirror, specSeed: seatSpecSeed(m.seed, seat.seat), name: seat.name, get start() { return take ?? seat.start; },
          seat, t0, date0: m.d0 ?? null, bridged, visFrom: m.vk * STEP - t0, frame, at: () => take ?? seat.start, crew: crewRole,
          // Signals on the host's clock follow a retake too (clock.skipTo changes the offset).
          get hostOffset() { return clock?.offset ?? t0; }
        }
      });
    }
  }
  offs.push(link.on(MSG.seats, (data, from) => {
    if (!fromHost(from)) return;
    const list = decodeSeats(data);
    if (!list) return;
    seatList = list;
    if (seat) {
      const now = list.find((x) => x.seat === seat.seat);
      // Netplay took her for gone in the muster and her seat is free again: she says hello again.
      if (!now && !session && !starting) seat = null;
      else if (now) seat = now;
    }
    ev.emit('seats', seatList);
    // Her ship is out in the host's world while her run goes on (run down while her link was away, or
    // given to another): her run is over too.
    if (seat?.state === 'out' && session && !session.result) {
      // (The host's verdict on her, when that is what put her out: her result, the strike that said so lost.)
      if (seat.hit) { endAt(now()); session.strike(seat.hit.with, seat.hit.text); }
      end(`The run of ${seat.name} in this exercise is over.`);
    }
  }));
  // Her ship as her master's station has her (a crew's): her wheel, the order she gave last, stands over his
  // reports until he has had it.
  offs.push(link.on(MSG.crew, (data, from) => {
    if (!fromHost(from) || closed || !crewRole) return;
    const m = decodeOwn(data);
    if (!m) return;
    if (m.controls.over) crewEnd = true;
    if (!session || session.result || takeWait || !clock) return;
    const t = now();
    session.follow(frame.in(m.pose), m.controls, { keepWheel: t < crewHeld || t < crewMoved });
  }));
  offs.push(link.on(MSG.bridge, (data, from) => {
    if (!fromHost(from) || closed) return;
    const o = decodeOrder(data);
    if (o) ev.emit('bridge', o);
  }));
  offs.push(link.on(MSG.ships, (data, from) => {
    if (!fromHost(from) || !mirror) return;
    const m = decodeShips(data);
    if (m && !mirror.applyShips({ ...m, add: inFrame(m.add) })) ask('ships');
  }));
  // The host has heard her ask for real time: no more of it.
  offs.push(link.on(MSG.warp, (data, from) => {
    if (!fromHost(from) || closed) return;
    const m = decodeWarp(data);
    if (m?.ack && slow?.seq === m.ack) slow = null;
  }));
  offs.push(link.on(MSG.snap, (data, from) => {
    if (!fromHost(from)) return;
    // The host heard again after a silence, her result not his yet (her run ended by her or by him): sent
    // again now, the gaps from the first.
    if (debriefMsg && !seat?.debriefed && now() - snapHeard > DEBRIEF_GAP_S * 1000) {
      debriefGap = DEBRIEF_GAP_S;
      debriefClock = 0;
      link.sendToHost(MSG.debrief, debriefMsg);
    }
    snapHeard = now();
    if (closed) return;
    const m = decodeSnap(data);
    if (!m) return;
    downSince = null;
    hostHeard = now();
    if (m.t !== undefined) {
      seenOff.push({ at: hostHeard, off: m.t - hostHeard });
      while (seenOff.length > 1 && seenOff[0].at < hostHeard - OFF_WINDOW_MS) seenOff.shift();
      hostOff = -Infinity;
      for (const o of seenOff) hostOff = Math.max(hostOff, o.off);
    }
    // Snapshots and no exercise here: the set-up that started it went missing.
    if (!session && !starting && seat) { ask('setup'); return; }
    if (!mirror || !clock) return;
    // The clock's ask, and why it went back to real time: from every snapshot no older than the last,
    // a paused host's too (the clock takes nothing from those).
    if (m.v && m.k >= warpK) { warpK = m.k; warpState(m.v); }
    const hostT = clock.onSnap(m.k, m.w, m.p, now());
    if (hostT === null) return;
    // The instructor's drifting objects, where the host has them now (none in the snapshot: none).
    if (session) session.flotsam = m.o ? inFrame(m.o) : NO_FLOTSAM;
    if (mirror.applySnap({ ...m, humans: inFrame(m.humans), ai: inFrame(m.ai) }, clock.local(hostT)).length || mirror.missed(m)) ask('ships');
  }));
  offs.push(link.on(MSG.cmd, (data, from) => {
    if (!fromHost(from)) return;
    const c = decodeCmd(data);
    if (!c) return;
    // The host's verdict on her ship, before her run ended, that reached her after it (her run over, by
    // her or with the host gone): her run graded again on it, and her debrief sent again.
    if (c.kind === 'verdict') {
      if (told && session?.result && session.result.kind !== 'collision') {
        session.strike(c.with, c.text, { late: true });
        told = false;
        tellResult();
        ev.emit('note', c.text);
      }
      return;
    }
    if (closed) return;
    if (c.kind === 'strike') { if (session && !session.result) { endAt(now()); session.strike(c.with, c.text); } }
    else if (c.kind === 'mob') {
      if (session && !session.result && session.mob.state === 'idle') { session.mob.start({ side: c.side }); ev.emit('note', c.text); }
    } else if (c.kind === 'pilot') {
      // The instructor's order to her pilot boat (js/pilot.js); her bridge rigs the ladder.
      if (session && !session.result && applyPilotOrder(session, c.order, session.time)) ev.emit('note', c.text);
    } else if (c.kind === 'fault') {
      // The instructor's fault: its alarm says what it is (a spoofed fix says nothing). Once: the same
      // command again (until her report reaches the host) changes nothing.
      const f = session && !session.result ? session.faults : null;
      if (f && c.clear) f.clear(c.fault);
      else if (f && !f.active.includes(c.fault)) f.inject(c.fault, { angle: c.angle, offset: c.offset, jump: c.jump });
    } else if (c.kind === 'line') {
      // The host's word on a towline (js/net/towline.js): in her record and on her screen.
      if (session && !session.result) session.record.event(session.time, 'note', c.text, { id: 'tow' });
      ev.emit('note', c.text);
    } else if (c.kind === 'take') {
      // Her ship as the host has her now: at once (her chart ready there), or once her session is made.
      // (The instructor's move or respawn: `c.move`.)
      adoptTake(c.state, c.move ?? null);
      ev.emit('note', c.text);
    } else if (c.kind === 'pick') {
      // The place she asked for in the muster could not be given: why (her set-up keeps her where she is).
      ev.emit('note', c.text);
    } else if (session) end(c.text);
    else { closed = true; ev.emit('refused', c.text); }
  }));
  offs.push(link.on(MSG.tow, (data, from) => {
    if (!fromHost(from) || closed || !session || session.result) return;
    const m = decodeTow(data);
    if (!m) return;
    // Her lines' pull on her hull, as the host has it, until its next word.
    session.setTow(m.lines.length ? m : null, m.lines);
    towAt = now();
  }));
  offs.push(link.on(MSG.end, (data, from) => {
    if (!fromHost(from) || closed) return;
    const m = decodeEnd(data);
    if (!m) return;
    // The host's verdict on her ship, when its strike went missing: her result, ahead of the end.
    const hit = seat && m.hits.find((h) => h.seat === seat.seat);
    if (hit && session && !session.result) { endAt(now()); session.strike(hit.with, hit.text); }
    if (session) end(m.text);
    else { closed = true; ev.emit('refused', m.text); }
  }));
  offs.push(link.on(MSG.wx, (data, from) => {
    if (!fromHost(from) || closed) return;
    const m = decodeWx(data);
    // Older than what she has; two injects in one host step (a pause) share a k, and the later counts.
    if (!m || m.k < wxK) return;
    wxK = m.k; visK = m.vk; heardK = Math.max(heardK, m.k);
    // The host sends the weather again every few seconds: the instructor's change is one where she is
    // (the weather there not what it was), not one elsewhere, nor the same again.
    const was = wxBase && wxAt(wxBase, wxRegions);
    wxBase = { visibility: m.visibility, sea: m.sea, precip: m.precip, vk: m.vk };
    wxRegions = m.regions ?? [];
    const now = wxAt(wxBase, wxRegions);
    weatherHere(!was || ['visibility', 'sea', 'precip', 'vk'].some((k) => was[k] !== now[k]));
    begin();
  }));
  offs.push(link.on(MSG.vhf, (data, from) => {
    if (!fromHost(from)) return;
    const m = decodeVhf(data);
    if (!m) return;
    // The VHF window's calls go in her debrief when her set heard them (her own, and those within reach).
    if (session && !session.result && !m.dsc && m.ch === undefined && (m.seat === seat?.seat || inReach(m))) session.record.event(session.time, 'note', `VHF, ${m.from}: ${m.text}`);
    ev.emit('vhf', m);
  }));
  offs.push(link.on(MSG.voice, (data, from) => {
    if (!fromHost(from) || closed || !session || session.result) return;
    const m = decodeVoice(data);
    if (m && m.seat !== seat?.seat) ev.emit('voice', m);
  }));
  offs.push(link.on(MSG.sar, (data, from) => {
    if (!fromHost(from) || closed || !session || session.result) return;
    const m = decodeSarPlan(data);
    if (m && m.osc !== undefined) ev.emit('sar', m);
  }));
  offs.push(link.on(MSG.beam, (data, from) => {
    if (!fromHost(from) || closed || !session || session.result) return;
    const m = decodeBeam(data);
    if (!m || m.id === seat?.id) return;
    const ship = mirror?.byId(m.id);
    if (ship) ev.emit('lamp', { ship, ...m });
  }));
  offs.push(link.on(MSG.sig, (data, from) => {
    if (!fromHost(from) || closed || !session || !clock || session.result) return;
    const m = decodeSig(data);
    if (!m || m.id === seat?.id) return;
    const ship = mirror?.byId(m.id);
    if (ship) session.fog.remote(ship, m.pattern, m.k * STEP - clock.offset);
  }));
  offs.push(link.on('net:down', (m) => {
    downSince ??= now();
    ev.emit('down', typeof m === 'string' ? m : 'the host went quiet');
  }));
  offs.push(link.on('net:up', () => { downSince = null; }));
  offs.push(link.on('closed', () => {
    if (closed) return;
    if (session) end('The link to the instructor\'s station has closed: the exercise is over.');
    else { closed = true; ev.emit('refused', 'The link to the instructor\'s station has closed.'); }
  }));

  return {
    on: ev.on,
    get setup() { return setup; },
    get seat() { return seat; },
    get seats() { return seatList; },
    get clock() { return clock; },
    get mirror() { return mirror; },
    get closed() { return closed; },
    /** Whether her run waits on the chart round a ship she takes over (adoptTake). */
    get taking() { return !!takeWait; },
    /**
     * Her session is made: from now its clock is the host's. `summary()` gives her debrief's summary
     * for the instructor's table (encodeDebrief) once her run is over; `prepare(lat, lon)` has her chart
     * ready round a place she is about to be (resolves true once it is), on a sea whose frame moves.
     */
    attach(s, { summary: sum = null, prepare: ready = null } = {}) {
      session = s;
      summary = sum;
      prepare = ready;
      soundCursor = s.fog.soundsTotal;
      // The weather where her ship begins (a region round her as it was set, not one she sails into).
      if (wxBase) weatherHere(false, true);
      else if (wx && !sameWeather(s.options, wx)) s.setWeather(wx, { visFrom: visK * STEP - startT0 });
      wx = null;
      starting = false;
      clock = createClock({ t0: startT0, lead: onRelays(link) ? 2 * LEAD_S : LEAD_S });
      s.paused = true;
      hostHeard = now();
      if (take) { const t = take; take = null; adoptTake(t); }
    },
    /**
     * One frame (real seconds `dt`, page time `nowMs`): hello until seated, the session to the host's
     * clock, and her ship's report.
     */
    tick(dt, nowMs = now()) {
      if (closed) { resendDebrief(dt); return 0; }
      // The host silent on her lines: no pull from them (the lines kept on her screen until it speaks).
      if (session?.tow?.length && nowMs - towAt > TOW_STALE_MS) { session.setTow(null, session.tow); towAt = Infinity; }
      reqClock = Math.max(0, reqClock - dt);
      if (reqClock === 0 && wanted) ask(wanted);
      relinkClock += dt;
      if (picking && !session && !starting) {
        pickClock += dt;
        if (pickClock >= HELLO_GAP_S) { pickClock = 0; hello(); }
      }
      // Her ready mark, again until the roster shows it (for READY_TRY_S at most).
      if (readyWant !== null && !session && !starting) {
        if (readyMark() === readyWant) readyWant = null;
        else {
          readyClock += dt; readyFor += dt;
          if (readyFor > READY_TRY_S) readyWant = null;
          else if (readyClock >= READY_GAP_S) { readyClock = 0; link.sendToHost(MSG.ready, encodeReady(readyWant)); }
        }
      }
      if (!session && (!seat || (setup?.on && !seat.start))) {
        helloClock += dt;
        if (helloClock >= HELLO_GAP_S) {
          helloClock = 0;
          if (seat) ask('setup');
          else {
            if (++hellos % RELINK_HELLOS === 0) relink();
            hello();
          }
        }
      }
      // The host's roster (netplay's) no longer lists her, in the muster or the run: its silence watch
      // let her go while she is still here. Hello on the link, so it has her (and routes to her) again.
      const players = link.players;
      if (relinkClock >= RELINK_S && players?.length && !players.some((p) => p.id === link.id)) relink();
      // A host gone quiet for HOST_GONE_S: the exercise is over for her (in the muster too).
      if (lastTickMs !== null && nowMs - lastTickMs > STALL_MS && hostHeard !== null) hostHeard = nowMs;
      lastTickMs = nowMs;
      const hostGone = session && !session.result && hostHeard !== null && nowMs - hostHeard >= HOST_GONE_S * 1000;
      if ((downSince !== null && nowMs - downSince >= HOST_GONE_S * 1000) || hostGone) {
        if (session) {
          end('The instructor\'s station has gone: the exercise is over.');
        }
        else { closed = true; ev.emit('refused', 'The instructor\'s station has gone.'); }
        return 0;
      }
      if (!session || !clock) return 0;
      if (session.result) {
        endAt(nowMs);
        // Her run is over: her last report, and the result, again until her seat reads out; no say on the clock.
        if (askShown) { askShown = false; ev.emit('warp-ask', null); }
        if (!told) { report(); tellResult(); }
        else resendDebrief(dt);
        return 0;
      }
      // A ship she takes over far off, her chart there still coming: her run waits for it.
      if (takeWait) return 0;
      if (!clock.synced) return 0;
      const steps = clock.drive(session, nowMs);
      if (session.result) endAt(nowMs);
      // Her ship's sound signals, for every other bridge (the host passes them on).
      soundCursor = ownSounds(session.fog, soundCursor, (x) => link.sendToHost(MSG.sound, encodeSound({ pattern: x.pattern, k: Math.max(0, Math.round((x.at + clock.offset) / STEP)) })));
      // Pause and time warp are the host's: shown as they are.
      session.paused = clock.paused;
      const wi = WARPS.indexOf(clock.warp);
      if (wi >= 0) session.warpIndex = wi;
      // Her ask for real time, the same one, until the host says it is heard (SLOW_ASK_S at most).
      if (slow) {
        if (nowMs - slow.at > SLOW_ASK_S * 1000) slow = null;
        else if (nowMs >= slow.next) { slow.next = nowMs + SLOW_GAP_S * 1000; link.sendToHost(MSG.warp, encodeWarp({ slow: true, seq: slow.seq, ask: slow.ask })); }
      }
      // Her reports: at the link's rate (twice it through the relays at a time warp, where a second of
      // the host's is a fraction of one), and at once when she gives an order.
      if (crewRole) {
        // Her master's run over (his report says so): hers with it.
        if (crewEnd && !session.result) end(`The run of ${seat.name} is over.`);
        return steps;
      }
      ownClock += dt;
      const gap = 1 / (rates(link).own * (onRelays(link) && clock.warp > 1 ? 2 : 1));
      const orders = `${session.own.telegraph}|${session.steering.mode}|${session.steering.setHeading ?? ''}`;
      if (ownClock >= gap || (orders !== lastOrders && ownClock >= ORDER_GAP_S)) {
        ownClock = ownClock >= gap ? Math.min(ownClock - gap, gap) : 0;
        report();
      }
      lastOrders = orders;
      // On a shared sea, her weather is where she is: she may sail into the weather round another ship.
      lookClock += dt;
      if (lookClock >= 1) { lookClock = 0; if (wxRegions.length) weatherHere(false); }
      return steps;
    },
    /** Whether the clock is every ship's (a sea whose frame moves): warp only by their leave. */
    get sharedClock() { return frame.moves; },
    /** The highest time warp (an index of WARPS) on her link: what she may ask for. */
    maxWarp: () => maxWarpIndex(link),
    /** She asks for time warp ×`want` (×1: real time now), on a shared sea. */
    askWarp(want) {
      if (!frame.moves || !seat || closed || !session || session.result) return false;
      // The instructor's run is over: the clock stays real, and she is told so again.
      if (want > 1 && warpWhy === 'over') { ev.emit('note', WARP_TEXT.over); return false; }
      const t = now();
      const seq = ++warpSeq;
      slow = want > 1 ? null : { at: t, next: t + SLOW_GAP_S * 1000, seq, ask: warpAsked };
      link.sendToHost(MSG.warp, encodeWarp(want > 1 ? { want, seq } : { slow: true, seq, ask: slow.ask }));
      return true;
    },
    /** Her yes or no to the ask `id` for time warp. */
    answerWarp(id, yes) {
      if (!frame.moves || !seat || closed) return false;
      link.sendToHost(MSG.warp, encodeWarp({ id, yes, seq: ++warpSeq }));
      // Her yes to more time warp is her word now: no ask for real time still to be sent. After her no, her
      // ask for real time still unheard goes again as a later say (the host takes her says in order, and
      // would have the earlier one as heard already), and takes back the ask she refused: heard before her
      // no (a relay's batches out of order, the no then overtaken), it does what her no would have.
      if (yes) slow = null;
      else if (slow) { slow.seq = ++warpSeq; slow.ask = id; slow.next = 0; }
      return true;
    },
    /** Whether VHF voice works on this exercise's link (a direct one). */
    get voice() { return voiceOn(link); },
    /** Her role aboard her seat's ship as one of her crew ('helm', 'oow'), or null: her master's. */
    get crew() { return crewRole; },
    /**
     * In the muster, her place asked again: a ship of her own (`ship`, `loading`, `name`; its type, loading or
     * name changed, or hers again from a crew's place), or aboard the ship named `name` as one of her crew
     * (`crew`: 'helm', 'oow'). The host answers with her set-up ('place'), and a word ('note') when it cannot.
     * False before she has a place, or once the exercise is on.
     */
    repick({ ship = me.ship, loading = me.loading, name = '', crew = null } = {}) {
      if (closed || session || starting || !seat || setup?.on) return false;
      // The instructor has locked the places: her ask would only be refused.
      if (muster.locked) { ev.emit('note', LOCKED_TEXT); return false; }
      Object.assign(me, { ship, loading, name, crew: CREW_ROLES.includes(crew) ? crew : null, pick: ++pickN });
      picking = true;
      pickClock = 0;
      hello();
      return true;
    },
    /** Her ask for another place is on its way (no answer yet). */
    get picking() { return picking; },
    /** Whether the host's roster has her marked ready in the muster. */
    get ready() { return readyMark(); },
    /** Her ready mark as she has set it and the roster does not show yet (null: none on its way). */
    get readyAsked() { return readyWant; },
    /**
     * In the muster she marks herself ready (`on`), or takes it back: the host's roster shows it. False before
     * she has a place, or once the exercise is on. Her place changed, the mark goes with it.
     */
    setReady(on) {
      if (closed || session || starting || !seat || setup?.on) return false;
      readyWant = !!on; readyClock = 0; readyFor = 0;
      link.sendToHost(MSG.ready, encodeReady(readyWant));
      return true;
    },
    /** The muster as the host last told it: whether the places are locked, and its last lines ({n, from, text}). */
    get muster() { return { locked: muster.locked, lines: muster.lines.slice() }; },
    /** She says a line in the muster (plain text, CHAT_MAX characters at most). False for none, or once it runs. */
    chat(text) {
      if (closed || session || starting || !seat || setup?.on) return false;
      const m = encodeChat(text);
      if (!m.t) return false;
      link.sendToHost(MSG.chat, m);
      return true;
    },
    /**
     * A helmsman's hand on her wheel: it stands over her master's reports until her own frame has seen it
     * (`wheelMoved`), and CREW_HOLD_MS after.
     */
    holdWheel() { if (crewRole === 'helm') crewMoved = now() + CREW_MOVED_MS; },
    /**
     * Whether her wheel moved by her hand since her last frame (js/main.js crewTick, once a frame). Her wheel
     * as it is now is then hers to send, not his report's; it stands over his reports CREW_HOLD_MS from now.
     */
    wheelMoved() {
      const t = now();
      if (!(t < crewMoved)) return false;
      crewMoved = -Infinity;
      crewHeld = Math.max(crewHeld, t + CREW_HOLD_MS);
      return true;
    },
    /**
     * A word or an order on her ship's bridge (js/net/crew.js): the host passes it to the others aboard. A
     * helmsman's wheel stands on her own bridge over her master's reports for CREW_HOLD_MS.
     */
    order(o) {
      const m = encodeOrder(o ?? {});
      if (!decodeOrder(m) || !seat || closed || !session || session.result) return false;
      if (crewRole === 'helm' && o.kind !== 'word') crewHeld = now() + CREW_HOLD_MS;
      link.sendToHost(MSG.order, m);
      return true;
    },
    /** Her master's word on a towline: `fast` (her tug's line passed) or `go` (her lines let go). */
    line(op) {
      if (!LINE_OPS.includes(op) || !seat || closed || !session || session.result) return false;
      link.sendToHost(MSG.line, encodeLine({ op }));
      return true;
    },
    /** The lines her ship has, as the host last said. */
    get towLines() { return session?.tow ?? []; },
    /** Her search assignment as On-Scene Coordinator ({ area, spacingM, object, ids }): the host passes it on. */
    sar(x) {
      const m = encodeSarPlan(x ?? {});
      if (!decodeSarPlan(m) || !seat || closed || !session || session.result) return false;
      link.sendToHost(MSG.sar, m);
      return true;
    },
    /** Her signal lamp keyed on or off ({ on, w, a }: js/lamp.js `key`): the host passes it on to every station. */
    lamp(x) {
      const m = encodeLamp(x ?? {});
      if (!decodeLamp(m) || !seat || closed || !session || session.result) return false;
      link.sendToHost(MSG.lamp, m);
      return true;
    },
    /** A block of her voice on her set's RT ({ ch, n, a, pw, e }): the host passes it on to every station. */
    talk(x) {
      const m = encodeTalk(x ?? {});
      if (!decodeTalk(m) || !seat || closed || !session || session.result || !voiceOn(link)) return false;
      link.sendToHost(MSG.talk, m);
      return true;
    },
    /** Her VHF call (a string), or her GMDSS set's ({ text, ch, dsc, at }): the host passes it on to every station. */
    say(x) {
      const m = encodeSay(x);
      if (!m.text || !seat || closed) return false;
      link.sendToHost(MSG.say, m);
      return true;
    },
    close() { closed = true; for (const off of offs.splice(0)) off(); }
  };
}

/**
 * Own ship's sound signals given since `cursor` (js/fog.js `sounds`), each to `send`; the new cursor.
 * Only a bridge's signals go (BRIDGE_SIGNALS).
 */
function ownSounds(fog, cursor, send) {
  if (cursor >= fog.soundsTotal) return cursor;
  const n = Math.min(fog.sounds.length, fog.soundsTotal - cursor);
  for (let i = fog.sounds.length - n; i < fog.sounds.length; i++) {
    const x = fog.sounds[i];
    if (x.own && BRIDGE_SIGNALS.includes(x.pattern)) send(x);
  }
  return fog.soundsTotal;
}
