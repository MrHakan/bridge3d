/** A tropical revolving storm at sea. Distances in nautical miles, courses true, time in hours
 * from the first warning (seconds on the bridge clock). The tracks and weather are exercises,
 * not observations or forecasts. */
import { KN, NM } from './colreg/sim-core.js';
import { angleDelta, norm360 } from './colreg/navigation.js';
import { createProjection } from './chart/geo.js';

export const CYCLONE_DRILLS = Object.freeze({
  off: 'Off', atlantic: 'North Atlantic: a hurricane east of the Caribbean', pacific: 'South Pacific: a tropical cyclone in the Coral Sea'
});
export const CYCLONE_GUIDE = Object.freeze({ hours: 30, sampleS: 30, steadyDeg: 0.6, bearingDeg: 10, holdS: 600 });
const RAD = Math.PI / 180, H = 3600;
const RM = 24, PC = 950, PN = 1013, B = 1.4, INFLOW = 20;
const pad = (n) => String(n).padStart(2, '0');
export const degrees = (v) => `${String(norm360(Math.round(v))).padStart(3, '0')}°`;
const azimuth = (e, n) => norm360(Math.atan2(e, n) / RAD);

/** Holland (1980), An Analytic Model of the Wind and Pressure Profiles in Hurricanes:
 * p = pc + Δp exp(−x); r dp/dr = B Δp x exp(−x). Gradient balance in SI, |f| for speed.
 * As in StormR, Models: ρ = 1.15, Chen (1994) translation taper, Boose et al. (2004)
 * inflow over water. We use a constant 0.9 surface factor (an exercise approximation: Done
 * et al. 2020, Modelling global tropical cyclone wind footprints, NHESS 20, 567: about 0.9
 * in the inner core, after Franklin et al. 2003; less in the outer winds).
 * az is OUT from the eye. Turn the flow inwards, add the moving centre's vector, then
 * reverse it for the wind FROM. At Rm the whole forward speed contributes. */
export function windAt({ lat, course, speed }, r, az) {
  if (r < 1e-6) return { pressure: PC, from: 0, kn: 0 };
  const x = (RM / r) ** B, dp = (PN - PC) * Math.exp(-x);
  const a = 7.29e-5 * Math.abs(Math.sin(lat * RAD)) * r * NM;
  const v = 0.9 * (Math.sqrt(B * 100 * dp * x / 1.15 + a * a) - a) / KN;
  const q = (r / RM) ** 1.5, u = speed * 3 * q / (1 + q + q * q);
  const to = (az - Math.sign(lat) * (90 + INFLOW)) * RAD;
  const e = v * Math.sin(to) + u * Math.sin(course * RAD);
  const n = v * Math.cos(to) + u * Math.cos(course * RAD);
  return { pressure: PC + dp, from: azimuth(-e, -n), kn: Math.hypot(e, n) };
}

// The Mariner's Handbook, NP 100 (8th ed., 2004), ch. 5, 5.30 'Precursory signs': the glass,
// corrected for diurnal variation, 3 hPa or more below the mean arouses suspicion; 5 hPa
// below, consider avoiding action. Then 'Avoiding tropical storms': facing the wind, the
// centre lies 100°–125° to the right (N) about 200 miles off, nearer 90° when closer; a
// veering wind (N; backing in the S) means the dangerous semicircle for a ship lying stopped.
// The pressure tide: two maxima near 10 and 22 local time, two minima near 04 and 16
// (Ramage, Forecaster's Guide to Tropical Meteorology, AWS TR 240, ch. 7). The amplitude,
// 1.2 hPa, is the exercise's: about one or two hPa at the equator, less at 18°.
export const normalPressure = (utcH, lon) => PN + 1.2 * Math.cos((utcH + lon / 15 - 10) * Math.PI / 6);
export const centreBearing = (from, lat) => norm360(from + Math.sign(lat) * (90 + INFLOW));
export function semicircle(before, now, lat) {
  const shift = angleDelta(before, now);
  return Math.abs(shift) < CYCLONE_GUIDE.steadyDeg ? 'path' : shift * lat > 0 ? 'dangerous' : 'navigable';
}

