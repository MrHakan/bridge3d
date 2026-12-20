/** IMO MSC.1/Circ.1228, annex. α is the bearing the sea comes FROM relative to her head.
 *  https://wwwcdn.imo.org/localresources/en/OurWork/Safety/Documents/Stability/MSC.1-CIRC.1228.pdf
 *  The simulator has one length; it stands in for L between perpendiculars. */
import { KN, telegraphEntry } from './colreg/sim-core.js';
import { rollPeriod, G } from './keel.js';
import { createSeakeeping } from './seakeeping.js';
import { seaSpectrum, spectrumWaves, waveVector, setHs, seaHeight, SPECTRUM_GUIDE } from './sea-waves.js';

const RAD = Math.PI / 180;
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
export const HEAVY_DRILLS = Object.freeze({ off: 'Off', drill: 'Drill: the loaded container ship at full ahead in a storm' });
export const HEAVY_START = Object.freeze({ sea: 'high', ship: 'container', loading: 'loaded' });
export const HOLD = 45;
export const HEAVY_TASK = `Heavy weather: compare the encounter and roll periods. Alter course or speed and keep her outside the shaded zones for ${HOLD} s. Watch the rolls and the water coming over the bow.`;

// Existing drills take precedence over a stale setup choice. None can share her start or panel.
export function heavyDrill(area, o) {
  return o.heavyweather === 'drill' && (area === 'ocean' || area === 'med') && !o.net && !o.familiarise &&
    o.steer !== 'test' && o.heli !== 'drill' && o.compass !== 'sun' && o.trials !== 'on' &&
    o.celestial !== 'sun' && o.celestial !== 'stars' && o.emsteer !== 'drill' && o.handover !== 'on' && o.identify !== 'on';
}
export const SYNC = 1, HALF = 2, SURF = 4, ATTACK = 8;
export const ROLL_BAND = 0.1; // Our exercise's reading of “close”, not an IMO limit.

/** §1.6 and figure 1. After she overtakes the crests they pass in reverse order. */
export function encounterPeriod(tw, kn, alpha) {
  const d = 3 * tw + kn * Math.cos(alpha * RAD);
  return Math.abs(d) < 1e-9 ? Infinity : 3 * tw * tw / Math.abs(d);
}

/** Same test for the polar, the ship's point on it and the debrief clock. */
export function dangerZones(sea, kn, alpha) {
  const a = (alpha % 360 + 360) % 360;
  const te = encounterPeriod(sea.tw, kn, a);
  // §§3.2, 3.3, 4.2.3: 1:1 covers BOTH synchronous and asymmetric parametric roll.
  let zones = Math.abs(te - sea.tr) <= sea.tr * ROLL_BAND ? SYNC : 0;
  if (Math.abs(2 * te - sea.tr) <= sea.tr * ROLL_BAND) zones |= HALF;
  if (a > 135 && a < 225) {
    // Figure 2, §4.2.1. No upper cut-off at wave speed.
    if (kn > 1.8 * Math.sqrt(sea.L) / Math.cos((180 - a) * RAD)) zones |= SURF;
    // Figure 3, §§4.2.2.1–2. Approaching the speed of the waves from below.
    if (sea.signs && sea.meanLength > 0.8 * sea.L && sea.hs > 0.04 * sea.L &&
        kn * -Math.cos(a * RAD) < 3 * sea.tw && te >= 1.8 * sea.tw && te <= 3 * sea.tw) zones |= ATTACK;
  }
  return zones;
}

// Kreitner's head-sea estimate, R = 0.64 g Hs² CB ρ B² / L (N), as given by DeKeyser, Morobé &
// Mittendorf, Towards Improved Prediction of Ship Performance (2022, arXiv 2212.13061), eq. 15.
// The taper off the bow and at low way is ours: this is added resistance to steaming, not the
// wave drift force on a stopped ship.
export function addedResistance(c, hs, ahead, speed) {
  const head = 0.64 * G * hs ** 2 * c.cb * c.rho * 1000 * c.B ** 2 / c.L;
  return head * Math.max(0, ahead) ** 2 * clamp(speed / (6 * KN), 0, 1) ** 2;
}

