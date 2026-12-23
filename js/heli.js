/* Solo MEDEVAC. IAMSAR III, Helicopter operations: for the usual approach from astern,
   a steady speed through the water and wind 30° on the port bow. The pilot asks for it;
   the limits and times below are this crew's exercise orders, not operating minima. */
import { KN, NM } from './colreg/sim-core.js';
import { norm360, angleDelta } from './colreg/navigation.js';
import { formatLat, formatLon } from './chart/geo.js';
import { windOverDeck } from './bridge-gauges.js';
import { rollPeriod } from './keel.js';
import { lightsLit } from './daylight.js';

export const HELI_OPTIONS = Object.freeze({ ship: 'bulk', dwr: 'off', mob: 'off', sar: 'off', pilot: 'off', anchor: 'off', berth: 'off', dsc: 'off', vts: 'off' });
/** Who has a place to winch from: the bulk carrier's hatch covers, or the Suezmax tanker's landing area. */
const HELI_SHIPS = ['bulk', 'tanker'];
/** The drill's settings for a ship: hers if she has the place, or else the bulk carrier. */
export const heliOptions = (ship) => ({ ...HELI_OPTIONS, ship: HELI_SHIPS.includes(ship) ? ship : HELI_OPTIONS.ship });
export const HELI_GUIDE = Object.freeze({
  callS: 10, etaS: 120, dueS: 180, radiusM: 0.1 * NM, steadyS: 15,
  minKn: 4, maxKn: 7, yaw: 3, rot: 6, changeKn: 0.5, roll: 4,
  port: 30, sector: 10, windMin: 6, windMax: 36,
  approachS: 32, lowerS: 20, deckS: 18, liftS: 24, leaveS: 12, backS: 28, heightM: 16
});
const G = HELI_GUIDE, RAD = Math.PI / 180;
const deg = a => `${String(Math.round(norm360(a)) % 360).padStart(3, '0')}°`;
const fixed = n => n.toFixed(1);
export const windText = m => `${m.port < 0 ? 'Starboard' : 'Port'} ${Math.round(Math.abs(m.port))}° at ${fixed(m.wind)} kn`;
export const HELI_PASS = 'MEDEVAC: enter 0.10 NM by 3 min, check the deck, report and finish the lift without a break-off.';
export const HELI_LIMITS = 'Slow ahead (4–7 kn). Wind 20–40° port, 6–36 kn. Hold ±3°, ±0.5 kn, turn ≤6°/min, roll ≤4°.';

/** Offset the starting heading, not the run down the channel. Solve the crosswind needed
 * for the requested apparent direction, including the stream at the start. */
export function rendezvous(own, area) {
  const course = norm360(Math.round(own.heading)), a = course * RAD;
  const [ce, cn] = own.env.current?.(own.e, own.n) ?? [0, 0];
  const east = own.speed * Math.sin(a) + ce, north = own.speed * Math.cos(a) + cn;
  const b = (course - G.port) * RAD;
  const across = east * Math.cos(b) - north * Math.sin(b);
  own.env.windFrom = norm360(course - G.port - Math.asin(Math.max(-1, Math.min(1, across / (own.env.windKn * KN)))) / RAD);
  own.heading = norm360(course - 15);
  // Shorten the leg rather than send her beyond the chart or over a shoal.
  let e = own.e, n = own.n;
  for (let t = 5; t <= G.etaS; t += 5) {
    const x = own.e + east * t, y = own.n + north * t;
    if (area.covers?.(x, y) === false || own.env.depthAt(x, y) > -own.spec.T - 2) break;
    e = x; n = y;
  }
  return { e, n, course };
}

export function heliLimit(m, ref) {
  if (ref && Math.abs(angleDelta(ref.heading, m.heading)) > G.yaw) return 'heading changed';
  if (Math.abs(m.rot) > G.rot) return 'turn too fast';
  if (m.speed < G.minKn || m.speed > G.maxKn || (ref && Math.abs(ref.speed - m.speed) > G.changeKn)) return 'speed outside limits';
  if (Math.abs(m.roll) > G.roll) return 'excessive roll';
  if (Math.abs(m.port - G.port) > G.sector || m.wind < G.windMin || m.wind > G.windMax) return 'relative wind outside limits';
  return null;
}

// ICS Guide to Helicopter/Ship Operations, ship checklist (abridged).
function checklist(night) {
  const items = ['Ch 6 agreed with Rescue 01', 'Winch area clear, loose gear secured', 'Fire party and rescue gear ready', 'Wind indicated by flags or windsock', 'Casualty ready, deck party briefed'];
  if (night) items.push('Deck lit, no glare towards the pilot');
  return items;
}

