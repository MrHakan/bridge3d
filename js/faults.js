/**
 * Faults on own ship, for the instructor to inject (or an exercise): steering, power and the GNSS fix.
 *
 *   · steering  – steering control failure: the follow-up control is lost, so HAND and AUTO no longer
 *                 move the rudder, which stays where it was; NFU, on its own circuit, still works. Injected
 *                 with `nfu: false` it takes NFU too: nothing on the bridge moves the rudder.
 *   · jam       – the rudder jams at the angle it has: nothing moves it until the fault is cleared.
 *   · blackout  – the main switchboard goes dead: the main engine stops and the steering gear has no
 *                 power. After `emergencyS` the emergency generator feeds one steering pump (the rudder
 *                 moves at half its rate); after `restoreS` the main engine can be run again.
 *   · gnssLost  – no fix: the ECDIS keeps her position by dead reckoning from the last fix.
 *   · gnssSpoof – the fix walks away from her true position at `spoofKn` to an offset, and stays
 *                 there. Nothing on the receiver says so: the radar overlay on the chart does.
 * Her steering gear has two pumps (power units). Both run by default; with one, the rudder moves at
 * `onePump` of its rate (a slow pump at its `pumpHealth` share of that), with none it stays where it is.
 * On local control in the steering gear room (`local`, js/emergency-steering.js) the bridge's controls are
 * cut out and the rudder goes to the angle ordered there, at the pumps' rate.
 *
 *   · gyro      – the gyro compass wanders: its heading drifts off hers at `gyroRate` (°/min) to
 *                 `gyroMax`, and stays there. A slow drift trips no alarm. The autopilot steers by it, so
 *                 she turns off by the error; her heading readouts, DR and bearings from the bridge show
 *                 it. Her course over ground against the gyro heading (and the chart) gives it away.
 *
 * The ECDIS's position is `fix` (m east and north): the GNSS fix, or her dead-reckoned position when
 * there is no fix or the mariner chose DR. DR runs on heading and speed through the water from the last
 * fix (or a fix the mariner sets), so it does not know the current.
 *
 * Kept free of the DOM so node tests can run it. The times and rates are this exercise's guides.
 */

import { RUDDER_MAX, rudderRate } from './colreg/sim-core.js';

export const FAULT_GUIDE = Object.freeze({
  /** The emergency generator's power on the switchboard after a blackout (s; SOLAS II-1/42 at most 45 s). */
  emergencyS: 45,
  /** The main engine ready again after a blackout (s). */
  restoreS: 180,
  /** The rudder's rate on one steering pump, as a share of its rate on two. */
  onePump: 0.5,
  /** How fast a spoofed fix walks off her position (kn). */
  spoofKn: 12,
  /** A spoofed fix's offset, when the inject gives none (m east, north): about 1.2 NM to the south-east. */
  spoofOffset: Object.freeze([1500, -1600]),
  /** How fast a wandering gyro drifts off her heading (°/min), and how far it goes when the inject gives no `to` (°). */
  gyroRate: 2,
  gyroMax: 10
});

export const FAULTS = Object.freeze({
  steering: Object.freeze({ label: 'Steering control failure', short: 'STEER', text: 'Steering control failure: HAND and AUTO do not move the rudder. Steer in NFU.' }),
  jam: Object.freeze({ label: 'Rudder jammed', short: 'JAM', text: 'Steering gear failure: the rudder is jammed.' }),
  blackout: Object.freeze({ label: 'Blackout', short: 'BLACKOUT', text: 'Blackout: the main engine has stopped and the steering gear has no power.' }),
  gnssLost: Object.freeze({ label: 'GNSS lost', short: 'GNSS', text: 'GNSS: position lost. The ECDIS is on dead reckoning.' }),
  // Not noted when it begins: her bridge would know. Its end is noted, with how far off the fix was put.
  gnssSpoof: Object.freeze({ label: 'GNSS spoofed', short: 'SPOOF', text: '' }),
  // Not noted when it begins either: a slow drift trips no alarm. Its end is noted, with how far it went.
  gyro: Object.freeze({ label: 'Gyro drifting', short: 'GYRO', text: '' })
});

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const RAD = Math.PI / 180;
const KN = 1852 / 3600;