// A following crest can catch her on its forward slope, not all the way round the wave.
// Use her way resolved along the wave, the local downslope pull and the screw end's lever.
// Capture width, coupling and yaw are exercise estimates, separate from the figure 2 warning.
export function surfForce(out, waves, x, z, t, fx, fz, speed, keel) {
  out.X = out.N = 0;
  for (let i = 0; i < waves.length; i++) {
    const w = waves[i], following = -(fx * w.dx + fz * w.dz);
    if (following <= Math.SQRT1_2 || w.len < keel.L * 0.6) continue;
    const c = w.w / w.k, slip = (c - following * speed) / c;
    if (Math.abs(slip) >= 0.3) continue;
    const face = Math.cos(w.k * (w.dx * x + w.dz * z) + w.w * t);
    if (face <= 0) continue;
    const push = keel.disp * 1000 * G * w.amp * w.k * face * (1 - Math.abs(slip) / 0.3);
    out.X += push * following * clamp(slip * 12, -0.3, 0.6);
    // Stern pushed to port by a sea on the starboard quarter: the bow swings to starboard.
    out.N += push * keel.L * 0.18 * (fx * w.dz - fz * w.dx);
  }
  return out;
}

/** Per ship, never the renderer's global waves. A fixed tick also measures events in no-3D runs. */
export function createHeavyWeather(s, drill) {
  const { own, keel } = s, { L, B } = keel, tr = rollPeriod(keel);
  const waves = [], force = { X: 0, Y: 0, N: 0 };
  const ride = createSeakeeping({ L, B, rollT: tr, gm: keel.gmFluid, immersion: keel.vol / (L * B * keel.cw), waves });
  const m = ride.state;
  const h = {
    drill, L, tr, waves, m, prev: { ...m }, rev: 0, seconds: new Float64Array(9),
    signs: false, zones: 0, green: 0, slams: 0, races: 0, wash: 0, impact: 0,
    racing: false, surfing: false, drag: 0, rpmRatio: 1, maxRoll: 0, maxPitch: 0,
    action: null, clear: false, outside: 0, leftAt: null, step, forces, weather
  };
  let sea, windFrom, east = 0, north = 0, lastBow = null, wet = false, signUntil = -1;
  const train = 1; // Of the four equal-energy trains, the one nearest the PM peak.
  if (drill) {
    const tw = 2 * Math.PI / seaSpectrum({ windKn: s.sea.windKn, windFrom: 0 })[train].omega;
    const alpha = Math.acos(clamp(3 * tw * (tw / tr - 1) / (own.speed / KN), -1, 1));
    own.env.windFrom = (own.heading + alpha / RAD - SPECTRUM_GUIDE.spread[train] + 360) % 360;
    s.steering.setMode('auto');
  }
  s.onRebase.push((T) => {
    // Keep the same crest under her when the chart moves (view3d's renderOffset).
    east += (own.e - T.tx) / T.sx - own.e;
    north += (own.n - T.ty) / T.sy - own.n;
    if (Math.hypot(east, north) > 400000) { east = north = 0; lastBow = null; }
  });
  // A tropical cyclone's swell (js/cyclone.js), as last built in: height to a decimetre, period, direction to a degree.
  let swellH = 0, swellT = 0, swellFrom = 0;
  const swellMoved = (sw) => sw ? Math.round(sw.height * 10) !== swellH || sw.period !== swellT || Math.round(sw.from) !== swellFrom : swellH !== 0;
  function weather() {
    const sw = s.cyclone?.now.swell;
    const swellNew = swellMoved(sw);
    if (sea === s.sea && windFrom === own.env.windFrom && !swellNew) return;
    if (sea !== s.sea || swellNew) {
      if (sea !== s.sea) { lastBow = null; wet = false; signUntil = -1; h.signs = false; }
      sea = s.sea;
      swellH = sw ? Math.round(sw.height * 10) : 0; swellT = sw?.period ?? 0; swellFrom = sw ? Math.round(sw.from) : 0;
      const spectrum = seaSpectrum({ windKn: sea.windKn, windFrom: 0 });
      if (swellH) {
        // The swell takes the first band, also in Lite; the wind sea's four equal energies go into the other
        // three. Deep water: L = gT²/2π. The swell's height is from crest to trough.
        for (let i = 1; i < spectrum.length; i++) spectrum[i].amp *= Math.sqrt(4 / 3);
        spectrum[0].amp = swellH / 20; spectrum[0].len = G * swellT ** 2 / (2 * Math.PI);
      }
      const list = spectrumWaves(spectrum, 1);
      h.meanLength = 0;
      for (let i = 0; i < list.length; i++) {
        waves[i] = waveVector(list[i]);
        h.meanLength += waves[i].len / list.length;
      }
      h.hs = setHs(waves);
      h.tw = 2 * Math.PI / waves[train].w;
    }
    windFrom = own.env.windFrom;
    h.from = (windFrom + SPECTRUM_GUIDE.spread[train] + 360) % 360;
    for (let i = 0; i < waves.length; i++) {
      const a = (i === 0 && swellH ? swellFrom : windFrom + SPECTRUM_GUIDE.spread[i]) * RAD;
      waves[i].dx = -Math.sin(a); waves[i].dz = Math.cos(a);
    }
    h.rev++;
  }

  // The same external surge force and yaw moment enter both hull models before integration.
  function forces(dt) {
    weather();
    const a = own.heading * RAD;
    surfForce(force, waves, -(own.e + east), own.n + north, s.time, -Math.sin(a), Math.cos(a), own.speed, keel);
    h.surfing = force.X > 0 || force.N !== 0;
    h.drag = sea.chop >= 2 ? addedResistance(keel, h.hs, Math.cos((windFrom - own.heading) * RAD), own.speed) : 0;
    force.X -= h.drag;
    // Unloaded screw runs up, governor takes fuel off. The engine model restores output at
    // its usual ramp, without moving the telegraph or interfering with a reversal.
    if (h.rpmRatio > 1.08 && own.engine > 0) own.engine *= Math.exp(-dt * (h.rpmRatio - 1.08));
    return force.X || force.N ? force : null;
  }

  function step(dt) {
    weather();
    const t = s.time, hd = own.heading * RAD, fx = -Math.sin(hd), fz = Math.cos(hd);
    const x = -(own.e + east), z = own.n + north;
    Object.assign(h.prev, m);
    ride.step(x, z, fx, fz, t, 1);
    m.incline = m.roll + (s.ukc?.heel.total ?? 0) * RAD;
    if (!dt) Object.assign(h.prev, m);
    h.maxRoll = Math.max(h.maxRoll, Math.abs(m.incline) / RAD);
    h.maxPitch = Math.max(h.maxPitch, Math.abs(m.pitch) / RAD);
    // Relative water level at either end, allowing for the pitch and the lower bow shoulder.
    const arm = 0.45 * L, lift = arm * Math.sin(m.pitch);
    const bow = seaHeight(x + fx * arm, z + fz * arm, t, 1, false, waves) - m.heave + lift;
    const stern = seaHeight(x - fx * arm, z - fz * arm, t, 1, false, waves) - m.heave - lift;
    const head = Math.cos((own.heading - windFrom) * RAD);
    const rise = dt && lastBow !== null ? (bow - lastBow) / dt : 0;
    // Allow for run-up on the flare. The deck sheer, forefoot depth and impact threshold
    // are estimates: a slam is a hard re-entry after emergence, not every bow-down pitch.
    const over = bow + 0.3 * B * Math.abs(Math.sin(m.incline)) + Math.max(0, rise) ** 2 / (2 * G) - (keel.D - keel.fwd + 0.08 * keel.D);
    const foot = -0.65 * keel.fwd;
    h.impact = Math.max(0, h.impact - dt);
    h.wash = Math.max(0, h.wash - dt / 3);
    if (over > 0 && head > 0 && lastBow !== null) {
      if (!wet) h.green++;
      wet = true;
      h.wash = Math.min(1, Math.max(h.wash, 0.35 + over / 2));
    } else if (over < -0.25) wet = false;
    if (lastBow !== null && lastBow < foot && bow >= foot && rise > 1.5 && head > 0) {
      h.slams++; h.impact = 1;
    }
    lastBow = bow;
    // Screw diameter as in mmgShip; estimate the clearance from keel to blade tip.
    const dp = 0.65 * own.spec.T;
    const air = clamp((dp + 0.1 * own.spec.T - keel.aft - stern) / dp, 0, 1);
    h.rpmRatio += (1 + air * Math.max(0, own.engine) - h.rpmRatio) * Math.min(1, dt / 0.5);
    if (!h.racing && h.rpmRatio > 1.08) { h.racing = true; h.races++; }
    if (h.rpmRatio < 1.03) h.racing = false;
    // §4.2.2 asks for signs of dangerous behaviour. Keep a heavy roll or impact in view for two rolls.
    if (Math.abs(m.incline) > 10 * RAD || h.wash || h.impact || h.surfing) signUntil = t + 2 * tr;
    h.signs = t < signUntil;
    h.kn = own.speed / KN;
    h.alpha = (h.from - own.heading + 360) % 360;
    h.te = encounterPeriod(h.tw, h.kn, h.alpha);
    h.zones = dangerZones(h, h.kn, h.alpha);
    if (!drill) return;
    for (let bit = 1; bit <= ATTACK; bit *= 2) if (h.zones & bit) h.seconds[bit] += dt;
    h.action ??= s.encounters.orders[0] ?? null;
    if (!h.action || h.zones || h.kn < 0 || Math.abs(own.rot) > 0.2) {
      h.outside = 0; h.leftAt = null;
    } else {
      h.leftAt ??= t;
      h.outside += dt;
    }
    h.clear = h.outside >= HOLD;
  }
  step(0);
  return h;
}