// NHC, Marine Safety, '1-2-3 rule of thumb' and the Tropical Cyclone Danger Graphic: add 100,
// 200 and 300 NM to the maximum 34 kt radius at the 24, 48 and 72 h forecast positions, and
// join the circles by tangents. Those errors are the 1980s' track errors; today's are over 60%
// smaller, so the rule over-warns (Mariners Weather Log 60(2), Aug 2016, 'NHC'). Practice only.
export const dangerRadius = (hours, r34) => r34 + 100 * hours / 24;

/** NP 100 (8th ed.), 'Avoiding tropical storms': in danger, all available speed with the wind
 * 10°–45° on the starboard bow (N; port bow in the S); in the path or the navigable semicircle,
 * the wind well on the starboard (port) quarter. The quarter's 110°–160° and the time held are
 * the exercise's guides. */
export function onCourse(side, lat, heading, from) {
  const angle = Math.sign(lat) * angleDelta(heading, from);
  return side === 'dangerous' ? angle >= 10 && angle <= 45 : angle >= 110 && angle <= 160;
}

/** The outer crossing of each isotach. In a quadrant the fastest point is where the two
 * vectors line up, or the nearer edge if that direction lies outside the quadrant. */
function radii(eye, threshold) {
  const best = eye.course + Math.sign(eye.lat) * (90 + INFLOW);
  return [45, 135, 225, 315].map((mid) => {
    const az = mid + Math.min(45, Math.max(-45, angleDelta(mid, best)));
    let low = RM, high = 2 * RM;
    while (windAt(eye, high, az).kn >= threshold) high *= 2;
    for (let i = 0; i < 14; i++) {
      const r = (low + high) / 2;
      if (windAt(eye, r, az).kn >= threshold) low = r; else high = r;
    }
    return Math.ceil(high);
  });
}

const position = (p) => `${Math.abs(p.lat).toFixed(1)}${p.lat > 0 ? 'N' : 'S'} ${Math.abs(p.lon).toFixed(1)}${p.lon > 0 ? 'E' : 'W'}`;
const round1 = (x) => Math.round(x * 10) / 10;
const hm = (s) => `${pad(Math.floor(s / H))}:${pad(Math.floor(s / 60) % 60)}`;

/** A six-hourly warning in the order of a tropical cyclone forecast/advisory (NHC, Marine
 * Safety: four a day; the 34 kt radii at the initial, 24, 48 and 72 h forecast times), with
 * the wind radii by quadrant NE SE SW NW. The early forecasts put the turn a little too soon
 * or too late. Keep the actual issued positions (to a tenth) on the plot, not the unrounded
 * track, nor the next warning. */
function advisory(track, hour, bias, title, day) {
  const stamp = (h) => {
    const d = new Date(day + h * H * 1000);
    return `${pad(d.getUTCDate())}/${pad(d.getUTCHours())}00Z`;
  };
  const points = [0, 24, 48, 72].map((lead) => {
    const p = track(hour + lead, bias * Math.min(1, lead / 24) * Math.max(0, 1 - hour / 24));
    const r34 = Math.max(...radii(p, 34));
    return { lat: round1(p.lat), lon: round1(p.lon), lead, r34, radius: dangerRadius(lead, r34), label: lead ? `+${lead} h` : stamp(hour) };
  });
  const eye = track(hour), nr = hour / 6 + 1;
  const max = windAt(eye, RM, eye.course + Math.sign(eye.lat) * (90 + INFLOW)).kn;
  const text = [
    `EXERCISE · ${title.toUpperCase()} WARNING ${pad(nr)}`,
    `VALID ${stamp(hour)} · REGIONAL WARNING CENTRE`,
    `CENTRE ${position(points[0])}  ${PC} HPA`,
    `MOVING ${degrees(eye.course)}T AT ${eye.speed} KT`,
    `MAX SUSTAINED WIND ${Math.round(max / 5) * 5} KT`,
    'WIND RADII NM    NE  SE  SW  NW',
    ...[64, 50, 34].map((k) => `${k} KT           ${radii(eye, k).map((r) => String(r).padStart(3)).join(' ')}`),
    ...points.slice(1).map((p) => `+${p.lead}H ${stamp(hour + p.lead)} ${position(p)} R34 MAX ${p.r34} NM`)
  ].join('\n');
  return { at: hour * H, kind: 'met', priority: 'safety', from: 'REGIONAL WARNING CENTRE', id: `TC ${pad(nr)}`, text, points, nr };
}