export function createHeli(s, rv) {
  const { own, dsc } = s, items = checklist(lightsLit(s.options.daylight));
  const [lat, lon] = s.projection.toLatLon(rv.e, rv.n);
  const pos = `${formatLat(lat)} ${formatLon(lon)}`;
  const eta = new Date((s.utc0 + G.etaS) * 1000).toISOString().slice(11, 16);
  const period = rollPeriod(s.keel);
  const h = {
    rv, course: rv.course, phase: 'waiting', since: 0, arrived: null, joined: false, readyAt: null,
    items, checks: items.map(() => false), reported: null, breaks: [], holds: [], completed: null,
    motion: {}, range: 0, bearing: 0, reason: null, steady: 0, check, report, step
  };
  const m = h.motion, wind = {};
  let ref = null, hold = null;
  function measure() {
    const de = rv.e - own.e, dn = rv.n - own.n;
    h.range = Math.hypot(de, dn); h.bearing = norm360(Math.atan2(de, dn) / RAD);
    const a = own.heading * RAD;
    const east = (own.speed * Math.sin(a) + own.drift[0]) / KN;
    const north = (own.speed * Math.cos(a) + own.drift[1]) / KN;
    windOverDeck(own.env.windFrom, own.env.windKn, east, north, own.heading, wind);
    m.heading = own.heading; m.speed = own.speed / KN; m.rot = own.rot * 60;
    m.port = angleDelta(wind.rel, 0); m.wind = wind.kn;
    // An exercise inclinometer, not the graphics clock or the steady-camera preference.
    // Beam seas excite more roll; a slow group envelope leaves lulls between sets.
    const beam = Math.abs(Math.sin((own.env.windFrom - own.heading) * RAD));
    m.roll = (s.ukc?.heel.total ?? 0) + s.sea.chop * (0.6 + 2.6 * beam) * (0.75 + 0.25 * Math.cos(s.time / 31)) * Math.sin(2 * Math.PI * s.time / period);
  }
  measure();
  function say(text, from = 'RESCUE 01') {
    dsc.hear(from, text, { ch: dsc.channel });
    s.record.event(s.time, 'note', `${from}: ${text}`);
  }
  function enter(phase, text) {
    h.phase = phase; h.since = s.time;
    if (text) say(text);
  }
  function check(i, on) {
    if (s.result || h.phase === 'waiting' || h.joined || !items[i]) return;
    if (i === 0 && on) dsc.setChannel(6);
    h.checks[i] = !!on;
    h.readyAt = h.checks.every(Boolean) ? s.time : null;
    if (!on) h.reported = null;
  }
  function report() {
    if (s.result || h.readyAt === null || h.joined || dsc.channel !== 6) return;
    measure();
    dsc.transmit(`Rescue 01, course ${deg(m.heading)} true, speed ${fixed(m.speed)} knots through water, relative wind ${windText(m)}. Deck ready.`);
    h.reported = s.time;
    say(`Roger. Suggest ${deg(h.course)} true. ${HELI_LIMITS}`);
  }
  function step(dt) {
    const t = s.time, age = t - h.since;
    measure();
    if (h.phase === 'waiting') {
      if (t >= G.callS) {
        enter('inbound');
        say(`MEDEVAC for your casualty. Rendezvous ${pos}. Rescue 01 ETA ${eta} UTC. Work Ch 6.`, 'MRCC');
        say(`Report course, speed and relative wind when ready. Steer about ${deg(h.course)} true for wind 30° port. Slow ahead.`);
      }
      return;
    }
    if (h.phase === 'leave') {
      if (age >= G.leaveS) { enter('clear'); return { kind: 'success', text: 'Casualty aboard Rescue 01. Helicopter clear.' }; }
      return;
    }
    if (h.phase === 'abort') {
      if (age >= G.backS) enter('standby', 'Standing off. Steady up for another approach.');
      return;
    }
    const inCircle = h.range <= G.radiusM;
    if (inCircle) h.arrived ??= t;
    if (h.phase === 'inbound' || h.phase === 'standby') {
      h.reason = !h.joined && !inCircle ? 'Proceed to rendezvous' : t < G.etaS ? 'Await Rescue 01'
        : dsc.channel !== 6 ? 'Select Ch 6' : h.readyAt === null ? 'Prepare the deck' : h.reported === null ? 'Send report' : heliLimit(m, ref);
      if (h.reason) { ref = null; h.steady = 0; return; }
      ref ??= { heading: m.heading, speed: m.speed };
      h.steady += dt;
      if (h.steady >= G.steadyS) {
        h.joined = true;
        enter('approach', 'Coming up your port side from astern. Maintain course and speed.');
      }
      return;
    }
    // Track each hover separately: do not count the turn between two attempts as yaw.
    if (hold) {
      const yaw = angleDelta(ref.heading, m.heading);
      hold.left = Math.min(hold.left, yaw); hold.right = Math.max(hold.right, yaw);
      hold.slow = Math.min(hold.slow, m.speed); hold.fast = Math.max(hold.fast, m.speed);
      hold.min = Math.min(hold.min, m.port); hold.max = Math.max(hold.max, m.port);
      hold.low = Math.min(hold.low, m.wind); hold.high = Math.max(hold.high, m.wind);
    }
    const why = dsc.channel !== 6 ? 'lost Ch 6' : heliLimit(m, ref);
    if (why) {
      h.abort = flight(h, t, {});
      h.breaks.push({ at: t, why, phase: h.phase });
      enter('abort', `Break off: ${why}. ${h.abort.loaded ? 'Returning the stretcher to deck. ' : ''}Recovering the wire and moving clear.`);
      ref = hold = null; h.steady = 0;
    } else if (h.phase === 'approach' && age >= G.approachS) {
      const yaw = angleDelta(ref.heading, m.heading);
      hold = { at: t, left: yaw, right: yaw, slow: m.speed, fast: m.speed, min: m.port, max: m.port, low: m.wind, high: m.wind };
      h.holds.push(hold);
      enter('lower', 'In the hover. Lowering winchman. Let the hook touch deck first. Never make the wire fast.');
    } else if (h.phase === 'lower' && age >= G.lowerS) enter('deck', 'Winchman on deck. Rigging stretcher.');
    else if (h.phase === 'deck' && age >= G.deckS) enter('lift', 'Lifting casualty and winchman. Keep steady.');
    else if (h.phase === 'lift' && age >= G.liftS) {
      h.completed = t;
      enter('leave', 'Casualty aboard. Moving clear to port.');
    }
  }
  return h;
}