/**
 * @param {object} own own ship's state (e, n, heading, speed, rudder, helm, telegraph, engine, spec)
 * @param {{steering: {mode: string}, guide?: typeof FAULT_GUIDE, note?: (text: string) => void}} o
 *   the steering modes, the guides, and where a change is noted (the debrief's record)
 */
export function createFaults(own, { steering, guide = FAULT_GUIDE, note = null } = {}) {
  const f = {
    /** Steering control failure since (s of fault time), and whether NFU still works; or null. */
    steering: null,
    /** The rudder angle ordered on local control in the steering gear room (°), or null: bridge control. */
    local: null,
    /** The rudder jammed at `angle` (°), or null. */
    jam: null,
    /** Power: 'main', 'dead' (blackout) or 'emergency' (the emergency generator on); and for how long (s). */
    power: 'main',
    powerClock: 0,
    /** The GNSS: 'ok', 'lost' or 'spoof'; a spoofed fix's offset now and where it walks to (m e, n). */
    gnss: 'ok',
    offset: [0, 0],
    target: [0, 0],
    /** A wandering gyro: its error now and where it drifts to (°, + to starboard) and the most it reached; or null. */
    gyro: null,
    /** The steering pumps running, and each one's share of a sound pump's rate (js/steer-test.js). */
    pumps: [true, true],
    pumpHealth: [1, 1],
    /** The rudder's rate on the pumps running, as a share of its rate on two sound pumps. */
    get pumpShare() {
      return Math.min(1, (f.pumps[0] ? f.pumpHealth[0] : 0) * guide.onePump + (f.pumps[1] ? f.pumpHealth[1] : 0) * guide.onePump);
    },
    /** Starts or stops a steering pump (0 or 1). */
    setPump(i, on) { if (i === 0 || i === 1) f.pumps[i] = !!on; },
    /** The gyro's error now (°): what her heading readouts and her autopilot add to her heading. */
    get gyroErr() { return f.steady - f.corr + (f.gyro?.err ?? 0); },
    /** The gyro's steady error (°, + high) and the correction set on it (js/compass-error.js). */
    steady: 0,
    corr: 0,
    /** Sets the gyro's steady error and its correction; her heading readouts and autopilot follow. */
    setGyro(steady, corr) {
      f.steady = steady; f.corr = corr;
      own.gyroErr = f.gyroErr;
    },
    /** The ECDIS's position source: 'gnss' or 'dr' (the mariner's choice, or no fix). */
    source: 'gnss',
    /** The ECDIS's position now (m e, n): kept in place, read each frame. */
    fix: [own.e, own.n],
    /** Faults now, by key: for the cards and the readouts. */
    get active() {
      return [f.steering && 'steering', f.jam && 'jam', f.power !== 'main' && 'blackout', f.gnss === 'lost' && 'gnssLost', f.gnss === 'spoof' && 'gnssSpoof', f.gyro && 'gyro'].filter(Boolean);
    },
    /** True while no position comes from the GNSS (lost, or DR chosen). */
    get dr() { return f.source === 'dr' || f.gnss === 'lost'; },

    /**
     * Puts a fault on her. Options: jam `angle` (°, default the rudder's angle now); spoof `offset`
     * ([m east, m north]) and `jump` (the fix there at once, not walking); gyro `to` (°, + to starboard).
     */
    inject(kind, o = {}) {
      if (!FAULTS[kind]) return false;
      if (kind === 'steering') f.steering = f.steering ?? { since: 0, nfu: o.nfu !== false };
      else if (kind === 'jam') f.jam = { angle: clamp(Number.isFinite(o.angle) ? o.angle : own.rudder ?? 0, -RUDDER_MAX, RUDDER_MAX) };
      else if (kind === 'blackout') { f.power = 'dead'; f.powerClock = 0; own.engine = 0; }
      else if (kind === 'gnssLost') { f.gnss = 'lost'; dr[0] = f.fix[0]; dr[1] = f.fix[1]; }
      else if (kind === 'gnssSpoof') {
        f.gnss = 'spoof';
        const [e, n] = Array.isArray(o.offset) && o.offset.every(Number.isFinite) ? o.offset : guide.spoofOffset;
        f.target[0] = e; f.target[1] = n;
        if (o.jump) { f.offset[0] = e; f.offset[1] = n; }
      }
      else if (kind === 'gyro') f.gyro = { err: f.gyro?.err ?? 0, to: Number.isFinite(o.to) ? clamp(o.to, -30, 30) : guide.gyroMax, most: f.gyro?.most ?? 0 };
      if (kind === 'steering' && !f.steering.nfu) note?.('Steering control failure: no control from the bridge, HAND, AUTO and NFU. Steer from the steering gear room.');
      else if (FAULTS[kind].text) note?.(FAULTS[kind].text);
      return true;
    },
    /** Clears one fault, or every one ('all'). */
    clear(kind = 'all') {
      const all = kind === 'all';
      if ((all || kind === 'steering') && f.steering) { f.steering = null; note?.('Steering control restored.'); }
      if ((all || kind === 'jam') && f.jam) { f.jam = null; note?.('Steering gear restored: the rudder answers again.'); }
      if ((all || kind === 'blackout') && f.power !== 'main') { f.power = 'main'; note?.('Main power restored: the main engine is ready.'); }
      if ((all || kind === 'gnssLost' || kind === 'gnssSpoof') && f.gnss !== 'ok') {
        if (all || (kind === 'gnssLost') === (f.gnss === 'lost')) {
          const off = Math.max(Math.hypot(...f.offset), Math.hypot(...f.target));
          note?.(f.gnss === 'spoof' ? `GNSS: the spoofing stopped. The fix had been put up to ${(off / 1852).toFixed(2)} NM off her position.` : 'GNSS: position fix restored.');
          f.gnss = 'ok'; f.offset[0] = f.offset[1] = f.target[0] = f.target[1] = 0;
          place();
        }
      }
      if ((all || kind === 'gyro') && f.gyro) {
        note?.(`Gyro: settled again. Its heading had wandered up to ${f.gyro.most.toFixed(1)}° off hers.`);
        f.gyro = null; own.gyroErr = f.gyroErr;
      }
    },
    /** The mariner's ECDIS position source: 'gnss' or 'dr'. Going to DR starts it from the position shown. */
    setSource(src) {
      if (src !== 'gnss' && src !== 'dr') return;
      if (src === 'dr' && f.source !== 'dr' && f.gnss !== 'lost') { dr[0] = f.fix[0]; dr[1] = f.fix[1]; }
      f.source = src;
      place();
    },
    /** A fix the mariner plots (m e, n): dead reckoning goes on from it. */
    setFix(e, n) {
      if (!Number.isFinite(e) || !Number.isFinite(n)) return;
      dr[0] = f.fix[0] = e; dr[1] = f.fix[1] = n;
    },

    /** After the steering's step and before the ship model's: what the faults leave the controls able to do. */
    before(dt) {
      held.helm = own.helm; held.telegraph = own.telegraph;
      if (f.power !== 'main') {
        f.powerClock += dt;
        if (f.power === 'dead' && f.powerClock >= guide.emergencyS) { f.power = 'emergency'; note?.('Emergency generator on the switchboard: one steering pump and the emergency lighting.'); }
        if (f.powerClock >= guide.restoreS) { f.power = 'main'; note?.('Main power restored: the main engine is ready.'); }
      }
      // No main power: the engine is stopped whatever the telegraph says.
      if (f.power !== 'main') { own.telegraph = 0; own.engine = 0; }
      if (f.steering) f.steering.since += dt;
      const nfu = steering?.mode === 'nfu';
      if (f.jam) {
        own.helm = null; own.rudder = f.jam.angle;
      } else if (f.power === 'dead' || (f.power === 'main' && f.pumpShare <= 0)) {
        // No pump: the rudder stays where it is (NFU's move this step is undone).
        own.helm = null; own.rudder = rudder0;
      } else {
        // The emergency generator runs one pump; on main power, the pumps running.
        const share = f.power === 'emergency' ? guide.onePump : f.pumpShare;
        if (f.local !== null) {
          // Local control aft: the bridge's controls are cut out; the rudder goes to the local order.
          const rate = rudderRate(own.spec.L) * Math.min(1, share) * dt;
          own.helm = null;
          own.rudder = rudder0 + clamp(clamp(f.local, -RUDDER_MAX, RUDDER_MAX) - rudder0, -rate, rate);
        } else if (f.steering && (!nfu || !f.steering.nfu)) {
          // HAND and AUTO lost; NFU too when the failure takes it (its move this step is undone).
          own.helm = null;
          if (nfu) own.rudder = rudder0;
        } else if (share < 1) {
          // Fewer pumps: a share of the rate, whichever control moves it.
          const rate = rudderRate(own.spec.L) * share * dt;
          if (nfu) own.rudder = rudder0 + clamp((own.rudder ?? 0) - rudder0, -rate, rate);
          else if (own.helm != null) { own.rudder = (own.rudder ?? 0) + clamp(clamp(own.helm, -RUDDER_MAX, RUDDER_MAX) - (own.rudder ?? 0), -rate, rate); own.helm = null; }
        }
      }
    },
    /** After the ship model's step: the controls as the bridge set them, and the fix for her new position. */
    after(dt) {
      own.helm = held.helm; own.telegraph = held.telegraph;
      // A spoofed fix walks to its offset.
      if (f.gnss === 'spoof') {
        const de = f.target[0] - f.offset[0], dn = f.target[1] - f.offset[1], d = Math.hypot(de, dn), step = guide.spoofKn * KN * dt;
        if (d <= step) { f.offset[0] = f.target[0]; f.offset[1] = f.target[1]; }
        else { f.offset[0] += de / d * step; f.offset[1] += dn / d * step; }
      }
      // A wandering gyro drifts to its error; the steering reads her heading through it (own.gyroErr).
      if (f.gyro) {
        const g = f.gyro, step = (guide.gyroRate / 60) * dt;
        g.err += clamp(g.to - g.err, -step, step);
        g.most = Math.max(g.most, Math.abs(g.err));
        own.gyroErr = f.gyroErr;
      }
      // Dead reckoning: the gyro heading and speed through the water, no current.
      const v = (own.speed ?? 0) * dt, h = (own.heading + f.gyroErr) * RAD;
      dr[0] += Math.sin(h) * v; dr[1] += Math.cos(h) * v;
      place();
    },
    /** Before the steering's step: where the rudder is (for the faults that hold it). */
    mark() { rudder0 = own.rudder ?? 0; },
    /** The frame moved under her (js/rebase.js `frameShift` T): the fix and DR move with it, the offsets scale. */
    rebase(T) {
      for (const p of [f.fix, dr]) { p[0] = T.e(p[0]); p[1] = T.n(p[1]); }
      for (const v of [f.offset, f.target]) { v[0] *= T.sx; v[1] *= T.sy; }
    }
  };
  const dr = [own.e, own.n];
  /** The fix shown: dead reckoned, or her position (spoofed: off it). At once, not at the next step. */
  const place = () => {
    if (f.dr) { f.fix[0] = dr[0]; f.fix[1] = dr[1]; }
    else { f.fix[0] = own.e + f.offset[0]; f.fix[1] = own.n + f.offset[1]; }
  };
  const held = { helm: own.helm, telegraph: own.telegraph };
  let rudder0 = own.rudder ?? 0;
  return f;
}