export function heavyRows(h, { over = false } = {}) {
  if (!h?.drill) return [];
  const o = h.action, sec = t => `${Math.round(t)} s`;
  const order = !o ? 'No order' : o.kind === 'engine' ? telegraphEntry(o.value).label :
    o.label ?? `${Math.abs(o.value)}° to ${o.value < 0 ? 'port' : 'starboard'}`;
  return [
    { id: 'heavy-action', label: `Alter course or speed and hold clear for ${HOLD} s`, pass: h.clear ? true : over ? false : null,
      value: `${order}${o ? ` at ${sec(o.time)}` : ''}; ${h.leftAt === null ? 'not clear' : `outside from ${sec(h.leftAt)} for ${sec(h.outside)}`}`, at: o?.time ?? null },
    { id: 'heavy-motion', label: 'Largest angles', pass: null, value: `Roll ${h.maxRoll.toFixed(1)}°, pitch ${h.maxPitch.toFixed(1)}°` },
    { id: 'heavy-zones', label: 'Time in the shaded zones', pass: null,
      value: `1:1 ${sec(h.seconds[SYNC])}; half period ${sec(h.seconds[HALF])}; Surf-riding ${sec(h.seconds[SURF])}; high seas in succession ${sec(h.seconds[ATTACK])}` },
    { id: 'heavy-seas', label: 'Bow and stern', pass: null, value: `Green water ${h.green}; slams ${h.slams}; screw racing ${h.races}` }
  ];
}