const ease = x => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
/** Hoist head relative to the hatch. Port +x, forward +z. The wire comes in before moving off. */
export function flight(h, t, out) {
  const age = t - h.since, p = h.phase;
  out.x = 0; out.z = 0; out.height = G.heightM; out.down = 0; out.loaded = false;
  if (p === 'approach') {
    const u = age / G.approachS;
    out.x = 48 * (1 - ease((u - 0.55) / 0.45));
    out.z = -360 * (1 - ease(u / 0.8));
    out.height += 40 * (1 - ease(u));
  } else if (p === 'lower') out.down = ease(age / G.lowerS);
  else if (p === 'deck') { out.down = 1; out.loaded = age >= G.deckS * 0.5; }
  else if (p === 'lift') { out.down = 1 - ease(age / G.liftS); out.loaded = true; }
  else if (p === 'abort') {
    const a = h.abort, recover = a.loaded ? 6 : 0;
    // Put a suspended casualty back down. Recover the winchman, then move out
    // to port before going astern, never across the accommodation or funnel.
    out.loaded = a.loaded && age < recover;
    out.down = out.loaded ? a.down + (1 - a.down) * ease(age / recover)
      : (a.loaded ? 1 : a.down) * (1 - ease((age - recover) / 8));
    out.x = a.x + (48 - a.x) * ease((age - recover - 8) / 5);
    out.z = a.z + (-360 - a.z) * ease((age - recover - 13) / (G.backS - recover - 13));
    out.height = a.height + (56 - a.height) * ease((age - recover - 8) / (G.backS - recover - 8));
  } else if (p === 'standby') { out.x = 48; out.z = -360; out.height = 56; }
  else if (p === 'leave') {
    const u = ease(age / G.leaveS);
    out.x = 180 * u; out.z = 130 * u; out.height += 60 * u;
  }
  return out;
}

export function heliRows(h, over) {
  const rows = [], pending = over ? false : null;
  const row = (id, label, pass, value, at) => rows.push({ id: `heli-${id}`, label, pass, value, at });
  const onTime = h.arrived !== null && h.arrived <= G.dueS;
  row('rv', 'Rendezvous within 0.10 NM by 180 s', h.arrived === null ? pending : onTime, h.arrived === null ? 'Not reached' : `${Math.round(h.arrived)} s`, h.arrived);
  row('deck', 'Ship checklist and VHF report', h.reported !== null || pending, h.items.map((item, i) => `${h.checks[i] ? '✓' : '—'} ${item}`).join('; ') + (h.reported === null ? '; no report' : '; reported'), h.reported);
  h.holds.forEach((a, i) => {
    row(`hold-${i}`, `Hover ${i + 1}: heading and speed spread`, null, `${fixed(a.right - a.left)}° / ${fixed(a.fast - a.slow)} kn`, a.at);
    row(`wind-${i}`, `Winch ${i + 1}: relative wind`, null, `${fixed(a.min)}–${fixed(a.max)}° port, ${fixed(a.low)}–${fixed(a.high)} kn`, a.at);
  });
  h.breaks.forEach((b, i) => row(`break-${i}`, `Break-off ${i + 1} at ${Math.round(b.at)} s`, false, `${b.phase}: ${b.why}`, b.at));
  const pass = h.completed === null ? pending : onTime && h.reported !== null && !h.breaks.length;
  row('result', HELI_PASS, pass, `${pass === null ? 'In progress' : pass ? 'Pass' : 'Fail'}. ${HELI_LIMITS}`, h.completed);
  return rows;
}