/** The long swell comes from where the storm WAS. Solve travel time at the deep-water
 * group velocity gT/(4π) by bisection. Period, attenuation, rain bands and sea growth
 * are exercise assumptions, not a wave forecast. */
function swellAt(track, hour, e, n) {
  const period = 16, group = 9.81 * period / (4 * Math.PI * KN);
  let lo = 0, hi = 144, de, dn, age;
  for (let i = 0; i < 18; i++) {
    age = (lo + hi) / 2;
    const p = track(hour - age);
    de = p.e - e; dn = p.n - n;
    if (Math.hypot(de, dn) > age * group) lo = age; else hi = age;
  }
  return { period, from: azimuth(de, dn), height: 4 * Math.exp(-age / 20) };
}

export function createCyclone(mode, seed, date = new Date(), night = false) {
  const north = mode === 'atlantic', sign = north ? 1 : -1;
  const origin = { lat: sign * 18, lon: north ? -51 : 157 };
  const projection = createProjection(origin.lat, origin.lon);
  const title = north ? 'North Atlantic hurricane' : 'South Pacific cyclone';
  const utc0 = (north !== night ? 12 : 0) * H;
  const day = Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()) + utc0 * 1000;
  // She lies stopped about a day's run ahead. West at 12 kn, then a circular arc
  // towards the pole, then east of the meridian. All positions in the original frame.
  const offset = seed % 5 === 0 ? 0 : (seed % 2 ? -66 : 66) * sign;
  function track(hour, bias = 0) {
    const speed = 12, rate = 2.5 * RAD, start = 24 + bias;
    const turn = Math.min(120 * RAD, Math.max(0, hour - start) * rate);
    const after = Math.max(0, hour - start - 120 * RAD / rate);
    const e = speed * (24 - Math.min(start, hour) - Math.sin(turn) / rate - after * Math.cos(turn));
    const n = offset + sign * speed * ((1 - Math.cos(turn)) / rate + after * Math.sin(turn));
    const [lat, lon] = projection.toLatLon(e * NM, n * NM);
    return { e, n, lat, lon, course: norm360(270 + sign * turn / RAD), speed };
  }
  function observe(t, lat, lon) {
    const h = t / H, eye = track(h), [x, y] = projection.toEN(lat, lon);
    const e = x / NM - eye.e, n = y / NM - eye.n, range = Math.hypot(e, n), az = azimuth(e, n);
    const w = windAt(eye, range, az), mean = normalPressure(h + utc0 / H, lon);
    const off = angleDelta(eye.course, az);
    const side = Math.abs(off) < 1 ? 'path' : sign * off > 0 ? 'dangerous' : 'navigable';
    // Curved bands running into an unbroken eyewall. The calm eye is still inside R34.
    const band = Math.sin(range / 8 + sign * 2 * az * RAD + h / 2);
    const precip = range < RM / 2 || range > 175 ? 'none' : range < 45 || (range < 130 && band > 0) ? 'heavy' : band > -0.6 ? 'rain' : 'none';
    const sky = range < RM / 2 ? 'Break in the eye' : precip === 'heavy' ? 'Low scud in driving rain' : range < 150 ? 'Broken cumulus' : range < 240 ? 'Altostratus lowering' : 'High cirrus';
    return { ...w, range, side, bearing: norm360(az + 180), mean, pressure: w.pressure + mean - PN,
      deficit: PN - w.pressure, inside: range <= RM || w.kn >= 34, precip, sky,
      swell: swellAt(track, h, x / NM, y / NM) };
  }
  const warnings = [];
  for (let h = 0; h < CYCLONE_GUIDE.hours; h += 6) warnings.push(advisory(track, h, seed % 3 - 1, title, day));
  // The previous watch's readings let her name the semicircle before her own run
  // alters the bearing. Do not judge a shift observed under way as if she lay stopped.
  const trace = [];
  for (let t = -12 * H; t <= 0; t += 600) trace.push(observe(t, origin.lat, origin.lon));
  const initial = trace.at(-1), before = trace.at(-19).from;
  let holding = null, last = 0;
  const c = {
    on: true, origin, projection, title, utc0, date, warnings, warning: warnings[0], trace, now: initial,
    watch: { before, from: initial.from, side: semicircle(before, initial.from, origin.lat), bearing: initial.bearing },
    firstFall: null, firstEntry: null, insideS: 0, closest: initial.range, closestAt: 0,
    maxWind: initial.kn, maxAt: 0, seaKn: initial.kn, maxSea: null, next: CYCLONE_GUIDE.sampleS,
    action: null, reply: null, chart: null, plottedAt: null,
    answer(at, side, bearing) {
      if (!['dangerous', 'navigable', 'path'].includes(side) || !Number.isFinite(bearing) || bearing < 0 || bearing >= 360) return false;
      c.reply = { at, side, bearing };
      return true;
    },
    plot(at) { c.chart = c.warning; c.plottedAt = at; },
    step(t, lat, lon, own) {
      const dt = t - last;
      last = t; c.next += CYCLONE_GUIDE.sampleS;
      const w = c.now = observe(t, lat, lon);
      // A wind sea takes time to build and longer to die away, even across the eye.
      c.seaKn += (w.kn - c.seaKn) * (1 - Math.exp(-dt / (w.kn > c.seaKn ? H : 3 * H)));
      if (t % 600 === 0) { trace.shift(); trace.push(w); }
      if (w.deficit >= 3) c.firstFall ??= t;
      if (w.range < c.closest) { c.closest = w.range; c.closestAt = t; }
      if (w.kn > c.maxWind) { c.maxWind = w.kn; c.maxAt = t; }
      if (w.inside) { c.firstEntry ??= t; c.insideS += dt; }
      if (warnings[c.warning.nr]?.at <= t) c.warning = warnings[c.warning.nr];
      // Count the heading she makes, not a swing through it or a telegraph order alone.
      if (!c.action && own.telegraph === 4 && own.speed >= 0.6 * own.spec.maxSpeedKn * KN && onCourse(w.side, lat, own.heading, w.from)) {
        if (holding?.side !== w.side) holding = { at: t, side: w.side, heading: own.heading, wind: w.from };
        if (t - holding.at >= CYCLONE_GUIDE.holdS) c.action = holding;
      } else holding = null;
    }
  };
  return c;
}

export function cycloneRows(c, { over = false } = {}) {
  if (!c?.on) return [];
  const r = c.reply, a = c.action, pending = over ? false : null;
  const early = a && (c.firstEntry === null || a.at < c.firstEntry);
  const at = (t) => hm(t) + ' elapsed';
  return [
    { id: 'cyclone-cpa', label: 'Closest approach to the centre', value: `${c.closest.toFixed(1)} NM at ${at(c.closestAt)}`, at: c.closestAt, pass: null },
    { id: 'cyclone-wind', label: 'Strongest wind and highest sea', value: `${c.maxWind.toFixed(1)} kn at ${at(c.maxAt)} · ${c.maxSea?.label ?? '—'}`, at: c.maxAt, pass: null },
    { id: 'cyclone-clear', label: 'Kept outside the 34 kt wind radius', value: `${hm(c.insideS)}:${pad(c.insideS % 60)} inside${c.firstEntry ? ` from ${at(c.firstEntry)}` : ''}`, at: c.firstEntry, pass: !c.insideS },
    { id: 'cyclone-side', label: 'Semicircle at relief', value: `${r?.side ?? 'Not named'}; she was ${c.watch.side === 'path' ? 'in the path' : `in the ${c.watch.side} semicircle`}`, at: r?.at, pass: r ? r.side === c.watch.side : pending },
    { id: 'cyclone-bearing', label: `Centre at relief (guide: within ${CYCLONE_GUIDE.bearingDeg}°)`, value: `${r ? degrees(r.bearing) : 'Not found'}; centre bore ${degrees(c.watch.bearing)}T`, at: r?.at, pass: r ? Math.abs(angleDelta(r.bearing, c.watch.bearing)) <= CYCLONE_GUIDE.bearingDeg : pending },
    { id: 'cyclone-plot', label: 'Track and 1-2-3 danger area plotted', value: c.chart ? `Warning ${c.chart.nr} at ${at(c.plottedAt)}` : 'Not plotted', at: c.plottedAt, pass: c.chart ? true : pending },
    { id: 'cyclone-action', label: `Wind on the ${c.origin.lat > 0 ? 'starboard' : 'port'} bow in danger, quarter otherwise, before reaching R34`,
      value: a ? `${at(a.at)}: ${a.side}, steering ${degrees(a.heading)}, wind ${degrees(a.wind)}, full ahead${early ? '' : ' — late'}` : 'No avoiding course held at speed', at: a?.at, pass: a ? early : pending }
  ];
}
